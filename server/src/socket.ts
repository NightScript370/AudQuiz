import type { Server, Socket } from "socket.io";
import { prisma, quizInclude, toQuizFull, keyMatches } from "./db";
import { userFromCookie } from "./auth";
import { canHost, cleanQuiz, quizInputSchema, type MediaKinds } from "./routes/quizzes";
import { RoomRegistry, type Room } from "./rooms";
import { MAX_NAME_LENGTH, mediaKindOf, type Ack, type QuizFull } from "../../shared/types";

/** Ids of media kept on the host's device (device-only quizzes): "local-" and a random id. */
const LOCAL_MEDIA_ID = /^local-[A-Za-z0-9_-]{1,58}$/;

type Reply = (ack: Ack<any>) => void;

/** Collapses spaces and checks length; returns the clean name or an error. */
function cleanName(name: unknown): { name: string } | { error: string } {
  const clean = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (!clean) return { error: "Please enter a name" };
  if (clean.length > MAX_NAME_LENGTH) return { error: `Name must be at most ${MAX_NAME_LENGTH} characters` };
  return { name: clean };
}

/** Wraps a handler so a missing callback or a thrown error never crashes the server. */
function on(socket: Socket, event: string, fn: (payload: any, reply: Reply) => Promise<void> | void) {
  socket.on(event, async (payload: unknown, cb: unknown) => {
    const reply: Reply = typeof cb === "function" ? (cb as Reply) : () => {};
    try {
      await fn(payload ?? {}, reply);
    } catch (e) {
      console.error(`[socket] ${event} failed`, e);
      reply({ ok: false, error: "Server error" });
    }
  });
}

