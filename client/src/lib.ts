import { io, type Socket } from "socket.io-client";
import { useEffect, useMemo, useState } from "react";
import type { Ack, QuizSummary, QuizFull, QuizInput, MediaInfo, PersonalPreset, PresetTheme, Theme, MeResponse, QuizRole, QuizSharing, QuizReview, ReviewStatus, AdminQuizRow, AdminUserRow, AdminUsersResponse, AdminStatus, SiteConfig, MediaRemovalInfo, ReportSummary, QuizReports, GameReport } from "../../shared/types";
import { themeToCssVars } from "../../shared/types";
import { serverText, tNow } from "./i18n";

// ---------- secret keys travel in the URL fragment (#key=...), never sent to the server in URLs ----------

export function keyFromHash(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get("key") ?? "";
}

export function editLink(id: string, editKey: string) {
  return `${window.location.origin}/edit/${id}#key=${encodeURIComponent(editKey)}`;
}

export function hostLink(id: string, hostKey?: string) {
  return `${window.location.origin}/host/${id}${hostKey ? `#key=${encodeURIComponent(hostKey)}` : ""}`;
}

/** Parses a pasted host or edit link into a quiz id and key. */
export function parseQuizLink(text: string): { id: string; key: string } | null {
  try {
    const url = new URL(text.trim());
    const m = url.pathname.match(/^\/(?:host|edit)\/([^/]+)$/);
    if (!m) return null;
    return { id: m[1], key: new URLSearchParams(url.hash.slice(1)).get("key") ?? "" };
  } catch {
    return null;
  }
}

// ---------- quizzes this browser remembers from before accounts (offered for import on sign-in) ----------

export interface MyQuiz {
  id: string;
  title: string;
  editKey: string;
  hostKey: string;
}

const MY_QUIZZES = "audquiz.myQuizzes";

export function getMyQuizzes(): MyQuiz[] {
  try {
    return JSON.parse(localStorage.getItem(MY_QUIZZES) ?? "[]");
  } catch {
    return [];
  }
}

export function saveMyQuiz(q: MyQuiz) {
  const list = getMyQuizzes().filter((x) => x.id !== q.id);
  list.unshift(q);
  localStorage.setItem(MY_QUIZZES, JSON.stringify(list));
}

export function forgetMyQuiz(id: string) {
  localStorage.setItem(MY_QUIZZES, JSON.stringify(getMyQuizzes().filter((x) => x.id !== id)));
}

// ---------- REST ----------

