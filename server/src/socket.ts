import type { Server, Socket } from "socket.io";
import type { User } from "@prisma/client";
import { prisma, quizInclude, toQuizFull, keyMatches } from "./db";
import { userFromCookie, liveGameLimitOf } from "./auth";
import { config } from "./config";
import { connectionLimiter, joinLimiter, socketIp } from "./limits";
import { saveReport } from "./routes/reports";
import { msg, type ServerMessage } from "../../shared/messages";
import { isClean } from "./wordFilter";
import { canHost, cleanQuiz, quizInputSchema, type MediaKinds } from "./routes/quizzes";
import { RoomRegistry, type Room, type RoomStore } from "./rooms";
import { log } from "./log";
import type { SavedGame } from "./store";
import { DEMO_CROWDS, MAX_NAME_LENGTH, SEGMENT_PLAYS, mediaKindOf, type Ack, type QuizFull, type SegmentPlay } from "../../shared/types";

/** Ids of media kept on the host's device (device-only quizzes): "local-" and a random id. */
const LOCAL_MEDIA_ID = /^local-[A-Za-z0-9_-]{1,58}$/;
/** Any media id, on the server or the device: the editor's demo may use both. */
const ANY_MEDIA_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The media a client says its quiz uses: ids of the given form and their kinds. */
function mediaKindsOf(media: unknown, idForm: RegExp): MediaKinds {
  const kinds: MediaKinds = new Map();
  for (const m of Array.isArray(media) ? media.slice(0, 1000) : []) {
    if (m && typeof m.id === "string" && idForm.test(m.id) && typeof m.mimeType === "string") kinds.set(m.id, mediaKindOf(m.mimeType));
  }
  return kinds;
}

type Reply = (ack: Ack<any>) => void;

/** Collapses spaces and checks length and words; returns the clean name or an error. */
function cleanName(name: unknown): { name: string } | { error: ServerMessage } {
  const clean = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (!clean) return { error: msg("enterName") };
  if (clean.length > MAX_NAME_LENGTH) return { error: msg("nameTooLong", { max: MAX_NAME_LENGTH }) };
  if (!isClean(clean)) return { error: msg("pickOtherName") };
  return { name: clean };
}

/** A report being saved right now (its id when done); once saved, the id is in room.meta.reportId. */
const savingReports = new WeakMap<Room, Promise<string | null>>();

let registry: RoomRegistry | null = null;

/** The live games (for the Status panel and the restart), without the editor's demos. */
export function liveRooms(): Room[] {
  return [...(registry?.all() ?? [])].filter((r) => !r.demo);
}

/** Live games of each account (for the admin page). */
export function liveGamesByUser(): Map<string, number> {
  const out = new Map<string, number>();
  for (const room of registry?.all() ?? []) {
    const who = room.meta.runner;
    if (who?.startsWith("user:")) out.set(who.slice(5), (out.get(who.slice(5)) ?? 0) + 1);
  }
  return out;
}

/** Wraps a handler so a missing callback or a thrown error never crashes the server. */
function on(socket: Socket, event: string, fn: (payload: any, reply: Reply) => Promise<void> | void) {
  socket.on(event, async (payload: unknown, cb: unknown) => {
    const reply: Reply = typeof cb === "function" ? (cb as Reply) : () => {};
    try {
      await fn(payload ?? {}, reply);
    } catch (e) {
      log.error("socket.handler_failed", e, { handler: event });
      reply({ ok: false, ...msg("serverError") });
    }
  });
}

/** Saves the report of a game when it finishes (games of signed-in hosts with a saved quiz). */
function saveReportOnFinish(room: Room) {
  room.onFinish = (r) => {
    const save = r.meta.save;
    // Finished games only, with at least one question played; solo play isn't saved.
    if (!save || r.solo || r.played.size === 0 || r.meta.reportId) return;
    savingReports.set(r, saveReport(r, save.hostId, save.quizId).then((id) => {
      r.meta.reportId = id;
      r.onChange?.(r);
      log.info("game.report_saved", { code: r.code });
      return id;
    }).catch((e) => {
      log.error("reports.save_failed", e, { code: r.code });
      return null;
    }));
  };
}

