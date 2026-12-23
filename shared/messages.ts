// Messages the server sends (errors, refusals). Each has a code so every screen can show it in
// its own language; the English text here also goes along as `error` (fallback, logs, old clients).
// Translations: client/src/i18n/*.ts, section `server` (every code must be there).

export const SERVER_MESSAGES = {
  // general
  serverError: () => "Server error",
  connection: () => "Connection problem, please try again",
  crossSite: () => "Cross-site request refused",
  notFound: () => "Not found",
  signIn: () => "Please sign in",
  signInToKeepOnline: () => "Please sign in to keep quizzes online",
  signInForReports: () => "Please sign in to see reports",
  tooMany: (p: { what: "quizzes" | "requests" | "saves" | "uploads"; seconds: number }) =>
    `Too many ${p.what === "quizzes" ? "new quizzes" : p.what}. Please wait ${p.seconds < 120 ? `${p.seconds} seconds` : `${Math.ceil(p.seconds / 60)} minutes`} and try again.`,
  tooManyTries: () => "Too many tries. Please wait a minute and try again.",
  tooManyConnections: () => "Too many connections from your network. Please wait a minute and try again.",

  // quizzes
  quizLimit: (p: { max: number }) => `Your account can keep up to ${p.max} quizzes. Delete one first, or keep this one on this device only.`,
  quizNotFound: () => "Quiz not found",
  noEditAccess: () => "You don't have access to edit this quiz. Sign in with the account that owns it, or ask its owner for the edit link.",
  ownerOnly: () => "Only the quiz's owner can do that.",
  wrongEditLink: () => "Quiz not found or the edit link is wrong",
  alreadyOwned: () => "This quiz already belongs to an account",
  invalidSharing: () => "Invalid sharing settings",
  noHostAccess: () => "Quiz not found, or you don't have access to host it",
  answerNeedsContent: (p: { question: number }) => `Question ${p.question}: each answer needs text or a picture`,
  invalidQuiz: () => "Invalid quiz",
  badFileType: () => "Please choose a picture (PNG, JPEG, GIF, WebP, AVIF), a video (MP4, WebM, Ogg), an audio file, a font (WOFF2, WOFF, TTF, OTF) or a 3D model (GLB)",
  confirmRights: () => "Please confirm you may use this music, video or 3D model first.",
  mediaNotFound: () => "Media not found",
  storageFull: (p: { limitMb: number; editor: boolean }) =>
    p.editor
      ? `The quiz owner's account is full (${p.limitMb} MB of pictures, music and fonts). Ask them to delete some files.`
      : `Your account is full (${p.limitMb} MB of pictures, music and fonts). Delete files you no longer use, in this quiz or another.`,
  uploadFailed: () => "Upload failed",
  invalidPreset: () => "This look couldn't be saved. Give it a name and try again.",
  presetLimit: (p: { max: number }) => `You can keep up to ${p.max} presets. Delete one first.`,
  presetNotFound: () => "Preset not found",
  fileTooBig: (p: { maxMb: number }) => `File is larger than ${p.maxMb} MB`,
  reportNotFound: (p: { days: number }) => `Report not found. Reports are deleted after ${p.days} days.`,

  // hosting
  missingQuiz: () => "Missing quiz",
  noQuizAccess: () => "Quiz not found or you don't have access to it",
  noQuestions: () => "This quiz has no questions yet",
  cantPlayYet: (p: { detail: string }) => `This quiz can't be played yet: ${p.detail}`,
  liveGameLimit: (p: { signedIn: boolean; running: number }) =>
    `${p.signedIn ? "Your account" : "Your network"} already has ${p.running} ${p.running === 1 ? "game" : "games"} running, the most at once. End one first (a game also ends a few minutes after its host screen is closed).`,
  notHosting: () => "Not hosting a room",
  notFinished: () => "The game hasn't finished",
  invalidFix: () => "Invalid fix",
  invalidJump: () => "That question or segment can't be played",
  notSolo: () => "Not playing solo",
  roomNotFound: () => "Room not found",

  // joining and playing
  enterName: () => "Please enter a name",
  nameTooLong: (p: { max: number }) => `Name must be at most ${p.max} characters`,
  pickOtherName: () => "Please choose a different name",
  pickOtherTeamName: () => "Please choose a different team name",
  noGame: () => "No game with that code",
  gameFinished: () => "This game has finished",
  gameIsSolo: () => "This game is being played solo",
  nameTaken: () => "That name is already taken in this room",
  sessionExpired: () => "Session expired",
  notInGame: () => "Not in a game",

  // room engine
  alreadyStarted: () => "The game has already started",
  playersJoined: () => "Players have already joined",
  playerNotFound: () => "Player not found",
  streaksBeforeStart: () => "Streaks can only be changed before the game starts",
  invalidTeams: () => "Invalid team setup",
  teamsSizing: () => "Choose a number of teams or people per team",
  teamsRange: (p: { min: number; max: number }) => `Must be between ${p.min} and ${p.max}`,
  teamsAssignment: () => "Choose how players are assigned",
  teamsNaming: () => "Choose a naming style",
  hiddenNotChoose: () => "Hidden teams can't be chosen by players",
  teamsOff: () => "Teams are off",
  teamNotFound: () => "Team not found",
  teamNameTooLong: (p: { max: number }) => `Team names are at most ${p.max} characters`,
  teamsByHost: () => "Teams are assigned by the host",
  haveTeam: () => "You already have a team",
  teamFull: () => "That team is full",
  jumpBetween: () => "You can choose what plays next only between questions",
  noSegment: () => "No such segment",
  segmentPlayed: () => "Every question of this segment has been played",
  noQuestion: () => "No such question",
  fixOnReveal: () => "Answers can only be fixed on the answer screen",
  pickCorrect: () => "Pick at least one correct answer",
  noOpenQuestion: () => "No question is open",
  answersAfterClip: () => "Answers open after the clip",
  answersAfterMascot: () => "Answers open when the mascot finishes",
  eliminated: () => "You have been eliminated",
  joinedDuring: () => "You joined during this question; you can answer from the next one",
  alreadyAnswered: () => "Already answered",
  invalidOption: () => "Invalid option",
  timeUp: () => "Time is up",
} satisfies Record<string, (p: any) => string>;

export type MessageCode = keyof typeof SERVER_MESSAGES;
export type MessageParams<C extends MessageCode> = Parameters<(typeof SERVER_MESSAGES)[C]>[0];

/** A server message: its code, the values it needs, and the English text. */
export interface ServerMessage<C extends MessageCode = MessageCode> {
  code: C;
  params?: MessageParams<C>;
  error: string;
}

/** Builds a server message (English text included). */
export function msg<C extends MessageCode>(code: C, ...params: MessageParams<C> extends undefined ? [] : [MessageParams<C>]): ServerMessage<C> {
  const p = params[0] as MessageParams<C>;
  return { code, ...(p === undefined ? {} : { params: p }), error: (SERVER_MESSAGES[code] as (p: unknown) => string)(p) };
}
