// Accounts: signing in with GitHub (OAuth), and the session cookie that keeps a browser signed in.
import { Router, type Request, type Response, type NextFunction } from "express";
import crypto from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "./db";
import { config } from "./config";
import type { AccountInfo, MeResponse } from "../../shared/types";
import { msg } from "../../shared/messages";
import { log } from "./log";

const SESSION_COOKIE = "aq_session";
const STATE_COOKIE = "aq_oauth";
const SESSION_DAYS = 30;

// ---------- cookies ----------

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore malformed values */
    }
  }
  return out;
}

function setCookie(req: Request, res: Response, name: string, value: string, maxAgeSec: number) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSec}`];
  if (req.secure) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

const clearCookie = (req: Request, res: Response, name: string) => setCookie(req, res, name, "", 0);

// ---------- sessions ----------

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

async function startSession(req: Request, res: Response, userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  await prisma.session.create({
    data: { id: hashToken(token), userId, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) },
  });
  setCookie(req, res, SESSION_COOKIE, token, SESSION_DAYS * 86_400);
}

/** The account a Cookie header belongs to, or null (also used for the websocket handshake). */
export async function userFromCookie(cookieHeader: string | undefined): Promise<User | null> {
  const token = parseCookies(cookieHeader)[SESSION_COOKIE];
  if (!token) return null;
  const session = await prisma.session.findUnique({ where: { id: hashToken(token) }, include: { user: true } });
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  return session.user;
}

const requestUsers = new WeakMap<Request, Promise<User | null>>();

/** The signed-in account for this request (looked up once per request). */
export function currentUser(req: Request): Promise<User | null> {
  let p = requestUsers.get(req);
  if (!p) {
    p = userFromCookie(req.headers.cookie);
    requestUsers.set(req, p);
  }
  return p;
}

/** Most quizzes this account may keep; null = no cap. */
export function quizLimitOf(user: User): number | null {
  return user.unlimited ? null : user.quizLimit ?? config.freeQuizLimit;
}

/** The account can keep `extra` more quizzes. */
export async function hasRoomFor(user: User, extra = 1): Promise<boolean> {
  const limit = quizLimitOf(user);
  if (limit === null) return true;
  return (await prisma.quiz.count({ where: { ownerId: user.id } })) + extra <= limit;
}


/** Most bytes of uploaded media this account may keep; null = no cap. */
export function storageLimitOf(user: User): number | null {
  return user.unlimited ? null : (user.storageLimitMb ?? config.freeStorageMb) * 1024 * 1024;
}

/** Bytes of media in this account's quizzes and presets. */
export async function storageUsedBy(userId: string): Promise<number> {
  const [quizzes, presets] = await Promise.all([
    prisma.mediaFile.aggregate({ where: { quiz: { ownerId: userId } }, _sum: { size: true } }),
    prisma.presetFile.aggregate({ where: { preset: { userId } }, _sum: { size: true } }),
  ]);
  return (quizzes._sum.size ?? 0) + (presets._sum.size ?? 0);
}

/** Games this account may run at once; null = no cap. */
export function liveGameLimitOf(user: User): number | null {
  return user.unlimited ? null : user.liveGameLimit ?? config.freeLiveGames;
}

async function accountInfo(user: User): Promise<AccountInfo> {
  return {
    login: user.login,
    name: user.name,
    avatarUrl: user.avatarUrl,
    quizCount: await prisma.quiz.count({ where: { ownerId: user.id } }),
    quizLimit: quizLimitOf(user),
    storageUsed: await storageUsedBy(user.id),
    storageLimit: storageLimitOf(user),
    isAdmin: user.isAdmin,
    rightsConfirmed: !!user.rightsConfirmedAt,
  };
}

// ---------- signing in ----------

/** Where to go after signing in: a path on this site only. */
function safeReturn(raw: unknown): string {
  return typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw.slice(0, 500) : "/create";
}

/** This site's address as the browser sees it (nginx passes the scheme; see `trust proxy` in index.ts). */
const originOf = (req: Request) => `${req.protocol}://${req.get("host")}`;

/**
 * Creates or updates the account after GitHub (or the development sign-in) confirmed who this is.
 * The site owner's account (ADMIN_EMAIL) is an admin, has no caps, and takes over every quiz nobody claimed.
 */
