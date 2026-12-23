import { useEffect, useLayoutEffect, useRef } from "react";

/** The smallest a question's screen gets; past that it scrolls. */
export const MIN_FIT = 0.6;
/** Narrower screens (a phone used as the host) scroll instead: shrunk text would be too small there. */
const MIN_WIDTH = 700;
const STEPS = 6;

/**
 * Scales `box` (everything on the question's screen) so it fits inside `body` without scrolling, and
 * returns the scale. The whole screen shrinks together: the question stays bigger than its answers.
 * `max` caps the scale, so a screen that only changes in place never grows again.
 */
export function fitBox(box: HTMLElement, body: HTMLElement, max = 1): { scale: number; fits: boolean } {
  const fitsAt = (scale: number) => {
    box.style.setProperty("zoom", String(scale));
    return body.scrollHeight <= body.clientHeight + 1;
  };
  // Without a scrollbar while measuring: it would take width, and a rounded-off pixel would leave one showing.
  body.style.overflowY = "hidden";
  if (fitsAt(max)) return { scale: max, fits: true };
  const scrollAt = (scale: number) => {
    box.style.setProperty("zoom", String(scale));
    body.style.overflowY = "";
    return { scale, fits: false };
  };
  if (body.clientWidth < MIN_WIDTH) return scrollAt(1);
  if (!fitsAt(MIN_FIT)) return scrollAt(MIN_FIT);
  let low = MIN_FIT, high = max;
  for (let i = 0; i < STEPS; i++) {
    const mid = (low + high) / 2;
    if (fitsAt(mid)) low = mid;
    else high = mid;
  }
  fitsAt(low);
  return { scale: low, fits: true };
}

/** Holds a question's screen inside the stage body and shrinks it to fit. `phase` = what it shows now (question, reveal). */
export default function FitScreen({ phase, children }: { phase: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const scale = useRef(1);
  const fit = (max: number) => {
    const el = box.current;
    if (el?.parentElement) scale.current = fitBox(el, el.parentElement, max).scale;
  };
  // The reveal happens on the same screen: it may shrink a little more, but its text never jumps up in size.
  useLayoutEffect(() => fit(scale.current), [phase]);
  useEffect(() => {
    const el = box.current!;
    const body = el.parentElement!;
    const again = () => fit(1);
    const ro = new ResizeObserver(again);
    ro.observe(body);
    // Pictures and fonts take their real size only once loaded.
    el.addEventListener("load", again, true);
    el.addEventListener("loadedmetadata", again, true);
    document.fonts?.addEventListener("loadingdone", again);
    return () => {
      ro.disconnect();
      body.style.overflowY = "";
      el.removeEventListener("load", again, true);
      el.removeEventListener("loadedmetadata", again, true);
      document.fonts?.removeEventListener("loadingdone", again);
    };
  }, []);
  return <div ref={box} className="question-fit">{children}</div>;
}
