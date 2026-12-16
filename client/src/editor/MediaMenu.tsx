import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mediaKindOf, type MediaInfo, type MediaKind } from "../../../shared/types";
import { KIND_ICON } from "./fields";
import { useT } from "../i18n";

/**
 * A menu opened by a button and rendered at the page root: placed under the button inside the window,
 * closed by Escape or a click outside, arrow keys move between its buttons. Returns its position.
 * `content` changes when the menu's size may have.
 */
export function useButtonMenu(
  button: React.RefObject<HTMLButtonElement | null>, menu: React.RefObject<HTMLDivElement | null>,
  open: boolean, setOpen: (open: boolean) => void, content = "",
) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // Place the menu under the button, kept inside the window.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const w = 300;
    const h = menu.current?.offsetHeight ?? 300;
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top });
  }, [open, content]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
        return;
      }
      // Arrow keys move between the menu's items.
      if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
      const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + step + items.length) % items.length;
      items[next].focus();
    };
    requestAnimationFrame(() => menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus());
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return pos;
}

/**
 * A button on the stage that opens a menu to pick a file from the library, upload one,
 * or remove the current one. Files can also be dropped onto the button.
 * The menu renders outside the (scaled-down) stage so it stays full size.
 */
export function MediaMenu({
  value, media, kinds, accept, onChange, onUpload, className = "", label, children,
}: {
  value: string | null;
  media: MediaInfo[];
  kinds: MediaKind[];
  accept: string;
  onChange: (id: string | null) => void;
  onUpload: (file: File) => Promise<MediaInfo>;
  className?: string;
  /** Accessible name of the button. */
  label: string;
  children: React.ReactNode;
}) {
  const f = useT().editor.fields;
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const choices = media.filter((m) => kinds.includes(mediaKindOf(m.mimeType)!));

  const pos = useButtonMenu(button, menu, open, setOpen, `${choices.length} ${error}`);

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const m = await onUpload(file);
      if (!kinds.includes(mediaKindOf(m.mimeType)!)) {
        setError(f.wrongType);
        setOpen(true);
      } else {
        onChange(m.id);
        setOpen(false);
      }
    } catch (e: any) {
      setError(e.message);
      setOpen(true);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`media-menu-btn ${over ? "over" : ""} ${className}`} data-reveal=""
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={busy ? f.uploading : f.orDrop(label)}
        onClick={() => setOpen((o) => !o)}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          const file = e.dataTransfer.files[0];
          setOver(false);
          if (!file) return;
          e.preventDefault();
          upload(file);
        }}
      >
        {busy ? <span className="media-menu-busy" data-reveal="">{f.uploading}</span> : children}
      </button>
      <input ref={input} type="file" accept={accept} hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {open &&
        createPortal(
          <div ref={menu} className="media-menu" data-reveal="" role="menu" aria-label={label} style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}>
            <button type="button" role="menuitem" onClick={() => input.current?.click()} disabled={busy}>
              {f.uploadAFile}
            </button>
            {value && (
              <button type="button" role="menuitem" className="danger" onClick={() => { onChange(null); setOpen(false); }}>
                ✕ {f.remove}
              </button>
            )}
            {choices.length > 0 && <div className="media-menu-label" data-reveal="" aria-hidden="true">{f.fromLibrary}</div>}
            <div className="media-menu-grid">
              {choices.map((m) => {
                const kind = mediaKindOf(m.mimeType)!;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={m.id === value}
                    className={m.id === value ? "active" : ""}
                    title={m.originalName}
                    onClick={() => { onChange(m.id); setOpen(false); }}
                  >
                    {kind === "image" ? <img src={m.url} alt="" /> : <span className="media-menu-icon" data-reveal="">{KIND_ICON[kind]}</span>}
                    <span className="media-menu-name" data-reveal="" dir="auto">{m.originalName}</span>
                  </button>
                );
              })}
            </div>
            {error && <div className="error" role="alert">{error}</div>}
          </div>,
          document.body,
        )}
    </>
  );
}
