// Engine test without a database: npx tsx src/rooms.test.ts
import assert from "node:assert/strict";
import { HOST_ABANDON_MS, Room, RoomRegistry, SOLO_ABANDON_MS, cpuPicks, cpuSetPicks, standingOf } from "./rooms";
import { shuffleForGame } from "./shuffle";
import { cleanQuiz, quizInputSchema } from "./routes/quizzes";
import { quizFlags } from "./review";
import { DEFAULT_MASCOT, MASCOT_MOMENTS, MAX_QUESTIONS, DEFAULT_THEME, cleanThemeMedia, mascotLines, mascotScripts, mergeMascot, mergeTheme, pickAnimation, topPick, finaleScripts, type GameOutcome, type Mascot, type MascotOverride, type MascotStep, type SavedSegment, autoEliminationPoints, finalistsCut, scoreFor, selectAllShare, streakBonus, selectEliminated, resolveMusic, type QuizFull, MAX_LOOKS, patternTokens, presetMediaIds, presetTheme, remapPresetMedia, segmentTheme } from "../../shared/types";
import { plainText, textParts, tidyLineBreaks } from "../../shared/richText";

const quiz: QuizFull = {
  id: "q", title: "Test", description: "", isPublic: true, mode: "classic", theme: DEFAULT_THEME, music: {}, transition: "fade", shuffleQuestions: false,
  shuffleSegments: false, royaleAuto: null, segments: [],
  createdAt: "", updatedAt: "",
  questions: [
    { id: "q1", text: "2+2?", timeLimitSec: 10, music: null, transition: null, theme: null, mediaId: null, mediaKind: null, timerStart: "with_question", shuffleAnswers: false,
      options: [{ id: "a", text: "3", isCorrect: false, mediaId: null, pinned: false }, { id: "b", text: "4", isCorrect: true, mediaId: null, pinned: false }] },
    { id: "q2", text: "Pick a vowel", timeLimitSec: 10, music: null, transition: "zoom", theme: { accent: "#fff" }, mediaId: null, mediaKind: null, timerStart: "with_question", shuffleAnswers: false,
      options: [{ id: "c", text: "A", isCorrect: true, mediaId: null, pinned: false }, { id: "d", text: "B", isCorrect: false, mediaId: null, pinned: false }, { id: "e", text: "E", isCorrect: true, mediaId: null, pinned: false }] },
  ],
};

const sent: { id: string; event: string; payload: any }[] = [];
const reg = new RoomRegistry({ toSocket: (id, event, payload) => sent.push({ id, event, payload }) });
const room = reg.create(quiz);
room.hostSocketId = "host";

assert.equal(scoreFor(true, 0, 10000), 1000);
assert.equal(scoreFor(true, 10000, 10000), 500);
assert.equal(scoreFor(true, 5000, 10000), 750);
assert.equal(scoreFor(false, 0, 10000), 0);

const alice = room.addPlayer("Alice", "s1");
const bob = room.addPlayer("Bob", "s2");
assert.ok(room.nameTaken(" alice "), "names are unique case-insensitively");

room.next(); // lobby -> Q1
assert.equal(room.phase, "question");
assert.equal(room.hostState().question!.options.some((o) => o.isCorrect), false, "host must not show the answer during the question");
assert.ok(room.playerState(alice).text!.question.length > 0, "phones can show the question's words");
assert.equal(room.playerState(alice).text!.correct, null, "phones must not learn the answer during the question");
await new Promise((r) => setTimeout(r, 30)); // ensure late joiner is strictly after question start
const carol = room.addPlayer("Carol", "s3"); // late join
assert.match(room.answer(carol, 1)!.error, /joined during/);
assert.equal(room.answer(alice, 1), null);
assert.equal(room.answer(alice, 0)?.error, "Already answered");
assert.equal(room.phase, "question");
assert.equal(room.answer(bob, 0), null); // everyone eligible answered -> reveal
assert.equal(room.phase, "reveal");
// Loose bound: a busy machine can delay the 30 ms wait above; 900 still means "answered within 2 s".
assert.ok(alice.score > 900, `fast correct answer near 1000, got ${alice.score}`);
assert.equal(bob.score, 0);
assert.deepEqual(room.hostState().answerCounts, [1, 1]);
assert.equal(room.playerState(alice).result!.correct, true);
assert.deepEqual(room.playerState(alice).text!.correct, [1], "the right answer reaches phones at the reveal");
assert.equal(room.playerState(carol).result, null, "late joiner has no result for Q1");

room.next(); // reveal -> leaderboard
assert.equal(room.phase, "leaderboard");
room.next(); // -> Q2
assert.equal(room.phase, "question");
assert.equal(room.hostState().question!.transition, "zoom");
assert.equal(room.hostState().question!.theme.accent, "#fff");
assert.equal(room.playerState(carol).canAnswer, true, "late joiner plays from the next question");
assert.equal(room.answer(carol, 2), null); // second correct option also scores
assert.equal(room.answer(bob, 0), null);
room.next(); // host ends early (alice didn't answer)
assert.equal(room.phase, "reveal");
assert.ok(carol.score > 900 && bob.score > 900);
const board = room.leaderboard();
assert.equal(board.length, 3);
for (let i = 1; i < board.length; i++) assert.ok(board[i - 1].score >= board[i].score, "leaderboard sorted by score");
assert.equal(board[0].rank, 1);
room.next(); // last reveal -> final
assert.equal(room.phase, "final");

// Timer expiry path
const room2 = reg.create(quiz);
const dave = room2.addPlayer("Dave", "s9");
room2.next();
(room2 as any).endsAt = Date.now() - 1000; // simulate time past the grace period
assert.equal(room2.answer(dave, 1)?.error, "Time is up");
room2.close();
room.close();

// ---------------- selectEliminated (pure rules) ----------------
const P = (name: string, score: number, correctTimeMs = 0) => ({ name, score, correctTimeMs });
const names = (xs: { name: string }[]) => xs.map((x) => x.name).sort().join(",");
const field = [P("a", 3000, 100), P("b", 2000, 100), P("c", 1000, 100), P("d", 500, 100)];
assert.equal(names(selectEliminated(field, { type: "percent", value: 50 })), "c,d");
assert.equal(names(selectEliminated(field, { type: "percent", value: 30 })), "d", "30% of 4 rounds down to 1");
assert.equal(names(selectEliminated(field, { type: "bottom_n", value: 1 })), "d");
assert.equal(names(selectEliminated(field, { type: "min_points", value: 1500 })), "c,d", "min points uses total score");
// Ties at the cutoff: the faster player survives
assert.equal(names(selectEliminated([P("a", 1000, 900), P("b", 1000, 400), P("c", 3000)], { type: "bottom_n", value: 1 })), "a");
// Exactly tied at the cutoff: all survive
assert.equal(names(selectEliminated([P("a", 1000, 500), P("b", 1000, 500), P("c", 3000)], { type: "bottom_n", value: 1 })), "");
// Wipeout guard: the top player always survives
assert.equal(names(selectEliminated(field, { type: "min_points", value: 999999 })), "b,c,d");
assert.equal(names(selectEliminated(field, { type: "bottom_n", value: 10 })), "b,c,d");
assert.equal(names(selectEliminated([P("a", 0), P("b", 0)], { type: "min_points", value: 10 })), "", "tied top players all survive");

// ---------------- Battle Royale room flow ----------------
const opt = (correct: boolean, id: string) => ({ id, text: id, isCorrect: correct, mediaId: null, pinned: false });
type Rule = { type: "percent" | "min_points" | "bottom_n"; value: number } | null;
/** A segment over questions [start, start + count) with default settings. */
const seg = (start: number, count: number, over: Partial<SavedSegment> = {}): SavedSegment => ({
  id: `seg${start}`, name: `Seg ${start}`, description: "", mediaId: null, showIntro: false, start, count,
  theme: null, music: null, transition: null, defaultTimeLimitSec: null, pointsMultiplier: 1, streaks: true, speedBonus: true,
  leaderboard: "every", eliminationAfter: null, ...over,
});
/** One segment per rule: a question ending a group gets a rule (like the old per-question setting). */
const groups = (rules: Rule[]): SavedSegment[] => {
  const out: SavedSegment[] = [];
  let start = 0;
  rules.forEach((r, i) => {
    if (r || i === rules.length - 1) {
      out.push(seg(start, i - start + 1, { eliminationAfter: r }));
      start = i + 1;
    }
  });
  return out;
};
const brq = (id: string, _rule?: Rule) => ({
  id, text: id, timeLimitSec: 10, music: null, transition: null, theme: null, mediaId: null, mediaKind: null, timerStart: "with_question" as const, shuffleAnswers: false,
  options: [opt(true, id + "y"), opt(false, id + "n")],
});
const brQuiz: QuizFull = {
  ...quiz, mode: "battle_royale",
  questions: [brq("g1"), brq("g2"), brq("g3"), brq("last")],
  segments: groups([{ type: "bottom_n", value: 1 }, { type: "percent", value: 50 }, null, { type: "bottom_n", value: 1 }]),
};
const br = reg.create(brQuiz);
br.hostSocketId = "host";
const [w, x, y, z] = ["W", "X", "Y", "Z"].map((n, i) => br.addPlayer(n, "b" + i));
br.next(); // Q g1
assert.equal(br.hostState().royale!.nextRule!.type, "bottom_n");
br.answer(w, 0); br.answer(x, 0); br.answer(y, 0); br.answer(z, 1); // Z wrong -> reveal
assert.equal(br.phase, "reveal");
br.next(); assert.equal(br.phase, "leaderboard");
br.next(); assert.equal(br.phase, "elimination");
assert.deepEqual(br.hostState().royale!.lastElimination!.eliminated.map((e) => e.name), ["Z"]);
assert.equal(br.playerState(z).royale!.eliminatedNow, true);
assert.equal(br.playerState(w).royale!.eliminatedNow, false);
assert.equal(br.hostState().royale!.aliveCount, 3);
br.next(); // Q g2
assert.equal(br.phase, "question");
assert.equal(br.playerState(z).canAnswer, false);
assert.equal(br.answer(z, 0)?.error, "You have been eliminated");
await new Promise((r) => setTimeout(r, 30));
const late = br.addPlayer("Late", "b9"); // joins mid-question, alive, plays from next
assert.equal(br.answer(late, 0)?.error, "You joined during this question; you can answer from the next one");
br.answer(w, 0); br.answer(x, 1); br.answer(y, 1); // W, X, Y answered (Late not eligible, Z out) -> reveal
assert.equal(br.phase, "reveal");
assert.equal(br.playerState(z).result, null, "eliminated player gets no result");
// X and Y answer in the same instant (set explicitly: a clock tick between their answers would break the tie).
y.correctTimeMs = x.correctTimeMs;
br.next(); br.next(); // leaderboard -> elimination: 50% of 4 alive (W,X,Y,Late) = 2
assert.equal(br.phase, "elimination");
// 50% of 4 cuts X/Y/Late's bottom two, but X and Y are exactly tied at the cutoff and both survive: only Late goes.
assert.equal(br.hostState().royale!.aliveCount, 3);
assert.deepEqual(br.hostState().royale!.lastElimination!.eliminated.map((e) => e.name), ["Late"]);
const board2 = br.leaderboard();
assert.equal(board2[0].name, "W");
assert.equal(board2.at(-1)!.name, "Z", "earliest eliminated ranks last");
assert.ok(board2.slice(0, 3).every((e) => !e.eliminated) && board2.slice(3).every((e) => e.eliminated), "survivors ranked above eliminated");
// Remaining: W and whichever of X/Y/Late was fastest; force the end-early path:
br.next(); // Q g3 (no rule)
for (const p of br.alivePlayers()) br.answer(p, p === w ? 0 : 1);
br.next(); br.next(); // reveal -> leaderboard -> (no rule) Q last
assert.equal(br.phase, "question");
assert.equal(br.questionIndex, 3);
assert.equal(br.hostState().royale!.nextRule, null, "no elimination after the last question");
br.close();

