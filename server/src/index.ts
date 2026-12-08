import { config } from "./config"; // must be first: loads .env
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { Server } from "socket.io";
import { quizzesRouter } from "./routes/quizzes";
import { mediaRouter } from "./routes/media";
import { attachSocketHandlers } from "./socket";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

app.use("/api/quizzes", quizzesRouter);
app.use("/media", mediaRouter);
app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.get("/api/config", (_req, res) => res.json({ publicUrl: config.publicUrl }));

// Serve the built client in production (single port for VPS deployment).
if (fs.existsSync(config.clientDist)) {
  app.use(express.static(config.clientDist, { index: false, maxAge: "1h" }));
  app.get(/^\/(?!api\/|media\/|socket\.io\/).*/, (_req, res) => res.sendFile(path.join(config.clientDist, "index.html")));
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error("[http]", err);
  if (!res.headersSent) res.status(500).json({ error: "Server error" });
};
app.use(onError);

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });
attachSocketHandlers(io);

server.listen(config.port, () => {
  console.log(`[audquiz] listening on http://localhost:${config.port}`);
});
