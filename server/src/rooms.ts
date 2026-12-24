import crypto from "node:crypto";
import { shuffleForGame } from "./shuffle";
import { mediaUrl } from "./db";
import { msg, type ServerMessage } from "../../shared/messages";
import { log } from "./log";
import {
  mergeTheme,
  segmentTheme,
  mascotHoldsAnswers,
  playableScripts,
  topPick,
  correctRateOf,
  type GameOutcome,
  DEFAULT_MASCOT,
  type MascotReaction,
  answerTextColor,
  segmentScore,
  segmentIndexAt,
  autoEliminationPoints,
  finalistsCut,
  streakBonus,
  type EliminationRule,
  type SavedSegment,
  type SegmentState,
  type Theme,
  selectEliminated,
  compareRank,
  resolveMusic,
  defaultTeam,
  TEAM_ASSIGNMENTS,
  TEAM_NAME_STYLES,
  TEAM_SIZING_LIMITS,
  MAX_TEAM_NAME_LENGTH,
  type TeamConfig,
  type TeamStanding,
  type TeamsState,
  type RoyaleState,
  ROOM_CODE_LENGTH,
  type HostState,
  type LeaderboardEntry,
  type Phase,
  type PlayerState,
  type QuizFull,
  type TeamAutoName,
  type ReportQuestion,
  type ReportElimination,
  type SegmentPlay,
  type SoloResult,
  DEMO_CPUS,
  selectAllShare,
  type DemoCrowd,
  type GameReportData,
} from "../../shared/types";

/** Answers are accepted this long after the timer, to absorb network latency. */
const ANSWER_GRACE_MS = 500;
/** A room whose host has been gone this long is closed. */
export const HOST_ABANDON_MS = 2 * 60 * 1000;
/** An unfinished solo game waits this long instead: nobody is waiting on a phone, and laptops sleep. */
export const SOLO_ABANDON_MS = 24 * 60 * 60 * 1000;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

export interface Player {
  id: string;
  token: string;
  name: string;
  socketId: string | null;
  joinedAt: number;
  score: number;
  lastPoints: number;
  /** Total time spent on correct answers; lower wins Battle Royale ties. */
  correctTimeMs: number;
  /** Battle Royale: when the player was eliminated, as a count of questions asked so far (order of play, not quiz position). */
  eliminatedAfter: number | null;
  teamId: string | null;
  /** Pressed "Leave game": can't come back with this session, but keeps their points on the board. */
  left: boolean;
  /** Correct answers in a row, up to the last finished question. */
  streak: number;
  /** Streak bonus earned on the last finished question. */
  lastBonus: number;
}

export interface Team {
  id: string;
  name: string;
  auto: TeamAutoName;
  color: string;
}

export type QuestionFix = { correct: number[] } | { voided: true };

interface Answer {
  /** The answers picked: exactly one, or any number (also none) for a select-all question. */
  picks: number[];
  elapsedMs: number;
  correct: boolean;
  points: number;
}

export interface Emitter {
  toSocket(socketId: string, event: string, payload: unknown): void;
}

/** Who runs a game and what happens to its report: kept with the game so a restart doesn't lose it. */
export interface RoomMeta {
  /** For the limit on games at once: "user:<id>" or "ip:<address>". */
  runner: string;
  /** Signed-in host of a saved quiz: the report is saved when the game finishes. */
  save: { hostId: string; quizId: string } | null;
  /** A device-only quiz hosted while signed in: its report can be printed, never saved. */
  printOnly: boolean;
  /** The saved report's id, once it is saved. */
  reportId: string | null;
}

/** Bumped when a saved game from older code can no longer be loaded. */
export const SNAPSHOT_VERSION = 1;
/** Fields that belong to this server process, not to the game: never saved. */
const UNSAVED = new Set(["quiz", "emitter", "onClose", "timer", "onFinish", "onChange", "hostSocketId", "controllerSockets"]);

export class Room {
  readonly code: string;
  readonly hostToken = crypto.randomBytes(18).toString("base64url");
  hostSocketId: string | null = null;
  /** Extra host windows (the separate Teams window); they receive host state and may manage teams. */
  controllerSockets = new Set<string>();
  hostLeftAt: number | null = null;

  phase: Phase = "lobby";
  questionIndex = -1;
  questionStartedAt = 0;
  endsAt: number | null = null;
  /** Answers aren't open yet: the projector plays the question's clip ("after_media") or its mascot talks. */
  awaitingMedia = false;
  private timer: NodeJS.Timeout | null = null;

  players = new Map<string, Player>();
  answers = new Map<string, Answer>(); // current question, by player id
  /**
   * Host fixes for this game only, by question index: other correct answers, or a voided
   * question (no points, streaks untouched, no leaderboard or elimination after it).
   */
  fixes = new Map<number, QuestionFix>();
  /** Questions that have been played (scored), by index. */
  played = new Set<number>();
  /** When the first question started (for the report). */
  startedAt: number | null = null;
  /** Questions asked so far, counting replays: the order of play. */
  asked = 0;
  /** What each player earned on each played question, taken back when the question is replayed. */
  private earned = new Map<number, Map<string, { points: number; correctTimeMs: number }>>();
  /** Battle Royale: elimination points (by question index) already done, or dropped by a jump. */
  private eliminationsDone = new Set<number>();
  /** Eliminations that happened, by question index: undone when their segment is replayed. */
  private eliminations = new Map<number, { rule: EliminationRule; ids: string[]; log: ReportElimination }>();
  /** Eliminations to run again after a segment replay: the replay's question they follow -> what to redo (`from` = their own question). */
  private redo = new Map<number, { rule: EliminationRule; from: number }>();
  /** Unplayed questions left for the very end: their segment was replayed for its played questions only. */
  private deferred = new Set<number>();
  /** After an elimination done at a jump: the question to go to next. */
  private jumpTarget: number | null = null;
  /** Report: anonymous stats of each played question (by index), and the order they were played in. */
  private records = new Map<number, Omit<ReportQuestion, "number">>();
  private playOrder: number[] = [];
  private eliminationLog: ReportElimination[] = [];
  /** Called once when the game reaches the final results (see broadcast). */
  onFinish: ((room: Room) => void) | null = null;
  /** Called whenever the game changes (every broadcast), so it can be saved. */
  onChange: ((room: Room) => void) | null = null;
  meta: RoomMeta = { runner: "", save: null, printOnly: false, reportId: null };
  private finished = false;
  /** Player standings from before the current question was scored, so a fix can score it again. */
  private beforeScoring: { players: Map<string, { score: number; correctTimeMs: number; streak: number }>; streakIds: Set<string> } | null = null;

  /**
   * Solo play: the presenter answers on the projector itself. The room is locked,
   * teams and Battle Royale are off, and the leaderboard screens are skipped.
   */
  solo: { playerId: string; picks: ({ picks: number[]; points: number } | null)[] } | null = null;

  /** The editor's "try this question": solo play of one question that stops at its answer. Never saved. */
  demo = false;

  /** The demo's CPU players and how they answer; null = only the presenter plays. */
  private cpus: { crowd: DemoCrowd; ids: string[] } | null = null;

  /** Starts the demo: straight to the question, without its segment's title screen. */
  startDemo(socketId: string, crowd: DemoCrowd | null = null): ServerMessage | null {
    this.demo = true;
    const err = this.startSolo(socketId);
    if (err || !crowd) return err;
    // Without a socket the question never waits for them, but they count among those who could answer.
    const ids = Array.from({ length: DEMO_CPUS }, (_, i) => {
      const p = this.addPlayer(`CPU ${i + 1}`, "");
      p.socketId = null;
      p.joinedAt = 0;
      return p.id;
    });
    this.cpus = { crowd, ids };
    return null;
  }

  /** The CPU players answer as the question ends, when the presenter's own pick is known. */
  private cpuAnswers() {
    if (!this.cpus) return;
    const { crowd, ids } = this.cpus;
    const elapsedMs = Math.max(0, Date.now() - this.questionStartedAt);
    const correct = this.correctAt(this.questionIndex);
    const mine = this.answers.get(this.solo!.playerId)?.picks ?? null;
    const picked = this.quiz.questions[this.questionIndex].selectAll
      ? cpuSetPicks(crowd, correct, mine)
      : cpuPicks(crowd, correct, mine?.[0] ?? null).map((k) => (k === null ? null : [k]));
    picked.forEach((picks, i) => {
      if (picks) this.answers.set(ids[i], { picks, elapsedMs, correct: false, points: 0 }); // scored with the rest
    });
  }

