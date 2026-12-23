// A person's own theme presets. Each keeps its own copies of the pictures and font it uses, so it
// goes on working when the quiz it was saved from changes or is deleted. Only its owner sees it.
import { Router, type NextFunction, type Request, type Response } from "express";
import type { PresetFile, Preset, User } from "@prisma/client";
import fs from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../db";
import { config } from "../config";
import { currentUser, storageLimitOf, storageUsedBy } from "../auth";
import { limit, uploadLimiter } from "../limits";
import { uploadMime, uploader } from "../uploads";
import { presetThemeSchema } from "./quizzes";
import { msg, type ServerMessage } from "../../../shared/messages";
import { MAX_PRESETS, MAX_PRESET_FILES, MAX_PRESET_NAME_LENGTH, presetMediaIds, remapPresetMedia, type PersonalPreset, type PresetTheme } from "../../../shared/types";

export const presetsRouter = Router();

const nameSchema = z.string().trim().min(1).max(MAX_PRESET_NAME_LENGTH);

const toPreset = (p: Preset & { files: PresetFile[] }): PersonalPreset => ({
  id: p.id,
  name: p.name,
  theme: p.theme as unknown as PresetTheme,
  media: p.files.map((f) => ({ id: f.id, originalName: f.originalName, mimeType: f.mimeType, size: f.size, url: `/api/presets/${p.id}/files/${f.id}` })),
});

/** Runs a handler for the signed-in account only. */
const signedIn = (fn: (req: Request, res: Response, user: User) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json(msg("signIn"));
    await fn(req, res, user);
  } catch (e) {
    next(e);
  }
};

const removeFiles = (names: string[]) => Promise.all(names.map((n) => fs.rm(path.join(config.uploadDir, n), { force: true })));

presetsRouter.get("/", signedIn(async (_req, res, user) => {
  const presets = await prisma.preset.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, include: { files: true } });
  res.json(presets.map(toPreset));
}));

const files = uploader(MAX_PRESET_FILES, (kind) => kind === "image" || kind === "font").array("files", MAX_PRESET_FILES);

/** Form fields: `name`, `theme` (JSON), `ids` (JSON: the media id each file has in `theme`, in order) and the `files`. */
presetsRouter.post("/", limit(uploadLimiter, "uploads"), signedIn(async (req, res, user) => {
  const failed = await new Promise<unknown>((resolve) => files(req, res, resolve));
  const received = (req.files ?? []) as Express.Multer.File[];
  // Files that weren't kept are gone before the answer goes out.
  const refuse = async (status: number, error: ServerMessage) => {
    await removeFiles(received.map((f) => f.filename));
    res.status(status).json(error);
  };
  if (failed) {
    return refuse(400, failed instanceof multer.MulterError && failed.code === "LIMIT_FILE_SIZE"
      ? msg("fileTooBig", { maxMb: Math.round(config.maxUploadBytes / 1024 / 1024) })
      : msg("uploadFailed"));
  }
  const parsed = z.object({ name: nameSchema, theme: presetThemeSchema, ids: z.array(z.string().max(64)) }).safeParse({
    name: req.body?.name, theme: json(req.body?.theme), ids: json(req.body?.ids),
  });
  if (!parsed.success || parsed.data.ids.length !== received.length) return refuse(400, msg("invalidPreset"));
  const { name, ids } = parsed.data;
  const theme = parsed.data.theme as PresetTheme;
  // Only files the theme uses are kept.
  const used = new Set(presetMediaIds(theme));
  const mine = received.map((file, i) => ({ file, was: ids[i] })).filter((f) => used.has(f.was));
  const size = mine.reduce((n, f) => n + f.file.size, 0);
  try {
    if ((await prisma.preset.count({ where: { userId: user.id } })) >= MAX_PRESETS) return await refuse(409, msg("presetLimit", { max: MAX_PRESETS }));
    const room = storageLimitOf(user);
    if (room !== null && size > 0 && (await storageUsedBy(user.id)) + size > room) {
      return await refuse(409, msg("storageFull", { limitMb: Math.round(room / 1024 / 1024), editor: false }));
    }
    const preset = await prisma.$transaction(async (tx) => {
      const p = await tx.preset.create({ data: { userId: user.id, name, theme: {} } });
      const copies = new Map<string, string>();
      for (const { file, was } of mine) {
        const f = await tx.presetFile.create({
          data: { presetId: p.id, originalName: file.originalname.slice(0, 200), storedName: file.filename, mimeType: uploadMime(file), size: file.size },
        });
        copies.set(was, f.id);
      }
      return tx.preset.update({ where: { id: p.id }, data: { theme: remapPresetMedia(theme, copies) as any }, include: { files: true } });
    });
    await removeFiles(received.filter((f) => !mine.some((m) => m.file === f)).map((f) => f.filename));
    res.status(201).json(toPreset(preset));
  } catch (e) {
    await removeFiles(received.map((f) => f.filename));
    throw e;
  }
}));

presetsRouter.patch("/:id", signedIn(async (req, res, user) => {
  const name = nameSchema.safeParse(req.body?.name);
  if (!name.success) return res.status(400).json(msg("invalidPreset"));
  const { count } = await prisma.preset.updateMany({ where: { id: String(req.params.id), userId: user.id }, data: { name: name.data } });
  if (!count) return res.status(404).json(msg("presetNotFound"));
  res.json({ ok: true });
}));

presetsRouter.delete("/:id", signedIn(async (req, res, user) => {
  const preset = await prisma.preset.findFirst({ where: { id: String(req.params.id), userId: user.id }, include: { files: true } });
  if (!preset) return res.status(404).json(msg("presetNotFound"));
  await prisma.preset.delete({ where: { id: preset.id } });
  await removeFiles(preset.files.map((f) => f.storedName));
  res.status(204).end();
}));

presetsRouter.get("/:id/files/:fileId", signedIn(async (req, res, user) => {
  const file = await prisma.presetFile.findFirst({ where: { id: String(req.params.fileId), presetId: String(req.params.id), preset: { userId: user.id } } });
  if (!file) return res.status(404).json(msg("mediaNotFound"));
  res.type(file.mimeType);
  res.sendFile(path.join(config.uploadDir, file.storedName), { cacheControl: false, headers: { "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=604800" } });
}));

function json(text: unknown): unknown {
  try {
    return typeof text === "string" ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}