export function attachSocketHandlers(io: Server, store: RoomStore | null = null) {
  const rooms = new RoomRegistry({ toSocket: (id, event, payload) => io.to(id).emit(event, payload) }, store);
  registry = rooms;

  // Many new connections from one address in a short time: a script, not a crowd.
  io.use((socket, next) => {
    if (connectionLimiter.hit(socketIp(socket))) return next();
    next(Object.assign(new Error(msg("tooManyConnections").error), { data: msg("tooManyConnections") }));
  });

  /** Refuses a new game when this account (or, signed out, this address) already runs as many as it may. */
  function liveGameLimitError(socket: Socket, user: User | null): { runner: string; error?: ServerMessage } {
    const runner = user ? `user:${user.id}` : `ip:${socketIp(socket)}`;
    const max = user ? liveGameLimitOf(user) : config.anonLiveGamesPerIp;
    if (max === null) return { runner };
    let running = 0;
    for (const room of rooms.all()) if (room.meta.runner === runner) running++;
    if (running < max) return { runner };
    return { runner, error: msg("liveGameLimit", { signedIn: !!user, running }) };
  }

  function hostRoomOf(socket: Socket): Room | undefined {
    // This tab may also have left a game open on its host page: an open demo is the one on screen.
    const demo = demoRoomOf(socket);
    if (demo) return demo;
    for (const r of rooms.all()) if (r.hostSocketId === socket.id) return r;
    return undefined;
  }

  /** The editor's demo running on this screen (one at most). */
  function demoRoomOf(socket: Socket): Room | undefined {
    for (const r of rooms.all()) if (r.demo && r.hostSocketId === socket.id) return r;
    return undefined;
  }

  /** The room's host screen is gone: phones say so, and the room closes unless the host comes back in time. */
  function hostLeft(room: Room) {
    room.hostSocketId = null;
    room.hostLeftAt = Date.now();
    room.broadcast();
  }

  /**
   * Makes this screen the host of `room`. A game it still held (left open by going to another quiz)
   * is let go: one screen hosts one game, or its commands would reach the wrong one.
   */
  function hostWith(socket: Socket, room: Room) {
    for (const r of rooms.all()) if (r !== room && !r.demo && r.hostSocketId === socket.id) hostLeft(r);
    room.hostSocketId = socket.id;
    room.hostLeftAt = null;
  }

  /** The main host screen or a separate Teams window of the room. */
  function teamControllerRoomOf(socket: Socket): Room | undefined {
    for (const r of rooms.all()) if (r.hostSocketId === socket.id || r.controllerSockets.has(socket.id)) return r;
    return undefined;
  }

  io.on("connection", (socket) => {
    // Clock sync: devices measure their offset from the server clock (see client lib.ts).
    socket.on("time", (cb: unknown) => typeof cb === "function" && cb(Date.now()));

    // ---------------- host ----------------

    on(socket, "host:create", async ({ quizId, key }, reply) => {
      if (typeof quizId !== "string") return reply({ ok: false, ...msg("missingQuiz") });
      const quiz = await prisma.quiz.findUnique({ where: { id: quizId }, include: quizInclude });
      const user = await userFromCookie(socket.handshake.headers.cookie);
      if (!quiz || !canHost(quiz, user, key)) {
        return reply({ ok: false, ...msg("noQuizAccess") });
      }
      if (quiz.questions.length === 0) return reply({ ok: false, ...msg("noQuestions") });
      const live = liveGameLimitError(socket, user);
      if (live.error) return reply({ ok: false, ...live.error });
      openRoom(toQuizFull(quiz), live.runner, reply, user ? { hostId: user.id, quizId: quiz.id } : null);
    });

    // A quiz kept only on the host's device: the server keeps it in memory for this game only.
    // Its pictures, music and fonts stay on the device (phones never show them).
    on(socket, "host:createLocal", async ({ quiz: raw, media }, reply) => {
      const parsed = quizInputSchema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return reply({ ok: false, ...msg("cantPlayYet", { detail: `${issue?.path.join(".")} ${issue?.message}` }) });
      }
      const cleaned = cleanQuiz(parsed.data, mediaKindsOf(media, LOCAL_MEDIA_ID));
      if (!cleaned.ok) return reply({ ok: false, ...cleaned.error });
      if (cleaned.quiz.questions.length === 0) return reply({ ok: false, ...msg("noQuestions") });
      const user = await userFromCookie(socket.handshake.headers.cookie);
      const live = liveGameLimitError(socket, user);
      if (live.error) return reply({ ok: false, ...live.error });
      const now = new Date().toISOString();
      // Not saved (it stays off the server), but a signed-in host may print its report at the end.
      openRoom({ ...cleaned.quiz, isPublic: false, id: "local", createdAt: now, updatedAt: now }, live.runner, reply, null, !!user);
    });

    // The editor's "try this question": the question as it stands there (maybe not saved yet), alone in
    // a quiz, played solo up to its answer. Not a live game: it isn't saved or counted in the limit, and
    // a new one replaces the one before. `crowd`: adds CPU players who answer that way.
    on(socket, "host:demo", ({ quiz: raw, media, crowd }, reply) => {
      const parsed = quizInputSchema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return reply({ ok: false, ...msg("cantPlayYet", { detail: `${issue?.path.join(".")} ${issue?.message}` }) });
      }
      if (parsed.data.questions.length !== 1) return reply({ ok: false, ...msg("noQuestion") });
      const cleaned = cleanQuiz(parsed.data, mediaKindsOf(media, ANY_MEDIA_ID));
      if (!cleaned.ok) return reply({ ok: false, ...cleaned.error });
      demoRoomOf(socket)?.close();
      const now = new Date().toISOString();
      const room = rooms.create({ ...cleaned.quiz, isPublic: false, id: "demo", createdAt: now, updatedAt: now });
      room.startDemo(socket.id, DEMO_CROWDS.includes(crowd) ? crowd : null);
      room.hostSocketId = socket.id; // set after the start, so the screen never sees the lobby
      reply({ ok: true, data: { code: room.code, hostToken: room.hostToken } });
      room.broadcast();
    });

    on(socket, "host:demoEnd", (_p, reply) => {
      demoRoomOf(socket)?.close();
      reply({ ok: true });
    });

    /** `save`: the signed-in host and the quiz, to save the report when the game finishes. */
    function openRoom(quiz: QuizFull, runner: string, reply: Reply, save: { hostId: string; quizId: string } | null, printOnly = false) {
      const room = rooms.create(quiz);
      room.meta = { runner, save, printOnly, reportId: null };
      saveReportOnFinish(room);
      log.info("game.created", { code: room.code, signedIn: runner.startsWith("user:"), local: quiz.id === "local", questions: quiz.questions.length });
      hostWith(socket, room);
      reply({ ok: true, data: { code: room.code, hostToken: room.hostToken } });
      room.broadcast();
      return room;
    }

    // The final screen asks for the game's report: a saved one (its id), or, for a device-only quiz
    // hosted while signed in, the report itself to print (never stored).
    on(socket, "host:report", async (_p, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      if (room.phase !== "final") return reply({ ok: false, ...msg("notFinished") });
      const id = room.meta.reportId ?? (await (savingReports.get(room) ?? Promise.resolve(null)));
      if (id) return reply({ ok: true, data: { id } });
      if (room.meta.printOnly && !room.solo) {
        return reply({ ok: true, data: { print: { quizTitle: room.quiz.title, mode: room.quiz.mode, playedAt: new Date(room.startedAt ?? Date.now()).toISOString(), data: room.report() } } });
      }
      reply({ ok: true, data: {} });
    });

    on(socket, "host:resume", ({ code, hostToken }, reply) => {
      const room = rooms.get(code);
      if (!room || typeof hostToken !== "string" || !keyMatches(hostToken, room.hostToken)) {
        return reply({ ok: false, ...msg("roomNotFound") });
      }
      hostWith(socket, room);
      room.soloPlayer(socket.id); // solo play: the player is this screen
      reply({ ok: true, data: { code: room.code } });
      room.broadcast();
    });

    // A separate Teams window joins the room as a controller (does not replace the main screen).
    on(socket, "host:attach", ({ code, hostToken }, reply) => {
      const room = rooms.get(code);
      if (!room || typeof hostToken !== "string" || !keyMatches(hostToken, room.hostToken)) {
        return reply({ ok: false, ...msg("roomNotFound") });
      }
      room.controllerSockets.add(socket.id);
      reply({ ok: true });
      room.broadcast();
    });

    on(socket, "host:next", (_p, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      room.next();
      reply({ ok: true });
    });

    // Answer reveal: accept other answers or void the question, for this game only (fix null = undo).
    on(socket, "host:fix", ({ fix }, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const parsed =
        fix === null ? null
        : fix && fix.voided === true ? { voided: true as const }
        : fix && Array.isArray(fix.correct) ? { correct: fix.correct as number[] }
        : undefined;
      if (parsed === undefined) return reply({ ok: false, ...msg("invalidFix") });
      const err = room.fixQuestion(parsed);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    // Between questions: jump to a question, a segment (`play`: which of its questions), or the final results.
    on(socket, "host:jump", (payload, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const target =
        payload.final === true ? { final: true as const }
        : typeof payload.segment === "number" ? { segment: payload.segment, play: SEGMENT_PLAYS.includes(payload.play) ? (payload.play as SegmentPlay) : undefined }
        : typeof payload.question === "number" ? { question: payload.question }
        : null;
      if (!target) return reply({ ok: false, ...msg("invalidJump") });
      const err = room.jumpTo(target);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    on(socket, "host:mediaEnded", ({ questionIndex }, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      room.openAnswers(Number(questionIndex));
      reply({ ok: true });
    });

    // Solo play: the presenter plays the quiz on the projector (only from an empty lobby).
    on(socket, "host:solo", (_p, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const err = room.startSolo(socket.id);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    // An answer is `optionIndex`, or for a select-all question `picks` (a list, maybe empty).
    on(socket, "host:answer", ({ optionIndex, picks }, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const player = room.soloPlayer();
      if (!player) return reply({ ok: false, ...msg("notSolo") });
      const err = room.answer(player, Array.isArray(picks) ? picks : Number(optionIndex));
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    on(socket, "host:end", (_p, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      room.close();
      reply({ ok: true });
    });

    // Moderation and game options: the main host screen or its Teams window.
    on(socket, "host:player:rename", ({ playerId, name }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const checked = cleanName(name);
      if ("error" in checked) return reply({ ok: false, ...checked.error });
      const err = room.rename(playerId, checked.name);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    on(socket, "host:player:kick", ({ playerId }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const err = room.kick(playerId);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    on(socket, "host:streaks", ({ on: enabled }, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const err = room.setStreaks(enabled === true);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    on(socket, "host:teams:setup", (config, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const err = room.setupTeams(config);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    on(socket, "host:teams:off", (_p, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      room.clearTeams();
      reply({ ok: true });
    });

    on(socket, "host:teams:move", ({ playerId, teamId }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      const err = room.moveToTeam(playerId, teamId ?? null);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    on(socket, "host:teams:rename", ({ teamId, name }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, ...msg("notHosting") });
      if (typeof name === "string" && !isClean(name)) return reply({ ok: false, ...msg("pickOtherTeamName") });
      const err = room.renameTeam(teamId, name);
      reply(err ? { ok: false, ...err } : { ok: true });
    });

    // ---------------- attendee ----------------

    const tooManyTries = () => !joinLimiter.hit(socket.id);

    on(socket, "player:check", ({ code }, reply) => {
      if (tooManyTries()) return reply({ ok: false, ...msg("tooManyTries") });
      const room = rooms.get(code);
      if (!room) return reply({ ok: false, ...msg("noGame") });
      reply({ ok: true, data: { code: room.code, quizTitle: room.quiz.title } });
    });

    on(socket, "player:join", ({ code, name }, reply) => {
      if (tooManyTries()) return reply({ ok: false, ...msg("tooManyTries") });
      const room = rooms.get(code);
      if (!room) return reply({ ok: false, ...msg("noGame") });
      if (room.phase === "final") return reply({ ok: false, ...msg("gameFinished") });
      if (room.solo) return reply({ ok: false, ...msg("gameIsSolo") });
      const checked = cleanName(name);
      if ("error" in checked) return reply({ ok: false, ...checked.error });
      const clean = checked.name;
      if (room.nameTaken(clean)) return reply({ ok: false, ...msg("nameTaken") });
      const player = room.addPlayer(clean, socket.id);
      reply({ ok: true, data: { code: room.code, token: player.token } });
      room.broadcast();
    });

    on(socket, "player:resume", ({ code, token }, reply) => {
      const room = rooms.get(code);
      const player = room?.findPlayerByToken(token);
      if (!room || !player) return reply({ ok: false, ...msg("sessionExpired") });
      player.socketId = socket.id;
      reply({ ok: true, data: { code: room.code } });
      room.broadcast();
    });

    on(socket, "player:leave", (_p, reply) => {
      for (const room of rooms.all()) {
        const player = room.findPlayerBySocket(socket.id);
        if (player) {
          room.leave(player);
          return reply({ ok: true });
        }
      }
      reply({ ok: true }); // not in a game: nothing to leave
    });

    on(socket, "player:answer", ({ optionIndex, picks }, reply) => {
      for (const room of rooms.all()) {
        const player = room.findPlayerBySocket(socket.id);
        if (player) {
          const err = room.answer(player, Array.isArray(picks) ? picks : Number(optionIndex));
          return reply(err ? { ok: false, ...err } : { ok: true });
        }
      }
      reply({ ok: false, ...msg("notInGame") });
    });

    on(socket, "player:team", ({ teamId }, reply) => {
      for (const room of rooms.all()) {
        const player = room.findPlayerBySocket(socket.id);
        if (player) {
          const err = room.chooseTeam(player, teamId);
          return reply(err ? { ok: false, ...err } : { ok: true });
        }
      }
      reply({ ok: false, ...msg("notInGame") });
    });

    // ---------------- disconnect ----------------

    socket.on("disconnect", () => {
      for (const room of rooms.all()) {
        room.controllerSockets.delete(socket.id);
        if (room.hostSocketId === socket.id) hostLeft(room);
        const player = room.findPlayerBySocket(socket.id);
        if (player) {
          player.socketId = null;
          room.broadcast();
        }
      }
    });
  });
}

/**
 * Brings back games saved before a restart. Their screens reconnect by themselves (host:resume and
 * player:resume); a game whose host doesn't come back closes after the usual wait.
 */
export function restoreGames(games: SavedGame[], discard: (code: string) => void): number {
  if (!registry) throw new Error("attachSocketHandlers first");
  let restored = 0;
  for (const g of games) {
    try {
      const room = registry.restore(g.state, g.quiz);
      if (!room) {
        discard(g.code);
        continue;
      }
      saveReportOnFinish(room);
      // Finished just before the restart, its report not saved yet: save it now.
      if (room.phase === "final" && !room.meta.reportId) room.onFinish?.(room);
      restored++;
    } catch (e) {
      log.error("game.restore_failed", e, { code: g.code });
      discard(g.code);
    }
  }
  return restored;
}