// One survivor ends the game early
const solo = reg.create({ ...brQuiz, questions: [brq("s1"), brq("s2"), brq("s3")], segments: groups([{ type: "bottom_n", value: 1 }, null, null]) });
const s1 = solo.addPlayer("S1", "c1"); const s2 = solo.addPlayer("S2", "c2");
solo.next(); solo.answer(s1, 0); solo.answer(s2, 1);
solo.next(); solo.next(); assert.equal(solo.phase, "elimination");
solo.next(); assert.equal(solo.phase, "final", "game ends when one survivor is left");
assert.equal(solo.leaderboard()[0].name, "S1");
solo.close();

// ---------------- music per screen ----------------
const S = (mediaId: string, loop = true) => ({ mediaId, loop });
const qm = { default: S("def"), lobby: S("lob"), reveal: S("rev", false), final: S("fin", false) };
assert.equal(resolveMusic("lobby", qm)!.mediaId, "lob");
assert.equal(resolveMusic("question", qm)!.mediaId, "def", "empty slot falls back to default");
assert.equal(resolveMusic("question", qm, { question: S("q1") })!.mediaId, "q1", "question override wins");
assert.equal(resolveMusic("reveal", qm, { question: S("q1") })!.mediaId, "rev");
assert.equal(resolveMusic("reveal", qm, { reveal: S("q1rev") })!.mediaId, "q1rev");
assert.equal(resolveMusic("final", qm, { reveal: S("x") })!.loop, false);
assert.equal(resolveMusic("leaderboard", {}), null, "nothing set = silence");

const mq: QuizFull = {
  ...brQuiz,
  music: qm,
  questions: [brq("m1"), brq("m2")],
  segments: [seg(0, 1, { eliminationAfter: { type: "bottom_n", value: 1 }, music: { elimination: S("boom", false) } })],
};
const mr = reg.create(mq);
const ma = mr.addPlayer("A", "m-a"); const mb = mr.addPlayer("B", "m-b");
const url = () => mr.hostState().music?.url ?? null;
assert.equal(url(), "/media/lob");
mr.next(); assert.equal(url(), "/media/def"); // question
mr.answer(ma, 0); mr.answer(mb, 1);
assert.equal(url(), "/media/rev"); assert.equal(mr.hostState().music!.loop, false); // reveal, play once
mr.next(); assert.equal(url(), "/media/def"); // leaderboard -> default
mr.next(); assert.equal(url(), "/media/boom", "per-group elimination music"); // elimination
mr.next(); assert.equal(mr.phase, "final"); assert.equal(url(), "/media/fin");
mr.close();

// ---------------- teams ----------------
{
  const tr = reg.create(quiz);
  const ps = ["P1", "P2", "P3", "P4", "P5"].map((n, i) => tr.addPlayer(n, `t${i}`));
  assert.match(tr.setupTeams({ by: "count", value: 1, assignment: "shuffle", nameStyle: "colors", hidden: false })!.error, /between/);
  assert.equal(tr.setupTeams({ by: "count", value: 2, assignment: "shuffle", nameStyle: "colors", hidden: false }), null);
  assert.deepEqual(tr.teams.map((t) => t.name), ["Red", "Blue"]);
  assert.deepEqual(tr.teams.map((t) => tr.teamMembers(t.id).length).sort(), [2, 3], "shuffle splits evenly");
  const late = tr.addPlayer("Late", "t-late");
  assert.deepEqual(tr.teams.map((t) => tr.teamMembers(t.id).length), [3, 3], "late joiner goes to the smallest team");

  // People per team, players choose, with a cap; full teams open a new one.
  assert.equal(tr.setupTeams({ by: "size", value: 3, assignment: "choose", nameStyle: "numbers", hidden: false }), null);
  assert.deepEqual(tr.teams.map((t) => t.name), ["Team 1", "Team 2"]);
  assert.ok(ps.every((p) => p.teamId === null), "choose mode leaves players unassigned");
  assert.equal(tr.playerState(ps[0]).teamChoice!.length, 2);
  const [t1, t2] = tr.teams;
  for (const p of ps.slice(0, 3)) assert.equal(tr.chooseTeam(p, t1.id), null);
  assert.equal(tr.chooseTeam(ps[3], t1.id)?.error, "That team is full");
  assert.equal(tr.playerState(ps[3]).teamChoice!.find((t) => t.id === t1.id)!.full, true);
  assert.equal(tr.chooseTeam(ps[0], t2.id)?.error, "You already have a team");
  assert.equal(tr.playerState(ps[0]).teamChoice, null);
  assert.equal(tr.chooseTeam(ps[3], t2.id), null);
  const x = tr.addPlayer("X", "t-x"); tr.addPlayer("W", "t-w"); const y = tr.addPlayer("Y", "t-y");
  assert.equal(x.teamId, t2.id, "late joiner fills the open team");
  assert.equal(tr.teams.length, 3, "all teams full -> a new team is opened");
  assert.equal(y.teamId, tr.teams[2].id);
  assert.equal(tr.teams[2].name, "Team 3");

  // Host moves and renames; unassigned players are filled in at Start.
  assert.equal(tr.moveToTeam(y.id, t1.id), null, "host may go over the size");
  assert.equal(tr.renameTeam(t1.id, "  The   Owls "), null);
  assert.equal(t1.name, "The Owls");
  assert.equal(tr.renameTeam(t1.id, "  ")?.error, "Please enter a name");
  // ps[4] and Late never picked a team.
  tr.next(); // Start
  assert.ok([...tr.players.values()].every((p) => p.teamId !== null), "everyone has a team once the game starts");

  // Team score is the average of members' points.
  for (const p of tr.players.values()) p.score = 0;
  ps[0].score = 900; ps[1].score = 300; // both in The Owls
  const owls = tr.teamStandings().find((t) => t.id === t1.id)!;
  assert.equal(owls.score, Math.round(1200 / owls.memberIds.length));
  assert.equal(owls.rank, 1);
  assert.equal(tr.playerState(ps[0]).team!.name, "The Owls");
  assert.equal(tr.hostState().leaderboard.find((e) => e.playerId === ps[0].id)!.teamId, t1.id);

  tr.clearTeams();
  assert.equal(tr.hostState().teams, null);
  assert.equal(tr.playerState(ps[0]).team, null);
  tr.close();
}

// ---------------- hidden teams ----------------
{
  const hr = reg.create(quiz);
  const a = hr.addPlayer("A", "h-a"); const b = hr.addPlayer("B", "h-b"); const c = hr.addPlayer("C", "h-c");
  assert.match(hr.setupTeams({ by: "count", value: 2, assignment: "choose", nameStyle: "colors", hidden: true })!.error, /Hidden/);
  assert.equal(hr.setupTeams({ by: "count", value: 2, assignment: "manual", nameStyle: "colors", hidden: true }), null);
  assert.equal(hr.moveToTeam(a.id, hr.teams[0].id), null);
  assert.equal(hr.hostState().teams!.secret, true);
  assert.equal(hr.playerState(a).team, null, "phones don't learn hidden teams in the lobby");
  const late = hr.addPlayer("D", "h-d");
  assert.notEqual(late.teamId, null, "late joiner is placed, silently");
  assert.equal(hr.playerState(late).team, null);
  hr.controllerSockets.add("teams-window");
  const before = sent.length;
  hr.broadcast();
  assert.ok(sent.slice(before).some((m) => m.id === "teams-window" && m.event === "host:state"), "Teams window gets host state");
  hr.next(); // Start -> team reveal
  assert.equal(hr.phase, "teams");
  assert.ok([b, c].every((p) => p.teamId !== null), "unassigned players are placed at the reveal");
  assert.equal(hr.hostState().teams!.secret, false);
  assert.equal(hr.playerState(a).team!.name, "Red");
  hr.next();
  assert.equal(hr.phase, "question");
  assert.equal(hr.questionIndex, 0);
  hr.close();
}

// ---------------- question media ----------------
{
  const clipQ = (id: string, timerStart: "with_question" | "after_media") => ({
    ...quiz.questions[0], id, mediaId: `m-${id}`, mediaKind: "video" as const, timerStart,
    options: quiz.questions[0].options.map((o, i) => ({ ...o, mediaId: i === 0 ? "pic" : null })),
  });
  const cr = reg.create({ ...quiz, questions: [clipQ("c1", "after_media"), clipQ("c2", "with_question")] });
  const a = cr.addPlayer("A", "c-a");
  cr.next(); // Q1: clip first
  let hs = cr.hostState();
  assert.equal(hs.question!.awaitingMedia, true);
  assert.equal(hs.endsAt, null, "no timer while the clip plays");
  assert.deepEqual(hs.question!.media, { url: "/media/m-c1", kind: "video" });
  assert.equal(hs.question!.options[0].mediaUrl, "/media/pic");
  assert.equal(cr.playerState(a).awaitingMedia, true);
  assert.equal(cr.playerState(a).canAnswer, false);
  assert.equal(cr.answer(a, 1)?.error, "Answers open after the clip");
  const late = cr.addPlayer("L", "c-l"); // joins during the clip: may answer once it opens
  cr.openAnswers(5); // stale index is ignored
  assert.equal(cr.hostState().question!.awaitingMedia, true);
  cr.openAnswers(0);
  hs = cr.hostState();
  assert.equal(hs.question!.awaitingMedia, false);
  assert.ok(hs.endsAt !== null);
  assert.equal(cr.playerState(late).canAnswer, true);
  assert.equal(cr.answer(a, 1), null);
  cr.next(); // end -> reveal
  cr.next(); // leaderboard
  cr.next(); // Q2: timer with the question
  assert.equal(cr.hostState().question!.awaitingMedia, false);
  assert.ok(cr.hostState().endsAt !== null);
  cr.close();

  // Host Next while the clip plays opens answering (e.g. autoplay blocked).
  const nr = reg.create({ ...quiz, questions: [clipQ("n1", "after_media")] });
  nr.addPlayer("A", "n-a");
  nr.next();
  nr.next();
  assert.equal(nr.phase, "question");
  assert.equal(nr.hostState().question!.awaitingMedia, false);
  nr.close();
}