async function request<T>(method: string, url: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const isForm = opts.body instanceof FormData;
  const res = await fetch(url, {
    method,
    headers: { ...(opts.body && !isForm ? { "Content-Type": "application/json" } : {}), ...opts.headers },
    body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const issue = data.issues?.[0];
    const text = serverText(data, tNow().errors.requestFailed(res.status));
    throw Object.assign(new Error(issue ? `${text}: ${issue.path?.join(".")} ${issue.message}` : text), { status: res.status, data });
  }
  return data as T;
}

const keyHeader = (editKey: string): Record<string, string> => (editKey ? { "x-edit-key": editKey } : {});

export interface EditPayload {
  quiz: QuizFull;
  media: MediaInfo[];
  role: QuizRole;
  /** Owner (or a quiz from before accounts): the links; null for someone with the shared edit link. */
  sharing: QuizSharing | null;
  /** Review for the public list (matters only while the quiz is marked public). */
  review: QuizReview;
  /** Files an admin removed from this quiz, newest first. */
  removals: MediaRemovalInfo[];
}

/** A quiz as the admin reads it before approving. */
export interface AdminQuizPayload {
  quiz: QuizFull;
  media: MediaInfo[];
  review: QuizReview;
  owner: string | null;
  flags: AdminQuizRow["flags"];
}

export interface AdminMediaLookup {
  media: MediaInfo & { createdAt: string };
  quiz: { id: string; title: string; isPublic: boolean; owner: string | null };
}

export type AdminUserPatch = Partial<Pick<AdminUserRow, "isAdmin" | "unlimited" | "quizLimit" | "storageLimitMb" | "liveGameLimit">>;

export const api = {
  me: () => request<MeResponse>("GET", "/api/auth/me"),
  logout: () => request<void>("POST", "/api/auth/logout"),
  publicQuizzes: () => request<QuizSummary[]>("GET", "/api/quizzes/public"),
  myQuizzes: () => request<QuizSummary[]>("GET", "/api/quizzes/mine"),
  createQuiz: (title: string) => request<{ id: string; title: string }>("POST", "/api/quizzes", { body: { title } }),
  claimQuiz: (id: string, editKey: string) => request<{ ok: true }>("POST", `/api/quizzes/${id}/claim`, { headers: keyHeader(editKey) }),
  setSharing: (id: string, patch: { editLinkOn?: boolean; hostLinkOn?: boolean; resetEditKey?: boolean; resetHostKey?: boolean }) =>
    request<QuizSharing>("PATCH", `/api/quizzes/${id}/sharing`, { body: patch }),
  summary: (id: string, key: string) =>
    request<QuizSummary>("GET", `/api/quizzes/${id}/summary`, { headers: key ? { "x-host-key": key } : {} }),
  loadForEdit: (id: string, editKey: string) => request<EditPayload>("GET", `/api/quizzes/${id}/edit`, { headers: keyHeader(editKey) }),
  saveQuiz: (id: string, editKey: string, quiz: QuizInput) =>
    request<{ quiz: QuizFull; review: QuizReview }>("PUT", `/api/quizzes/${id}`, { body: quiz, headers: keyHeader(editKey) }),
  deleteQuiz: (id: string, editKey: string) => request<void>("DELETE", `/api/quizzes/${id}`, { headers: keyHeader(editKey) }),
  /** Uploads a file; for the first music, video or 3D model, asks the uploader to confirm their rights and tries again. */
  uploadMedia: async (id: string, editKey: string, file: File): Promise<MediaInfo> => {
    const send = (confirmed: boolean) => {
      const form = new FormData();
      form.append("file", file);
      return request<MediaInfo>("POST", `/api/quizzes/${id}/media`, { body: form, headers: { ...keyHeader(editKey), ...(confirmed ? { "x-rights-confirmed": "1" } : {}) } });
    };
    // Ask before sending a large file that the server would refuse.
    if ((/^(audio|video)\//.test(file.type) || /\.glb$/i.test(file.name)) && !me?.user?.rightsConfirmed && !rightsConfirmedHere()) {
      if (!(await askRights())) throw new Error(tNow().rights.cancelled);
      const m = await send(true);
      refreshMe();
      return m;
    }
    try {
      return await send(rightsConfirmedHere());
    } catch (e: any) {
      if (!e?.data?.needsRights) throw e;
      if (!(await askRights())) throw new Error(tNow().rights.cancelled);
      const m = await send(true);
      refreshMe();
      return m;
    }
  },
  deleteMedia: (id: string, editKey: string, mediaId: string) =>
    request<void>("DELETE", `/api/quizzes/${id}/media/${mediaId}`, { headers: keyHeader(editKey) }),
  presets: {
    list: () => request<PersonalPreset[]>("GET", "/api/presets"),
    create: async (name: string, theme: PresetTheme, files: { id: string; originalName: string; mimeType: string; blob: Blob }[]) => {
      const form = new FormData();
      form.append("name", name);
      form.append("theme", JSON.stringify(theme));
      form.append("ids", JSON.stringify(files.map((f) => f.id)));
      for (const f of files) form.append("files", new File([f.blob], f.originalName, { type: f.mimeType }));
      await request("POST", "/api/presets", { body: form });
    },
    rename: (id: string, name: string) => request<{ ok: true }>("PATCH", `/api/presets/${id}`, { body: { name } }),
    remove: (id: string) => request<void>("DELETE", `/api/presets/${id}`),
  },
  reports: () => request<ReportSummary[]>("GET", "/api/reports"),
  quizReports: (quizId: string) => request<QuizReports>("GET", `/api/reports/quiz/${encodeURIComponent(quizId)}`),
  report: (id: string) => request<GameReport>("GET", `/api/reports/${encodeURIComponent(id)}`),
  deleteReport: (id: string) => request<void>("DELETE", `/api/reports/${encodeURIComponent(id)}`),
  admin: {
    quizzes: (status: ReviewStatus) => request<AdminQuizRow[]>("GET", `/api/admin/quizzes?status=${status}`),
    quiz: (id: string) => request<AdminQuizPayload>("GET", `/api/admin/quizzes/${id}`),
    review: (id: string, approve: boolean, note = "") => request<{ ok: true }>("POST", `/api/admin/quizzes/${id}/review`, { body: { approve, note } }),
    users: () => request<AdminUsersResponse>("GET", "/api/admin/users"),
    status: () => request<AdminStatus>("GET", "/api/admin/status"),
    setUser: (id: string, patch: AdminUserPatch) => request<{ ok: true }>("PATCH", `/api/admin/users/${id}`, { body: patch }),
    media: (mediaId: string) => request<AdminMediaLookup>("GET", `/api/admin/media/${encodeURIComponent(mediaId)}`),
    removeMedia: (mediaId: string, reason: string) => request<void>("DELETE", `/api/admin/media/${encodeURIComponent(mediaId)}`, { body: { reason } }),
  },
};

// ---------- the signed-in account ----------

let me: MeResponse | null = null;
let mePromise: Promise<MeResponse> | null = null;
const meListeners = new Set<(m: MeResponse) => void>();

/** Reloads who is signed in (after signing out, creating or deleting a quiz, …). */
export function refreshMe(): Promise<MeResponse> {
  mePromise = api
    .me()
    .catch((): MeResponse => ({ user: null, github: false, devLogin: false }))
    .then((m) => {
      me = m;
      meListeners.forEach((f) => f(m));
      return m;
    });
  return mePromise;
}

/** Who is signed in; null while loading. */
export function useMe(): MeResponse | null {
  const [value, setValue] = useState<MeResponse | null>(me);
  useEffect(() => {
    meListeners.add(setValue);
    if (!mePromise) refreshMe();
    else if (me) setValue(me);
    return () => {
      meListeners.delete(setValue);
    };
  }, []);
  return value;
}

/** Address that signs in with GitHub and comes back to `returnTo` (default: this page). */
export function signInUrl(returnTo = window.location.pathname + window.location.search) {
  return `/api/auth/github?return=${encodeURIComponent(returnTo)}`;
}

// ---------- confirming the right to use uploaded music and videos ----------
// The server asks once per account (or, without an account, once per browser) before the first music
// or video upload. RightsDialog (mounted in main.tsx) shows the question.

const RIGHTS_KEY = "audquiz.rightsConfirmed";
/** Without an account (a quiz from before accounts): this browser already confirmed. */
const rightsConfirmedHere = () => !me?.user && localStorage.getItem(RIGHTS_KEY) === "1";

let rightsAsker: ((answer: (ok: boolean) => void) => void) | null = null;
export function setRightsAsker(fn: typeof rightsAsker) {
  rightsAsker = fn;
}
function askRights(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!rightsAsker) return resolve(confirm(tNow().rights.question));
    rightsAsker((ok) => {
      if (ok && !me?.user) localStorage.setItem(RIGHTS_KEY, "1");
      resolve(ok);
    });
  });
}