  /** Starts solo play from an empty lobby; the player is bound to the host's socket. */
  startSolo(socketId: string): ServerMessage | null {
    if (this.phase !== "lobby") return msg("alreadyStarted");
    if (this.players.size > 0) return msg("playersJoined");
    this.clearTeams();
    const p = this.addPlayer("You", socketId);
    this.solo = { playerId: p.id, picks: [] };
    this.goTo(0);
    this.broadcast();
    return null;
  }

  /** The solo player, re-bound to a (new) host socket. */
  soloPlayer(socketId?: string): Player | undefined {
    const p = this.solo ? this.players.get(this.solo.playerId) : undefined;
    if (p && socketId !== undefined) p.socketId = socketId;
    return p;
  }

  constructor(code: string, readonly quiz: QuizFull, private emitter: Emitter, private onClose: (r: Room) => void) {
    this.code = code;
  }

  // ---------- players ----------

  nameTaken(name: string) {
    const n = name.trim().toLocaleLowerCase();
    return [...this.players.values()].some((p) => p.name.toLocaleLowerCase() === n);
  }

  addPlayer(name: string, socketId: string): Player {
    const p: Player = {
      id: crypto.randomUUID(),
      token: crypto.randomBytes(18).toString("base64url"),
      name: name.trim(),
      socketId,
      joinedAt: Date.now(),
      score: 0,
      lastPoints: 0,
      correctTimeMs: 0,
      eliminatedAfter: null,
      teamId: null,
      left: false,
      streak: 0,
      lastBonus: 0,
    };
    this.players.set(p.id, p);
    // Anyone joining after teams were set up goes straight into the smallest team.
    if (this.teamConfig) this.placeInSmallest(p);
    return p;
  }

  /** Renames a player (host moderation). Returns an error message, or null. */
  rename(playerId: unknown, name: string): ServerMessage | null {
    const p = typeof playerId === "string" ? this.players.get(playerId) : undefined;
    if (!p) return msg("playerNotFound");
    if (name.toLocaleLowerCase() !== p.name.toLocaleLowerCase() && this.nameTaken(name)) return msg("nameTaken");
    p.name = name;
    if (p.socketId) this.emitter.toSocket(p.socketId, "player:renamed", { name });
    this.broadcast();
    return null;
  }

  /** Removes a player from the room entirely (host moderation). They may join again as a new player. */
  kick(playerId: unknown): ServerMessage | null {
    const p = typeof playerId === "string" ? this.players.get(playerId) : undefined;
    if (!p) return msg("playerNotFound");
    if (p.socketId) this.emitter.toSocket(p.socketId, "player:kicked", {});
    this.players.delete(p.id);
    this.answers.delete(p.id);
    // The removed player may have been the last missing answer.
    const eligible = [...this.players.values()].filter((x) => x.socketId && this.isEligible(x));
    if (this.phase === "question" && eligible.length > 0 && eligible.every((x) => this.answers.has(x.id))) this.endQuestion();
    else this.broadcast();
    return null;
  }

  /** Streak bonuses; the host may switch them only in the lobby. */
  streaks = true;
  setStreaks(on: boolean): ServerMessage | null {
    if (this.phase !== "lobby") return msg("streaksBeforeStart");
    this.streaks = on;
    this.broadcast();
    return null;
  }

  findPlayerByToken(token: unknown): Player | undefined {
    if (typeof token !== "string") return undefined;
    return [...this.players.values()].find((p) => p.token === token && !p.left);
  }

  findPlayerBySocket(socketId: string): Player | undefined {
    return [...this.players.values()].find((p) => p.socketId === socketId);
  }

  get royale() {
    return this.quiz.mode === "battle_royale" && !this.solo;
  }

  alivePlayers() {
    return [...this.players.values()].filter((p) => p.eliminatedAfter === null);
  }

  /** A player may answer the current question only if they joined before it started and are still in. */
  isEligible(p: Player) {
    return this.phase === "question" && !this.awaitingMedia && !p.left && p.joinedAt <= this.questionStartedAt && p.eliminatedAfter === null;
  }

  /** Elimination rule that ends the group at the current question, if any. */
  /**
   * Battle Royale: the elimination after the current question, if any. Segment eliminations come
   * after a segment's last question; a quiz without them can spread automatic ones evenly.
   */
  currentRule(): EliminationRule | null {
    if (this.questionIndex < 0 || this.phase === "intro") return null;
    // The game ends after the last question; only an elimination undone by a replay still happens there.
    if (this.nextIndex() === null && !this.redo.has(this.questionIndex)) return null;
    return this.ruleAt(this.questionIndex);
  }

  /** The elimination after question qi, if one is planned there and hasn't been done or dropped. */
  private ruleAt(qi: number): EliminationRule | null {
    if (!this.royale || qi < 0) return null;
    const redo = this.redo.get(qi);
    if (redo) return redo.rule;
    if (this.eliminationsDone.has(qi)) return null;
    const total = this.quiz.questions.length;
    if (qi >= total - 1) return null;
    if (this.quiz.segments.some((sg) => sg.eliminationAfter && sg.count > 0)) {
      const seg = this.segmentAt(qi);
      return seg?.eliminationAfter && qi === seg.start + seg.count - 1 ? seg.eliminationAfter : null;
    }
    const auto = this.quiz.royaleAuto;
    if (!auto) return null;
    const points = autoEliminationPoints(total, auto.count);
    const k = points.indexOf(qi);
    if (k < 0) return null;
    if (auto.mode === "rules") return auto.rules[k] ?? null;
    return { type: "bottom_n", value: finalistsCut(this.alivePlayers().length, points.length - k, auto.finalists) };
  }

  /** The segment holding question `index`, if any. */
  segmentAt(index: number): SavedSegment | null {
    return this.quiz.segments[segmentIndexAt(this.quiz.segments, index)] ?? null;
  }

  /** The question whose segment title screen is showing ("intro" phase). */
  introAt = -1;

  /**
   * The question to play after the current one: the next unplayed one after it, else the first
   * unplayed one (questions skipped by a jump come back at the end), else a deferred one; null = nothing left.
   */
  nextIndex(from = this.questionIndex): number | null {
    const total = this.quiz.questions.length;
    const open = (i: number) => !this.played.has(i) && i !== from;
    for (let i = from + 1; i < total; i++) if (open(i) && !this.deferred.has(i)) return i;
    for (let i = 0; i < from; i++) if (open(i) && !this.deferred.has(i)) return i;
    for (let i = 0; i < total; i++) if (open(i)) return i;
    return null;
  }

  /**
   * Goes to question `index` (or the final results), through its segment's title screen when entering
   * a segment (`anew`: also when the segment being played starts over).
   */
  private goTo(index: number | null, anew = false) {
    if (index === null) {
      this.clearTimer();
      this.phase = "final";
      this.endsAt = null;
      return;
    }
    const seg = this.segmentAt(index);
    if (seg && seg.showIntro && !this.demo && (anew || this.segmentAt(this.questionIndex) !== seg)) {
      this.clearTimer();
      this.introAt = index;
      this.phase = "intro";
      this.endsAt = null;
    } else {
      this.startQuestion(index);
    }
  }


  // ---------- teams ----------

  teamConfig: TeamConfig | null = null;
  teams: Team[] = [];

  private newTeam(): Team {
    const t: Team = { id: crypto.randomUUID(), ...defaultTeam(this.teams.length, this.teamConfig!.nameStyle) };
    this.teams.push(t);
    return t;
  }

  teamMembers(teamId: string) {
    return [...this.players.values()].filter((p) => p.teamId === teamId);
  }

  /** Maximum members per team; only with "people per team" sizing. */
  teamCapacity() {
    return this.teamConfig?.by === "size" ? this.teamConfig.value : null;
  }

  private teamFull(teamId: string) {
    const cap = this.teamCapacity();
    return cap !== null && this.teamMembers(teamId).length >= cap;
  }

  /** Smallest team with room; opens a new team when every team is full. */
  private placeInSmallest(p: Player) {
    const open = this.teams
      .filter((t) => !this.teamFull(t.id))
      .map((t) => ({ t, n: this.teamMembers(t.id).length }))
      .sort((a, b) => a.n - b.n);
    p.teamId = open.length ? open[0].t.id : this.newTeam().id;
  }