// ---------------- mascot ----------------
{
  const line = (text: string, mediaId: string | null = null): MascotStep => ({ text, mediaId, seconds: null });
  const base: Mascot = {
    ...DEFAULT_MASCOT, idleMediaId: "idle", happyPercent: 60,
    moments: { right: [[line("Yes!")]], wrong: [[line("Oh no")], [line("Hm"), line("", "sad")]], question: [[line("")]] },
  };

  // Overrides replace single moments and settings; the rest is inherited.
  const merged = mergeMascot(base, { size: 40, moments: { wrong: [] } })!;
  assert.equal(merged.size, 40);
  assert.equal(merged.idleMediaId, "idle");
  assert.equal(mascotScripts(merged, "right").length, 1);
  assert.equal(mascotScripts(merged, "wrong").length, 0, "an emptied moment is silent");
  assert.equal(mergeMascot(base, null), base);
  assert.equal(mergeMascot(null, { size: 40 })!.on, false, "changing a setting alone shows no mascot");
  assert.deepEqual(mascotScripts(mergeMascot(base, { on: false }), "right"), []);
  assert.equal(mascotScripts(base, "noAnswer").length, 2, "nobody answered falls back to wrong");
  assert.deepEqual(mascotScripts(base, "question"), [], "empty steps don't count");
  assert.equal(mergeTheme({ ...DEFAULT_THEME, mascot: base }, { mascot: { side: "start" } }).mascot!.moments.right, base.moments.right);

  // A deleted picture is cleared; the text stays.
  const cleaned = cleanThemeMedia({ ...DEFAULT_THEME, mascot: { ...base, moments: { right: [[line("Yes!", "gone")]] } } }, new Set(["idle"]));
  assert.equal(cleaned.mascot!.idleMediaId, "idle");
  assert.deepEqual(cleaned.mascot!.moments.right, [[line("Yes!")]]);

  // 3D models: an animation alone is a step only with a model; a missing animation falls back to idle.
  const wave: MascotStep = { text: "", mediaId: null, seconds: null, animation: "Wave", once: true };
  const in3d: Mascot = { ...base, modelId: "bot", turn: -30, moments: { right: [[wave]] } };
  assert.equal(mascotScripts(in3d, "right").length, 1);
  assert.equal(mascotScripts({ ...in3d, modelId: null }, "right").length, 0);
  assert.equal(pickAnimation(["Run", "Bot|Idle", "Wave"], "Wave", "Run"), "Wave");
  assert.equal(pickAnimation(["Run", "Bot|Idle", "Wave"], "Jump", "Run"), "Run");
  assert.equal(pickAnimation(["Run", "Bot|Idle", "Wave"], "Jump", null), "Bot|Idle");
  assert.equal(pickAnimation([], "Jump", null), null);
  const with3d = quizInputSchema.safeParse({ ...quiz, description: "", theme: { ...DEFAULT_THEME, mascot: in3d } });
  assert.ok(with3d.success, JSON.stringify(with3d.error?.issues));
  for (const [kind, kept] of [["model", "bot"], ["image", null]] as const) {
    const c = cleanQuiz(with3d.data!, new Map([["bot", kind]]));
    assert.ok(c.ok && c.quiz.theme.mascot!.modelId === kept, "only a 3D model file can be the model");
    assert.ok(c.ok && c.quiz.theme.mascot!.moments.right![0][0].animation === "Wave");
  }

  // Picture changes: a move of its own makes a step count, for pictures only; unknown ones aren't saved.
  const shake: MascotStep = { text: "", mediaId: null, seconds: null, move: "shake", stay: true };
  const moving: Mascot = { ...base, move: "squash", squash: 40, moments: { right: [[shake]] } };
  assert.equal(mascotScripts(moving, "right").length, 1);
  assert.equal(mascotScripts({ ...moving, modelId: "bot" }, "right").length, 0);
  assert.equal(mascotScripts({ ...moving, moments: { right: [[{ ...shake, move: "none" }]] } }, "right").length, 0);
  const saveMoving = (m: unknown) => quizInputSchema.safeParse({ ...quiz, description: "", theme: { ...DEFAULT_THEME, mascot: m } });
  const kept = saveMoving(moving);
  assert.ok(kept.success);
  assert.deepEqual(kept.data!.theme.mascot, moving);
  assert.ok(!saveMoving({ ...moving, move: "moonwalk" }).success);
  assert.ok(!saveMoving({ ...moving, squash: 500 }).success);

  // Reviewing: every line is listed in playing order, also a hidden mascot's, and the word filter reads them all.
  const says = (text: string): MascotStep => ({ text, mediaId: null, seconds: null });
  const talker: Mascot = { ...base, on: false, moments: { right: [[says("Yes!"), says(" "), says("Well done")], [says("Wow")]], lobby: [[says("Hello")]], wrong: [[says("")]] } };
  assert.deepEqual(mascotLines(talker), [
    { moment: "lobby", lines: ["Hello"] },
    { moment: "right", lines: ["Yes!", "Well done"] },
    { moment: "right", lines: ["Wow"] },
  ]);
  assert.deepEqual(mascotLines({ size: 20 }), []);
  assert.deepEqual(mascotLines(null), []);
  for (const moment of MASCOT_MOMENTS) {
    const mascot: MascotOverride = { moments: { [moment]: [[says("fine")], [says("ok"), says("shit")]] } };
    assert.equal(mascotLines(mascot).length, 2, `${moment} is listed`);
    const flags = quizFlags({ ...quiz, questions: [{ ...quiz.questions[0], theme: { mascot } }] });
    assert.deepEqual(flags.map((f) => f.where), ["Question 1 mascot"], `${moment} is checked`);
  }

  // The reaction counts everyone who could answer, and follows host fixes.
  const themed: typeof quiz = { ...quiz, theme: { ...DEFAULT_THEME, mascot: base } };
  const mr = reg.create(themed);
  const ps = ["A", "B", "C", "D", "E"].map((n) => mr.addPlayer(n, `m-${n}`));
  mr.next();
  assert.equal(mr.hostState().reaction, null);
  const good = mr.correctAt(0).indexOf(true);
  const bad = mr.correctAt(0).indexOf(false);
  ps.slice(0, 3).forEach((p) => assert.equal(mr.answer(p, good), null));
  assert.equal(mr.answer(ps[3], bad), null);
  mr.next(); // E never answers: 3 of 5 = exactly 60%
  assert.equal(mr.hostState().reaction, "right");
  assert.equal(mr.fixQuestion({ correct: [bad] }), null);
  assert.equal(mr.hostState().reaction, "wrong");
  assert.equal(mr.fixQuestion({ voided: true }), null);
  assert.equal(mr.hostState().reaction, null);
  mr.close();

  const below = reg.create({ ...themed, questions: [{ ...quiz.questions[0], theme: { mascot: { happyPercent: 61 } } }] });
  const bs = ["A", "B", "C", "D", "E"].map((n) => below.addPlayer(n, `b-${n}`));
  below.next();
  bs.slice(0, 3).forEach((p) => below.answer(p, good));
  below.next();
  assert.equal(below.hostState().reaction, "wrong", "3 of 5 is under the question's own 61%");
  below.close();

  const quiet = reg.create(themed);
  quiet.addPlayer("A", "q-a");
  quiet.next();
  quiet.next();
  assert.equal(quiet.hostState().reaction, "noAnswer");
  quiet.close();

  // Answers can wait for the mascot, unless it has nothing to say or is hidden.
  const waits = (mascot: MascotOverride) => {
    const r = reg.create({ ...themed, questions: [{ ...quiz.questions[0], theme: { mascot } }] });
    const p = r.addPlayer("A", "w-a");
    r.next();
    return { r, p };
  };
  const { r: wr, p: wp } = waits({ answersWait: true, moments: { question: [[line("Listen")]] } });
  assert.equal(wr.hostState().question!.awaitingMedia, true);
  assert.equal(wr.hostState().question!.mascotHolds, true);
  assert.equal(wr.hostState().endsAt, null);
  assert.equal(wr.playerState(wp).mascotHolds, true);
  assert.equal(wr.answer(wp, good)?.code, "answersAfterMascot");
  wr.openAnswers(0);
  assert.equal(wr.playerState(wp).canAnswer, true);
  assert.ok(wr.hostState().endsAt !== null);
  wr.close();
  for (const m of [{ answersWait: true }, { answersWait: true, on: false, moments: { question: [[line("Listen")]] } }] as MascotOverride[]) {
    const { r } = waits(m);
    assert.equal(r.hostState().question!.awaitingMedia, false);
    r.close();
  }

  // Saving: partial overrides pass, foreign pictures are dropped, limits hold.
  const input = { ...themed, description: "", isPublic: false, music: {}, segments: [], questions: themed.questions.map((q) => ({ ...q, theme: { mascot: { moments: { wrong: [[line("Here", "foreign")]] } } } })) };
  const parsed = quizInputSchema.safeParse(input);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  const saved = cleanQuiz(parsed.data!, new Map([["idle", "image"]]));
  assert.ok(saved.ok);
  if (saved.ok) {
    assert.equal(saved.quiz.theme.mascot!.idleMediaId, "idle");
    assert.deepEqual(saved.quiz.questions[0].theme!.mascot!.moments!.wrong, [[line("Here")]]);
  }
  assert.ok(!quizInputSchema.safeParse({ ...input, theme: { ...themed.theme, mascot: { ...base, size: 500 } } }).success);
}

// ---------------- mascot: lines for the most-picked answer ----------------
{
  assert.equal(topPick([3, 2, 2, 1]), 0, "the most votes win, even under half");
  assert.equal(topPick([1, 3, 3]), null, "a tie has no winner");
  assert.equal(topPick([0, 0]), null, "nobody answered");

  const say = (text: string, mediaId: string | null = null): MascotStep => ({ text, mediaId, seconds: null });
  const tenna: Mascot = { ...DEFAULT_MASCOT, moments: { right: [[say("Yes!")]], wrong: [[say("No!")]] } };
  // a, b and d have lines; c has only an empty step.
  const options = ["a", "b", "c", "d"].map((id, i) => ({ ...opt(i < 2, id), mascot: [[say(id === "c" ? " " : `On ${id}`)]] }));
  const tv: QuizFull = { ...quiz, theme: { ...DEFAULT_THEME, mascot: tenna }, questions: [{ ...quiz.questions[0], options }] };
  const play = (picks: number[], q: QuizFull = tv) => {
    const r = reg.create(q);
    const ps = picks.map((_, i) => r.addPlayer(`P${i}`, `pick-${i}`));
    r.next();
    assert.equal(r.hostState().reactionPick, null, "nothing before the reveal");
    ps.forEach((p, i) => { if (picks[i] >= 0) assert.equal(r.answer(p, picks[i]), null); });
    if (r.phase === "question") r.next();
    return r;
  };
  const pickOf = (picks: number[], q?: QuizFull) => {
    const r = play(picks, q);
    const { reactionPick } = r.hostState();
    r.close();
    return reactionPick;
  };
  assert.equal(pickOf([0, 0, 0, 1, 1, 3]), 0);
  assert.equal(pickOf([1, 1, 0]), 1, "each answer has its own lines");
  assert.equal(pickOf([3, 3, 0]), 3, "a wrong answer too");
  assert.equal(pickOf([0, 0, 1, 1]), null, "a tie gets the usual reaction");
  assert.equal(pickOf([2, 2, 0]), null, "an answer without lines gets the usual reaction");
  assert.equal(pickOf([-1, -1]), null, "nobody answered");
  assert.equal(pickOf([3, -1, -1]), 3, "players who didn't answer don't count");
  assert.equal(pickOf([0], { ...tv, theme: { ...tv.theme, mascot: { ...tenna, on: false } } }), null, "a hidden mascot says nothing");

  // A host fix changes right and wrong, not what was picked; a voided question has no comment.
  const fr = play([0, 0, 1]);
  assert.equal(fr.fixQuestion({ correct: [3] }), null);
  assert.equal(fr.hostState().reaction, "wrong");
  assert.equal(fr.hostState().reactionPick, 0);
  assert.equal(fr.fixQuestion({ voided: true }), null);
  assert.equal(fr.hostState().reactionPick, null);
  fr.close();

  // Shuffling moves the lines with their answer.
  const mixed = shuffleForGame({ ...tv, questions: [{ ...tv.questions[0], shuffleAnswers: true }] }, () => 0).questions[0].options;
  assert.notDeepEqual(mixed.map((o) => o.id), ["a", "b", "c", "d"]);
  for (const o of mixed) if (o.id !== "c") assert.equal(o.mascot![0][0].text, `On ${o.id}`);

  // Saving keeps the lines, drops foreign pictures, and leaves answers without lines as they were.
  const withPics = [{ ...options[0], mascot: [[say("Mine", "own"), say("Not mine", "foreign")]] }, { ...options[1], mascot: null }, { ...options[2], mascot: [] }];
  const parsed = quizInputSchema.safeParse({ ...tv, questions: [{ ...tv.questions[0], options: withPics }] });
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  const saved = cleanQuiz(parsed.data!, new Map([["own", "image"]]));
  assert.ok(saved.ok);
  if (saved.ok) {
    const [first, ...rest] = saved.quiz.questions[0].options;
    assert.deepEqual(first.mascot, [[say("Mine", "own"), say("Not mine")]]);
    assert.ok(rest.every((o) => !("mascot" in o)));
  }

  // The word filter reads them.
  const rude = { ...tv, questions: [{ ...tv.questions[0], options: [options[0], { ...options[1], mascot: [[say("fine")], [say("shit")]] }] }] };
  assert.deepEqual(quizFlags(rude).map((f) => f.where), ["Question 1, answer 2 mascot"]);
}

