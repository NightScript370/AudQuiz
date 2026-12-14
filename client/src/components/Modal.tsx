// An accessible dialog: focus moves into it (to an autoFocus element, else the first control),
// Tab stays inside, Escape or a click outside closes it, and focus returns where it was.
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Modal({
  onClose,
  labelledBy,
  label,
  className = "",
  children,
}: {
  onClose: () => void;
  /** id of the dialog's heading (or give `label`). */
  labelledBy?: string;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  useFocusTrap(box, onClose);
  useCloseAnimation(backdrop);

  // Rendered at the page root: the game screen is a size container, which would otherwise
  // pin this fixed overlay to the screen's own box (off-view on a phone) instead of the window.
  return createPortal(
    <div ref={backdrop} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** How long the closing fade lasts (matches .closing in styles.css). */
const CLOSE_MS = 200;

/**
 * Fades a dialog out however it was closed: as it leaves the page, an inert copy stays
 * behind just long enough to play the closing animation.
 */
function useCloseAnimation(node: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = node.current;
    return () => {
      if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const ghost = el.cloneNode(true) as HTMLElement;
      ghost.classList.add("closing");
      ghost.setAttribute("aria-hidden", "true");
      ghost.inert = true;
      document.body.appendChild(ghost);
      setTimeout(() => ghost.remove(), CLOSE_MS);
    };
  }, []);
}

/** While mounted: focus moves into `box`, Tab stays inside, Escape calls onClose, and focus returns afterwards. */
export function useFocusTrap(box: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = box.current!;
    if (!el.contains(document.activeElement)) {
      (el.querySelector<HTMLElement>("[autofocus]") ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) return e.preventDefault();
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      // Back to whatever had focus before, if it's still on the page.
      if (before && document.contains(before)) before.focus();
    };
  }, []);
}
