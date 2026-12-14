import { useT } from "../i18n";
import { contrastRatio, type Theme } from "../../../shared/types";

export { contrastRatio };

/** WCAG AA: 4.5:1 for body text; 3:1 for large text (answers, timer) and shapes. */
const TEXT = 4.5;
const LARGE = 3;

/** The theme's color pairs that fall short of WCAG AA. */
export function contrastProblems(theme: Theme, labels: ReturnType<typeof useT>["editor"]["contrast"]) {
  const pairs: { what: string; fg: string; bg: string; need: number }[] = [
    { what: labels.textOnBackground, fg: theme.text, bg: theme.background, need: TEXT },
    { what: labels.textOnPanels, fg: theme.text, bg: theme.surface, need: TEXT },
    { what: labels.accentOnBackground, fg: theme.accent, bg: theme.background, need: LARGE },
    // Answer text needs no check: it is a shade of each answer color picked to reach 4.5:1.
  ];
  return pairs
    .map((p) => ({ ...p, ratio: contrastRatio(p.fg, p.bg) }))
    .filter((p) => p.ratio < p.need);
}

/** A warning in the Theme panel when colors are hard to read. Nothing when they're fine. */
export function ContrastWarnings({ theme }: { theme: Theme }) {
  const c = useT().editor.contrast;
  const problems = contrastProblems(theme, c);
  if (!problems.length) return null;
  return (
    <div className="contrast-warn" role="status">
      <strong>⚠ {c.title}</strong>
      <p className="muted hint">{c.intro}</p>
      <ul>
        {problems.map((p) => (
          <li key={p.what}>
            <span className="contrast-swatch" style={{ background: p.bg, color: p.fg }} aria-hidden="true">Aa</span>{" "}
            {c.pair(p.what, p.ratio.toFixed(1), String(p.need))}
          </li>
        ))}
      </ul>
    </div>
  );
}