// ---------------- mascot: final lines by how the game went ----------------
{
  const say = (text: string, mediaId: string | null = null): MascotStep[][] => [[{ text, mediaId, seconds: null }]];
  const m: Mascot = {
    ...DEFAULT_MASCOT, moments: { final: say("Bye") },
    finale: { tie: say("Tie"), close: { points: 100, scripts: say("Close") }, runaway: { points: 900, scripts: say("Runaway") }, ranges: [{ from: 80, scripts: say("80") }, { from: 0, scripts: say("0") }, { from: 50, scripts: say("50") }] },
  };
  const A = { name: "Ada" }, B = { name: "Ben" };
  const plays = (o: Partial<GameOutcome>, mascot: Mascot = m) => finaleScripts(mascot, { winners: [A], gap: null, percent: null, ...o })?.[0][0].text ?? null;
  assert.equal(plays({ winners: [A, B], percent: 100 }), "Tie", "the winner comes before how well everyone did");
  assert.equal(plays({ gap: 100, percent: 100 }), "Close");
  assert.equal(plays({ gap: 101, percent: 80 }), "80");
  assert.equal(plays({ gap: 900, percent: 100 }), "Runaway");
  assert.equal(plays({ percent: 79.9 }), "50");
  assert.equal(plays({ percent: 0 }), "0");
  assert.equal(plays({}), null, "nothing applies: the general lines");
  assert.equal(plays({ winners: [A, B], percent: 60 }, { ...m, finale: { ...m.finale, tie: say(" ") } }), "50", "a tie without lines goes on to the score");
  assert.equal(plays({ percent: 90 }, { ...m, finale: { ranges: [{ from: 80, scripts: [] }, { from: 0, scripts: say("0") }] } }), null, "only the highest range reached counts");
  assert.equal(plays({ percent: 100 }, { ...m, on: false }), null);
  assert.equal(finaleScripts(m, null), null);

  const gq = { ...quiz, questions: ["f1", "f2"].map((id) => ({ ...quiz.questions[0], id })) };
  const toFinal = (r: ReturnType<typeof reg.create>) => { for (let i = 0; r.phase !== "final" && i < 20; i++) r.next(); return r.hostState().outcome!; };
  const g = reg.create(gq);
  const [ga, gb] = ["Ada", "Ben"].map((n) => g.addPlayer(n, `fin-${n}`));
  g.next();
  g.answer(ga, 1); g.answer(gb, 0);
  assert.equal(g.hostState().outcome, null, "only on the final screen");
  const o = toFinal(g); // nobody answers the second question
  assert.deepEqual(o, { winners: [{ name: "Ada" }], gap: ga.score, percent: 25 });
  g.close();

  // Nobody right: everyone shares first place.
  const t = reg.create(gq);
  ["Ada", "Ben"].forEach((n) => t.addPlayer(n, `ft-${n}`));
  assert.deepEqual(toFinal(t), { winners: [A, B], gap: null, percent: 0 });
  t.close();

  // Teams: the team standings decide.
  const tm = reg.create(gq);
  const ps = ["A", "B", "C", "D"].map((n) => tm.addPlayer(n, `fm-${n}`));
  assert.equal(tm.setupTeams({ by: "count", value: 2, assignment: "shuffle", nameStyle: "colors", hidden: false }), null);
  tm.next();
  const first = ps[0].teamId;
  ps.forEach((p) => tm.answer(p, p.teamId === first ? 1 : 0));
  const to = toFinal(tm);
  const teams = tm.teamStandings();
  assert.deepEqual(to.winners.map((w) => w.name), [teams.find((x) => x.id === first)!.name]);
  assert.equal(to.gap, Math.max(...teams.map((x) => x.score)));
  tm.close();

  // Battle Royale has no points gap, solo play no winner.
  const br2 = reg.create({ ...gq, mode: "battle_royale" });
  const bp = br2.addPlayer("A", "fb-a"); br2.addPlayer("B", "fb-b");
  br2.next(); br2.answer(bp, 1);
  const bo = toFinal(br2);
  assert.deepEqual(bo, { winners: [{ name: "A" }], gap: null, percent: 25 });
  br2.close();
  const so = reg.create(gq);
  so.hostSocketId = "fs";
  assert.equal(so.startSolo("fs"), null);
  const sOut = toFinal(so);
  assert.deepEqual(sOut, { winners: [], gap: null, percent: 0 });
  so.close();

  // Saving keeps them, drops foreign pictures, and the word filter reads every kind.
  const pic = { ...m, finale: { tie: say("T", "x"), close: { points: 5, scripts: say("C", "own") }, runaway: { points: 6, scripts: say("R", "x") }, ranges: [{ from: 10, scripts: say("G", "x") }] } };
  const parsed = quizInputSchema.safeParse({ ...gq, theme: { ...DEFAULT_THEME, mascot: pic } });
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  const saved = cleanQuiz(parsed.data!, new Map([["own", "image"]]));
  assert.ok(saved.ok);
  if (saved.ok) assert.deepEqual(saved.quiz.theme.mascot!.finale, { tie: say("T"), close: { points: 5, scripts: say("C", "own") }, runaway: { points: 6, scripts: say("R") }, ranges: [{ from: 10, scripts: say("G") }] });
  assert.deepEqual(mascotLines(pic).map((l) => l.moment), ["final", "tie", "close", "runaway", "range"]);
  const bad = say("shit");
  for (const finale of [{ tie: bad }, { close: { points: 1, scripts: bad } }, { runaway: { points: 1, scripts: bad } }, { ranges: [{ from: 1, scripts: bad }] }]) {
    assert.equal(quizFlags({ ...gq, theme: { ...DEFAULT_THEME, mascot: { ...m, finale } } }).length, 1);
  }
}

// ---------------- leaving / host away ----------------
{
  const lr = reg.create(quiz);
  lr.hostSocketId = "lhost";
  const a = lr.addPlayer("A", "l-a"); const b = lr.addPlayer("B", "l-b");
  lr.next(); // Q1
  assert.equal(lr.answer(a, 1), null);
  lr.leave(b); // B was the last one missing: the question ends
  assert.equal(lr.phase, "reveal");
  const entry = lr.leaderboard().find((e) => e.playerId === b.id)!;
  assert.equal(entry.left, true, "a player who left stays on the board");
  assert.equal(lr.findPlayerByToken(b.token), undefined, "a player who left can't resume");
  assert.ok(lr.nameTaken("b"), "their name stays taken");
  assert.equal(lr.playerState(a).hostConnected, true);
  lr.hostSocketId = null;
  assert.equal(lr.playerState(a).hostConnected, false);
  lr.close();
}

// ---------------- shuffling ----------------
{
  const reverse = (n: number) => 0; // always swap with the first slot: a deterministic, non-identity order
  const four = ["w", "x", "y", "z"].map((id) => opt(id === "y", id));
  const sq = (id: string, over: Partial<QuizFull["questions"][number]> = {}) => ({ ...brq(id, null), shuffleAnswers: true, options: four, ...over });

  // Answers shuffle; correctness travels with the answer.
  const s1 = shuffleForGame({ ...quiz, questions: [sq("s1")] }, reverse);
  assert.notDeepEqual(s1.questions[0].options.map((o) => o.id), ["w", "x", "y", "z"], "answers are shuffled");
  assert.deepEqual([...s1.questions[0].options.map((o) => o.id)].sort(), ["w", "x", "y", "z"], "same answers after shuffling");
  assert.equal(s1.questions[0].options.find((o) => o.isCorrect)!.id, "y", "the correct answer stays correct");

  // A pinned answer keeps its place ("All of the above" last); shuffle off keeps the written order.
  const pinnedLast = four.map((o) => (o.id === "z" ? { ...o, pinned: true } : o));
  const s2 = shuffleForGame({ ...quiz, questions: [sq("s2", { options: pinnedLast }), sq("s3", { shuffleAnswers: false })] }, reverse);
  assert.equal(s2.questions[0].options[3].id, "z", "pinned answer stays last");
  assert.notDeepEqual(s2.questions[0].options.map((o) => o.id), ["w", "x", "y", "z"], "the others still shuffle");
  assert.deepEqual(s2.questions[1].options.map((o) => o.id), ["w", "x", "y", "z"], "shuffle off keeps the order");

  // Questions stay in order unless the quiz shuffles them.
  const plain = { ...quiz, questions: ["a", "b", "c", "d"].map((id) => sq(id, { shuffleAnswers: false })) };
  assert.deepEqual(shuffleForGame(plain, reverse).questions.map((q) => q.id), ["a", "b", "c", "d"]);
  assert.notDeepEqual(shuffleForGame({ ...plain, shuffleQuestions: true }, reverse).questions.map((q) => q.id), ["a", "b", "c", "d"]);

  // Segments: questions shuffle only within their segment; the segment's settings stay with it.
  const ids = (q: QuizFull) => q.questions.map((x) => x.id);
  const segQuiz: QuizFull = {
    ...quiz, shuffleQuestions: true,
    questions: ["a1", "a2", "a3", "loose", "b1", "b2"].map((id) => sq(id, { shuffleAnswers: false })),
    segments: [seg(0, 3, { name: "A" }), seg(4, 2, { name: "B" })],
  };
  const r = shuffleForGame(segQuiz, reverse);
  assert.deepEqual(ids(r).slice(0, 3).sort(), ["a1", "a2", "a3"], "segment A stays together");
  assert.notDeepEqual(ids(r).slice(0, 3), ["a1", "a2", "a3"], "segment A was shuffled");
  assert.equal(r.questions[3].id, "loose", "a question outside segments keeps its place");
  assert.deepEqual(r.segments.map((x) => [x.name, x.start, x.count]), [["A", 0, 3], ["B", 4, 2]]);

  // Segment order shuffles too; loose questions keep their slot and ranges follow the segments.
  const swapped = shuffleForGame({ ...segQuiz, shuffleQuestions: false, shuffleSegments: true }, reverse);
  assert.deepEqual(swapped.segments.map((x) => [x.name, x.start, x.count]), [["B", 0, 2], ["A", 3, 3]]);
  assert.deepEqual(ids(swapped), ["b1", "b2", "loose", "a1", "a2", "a3"], "B now plays first; the loose question stays between the segments");

  // Real randomness: over many games every answer lands first sometimes.
  const firsts = new Set(Array.from({ length: 200 }, () => shuffleForGame({ ...quiz, questions: [sq("rnd")] }).questions[0].options[0].id));
  assert.equal(firsts.size, 4, "every answer can come first");
}

// ---------------- streaks ----------------
{
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 20].map(streakBonus), [0, 50, 100, 150, 200, 250, 250, 250], "+50 per step from 2 in a row, capped at 250");

  const four: QuizFull = { ...quiz, questions: [quiz.questions[0], quiz.questions[0], quiz.questions[0], quiz.questions[0]] };
  const toNext = (r: ReturnType<typeof reg.create>) => { r.next(); r.next(); }; // reveal -> leaderboard -> next question

  const r = reg.create(four);
  r.hostSocketId = "h-streak";
  const d = r.addPlayer("Dee", "sd");
  const e = r.addPlayer("Eve", "se");
  assert.equal(r.hostState().streaks, true, "streaks are on by default");
  r.next(); // Q1: both correct
  r.answer(d, 1); r.answer(e, 1);
  assert.equal(r.playerState(d).result!.streak, 1);
  assert.equal(r.playerState(d).result!.streakBonus, 0, "no bonus for the first correct answer");
  assert.match(r.setStreaks(false)!.error, /before the game starts/, "streaks are fixed once the game starts");
  toNext(r); // Q2: Dee correct, Eve wrong
  const before = d.score;
  r.answer(d, 1); r.answer(e, 0);
  const res = r.playerState(d).result!;
  assert.equal(res.streak, 2);
  assert.equal(res.streakBonus, 50);
  assert.equal(d.score - before, res.points, "the bonus is part of the question's points");
  assert.ok(res.points > 1000, "fast answer plus bonus");
  assert.equal(r.playerState(e).result!.streak, 0, "a wrong answer resets the streak");
  assert.equal(r.leaderboard().find((x) => x.playerId === d.id)!.streak, 2, "the leaderboard shows the streak");
  toNext(r); // Q3: Dee correct, Eve doesn't answer
  r.answer(d, 1);
  r.next(); // host ends the question
  assert.equal(r.playerState(d).result!.streakBonus, 100);
  assert.equal(e.streak, 0, "no answer resets the streak too");
  toNext(r); // Q4: Dee wrong
  r.answer(d, 0); r.answer(e, 1);
  assert.equal(d.streak, 0);
  assert.equal(e.streak, 1);
  r.close();

  // Streaks off: no bonus and no streak shown.
  const off = reg.create(four);
  off.hostSocketId = "h-off";
  const f = off.addPlayer("Fay", "sf");
  assert.equal(off.setStreaks(false), null);
  off.next();
  for (let i = 0; i < 3; i++) {
    off.answer(f, 1);
    assert.equal(off.playerState(f).result!.streakBonus, 0);
    assert.equal(off.leaderboard()[0].streak, 0);
    toNext(off);
  }
  assert.ok(f.score <= 3000, "only base points without streaks");
  off.close();
}