  /** (Re)creates the teams. Shuffle assigns everyone now; manual/choose leave them unassigned. */
  setupTeams(raw: unknown): ServerMessage | null {
    const c = raw as Partial<TeamConfig> | null;
    if (!c || typeof c !== "object") return msg("invalidTeams");
    const limits = c.by === "count" || c.by === "size" ? TEAM_SIZING_LIMITS[c.by] : null;
    if (!limits) return msg("teamsSizing");
    const value = Number(c.value);
    if (!Number.isInteger(value) || value < limits.min || value > limits.max) {
      return msg("teamsRange", { min: limits.min, max: limits.max });
    }
    if (!TEAM_ASSIGNMENTS.includes(c.assignment as any)) return msg("teamsAssignment");
    if (!TEAM_NAME_STYLES.includes(c.nameStyle as any)) return msg("teamsNaming");
    const hidden = c.hidden === true;
    if (hidden && c.assignment === "choose") return msg("hiddenNotChoose");

    this.teamConfig = { by: c.by!, value, assignment: c.assignment!, nameStyle: c.nameStyle!, hidden };
    this.teams = [];
    const players = [...this.players.values()];
    const count = c.by === "count" ? value : Math.max(1, Math.ceil(players.length / value));
    for (let i = 0; i < count; i++) this.newTeam();
    for (const p of players) p.teamId = null;
    if (c.assignment === "shuffle") {
      for (let i = players.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [players[i], players[j]] = [players[j], players[i]];
      }
      players.forEach((p, i) => (p.teamId = this.teams[i % count].id));
    }
    this.broadcast();
    return null;
  }

  clearTeams() {
    this.teamConfig = null;
    this.teams = [];
    for (const p of this.players.values()) p.teamId = null;
    this.broadcast();
  }

  /** Host moves a player; null leaves them without a team (filled in at the next question). */
  moveToTeam(playerId: unknown, teamId: unknown): ServerMessage | null {
    if (!this.teamConfig) return msg("teamsOff");
    const p = typeof playerId === "string" ? this.players.get(playerId) : undefined;
    if (!p) return msg("playerNotFound");
    if (teamId !== null && !this.teams.some((t) => t.id === teamId)) return msg("teamNotFound");
    p.teamId = teamId as string | null;
    this.broadcast();
    return null;
  }

  renameTeam(teamId: unknown, name: unknown): ServerMessage | null {
    const t = this.teams.find((t) => t.id === teamId);
    if (!t) return msg("teamNotFound");
    const clean = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
    if (!clean) return msg("enterName");
    if (clean.length > MAX_TEAM_NAME_LENGTH) return msg("teamNameTooLong", { max: MAX_TEAM_NAME_LENGTH });
    t.name = clean;
    t.auto = null;
    this.broadcast();
    return null;
  }

  /** "Players choose": a player without a team picks one once; afterwards only the host can move them. */
  chooseTeam(p: Player, teamId: unknown): ServerMessage | null {
    if (this.teamConfig?.assignment !== "choose") return msg("teamsByHost");
    if (p.teamId !== null) return msg("haveTeam");
    const t = this.teams.find((t) => t.id === teamId);
    if (!t) return msg("teamNotFound");
    if (this.teamFull(t.id)) return msg("teamFull");
    p.teamId = t.id;
    this.broadcast();
    return null;
  }

  /** Average of every member's points (eliminated players included). Equal averages share a rank. */
  teamStandings(): TeamStanding[] {
    const capacity = this.teamCapacity();
    const rows = this.teams.map((t) => {
      const members = this.teamMembers(t.id);
      const score = members.length ? Math.round(members.reduce((sum, p) => sum + p.score, 0) / members.length) : 0;
      return { ...t, memberIds: members.map((p) => p.id), score, rank: 0, capacity };
    });
    const ranked = rows.filter((r) => r.memberIds.length > 0);
    for (const r of rows) r.rank = r.memberIds.length ? 1 + ranked.filter((o) => o.score > r.score).length : ranked.length + 1;
    return rows;
  }

  /** Hidden teams stay secret until the game leaves the lobby. */
  teamsSecret() {
    return !!this.teamConfig?.hidden && this.phase === "lobby";
  }

  private fillUnassigned() {
    if (!this.teamConfig) return;
    const waiting = [...this.players.values()].filter((p) => p.teamId === null).sort((a, b) => a.joinedAt - b.joinedAt);
    for (const p of waiting) this.placeInSmallest(p);
  }

  teamsState(): TeamsState | null {
    return this.teamConfig && { config: this.teamConfig, secret: this.teamsSecret(), teams: this.teamStandings() };
  }

  // ---------- game flow ----------

  /**
   * Host "Next": lobby → Q1 → reveal → leaderboard → [elimination] → Q2 ... → final.
   * Battle Royale ends early once one player is left.
   */
  next() {
    const next = this.nextIndex();
    const hasMore = next !== null;
    switch (this.phase) {
      case "lobby":
        // Hidden teams: reveal them on their own screen before the first question.
        if (this.teamConfig?.hidden) {
          this.fillUnassigned();
          this.phase = "teams";
        } else this.goTo(this.nextIndex(-1));
        break;
      case "teams":
        this.goTo(this.nextIndex(-1));
        break;
      case "intro":
        this.startQuestion(this.introAt);
        break;
      case "question":
        // While a clip plays, Next opens answering early (e.g. autoplay was blocked).
        if (this.awaitingMedia) this.openAnswers();
        else this.endQuestion();
        return; // both broadcast
      case "reveal":
        if (this.demo) return; // a demo never goes past its question
        // Solo play: a results screen for the segment that just ended (the last one too).
        if (this.solo && this.segmentEndsAt(this.questionIndex)) this.phase = "leaderboard";
        else if (!hasMore && !this.currentRule()) this.phase = "final";
        // Solo play skips the one-person leaderboard; a voided question skips the leaderboard and any elimination.
        else if (this.solo || this.voidedAt(this.questionIndex)) this.goTo(next);
        else {
          // A segment may show its leaderboard only at its end (an elimination always shows it).
          const seg = this.segmentAt(this.questionIndex);
          const board = !seg || seg.leaderboard === "every" || this.questionIndex === seg.start + seg.count - 1 || !!this.currentRule();
          if (board) this.phase = "leaderboard";
          else this.goTo(next);
        }
        break;
      case "leaderboard":
        if (this.solo) {
          this.goTo(next);
        } else if (this.currentRule()) {
          this.applyElimination(this.questionIndex);
          this.phase = "elimination";
        } else {
          this.goTo(next);
        }
        break;
      case "elimination": {
        const target = this.jumpTarget ?? next;
        this.jumpTarget = null;
        if (this.alivePlayers().length <= 1) this.goTo(null);
        else this.goTo(target);
        break;
      }
      case "final":
        return;
    }
    this.broadcast();
  }

  lastElimination: { rule: EliminationRule; ids: string[] } | null = null;

  private applyElimination(qi: number) {
    const rule = this.ruleAt(qi)!;
    // A redone elimination still belongs to its own question.
    const from = this.redo.get(qi)?.from ?? qi;
    this.redo.delete(qi);
    this.eliminationsDone.add(from);
    const out = selectEliminated(this.alivePlayers(), rule);
    for (const p of out) p.eliminatedAfter = this.asked;
    this.lastElimination = { rule, ids: out.map((p) => p.id) };
    const log = { afterQuestion: this.playOrder.length, rule, eliminated: out.length, remaining: this.alivePlayers().length };
    this.eliminationLog.push(log);
    this.eliminations.set(from, { rule, ids: this.lastElimination.ids, log });
  }

  /** Takes a question out of the order of play; the report's later eliminations move up with it. */
  private unlist(index: number) {
    const at = this.playOrder.indexOf(index);
    if (at < 0) return;
    this.playOrder.splice(at, 1);
    const logs = new Set([...this.eliminationLog, ...[...this.eliminations.values()].map((e) => e.log)]);
    for (const e of logs) if (e.afterQuestion > at) e.afterQuestion--;
  }

