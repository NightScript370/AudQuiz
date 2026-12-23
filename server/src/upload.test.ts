// Test of the media upload route, without a database: npx tsx src/upload.test.ts
// The real Express route runs; only the few database calls it makes are replaced by the records below.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

// Set before the server's code loads (.env doesn't replace them): a folder of our own for the files, and
// a database address that goes nowhere, so a call missing below fails instead of reaching a real database.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audquiz-upload-test-"));
process.env.UPLOAD_DIR = dir;
process.env.MAX_UPLOAD_MB = "1";
process.env.FREE_STORAGE_MB = "100";
process.env.DATABASE_URL = "postgresql://nobody@127.0.0.1:1/none";

const express = (await import("express")).default;
const { prisma } = await import("./db");
const { quizzesRouter } = await import("./routes/quizzes");

// ---------- records ----------

const newUser = (id: string) => ({ id, unlimited: false, storageLimitMb: null as number | null, rightsConfirmedAt: null as Date | null });
const users = { owner: newUser("owner"), stranger: newUser("stranger") };
const quizzes = [
  { id: "owned", ownerId: "owner", editKey: "edit-key", editLinkOn: true },
  { id: "legacy", ownerId: null, editKey: "old-key", editLinkOn: true },
];
let media: { id: string; quizId: string; originalName: string; storedName: string; mimeType: string; size: number }[] = [];
const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

const tables = {
  session: {
    findUnique: async ({ where }: any) => {
      const user = Object.values(users).find((u) => hash(`${u.id}-token`) === where.id);
      return user ? { id: where.id, expiresAt: new Date(Date.now() + 60_000), user: { ...user } } : null;
    },
  },
  user: {
    findUnique: async ({ where }: any) => users[where.id as keyof typeof users] ?? null,
    update: async ({ where, data }: any) => Object.assign(users[where.id as keyof typeof users], data),
  },
  quiz: { findUnique: async ({ where }: any) => quizzes.find((q) => q.id === where.id) ?? null },
  presetFile: { aggregate: async () => ({ _sum: { size: null } }) },
  mediaFile: {
    aggregate: async ({ where }: any) => {
      const mine = media.filter((m) => (where.quizId ? m.quizId === where.quizId : quizzes.find((q) => q.id === m.quizId)?.ownerId === where.quiz.ownerId));
      return { _sum: { size: mine.reduce((n, m) => n + m.size, 0) || null } };
    },
    create: async ({ data }: any) => {
      const row = { id: `m${media.length + 1}`, ...data };
      media.push(row);
      return row;
    },
  },
};
for (const [name, value] of Object.entries(tables)) Object.defineProperty(prisma, name, { value });

// ---------- helpers ----------

const server = http.createServer(express().use("/api/quizzes", quizzesRouter));
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function send(name: string, content: string | Uint8Array<ArrayBuffer>, o: { type?: string; as?: string; key?: string; confirm?: boolean; quiz?: string } = {}) {
  const form = new FormData();
  form.append("file", new Blob([content], { type: o.type ?? "" }), name);
  const res = await fetch(`${base}/api/quizzes/${o.quiz ?? "owned"}/media`, {
    method: "POST",
    body: form,
    headers: {
      ...(o.as ? { cookie: `aq_session=${o.as}-token` } : {}),
      ...(o.key ? { "x-edit-key": o.key } : {}),
      ...(o.confirm ? { "x-rights-confirmed": "1" } : {}),
    },
  });
  return { status: res.status, body: (await res.json()) as any };
}

/** Starts the next case from nothing uploaded and nothing confirmed. */
function reset() {
  media = [];
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f));
  for (const u of Object.values(users)) Object.assign(u, newUser(u.id));
}

/** The upload was refused and left nothing behind, on disk or in the database. */
async function refused(sent: ReturnType<typeof send>, status: number, code: string) {
  const r = await sent;
  assert.deepEqual([r.status, r.body.code], [status, code]);
  assert.deepEqual(media, [], "no record of a refused file");
  assert.deepEqual(fs.readdirSync(dir), [], "a refused file is deleted");
  reset();
  return r;
}

const GLB = "glTF and the rest of the model";
const PNG = { type: "image/png", as: "owner" };
const owner = { as: "owner" };