// ---------------- moderation: rename and kick ----------------
{
  const m = reg.create(quiz);
  m.hostSocketId = "h-mod";
  const g = m.addPlayer("Gus", "sg");
  const h = m.addPlayer("Hal", "sh");
  const i = m.addPlayer("Ivy", "si");

  assert.match(m.rename(g.id, "hal")!.error, /already taken/, "rename can't take another player's name");
  assert.equal(m.rename(g.id, "GUS"), null, "changing only the case of your own name is fine");
  assert.equal(m.rename(g.id, "Gary"), null);
  assert.equal(g.name, "Gary");
  assert.deepEqual(sent.filter((x) => x.id === "sg" && x.event === "player:renamed").at(-1)!.payload, { name: "Gary" }, "the phone is told");
  assert.equal(m.playerState(g).name, "Gary");
  assert.match(m.rename("nobody", "X")!.error, /not found/);

  m.next(); // Q1
  m.answer(g, 1); m.answer(h, 1);
  assert.equal(m.phase, "question", "still waiting for Ivy");
  assert.equal(m.kick(i.id), null, "kicking the last missing player ends the question");
  assert.equal(m.phase, "reveal");
  assert.ok(sent.some((x) => x.id === "si" && x.event === "player:kicked"), "the kicked phone is told");
  assert.ok(!m.leaderboard().some((x) => x.playerId === i.id), "kicked players leave the leaderboard");
  assert.ok(!m.hostState().players.some((x) => x.id === i.id));
  assert.equal(m.findPlayerBySocket("si"), undefined);
  assert.equal(m.nameTaken("Ivy"), false, "they may join again under the same name");
  const again = m.addPlayer("Ivy", "si2");
  assert.equal(again.score, 0, "rejoining starts from zero");
  m.close();
}

// ---- standing (the phone's "behind Ada by …" line) ----
{
  const e = (playerId: string, score: number) => ({ playerId, name: playerId.toUpperCase(), score, rank: 0, lastPoints: 0, eliminated: false, teamId: null, left: false, streak: 0 });
  const board = [e("a", 900), e("b", 700), e("c", 700), e("d", 100)];
  assert.deepEqual(standingOf("a", board), { of: 4, ahead: null, leadBy: 200 });
  assert.deepEqual(standingOf("b", board), { of: 4, ahead: { name: "A", gap: 200 }, leadBy: null });
  assert.deepEqual(standingOf("d", board), { of: 4, ahead: { name: "B", gap: 600 }, leadBy: null });
  assert.deepEqual(standingOf("a", [e("a", 0), e("b", 0)]), { of: 2, ahead: null, leadBy: 0 }); // tied for first
  assert.deepEqual(standingOf("a", [e("a", 5)]), { of: 1, ahead: null, leadBy: null });
  assert.equal(standingOf("zz", board), null);
}

// ---- solo play (the presenter answers on the projector) ----
{
  const sr = reg.create({ ...brQuiz, questions: [brq("p1"), brq("p2")], segments: groups([{ type: "bottom_n", value: 1 }, null]) });
  sr.hostSocketId = "h-solo";
  assert.equal(sr.setupTeams({ by: "count", value: 2, assignment: "shuffle", nameStyle: "colors", hidden: false }), null);
  assert.equal(sr.startSolo("h-solo"), null);
  assert.equal(sr.phase, "question");
  assert.equal(sr.royale, false, "no Battle Royale in solo");
  assert.equal(sr.teamConfig, null, "no teams in solo");
  const me = sr.soloPlayer()!;
  assert.equal(me.name, "You");
  assert.equal(me.socketId, "h-solo");
  const correct = sr.quiz.questions[0].options.findIndex((o) => o.isCorrect);
  assert.equal(sr.answer(me, correct), null);
  assert.equal(sr.phase, "reveal", "the only player answered: reveal at once");
  assert.deepEqual(sr.hostState().solo!.pick!.picks, [correct]);
  assert.ok(sr.hostState().solo!.pick!.points > 0);
  assert.deepEqual(sr.hostState().solo!.results, ["right", null], "the question bar: answered right, the next not played");
  sr.next();
  // The segment ended: its results instead of the room leaderboard (and no elimination).
  assert.equal(sr.phase, "leaderboard");
  let sres = sr.hostState().solo!.segmentResults!;
  assert.equal(sres.name, "Seg 0");
  assert.equal(sres.firstNumber, 1);
  assert.equal(sres.review.length, 1);
  assert.deepEqual(sres.review[0].pick!.picks, [correct]);
  assert.deepEqual(sres.next, { kind: "segment", name: "Seg 1" });
  sr.next();
  assert.equal(sr.phase, "question", "solo skips the elimination");
  assert.equal(sr.hostState().solo!.segmentResults, null);
  assert.deepEqual(sr.hostState().solo!.results, ["right", null], "an open question isn't colored yet");
  sr.next(); // time runs out without an answer
  assert.equal(sr.hostState().solo!.pick, null);
  assert.deepEqual(sr.hostState().solo!.results, ["right", "wrong"], "time running out counts as wrong");
  sr.next();
  assert.equal(sr.phase, "leaderboard", "the last segment gets its results too");
  sres = sr.hostState().solo!.segmentResults!;
  assert.equal(sres.firstNumber, 2);
  assert.equal(sres.review[0].pick, null);
  assert.deepEqual(sres.next, { kind: "final" });
  sr.next();
  assert.equal(sr.phase, "final");
  const review = sr.hostState().solo!.review!;
  assert.equal(review.length, 2);
  assert.deepEqual(review[0].pick!.picks, [correct]);
  assert.equal(review[1].pick, null);
  assert.ok(review[0].options.some((o) => o.isCorrect), "the review shows the right answers");
  assert.equal(sr.soloPlayer("h-new")!.socketId, "h-new", "a reloaded host screen takes the player over");
  sr.close();

  const busy = reg.create(quiz);
  busy.addPlayer("Zed", "z1");
  assert.match(busy.startSolo("h2")!.error, /already joined/);
  busy.close();
}

// ---- the editor's demo of one question: straight to it, and never past its answer ----
{
  const dr = reg.create({ ...brQuiz, questions: [brq("d1")], segments: [{ ...seg(0, 1), showIntro: true }] });
  assert.equal(dr.startDemo("h-demo"), null);
  dr.hostSocketId = "h-demo";
  assert.equal(dr.phase, "question", "no segment title screen");
  assert.equal(dr.hostState().demo, true);
  assert.equal(dr.answer(dr.soloPlayer()!, 0), null);
  assert.equal(dr.phase, "reveal");
  dr.next();
  assert.equal(dr.phase, "reveal", "Next doesn't leave the answer");
  assert.ok(dr.jumpTo({ final: true }), "no jump");
  assert.ok(dr.fixQuestion({ voided: true }), "no fix");
  assert.equal(dr.hostState().jump, null);
  assert.equal(dr.hostState().fix, null);
  dr.close();
}

// ---- the demo's CPU players ----
{
  const right = [false, true, false, false];
  const count = (picks: (number | null)[]) => [0, 1, 2, 3].map((i) => picks.filter((p) => p === i).length);
  for (let n = 0; n < 30; n++) {
    assert.deepEqual(count(cpuPicks("mine", right, 2)), [0, 0, 9, 0]);
    const other = count(cpuPicks("notMine", right, 2));
    assert.equal(other[2], 0);
    assert.equal(Math.max(...other), 9, "all on the same other answer");
    for (const c of ["mine", "notMine", "nobody"] as const) assert.ok(cpuPicks(c, right, null).every((p) => p === null));
    assert.equal(count(cpuPicks("right", right, 0))[1], 9);
    assert.equal(count(cpuPicks("wrong", right, 1))[1], 0);
    assert.equal(count(cpuPicks("mostRight", right, 0))[1], 7);
    assert.equal(count(cpuPicks("mostWrong", right, 0))[1], 2);
    const tie = count(cpuPicks("tie", right, 3));
    tie[3]++; // the presenter's own vote
    assert.deepEqual([...tie].sort(), [0, 0, 5, 5]);
    assert.deepEqual(count(cpuPicks("tie", right, null)).sort(), [0, 0, 4, 4]);
  }
  assert.ok(cpuPicks("wrong", [true, true], 0).every((p) => p === null), "no wrong answer to pick");

  // In a game: your answer ends the question at once, and the mascot reacts to everyone.
  const play = (crowd: Parameters<typeof cpuPicks>[0], pickRight: boolean | null) => {
    const r = reg.create({ ...quiz, questions: [brq("c1")], segments: [] });
    r.startDemo("h-cpu", crowd);
    r.hostSocketId = "h-cpu";
    if (pickRight === null) r.next();
    else assert.equal(r.answer(r.soloPlayer()!, r.quiz.questions[0].options.findIndex((o) => o.isCorrect === pickRight)), null);
    assert.equal(r.phase, "reveal");
    const s = r.hostState();
    r.close();
    return { reaction: s.reaction, votes: s.answerCounts!.reduce((a, b) => a + b, 0), solo: s.solo! };
  };
  const wrongCrowd = play("wrong", true);
  assert.equal(wrongCrowd.reaction, "wrong", "you were right, the crowd wasn't");
  assert.equal(wrongCrowd.votes, 10);
  assert.ok(wrongCrowd.solo.pick!.points > 0);
  assert.equal(play("mostRight", false).reaction, "right");
  assert.equal(play("right", null).votes, 9);
  assert.equal(play("mine", null).reaction, "noAnswer");
  assert.equal(play("nobody", true).votes, 1);
  assert.equal(play("nobody", true).reaction, "wrong", "1 of 10 right");
}

// Solo without segments (or a loose question) goes straight on; "up next" can be a loose question.
{
  const sl = reg.create({ ...quiz, questions: [brq("l1"), brq("l2"), brq("l3")], segments: [seg(0, 1)] });
  sl.hostSocketId = "h-sl";
  sl.startSolo("h-sl");
  sl.next(); // time up on l1 (in a segment)
  sl.next();
  assert.equal(sl.phase, "leaderboard");
  assert.deepEqual(sl.hostState().solo!.segmentResults!.next, { kind: "question", number: 2 });
  sl.next(); sl.next(); // l2 loose: reveal
  sl.next();
  assert.equal(sl.phase, "question", "a loose question has no results screen");
  assert.equal(sl.questionIndex, 2);
  sl.close();
}

// ---------------- segments in a game ----------------
{
  const qs = ["a1", "a2", "loose", "b1", "b2"].map((id) => brq(id));
  const sq: QuizFull = {
    ...quiz, music: { intro: { mediaId: "quiz-intro", loop: true } },
    questions: qs,
    segments: [
      seg(0, 2, { name: "Warm-up", showIntro: true, leaderboard: "end", theme: { accent: "#123456" }, transition: "zoom", music: { question: { mediaId: "segq", loop: true } } }),
      seg(3, 2, { name: "Double", description: "Double points!", showIntro: true, pointsMultiplier: 2, speedBonus: false, streaks: false, music: { intro: { mediaId: "seg-intro", loop: false } } }),
    ],
  };
  const g = reg.create(sq);
  g.hostSocketId = "h";
  const p = g.addPlayer("P", "sp");
  const correct = (i: number) => g.quiz.questions[i].options.findIndex((o) => o.isCorrect);
  g.next();
  assert.equal(g.phase, "intro", "a segment with a title screen starts with it");
  assert.equal(g.hostState().segment!.name, "Warm-up");
  assert.equal(g.hostState().segment!.position, null);
  assert.equal(g.hostState().segment!.theme.accent, "#123456");
  assert.equal(g.hostState().music!.url, "/media/quiz-intro", "intro screen uses the intro music slot");
  assert.equal(g.playerState(p).segment!.name, "Warm-up", "phones see what's coming");
  g.next();
  assert.equal(g.phase, "question");
  assert.equal(g.hostState().segment!.position, 1);
  assert.equal(g.hostState().question!.theme.accent, "#123456", "segment look applies to its questions");
  assert.equal(g.hostState().question!.transition, "zoom");
  assert.equal(g.hostState().music!.url, "/media/segq");
  g.answer(p, correct(0));
  g.next();
  assert.equal(g.phase, "question", "leaderboard only at the segment's end");
  assert.equal(g.questionIndex, 1);
  g.answer(p, correct(1));
  g.next();
  assert.equal(g.phase, "leaderboard", "…which shows after its last question");
  g.next();
  assert.equal(g.phase, "question", "a loose question has no title screen");
  assert.equal(g.hostState().segment, null);
  g.answer(p, correct(2));
  g.next(); assert.equal(g.phase, "leaderboard", "loose questions show the leaderboard every time");
  g.next();
  assert.equal(g.phase, "intro");
  assert.equal(g.hostState().music!.url, "/media/seg-intro", "a segment's own intro music wins");
  g.next();
  const before = p.score;
  await new Promise((r) => setTimeout(r, 40));
  g.answer(p, correct(3));
  assert.equal(p.score - before, 2000, "×2 without speed bonus = 2 × full points, and no streak bonus");
  assert.equal(p.lastBonus, 0);
  g.close();

  // Streak bonus doubles with the multiplier.
  const d = reg.create({ ...quiz, questions: [quiz.questions[0], quiz.questions[0], quiz.questions[0]], segments: [seg(0, 3, { pointsMultiplier: 2 })] });
  const dp = d.addPlayer("D", "sd");
  d.next(); d.answer(dp, 1); d.next(); d.next(); d.answer(dp, 1);
  assert.equal(dp.lastBonus, 2 * streakBonus(2), "streak bonus × multiplier");
  d.close();
}

