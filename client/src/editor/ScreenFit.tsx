// Which screens a question fits on at full size. A hidden copy of the projector screen is laid out at
// each size and measured, so the answer is what a game would really show.
import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { fitBox, MIN_FIT } from "../components/FitScreen";
import QuestionStage from "../components/QuestionStage";
import { StageSet, themeClasses } from "../components/StageSet";
import { useUploadedFont } from "../components/ThemeExtras";
import { mascotRoom, useMascotPlayer } from "../components/Mascot";
import { themeStyle } from "../lib";
import { useT } from "../i18n";
import { plainText } from "../../../shared/richText";
import { mediaKindOf, mergeTheme, segmentTheme, type MediaInfo, type QuizInput, type Theme } from "../../../shared/types";
import { segmentOf } from "./segments";

/** Browser sizes in CSS pixels: a display's resolution divided by its scaling. Largest first within a shape. */
export const SCREENS = [
  { w: 2560, h: 1440, shape: "16:9", display: "1440p", scaling: 100 },
  { w: 1920, h: 1080, shape: "16:9", display: "1080p", scaling: 100 },
  { w: 1536, h: 864, shape: "16:9", display: "1080p", scaling: 125 },
  { w: 1280, h: 720, shape: "16:9", display: "1080p", scaling: 150 },
  { w: 1280, h: 590, shape: "16:9", display: "1080p", scaling: 150, windowed: true },
  { w: 1280, h: 800, shape: "16:10", display: "1280×800", scaling: 100 },
  { w: 1024, h: 768, shape: "4:3", display: "1024×768", scaling: 100 },
] as const;
/** The screen warnings are about: a 1080p laptop at its usual 150% scaling, full screen. */
const TYPICAL = SCREENS.findIndex((s) => s.w === 1280 && s.h === 720);

export interface Fit { scale: number; fits: boolean }

const NO_SCRIPT: never[] = [];
const PAUSE_MS = 250;
/** Checking the whole quiz hands the browser back this often, so the editor stays usable. */
const BATCH_MS = 30;

/** The question as a group game shows it (the counter beside it and the corner QR take room, so solo play has more). */
function Probe({ draft, index, media, box }: { draft: QuizInput; index: number; media: MediaInfo[]; box: React.RefObject<HTMLDivElement | null> }) {
  const t = useT();
  const q = draft.questions[index];
  const seg = draft.segments[segmentOf(draft.segments, index)];
  const theme: Theme = mergeTheme(segmentTheme(draft, seg), q.theme);
  useUploadedFont(theme.fontMediaId);
  const room = mascotRoom(useMascotPlayer(theme.mascot, NO_SCRIPT, "fit"));
  const file = media.find((m) => m.id === q.mediaId);
  const kind = file && mediaKindOf(file.mimeType);
  const urlOf = (id: string | null) => media.find((m) => m.id === id)?.url ?? null;
  return createPortal(
    <div ref={box} className="fit-probe" aria-hidden="true" inert>
      <div className={`stage ${themeClasses(theme)}`} style={themeStyle(theme)}>
        <div className="stage-bar"><span className="pill">{draft.title || "x"}</span></div>
        <StageSet theme={theme} on>
          <div className={`stage-body has-corner ${room.className}`} style={room.style}>
            <div className="question-fit">
              <QuestionStage
                text={q.text}
                options={q.options.map((o) => ({ ...o, mediaUrl: urlOf(o.mediaId) }))}
                selectAll={q.selectAll}
                secondsLeft={q.timeLimitSec}
                totalSeconds={q.timeLimitSec}
                typed
                sideInfo={<div className="side-pill"><strong>88 / 88</strong> {t.host.answered}</div>}
                // Clips report their size late and never pass 30% of the height: a box of that size stands in for them.
                media={!file || !kind ? null : (
                  <div className="question-media">
                    {kind === "image" ? <img src={file.url} alt="" /> : kind === "video" ? <div className="fit-clip" /> : <div className="audio-clip">🔊</div>}
                  </div>
                )}
              />
            </div>
          </div>
        </StageSet>
        <div className="host-controls host-dock"><button className="primary">x</button></div>
      </div>
    </div>,
    document.body,
  );
}

