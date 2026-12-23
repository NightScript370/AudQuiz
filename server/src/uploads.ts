// Receiving uploaded files: where they go, what they're called and which types are allowed.
import crypto from "node:crypto";
import path from "node:path";
import multer from "multer";
import { config } from "./config";
import { EXTENSION_MIME, mediaKindOf, type MediaKind } from "../../shared/types";

/** The file's type; fonts and 3D models are recognized by extension, since browsers often send none for them. */
export function uploadMime(file: { mimetype: string; originalname: string }) {
  return EXTENSION_MIME[path.extname(file.originalname).toLowerCase()] ?? file.mimetype;
}

/** Accepts up to `files` files of the allowed kinds (all media by default); others are skipped. */
export function uploader(files: number, allowed: (kind: MediaKind) => boolean = () => true) {
  return multer({
    storage: multer.diskStorage({
      destination: config.uploadDir,
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, "").slice(0, 10);
        cb(null, crypto.randomBytes(16).toString("hex") + ext);
      },
    }),
    limits: { fileSize: config.maxUploadBytes, files },
    fileFilter: (_req, file, cb) => {
      const kind = mediaKindOf(uploadMime(file));
      cb(null, kind !== null && allowed(kind));
    },
  });
}