async function signIn(profile: { githubId: string; login: string; name: string; avatarUrl: string }, verifiedEmails: string[]) {
  const isAdmin = !!config.adminEmail && verifiedEmails.some((e) => e.toLowerCase() === config.adminEmail);
  const user = await prisma.user.upsert({
    where: { githubId: profile.githubId },
    create: { ...profile, unlimited: isAdmin, isAdmin },
    update: { login: profile.login, name: profile.name, avatarUrl: profile.avatarUrl, lastLoginAt: new Date(), ...(isAdmin ? { unlimited: true, isAdmin: true } : {}) },
  });
  if (isAdmin) {
    // Both links start off, as for any quiz that joins an account.
    const moved = await prisma.quiz.updateMany({ where: { ownerId: null }, data: { ownerId: user.id, editLinkOn: false, hostLinkOn: false } });
    if (moved.count) log.info("auth.claimed_quizzes", { count: moved.count, userId: user.id });
  }
  return user;
}

async function github<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "AudQuiz" } });
  if (!res.ok) throw new Error(`GitHub ${url} answered ${res.status}`);
  return (await res.json()) as T;
}

export const authRouter = Router();

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res, next).catch(next);

authRouter.get(
  "/me",
  wrap(async (req, res) => {
    const user = await currentUser(req);
    const body: MeResponse = {
      user: user ? await accountInfo(user) : null,
      github: !!(config.githubClientId && config.githubClientSecret),
      devLogin: config.devLogin,
    };
    res.set("Cache-Control", "no-store").json(body);
  }),
);

/** Starts signing in: off to GitHub, which comes back to /callback. */
authRouter.get("/github", (req, res) => {
  if (!config.githubClientId || !config.githubClientSecret) return res.status(503).send("Signing in is not set up on this server.");
  const state = crypto.randomBytes(16).toString("base64url");
  setCookie(req, res, STATE_COOKIE, `${state}|${safeReturn(req.query.return)}`, 600);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.githubClientId);
  url.searchParams.set("redirect_uri", `${originOf(req)}/api/auth/github/callback`);
  url.searchParams.set("scope", "read:user user:email");
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "true");
  res.redirect(url.toString());
});

authRouter.get(
  "/github/callback",
  wrap(async (req, res) => {
    const saved = parseCookies(req.headers.cookie)[STATE_COOKIE] ?? "";
    clearCookie(req, res, STATE_COOKIE);
    const [state, returnTo] = [saved.slice(0, saved.indexOf("|")), safeReturn(saved.slice(saved.indexOf("|") + 1))];
    const fail = (why: string) => res.redirect(`/create?signin=${encodeURIComponent(why)}`);
    if (typeof req.query.error === "string") return fail("GitHub sign-in was cancelled.");
    if (!state || req.query.state !== state || typeof req.query.code !== "string") return fail("Sign-in expired. Please try again.");

    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "AudQuiz" },
      body: JSON.stringify({
        client_id: config.githubClientId,
        client_secret: config.githubClientSecret,
        code: req.query.code,
        redirect_uri: `${originOf(req)}/api/auth/github/callback`,
      }),
    });
    const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
    if (!tokenData.access_token) return fail("GitHub didn't confirm the sign-in. Please try again.");

    const gh = await github<{ id: number; login: string; name: string | null; avatar_url: string }>("https://api.github.com/user", tokenData.access_token);
    const emails = await github<{ email: string; verified: boolean }[]>("https://api.github.com/user/emails", tokenData.access_token).catch(() => []);
    const user = await signIn(
      { githubId: String(gh.id), login: gh.login, name: gh.name ?? "", avatarUrl: gh.avatar_url ?? "" },
      emails.filter((e) => e.verified).map((e) => e.email),
    );
    await startSession(req, res, user.id);
    res.redirect(returnTo);
  }),
);

/** Development only (DEV_LOGIN=1): signs in a made-up account, e.g. /api/auth/dev?login=ada&email=ada@example.com */
authRouter.get(
  "/dev",
  wrap(async (req, res) => {
    if (!config.devLogin) return res.status(404).json(msg("notFound"));
    const login = typeof req.query.login === "string" && /^[\w-]{1,39}$/.test(req.query.login) ? req.query.login : "dev";
    const email = typeof req.query.email === "string" ? req.query.email : "";
    const user = await signIn({ githubId: `dev-${login}`, login, name: login, avatarUrl: "" }, email ? [email] : []);
    await startSession(req, res, user.id);
    res.redirect(safeReturn(req.query.return));
  }),
);

authRouter.post(
  "/logout",
  wrap(async (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) await prisma.session.deleteMany({ where: { id: hashToken(token) } });
    clearCookie(req, res, SESSION_COOKIE);
    res.status(204).end();
  }),
);