try {
  // 3D models: refused until the uploader confirms their rights, then remembered for the account.
  const asked = await refused(send("bot.glb", GLB, owner), 409, "confirmRights");
  assert.equal(asked.body.needsRights, true, "the browser asks on this flag");
  const first = await send("bot.glb", GLB, { ...owner, confirm: true });
  assert.equal(first.status, 201);
  assert.equal(first.body.mimeType, "model/gltf-binary", "known by its extension: browsers send no type");
  assert.ok(users.owner.rightsConfirmedAt, "remembered");
  assert.equal((await send("BOT.GLB", GLB, owner)).status, 201, "not asked twice; capitals are fine");
  assert.equal(fs.readFileSync(path.join(dir, media[0].storedName), "utf8"), GLB, "stored unchanged");
  assert.equal(media.length, 2);
  reset();

  // A .glb must hold a 3D model, whatever type the browser claims.
  await refused(send("fake.glb", "<html>not a model</html>", { ...owner, confirm: true }), 400, "badFileType");
  await refused(send("fake.glb", "gl", { ...owner, confirm: true, type: "model/gltf-binary" }), 400, "badFileType");
  await refused(send("empty.glb", "", { ...owner, confirm: true }), 400, "badFileType");

  // Music and videos ask as well; pictures and fonts don't.
  await refused(send("song.mp3", "x", { ...owner, type: "audio/mpeg" }), 409, "confirmRights");
  await refused(send("clip.mp4", "x", { ...owner, type: "video/mp4" }), 409, "confirmRights");
  assert.equal((await send("cat.png", "x", PNG)).status, 201);
  assert.equal((await send("font.woff2", "x", owner)).body.mimeType, "font/woff2");
  assert.equal(users.owner.rightsConfirmedAt, null, "a picture confirms nothing");
  reset();

  // Types that aren't accepted.
  await refused(send("page.html", "x", { ...owner, type: "text/html" }), 400, "badFileType");
  await refused(send("drawing.svg", "x", { ...owner, type: "image/svg+xml" }), 400, "badFileType");
  await refused(send("scene.gltf", "{}", { ...owner, type: "model/gltf+json" }), 400, "badFileType");

  // Too large for one file, and no room left in the account.
  const mb = 1024 * 1024;
  await refused(send("big.png", new Uint8Array(mb + 1), PNG), 400, "fileTooBig");
  users.owner.storageLimitMb = 0;
  await refused(send("cat.png", "x", PNG), 409, "storageFull");
  users.owner.storageLimitMb = 1;
  assert.equal((await send("a.png", new Uint8Array(mb - 10), PNG)).status, 201);
  assert.equal((await send("b.png", new Uint8Array(11), PNG)).body.code, "storageFull", "one byte too many");
  assert.equal(fs.readdirSync(dir).length, 1, "only the first file is kept");
  assert.equal((await send("c.png", new Uint8Array(10), PNG)).status, 201, "exactly full");
  reset();

  // Who may upload: the owner, someone with the edit link, and the key of a quiz from before accounts.
  await refused(send("cat.png", "x", { type: "image/png" }), 403, "noEditAccess");
  await refused(send("cat.png", "x", { ...PNG, as: "stranger" }), 403, "noEditAccess");
  await refused(send("cat.png", "x", { type: "image/png", key: "wrong-key" }), 403, "noEditAccess");
  await refused(send("cat.png", "x", { ...PNG, quiz: "missing" }), 404, "quizNotFound");
  assert.equal((await send("bot.glb", GLB, { as: "stranger", key: "edit-key", confirm: true })).status, 201);
  assert.ok(users.stranger.rightsConfirmedAt && !users.owner.rightsConfirmedAt, "the uploader confirms, not the quiz's owner");
  reset();
  await refused(send("bot.glb", GLB, { quiz: "legacy", key: "old-key" }), 409, "confirmRights");
  assert.equal((await send("bot.glb", GLB, { quiz: "legacy", key: "old-key", confirm: true })).status, 201);
  await send("bot.glb", GLB, { quiz: "legacy", key: "old-key" }).then((r) => assert.equal(r.status, 409, "without an account it can't be remembered"));

  console.log("media uploads: all assertions passed");
} finally {
  server.closeAllConnections();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
