// Test of the personal presets route, without a database: npx tsx src/presets.test.ts
// The real Express route runs; only the few database calls it makes are replaced by the records below.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

// Set before the server's code loads (see upload.test.ts).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audquiz-presets-test-"));
process.env.UPLOAD_DIR = dir;
process.env.MAX_UPLOAD_MB = "1";
process.env.FREE_STORAGE_MB = "1";
process.env.DATABASE_URL = "postgresql://nobody@127.0.0.1:1/none";

const express = (await import("express")).default;
const { prisma } = await import("./db");
const { presetsRouter } = await import("./routes/presets");
const { DEFAULT_THEME, MAX_PRESETS, presetTheme } = await import("../../shared/types");

// ---------- records ----------

const users = ["ann", "ben"].map((id) => ({ id, unlimited: false, storageLimitMb: null }));
let presets: any[] = [];
let files: any[] = [];
let n = 0;
const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const withFiles = (p: any) => p && { ...p, files: files.filter((f) => f.presetId === p.id) };
const mine = (where: any) => presets.filter((p) => (!where.id || p.id === where.id) && (!where.userId || p.userId === where.userId));
const tables = {
  session: {
    findUnique: async ({ where }: any) => {
      const user = users.find((u) => hash(`${u.id}-token`) === where.id);
      return user ? { id: where.id, expiresAt: new Date(Date.now() + 60_000), user } : null;
    },
  },
  mediaFile: { aggregate: async () => ({ _sum: { size: null } }) },
  preset: {
    findMany: async ({ where }: any) => mine(where).map(withFiles),
    findFirst: async ({ where }: any) => withFiles(mine(where)[0]) ?? null,
    count: async ({ where }: any) => mine(where).length,
    create: async ({ data }: any) => { const p = { id: `p${++n}`, ...data }; presets.push(p); return p; },
    update: async ({ where, data }: any) => withFiles(Object.assign(mine(where)[0], data)),
    updateMany: async ({ where, data }: any) => { const list = mine(where); list.forEach((p) => Object.assign(p, data)); return { count: list.length }; },
    delete: async ({ where }: any) => { presets = presets.filter((p) => p.id !== where.id); files = files.filter((f) => f.presetId !== where.id); },
  },
  presetFile: {
    aggregate: async ({ where }: any) => ({ _sum: { size: files.filter((f) => presets.find((p) => p.id === f.presetId)?.userId === where.preset.userId).reduce((s, f) => s + f.size, 0) || null } }),
    create: async ({ data }: any) => { const f = { id: `f${++n}`, ...data }; files.push(f); return f; },
    findFirst: async ({ where }: any) => files.find((f) => f.id === where.id && f.presetId === where.presetId && presets.find((p) => p.id === f.presetId)?.userId === where.preset.userId) ?? null,
  },
  $transaction: async (fn: any) => fn(prisma),
};
for (const [name, value] of Object.entries(tables)) Object.defineProperty(prisma, name, { value });

const server = http.createServer(express().use(express.json()).use("/api/presets", presetsRouter));
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/presets`;
const cookie = (as: string | null) => (as ? { cookie: `aq_session=${as}-token` } : undefined);

const PNG = { type: "image/png" };
const theme = {
  ...presetTheme(DEFAULT_THEME), fontMediaId: "font",
  backdrop: { pattern: null, falling: { mediaIds: ["a", "b"], size: 30, speed: 30, direction: "down", density: 5, opacity: 1 } },
};
async function save(as: string | null, o: { name?: string; theme?: unknown; ids?: string[]; files?: [string, string | Uint8Array<ArrayBuffer>, object?][] } = {}) {
  const form = new FormData();
  form.append("name", o.name ?? "Mine");
  form.append("theme", JSON.stringify(o.theme ?? theme));
  form.append("ids", JSON.stringify(o.ids ?? o.files?.map((f) => f[0].split(".")[0]) ?? []));
  for (const [name, content, type] of o.files ?? []) form.append("files", new Blob([content], type ?? PNG), name);
  const res = await fetch(base, { method: "POST", body: form, headers: cookie(as) });
  return { status: res.status, body: (await res.json()) as any };
}
const list = async (as: string) => (await (await fetch(base, { headers: cookie(as) })).json()) as any[];
const stored = () => fs.readdirSync(dir).length;

try {
  assert.equal((await save(null)).status, 401);

  // A preset gets its own copies; its theme points at them, and a file the theme doesn't use isn't kept.
  const made = await save("ann", { files: [["a.png", "AAA"], ["font.woff2", "FONT", { type: "" }], ["other.png", "x"]] });
  assert.equal(made.status, 201);
  assert.equal(made.body.media.length, 2);
  assert.equal(stored(), 2);
  const idOf = (name: string) => made.body.media.find((m: any) => m.originalName === name).id;
  assert.deepEqual(made.body.theme.backdrop.falling.mediaIds, [idOf("a.png")], "b wasn't sent");
  assert.equal(made.body.theme.fontMediaId, idOf("font.woff2"));

  // Only its owner sees it, its files included.
  assert.equal((await list("ann")).length, 1);
  assert.equal((await list("ben")).length, 0);
  const url = made.body.media[0].url.replace("/api/presets", base);
  assert.equal(await (await fetch(url, { headers: cookie("ann") })).text(), "AAA");
  assert.equal((await fetch(url, { headers: cookie("ben") })).status, 404);
  assert.equal((await fetch(url)).status, 401);
  const send = (as: string, method: string, body?: object) => fetch(`${base}/${made.body.id}`, { method, body: body && JSON.stringify(body), headers: { ...cookie(as), "Content-Type": "application/json" } });
  assert.equal((await send("ben", "PATCH", { name: "x" })).status, 404);
  assert.equal((await send("ben", "DELETE")).status, 404);
  assert.equal((await send("ann", "PATCH", { name: "  " })).status, 400);
  assert.equal((await send("ann", "PATCH", { name: "Renamed" })).status, 200);
  assert.equal((await list("ann"))[0].name, "Renamed");

  // Refused, leaving nothing behind: bad input, a wrong file type (skipped, so the ids don't match), too big, no room.
  assert.equal((await save("ben", { name: " " })).body.code, "invalidPreset");
  assert.equal((await save("ben", { theme: { background: 1 } })).body.code, "invalidPreset");
  assert.equal((await save("ben", { ids: ["a"] })).body.code, "invalidPreset");
  assert.equal((await save("ben", { files: [["a.mp3", "x", { type: "audio/mpeg" }]] })).body.code, "invalidPreset");
  assert.equal((await save("ben", { files: [["a.png", new Uint8Array(1024 * 1024 + 1)]] })).body.code, "fileTooBig");
  assert.equal((await save("ben", { files: [["a.png", new Uint8Array(600_000)], ["b.png", new Uint8Array(600_000)]] })).body.code, "storageFull");
  assert.equal(stored(), 2);
  assert.equal((await list("ben")).length, 0);

  // Deleting removes the files.
  assert.equal((await send("ann", "DELETE")).status, 204);
  assert.equal(stored(), 0);

  presets = Array.from({ length: MAX_PRESETS }, (_, i) => ({ id: `x${i}`, userId: "ben", name: "x", theme: {} }));
  assert.equal((await save("ben")).body.code, "presetLimit");
  console.log("personal presets: all assertions passed");
} finally {
  server.closeAllConnections();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