  /** A question to be asked again: takes back what everyone earned on it, and it counts as not played. */
  private unplay(index: number) {
    for (const [id, e] of this.earned.get(index) ?? []) {
      const p = this.players.get(id);
      if (p) { p.score -= e.points; p.correctTimeMs -= e.correctTimeMs; }
    }
    this.earned.delete(index);
    this.played.delete(index);
    this.unlist(index);
    if (this.solo) this.solo.picks[index] = null;
  }

  /**
   * Prepares questions of a segment to be replayed: their points are taken back at once, and an
   * elimination that already happened in the segment is undone (its players are back in) and runs
   * again after the replay reaches it.
   */
  private replaySegment(seg: SavedSegment, indexes: number[]) {
    const within = (i: number) => i >= seg.start && i < seg.start + seg.count;
    const again: { rule: EliminationRule; from: number }[] = [];
    for (const [after, r] of [...this.redo]) {
      if (!within(r.from)) continue;
      this.redo.delete(after);
      again.push(r);
    }
    for (const [from, e] of [...this.eliminations]) {
      if (!within(from)) continue;
      for (const id of e.ids) {
        const p = this.players.get(id);
        if (p) p.eliminatedAfter = null;
      }
      const key = JSON.stringify(e.log); // compared by content: a restored game has copies
      const k = this.eliminationLog.findIndex((l) => JSON.stringify(l) === key);
      if (k >= 0) this.eliminationLog.splice(k, 1);
      this.eliminations.delete(from);
      again.push({ rule: e.rule, from });
    }
    for (const r of again) {
      const before = indexes.filter((i) => i <= r.from);
      this.redo.set(before.length ? before[before.length - 1] : indexes[indexes.length - 1], r);
    }
    for (const i of indexes) this.unplay(i);
  }

  // ---------- report (anonymous; see GameReportData) ----------

  /** Stats of a just-scored question (again after a fix). `players` = who could answer it. */
  private recordQuestion(i: number, players: number, voided: boolean, right: boolean[]) {
    const q = this.quiz.questions[i];
    const answers = [...this.answers.values()];
    const correct = answers.filter((a) => a.correct);
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    this.records.set(i, {
      text: q.text,
      segment: this.segmentAt(i)?.name ?? null,
      timeLimitSec: q.timeLimitSec,
      ...(q.selectAll ? { selectAll: true } : {}),
      // Empty text = a picture answer (each screen names it in its own language).
      options: q.options.map((o, k) => ({ text: o.text, correct: right[k], count: answers.filter((a) => a.picks.includes(k)).length })),
      players: Math.max(players, answers.length),
      answered: answers.length,
      correct: voided ? 0 : correct.length,
      voided,
      fixed: this.fixes.has(i) && !voided,
      avgMs: avg(answers.map((a) => a.elapsedMs)),
      avgCorrectMs: voided ? null : avg(correct.map((a) => a.elapsedMs)),
    });
  }

  /** The game's report: questions in the order played, eliminations, and the spread of final scores. */
  report(): GameReportData {
    const questions = this.playOrder
      .filter((i) => this.records.has(i))
      .map((i, k) => ({ number: k + 1, ...this.records.get(i)! }));
    const scores = [...this.players.values()].filter((p) => !this.solo || p.id !== this.solo.playerId).map((p) => p.score).sort((a, b) => a - b);
    return { questions, eliminations: this.eliminationLog, scores: scoreSpread(scores) };
  }
  /**
   * Host jump, between questions only: to a question (an already-played one is replayed, its
   * points taken back first), to a segment, or to the final results. A segment goes on with its
   * unplayed questions, or replays its played ones or all of them (see replaySegment).
   * Questions jumped over come back after the end of the quiz. In Battle Royale, the first
   * elimination jumped over happens before the jump; the others jumped over are dropped.
   */
  jumpTo(target: { question: number } | { segment: number; play?: SegmentPlay } | { final: true }): ServerMessage | null {
    if (this.demo || !["lobby", "teams", "intro", "reveal", "leaderboard", "elimination"].includes(this.phase)) {
      return msg("jumpBetween");
    }
    let index: number;
    let replay: { seg: SavedSegment; indexes: number[] } | null = null;
    if ("final" in target) {
      this.jumpTarget = null;
      this.goTo(null);
      this.broadcast();
      return null;
    } else if ("segment" in target) {
      const seg = this.quiz.segments[target.segment];
      if (!Number.isInteger(target.segment) || !seg) return msg("noSegment");
      const play = target.play ?? "unplayed";
      const all = Array.from({ length: seg.count }, (_, k) => seg.start + k);
      const indexes = play === "all" ? all : all.filter((i) => this.played.has(i) === (play === "played"));
      if (!indexes.length) return msg(play === "unplayed" ? "segmentPlayed" : "invalidJump");
      for (const i of all) {
        if (play === "played" && !this.played.has(i)) this.deferred.add(i);
        else this.deferred.delete(i);
      }
      index = indexes[0];
      if (play !== "unplayed") replay = { seg, indexes };
    } else {
      index = target.question;
      if (!Number.isInteger(index) || index < 0 || index >= this.quiz.questions.length) return msg("noQuestion");
    }

    // Battle Royale: eliminations between here and a later target were jumped over.
    // (At an answer screen or leaderboard, the current question's own elimination hasn't happened yet.)
    const from = this.questionIndex < 0 ? 0 : this.phase === "elimination" || this.phase === "intro" ? this.questionIndex + 1 : this.questionIndex;
    const over: number[] = [];
    if (this.royale && this.played.size > 0) {
      for (let i = from; i < index; i++) if (this.ruleAt(i)) over.push(i);
    }
    this.jumpTarget = null;
    if (over.length) {
      this.applyElimination(over[0]);
      for (const i of over.slice(1)) {
        this.eliminationsDone.add(i);
        this.redo.delete(i);
      }
      if (replay) this.replaySegment(replay.seg, replay.indexes);
      this.phase = "elimination";
      this.jumpTarget = index;
      this.endsAt = null;
    } else {
      // Jumping away from a segment title screen: leave it as if it was never entered.
      if (this.phase === "intro") this.introAt = -1;
      if (replay) this.replaySegment(replay.seg, replay.indexes);
      this.goTo(index, !!replay);
    }
    this.broadcast();
    return null;
  }


  private startQuestion(index: number) {
    const q = this.quiz.questions[index];
    // Players still without a team are dropped into the smallest teams.
    this.fillUnassigned();
    // A replayed question: take back what everyone earned on it the first time.
    if (this.earned.has(index)) this.unplay(index);
    this.deferred.delete(index);
    this.phase = "question";
    this.questionIndex = index;
    this.asked += 1;
    if (this.startedAt === null) {
      this.startedAt = Date.now();
      log.info("game.started", { code: this.code, players: this.players.size, solo: !!this.solo, demo: this.demo, mode: this.quiz.mode });
    }
    // A replayed question moves to its new place in the order of play (its stats are redone when scored).
    this.unlist(index);
    this.playOrder.push(index);
    this.answers.clear();
    for (const p of this.players.values()) p.lastPoints = 0;
    this.clearTimer();
    const clip = q.mediaKind === "video" || q.mediaKind === "audio";
    if ((clip && q.timerStart === "after_media") || this.mascotHolds()) {
      this.awaitingMedia = true;
      this.questionStartedAt = Date.now();
      this.endsAt = null;
    } else {
      this.awaitingMedia = false;
      this.startTimer();
    }
  }

  private startTimer() {
    const q = this.quiz.questions[this.questionIndex];
    this.questionStartedAt = Date.now();
    this.endsAt = this.questionStartedAt + q.timeLimitSec * 1000;
    this.timer = setTimeout(() => this.endQuestion(), q.timeLimitSec * 1000 + ANSWER_GRACE_MS);
  }

  /** The clip (or the mascot) finished on the projector (or the host pressed Next): start the answer timer. */
  openAnswers(questionIndex = this.questionIndex) {
    if (this.phase !== "question" || !this.awaitingMedia || questionIndex !== this.questionIndex) return;
    this.awaitingMedia = false;
    this.startTimer();
    this.broadcast();
  }