export async function signOut() {
  await api.logout();
  await refreshMe();
}

// ---------- media kept on this device (device-only quizzes) ----------
// The server sends media addresses as /media/<id>. For a device-only quiz the files live in this
// browser, so the host screen swaps those addresses for local ones (see localQuizzes.ts).

const localMedia = new Map<string, string>();

export function setLocalMediaUrls(urls: Map<string, string>) {
  localMedia.clear();
  urls.forEach((url, id) => localMedia.set(id, url));
}

/** The address to load a piece of media from. */
export function mediaSrc(url: string): string;
export function mediaSrc(url: string | null | undefined): string | null;
export function mediaSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/^\/media\/(local-[\w-]+)$/);
  return m ? localMedia.get(m[1]) ?? url : url;
}

// ---------- realtime ----------

let socket: Socket | null = null;
export function getSocket(): Socket {
  if (!socket) {
    // Phones drop connections while asleep or idle: retry quickly rather than backing off for seconds.
    socket = io({ transports: ["websocket", "polling"], reconnectionDelay: 250, reconnectionDelayMax: 2000 });
    socket.on("connect", syncClock);
    for (const ev of ["visibilitychange", "pageshow", "focus", "online"]) {
      (ev === "visibilitychange" ? document : window).addEventListener(ev, checkConnection);
    }
  }
  return socket;
}

/**
 * When the page comes back into view (phone unlocked, tab switched back), make sure the connection is
 * really alive: a socket can look connected while the browser had frozen or dropped it. A dead one is
 * replaced at once, and reconnecting re-sends the current game state (Play.tsx resumes on "connect").
 */
let checking = false;
function checkConnection() {
  if (!socket || document.visibilityState !== "visible" || checking) return;
  if (!socket.connected) {
    socket.connect();
    return;
  }
  checking = true;
  socket.timeout(1500).emit("time", (err: unknown) => {
    checking = false;
    if (err && socket) socket.disconnect().connect();
  });
}