// ---------------- automatic Battle Royale eliminations ----------------
{
  assert.deepEqual(autoEliminationPoints(12, 3), [2, 5, 8]);
  assert.deepEqual(autoEliminationPoints(5, 1), [2]);
  assert.deepEqual(autoEliminationPoints(2, 3), [0], "never after the last question, no repeats");
  assert.equal(finalistsCut(20, 2, 5), 10, "20 → 10 → 5");
  assert.equal(finalistsCut(10, 1, 5), 5);
  assert.equal(finalistsCut(4, 1, 5), 1, "fewer players than the target: still cut one");
  assert.equal(finalistsCut(2, 3, 5), 1);
  assert.equal(finalistsCut(1, 1, 5), 0, "never the last player");

  const six = ["x1", "x2", "x3", "x4", "x5", "x6"].map((id) => brq(id));
  const rules: QuizFull = { ...brQuiz, questions: six, segments: [], royaleAuto: { count: 2, mode: "rules", rules: [{ type: "bottom_n", value: 1 }, { type: "bottom_n", value: 2 }], finalists: 5 } };
  const ar = reg.create(rules);
  const ps = ["A", "B", "C", "D", "E"].map((n, i) => ar.addPlayer(n, "ar" + i));
  const play = () => { for (const p of ar.alivePlayers()) ar.answer(p, p.name === "A" ? 0 : 1); };
  ar.next(); play(); ar.next(); // Q1 → leaderboard (no elimination yet)
  assert.equal(ar.hostState().royale!.nextRule, null);
  ar.next(); play(); ar.next(); // Q2 (index 1) ends the first third
  assert.deepEqual(ar.hostState().royale!.nextRule, { type: "bottom_n", value: 1 });
  ar.next(); assert.equal(ar.phase, "elimination");
  ar.close();

  // Segment eliminations take over from the automatic ones.
  const both = reg.create({ ...rules, segments: [seg(0, 1, { eliminationAfter: { type: "bottom_n", value: 3 } })] });
  both.addPlayer("A", "bo1"); both.next();
  assert.deepEqual(both.hostState().royale!.nextRule, { type: "bottom_n", value: 3 });
  both.close();

  const fin = reg.create({ ...rules, royaleAuto: { count: 1, mode: "finalists", rules: [], finalists: 2 } });
  for (const n of ["A", "B", "C", "D", "E", "F", "G", "H"]) fin.addPlayer(n, "f" + n);
  for (let i = 0; i < 7; i++) fin.next(); // Q1 → reveal → board → Q2 → reveal → board → Q3 (host ends each question)
  assert.equal(fin.questionIndex, 2);
  assert.deepEqual(fin.hostState().royale!.nextRule, { type: "bottom_n", value: 6 }, "8 players, aim for 2 finalists in one cut");
  fin.close();
}

// ---------------- Host fixes on the answer reveal ----------------
{
  const fq: QuizFull = { ...brQuiz, questions: [brq("f1"), brq("f2"), brq("f3")], segments: [seg(0, 2, { eliminationAfter: { type: "bottom_n", value: 1 } }), seg(2, 1)] };
  const fr = reg.create(fq);
  const [fa, fb, fc] = ["FA", "FB", "FC"].map((n, i) => fr.addPlayer(n, "f" + i));
  fr.next(); // f1: all right -> streak 1
  fr.answer(fa, 0); fr.answer(fb, 0); fr.answer(fc, 0);
  fr.next(); fr.next(); // leaderboard -> f2
  assert.equal(fr.questionIndex, 1);
  const before = new Map([fa, fb, fc].map((p) => [p.id, { score: p.score, streak: p.streak, t: p.correctTimeMs }]));
  assert.equal(fr.fixQuestion({ voided: true })?.error, "Answers can only be fixed on the answer screen");
  fr.answer(fa, 0); fr.answer(fb, 1); fr.answer(fc, 1); // FA right, FB/FC picked the "wrong" one
  assert.equal(fr.phase, "reveal");
  assert.equal(fb.streak, 0);
  const faPts = fa.score - before.get(fa.id)!.score;
  assert.ok(faPts > 1000, "right answer with a streak bonus");

  // Also accept option 1: FB and FC score too, streaks continue.
  assert.equal(fr.fixQuestion({ correct: [0, 1] }), null);
  assert.equal(fr.hostState().question!.options[1].isCorrect, true);
  assert.deepEqual(fr.hostState().fix, { voided: false, changed: true, original: [true, false] });
  assert.ok(fb.score - before.get(fb.id)!.score > 1000);
  assert.equal(fb.streak, 2);
  assert.equal(fa.score - before.get(fa.id)!.score, faPts, "FA unchanged");
  assert.equal(fr.playerState(fb).result!.correct, true);

  // Swap: only option 1 is right, FA loses the points and the streak.
  fr.fixQuestion({ correct: [1] });
  assert.equal(fa.score, before.get(fa.id)!.score);
  assert.equal(fa.streak, 0);
  assert.equal(fa.correctTimeMs, before.get(fa.id)!.t);
  assert.equal(fr.playerState(fa).result!.correct, false);

  // Void: nobody gains anything, streaks as before.
  fr.fixQuestion({ voided: true });
  for (const p of [fa, fb, fc]) {
    assert.equal(p.score, before.get(p.id)!.score);
    assert.equal(p.streak, before.get(p.id)!.streak);
    assert.equal(p.lastPoints, 0);
  }
  assert.equal(fr.playerState(fa).result!.voided, true);
  assert.equal(fr.hostState().question!.options.some((o) => o.isCorrect), false, "a voided question shows no right answer");

  // Undo: back to the quiz's own answer.
  fr.fixQuestion(null);
  assert.equal(fa.score - before.get(fa.id)!.score, faPts);
  assert.equal(fb.streak, 0);
  assert.equal(fr.hostState().fix!.changed, false);
  // Giving the original answers back counts as no fix.
  fr.fixQuestion({ correct: [0] });
  assert.equal(fr.hostState().fix!.changed, false);
  assert.match(fr.fixQuestion({ correct: [] })!.error, /at least one/);
  assert.match(fr.fixQuestion({ correct: [5] })!.error, /at least one/);

  // A voided question skips the leaderboard and the elimination after it, and goes to the next question.
  fr.fixQuestion({ voided: true });
  fr.next();
  assert.equal(fr.phase, "question");
  assert.equal(fr.questionIndex, 2);
  assert.equal(fr.hostState().fix, null);
}

// ---------------- Host jumps ----------------
{
  const jq: QuizFull = {
    ...quiz, mode: "classic",
    questions: ["j0", "j1", "j2", "j3", "j4", "j5"].map((id) => brq(id)),
    segments: [seg(0, 2), seg(2, 2, { showIntro: true }), seg(4, 2)],
  };
  const jr = reg.create(jq);
  const [ja, jb] = ["JA", "JB"].map((n, i) => jr.addPlayer(n, "j" + i));
  const play = (pickA: number, pickB: number) => { jr.answer(ja, pickA); jr.answer(jb, pickB); };
  // From the lobby straight to question 5 (index 4): its segment has no title screen.
  assert.equal(jr.jumpTo({ question: 4 }), null);
  assert.equal(jr.phase, "question");
  assert.equal(jr.questionIndex, 4);
  assert.equal(jr.jumpTo({ question: 0 })?.error, "You can choose what plays next only between questions");
  play(0, 1);
  assert.equal(jr.hostState().lastQuestion, false);
  jr.next(); jr.next(); // leaderboard -> j5
  assert.equal(jr.questionIndex, 5);
  play(0, 0);
  // j5 is last in the quiz, but j0-j3 were skipped: they come back.
  assert.equal(jr.hostState().lastQuestion, false);
  jr.next(); assert.equal(jr.phase, "leaderboard");
  jr.next(); assert.equal(jr.questionIndex, 0, "skipped questions come back after the end");
  play(0, 0);
  // Jump back to j4 (played): JA's points from it are taken back, then it is scored again.
  const aBefore = ja.score;
  assert.equal(jr.jumpTo({ question: 4 }), null);
  assert.equal(jr.questionIndex, 4);
  assert.ok(ja.score < aBefore, "replaying takes back the points earned on it");
  const aMid = ja.score;
  play(1, 0); // JA wrong this time, JB right
  assert.equal(ja.score, aMid);
  assert.equal(jr.played.has(4), true);
  // After the replay, Next goes on with the next unplayed question (j1), not j5.
  jr.next(); jr.next();
  assert.equal(jr.questionIndex, 1);
  play(0, 0);
  // Jump to segment 2 (j2, j3): its title screen first, then its first unplayed question.
  assert.equal(jr.jumpTo({ segment: 1 }), null);
  assert.equal(jr.phase, "intro");
  jr.next();
  assert.equal(jr.questionIndex, 2);
  play(0, 0);
  assert.equal(jr.jumpTo({ segment: 0 })?.error, "Every question of this segment has been played");
  assert.equal(jr.hostState().jump!.segments[1].unplayed, 1);
  assert.equal(jr.hostState().jump!.questions[3].played, false);
  // Final results now, with j3 never played.
  assert.equal(jr.jumpTo({ final: true }), null);
  assert.equal(jr.phase, "final");
  jr.close();

  // Linear end: the last unplayed question leads to the final results.
  const jl = reg.create({ ...jq, segments: [] });
  const jx = jl.addPlayer("JX", "jx");
  jl.jumpTo({ question: 1 }); jl.answer(jx, 0);
  for (const i of [2, 3, 4, 5, 0]) { jl.next(); jl.next(); assert.equal(jl.questionIndex, i); jl.answer(jx, 0); }
  assert.equal(jl.hostState().lastQuestion, true);
  jl.next();
  assert.equal(jl.phase, "final", "the last question goes straight to the final results");
  jl.close();
}
// Battle Royale: the first elimination jumped over happens at the jump; the others are dropped.
{
  const jq: QuizFull = {
    ...brQuiz,
    questions: ["k0", "k1", "k2", "k3", "k4", "k5"].map((id) => brq(id)),
    segments: [seg(0, 2, { eliminationAfter: { type: "bottom_n", value: 1 } }), seg(2, 2, { eliminationAfter: { type: "bottom_n", value: 1 } }), seg(4, 2)],
  };
  const kr = reg.create(jq);
  const ks = ["K1", "K2", "K3", "K4"].map((n, i) => kr.addPlayer(n, "k" + i));
  kr.next(); // k0
  ks.forEach((p, i) => kr.answer(p, i === 3 ? 1 : 0)); // K4 wrong
  assert.equal(kr.phase, "reveal");
  assert.equal(kr.jumpTo({ question: 4 }), null);
  assert.equal(kr.phase, "elimination", "an elimination was jumped over: it happens first");
  assert.deepEqual(kr.hostState().royale!.lastElimination!.eliminated.map((e) => e.name), ["K4"]);
  kr.next();
  assert.equal(kr.phase, "question");
  assert.equal(kr.questionIndex, 4);
  ks.slice(0, 3).forEach((p) => kr.answer(p, 0));
  kr.next(); kr.next(); // leaderboard -> k5
  assert.equal(kr.questionIndex, 5);
  ks.slice(0, 3).forEach((p) => kr.answer(p, 0));
  kr.next(); kr.next(); // -> k1 (skipped, comes back)
  assert.equal(kr.questionIndex, 1);
  assert.equal(kr.hostState().royale!.nextRule, null, "the elimination after k1 was already done");
  ks.slice(0, 3).forEach((p) => kr.answer(p, 0));
  kr.next(); kr.next();
  assert.equal(kr.questionIndex, 2);
  ks.slice(0, 3).forEach((p) => kr.answer(p, 0));
  kr.next(); kr.next();
  assert.equal(kr.questionIndex, 3);
  assert.equal(kr.hostState().royale!.nextRule, null, "the second jumped-over elimination was dropped");
  assert.equal(kr.hostState().royale!.aliveCount, 3);
  kr.close();
}

