import { config } from "./config"; // must be first: loads .env
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { Server } from "socket.io";
import { quizzesRouter } from "./routes/quizzes";
import { mediaRouter } from "./routes/media";
import { attachSocketHandlers } from "./socket";
import { authRouter } from "./auth";
import { adminRouter } from "./routes/admin";
import { backfillContentHashes } from "./review";
import { reportsRouter, deleteOldReports } from "./routes/reports";

const app = express();
app.disable("x-powered-by");
// nginx (on the same machine) tells us whether the visitor used HTTPS; needed for Secure cookies and the OAuth address.
app.set("trust proxy", "loopback");
app.use(express.json({ limit: "2mb" }));

// Requests that change something must come from this site's own pages (the session cookie is
// SameSite=Lax already; this also refuses another site's form posts and uploads).
app.use("/api", (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const origin = req.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== req.get("host")) return res.status(403).json({ error: "Cross-site request refused" });
    } catch {
      return res.status(403).json({ error: "Cross-site request refused" });
    }
  }
  next();
});

app.use("/api/auth", authRouter);
app.use("/api/quizzes", quizzesRouter);
app.use("/api/admin", adminRouter);
app.use("/api/reports", reportsRouter);
app.use("/media", mediaRouter);
app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.get("/api/config", (_req, res) =>
  res.json({ publicUrl: config.publicUrl, legal: { name: config.legalName, email: config.contactEmail } }),
);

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
// Shorter heartbeats than the default (25 s + 20 s) so a phone whose connection silently died is noticed,
// and reconnects, within about 15 s instead of about 45 s.
const io = new Server(server, { cors: { origin: false }, pingInterval: 10_000, pingTimeout: 5_000, maxHttpBufferSize: 3e6 });
attachSocketHandlers(io);

server.listen(config.port, () => {
  console.log(`[audquiz] listening on http://localhost:${config.port}`);
});

backfillContentHashes().catch((e) => console.error("[review] could not store content hashes", e));

// Reports are kept for REPORT_RETENTION_DAYS: clear out older ones now and every hour.
const cleanReports = () => deleteOldReports().catch((e) => console.error("[reports] cleanup failed", e));
cleanReports();
setInterval(cleanReports, 60 * 60 * 1000).unref();