// ---------- clock sync ----------
// Every device estimates (server clock - its own clock) from a few round trips, keeping the one with
// the shortest round trip, so countdowns agree across the projector and phones regardless of network delay.

let clockOffset: number | null = null; // ms to add to Date.now() to get server time
let bestRtt = Infinity;
const offsetListeners = new Set<() => void>();

function sampleClock(): Promise<void> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    getSocket().timeout(3000).emit("time", (err: unknown, serverTime: number) => {
      const t1 = Date.now();
      if (!err && typeof serverTime === "number") {
        const rtt = t1 - t0;
        // A fresher sample replaces a much older one even if slightly slower (clocks drift).
        if (rtt <= bestRtt + 20 || clockOffset === null) {
          bestRtt = Math.min(bestRtt, rtt);
          clockOffset = serverTime + rtt / 2 - t1;
          offsetListeners.forEach((f) => f());
        }
      }
      resolve();
    });
  });
}

async function syncClock() {
  bestRtt = Infinity; // new connection, maybe a new network path
  for (let i = 0; i < 5; i++) {
    await sampleClock();
    await new Promise((r) => setTimeout(r, 150));
  }
}

// Re-check now and then (phones sleep, clocks drift).
setInterval(() => socket?.connected && sampleClock(), 30_000);

/** Set by the host page while it's open: ties this screen to its game again; false if it can't. */
let rejoinGame: (() => Promise<boolean>) | null = null;
export function setHostRejoin(fn: (() => Promise<boolean>) | null) {
  rejoinGame = fn;
}

/**
 * Sends a command and waits for the answer. A click made while reconnecting reaches the server before
 * this screen has its game back and is refused as "notHosting": take the game back and send it again.
 */
export async function emit<T = any>(event: string, payload: unknown = {}): Promise<Ack<T>> {
  const ack = await send<T>(event, payload);
  if (!ack.ok && ack.code === "notHosting" && rejoinGame && (await rejoinGame())) return send<T>(event, payload);
  return ack;
}

function send<T>(event: string, payload: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    getSocket().timeout(8000).emit(event, payload, (err: unknown, ack: Ack<T>) => {
      // Refusals arrive with a code: show them in this screen's language.
      if (err) resolve({ ok: false, code: "connection", error: serverText({ code: "connection" }) });
      else resolve(ack.ok ? ack : { ...ack, error: serverText(ack) });
    });
  });
}

/**
 * Seconds left until a server deadline. Uses the measured clock offset; until the first
 * measurement arrives, falls back to the timestamp of the latest state update.
 */
export function useCountdown(endsAt: number | null, serverNow: number): number | null {
  const fallback = useMemo(() => serverNow - Date.now(), [serverNow]);
  const [, setVersion] = useState(0);
  useEffect(() => {
    const f = () => setVersion((v) => v + 1);
    offsetListeners.add(f);
    return () => void offsetListeners.delete(f);
  }, []);
  const offset = clockOffset ?? fallback;
  const compute = () => (endsAt === null ? null : Math.max(0, Math.ceil((endsAt - (Date.now() + offset)) / 1000)));
  const [seconds, setSeconds] = useState(compute);
  useEffect(() => {
    setSeconds(compute());
    if (endsAt === null) return;
    // Checked often so devices flip seconds together; React only re-renders when the number changes.
    const t = setInterval(() => setSeconds(compute()), 50);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt, offset]);
  return endsAt === null ? null : seconds;
}

export function themeStyle(theme: Theme): React.CSSProperties {
  return themeToCssVars(theme) as React.CSSProperties;
}

export const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];
export const OPTION_SHAPES = ["▲", "◆", "●", "■", "★", "⬟"];

// ---------- join address (QR code) ----------

let siteConfig: Promise<SiteConfig> | null = null;

/** The server's site settings (join address, legal details), fetched once. */
export function loadSiteConfig(): Promise<SiteConfig> {
  siteConfig ??= fetch("/api/config")
    .then((r) => r.json())
    .catch((): SiteConfig => ({ publicUrl: "", legal: { name: "", email: "" } }));
  return siteConfig;
}

export function useSiteConfig(): SiteConfig | null {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  useEffect(() => {
    loadSiteConfig().then(setConfig);
  }, []);
  return config;
}

/** Origin players use to join: the server's PUBLIC_URL setting, else this browser's address. */
export function usePublicOrigin(): string {
  const config = useSiteConfig();
  return config?.publicUrl || window.location.origin;
}
