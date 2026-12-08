import { Router } from "express";
import path from "node:path";
import { prisma } from "../db";
import { config } from "../config";

export const mediaRouter = Router();

/** Serves uploaded media. Range requests are supported so the browser can seek and loop. */
mediaRouter.get("/:id", async (req, res, next) => {
  try {
    const media = await prisma.mediaFile.findUnique({ where: { id: String(req.params.id) } });
    if (!media) return res.status(404).end();
    res.type(media.mimeType);
    res.sendFile(path.join(config.uploadDir, media.storedName), {
      maxAge: "7d",
      headers: { "X-Content-Type-Options": "nosniff" },
    });
  } catch (e) {
    next(e);
  }
});
