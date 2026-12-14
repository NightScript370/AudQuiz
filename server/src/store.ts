// Live games are saved to Redis as they change, so a deploy or crash doesn't end them: on start
// the server loads them back and everyone's screen reconnects (see Room.snapshot / Room.restore).
// Without REDIS_URL (e.g. in development) games live in memory only, as before.
import { createClient } from "redis";
import { log } from "./log";
import type { Room, RoomStore } from "./rooms";
import type { QuizFull } from "../../shared/types";

const PREFIX = "audquiz:room:";
/** A saved game is dropped this long after its last change (a live game is re-saved well before). */
const TTL_SEC = 24 * 60 * 60;
/** Changes are written at most this often per game (a burst of answers becomes one write). */
const FLUSH_MS = 300;
/** Every game is re-saved this often anyway, which keeps quiet lobbies from expiring. */
const REFRESH_MS = 60 * 60 * 1000;

const stateKey = (code: string) => `${PREFIX}${code}:state`;
const quizKey = (code: string) => `${PREFIX}${code}:quiz`;

export interface SavedGame {
  code: string;
  state: string;
  quiz: QuizFull;
}

export class RedisGameStore implements RoomStore {
  private client;
  private dirty = new Map<string, Room>();
  /** Games whose quiz is already saved (the quiz doesn't change during a game). */
  private quizSaved = new Set<string>();
  private flushTimer: NodeJS.Timeout | null = null;
  private refreshTimer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  /** For the Status panel. */
  lastSaveAt: number | null = null;
  lastError: string | null = null;

  constructor(url: string, private allRooms: () => Iterable<Room>) {
    this.client = createClient({
      url,
      socket: { connectTimeout: 3000, reconnectStrategy: (retries) => Math.min(retries * 200, 5000) },
    });
    this.client.on("error", (e) => {
      // Logged once per outage, not on every retry.
      const text = e instanceof Error ? e.message : String(e);
      if (text !== this.lastError) log.error("redis.error", e);
      this.lastError = text;
    });
    this.client.on("ready", () => {
      if (this.lastError) log.info("redis.reconnected");
      this.lastError = null;
    });
  }

  get ready() {
    return this.client.isReady;
  }

  /** Connects (waiting at most a few seconds); false if Redis can't be reached. */
  async connect(): Promise<boolean> {
    try {
      await Promise.race([
        this.client.connect(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), 4000)),
      ]);
    } catch (e) {
      log.error("redis.connect_failed", e);
    }
    this.flushTimer = setInterval(() => void this.flush(), FLUSH_MS);
    this.refreshTimer = setInterval(() => {
      for (const room of this.allRooms()) this.dirty.set(room.code, room);
    }, REFRESH_MS);
    this.flushTimer.unref();
    this.refreshTimer.unref();
    return this.client.isReady;
  }

  changed(room: Room) {
    this.dirty.set(room.code, room);
  }

  removed(code: string) {
    this.dirty.delete(code);
    this.quizSaved.delete(code);
    if (this.client.isReady) this.client.del([stateKey(code), quizKey(code)]).catch((e) => log.error("redis.delete_failed", e, { code }));
  }

  /** Writes every changed game. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.dirty.size || !this.client.isReady) return Promise.resolve();
    const rooms = [...this.dirty.values()];
    this.dirty.clear();
    this.flushing = (async () => {
      try {
        const multi = this.client.multi();
        for (const room of rooms) {
          multi.set(stateKey(room.code), room.snapshot(), { expiration: { type: "EX", value: TTL_SEC } });
          if (this.quizSaved.has(room.code)) multi.expire(quizKey(room.code), TTL_SEC);
          else multi.set(quizKey(room.code), JSON.stringify(room.quiz), { expiration: { type: "EX", value: TTL_SEC } });
        }
        await multi.exec();
        for (const room of rooms) this.quizSaved.add(room.code);
        this.lastSaveAt = Date.now();
      } catch (e) {
        // Try again on the next round.
        for (const room of rooms) if (!this.dirty.has(room.code)) this.dirty.set(room.code, room);
        log.error("redis.save_failed", e, { games: rooms.length });
      } finally {
        this.flushing = null;
      }
    })();
    return this.flushing;
  }

  /** Every saved game, for bringing them back on start. */
  async loadAll(): Promise<SavedGame[]> {
    if (!this.client.isReady) return [];
    const games: SavedGame[] = [];
    for await (const keys of this.client.scanIterator({ MATCH: `${PREFIX}*:state`, COUNT: 100 })) {
      for (const key of keys) {
        const code = key.slice(PREFIX.length, -":state".length);
        const [state, quiz] = await Promise.all([this.client.get(key), this.client.get(quizKey(code))]);
        if (!state || !quiz) continue;
        try {
          games.push({ code, state, quiz: JSON.parse(quiz) });
          this.quizSaved.add(code);
        } catch (e) {
          log.error("redis.load_failed", e, { code });
        }
      }
    }
    return games;
  }

  /** Drops a saved game that couldn't be loaded. */
  async discard(code: string) {
    this.removed(code);
  }

  /** Round trip to Redis in ms, or null when it's unreachable. */
  async ping(): Promise<number | null> {
    if (!this.client.isReady) return null;
    const start = performance.now();
    try {
      await this.client.ping();
      return Math.round(performance.now() - start);
    } catch {
      return null;
    }
  }

  /** On shutdown: save every game one last time, then disconnect. */
  async close() {
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    for (const room of this.allRooms()) this.dirty.set(room.code, room);
    await this.flushing;
    await this.flush();
    if (this.client.isOpen) await this.client.close().catch(() => undefined);
  }
}
