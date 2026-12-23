import { DEFAULT_THEME, type PresetTheme, type Theme } from "../../../shared/types";

/**
 * Ready-made looks. Picking one replaces the colors, font, background effects, question
 * counter and answer highlight; the vignette, lobby greeting, final celebration and mascot stay. Presets
 * carry no pictures, so falling pictures are removed (add your own again afterwards).
 */
export type PresetName = "classic" | "neon" | "chalkboard" | "pastel" | "festival" | "campfire" | "highContrast" | "quizVortex" | "codeEditor";

export interface ThemePreset {
  /** Key of its translated name (editor.presets). */
  name: PresetName;
  theme: PresetTheme;
}

export const CODE_FONT = "'JetBrains Mono', ui-monospace, monospace";

export const THEME_PRESETS: ThemePreset[] = [
  {
    name: "classic",
    theme: { ...DEFAULT_THEME, surfaces: "glass", fontMediaId: null, backdrop: null, progress: null, reveal: null },
  },
  {
    name: "neon",
    theme: {
      surfaces: "glass",
      background: "#05010f", surface: "#1a0b3b", text: "#f5f3ff", accent: "#22d3ee",
      fontFamily: "'Trebuchet MS', sans-serif", fontMediaId: null,
      optionColors: ["#ec4899", "#8b5cf6", "#06b6d4", "#84cc16", "#f97316", "#eab308"],
      backdrop: { pattern: { kind: "dots", mediaId: null, size: 48, speed: 12, direction: "up", color: "#a855f7", opacity: 0.18 }, falling: null },
      progress: { kind: "bar", count: 8, helper: true, color: "#22d3ee", baseColor: "#312e81" },
      reveal: { kind: "glow", color: "#22d3ee" },
    },
  },
  {
    name: "chalkboard",
    theme: {
      surfaces: "flat",
      background: "#1f3b2d", surface: "#2c4f3d", text: "#f8fafc", accent: "#fde68a",
      fontFamily: "'Courier New', monospace", fontMediaId: null,
      optionColors: ["#b45309", "#1d4ed8", "#7e22ce", "#be123c", "#0f766e", "#4d7c0f"],
      backdrop: { pattern: { kind: "squares", mediaId: null, size: 120, speed: 0, direction: "down", color: "#ffffff", opacity: 0.04 }, falling: null },
      progress: { kind: "text", count: 8, helper: true, color: "#fde68a", baseColor: "#e2e8f0" },
      reveal: { kind: "outline", color: "#fde68a" },
    },
  },
  {
    name: "pastel",
    theme: {
      surfaces: "glass",
      background: "#fef3c7", surface: "#fde68a", text: "#1f2937", accent: "#f97316",
      fontFamily: "'Trebuchet MS', sans-serif", fontMediaId: null,
      optionColors: ["#f43f5e", "#3b82f6", "#a855f7", "#10b981", "#f59e0b", "#06b6d4"],
      backdrop: { pattern: { kind: "diamonds", mediaId: null, size: 70, speed: 10, direction: "down-left", color: "#f59e0b", opacity: 0.12 }, falling: null },
      progress: { kind: "bar", count: 8, helper: true, color: "#f97316", baseColor: "#fff7ed" },
      reveal: { kind: "pulse", color: "#1f2937" },
    },
  },
  {
    name: "festival",
    theme: {
      surfaces: "glass",
      background: "#0b1d4a", surface: "#13306e", text: "#ffffff", accent: "#fbbf24",
      fontFamily: "Georgia, serif", fontMediaId: null,
      optionColors: ["#2563eb", "#0369a1", "#a16207", "#7c3aed", "#0f766e", "#db2777"],
      backdrop: { pattern: { kind: "stars", mediaId: null, size: 90, speed: 15, direction: "down", color: "#93c5fd", opacity: 0.14 }, falling: null },
      progress: { kind: "candles", count: 8, helper: true, color: "#fbbf24", baseColor: "#e2e8f0" },
      reveal: { kind: "flicker", color: "#fbbf24" },
    },
  },
  {
    name: "campfire",
    theme: {
      surfaces: "glass",
      background: "#1c0a00", surface: "#3b1606", text: "#fff7ed", accent: "#fb923c",
      fontFamily: "Impact, 'Arial Black', sans-serif", fontMediaId: null,
      optionColors: ["#ef4444", "#ea580c", "#ca8a04", "#65a30d", "#0891b2", "#a855f7"],
      backdrop: { pattern: { kind: "flames", mediaId: null, size: 80, speed: 25, direction: "up", color: "#f97316", opacity: 0.16 }, falling: null },
      progress: { kind: "bar", count: 8, helper: true, color: "#fb923c", baseColor: "#431407" },
      reveal: { kind: "flicker", color: "#fdba74" },
    },
  },
  {
    name: "highContrast",
    theme: {
      surfaces: "flat",
      background: "#000000", surface: "#1f1f1f", text: "#ffffff", accent: "#ffff00",
      fontFamily: "system-ui, sans-serif", fontMediaId: null,
      optionColors: ["#d10000", "#0047ff", "#a05a00", "#007a1f", "#7a00cc", "#cc4400"],
      backdrop: null,
      progress: { kind: "text", count: 8, helper: true, color: "#ffff00", baseColor: "#ffffff" },
      reveal: { kind: "outline", color: "#ffff00" },
    },
  },
  {
    // A pixel-art TV game show: a set on a wooden stage in front of a starry blue curtain.
    name: "quizVortex",
    theme: {
      surfaces: "flat",
      background: "#0d1670", surface: "#0a5cb8", text: "#ffffff", accent: "#ffe14d",
      fontFamily: "'Pixelify Sans', system-ui, sans-serif", fontMediaId: null,
      optionColors: ["#c2185b", "#00695c", "#4d6b00", "#6a1b9a", "#b23c00", "#8e1b1b"],
      backdrop: { pattern: { kind: "fivePointStars", mediaId: null, size: 150, speed: 8, direction: "down-right", color: "#7d9bff", opacity: 0.18 }, falling: null },
      progress: { kind: "text", count: 8, helper: true, color: "#ffe14d", baseColor: "#ffffff" },
      reveal: { kind: "outline", color: "#ffe14d" },
      frame: { kind: "tv", color: "#7a3b16" },
      floor: { kind: "stage", color: "#c98a45" },
      boxes: "double",
      wrongMarks: "crosses",
    },
  },
  {
    // A dark code editor: syntax-highlighting colors, a code font and brackets drifting behind.
    name: "codeEditor",
    theme: {
      surfaces: "glass",
      background: "#0d1117", surface: "#161b22", text: "#e6edf3", accent: "#79c0ff",
      fontFamily: CODE_FONT, fontMediaId: null,
      optionColors: ["#1f6feb", "#8250df", "#1a7f37", "#bc4c00", "#bf3989", "#1b7c83"],
      backdrop: { pattern: { kind: "matrix", mediaId: null, size: 180, speed: 8, direction: "down", color: "#79c0ff", opacity: 0.07, chars: "{ } ( ) [ ] < > ; = != =>" }, falling: null },
      progress: { kind: "bar", count: 8, helper: true, color: "#79c0ff", baseColor: "#30363d" },
      reveal: { kind: "glow", color: "#7ee787" },
    },
  },
];

/** The theme after picking a preset: the preset's look, keeping the quiz's lobby greeting, celebration and mascot. */
export function applyPreset(current: Theme, preset: ThemePreset): Theme {
  // The vignette is the author's choice, not part of a look: it stays too.
  return keepExtras(current, { ...preset.theme, vignette: current.vignette ?? null });
}

/** A new look for the quiz, keeping what isn't part of a preset: lobby greeting, celebration and mascot. */
export function keepExtras(current: Theme, look: PresetTheme): Theme {
  return { ...look, lobby: current.lobby ?? null, celebration: current.celebration ?? null, mascot: current.mascot ?? null };
}

export function PresetSwatch({ theme }: { theme: PresetTheme }) {
  return (
    <span className="preset-swatch" style={{ background: theme.background, fontFamily: theme.fontFamily, color: theme.text }}>
      <span className="preset-bar" style={{ background: theme.surface }}>Aa</span>
      <span className="preset-opts">
        {theme.optionColors.slice(0, 4).map((c, i) => <span key={i} style={{ background: c }} />)}
      </span>
    </span>
  );
}
