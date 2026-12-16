// The quiet "reveal" light (design language): inside a [data-reveal] group, each direct child
// learns where the pointer is relative to itself; styles.css draws a faint light on its border.
// Mouse and pen only; the CSS also turns it off with reduced motion.
export function startReveal() {
  let frame = 0;
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch" || frame) return;
      const group = (e.target as Element).closest?.("[data-reveal]");
      if (!group) return;
      const { clientX, clientY } = e;
      frame = requestAnimationFrame(() => {
        frame = 0;
        for (const el of group.children as Iterable<HTMLElement>) {
          const r = el.getBoundingClientRect();
          el.style.setProperty("--rx", `${clientX - r.left}px`);
          el.style.setProperty("--ry", `${clientY - r.top}px`);
        }
      });
    },
    { passive: true },
  );
}
