// Player display options on phones: text size, an easier-to-read font, and showing the question
// and answer words on the phone (for screen readers and anyone who can't read the big screen).
// Remembered on this device.
import { useState, useSyncExternalStore } from "react";
import Modal from "./Modal";
import { useT } from "../i18n";
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";

export interface PlayerDisplay {
  /** 0 normal, 1 large, 2 larger */
  size: 0 | 1 | 2;
  readableFont: boolean;
  showText: boolean;
}

const KEY = "audquiz.display";
const DEFAULT: PlayerDisplay = { size: 0, readableFont: false, showText: false };

function load(): PlayerDisplay {
  try {
    return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULT;
  }
}

let current = load();
const listeners = new Set<() => void>();

function update(patch: Partial<PlayerDisplay>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // not remembered, still applied
  }
  listeners.forEach((f) => f());
}

export function usePlayerDisplay(): PlayerDisplay {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => void listeners.delete(f);
    },
    () => current,
  );
}

/** Class names for the phone's root element. */
export function displayClass(d: PlayerDisplay) {
  return `display-size-${d.size}${d.readableFont ? " readable-font" : ""}`;
}

/** The "Aa" button and its dialog. */
export function DisplayButton() {
  const t = useT();
  const d = usePlayerDisplay();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="display-btn" onClick={() => setOpen(true)} aria-label={t.display.button} title={t.display.button}>
        Aa
      </button>
      {open && (
        <Modal onClose={() => setOpen(false)} labelledBy="display-title">
          <h2 id="display-title">{t.display.title}</h2>
          <div className="modal-body stack">
            <fieldset className="display-sizes">
              <legend>{t.display.size}</legend>
              {t.display.sizes.map((label, i) => (
                <label key={i} className="radio">
                  <input type="radio" name="display-size" checked={d.size === i} onChange={() => update({ size: i as 0 | 1 | 2 })} />
                  <span style={{ fontSize: `${1 + i * 0.2}em` }}>{label}</span>
                </label>
              ))}
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={d.readableFont} onChange={(e) => update({ readableFont: e.target.checked })} />
              <span>
                {t.display.font}
                <br />
                <span className="muted small">{t.display.fontHint}</span>
              </span>
            </label>
            <label className="check">
              <input type="checkbox" checked={d.showText} onChange={(e) => update({ showText: e.target.checked })} />
              <span>
                {t.display.showText}
                <br />
                <span className="muted small">{t.display.showTextHint}</span>
              </span>
            </label>
          </div>
          <div className="row spread">
            <span />
            <button className="primary" onClick={() => setOpen(false)}>{t.common.done}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
