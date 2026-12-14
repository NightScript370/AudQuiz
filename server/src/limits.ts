// Rate limits (kept in memory; they reset when the server restarts).
import type { Request, Response, NextFunction } from "express";
import type { Socket } from "socket.io";

/** Allows `max` hits per key within each `windowMs`. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private max: number, private windowMs: number) {
    setInterval(() => {
      const now = Date.now();
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    }, Math.min(windowMs, 60_000)).unref();
  }

  /** Counts a hit; false when the key is over its limit. */
  hit(key: string): boolean {
    const now = Date.now();
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    cur.count++;
    return cur.count <= this.max;
  }

  /** Seconds until the key may try again. */
  retryAfter(key: string): number {
    const cur = this.hits.get(key);
    return cur ? Math.max(1, Math.ceil((cur.resetAt - Date.now()) / 1000)) : 1;
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Creating, saving and claiming quizzes: per IP address. */
export const quizSaveLimiter = new RateLimiter(40, MINUTE);
/** Uploading media: per IP address. */
export const uploadLimiter = new RateLimiter(60, HOUR);
/** New websocket connections: per IP address (a crowd on one Wi-Fi shares one). */
export const connectionLimiter = new RateLimiter(300, MINUTE);
/** Joining a game (checking a code or trying a name): per connection. */
export const joinLimiter = new RateLimiter(10, MINUTE);

/** Express middleware refusing requests over the limit with 429. */
export function limit(limiter: RateLimiter, what: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? "unknown";
    if (limiter.hit(key)) return next();
    const wait = limiter.retryAfter(key);
    res.set("Retry-After", String(wait)).status(429).json({ error: `Too many ${what}. Please wait ${wait < 120 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`} and try again.` });
  };
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** The visitor's IP for a websocket: nginx on the same machine passes it in X-Forwarded-For (as for `trust proxy` in index.ts). */
export function socketIp(socket: Socket): string {
  const direct = socket.handshake.address;
  const forwarded = socket.handshake.headers["x-forwarded-for"];
  if (LOOPBACK.has(direct) && typeof forwarded === "string" && forwarded) {
    const hops = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    return hops[hops.length - 1] ?? direct;
  }
  return direct;
}
