import { contrastRatio, type Theme } from "../../../shared/types";

/** How dark the corners get. A light background gets a lighter touch, so it doesn't look smudged. */
const STRENGTH = { subtle: 0.5, strong: 0.85 } as const;
const LIGHT_FACTOR = 0.55;

/**
 * Darker edges on the projector screen. It sits with the background effects, under everything on the
 * stage, and is a deep shade of the theme's own background (not plain black).
 */
export default function Vignette({ theme }: { theme: Theme }) {
  const kind = theme.vignette;
  if (!kind || kind === "off") return null;
  const light = contrastRatio(theme.background, "#000000") > contrastRatio(theme.background, "#ffffff");
  const alpha = STRENGTH[kind] * (light ? LIGHT_FACTOR : 1);
  return (
    <div
      className="aq-vignette"
      aria-hidden="true"
      style={{ "--aq-vignette-alpha": `${Math.round(alpha * 100)}%` } as React.CSSProperties}
    />
  );
}