// ---------------- Segment replays ----------------
{
  const sq: QuizFull = {
    ...quiz, mode: "classic",
    questions: ["s0", "s1", "s2", "s3", "s4", "s5"].map((id) => brq(id)),
    segments: [seg(0, 3, { showIntro: true }), seg(3, 3)],
  };
  const sr = reg.create(sq);
  const p = sr.addPlayer("SP", "sp");
  const at = (i: number, why = `question ${i}`) => { assert.equal(sr.phase, "question", why); assert.equal(sr.questionIndex, i, why); };
  const segOf = (k: number) => sr.hostState().jump!.segments[k];
  const go = () => { sr.next(); if (sr.phase === "leaderboard") sr.next(); };
  sr.next(); sr.next(); at(0); sr.answer(p, 0);
  go(); at(1); sr.answer(p, 0);
  assert.equal(segOf(0).unplayed, 1);
  // Partly played, whole segment: every point is taken back at once, title screen included.
  assert.ok(p.score > 0);
  assert.equal(sr.jumpTo({ segment: 0, play: "all" }), null);
  assert.equal(p.score, 0, "the points are taken back at once");
  assert.equal(sr.phase, "intro", "a replayed segment starts at its title screen, even from inside it");
  assert.equal(segOf(0).unplayed, 3);
  assert.equal(sr.report().questions.length, 0);
  sr.next(); at(0); sr.answer(p, 0); go(); at(1); sr.answer(p, 0);
  // Played ones only: s0 and s1 again, s2 (never played) waits for the very end.
  assert.equal(sr.jumpTo({ segment: 0, play: "played" }), null);
  sr.next(); at(0); sr.answer(p, 0);
  go(); at(1); sr.answer(p, 0);
  go(); at(3, "the segment's unplayed question is left for the end"); sr.answer(p, 0);
  // The unplayed ones only keep the points earned.
  const kept = p.score;
  assert.equal(sr.jumpTo({ segment: 0 }), null);
  assert.equal(p.score, kept);
  sr.next(); at(2); sr.answer(p, 0);
  assert.equal(sr.jumpTo({ segment: 0, play: "unplayed" })?.error, "Every question of this segment has been played");
  assert.equal(sr.jumpTo({ segment: 1, play: "played" }), null);
  at(3); sr.answer(p, 0);
  assert.equal(sr.hostState().jump!.segments[1].unplayed, 2);
  go(); at(4, "after the replay, the segment's deferred questions come at the end"); sr.answer(p, 0);
  // Fully played, left halfway: the rest of the replay comes back at the end.
  assert.equal(sr.jumpTo({ segment: 0, play: "all" }), null);
  sr.next(); at(0); sr.answer(p, 0);
  assert.equal(sr.jumpTo({ question: 5 }), null);
  at(5); sr.answer(p, 0);
  go(); assert.equal(sr.phase, "intro"); sr.next(); at(1); sr.answer(p, 0);
  go(); at(2); sr.answer(p, 0);
  assert.equal(sr.hostState().lastQuestion, true);
  sr.next();
  assert.equal(sr.phase, "final");
  assert.equal(sr.report().questions.length, 6);
  sr.close();
}
// Battle Royale: replaying a segment brings back whoever its elimination took out, then runs it again.
{
  const bottom = { type: "bottom_n" as const, value: 1 };
  const eq: QuizFull = {
    ...brQuiz,
    questions: ["e0", "e1", "e2", "e3"].map((id) => brq(id)),
    segments: [seg(0, 2, { eliminationAfter: bottom }), seg(2, 2)],
  };
  let er = reg.create(eq);
  const es = ["E1", "E2", "E3"].map((n, i) => er.addPlayer(n, "e" + i));
  const alive = () => er.alivePlayers().map((p) => p.name).sort();
  const answer = (wrong: string) => {
    for (const e of es) { const p = er.players.get(e.id)!; if (p.eliminatedAfter === null) er.answer(p, p.name === wrong ? 1 : 0); }
    assert.equal(er.phase, "reveal");
  };
  er.next(); answer("E3"); er.next(); er.next(); answer("E3");
  er.next(); er.next();
  assert.equal(er.phase, "elimination");
  assert.deepEqual(alive(), ["E1", "E2"]);
  assert.equal(er.hostState().jump!.segments[0].eliminated, true);
  er.next(); answer("E1"); er.next(); er.next(); answer("E1");
  assert.equal(er.hostState().lastQuestion, true);
  // Everything is played: the redone elimination still happens before the final results.
  assert.equal(er.jumpTo({ segment: 0, play: "all" }), null);
  assert.deepEqual(alive(), ["E1", "E2", "E3"], "the eliminated player is back for the replay");
  assert.equal(er.report().eliminations.length, 0, "an undone elimination leaves the report");
  answer("E1");
  // The pending elimination survives a server restart.
  er = Room.restore(er.snapshot(), er.quiz, { toSocket() {} }, () => {})!;
  for (const p of er.players.values()) p.socketId = p.name;
  er.next(); er.next(); assert.equal(er.questionIndex, 1); answer("E1");
  assert.equal(er.hostState().lastQuestion, false);
  er.next(); assert.equal(er.phase, "leaderboard");
  assert.equal(er.hostState().royale!.nextRule?.type, "bottom_n");
  er.next(); assert.equal(er.phase, "elimination");
  assert.deepEqual(alive(), ["E2", "E3"], "someone else can go out this time");
  assert.equal(er.hostState().lastQuestion, true);
  assert.deepEqual(er.report().eliminations.map((e) => e.afterQuestion), [4]);
  er.next(); assert.equal(er.phase, "final");
}

// ---------------- game report (anonymous stats) ----------------
{
  const rr = reg.create(quiz);
  const fin: { report: any } = { report: null };
  rr.onFinish = (r) => (fin.report = r.report());
  const [r1, r2, r3] = ["R1", "R2", "R3"].map((n, i) => rr.addPlayer(n, "r" + i));
  rr.next(); // Q1
  rr.answer(r1, 1); // right
  rr.answer(r2, 0); // wrong; r3 doesn't answer
  rr.next(); // host ends it
  let rep = rr.report();
  assert.equal(rep.questions.length, 1);
  assert.deepEqual(rep.questions[0].options.map((o) => o.count), [1, 1]);
  assert.equal(rep.questions[0].players, 3);
  assert.equal(rep.questions[0].answered, 2);
  assert.equal(rep.questions[0].correct, 1);
  assert.ok(rep.questions[0].avgMs !== null && rep.questions[0].avgCorrectMs !== null);
  // The host accepts the other answer too: the stats follow.
  assert.equal(rr.fixQuestion({ correct: [0, 1] }), null);
  rep = rr.report();
  assert.equal(rep.questions[0].correct, 2);
  assert.equal(rep.questions[0].fixed, true);
  assert.deepEqual(rep.questions[0].options.map((o) => o.correct), [true, true]);
  rr.next(); rr.next(); // leaderboard -> Q2
  rr.answer(r1, 0); rr.answer(r2, 1); rr.answer(r3, 2);
  assert.equal(rr.fixQuestion({ voided: true }), null);
  assert.equal(fin.report, null, "not finished yet");
  rr.next(); // voided last question -> final
  assert.equal(rr.phase, "final");
  rr.broadcast();
  assert.ok(fin.report, "onFinish ran at the final results");
  const done = fin.report as any;
  assert.equal(done.questions.length, 2);
  assert.equal(done.questions[1].voided, true);
  assert.equal(done.questions[1].correct, 0);
  assert.equal(done.scores.players, 3);
  assert.equal(done.scores.buckets.reduce((n: number, b: any) => n + b.count, 0), 3, "every player is in a score range");
  assert.ok(!JSON.stringify(done).includes("R1"), "no player names in the report");
  let again = 0;
  rr.onFinish = () => again++;
  rr.broadcast();
  assert.equal(again, 0, "onFinish runs once");
  rr.close();
}

// ---------- surviving a restart: snapshot and restore ----------
{
  const changed: string[] = [];
  const removed: string[] = [];
  const out: { id: string; event: string }[] = [];
  const store = { changed: (r: { code: string }) => changed.push(r.code), removed: (c: string) => removed.push(c) };
  const before = new RoomRegistry({ toSocket: (id, event) => out.push({ id, event }) }, store);
  const live = before.create(quiz);
  live.hostSocketId = "h";
  live.meta = { runner: "user:u1", save: { hostId: "u1", quizId: "q" }, printOnly: false, reportId: null };
  const p1 = live.addPlayer("Pat", "p1");
  const p2 = live.addPlayer("Sam", "p2");
  live.next(); // -> Q1
  assert.ok(changed.includes(live.code), "a change is handed to the store");
  assert.equal(live.answer(p1, 1), null);
  const snap = live.snapshot();
  assert.ok(!snap.includes('"questions"'), "the quiz is saved apart, not in every snapshot");
  live.close();
  assert.deepEqual(removed, [live.code], "a closed game is removed from the store");

  const after = new RoomRegistry({ toSocket: (id, event) => out.push({ id, event }) }, store);
  const back = after.restore(snap, live.quiz)!;
  assert.ok(back, "the snapshot loads");
  assert.equal(after.get(live.code), back);
  assert.equal(back.phase, "question");
  assert.equal(back.hostToken, live.hostToken, "the host can resume with the same token");
  assert.equal(back.hostSocketId, null, "nobody is connected until their screen reconnects");
  assert.ok(back.hostLeftAt, "an absent host gets the usual time to come back");
  assert.deepEqual(back.meta, live.meta);
  const pat = back.findPlayerByToken(p1.token)!;
  assert.equal(pat.name, "Pat");
  assert.equal(pat.socketId, null);
  assert.ok(back.answers.has(pat.id), "answers given before the restart count");
  assert.ok(back.answers instanceof Map && back.played instanceof Set);
  assert.equal(back.endsAt, live.endsAt, "the question keeps its deadline");
  // The screens reconnect and the game carries on.
  pat.socketId = "p1b";
  back.findPlayerByToken(p2.token)!.socketId = "p2b";
  back.hostSocketId = "h2";
  assert.equal(back.answer(back.findPlayerByToken(p2.token)!, 0), null);
  assert.equal(back.phase, "reveal", "everyone answered after the restart: the reveal follows");
  assert.ok(pat.score > 0);
  assert.equal(after.restore('{"v":0,"state":{}}', quiz), null, "a snapshot from incompatible code is refused");

  // A restored question whose deadline passed during the restart ends at once.
  const reg3 = new RoomRegistry({ toSocket: () => {} });
  const r3 = reg3.create(quiz);
  r3.hostSocketId = "h";
  r3.addPlayer("Lee", "l1");
  r3.next();
  r3.endsAt = Date.now() - 2000;
  const snap3 = r3.snapshot();
  r3.close();
  const b3 = new RoomRegistry({ toSocket: () => {} }).restore(snap3, r3.quiz)!;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(b3.phase, "reveal", "time ran out during the restart");
  b3.close();
  back.close();
}

