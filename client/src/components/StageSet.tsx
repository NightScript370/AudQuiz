import type { CSSProperties, ReactNode } from "react";
import { answerTextSide, type Floor, type Theme } from "../../../shared/types";

/** The stage's theme-driven classes: reveal highlight, box shape and surfaces. */
export function themeClasses(theme: Theme): string {
  return `reveal-${theme.reveal?.kind ?? "outline"} ${theme.boxes === "double" ? "boxes-double" : ""} ${theme.surfaces === "glass" ? `surfaces-glass answers-${answerTextSide(theme.optionColors)}` : ""}`;
}

/**
 * The set around a question screen (a TV with antennae), drawn around `children`. The wrapper is
 * there with or without a frame, so switching screens never remounts the screen inside it.
 */
export function StageSet({ theme, on, children }: { theme: Theme; on: boolean; children: ReactNode }) {
  const frame = on && theme.frame?.kind === "tv" ? theme.frame : null;
  return (
    <div className={`aq-set ${frame ? "aq-tv" : ""}`} style={frame ? ({ "--aq-frame": frame.color } as CSSProperties) : undefined}>
      {frame && <span className="aq-antennae" aria-hidden="true" />}
      {children}
    </div>
  );
}

export function StageFloor({ floor }: { floor: Floor | null | undefined }) {
  if (floor?.kind !== "stage") return null;
  return <div className="aq-floor" aria-hidden="true" style={{ "--aq-floor": floor.color } as CSSProperties} />;
}
