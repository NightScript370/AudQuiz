import { config } from "./config"; // must be first: loads .env
import { initMonitoring, log, flushMonitoring } from "./log";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { Server } from "socket.io";
import { quizzesRouter } from "./routes/quizzes";
import { mediaRouter } from "./routes/media";
import { presetsRouter } from "./routes/presets";
import { attachSocketHandlers, restoreGames, liveRooms } from "./socket";
import { RedisGameStore } from "./store";
import { prisma } from "./db";
import { setHealthChecks } from "./status";
import { authRouter } from "./auth";
import { adminRouter } from "./routes/admin";
import { backfillContentHashes } from "./review";
import { msg } from "../../shared/messages";
import { reportsRouter, deleteOldReports } from "./routes/reports";

initMonitoring(config.sentryDsn, config.release);
process.on("unhandledRejection", (e) => log.error("process.unhandled_rejection", e));

/** A request slower than this is logged. */
const SLOW_REQUEST_MS = 1500;

const app = express();
app.disable("x-powered-by");
// nginx (on the same machine) tells us whether the visitor used HTTPS; needed for Secure cookies and the OAuth address.
app.set("trust proxy", "loopback");
app.use(express.json({ limit: "2mb" }));

app.use("/api", (req, res, next) => {
  const start = performance.now();
  res.on("finish", () => {
    const ms = Math.round(performance.now() - start);
    if (ms >= SLOW_REQUEST_MS) log.warn("http.slow", { method: req.method, path: req.baseUrl + req.path, status: res.statusCode, ms });
  });
  next();
});

// Requests that change something must come from this site's own pages (the session cookie is
// SameSite=Lax already; this also refuses another site's form posts and uploads).
app.use("/api", (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const origin = req.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== req.get("host")) return res.status(403).json(msg("crossSite"));
    } catch {
      return res.status(403).json(msg("crossSite"));
    }
  }
  next();
});

app.use("/api/auth", authRouter);
app.use("/api/quizzes", quizzesRouter);
app.use("/api/admin", adminRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/presets", presetsRouter);
app.use("/media", mediaRouter);
// For uptime monitors: 200 when the database (and Redis, when used) answer, 503 otherwise.
app.get("/api/health", async (_req, res) => {
  const [database, redis] = await Promise.all([checkDatabase(), store ? store.ping() : Promise.resolve(undefined)]);
  const ok = database !== null && redis !== null;
  res.status(ok ? 200 : 503).json({ ok, database: database !== null, redis: redis === undefined ? "off" : redis !== null });
});
app.get("/api/config", (_req, res) =>
  res.json({
    publicUrl: config.publicUrl,
    legal: { name: config.legalName, email: config.contactEmail },
    sentry: config.sentryDsn ? { dsn: config.sentryDsn, release: config.release } : null,
  }),
);

// Serve the built client in production (single port for VPS deployment).
if (fs.existsSync(config.clientDist)) {
  app.use(express.static(config.clientDist, { index: false, maxAge: "1h" }));
  app.get(/^\/(?!api\/|media\/|socket\.io\/).*/, (_req, res) => res.sendFile(path.join(config.clientDist, "index.html")));
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  log.error("http.error", err, { method: _req.method, path: _req.path });
  if (!res.headersSent) res.status(500).json(msg("serverError"));
};
app.use(onError);

const server = http.createServer(app);
// Shorter heartbeats than the default (25 s + 20 s) so a phone whose connection silently died is noticed,
// and reconnects, within about 15 s instead of about 45 s.
const io = new Server(server, { cors: { origin: false }, pingInterval: 10_000, pingTimeout: 5_000, maxHttpBufferSize: 3e6 });

const store = config.redisUrl ? new RedisGameStore(config.redisUrl, liveRooms) : null;
attachSocketHandlers(io, store);

/** Database round trip in ms, or null when it doesn't answer. */
async function checkDatabase(): Promise<number | null> {
  const start = performance.now();
  try {
    await Promise.race([prisma.$queryRaw`SELECT 1`, new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), 3000))]);
    return Math.round(performance.now() - start);
  } catch {
    return null;
  }
}
setHealthChecks({ database: checkDatabase, redis: store ? () => store.ping() : null, store });

// Bring back the games that were live before a restart, then start taking connections
// (their screens reconnect and resume on their own).
if (store && (await store.connect())) {
  const games = await store.loadAll();
  const restored = restoreGames(games, (code) => void store.discard(code));
  if (games.length) log.info("games.restored", { restored, saved: games.length });
}

server.listen(config.port, () => {
  log.info("server.started", { port: config.port, release: config.release, redis: !!store });
});

// systemd stops the service with SIGTERM (deploys, restarts): save every game, then exit. The
// sockets aren't closed on purpose: a dropped connection makes the screens reconnect by themselves.
let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info("server.stopping", { signal, games: liveRooms().length });
  const force = setTimeout(() => process.exit(1), 8000);
  force.unref();
  try {
    await store?.close();
  } catch (e) {
    log.error("server.save_on_stop_failed", e);
  }
  await flushMonitoring();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

backfillContentHashes().catch((e) => log.error("review.hash_backfill_failed", e));

// Reports are kept for REPORT_RETENTION_DAYS: clear out older ones now and every hour.
const cleanReports = () => deleteOldReports().catch((e) => log.error("reports.cleanup_failed", e));
cleanReports();
setInterval(cleanReports, 60 * 60 * 1000).unref();
