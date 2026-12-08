import { io, type Socket } from "socket.io-client";
import { useEffect, useMemo, useState } from "react";
import type { Ack, QuizSummary, QuizFull, QuizInput, MediaInfo, Theme } from "../../shared/types";
import { themeToCssVars } from "../../shared/types";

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

// ---------- quizzes created in this browser (no accounts yet) ----------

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
    throw new Error(issue ? `${data.error}: ${issue.path?.join(".")} ${issue.message}` : data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  publicQuizzes: () => request<QuizSummary[]>("GET", "/api/quizzes/public"),
  createQuiz: (title: string) =>
    request<{ id: string; title: string; editKey: string; hostKey: string }>("POST", "/api/quizzes", { body: { title } }),
  summary: (id: string, key: string) =>
    request<QuizSummary>("GET", `/api/quizzes/${id}/summary`, { headers: key ? { "x-host-key": key } : {} }),
  loadForEdit: (id: string, editKey: string) =>
    request<{ quiz: QuizFull; hostKey: string; media: MediaInfo[] }>("GET", `/api/quizzes/${id}/edit`, { headers: { "x-edit-key": editKey } }),
  saveQuiz: (id: string, editKey: string, quiz: QuizInput) =>
    request<{ quiz: QuizFull }>("PUT", `/api/quizzes/${id}`, { body: quiz, headers: { "x-edit-key": editKey } }),
  deleteQuiz: (id: string, editKey: string) => request<void>("DELETE", `/api/quizzes/${id}`, { headers: { "x-edit-key": editKey } }),
  uploadMedia: (id: string, editKey: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<MediaInfo>("POST", `/api/quizzes/${id}/media`, { body: form, headers: { "x-edit-key": editKey } });
  },
  deleteMedia: (id: string, editKey: string, mediaId: string) =>
    request<void>("DELETE", `/api/quizzes/${id}/media/${mediaId}`, { headers: { "x-edit-key": editKey } }),
};

// ---------- realtime ----------

let socket: Socket | null = null;
export function getSocket(): Socket {
  if (!socket) socket = io({ transports: ["websocket", "polling"] });
  return socket;
}

export function emit<T = any>(event: string, payload: unknown = {}): Promise<Ack<T>> {
  return new Promise((resolve) => {
    getSocket().timeout(8000).emit(event, payload, (err: unknown, ack: Ack<T>) => {
      resolve(err ? { ok: false, error: "Connection problem, please try again" } : ack);
    });
  });
}

/** Seconds left until a server deadline, corrected for clock difference. */
export function useCountdown(endsAt: number | null, serverNow: number): number | null {
  // serverNow arrives with every state update; recompute the clock offset each time.
  const offset = useMemo(() => serverNow - Date.now(), [serverNow]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (endsAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [endsAt]);
  if (endsAt === null) return null;
  return Math.max(0, Math.ceil((endsAt - (now + offset)) / 1000));
}

export function themeStyle(theme: Theme): React.CSSProperties {
  return themeToCssVars(theme) as React.CSSProperties;
}

export const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];
export const OPTION_SHAPES = ["▲", "◆", "●", "■", "★", "⬟"];

// ---------- join address (QR code) ----------

let publicOrigin: Promise<string> | null = null;

/** Origin players use to join: the server's PUBLIC_URL setting, else this browser's address. */
export function usePublicOrigin(): string {
  const [origin, setOrigin] = useState(window.location.origin);
  useEffect(() => {
    publicOrigin ??= fetch("/api/config")
      .then((r) => r.json())
      .then((c: { publicUrl?: string }) => c.publicUrl || window.location.origin)
      .catch(() => window.location.origin);
    publicOrigin.then(setOrigin);
  }, []);
  return origin;
}
