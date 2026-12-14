import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// Both server/src (dev) and server/dist (production) sit two levels below the project root.
const here = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(here, "..", "..");

dotenv.config({ path: path.join(PROJECT_ROOT, ".env") });

function resolveFromRoot(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(PROJECT_ROOT, p);
}

function numberOr(raw: string | undefined, fallback: number): number {
  const n = Number(raw?.trim() || NaN);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  uploadDir: resolveFromRoot(process.env.UPLOAD_DIR ?? "uploads"),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 20) * 1024 * 1024,
  clientDist: path.join(PROJECT_ROOT, "client", "dist"),
  /** Address players use to reach the site (for the join QR code); empty = the host's browser address. */
  publicUrl: (process.env.PUBLIC_URL ?? "").trim().replace(/\/+$/, ""),
  /** GitHub OAuth App used for signing in (https://github.com/settings/developers). */
  githubClientId: (process.env.GITHUB_CLIENT_ID ?? "").trim(),
  githubClientSecret: (process.env.GITHUB_CLIENT_SECRET ?? "").trim(),
  /**
   * The site owner's email (a verified email on their GitHub account). That account has no quiz cap,
   * and quizzes made before accounts that nobody claimed move to it when it signs in.
   */
  adminEmail: (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase(),
  /** How many quizzes a free account can keep on the server. */
  freeQuizLimit: numberOr(process.env.FREE_QUIZ_LIMIT, 10),
  /** Uploaded media (MB) a free account can keep across its quizzes. */
  freeStorageMb: numberOr(process.env.FREE_STORAGE_MB, 100),
  /** Games a free account can run at the same time. */
  freeLiveGames: numberOr(process.env.FREE_LIVE_GAMES, 3),
  /** Games people who aren't signed in can run at the same time, per IP address. */
  anonLiveGamesPerIp: numberOr(process.env.ANON_LIVE_GAMES_PER_IP, 10),
  /** Shown on the Terms, Privacy and Copyright pages: who runs the site, and where to write. Kept out of the repo. */
  legalName: (process.env.LEGAL_NAME ?? "").trim(),
  contactEmail: (process.env.CONTACT_EMAIL ?? "").trim(),
  /** Redis, where live games are saved so they survive a restart (e.g. redis://127.0.0.1:6379). Empty: memory only. */
  redisUrl: (process.env.REDIS_URL ?? "").trim(),
  /** Sentry error reports (server and browser). Empty: off. */
  sentryDsn: (process.env.SENTRY_DSN ?? "").trim(),
  /** Which version is running (deploy.sh sets it to the git commit), for error reports and the Status panel. */
  release: (process.env.AUDQUIZ_RELEASE ?? "").trim() || "dev",
  /** Development only: /api/auth/dev signs in a made-up account without GitHub. Never set this on a real server. */
  devLogin: process.env.DEV_LOGIN === "1",
};

fs.mkdirSync(config.uploadDir, { recursive: true });

if (config.devLogin) {
  console.warn("[audquiz] DEV_LOGIN=1: anyone can sign in as anyone through /api/auth/dev. Development only!");
}
if (!config.githubClientId || !config.githubClientSecret) {
  console.warn("[audquiz] GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET are not set: signing in is off.");
}

if (!config.legalName || !config.contactEmail) {
  console.warn("[audquiz] LEGAL_NAME / CONTACT_EMAIL are not set: the Terms, Privacy and Copyright pages show placeholders.");
}

if (!config.redisUrl) {
  console.warn("[audquiz] REDIS_URL is not set: live games are kept in memory only and end if the server restarts.");
}

if (!process.env.DATABASE_URL) {
  console.warn("[audquiz] DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}
