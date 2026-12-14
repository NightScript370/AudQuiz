// Interface languages. Each screen picks its own: the browser's language at first, then whatever
// the person chooses in the language menu (remembered on this device). Quiz text isn't translated;
// it gets dir="auto" so a Hebrew question reads right-to-left on any screen.
import { useSyncExternalStore } from "react";
export type { Messages } from "./en";
import { en, type Messages } from "./en";
import { he } from "./he";
import { fr } from "./fr";
import { SERVER_MESSAGES } from "../../../shared/messages";
import type { EliminationRule, TeamAutoName } from "../../../shared/types";

export type Lang = "en" | "he" | "fr";
export const LANGS: { code: Lang; name: string; dir: "ltr" | "rtl" }[] = [
  { code: "en", name: "English", dir: "ltr" },
  { code: "he", name: "עברית", dir: "rtl" },
  { code: "fr", name: "Français", dir: "ltr" },
];
const DICTS: Record<Lang, Messages> = { en, he, fr };
const KEY = "audquiz.lang";

function detect(): Lang {
  const known = (l: string | null | undefined): Lang | null => {
    const base = l?.toLowerCase().split("-")[0];
    if (base === "iw") return "he"; // old code for Hebrew
    return LANGS.some((x) => x.code === base) ? (base as Lang) : null;
  };
  try {
    const saved = known(localStorage.getItem(KEY));
    if (saved) return saved;
  } catch {
    // storage blocked: fall back to the browser's languages
  }
  for (const l of navigator.languages ?? [navigator.language]) {
    const k = known(l);
    if (k) return k;
  }
  return "en";
}

let current: Lang = detect();
const listeners = new Set<() => void>();

function apply() {
  const root = document.documentElement;
  root.lang = current;
  root.dir = LANGS.find((l) => l.code === current)!.dir;
}
apply();

export function setLang(lang: Lang) {
  current = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // not remembered, but still switched
  }
  apply();
  listeners.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

/** The interface language (re-renders on change). */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, () => current);
}

/** The interface text in the current language (re-renders on change). */
export function useT(): Messages {
  return DICTS[useLang()];
}

/** Outside components: the text in the current language right now. */
export function tNow(): Messages {
  return DICTS[current];
}
export function langNow(): Lang {
  return current;
}

/** A server message in the current language: by its code when known, else the English text sent along. */
export function serverText(m: { code?: string; params?: unknown; error?: string }, fallback?: string): string {
  const t = tNow().server as Record<string, ((p: any) => string) | undefined>;
  const f = m.code ? t[m.code] : undefined;
  if (f) {
    try {
      return f(m.params ?? {});
    } catch {
      // bad params from an older server: use the English text
    }
  }
  return m.error ?? fallback ?? tNow().server.serverError();
}

/** Direction of the current language, for the few layouts that need it in code. */
export function useDir(): "ltr" | "rtl" {
  const l = useLang();
  return LANGS.find((x) => x.code === l)!.dir;
}

/** A team's name: a default one ("Red", "Team 3") in this screen's language, a chosen one as typed. */
export function teamLabel(t: Messages, team: { name: string; auto?: TeamAutoName }): string {
  const auto = team.auto;
  if (!auto) return team.name;
  if (auto.style === "numbers") return t.teams.numbered(auto.index + 1);
  const n = t.teams.colors.length;
  const round = Math.floor(auto.index / n);
  const color = t.teams.colors[auto.index % n];
  return round === 0 ? color : `${color} ${round + 1}`;
}

/** A Battle Royale elimination rule in words. */
export function ruleText(t: Messages, r: EliminationRule): string {
  switch (r.type) {
    case "percent": return t.rules.percent(r.value);
    case "min_points": return t.rules.minPoints(r.value);
    case "bottom_n": return t.rules.bottomN(r.value);
  }
}

/** The language menu (top bar, player join screen). */
export function LanguageMenu({ className = "" }: { className?: string }) {
  const lang = useLang();
  const t = DICTS[lang];
  return (
    <label className={`lang-menu ${className}`}>
      <span className="sr-only">{t.common.language}</span>
      <span aria-hidden="true">🌐</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={t.common.language}>
        {LANGS.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// English must list every server message (the others are checked against English by type).
const _check: Record<keyof typeof SERVER_MESSAGES, unknown> = en.server;
void _check;