  private endQuestion() {
    if (this.phase !== "question") return;
    this.clearTimer();
    this.awaitingMedia = false;
    this.cpuAnswers();
    // Everyone who could answer this question keeps or loses their streak; a missed question counts as wrong.
    const streakIds = new Set(
      [...this.players.values()]
        .filter((p) => !p.left && p.joinedAt <= this.questionStartedAt && p.eliminatedAfter === null)
        .map((p) => p.id),
    );
    this.beforeScoring = {
      players: new Map([...this.players.values()].map((p) => [p.id, { score: p.score, correctTimeMs: p.correctTimeMs, streak: p.streak }])),
      streakIds,
    };
    this.scoreQuestion();
    this.phase = "reveal";
    this.endsAt = null;
    this.broadcast();
  }

  /** Which options count as right for question i (a host fix overrides the quiz). */
  correctAt(i: number): boolean[] {
    const q = this.quiz.questions[i];
    const fix = this.fixes.get(i);
    if (fix && "correct" in fix) return q.options.map((_, k) => fix.correct.includes(k));
    return q.options.map((o) => o.isCorrect);
  }

  voidedAt(i: number): boolean {
    const fix = this.fixes.get(i);
    return !!fix && "voided" in fix;
  }

  /** Scores the current question from the standings before it, using the correct answers in force. */
  private scoreQuestion() {
    const before = this.beforeScoring!;
    for (const [id, b] of before.players) {
      const p = this.players.get(id);
      if (!p) continue;
      Object.assign(p, b);
      p.lastPoints = 0;
      p.lastBonus = 0;
    }
    const i = this.questionIndex;
    const q = this.quiz.questions[i];
    const seg = this.segmentAt(i);
    const voided = this.voidedAt(i);
    const right = this.correctAt(i);
    for (const [playerId, a] of this.answers) {
      const share = voided ? 0 : shareOf(q, a.picks, right);
      a.correct = share === 1;
      a.points = pointsFor(share, a.elapsedMs, q.timeLimitSec * 1000, seg);
      const p = this.players.get(playerId);
      if (p) {
        p.score += a.points;
        p.lastPoints = a.points;
        if (a.correct) p.correctTimeMs += a.elapsedMs;
      }
    }
    // A voided question leaves streaks as they were.
    if (!voided) {
      for (const id of before.streakIds) {
        const p = this.players.get(id);
        if (!p) continue;
        if (this.answers.get(id)?.correct) {
          p.streak += 1;
          if (this.streaks) {
            p.lastBonus = seg?.streaks === false ? 0 : streakBonus(p.streak) * (seg?.pointsMultiplier ?? 1);
            p.score += p.lastBonus;
            p.lastPoints += p.lastBonus;
          }
        } else {
          p.streak = 0;
        }
      }
    }
    this.played.add(i);
    this.earned.set(i, new Map([...before.players].flatMap(([id, b]) => {
      const p = this.players.get(id);
      return p ? [[id, { points: p.score - b.score, correctTimeMs: p.correctTimeMs - b.correctTimeMs }]] : [];
    })));
    this.recordQuestion(i, before.streakIds.size, voided, right);
    if (this.solo) {
      const a = this.answers.get(this.solo.playerId);
      const p = this.players.get(this.solo.playerId);
      this.solo.picks[i] = a ? { picks: a.picks, points: a.points + (p?.lastBonus ?? 0) } : null;
    }
  }

  /**
   * Host fix on the answer reveal, for this game only: other correct answers, or void the
   * question. null undoes the fix. Scores, streaks and phones update at once.
   */
  fixQuestion(fix: QuestionFix | null): ServerMessage | null {
    if (this.demo || this.phase !== "reveal" || !this.beforeScoring) return msg("fixOnReveal");
    const q = this.quiz.questions[this.questionIndex];
    if (fix && "correct" in fix) {
      const c = fix.correct;
      if (!Array.isArray(c) || (c.length === 0 && !q.selectAll) || c.some((k) => !Number.isInteger(k) || k < 0 || k >= q.options.length) || new Set(c).size !== c.length) {
        return msg("pickCorrect");
      }
      const same = q.options.every((o, k) => o.isCorrect === c.includes(k));
      fix = same ? null : { correct: [...c].sort((a, b) => a - b) };
    }
    if (fix) this.fixes.set(this.questionIndex, fix);
    else this.fixes.delete(this.questionIndex);
    this.scoreQuestion();
    this.broadcast();
    return null;
  }

  /** "Leave game": the player keeps their points but is out of the room for good. */
  leave(p: Player) {
    p.left = true;
    p.socketId = null;
    // Leaving can be the last missing answer of a question.
    const eligible = [...this.players.values()].filter((x) => x.socketId && this.isEligible(x));
    if (this.phase === "question" && eligible.length > 0 && eligible.every((x) => this.answers.has(x.id))) this.endQuestion();
    else this.broadcast();
  }

