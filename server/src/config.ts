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

export const config = {
  port: Number(process.env.PORT ?? 3000),
  uploadDir: resolveFromRoot(process.env.UPLOAD_DIR ?? "uploads"),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 20) * 1024 * 1024,
  clientDist: path.join(PROJECT_ROOT, "client", "dist"),
  /** Address players use to reach the site (for the join QR code); empty = the host's browser address. */
  publicUrl: (process.env.PUBLIC_URL ?? "").trim().replace(/\/+$/, ""),
};

fs.mkdirSync(config.uploadDir, { recursive: true });

if (!process.env.DATABASE_URL) {
  console.warn("[audquiz] DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}