async function measure(probe: HTMLDivElement, screens: readonly number[]): Promise<Fit[]> {
  await Promise.all([...probe.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
  await document.fonts?.ready;
  const stage = probe.firstElementChild as HTMLElement;
  const body = stage.querySelector<HTMLElement>(".stage-body")!;
  const box = stage.querySelector<HTMLElement>(".question-fit")!;
  return screens.map((k) => {
    stage.style.width = `${SCREENS[k].w}px`;
    stage.style.height = `${SCREENS[k].h}px`;
    return fitBox(box, body);
  });
}

const percent = (f: Fit) => Math.floor(f.scale * 100);

/** Under the stage: from which screen the open question starts to shrink, with every size in a table. */
export function QuestionFit({ draft, index, media }: { draft: QuizInput; index: number; media: MediaInfo[] }) {
  const s = useT().editor.fit;
  const box = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState<Fit[] | null>(null);
  useEffect(() => {
    let live = true;
    const id = setTimeout(async () => {
      if (!box.current) return;
      const all = await measure(box.current, SCREENS.map((_, i) => i));
      if (live) setFits(all);
    }, PAUSE_MS);
    return () => { live = false; clearTimeout(id); };
  }, [draft, index, media]);

  const shrinks = (f: Fit) => f.scale < 1 || !f.fits;
  /** The largest 16:9 full screen it no longer fits at full size. */
  const first = fits ? SCREENS.findIndex((x, i) => x.shape === "16:9" && shrinks(fits[i])) : -1;
  const any = !!fits?.some(shrinks);
  const tooLong = !!fits && !fits[TYPICAL].fits;
  return (
    <>
      <Probe draft={draft} index={index} media={media} box={box} />
      {any && (
        <details className={`fit-note ${tooLong ? "warn" : ""}`}>
          <summary>
            {tooLong ? `⚠ ${s.tooLong}` : first >= 0 ? s.startsAt(SCREENS[first]) : s.otherShapes}
          </summary>
          <table>
            <thead><tr><th>{s.shape}</th><th>{s.display}</th><th>{s.page}</th><th>{s.size}</th></tr></thead>
            <tbody>
              {SCREENS.map((x, i) => (
                <tr key={i}>
                  <td dir="ltr">{x.shape}</td>
                  <td>{s.screen(x)}</td>
                  <td dir="ltr">{x.w}×{x.h}</td>
                  <td>{fits![i].fits ? `${percent(fits![i])}%` : s.scrolls}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted hint">{s.help}</p>
        </details>
      )}
    </>
  );
}

/** Theme tab: checks every question on the typical screen, when asked. */
export function QuizFit({ draft, media, onOpen }: { draft: QuizInput; media: MediaInfo[]; onOpen: (index: number) => void }) {
  const t = useT();
  const s = t.editor.fit;
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const [found, setFound] = useState<{ index: number; fit: Fit }[] | null>(null);
  const run = useRef(0);
  // A changed quiz makes the result (or a check still going) out of date.
  useEffect(() => { run.current++; setAt(null); setFound(null); }, [draft, media]);
  useEffect(() => () => void run.current++, []);

  const check = async () => {
    const n = ++run.current;
    const out: { index: number; fit: Fit }[] = [];
    let since = performance.now();
    setFound(null);
    for (let i = 0; i < draft.questions.length; i++) {
      flushSync(() => setAt(i));
      const [fit] = await measure(box.current!, [TYPICAL]);
      if (run.current !== n) return;
      if (fit.scale < 1 || !fit.fits) out.push({ index: i, fit });
      if (performance.now() - since > BATCH_MS) {
        await new Promise((r) => setTimeout(r));
        if (run.current !== n) return;
        since = performance.now();
      }
    }
    setAt(null);
    setFound(out.sort((a, b) => Number(a.fit.fits) - Number(b.fit.fits) || a.fit.scale - b.fit.scale));
  };
  return (
    <div className="stack">
      {at !== null && <Probe draft={draft} index={at} media={media} box={box} />}
      <div className="row">
        <button onClick={check} disabled={at !== null}>{at === null ? s.checkAll : s.checking(at + 1, draft.questions.length)}</button>
      </div>
      {found && <p role="status">{s.result(draft.questions.length, found.length, found.filter((f) => !f.fit.fits).length)}</p>}
      {!!found?.length && (
        <ul className="fit-list">
          {found.map(({ index, fit }) => (
            <li key={index}>
              <button onClick={() => onOpen(index)}>
                <strong>{index + 1}</strong>
                <span className="fit-text" dir="auto">{plainText(draft.questions[index].text)}</span>
                <span>{fit.fits ? `${percent(fit)}%` : `⚠ ${s.scrolls}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted hint">{s.checkHint(Math.round(MIN_FIT * 100))}</p>
    </div>
  );
}