// ---------- select all correct answers ----------
{
  const key = [true, false, true, false];
  assert.equal(selectAllShare([0, 2], key), 1);
  assert.equal(selectAllShare([0], key), 0, "exact: a missed answer scores nothing");
  assert.equal(selectAllShare([0], key, "wrongCosts"), 0.5);
  assert.equal(selectAllShare([0, 2, 1], key, "wrongCosts"), 0.5);
  assert.equal(selectAllShare([0, 1, 3], key, "wrongCosts"), 0, "never below 0");
  assert.equal(selectAllShare([0], key, "anyWrongZero"), 0.5);
  assert.equal(selectAllShare([0, 1], key, "anyWrongZero"), 0);
  assert.equal(selectAllShare([], key, "wrongCosts"), 0);
  const none = [false, false];
  for (const mode of ["exact", "wrongCosts", "anyWrongZero"] as const) {
    assert.equal(selectAllShare([], none, mode), 1, "none is right: sending nothing is right");
    assert.equal(selectAllShare([1], none, mode), 0);
  }

  const option = (id: string, isCorrect: boolean) => ({ id, text: id, isCorrect, mediaId: null, pinned: false });
  const multi: QuizFull = {
    ...quiz,
    questions: [
      { ...quiz.questions[0], id: "m1", selectAll: true, scoring: "wrongCosts", options: [option("a", true), option("b", false), option("c", true)] },
      { ...quiz.questions[0], id: "m2", selectAll: true, options: [option("d", false), option("e", false)] },
    ],
  };
  const mr = reg.create(multi);
  mr.hostSocketId = "h-multi";
  const full = mr.addPlayer("Full", "m1");
  const half = mr.addPlayer("Half", "m2");
  const idle = mr.addPlayer("Idle", "m3");
  mr.next();
  assert.equal(mr.playerState(full).selectAll, true);
  assert.equal(mr.hostState().question!.selectAll, true);
  assert.equal(mr.answer(full, 0)?.error !== undefined, true, "a single tap is refused on select-all");
  assert.ok(mr.answer(full, [0, 0]), "no double picks");
  assert.ok(mr.answer(full, [5]), "no unknown answers");
  assert.equal(mr.answer(full, [2, 0]), null);
  assert.equal(mr.answer(half, [0]), null);
  assert.deepEqual(mr.playerState(half).answered, [0]);
  mr.next(); // Idle never confirms
  assert.equal(mr.phase, "reveal");
  assert.equal(full.streak, 1);
  assert.equal(half.streak, 0, "a partly right answer resets the streak");
  assert.ok(half.score > 450 && half.score <= 500, `half credit, got ${half.score}`);
  assert.equal(idle.score, 0);
  assert.deepEqual(mr.hostState().answerCounts, [2, 0, 1]);
  assert.equal(mr.playerState(full).result!.partial, undefined);
  assert.deepEqual(mr.playerState(half).result!.partial, { found: 1, total: 2, wrong: 0 });
  assert.equal(mr.report().questions[0].correct, 1, "only the full set counts as right");
  // The host may fix a select-all question to "none of these".
  assert.equal(mr.fixQuestion({ correct: [] }), null);
  assert.equal(full.score, 0);
  assert.equal(mr.fixQuestion(null), null);

  mr.next(); // leaderboard
  mr.next(); // nothing is correct here
  assert.equal(mr.answer(full, []), null);
  assert.deepEqual(mr.playerState(full).answered, []);
  assert.equal(mr.answer(half, [1]), null);
  mr.next();
  assert.equal(mr.playerState(full).result!.correct, true);
  assert.equal(mr.playerState(half).result!.correct, false);
  assert.equal(mr.playerState(idle).result!.correct, false, "not confirming is not answering 'none'");
  assert.equal(mr.playerState(idle).result!.points, 0);
  mr.close();

  const correct = [true, false, true, false];
  assert.deepEqual(cpuSetPicks("right", correct, null), Array(9).fill([0, 2]));
  assert.ok(cpuSetPicks("wrong", correct, null).every((s) => selectAllShare(s!, correct) === 0));
  assert.ok(cpuSetPicks("wrong", correct, null).some((s) => selectAllShare(s!, correct, "anyWrongZero") > 0), "some are partly right");
  assert.deepEqual(cpuSetPicks("mine", correct, []), Array(9).fill([]));

  // Saving: no correct answer is fine only for select-all, and the new fields stay out when off.
  const saved = (extra: object, isCorrect: boolean) => quizInputSchema.safeParse({
    title: "t", description: "", isPublic: false, mode: "classic", theme: DEFAULT_THEME, music: {}, transition: "fade",
    questions: [{ text: "q", timeLimitSec: 10, music: null, transition: null, theme: null, ...extra, options: [{ text: "a", isCorrect }, { text: "b", isCorrect: false }] }],
  });
  assert.equal(saved({}, false).success, false);
  assert.equal(saved({ selectAll: true }, false).success, true);
  const clean = cleanQuiz(saved({}, true).data!, new Map());
  assert.ok(clean.ok && !("selectAll" in clean.quiz.questions[0]) && !("scoring" in clean.quiz.questions[0]));

  // A quiz holds up to MAX_QUESTIONS questions.
  const sized = (n: number) => {
    const one = saved({}, true).data!;
    return quizInputSchema.safeParse({ ...one, questions: Array(n).fill(one.questions[0]) }).success;
  };
  assert.equal(sized(MAX_QUESTIONS), true);
  assert.equal(sized(MAX_QUESTIONS + 1), false);
}

// Code in question text: inline, blocks, and marks that aren't code.
{
  assert.deepEqual(textParts("plain"), [{ kind: "text", text: "plain" }]);
  assert.deepEqual(textParts("run `a(1)` now"), [{ kind: "text", text: "run " }, { kind: "code", text: "a(1)" }, { kind: "text", text: " now" }]);
  assert.deepEqual(textParts("```python\nif x:\n  y()\n```"), [{ kind: "block", text: "if x:\n  y()" }]);
  assert.deepEqual(textParts("```x = 1```"), [{ kind: "block", text: "x = 1" }]);
  for (const odd of ["5` long", "``", "` `", "a `b\nc` d", "```", ""]) {
    assert.equal(plainText(odd), odd, `left as written: ${JSON.stringify(odd)}`);
    assert.ok(textParts(odd).every((p) => p.kind === "text"));
  }
  assert.equal(plainText("run `a(1)` now"), "run a(1) now");
  assert.equal(tidyLineBreaks("a\nb"), "a b");
  assert.equal(tidyLineBreaks("```a\nb```"), "```a\nb```");
}

// Falling characters: single ones, words, and the 0s and 1s they replace.
assert.deepEqual(patternTokens(undefined), ["1", "0"]);
assert.deepEqual(patternTokens("  "), ["1", "0"]);
assert.deepEqual(patternTokens("{}<"), ["{", "}", "<"]);
assert.deepEqual(patternTokens("if  else"), ["if", "else"]);

// Shared segment looks: quiz -> look -> segment -> question.
{
  const seg = (patch: Partial<SavedSegment>): SavedSegment => ({
    id: "s", name: "S", description: "", mediaId: null, showIntro: true, start: 0, count: 1, theme: null, music: null, transition: null, defaultTimeLimitSec: null,
    pointsMultiplier: 1, streaks: true, speedBonus: true, leaderboard: "every", eliminationAfter: null, ...patch,
  });
  const looks = [{ id: "agents", name: "Agents", theme: { accent: "#aa00aa", surface: "#111111" } }];
  const styled: QuizFull = { ...quiz, looks, segments: [seg({ lookId: "agents", theme: { surface: "#222222" }, count: 2 })] };
  assert.equal(segmentTheme(styled, styled.segments[0]).accent, "#aa00aa", "from the look");
  assert.equal(segmentTheme(styled, styled.segments[0]).surface, "#222222", "the segment's own change wins");
  assert.equal(segmentTheme(styled, styled.segments[0]).background, DEFAULT_THEME.background);
  assert.equal(segmentTheme(styled, seg({ lookId: "gone" })).accent, DEFAULT_THEME.accent, "an unknown look changes nothing");
  assert.equal(segmentTheme(styled, null).accent, DEFAULT_THEME.accent);

  const r = reg.create(styled);
  r.addPlayer("Lena", "look1");
  r.next();
  assert.equal(r.phase, "intro");
  assert.equal(r.hostState().segment!.theme.accent, "#aa00aa", "title screen");
  r.next();
  assert.equal(r.hostState().question!.theme.accent, "#aa00aa", "question without its own look");
  r.close();

  // Saving: unknown looks are dropped, a look carries no mascot, and quizzes without looks stay as they were.
  const input = { ...styled, segments: [{ ...styled.segments[0], count: 1 }, seg({ start: 1, lookId: "gone" })],
    looks: [{ ...looks[0], theme: { ...looks[0].theme, mascot: { side: "start" as const }, lobby: { message: "hi", mediaId: null } } }] };
  const ok = cleanQuiz(quizInputSchema.parse(input), new Map());
  assert.ok(ok.ok);
  assert.deepEqual(ok.quiz.looks, looks);
  assert.equal(ok.quiz.segments[0].lookId, "agents");
  assert.ok(!("lookId" in ok.quiz.segments[1]));
  const none = cleanQuiz(quizInputSchema.parse({ ...input, looks: undefined }), new Map());
  assert.ok(none.ok && !("looks" in none.quiz) && !("lookId" in none.quiz.segments[0]));
  assert.equal(quizInputSchema.safeParse({ ...input, looks: Array.from({ length: MAX_LOOKS + 1 }, (_, i) => ({ ...looks[0], id: `l${i}` })) }).success, false);
  assert.equal(quizInputSchema.safeParse({ ...input, looks: [looks[0], looks[0]] }).success, false, "each look has its own id");

  // The admin's word check reads look names and falling characters.
  const rude = { ...DEFAULT_THEME, backdrop: { falling: null, pattern: { kind: "matrix" as const, mediaId: null, size: 90, speed: 0, direction: "down" as const, color: "#ffffff", opacity: 1, chars: "fuck" } } };
  assert.ok(quizFlags({ ...quiz, theme: rude }).length > 0);
  assert.ok(quizFlags({ ...quiz, looks: [{ id: "x", name: "x", theme: { backdrop: rude.backdrop } }] }).length > 0);
}

// Personal presets: which files they hold, and pointing them at copies.
{
  const theme = presetTheme({ ...DEFAULT_THEME, fontMediaId: "f", lobby: { message: "hi", mediaId: "no" }, mascot: DEFAULT_MASCOT,
    backdrop: { pattern: { kind: "image", mediaId: "p", size: 90, speed: 0, direction: "down", color: "#ffffff", opacity: 1 }, falling: { mediaIds: ["p", "g"], size: 30, speed: 30, direction: "down", density: 5, opacity: 1 } } });
  assert.ok(!("lobby" in theme) && !("mascot" in theme));
  assert.deepEqual(presetMediaIds(theme), ["f", "p", "g"]);
  const moved = remapPresetMedia(theme, new Map([["f", "f2"], ["g", "g2"]]));
  assert.equal(moved.fontMediaId, "f2");
  assert.equal(moved.backdrop!.pattern, null, "its picture wasn't copied");
  assert.deepEqual(moved.backdrop!.falling!.mediaIds, ["g2"]);
  assert.deepEqual(presetMediaIds(remapPresetMedia(theme, new Map())), []);
}

// Host gone: a room closes after 2 minutes; an unfinished solo game waits 24 hours.
{
  const ab = new RoomRegistry({ toSocket: () => {} });
  const leave = (r: Room) => { r.hostSocketId = null; r.hostLeftAt = 1000; return r.code; };
  const group = leave(ab.create(quiz));
  const soloRoom = ab.create(quiz);
  assert.equal(soloRoom.startSolo("ab-solo"), null);
  const solo = leave(soloRoom);
  const doneRoom = ab.create(quiz);
  assert.equal(doneRoom.startSolo("ab-done"), null);
  doneRoom.phase = "final";
  const done = leave(doneRoom);
  const demoRoom = ab.create(quiz);
  demoRoom.startDemo("ab-demo");
  const demo = leave(demoRoom);
  const hosted = ab.create(quiz);
  hosted.hostSocketId = "here";
  const open = () => [group, solo, done, demo, hosted.code].map((c) => !!ab.get(c));
  ab.closeAbandoned(1000 + HOST_ABANDON_MS);
  assert.deepEqual(open(), [true, true, true, true, true]);
  ab.closeAbandoned(1001 + HOST_ABANDON_MS);
  assert.deepEqual(open(), [false, true, false, false, true], "only the unfinished solo game waits longer");
  ab.closeAbandoned(1000 + SOLO_ABANDON_MS);
  assert.deepEqual(open(), [false, true, false, false, true]);
  ab.closeAbandoned(1001 + SOLO_ABANDON_MS);
  assert.deepEqual(open(), [false, false, false, false, true]);
  hosted.close();
}

console.log("rooms engine: all assertions passed; events sent:", sent.length);
process.exit(0);
