// Device-only quizzes: kept in this browser (IndexedDB), never stored on the server.
// Hosting one sends its questions to the server for that game only; its media stays here.
import {
  DEFAULT_THEME,
  FONT_EXTENSIONS,
  cleanThemeMedia,
  mediaKindOf,
  type MediaInfo,
  type QuizFull,
  type QuizInput,
} from "../../shared/types";
import { api } from "./lib";

/** Same cap as the server's default, so a device-only quiz can later be saved to an account. */
export const LOCAL_MAX_UPLOAD_MB = 20;

export const isLocalId = (id: string) => id.startsWith("local-");

export interface LocalQuizMeta {
  id: string;
  title: string;
  questionCount: number;
  updatedAt: string;
}

interface QuizRecord {
  id: string;
  title: string;
  input: QuizInput;
  createdAt: string;
  updatedAt: string;
}

interface MediaRecord {
  id: string;
  quizId: string;
  originalName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  createdAt: string;
}

/** A random id; works on plain-http addresses too (crypto.randomUUID needs HTTPS). */
function newLocalId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return "local-" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------- IndexedDB ----------

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open("audquiz", 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore("quizzes", { keyPath: "id" });
        d.createObjectStore("media", { keyPath: "id" }).createIndex("quizId", "quizId");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("This browser can't store quizzes"));
    });
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function store(name: "quizzes" | "media", mode: IDBTransactionMode = "readonly") {
  return (await db()).transaction(name, mode).objectStore(name);
}

const getQuiz = async (id: string) => (await done((await store("quizzes")).get(id))) as QuizRecord | undefined;
const putQuiz = async (r: QuizRecord) => done((await store("quizzes", "readwrite")).put(r));
const mediaOf = async (quizId: string) =>
  ((await done((await store("media")).index("quizId").getAll(quizId))) as MediaRecord[]).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

// ---------- quizzes ----------

export function blankQuiz(title: string): QuizInput {
  return {
    title,
    description: "",
    isPublic: false,
    mode: "classic",
    theme: DEFAULT_THEME,
    music: {},
    transition: "fade",
    shuffleQuestions: false,
    shuffleSegments: false,
    royaleAuto: null,
    questions: [],
    segments: [],
  };
}

