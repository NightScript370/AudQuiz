// The quiet "reveal" light (design language), as in Fluent: borders near the pointer catch a
// faint light, whether or not the pointer is over them. Each control within reach is marked
// data-lit and told where the pointer is relative to itself; styles.css draws the light.
// Buttons and fields take part on their own; other items (list rows, …) through a [data-reveal] group.
// Mouse and pen only; off during a live game; the CSS also turns it off with reduced motion.
import { useEffect } from "react";

const TARGETS = "button, .btn, summary, label.field, [data-reveal] > *";
/** Quiz-themed screens and answer buttons keep their own look. */
const OWN_LOOK = ".stage, .phone-frame, .landing-demo, .answer, .phone-btn";
/** While one of these is open, only what's inside it can be reached. */
const COVERS = ".modal-backdrop:not(.closing), .sheet-backdrop, .peek";
/** The light's radius; matches the gradient in styles.css. */
const REACH = 80;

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
  let x = 0;
  let y = 0;
  let lit = new Set<HTMLElement>();

  const dim = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const el of lit) el.removeAttribute("data-lit");
    lit = new Set();
  };

  const draw = () => {
    frame = 0;
    const covers = document.querySelectorAll(COVERS);
    const root: ParentNode = covers[covers.length - 1] ?? document;
    // Read every position first, then write, so the page is laid out once.
    const near: [HTMLElement, DOMRect][] = [];
    for (const el of liveGames ? [] : root.querySelectorAll<HTMLElement>(TARGETS)) {
      if (el.matches(":disabled") || el.closest(OWN_LOOK)) continue;
      // A button inside a lit row lights with the row, not twice.
      if (el.parentElement?.closest("[data-reveal] > *")) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      if (dx * dx + dy * dy < REACH * REACH) near.push([el, r]);
    }
    const next = new Set(near.map(([el]) => el));
    for (const el of lit) if (!next.has(el)) el.removeAttribute("data-lit");
    for (const [el, r] of near) {
      el.style.setProperty("--rx", `${x - r.left}px`);
      el.style.setProperty("--ry", `${y - r.top}px`);
      el.setAttribute("data-lit", "");
    }
    lit = next;
  };

  const passive = { passive: true } as const;
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      x = e.clientX;
      y = e.clientY;
      frame ||= requestAnimationFrame(draw);
    },
    passive,
  );
  // Gone from the window, or the page moved under the pointer: the light goes too.
  document.addEventListener("pointerout", (e) => { if (!e.relatedTarget) dim(); }, passive);
  document.addEventListener("scroll", () => { if (lit.size) frame ||= requestAnimationFrame(draw); }, { capture: true, passive: true });
}
