import { useEffect, useRef, useState } from "react";
import type { Model3d } from "./model3d";

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** An animated 3D model filling its (square) parent. `onFail`: it can't be shown on this computer. */
export default function MascotModel({ url, animation = null, idle = null, once = false, turn = 0, playKey = "", hidden = false, onFail }: {
  url: string;
  /** Name of the animation to play; null = the idle one. */
  animation?: string | null;
  /** Name of the idle animation; null = picked automatically. */
  idle?: string | null;
  /** Plays through once, then goes back to idle. */
  once?: boolean;
  /** Degrees; mirrored in right-to-left layouts. */
  turn?: number;
  /** A new key starts a play-once animation again. */
  playKey?: string;
  hidden?: boolean;
  onFail?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  const [model, setModel] = useState<Model3d | null>(null);

  useEffect(() => {
    let live = true;
    let made: Model3d | null = null;
    // A canvas can't be used again after its 3D context is released, so each load gets its own.
    const canvas = document.createElement("canvas");
    box.current!.append(canvas);
    const failed = () => live && fail.current?.();
    import("./model3d")
      .then((m) => (live ? m.showModel(canvas, url, { still: prefersReducedMotion(), onLost: failed }) : null))
      .then((m) => {
        if (!m) return;
        if (!live) return m.dispose();
        made = m;
        setModel(m);
      })
      .catch((e) => {
        console.warn("Could not show the 3D model", e);
        failed();
      });
    return () => {
      live = false;
      setModel(null);
      made?.dispose();
      canvas.remove();
    };
  }, [url]);

  useEffect(() => {
    if (!model) return;
    try {
      model.play(animation, idle, once);
    } catch (e) {
      console.warn("Could not show the 3D model", e);
      fail.current?.();
    }
  }, [model, animation, idle, once, playKey]);
  // Right-to-left layouts mirror the corner, so the turn too: it keeps facing the answers.
  useEffect(() => model?.turn(getComputedStyle(box.current!).direction === "rtl" ? -turn : turn), [model, turn]);
  useEffect(() => model?.show(!hidden), [model, hidden]);

  return <div ref={box} className="aq-model" style={hidden ? { visibility: "hidden" } : undefined} />;
}
