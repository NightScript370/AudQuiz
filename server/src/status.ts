// What the admin Status panel shows: live games, the server's health and its recent errors.
import os from "node:os";
import { config } from "./config";
import { recentErrors, sentryEnabled } from "./log";
import { liveRooms } from "./socket";
import type { RedisGameStore } from "./store";
import type { AdminStatus } from "../../shared/types";

interface Checks {
  database: () => Promise<number | null>;
  redis: (() => Promise<number | null>) | null;
  store: RedisGameStore | null;
}
let checks: Checks | null = null;
export function setHealthChecks(c: Checks) {
  checks = c;
}

/** CPU use of this process since the last call, as a share of one core. */
let lastCpu = { usage: process.cpuUsage(), at: performance.now() };
function cpuShare(): number {
  const usage = process.cpuUsage();
  const at = performance.now();
  const usedMs = (usage.user - lastCpu.usage.user + usage.system - lastCpu.usage.system) / 1000;
  const share = at > lastCpu.at ? usedMs / (at - lastCpu.at) : 0;
  lastCpu = { usage, at };
  return Math.round(share * 1000) / 1000;
}

export async function adminStatus(): Promise<AdminStatus> {
  const rooms = liveRooms();
  const [database, redis] = await Promise.all([checks?.database() ?? null, checks?.redis ? checks.redis() : Promise.resolve(undefined)]);
  const mem = process.memoryUsage();
  const games = rooms.map((r) => {
    const players = [...r.players.values()].filter((p) => !p.left);
    return {
      code: r.code,
      quizTitle: r.quiz.title,
      phase: r.phase,
      solo: !!r.solo,
      players: players.length,
      connected: players.filter((p) => p.socketId).length,
      hostConnected: !!r.hostSocketId,
      signedIn: r.meta.runner.startsWith("user:"),
      startedAt: r.startedAt ? new Date(r.startedAt).toISOString() : null,
    };
  });
  return {
    release: config.release,
    uptimeSec: Math.round(process.uptime()),
    node: process.version,
    memory: { rssMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576), systemFreeMb: Math.round(os.freemem() / 1048576), systemTotalMb: Math.round(os.totalmem() / 1048576) },
    cpu: { process: cpuShare(), load1: Math.round(os.loadavg()[0] * 100) / 100, cores: os.cpus().length },
    database: { ok: database !== null, ms: database },
    redis: redis === undefined ? { on: false, ok: false, ms: null, lastSaveAt: null } : {
      on: true,
      ok: redis !== null,
      ms: redis,
      lastSaveAt: checks?.store?.lastSaveAt ? new Date(checks.store.lastSaveAt).toISOString() : null,
    },
    sentry: sentryEnabled(),
    games,
    players: games.reduce((n, g) => n + g.players, 0),
    errors: [...recentErrors()],
  };
}
