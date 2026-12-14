// One line of text that scrolls back and forth when it's wider than its box
// (with reduced motion, it's cut off with an ellipsis instead).
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

/** Scrolling speed, in pixels per second. */
const SPEED = 40;

export default function Marquee({ text, className }: { text: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    const measure = () => {
      if (!box.current || !inner.current) return;
      const style = getComputedStyle(box.current);
      const room = box.current.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const over = Math.max(0, Math.ceil(inner.current.scrollWidth - room));
      // Right-to-left text overflows on the left, so it scrolls the other way.
      setShift(style.direction === "rtl" ? over : -over);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [text]);

  const style = shift
    ? ({ "--marquee-shift": `${shift}px`, "--marquee-time": `${Math.max(4, Math.abs(shift) / SPEED + 2)}s` } as CSSProperties)
    : undefined;
  return (
    <span ref={box} className={`marquee ${shift ? "scrolling" : ""} ${className ?? ""}`} dir="auto" title={shift ? text : undefined} style={style}>
      <span ref={inner}>{text}</span>
    </span>
  );
}