  answer(player: Player, choice: number | number[]): ServerMessage | null {
    if (this.phase !== "question") return msg("noOpenQuestion");
    if (this.awaitingMedia) return msg(this.mascotHolds() ? "answersAfterMascot" : "answersAfterClip");
    if (player.eliminatedAfter !== null) return msg("eliminated");
    if (!this.isEligible(player)) return msg("joinedDuring");
    if (this.answers.has(player.id)) return msg("alreadyAnswered");
    const q = this.quiz.questions[this.questionIndex];
    // A select-all question takes a list (a single number there could be a stale screen's one tap).
    if (Array.isArray(choice) !== !!q.selectAll) return msg("invalidOption");
    const picks = Array.isArray(choice) ? [...choice].sort((a, b) => a - b) : [choice];
    if (picks.some((k) => !Number.isInteger(k) || k < 0 || k >= q.options.length) || new Set(picks).size !== picks.length) return msg("invalidOption");
    const now = Date.now();
    if (this.endsAt !== null && now > this.endsAt + ANSWER_GRACE_MS) return msg("timeUp");
    const elapsedMs = now - this.questionStartedAt;
    const share = shareOf(q, picks, q.options.map((o) => o.isCorrect));
    const points = pointsFor(share, elapsedMs, q.timeLimitSec * 1000, this.segmentAt(this.questionIndex));
    this.answers.set(player.id, { picks, elapsedMs, correct: share === 1, points });

    // End early once every connected, eligible player has answered.
    const eligible = [...this.players.values()].filter((p) => p.socketId && this.isEligible(p));
    if (eligible.length > 0 && eligible.every((p) => this.answers.has(p.id))) this.endQuestion();
    else this.broadcast();
    return null;
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  close() {
    log.info("game.closed", { code: this.code, phase: this.phase, demo: this.demo });
    this.clearTimer();
    this.onClose(this);
  }

  // ---------- saving and restoring (to survive a server restart) ----------

  /** The game's state as JSON, without the quiz (saved once, separately) or this process's sockets and timers. */
  snapshot(): string {
    const room = this;
    return JSON.stringify({ v: SNAPSHOT_VERSION, state: this }, function (this: unknown, key, value) {
      if (this === room && UNSAVED.has(key)) return undefined;
      if (value instanceof Map) return { __map: [...value] };
      if (value instanceof Set) return { __set: [...value] };
      return value;
    });
  }

  /**
   * A game rebuilt from a snapshot after a restart: nobody is connected until their screens
   * reconnect, and a running question keeps its original deadline. Null if the snapshot is
   * from incompatible code.
   */
  static restore(json: string, quiz: QuizFull, emitter: Emitter, onClose: (r: Room) => void): Room | null {
    const data = JSON.parse(json, (_key, value) => {
      if (value && typeof value === "object" && "__map" in value) return new Map(value.__map);
      if (value && typeof value === "object" && "__set" in value) return new Set(value.__set);
      return value;
    });
    if (data?.v !== SNAPSHOT_VERSION || typeof data.state?.code !== "string") return null;
    const room = new Room(data.state.code, quiz, emitter, onClose);
    Object.assign(room, data.state);
    // Games saved before select-all questions kept one `optionIndex` per answer.
    for (const a of [...room.answers.values(), ...(room.solo?.picks ?? [])] as ({ picks?: number[]; optionIndex?: number } | null)[]) {
      if (a && !a.picks) a.picks = [a.optionIndex!];
    }
    room.hostSocketId = null;
    room.hostLeftAt = Date.now(); // the host has the usual time to come back
    for (const p of room.players.values()) p.socketId = null;
    if (room.phase === "question" && !room.awaitingMedia && room.endsAt !== null) {
      room.timer = setTimeout(() => room.endQuestion(), Math.max(0, room.endsAt + ANSWER_GRACE_MS - Date.now()));
    }
    return room;
  }

  // ---------- state ----------

  /**
   * Classic: by score, equal scores share a rank.
   * Battle Royale: survivors first (by score, then speed); eliminated players below,
   * later eliminations ranked higher. Fully equal players share a rank.
   */
  leaderboard(): LeaderboardEntry[] {
    const out = (p: Player) => (p.eliminatedAfter === null ? Infinity : p.eliminatedAfter);
    const cmp = this.royale
      ? (a: Player, b: Player) => out(b) - out(a) || compareRank(a, b)
      : (a: Player, b: Player) => b.score - a.score;
    const sorted = [...this.players.values()].sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
    let rank = 0;
    return sorted.map((p, i) => {
      if (i === 0 || cmp(sorted[i - 1], p) !== 0) rank = i + 1;
      return {
        playerId: p.id, name: p.name, score: p.score, rank, lastPoints: p.lastPoints,
        eliminated: p.eliminatedAfter !== null,
        teamId: p.teamId,
        left: p.left,
        streak: this.streaks ? p.streak : 0,
      };
    });
  }

  hostState(): HostState {
    const q = this.questionIndex >= 0 ? this.quiz.questions[this.questionIndex] : null;
    const showResults = this.phase === "reveal";
    const players = [...this.players.values()];
    return {
      code: this.code,
      phase: this.phase,
      quizTitle: this.quiz.title,
      questionIndex: this.questionIndex,
      totalQuestions: this.quiz.questions.length,
      question: q && {
        text: q.text,
        options: q.options.map((o, k) => ({
          id: o.id, text: o.text,
          // A voided question shows no right answer.
          isCorrect: (showResults || this.phase === "leaderboard") && !this.voidedAt(this.questionIndex) ? this.correctAt(this.questionIndex)[k] : false,
          mediaUrl: mediaUrl(o.mediaId),
          mascot: o.mascot ?? null,
        })),
        selectAll: !!q.selectAll,
        media: q.mediaId && q.mediaKind && q.mediaKind !== "font" && q.mediaKind !== "model" ? { url: mediaUrl(q.mediaId)!, kind: q.mediaKind } : null,
        awaitingMedia: this.awaitingMedia,
        mascotHolds: this.mascotHolds(),
        timeLimitSec: q.timeLimitSec,
        theme: this.themeAt(this.questionIndex),
        transition: q.transition ?? this.segmentAt(this.questionIndex)?.transition ?? this.quiz.transition,
      },
      quizTheme: this.quiz.theme,
      music: this.currentMusic(),
      endsAt: this.endsAt,
      serverNow: Date.now(),
      players: players.map((p) => ({ id: p.id, name: p.name, connected: !!p.socketId, teamId: p.teamId, left: p.left })),
      answeredCount: this.answers.size,
      // Same rule as the early end: only connected, eligible players are waited for.
      eligibleCount: this.phase === "question" ? players.filter((p) => p.socketId && this.isEligible(p)).length : 0,
      answerCounts: showResults && q ? this.answerCounts() : null,
      reaction: this.reaction(),
      reactionPick: this.reactionPick(),
      outcome: this.phase === "final" ? this.outcome() : null,
      leaderboard: this.leaderboard(),
      royale: this.royaleState(),
      teams: this.teamsState(),
      streaks: this.streaks,
      segment: this.segmentState(),
      solo: this.solo && this.soloState(),
      demo: this.demo,
      lastQuestion: this.questionIndex >= 0 && this.nextIndex() === null && !this.currentRule() && this.jumpTarget === null,
      jump: !this.demo && ["lobby", "teams", "intro", "reveal", "leaderboard", "elimination"].includes(this.phase)
        ? {
            questions: this.quiz.questions.map((qq, i) => ({
              text: qq.text,
              segment: segmentIndexAt(this.quiz.segments, i) >= 0 ? segmentIndexAt(this.quiz.segments, i) : null,
              played: this.played.has(i),
            })),
            segments: this.quiz.segments.map((sg) => ({
              name: sg.name,
              start: sg.start,
              count: sg.count,
              unplayed: Array.from({ length: sg.count }, (_, k) => sg.start + k).filter((i) => !this.played.has(i)).length,
              eliminated: [...this.eliminations].some(([i]) => i >= sg.start && i < sg.start + sg.count),
            })),
          }
        : null,
      fix: !this.demo && this.phase === "reveal" && this.questionIndex >= 0
        ? {
            voided: this.voidedAt(this.questionIndex),
            changed: this.fixes.has(this.questionIndex),
            original: q!.options.map((o) => o.isCorrect),
          }
        : null,
    };
  }

  /** Quiz theme → segment look → question look. */
  themeAt(index: number): Theme {
    const q = this.quiz.questions[index];
    return mergeTheme(segmentTheme(this.quiz, this.segmentAt(index)), q?.theme);
  }

  /** This question's answers open only after its mascot has finished talking. */
  private mascotHolds(): boolean {
    return this.questionIndex >= 0 && mascotHoldsAnswers(this.themeAt(this.questionIndex).mascot);
  }

  /**
   * The mascot's reaction at the reveal, from the answers in force. "right" needs the mascot's
   * percentage of everyone who could answer (no answer = not right); solo play has one player,
   * so it is simply their answer.
   */
  private reaction(): MascotReaction | null {
    if (this.phase !== "reveal" || this.voidedAt(this.questionIndex)) return null;
    if (this.answers.size === 0) return "noAnswer";
    const right = [...this.answers.values()].filter((a) => a.correct).length;
    // Someone who answered and then left still counts.
    const could = new Set([...(this.beforeScoring?.streakIds ?? []), ...this.answers.keys()]).size;
    const need = this.themeAt(this.questionIndex).mascot?.happyPercent ?? DEFAULT_MASCOT.happyPercent;
    return right * 100 >= need * could ? "right" : "wrong";
  }

  /** How many picked each of this question's answers. */
  private answerCounts(): number[] {
    const counts = this.quiz.questions[this.questionIndex].options.map(() => 0);
    for (const a of this.answers.values()) for (const k of a.picks) counts[k]++;
    return counts;
  }

  /** The most-picked answer, if the mascot has lines of its own for it (a tie or a voided question has none). */
  private reactionPick(): number | null {
    if (this.phase !== "reveal" || this.voidedAt(this.questionIndex)) return null;
    const pick = topPick(this.answerCounts());
    if (pick === null) return null;
    const own = this.quiz.questions[this.questionIndex].options[pick].mascot;
    return playableScripts(this.themeAt(this.questionIndex).mascot, own).length ? pick : null;
  }

  /** How the game went, for the mascot's final lines. In a team game the team standings decide. */
  private outcome(): GameOutcome {
    const rate = correctRateOf(this.report());
    const percent = rate === null ? null : Math.round(rate * 1e6) / 1e4;
    if (this.solo) return { winners: [], gap: null, percent };
    const board: { name: string; auto?: TeamStanding["auto"]; score: number; rank: number }[] = this.teamConfig
      ? this.teamStandings().filter((t) => t.memberIds.length).sort((a, b) => a.rank - b.rank)
      : this.leaderboard();
    const winners = board.filter((r) => r.rank === 1);
    return {
      winners: winners.map((w) => ({ name: w.name, ...(w.auto ? { auto: w.auto } : {}) })),
      gap: this.royale || winners.length > 1 || board.length < 2 ? null : board[0].score - board[1].score,
      percent,
    };
  }

  /** The segment being introduced or played, for the top-bar pill and the title screen. */
  private segmentState(): SegmentState | null {
    const intro = this.phase === "intro";
    const playing = ["question", "reveal", "leaderboard", "elimination"].includes(this.phase);
    const at = intro ? this.introAt : playing ? this.questionIndex : -1;
    const seg = at >= 0 ? this.segmentAt(at) : null;
    if (!seg) return null;
    return {
      name: seg.name,
      description: seg.description,
      mediaUrl: mediaUrl(seg.mediaId),
      position: intro ? null : at - seg.start + 1,
      count: seg.count,
      pointsMultiplier: seg.pointsMultiplier,
      speedBonus: seg.speedBonus,
      leaderboard: seg.leaderboard,
      theme: segmentTheme(this.quiz, seg),
    };
  }

  /** Solo: this question's pick and score, plus the full answer review on the final screen. */
  private soloState(): NonNullable<HostState["solo"]> {
    const solo = this.solo!;
    const me = this.players.get(solo.playerId);
    const pickAt = (i: number) => {
      const p = solo.picks[i];
      if (!p) return null;
      return { ...p, correct: !this.voidedAt(i) && shareOf(this.quiz.questions[i], p.picks, this.correctAt(i)) === 1 };
    };
    const pick = this.phase === "reveal" ? pickAt(this.questionIndex) : null;
    const reviewOf = (i: number) => {
      const q = this.quiz.questions[i];
      return {
        text: q.text,
        selectAll: !!q.selectAll,
        options: q.options.map((o, k) => ({ text: o.text, isCorrect: this.correctAt(i)[k], mediaUrl: mediaUrl(o.mediaId) })),
        pick: pickAt(i),
      };
    };
    // After a segment's last question: that segment's answers and what comes next.
    const seg = this.phase === "leaderboard" ? this.segmentAt(this.questionIndex) : null;
    const next = this.nextIndex();
    const nextSeg = next !== null ? this.segmentAt(next) : null;
    const results = this.quiz.questions.map((_, i): SoloResult => {
      if (!this.played.has(i)) return null;
      if (this.voidedAt(i)) return "void";
      return pickAt(i)?.correct ? "right" : "wrong";
    });
    return {
      score: me?.score ?? 0,
      results,
      pick,
      review: this.phase === "final" ? this.quiz.questions.map((_, i) => reviewOf(i)) : null,
      segmentResults: seg
        ? {
            name: seg.name,
            firstNumber: seg.start + 1,
            review: Array.from({ length: seg.count }, (_, k) => reviewOf(seg.start + k)),
            next: next === null ? { kind: "final" }
              : nextSeg && nextSeg !== seg ? { kind: "segment", name: nextSeg.name }
              : { kind: "question", number: next + 1 },
          }
        : null,
    };
  }

  /** True when question i is the last question of its segment. */
  private segmentEndsAt(i: number): boolean {
    const seg = this.segmentAt(i);
    return !!seg && i === seg.start + seg.count - 1;
  }

  /** Every phase is a music screen; question-level overrides apply while a question is current. */
  currentMusic(): HostState["music"] {
    if (this.phase === "intro") {
      const slot = resolveMusic("intro", this.quiz.music, this.segmentAt(this.introAt)?.music);
      return slot ? { url: mediaUrl(slot.mediaId)!, loop: slot.loop } : null;
    }
    const inGame = this.questionIndex >= 0 && this.phase !== "lobby" && this.phase !== "final" && this.phase !== "teams";
    const q = inGame ? this.quiz.questions[this.questionIndex] : null;
    const seg = inGame ? this.segmentAt(this.questionIndex) : null;
    // The team reveal screen keeps the lobby music.
    const slot = resolveMusic(this.phase === "teams" ? "lobby" : this.phase, this.quiz.music, seg?.music, q?.music);
    return slot ? { url: mediaUrl(slot.mediaId)!, loop: slot.loop } : null;
  }

  royaleState(): RoyaleState | null {
    if (!this.royale) return null;
    const last = this.phase === "elimination" && this.lastElimination ? this.lastElimination : null;
    return {
      aliveCount: this.alivePlayers().length,
      nextRule: this.currentRule(),
      lastElimination: last && {
        rule: last.rule,
        eliminated: last.ids.map((id) => ({ id, name: this.players.get(id)?.name ?? "?" })),
      },
    };
  }

  playerState(p: Player, board = this.leaderboard(), royale = this.royaleState(), teams = this.teamsState()): PlayerState {
    const myTeam = teams && !teams.secret ? teams.teams.find((t) => t.id === p.teamId) : undefined;
    const q = this.questionIndex >= 0 ? this.quiz.questions[this.questionIndex] : null;
    const a = this.answers.get(p.id);
    const theme = q ? this.themeAt(this.questionIndex) : this.quiz.theme;
    const introSeg = this.phase === "intro" ? this.segmentAt(this.introAt) : null;
    const revealed = this.phase === "reveal" || this.phase === "leaderboard" || this.phase === "final";
    return {
      code: this.code,
      phase: this.phase,
      name: p.name,
      hostConnected: !!this.hostSocketId,
      questionIndex: this.questionIndex,
      totalQuestions: this.quiz.questions.length,
      optionCount: q ? q.options.length : 0,
      selectAll: !!q?.selectAll,
      optionColors: theme.optionColors,
      optionTextColors: theme.optionColors.map((_, i) => answerTextColor(theme, i)),
      surfaces: theme.surfaces ?? "flat",
      endsAt: this.endsAt,
      serverNow: Date.now(),
      canAnswer: this.isEligible(p) && !a,
      awaitingMedia: this.awaitingMedia,
      mascotHolds: this.awaitingMedia && this.mascotHolds(),
      answered: a ? a.picks : null,
      text: q && (this.phase === "question" || this.phase === "reveal" || this.phase === "leaderboard")
        ? {
            question: q.text,
            options: q.options.map((o) => o.text),
            correct: this.phase === "question" ? null : this.correctAt(this.questionIndex).flatMap((c, k) => (c ? [k] : [])),
          }
        : null,
      // No result for a question the player didn't take part in (joined late or already out).
      result: revealed && q && p.joinedAt <= this.questionStartedAt && (p.eliminatedAfter === null || p.eliminatedAfter >= this.asked)
        ? {
            correct: a?.correct ?? false,
            voided: this.voidedAt(this.questionIndex),
            points: (a?.points ?? 0) + p.lastBonus,
            streak: this.streaks ? p.streak : 0,
            streakBonus: p.lastBonus,
            ...(a && !a.correct && a.points > 0 && !this.voidedAt(this.questionIndex) ? { partial: partialOf(a.picks, this.correctAt(this.questionIndex)) } : {}),
          }
        : null,
      streaks: this.streaks,
      score: p.score,
      rank: board.find((e) => e.playerId === p.id)?.rank ?? null,
      standing: standingOf(p.id, board),
      royale: royale && {
        ...royale,
        eliminated: p.eliminatedAfter !== null,
        eliminatedNow: !!royale.lastElimination?.eliminated.some((e) => e.id === p.id),
      },
      team: myTeam
        ? {
            id: myTeam.id, name: myTeam.name, auto: myTeam.auto, color: myTeam.color, score: myTeam.score, rank: myTeam.rank,
            teamCount: teams!.teams.filter((t) => t.memberIds.length > 0).length,
          }
        : null,
      teamChoice: teams && teams.config.assignment === "choose" && p.teamId === null
        ? teams.teams.map((t) => ({
            id: t.id, name: t.name, auto: t.auto, color: t.color, members: t.memberIds.length,
            full: t.capacity !== null && t.memberIds.length >= t.capacity,
          }))
        : null,
      segment: introSeg && { name: introSeg.name, description: introSeg.description, pointsMultiplier: introSeg.pointsMultiplier },
    };
  }

  broadcast() {
    if (this.phase === "final" && !this.finished) {
      this.finished = true;
      log.info("game.finished", { code: this.code, players: this.players.size, solo: !!this.solo, played: this.played.size, minutes: this.startedAt ? Math.round((Date.now() - this.startedAt) / 60000) : 0 });
      try {
        this.onFinish?.(this);
      } catch (e) {
        log.error("rooms.onFinish_failed", e, { code: this.code });
      }
    }
    if (this.hostSocketId || this.controllerSockets.size) {
      const hs = this.hostState();
      if (this.hostSocketId) this.emitter.toSocket(this.hostSocketId, "host:state", hs);
      for (const id of this.controllerSockets) this.emitter.toSocket(id, "host:state", hs);
    }
    const board = this.leaderboard();
    const royale = this.royaleState();
    const teams = this.teamsState();
    for (const p of this.players.values()) {
      if (p.socketId) this.emitter.toSocket(p.socketId, "player:state", this.playerState(p, board, royale, teams));
    }
    this.onChange?.(this);
  }
}

/** The share of the question's points a submission earns (1 = fully correct). */
function shareOf(q: QuizFull["questions"][number], picks: number[], correct: boolean[]): number {
  if (q.selectAll) return selectAllShare(picks, correct, q.scoring);
  return correct[picks[0]] ? 1 : 0;
}

function pointsFor(share: number, elapsedMs: number, limitMs: number, seg: Parameters<typeof segmentScore>[3]): number {
  return share > 0 ? Math.round(segmentScore(true, elapsedMs, limitMs, seg) * share) : 0;
}

function partialOf(picks: number[], correct: boolean[]) {
  const found = picks.filter((k) => correct[k]).length;
  return { found, total: correct.filter(Boolean).length, wrong: picks.length - found };
}

/**
 * The CPU players on a select-all question: each picks a set of answers. "right" is the exact
 * set; some "wrong" and "random" ones pick a partly right set (one correct answer missing).
 */
export function cpuSetPicks(crowd: DemoCrowd, correct: boolean[], mine: number[] | null): (number[] | null)[] {
  const all = correct.map((_, i) => i);
  const sets = Array.from({ length: 2 ** all.length }, (_, mask) => all.filter((i) => mask & (1 << i)));
  const right = all.filter((i) => correct[i]);
  const key = (s: number[]) => s.join();
  const one = (from: number[][]) => (from.length ? from[crypto.randomInt(from.length)] : null);
  const votes = (n: number, pick: (k: number) => number[] | null) => Array.from({ length: n }, (_, k) => pick(k));
  const same = (n: number, s: number[] | null) => votes(n, () => s);
  const partly = right.length > 1 ? right.map((skip) => right.filter((i) => i !== skip)) : [];
  const wrong = sets.filter((s) => key(s) !== key(right));
  const wrongOne = (k: number) => one(k % 3 === 0 && partly.length ? partly : wrong);
  const most = 7; // of the 9
  switch (crowd) {
    case "mine": return same(DEMO_CPUS, mine);
    case "notMine": return votes(DEMO_CPUS, () => (mine === null ? null : one(sets.filter((s) => key(s) !== key(mine)))));
    case "right": return same(DEMO_CPUS, right);
    case "wrong": return votes(DEMO_CPUS, wrongOne);
    case "mostRight": return [...same(most, right), ...votes(DEMO_CPUS - most, wrongOne)];
    case "mostWrong": return [...votes(most, wrongOne), ...same(DEMO_CPUS - most, right)];
    case "random": return votes(DEMO_CPUS, (k) => one(k % 3 === 0 && partly.length ? partly : sets));
    case "tie": {
      // Two sets level: the presenter's and another one; without a pick, one CPU sits it out.
      const first = mine ?? right;
      const second = one(sets.filter((s) => key(s) !== key(first)));
      const half = Math.floor(DEMO_CPUS / 2);
      return [...same(half, first), ...same(half + 1, second).map((s, k) => (k === half && mine === null ? null : s))];
    }
    case "nobody": return same(DEMO_CPUS, null);
  }
}

/** What each CPU player of a demo picks (null = no answer); `mine` = the presenter's pick, if any. */
export function cpuPicks(crowd: DemoCrowd, correct: boolean[], mine: number | null): (number | null)[] {
  const all = correct.map((_, i) => i);
  const right = all.filter((i) => correct[i]);
  const wrong = all.filter((i) => !correct[i]);
  const one = (from: number[]) => (from.length ? from[crypto.randomInt(from.length)] : null);
  const votes = (n: number, pick: () => number | null) => Array.from({ length: n }, pick);
  const same = (n: number, option: number | null) => votes(n, () => option);
  const most = 7; // of the 9
  switch (crowd) {
    case "mine": return same(DEMO_CPUS, mine);
    case "notMine": return same(DEMO_CPUS, mine === null ? null : one(all.filter((i) => i !== mine)));
    case "right": return votes(DEMO_CPUS, () => one(right));
    case "wrong": return votes(DEMO_CPUS, () => one(wrong));
    case "mostRight": return [...votes(most, () => one(right)), ...votes(DEMO_CPUS - most, () => one(wrong))];
    case "mostWrong": return [...votes(most, () => one(wrong)), ...votes(DEMO_CPUS - most, () => one(right))];
    case "random": return votes(DEMO_CPUS, () => one(all));
    case "tie": {
      // Two answers level: the presenter's and another one; without a pick, one CPU sits it out.
      const a = mine ?? one(all)!;
      const half = Math.floor(DEMO_CPUS / 2);
      const b = one(all.filter((i) => i !== a));
      return [...same(half, a), ...same(half, b), mine === null ? null : b];
    }
    case "nobody": return same(DEMO_CPUS, null);
  }
}

/** Average, median, top and a few even score ranges (sorted ascending scores in). */
export function scoreSpread(sorted: number[]): GameReportData["scores"] {
  const n = sorted.length;
  if (!n) return { players: 0, average: 0, median: 0, top: 0, buckets: [] };
  const top = sorted[n - 1];
  const median = n % 2 ? sorted[(n - 1) / 2] : Math.round((sorted[n / 2 - 1] + sorted[n / 2]) / 2);
  const average = Math.round(sorted.reduce((a, b) => a + b, 0) / n);
  // A round step giving at most 8 ranges, e.g. 0–1000, 1000–2000, …
  const raw = Math.max(1, top / 8);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw)!;
  const count = Math.max(1, Math.floor(top / step) + 1);
  const buckets = Array.from({ length: count }, (_, k) => ({ from: k * step, to: (k + 1) * step, count: 0 }));
  for (const x of sorted) buckets[Math.min(count - 1, Math.floor(x / step))].count++;
  return { players: n, average, median, top, buckets };
}