export async function listLocalQuizzes(): Promise<LocalQuizMeta[]> {
  try {
    const all = (await done((await store("quizzes")).getAll())) as QuizRecord[];
    return all
      .map((r) => ({ id: r.id, title: r.title, questionCount: r.input.questions.length, updatedAt: r.updatedAt }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

export async function createLocalQuiz(title: string): Promise<string> {
  const now = new Date().toISOString();
  const id = newLocalId();
  await putQuiz({ id, title, input: blankQuiz(title), createdAt: now, updatedAt: now });
  return id;
}

/** The stored quiz in the shape the editor and host screen use (ids filled in, media kinds resolved). */
function toFull(r: QuizRecord, media: MediaRecord[]): QuizFull {
  const kinds = new Map(media.map((m) => [m.id, mediaKindOf(m.mimeType)]));
  const input = scrubMissingMedia(r.input, new Set(kinds.keys()));
  let n = 0;
  const id = () => `${r.id}-${n++}`;
  return {
    ...input,
    isPublic: false,
    id: r.id,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    segments: input.segments.map((s) => ({ ...s, id: s.id ?? id() })),
    questions: input.questions.map((q) => ({
      ...q,
      id: q.id ?? id(),
      mediaKind: (q.mediaId && kinds.get(q.mediaId)) || null,
      options: q.options.map((o) => ({ ...o, id: o.id ?? id() })),
    })),
  };
}

/** Addresses for this quiz's files in this browser; the previous ones are released. */
let liveUrls: string[] = [];
function mediaInfos(media: MediaRecord[]): MediaInfo[] {
  liveUrls.forEach((u) => URL.revokeObjectURL(u));
  liveUrls = [];
  return media.map((m) => {
    const url = URL.createObjectURL(m.blob);
    liveUrls.push(url);
    return { id: m.id, originalName: m.originalName, mimeType: m.mimeType, size: m.size, url };
  });
}

export async function loadLocalQuiz(id: string): Promise<{ quiz: QuizFull; media: MediaInfo[] }> {
  const r = await getQuiz(id);
  if (!r) throw new Error("This quiz isn't on this device. Device-only quizzes stay in the browser that made them.");
  const media = await mediaOf(id);
  return { quiz: toFull(r, media), media: mediaInfos(media) };
}

export async function saveLocalQuiz(id: string, input: QuizInput): Promise<QuizFull> {
  const r = await getQuiz(id);
  if (!r) throw new Error("This quiz is no longer on this device");
  const next: QuizRecord = { ...r, title: input.title, input: { ...input, isPublic: false }, updatedAt: new Date().toISOString() };
  await putQuiz(next);
  return toFull(next, await mediaOf(id));
}

export async function deleteLocalQuiz(id: string) {
  const media = await mediaOf(id);
  const tx = (await db()).transaction(["quizzes", "media"], "readwrite");
  tx.objectStore("quizzes").delete(id);
  media.forEach((m) => tx.objectStore("media").delete(m.id));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- media ----------

/** The file's type; fonts are recognized by extension, since browsers often give none for them. */
function fileMime(file: File) {
  const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
  return FONT_EXTENSIONS[ext] ?? file.type;
}

export async function addLocalMedia(quizId: string, file: File): Promise<MediaInfo> {
  const mimeType = fileMime(file);
  if (!mediaKindOf(mimeType)) throw new Error("Please choose a picture (PNG, JPEG, GIF, WebP, AVIF), a video (MP4, WebM, Ogg), an audio file or a font (WOFF2, WOFF, TTF, OTF)");
  if (file.size > LOCAL_MAX_UPLOAD_MB * 1024 * 1024) throw new Error(`File is larger than ${LOCAL_MAX_UPLOAD_MB} MB`);
  const rec: MediaRecord = {
    id: newLocalId(),
    quizId,
    originalName: file.name.slice(0, 200),
    mimeType,
    size: file.size,
    blob: file,
    createdAt: new Date().toISOString(),
  };
  await done((await store("media", "readwrite")).put(rec));
  const url = URL.createObjectURL(file);
  liveUrls.push(url);
  return { id: rec.id, originalName: rec.originalName, mimeType, size: rec.size, url };
}

/** Deletes a file and removes it from everywhere the saved quiz used it. */
export async function deleteLocalMedia(quizId: string, mediaId: string) {
  await done((await store("media", "readwrite")).delete(mediaId));
  const r = await getQuiz(quizId);
  if (r) {
    const left = new Set((await mediaOf(quizId)).map((m) => m.id));
    await putQuiz({ ...r, input: scrubMissingMedia(r.input, left) });
  }
}

/**
 * Drops references to files that are gone: music slots using them disappear, pictures become empty,
 * and the theme's background pictures are tidied like on the server.
 */
export function scrubMissingMedia(input: QuizInput, ids: Set<string>): QuizInput {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const o = v as Record<string, unknown>;
    if (typeof o.mediaId === "string" && "loop" in o && !ids.has(o.mediaId)) return undefined; // a music slot
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) {
      if ((k === "mediaId" || k === "fontMediaId") && typeof x === "string") out[k] = ids.has(x) ? x : null;
      else if (k === "mediaIds" && Array.isArray(x)) out[k] = x.filter((id) => typeof id === "string" && ids.has(id));
      else {
        const w = walk(x);
        if (w !== undefined) out[k] = w;
      }
    }
    return out;
  };
  const clean = walk(input) as QuizInput;
  const images = new Set([...ids]); // kinds are checked again when hosting; here only presence matters
  return { ...clean, theme: cleanThemeMedia(clean.theme, images, images) };
}

/** What the server needs to host this quiz: its content and the types of its files (not the files). */
export async function localQuizForHosting(id: string): Promise<{ quiz: QuizInput; media: { id: string; mimeType: string }[]; title: string; urls: Map<string, string> }> {
  const r = await getQuiz(id);
  if (!r) throw new Error("This quiz isn't on this device. Device-only quizzes stay in the browser that made them.");
  const media = await mediaOf(id);
  const infos = mediaInfos(media);
  return {
    title: r.title,
    quiz: scrubMissingMedia(r.input, new Set(media.map((m) => m.id))),
    media: media.map((m) => ({ id: m.id, mimeType: m.mimeType })),
    urls: new Map(infos.map((m) => [m.id, m.url])),
  };
}

export async function localSummary(id: string) {
  const r = await getQuiz(id);
  if (!r) throw new Error("This quiz isn't on this device. Device-only quizzes stay in the browser that made them.");
  return { id, title: r.title, description: r.input.description, isPublic: false, questionCount: r.input.questions.length, updatedAt: r.updatedAt };
}

/**
 * Moves a device-only quiz into the signed-in account: creates it on the server, uploads its files,
 * saves the content pointing at the uploaded files, then removes the copy on this device.
 * If anything fails, the half-made server copy is deleted and the device copy is kept.
 */
export async function saveLocalToAccount(id: string, onProgress?: (text: string) => void): Promise<string> {
  const r = await getQuiz(id);
  if (!r) throw new Error("This quiz is no longer on this device");
  const media = await mediaOf(id);
  const created = await api.createQuiz(r.title || "Untitled quiz");
  try {
    let json = JSON.stringify(scrubMissingMedia(r.input, new Set(media.map((m) => m.id))));
    for (const [i, m] of media.entries()) {
      onProgress?.(`Uploading file ${i + 1} of ${media.length}…`);
      const uploaded = await api.uploadMedia(created.id, "", new File([m.blob], m.originalName, { type: m.mimeType }));
      json = json.split(JSON.stringify(m.id)).join(JSON.stringify(uploaded.id));
    }
    onProgress?.("Saving…");
    await api.saveQuiz(created.id, "", { ...(JSON.parse(json) as QuizInput), isPublic: false });
  } catch (e) {
    await api.deleteQuiz(created.id, "").catch(() => {});
    throw e;
  }
  await deleteLocalQuiz(id);
  return created.id;
}

