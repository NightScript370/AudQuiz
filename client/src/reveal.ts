// The quiet "reveal" light (design language): the element under the pointer learns where the
// pointer is relative to itself; styles.css draws a faint light on its border.
// In a [data-reveal] group every direct child learns it, so the light spills to neighbours;
// a lone button or field gets data-lit and lights on its own.
// Mouse and pen only; off during a live game; the CSS also turns it off with reduced motion.
import { useEffect } from "react";

const LONE = "button, .btn, summary, label.field";
/** Quiz-themed screens and answer buttons keep their own look. */
const OWN_LOOK = ".stage, .phone-frame, .landing-demo, .answer, .phone-btn";

let liveGames = 0;

/** While `on`, a game is being played on this page: no reveal light. */
export function useLiveGame(on: boolean) {
  useEffect(() => {
    if (!on) return;
    liveGames++;
    return () => {
      liveGames--;
    };
  }, [on]);
}

export function startReveal() {
  let frame = 0;
  let lone: HTMLElement | null = null;
  const place = (el: HTMLElement, x: number, y: number) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty("--rx", `${x - r.left}px`);
    el.style.setProperty("--ry", `${y - r.top}px`);
  };
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch" || frame) return;
      const target = e.target as Element;
      const group = liveGames ? null : target.closest?.("[data-reveal]");
      let single = liveGames || group ? null : (target.closest?.<HTMLElement>(LONE) ?? null);
      if (single?.matches(":disabled") || single?.closest(OWN_LOOK)) single = null;
      if (single !== lone) {
        lone?.removeAttribute("data-lit");
        single?.setAttribute("data-lit", "");
        lone = single;
      }
      if (!group && !single) return;
      const { clientX, clientY } = e;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (group) for (const el of group.children) place(el as HTMLElement, clientX, clientY);
        else if (single) place(single, clientX, clientY);
      });
    },
    { passive: true },
  );
}