/** A player's place on the board: the nearest player ahead, or the lead over the next one. */
export function standingOf(playerId: string, board: LeaderboardEntry[]): PlayerState["standing"] {
  const me = board.find((e) => e.playerId === playerId);
  if (!me) return null;
  let ahead: LeaderboardEntry | null = null;
  let next: LeaderboardEntry | null = null; // best of the others, when nobody is ahead
  for (const e of board) {
    if (e.playerId === playerId) continue;
    if (e.score > me.score && (!ahead || e.score < ahead.score)) ahead = e;
    if (!next || e.score > next.score) next = e;
  }
  return {
    of: board.length,
    ahead: ahead && { name: ahead.name, gap: ahead.score - me.score },
    leadBy: ahead ? null : next ? me.score - next.score : null,
  };
}

/** Where live games are saved as they change (Redis), so a restart can bring them back. */
export interface RoomStore {
  changed(room: Room): void;
  removed(code: string): void;
}

export class RoomRegistry {
  private rooms = new Map<string, Room>();

  constructor(private emitter: Emitter, private store: RoomStore | null = null) {
    // Close rooms whose host left long ago.
    setInterval(() => this.closeAbandoned(), 10 * 1000).unref();
  }

  /** Closes the rooms whose host has been gone too long. */
  closeAbandoned(now = Date.now()) {
    for (const room of this.rooms.values()) {
      const wait = room.solo && !room.demo && room.phase !== "final" ? SOLO_ABANDON_MS : HOST_ABANDON_MS;
      if (!room.hostSocketId && room.hostLeftAt && now - room.hostLeftAt > wait) room.close();
    }
  }