export function attachSocketHandlers(io: Server) {
  const rooms = new RoomRegistry({ toSocket: (id, event, payload) => io.to(id).emit(event, payload) });

  function hostRoomOf(socket: Socket): Room | undefined {
    for (const r of rooms.all()) if (r.hostSocketId === socket.id) return r;
    return undefined;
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
      if (typeof quizId !== "string") return reply({ ok: false, error: "Missing quiz" });
      const quiz = await prisma.quiz.findUnique({ where: { id: quizId }, include: quizInclude });
      if (!quiz || !canHost(quiz, await userFromCookie(socket.handshake.headers.cookie), key)) {
        return reply({ ok: false, error: "Quiz not found or you don't have access to it" });
      }
      if (quiz.questions.length === 0) return reply({ ok: false, error: "This quiz has no questions yet" });
      openRoom(toQuizFull(quiz), reply);
    });

    // A quiz kept only on the host's device: the server keeps it in memory for this game only.
    // Its pictures, music and fonts stay on the device (phones never show them).
    on(socket, "host:createLocal", async ({ quiz: raw, media }, reply) => {
      const parsed = quizInputSchema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return reply({ ok: false, error: `This quiz can't be played yet: ${issue?.path.join(".")} ${issue?.message}` });
      }
      const kinds: MediaKinds = new Map();
      for (const m of Array.isArray(media) ? media.slice(0, 1000) : []) {
        if (m && typeof m.id === "string" && LOCAL_MEDIA_ID.test(m.id) && typeof m.mimeType === "string") kinds.set(m.id, mediaKindOf(m.mimeType));
      }
      const cleaned = cleanQuiz(parsed.data, kinds);
      if (!cleaned.ok) return reply({ ok: false, error: cleaned.error });
      if (cleaned.quiz.questions.length === 0) return reply({ ok: false, error: "This quiz has no questions yet" });
      const now = new Date().toISOString();
      openRoom({ ...cleaned.quiz, isPublic: false, id: "local", createdAt: now, updatedAt: now }, reply);
    });

    function openRoom(quiz: QuizFull, reply: Reply) {
      const room = rooms.create(quiz);
      room.hostSocketId = socket.id;
      reply({ ok: true, data: { code: room.code, hostToken: room.hostToken } });
      room.broadcast();
    }

    on(socket, "host:resume", ({ code, hostToken }, reply) => {
      const room = rooms.get(code);
      if (!room || typeof hostToken !== "string" || !keyMatches(hostToken, room.hostToken)) {
        return reply({ ok: false, error: "Room not found" });
      }
      room.hostSocketId = socket.id;
      room.hostLeftAt = null;
      room.soloPlayer(socket.id); // solo play: the player is this screen
      reply({ ok: true, data: { code: room.code } });
      room.broadcast();
    });

    // A separate Teams window joins the room as a controller (does not replace the main screen).
    on(socket, "host:attach", ({ code, hostToken }, reply) => {
      const room = rooms.get(code);
      if (!room || typeof hostToken !== "string" || !keyMatches(hostToken, room.hostToken)) {
        return reply({ ok: false, error: "Room not found" });
      }
      room.controllerSockets.add(socket.id);
      reply({ ok: true });
      room.broadcast();
    });

    on(socket, "host:next", (_p, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      room.next();
      reply({ ok: true });
    });

    // Answer reveal: accept other answers or void the question, for this game only (fix null = undo).
    on(socket, "host:fix", ({ fix }, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      const parsed =
        fix === null ? null
        : fix && fix.voided === true ? { voided: true as const }
        : fix && Array.isArray(fix.correct) ? { correct: fix.correct as number[] }
        : undefined;
      if (parsed === undefined) return reply({ ok: false, error: "Invalid fix" });
      const err = room.fixQuestion(parsed);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    // Between questions: jump to a question, a segment's first unplayed question, or the final results.
    on(socket, "host:jump", (payload, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      const target =
        payload.final === true ? { final: true as const }
        : typeof payload.segment === "number" ? { segment: payload.segment }
        : typeof payload.question === "number" ? { question: payload.question }
        : null;
      if (!target) return reply({ ok: false, error: "Invalid jump" });
      const err = room.jumpTo(target);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:mediaEnded", ({ questionIndex }, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      room.openAnswers(Number(questionIndex));
      reply({ ok: true });
    });

    // Solo play: the presenter plays the quiz on the projector (only from an empty lobby).
    on(socket, "host:solo", (_p, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      const err = room.startSolo(socket.id);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:answer", ({ optionIndex }, reply) => {
      const room = hostRoomOf(socket);
      const player = room?.soloPlayer();
      if (!room || !player) return reply({ ok: false, error: "Not playing solo" });
      const err = room.answer(player, Number(optionIndex));
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:end", (_p, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      room.close();
      reply({ ok: true });
    });

    // Moderation and game options: the main host screen or its Teams window.
    on(socket, "host:player:rename", ({ playerId, name }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting" });
      const checked = cleanName(name);
      if ("error" in checked) return reply({ ok: false, error: checked.error });
      const err = room.rename(playerId, checked.name);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:player:kick", ({ playerId }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting" });
      const err = room.kick(playerId);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:streaks", ({ on: enabled }, reply) => {
      const room = hostRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting" });
      const err = room.setStreaks(enabled === true);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:teams:setup", (config, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      const err = room.setupTeams(config);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:teams:off", (_p, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      room.clearTeams();
      reply({ ok: true });
    });

    on(socket, "host:teams:move", ({ playerId, teamId }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      const err = room.moveToTeam(playerId, teamId ?? null);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    on(socket, "host:teams:rename", ({ teamId, name }, reply) => {
      const room = teamControllerRoomOf(socket);
      if (!room) return reply({ ok: false, error: "Not hosting a room" });
      const err = room.renameTeam(teamId, name);
      reply(err ? { ok: false, error: err } : { ok: true });
    });

    // ---------------- attendee ----------------

    on(socket, "player:check", ({ code }, reply) => {
      const room = rooms.get(code);
      if (!room) return reply({ ok: false, error: "No game with that code" });
      reply({ ok: true, data: { code: room.code, quizTitle: room.quiz.title } });
    });

    on(socket, "player:join", ({ code, name }, reply) => {
      const room = rooms.get(code);
      if (!room) return reply({ ok: false, error: "No game with that code" });
      if (room.phase === "final") return reply({ ok: false, error: "This game has finished" });
      if (room.solo) return reply({ ok: false, error: "This game is being played solo" });
      const checked = cleanName(name);
      if ("error" in checked) return reply({ ok: false, error: checked.error });
      const clean = checked.name;
      if (room.nameTaken(clean)) return reply({ ok: false, error: "That name is already taken in this room" });
      const player = room.addPlayer(clean, socket.id);
      reply({ ok: true, data: { code: room.code, token: player.token } });
      room.broadcast();
    });

    on(socket, "player:resume", ({ code, token }, reply) => {
      const room = rooms.get(code);
      const player = room?.findPlayerByToken(token);
      if (!room || !player) return reply({ ok: false, error: "Session expired" });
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

    on(socket, "player:answer", ({ optionIndex }, reply) => {
      for (const room of rooms.all()) {
        const player = room.findPlayerBySocket(socket.id);
        if (player) {
          const err = room.answer(player, Number(optionIndex));
          return reply(err ? { ok: false, error: err } : { ok: true });
        }
      }
      reply({ ok: false, error: "Not in a game" });
    });

    on(socket, "player:team", ({ teamId }, reply) => {
      for (const room of rooms.all()) {
        const player = room.findPlayerBySocket(socket.id);
        if (player) {
          const err = room.chooseTeam(player, teamId);
          return reply(err ? { ok: false, error: err } : { ok: true });
        }
      }
      reply({ ok: false, error: "Not in a game" });
    });

    // ---------------- disconnect ----------------

    socket.on("disconnect", () => {
      for (const room of rooms.all()) {
        room.controllerSockets.delete(socket.id);
        if (room.hostSocketId === socket.id) {
          room.hostSocketId = null;
          room.hostLeftAt = Date.now();
          room.broadcast(); // phones show "the host disconnected"
        }
        const player = room.findPlayerBySocket(socket.id);
        if (player) {
          player.socketId = null;
          room.broadcast();
        }
      }
    });
  });
}
