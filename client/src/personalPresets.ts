// A person's own theme presets: in their account when signed in, otherwise in this browser (in a
// database of their own, so device-only quizzes aren't touched). Each preset holds copies of the
// files it uses; applying it copies them into the quiz through the editor's normal upload.
import { presetMediaIds, presetTheme, remapPresetMedia, MAX_PRESETS, type MediaInfo, type PersonalPreset, type PresetTheme, type Theme } from "../../shared/types";
import { api } from "./lib";
import { tNow } from "./i18n";

type StoredFile = Omit<MediaInfo, "url"> & { blob: Blob };
interface StoredPreset { id: string; name: string; theme: PresetTheme; files: StoredFile[]; createdAt: string }

function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("audquiz-presets", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("presets", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result.transaction("presets", mode).objectStore("presets"));
    req.onerror = () => reject(new Error(tNow().errors.noStorage));
  });
}
/** Runs one request, waits for it to be stored, and closes the database. */
async function run<T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const s = await store(mode);
  const req = ask(s);
  return new Promise((resolve, reject) => {
    s.transaction.oncomplete = () => { s.transaction.db.close(); resolve(req.result); };
    s.transaction.onabort = s.transaction.onerror = () => { s.transaction.db.close(); reject(new Error(tNow().errors.noStorage)); };
  });
}

let urls: string[] = [];
async function listLocal(): Promise<PersonalPreset[]> {
  const all = (await run("readonly", (s) => s.getAll())) as StoredPreset[];
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(({ id, name, theme, files }) => ({
    id, name, theme,
    media: files.map(({ blob, ...f }) => {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      return { ...f, url };
    }),
  }));
}

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

async function blobOf(m: MediaInfo): Promise<Blob> {
  const res = await fetch(m.url);
  if (!res.ok) throw new Error(tNow().errors.requestFailed(res.status));
  return res.blob();
}

async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  const [x, y] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map((v) => new Uint8Array(v));
  return x.every((v, i) => v === y[i]);
}

/** `account` = signed in: kept on the server; otherwise in this browser. */
export const personalPresets = {
  list: (account: boolean): Promise<PersonalPreset[]> => (account ? api.presets.list() : listLocal()),

  /** Saves the quiz's look with copies of the files it uses. */
  async save(account: boolean, name: string, from: Theme, media: MediaInfo[]): Promise<void> {
    const theme = presetTheme(from);
    const used = presetMediaIds(theme).flatMap((id) => media.find((m) => m.id === id) ?? []);
    const files = await Promise.all(used.map(async (m) => ({ id: m.id, originalName: m.originalName, mimeType: m.mimeType, size: m.size, blob: await blobOf(m) })));
    if (account) return api.presets.create(name, theme, files);
    if ((await run("readonly", (s) => s.count())) >= MAX_PRESETS) throw new Error(tNow().server.presetLimit({ max: MAX_PRESETS }));
    const kept = remapPresetMedia(theme, new Map(files.map((f) => [f.id, f.id])));
    await run("readwrite", (s) => s.put({ id: randomId(), name, theme: kept, files, createdAt: new Date().toISOString() } satisfies StoredPreset));
  },

  async rename(account: boolean, id: string, name: string): Promise<void> {
    if (account) return void (await api.presets.rename(id, name));
    const p = (await run("readonly", (s) => s.get(id))) as StoredPreset | undefined;
    if (p) await run("readwrite", (s) => s.put({ ...p, name }));
  },

  async remove(account: boolean, id: string): Promise<void> {
    if (account) return api.presets.remove(id);
    await run("readwrite", (s) => s.delete(id));
  },

  /** The preset's look for a quiz with these files; files the quiz doesn't have yet are uploaded to it. */
  async themeFor(preset: PersonalPreset, media: MediaInfo[], upload: (file: File) => Promise<MediaInfo>): Promise<PresetTheme> {
    const copies = new Map<string, string>();
    for (const m of preset.media) {
      const blob = await blobOf(m);
      let id: string | undefined;
      for (const have of media) {
        if (have.originalName === m.originalName && have.size === m.size && (await sameBytes(await blobOf(have), blob))) { id = have.id; break; }
      }
      copies.set(m.id, id ?? (await upload(new File([blob], m.originalName, { type: m.mimeType }))).id);
    }
    return remapPresetMedia(preset.theme, copies);
  },
};