  private onClose = (r: Room) => {
    for (const p of r.players.values()) if (p.socketId) this.emitter.toSocket(p.socketId, "room:closed", {});
    for (const id of r.controllerSockets) this.emitter.toSocket(id, "room:closed", {});
    this.rooms.delete(r.code);
    this.store?.removed(r.code);
  };

  private adopt(room: Room) {
    room.onChange = (r) => { if (!r.demo) this.store?.changed(r); };
    this.rooms.set(room.code, room);
  }

  create(quiz: QuizFull): Room {
    let code: string;
    do {
      code = Array.from(crypto.randomBytes(ROOM_CODE_LENGTH), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    } while (this.rooms.has(code));
    const room = new Room(code, shuffleForGame(quiz), this.emitter, this.onClose);
    this.adopt(room);
    return room;
  }

  /** Brings back a saved game after a restart (null if it can't be loaded). */
  restore(snapshot: string, quiz: QuizFull): Room | null {
    const room = Room.restore(snapshot, quiz, this.emitter, this.onClose);
    if (!room || this.rooms.has(room.code)) return null;
    this.adopt(room);
    return room;
  }

  get(code: unknown): Room | undefined {
    return typeof code === "string" ? this.rooms.get(code.trim().toUpperCase()) : undefined;
  }

  all() {
    return this.rooms.values();
  }
}
