# AudQuiz

Live audience quizzes: a **creator** builds a quiz, a **host** runs it on the projector, and **attendees** play from their phones with a room code.

## Stack

- `server/`: Node + TypeScript, Express (REST + media), Socket.IO (live game), Prisma on PostgreSQL
- `client/`: React + Vite (creator editor, host screen, attendee screen)
- `shared/`: types and scoring rules used by both sides

Live rooms are kept in server memory and saved to Redis as they change, so a restart (a deploy, a crash) doesn't
end them: the server loads them back and every screen reconnects. Quizzes and uploaded music are stored in PostgreSQL and `UPLOAD_DIR`.

## Product rules (as decided)

| Topic | Rule |
| --- | --- |
| Accounts | Sign in with GitHub (more providers may follow). Every quiz stored on the server belongs to an account. A free account keeps up to 10 quizzes (`FREE_QUIZ_LIMIT`), 100 MB of files across them (`FREE_STORAGE_MB`), and runs up to 3 games at once (`FREE_LIVE_GAMES`); an admin can change these per account. The site owner's account (`ADMIN_EMAIL`) is an admin and has no caps. The account menu shows the quizzes and files used. Players never need an account. |
| Admin page | `/admin`, for admin accounts (the `ADMIN_EMAIL` account and anyone it marks as admin). **Waiting for approval** lists public quizzes to review, oldest first: read the whole quiz with its pictures, music and videos and everything its mascot says, then **Approve and list** or **Turn down** with an optional note for the owner. Words caught by the word filter are shown above each quiz. **Listed** and **Not approved** hold the others (a listed quiz can be removed from the list). **Accounts** shows each account's use and lets you set its quiz, file and live-game limits (empty = the free default), lift all caps, or make it an admin. |
| Limits | Per IP address: 40 quiz creations/saves a minute, 60 uploads an hour, 300 new connections a minute. Per phone: 10 tries a minute at a room code or name (so a crowd on one Wi-Fi still gets in). People not signed in can run up to 10 games at once per IP address (`ANON_LIVE_GAMES_PER_IP`). No cap on players per game. A game counts until the host ends it or its host screen has been closed for 2 minutes. Limits are kept in memory and reset when the server restarts. |
| Legal pages | **Terms of Service** (`/terms`), **Privacy Policy** (`/privacy`) and **Copyright policy** (`/copyright`, with the DMCA notice and counter-notice process), linked from the home page footer. The operator's name and contact email come from `LEGAL_NAME` and `CONTACT_EMAIL` in `.env`, so they're never in the repository. Every sign-in button says that signing in means agreeing to the Terms and Privacy Policy. Accounts are for ages 13 and up. |
| Music, video and 3D model rights | Before the first music, video or 3D model upload, the uploader confirms they may use it (once per account; without an account, once per browser). An admin can remove any file from the admin page's **Files** tab (paste its `/media/…` address, e.g. from a copyright notice) or from a quiz under review; the quiz's owner then sees the file's name and the reason in the editor's Settings tab. |
| Reports | When a game hosted while signed in reaches the final results (solo play and games ended early aren't saved), an **anonymous** report is saved: no player names, only each question's answer counts, % right, players who didn't answer, fixed or voided questions, average answer time (all and right answers), the spread of final scores (average, median, top, players per range) and Battle Royale elimination counts. The host and the quiz's owner see it (the owner also sees strangers' games of a public quiz) under **Reports** in the account menu, per quiz (**Reports** in My quizzes and the editor, with the quiz's hardest questions across games), and from **📊 View report** on the final screen. Each report prints cleanly or saves as PDF from the browser. The host or the owner can delete it; it is deleted automatically after 90 days. A device-only quiz hosted while signed in gets **🖨 Print report** on the final screen instead (never stored); people who aren't signed in get no report. |
| Word filter | Player and team names with swear words or slurs are refused ("Please choose a different name"): English through the `obscenity` package (which also catches spellings like "sh1t"), Hebrew and French from `server/src/wordLists.ts` (whole words, ignoring case, accents, Hebrew vowel marks and one-letter Hebrew prefixes). In public quizzes the same words are only flagged for the admin. |
| Device-only quizzes | Without signing in, a new quiz is kept **on this device only** (in the browser's storage, with its pictures, music and fonts) and never stored on the server. Signed-in people can make one only when their account is full. It can be edited and hosted from that browser; hosting sends its questions to the server for that game only, while its files stay on the device (phones never show them). It can't be public. **Save to my account** moves it, with its files, into the account. |
| Sharing | The owner can turn on an **edit link** (edit and host, but not delete, make public or change the links) and a **host link** (host only), each off by default, and replace either with a new one. Private quizzes can be hosted by the owner, someone with the edit link, or someone with the host link. |
| Before accounts | Quizzes made before accounts keep working with their old edit and host links until they join an account. After signing in, **My quizzes** offers to add the quizzes this browser remembers (and its device-only quizzes), letting you pick which when they don't all fit; a quiz can also be added from its editor. A quiz that joins an account has both links turned off. When the owner account (`ADMIN_EMAIL`) signs in, every such quiz nobody has added moves to it. |
| Public / private | A quiz marked public is listed for every host once an admin approves it; until then it shows "waiting for approval" in the editor and in My quizzes, and only its owner (or shared links) can host it. A turned-down quiz shows the admin's note; changing it and saving sends it for review again. Saving changes to an approved quiz also sends it back for review (it leaves the list until approved again); saving without changes doesn't. Quizzes that were public before reviews existed stay listed. Private quizzes need their owner or a shared link. |
| Structure | A quiz is an ordered list of questions, each with its own time limit (5–240 s). Consecutive questions can be grouped into **segments** (rounds); questions can also sit outside segments. |
| Segments | Each segment has a name, an optional description line and picture, and optionally a **title screen** before its first question (the host presses **Begin**; phones show "Up next: …"). A segment can override the look (quiz → segment → question), the transition, and music (including a "segment title screen" slot). Scoring per segment: ×1/×2/×3 points (the streak bonus is multiplied too), speed bonus on/off (off = every right answer scores 1000), streak bonus on/off (streaks keep counting). The leaderboard shows after every question or only after the segment's last one. In Battle Royale a segment can carry the elimination that follows it. The top bar shows "Name · 2 of 5" (and ×2) during a segment. In the editor, segments appear as headers in the question list: click one to edit its title screen and settings; ＋ adds a question to it (with the segment's default time limit); drag questions onto a header or use ↑/↓ to move questions in and out at the edges; a question's **Segment** setting moves it to another one; **Ungroup** removes a segment and keeps its questions. |
| Options | 2–6 per question, one or more correct (any correct one scores). |
| Shuffling answers | On by default for every question: each game shows the answers in a new random order, the same order on the projector and every phone. An answer pinned with 📌 in the editor (e.g. "All of the above") keeps its position while the others shuffle. Shuffling can be turned off per question. |
| Shuffling questions | Optional quiz setting, off by default: each game plays the questions in a new random order, mixed only within their segment (a segment's settings and elimination stay with it). Questions outside segments keep their place. A quiz without segments mixes all its questions. |
| Shuffling segments | Optional quiz setting (needs two or more segments): the segments play in a new order each game, each with its questions; questions outside segments keep their slots. |
| Joining | The lobby shows a QR code beside the room code. Scanning it opens the join page with the code filled in; the player taps Enter, then types a name. During the game a small QR code stays in the corner for late joiners. The QR address comes from `PUBLIC_URL` in `.env`, or from the host's browser address when that is empty. |
| Media library | One library per quiz for music, pictures (PNG, JPEG, GIF, WebP, AVIF), videos (MP4, WebM, Ogg), audio clips, fonts and 3D models (GLB), up to `MAX_UPLOAD_MB` (20 MB) per file. SVG is refused for safety. Files can also be uploaded straight from a question or answer. |
| Question media | A question can have one picture, video or audio clip, shown on the projector only. Clips play once by themselves, have a replay button, and pause the background music while they play. For a clip, the creator chooses when the answer timer starts: **with the question**, or **when the clip ends** (phones show "Watch the big screen" until then). If the clip can't autoplay, the host can press **Open answers**. |
| Answer media | Each answer can have a picture (images only), shown on the projector only; phones keep the plain color/shape buttons. With a picture, the answer's text is optional. |
| Scoring | Correct answers get 1000 points if given instantly, falling linearly to 500 at the time limit. Wrong or no answer = 0. |
| Streaks | On by default; the host can switch them off in the lobby (not once the game has started). From the 2nd correct answer in a row, each correct answer earns a bonus: +50, +100, … up to +250. A wrong or missing answer resets the streak; questions a player couldn't take part in (joined late, eliminated) don't count. The leaderboard shows 🔥 and the streak from 2 in a row; phones show the streak and bonus at the reveal. The bonus is part of the player's points, so it also counts for teams and Battle Royale. |
| Moderation | The host can rename or remove any player: by clicking a name in the lobby, from the **Players** pop-up (available all game), or in the Teams pop-up/window's List tab. Names stay unique. A renamed player's phone shows "The host renamed you to …". Removing asks for confirmation; the player disappears from the room and the leaderboard, their phone returns to the join page with "The host removed you from the game.", and they may join again as a new player with 0 points. |
| Flow | Lobby → [segment title screen] → question → (timer ends or everyone answered) → reveal → leaderboard (unless the segment shows it only at its end) → host clicks Next → … → final podium. |
| Fixing answers | On the answer screen the host can press **✎ Fix answer** when the crowd disagrees: tick every answer that should count (accept another one too, or swap the right one), or **void** the question. Scores, speed points, streaks and phones update at once; a voided question gives nobody anything, leaves streaks as they were and goes straight to the next question (no leaderboard or elimination after it). Only this game changes, not the saved quiz. **Undo fix** works until Next. |
| Jumping | Between questions (lobby, segment title screen, answer screen, leaderboard, elimination) the host can press **⤳ Jump** to go to any question, to a segment (its first question not played yet, through its title screen) or straight to the **final results** (dropping what wasn't played). Questions jumped over come back after the end of the quiz, before the final results. A question already played can be replayed: the points everyone earned on it are taken back first, then it is scored again; afterwards the game goes on with the next question not played yet. In Battle Royale, jumping ahead over an elimination does that elimination first; any other eliminations jumped over are dropped. |
| Names | Unique per room (case-insensitive), and checked by the word filter (see Word filter). |
| Late join | Allowed. A player who joins mid-question scores from the next question. |
| Leaving | Phones have a **Leave** button (with a confirmation). A player who leaves stays on the leaderboard with their points, marked "left", can't rejoin with that session, and their name stays taken in that room. |
| Host disconnects | Phones show a notice while the host's screen is away. The room closes if the host doesn't return within 2 minutes. A phone whose room no longer exists says so instead of showing the old game. |
| Countdown sync | Each device measures its clock offset from the server (shortest of several round trips, rechecked every 30 s), so the projector and phones count down together. |
| Music | Uploaded audio. Quiz-wide slots for the default track, lobby, segment title screen, question, answer reveal, leaderboard, elimination and final results. Each slot loops or plays once. A segment can override its title screen, question, reveal and leaderboard music, plus the elimination after it; a question can override its question, reveal and leaderboard music. Lookup order: question override → segment override → quiz slot → default track. Tracks crossfade (~1 s), and the same track continues across screens without restarting. Plays on the host screen only. |
| Theme | CSS-variable theme (colors, font, answer colors) at quiz level, overridable per segment and per question. The editor's Theme tab offers presets (Classic, Neon night, Chalkboard, Sunny pastel, Festival of lights, Campfire, High contrast, Quiz Vortex); a preset replaces colors, font, background effects, counter, highlight, frame, floor, box shape wrong-answer marks and surfaces (falling pictures are removed, as presets have none) and keeps the lobby greeting, celebration and mascot. **Undo** restores the previous look. |
| Mascot | Optional character on the projector (not on phones), set up in the editor's **Mascot** tab: an idle picture, a corner (above the late-joiner QR code, or the opposite one), a size, and what it does at each moment: lobby, team reveal, segment title screen, question, right, wrong, nobody answered, leaderboard, elimination, final results. A moment has one or more versions (one is picked at random, not the same one twice in a row); a version is any number of picture + speech bubble steps played one after the other. Steps advance by themselves (by text length, or seconds set per step) or when the host presses Space, Enter, Next or clicks the mascot; then the game's Next works only after the last step. After the last step the bubble closes and the idle picture stays. The reveal is "right" when at least the set percentage of everyone who could answer was right (solo: the presenter's own answer); "nobody answered" falls back to "wrong" when empty. Each answer of a question can also have its own lines (in the question's mascot settings): they play instead of the right/wrong reaction when that answer alone got the most votes (solo: when it was picked); a tie plays the usual reaction. The **final results** can have lines by how the game went, played instead of the general ones: a tie for first, a close or runaway win (by a points gap you set; not in Battle Royale), or score ranges ("from X% right", as many as you like). Only the first that applies and has lines plays, in that order; team games go by the team standings. `{winner}` in a final text becomes the winner's name (all names on a tie, "you" in solo). Lobby and final lines can also be set in the **Lobby & final** tab. A host fix that changes the result plays the new reaction, and a voided question leaves the mascot idle. With a video/audio clip the mascot talks after the clip. Segments and questions can show, hide or change the mascot setting by setting and moment by moment; a question can also keep its answers (and timer) closed until the mascot finishes. The screen's content makes room for the picture; the bubble may float over it. The character can also be one **3D model** (`.glb`) per mascot, with an idle animation (picked automatically unless set) and a turn slider; it is fitted to its space by itself. Each step then shows one of the model's animations (looping, or once and back to idle) or a picture. If the host's computer can't show 3D or the file doesn't load, the idle picture is shown instead, or only the bubbles without one. The 3D library (three.js) is downloaded only when a model is shown, files compressed with Draco or Meshopt work, and addresses inside a model file are never followed. With reduced motion the model holds still poses. |
| Editor | WYSIWYG. Tabs: **Questions** (question list on the left: drag or Alt+↑/↓ to reorder, ⚠ marks a question that can't be saved; the real projector screen in the middle, typed into directly, with ✓ for correct answers, 📌 to keep an answer in place, and pictures/clips picked or dropped onto the screen; settings on the right, rarely used ones under **More options**), **Lobby & final** (the greeting is typed onto the lobby screen; celebration settings with a replay button), **Theme**, **Settings** (details, game rules, music, media library, links, delete). A **Projector / Phone** switch shows what players see. On a phone the editor reflows: the screen is drawn at the phone's width with finger-sized buttons, settings open in a sheet from the bottom, tabs move to a bottom bar, and **Projector view** shows the exact 16:9 look. Completely empty questions are left out when saving. Ctrl+S saves. |
| Host controls | The host's buttons fade out after 3 s without mouse, keyboard or touch input and come back on any movement; the mouse pointer hides too. Keyboard shortcuts work all the time. |
| Solo play | Pressing Start with nobody in the room asks whether the presenter wants to play the quiz themself. The answers on the big screen then become buttons; the timer and speed points stay. The room is closed to others, teams and Battle Royale eliminations are off, and the leaderboard screens are skipped. After each segment (the last one too) a results screen shows how many were right, each of its questions with the right answers and the presenter's pick, and what's up next. The final screen lists every question with the right answers and the presenter's pick instead of the podium. |
| Try a question | **🎮 Try this question** above the editor's stage plays the open question solo, over the editor, as it is at that moment (saving isn't needed; only this question has to be complete). It skips the segment's title screen, shuffles answers like a real game and stops at the answer: play again or go back to the editor. The **▾** beside it adds 9 CPU players, to see the vote counts and the mascot's reactions: all or none pick your answer, all or most (7 of 9) right or wrong, random, a tie between two answers, or no CPU answers. They answer when you do; the first two stay silent if you don't answer. A demo isn't saved, reported or counted in the limit on games at once; each editor window runs one at a time. |
| Phone between questions | At the reveal and leaderboard, phones show the points gained (counting up), the streak, the player's place ("#4 of 23") and the gap to the nearest player ahead ("120 pts behind Ada"), or the lead when first. A phone gives a short buzz when an answer is accepted (Android; iPhones don't support it). |
| Surfaces | **Glass and shading** (raised boxes, glass pills and controls, a gradient on the answer buttons on screen and phones) or **Flat**, per quiz, segment or question. New quizzes and the Classic, Neon night, Sunny pastel, Festival of lights and Campfire presets use glass; Chalkboard, High contrast and Quiz Vortex are flat. Quizzes saved before the setting stay flat. |
| Design language | Material as the base (type, corner and shadow scales, floating labels); glass only on controls and floating layers, solid with reduced transparency; a faint pointer light on menus, tabs and lists only, never during a game. A glass top bar (a bottom bar on phones) holds Join, Host, My quizzes and, when signed in, Reports. The editor’s tabs are a side rail (a bottom bar on phones); the host’s buttons float in a dock at the bottom of the game screen; player phones keep their layout. Reports are grouped by quiz, with a summary column beside a report on wide screens; the theme controls are in collapsible groups; Settings has a section menu. |
| Question screen set | Optional TV frame and wooden stage floor (question and reveal only), square double-bordered boxes, and wrong answers marked with one X per pick (up to 3, then the number). Set in the Theme tab, per quiz, segment or question. |
| Transitions | Preset picker: none, fade, slide-left, slide-up, zoom, flip. Quiz default, overridable per segment and per question. |

### Battle Royale mode (optional, per quiz)

| Topic | Rule |
| --- | --- |
| Where eliminations happen | After a segment that carries an elimination rule (never after the game's last question). A quiz whose segments have no eliminations can use **automatic eliminations** instead: N eliminations spread evenly over the questions (12 questions, 3 eliminations → after questions 3, 6 and 9), either with **a rule for each**, or **aiming for N finalists**: each cut shrinks the field by the same ratio so about N players reach the last part, always cutting at least one player while two or more remain. Quizzes made before segments existed are read as segments "Round 1, Round 2, …, Final round" (no title screens), so they play as before. |
| Rules | Bottom X% of remaining players (rounded down), players with a **total** score under N, or the bottom N players. |
| Ties | Ties at the cutoff go to the faster player (lower total time on correct answers). Players still exactly tied all survive. |
| Wipeout guard | A rule never eliminates everyone: the top player (and anyone exactly tied with them) survives. |
| Flow | … → leaderboard (shows the upcoming rule) → elimination screen (who is out, how many remain) → next question. |
| Eliminated players | Spectate only: their phone shows their place and they can no longer answer. |
| Ending | When one survivor remains, or when all questions are played, whichever comes first. |
| Late join | Allowed at any time, same as classic. |
| Ranking | Survivors first (score, then speed). Eliminated players below them, with later eliminations ranked higher. |

### Teams (optional, set by the host during a live game)

| Topic | Rule |
| --- | --- |
| Setup | The host opens the **Teams** pop-up at any time before the final results. Teams are made by **number of teams** (2–50) or **people per team** (2–100). With people per team, enough teams are opened to fit the players already in the room. |
| Who places players | The host chooses: **Shuffle** (random, even split), **Place by hand** (the host places everyone), or **Players choose** (each player picks once on their phone and can't change it afterwards). The host can always move anyone. |
| Moving players | The pop-up has two tabs for this: **Drag & drop** (team columns; drag a name, or tap a name and then tap a team) and **List** (a team picker beside each player). |
| Names | Default style chosen by the host: colors (Red, Blue, …) or numbers (Team 1, Team 2, …). Any team can be renamed. |
| Size cap | With people per team, a team at its size is shown as full when players choose. The host may still go over the size. |
| Late join | A player who joins after teams exist goes into the smallest team. If every team is full (people per team), a new team opens. |
| Unassigned | Anyone still without a team when a question starts is placed into the smallest team. |
| Team score | The **average** of all members' points, eliminated Battle Royale members included. Teams with equal averages share a rank. |
| Changes | The host can move players, rename teams, re-create teams or turn teams off at any time. Team scores follow the players, because points belong to players. |
| Display | The leaderboard and final results show team standings first, then the individual ranking. Phones show the player's team, and the team's place during reveals and at the end. |
| Battle Royale | Players are still eliminated one by one; teams just shrink. |
| Hidden teams | An option in Setup, available only in the lobby and not with "Players choose". Hidden teams are set up in a **separate Teams window** (a pop-out the host can drag to a second monitor). The projector pop-up only points to that window. Until Start, the projector lobby shows a plain player list with no hint of teams, and phones show no team. Late joiners are still placed in the smallest team, silently. **Start** fills any unassigned players and shows a **team reveal** screen (projector: team columns; phones: "Your team is…"), with the lobby music. **Next** then starts question 1. |

### Languages

| Rule | Behaviour |
|---|---|
| Languages | English, Hebrew (right to left) and French, for players' phones, the host's screens, home, the editor and reports. The legal pages, the accessibility statement and the admin page are English only. |
| Choosing | The browser's language at first, then a language menu (top bar, and the phone's join screen). The choice is kept on that device. |
| In a game | Every screen shows its own language: the host's projector and each phone can differ. |
| Quiz text | Never translated. Each piece of quiz text is shown in the direction it was written in (`dir="auto"`). |
| Default team names | Teams the host hasn't renamed ("Red", "Team 2") show in each screen's language; renamed teams show as typed. |
| Server messages | The server sends a message code with parameters (`shared/messages.ts`); each screen shows it in its own language. |
| Code | `client/src/i18n/`: `en.ts` is the source; `he.ts` and `fr.ts` must have every key (checked by TypeScript). |

### Accessibility

Target: WCAG 2.2 AA. The statement is at `/accessibility`.

| Rule | Behaviour |
|---|---|
| Keyboard | Everything works with a keyboard, with a visible focus ring. Dialogs keep focus inside, close with Escape and give focus back. A "Skip to content" link starts each page. |
| Screen readers | Phones announce each new screen, 10 and 5 seconds left, the result, score and rank. The host screen announces phase changes. |
| Phone display ("Aa") | Bigger text (two steps), a readable font (Atkinson Hyperlegible, self-hosted) and **Show questions on my phone** (off by default): the question and answer words on the phone. Kept on the device. |
| Motion | With the system's reduced-motion setting, animations, transitions, falling pictures and typing effects stop. |
| Colors | Answer text is a lighter or darker shade of its answer's own color, just enough for 4.5:1 contrast. All answers share one polarity (light or dark text, whichever most answer colors prefer), and the Theme panel names any answer color that can't reach 4.5:1 that way. Authors can pick another text color per answer (the "Aa" chip beside each answer color) from a gradient that offers only colors on that side reaching 4.5:1; if the answer color changes later, the pick is moved toward white or black until it reads. The Theme panel also warns when other theme colors are below AA contrast (4.5:1 text, 3:1 accent). Answers are also told apart by letter and shape. |


Requires Node 20+ and PostgreSQL. Redis is optional in development (without `REDIS_URL`, live games end when the
server restarts); on Windows use Memurai, or Redis in WSL (`sudo apt install redis-server`).

1. Create a database and user, e.g. in `psql` as the postgres superuser:
   ```sql
   CREATE USER audquiz WITH PASSWORD 'choose-a-password';
   CREATE DATABASE audquiz OWNER audquiz;
   ```
2. Copy `.env.example` to `.env` in the project root and set `DATABASE_URL`. For signing in, create a GitHub OAuth App
   (callback `http://localhost:5173/api/auth/github/callback` for development) and set `GITHUB_CLIENT_ID`,
   `GITHUB_CLIENT_SECRET` and `ADMIN_EMAIL`.
3. Install and prepare:
   ```
   npm install
   npm run db:generate -w server
   npm run db:deploy
   ```

## Run

- Development: `npm run dev`. The client is at http://localhost:5173 (also reachable from phones on your LAN at your PC's IP), and the API/websocket is on `PORT` (default 3000).
- Tests: `npm test` (no database needed) and `npm run typecheck`.
- Production: `npm run build`, then `npm start`. One port serves everything at http://localhost:3000.

## Deploying to a VPS

See [DEPLOY.md](DEPLOY.md): clone the repository on the server and run `./deploy.sh`, which sets up and later updates
everything (Node, database, service, nginx and HTTPS). Back up the database and the `UPLOAD_DIR` folder.
