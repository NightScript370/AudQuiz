import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mediaKindOf, type MediaInfo, type MediaKind } from "../../../shared/types";
import { KIND_ICON } from "./fields";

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
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const choices = media.filter((m) => kinds.includes(mediaKindOf(m.mimeType)!));

  // Place the menu under the button, kept inside the window.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const w = 300;
    const h = menu.current?.offsetHeight ?? 300;
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top });
  }, [open, choices.length, error]);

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
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const m = await onUpload(file);
      if (!kinds.includes(mediaKindOf(m.mimeType)!)) {
        setError("That file type can't be used here; it was added to the library.");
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
        className={`media-menu-btn ${over ? "over" : ""} ${className}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={busy ? "Uploading…" : `${label} (or drop a file here)`}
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
        {busy ? <span className="media-menu-busy">Uploading…</span> : children}
      </button>
      <input ref={input} type="file" accept={accept} hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {open &&
        createPortal(
          <div ref={menu} className="media-menu" role="menu" style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}>
            <button type="button" role="menuitem" onClick={() => input.current?.click()} disabled={busy}>
              ⬆ Upload a file…
            </button>
            {value && (
              <button type="button" role="menuitem" className="danger" onClick={() => { onChange(null); setOpen(false); }}>
                ✕ Remove
              </button>
            )}
            {choices.length > 0 && <div className="media-menu-label">From the library</div>}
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
                    {kind === "image" ? <img src={m.url} alt="" /> : <span className="media-menu-icon">{KIND_ICON[kind]}</span>}
                    <span className="media-menu-name">{m.originalName}</span>
                  </button>
                );
              })}
            </div>
            {error && <div className="error">{error}</div>}
          </div>,
          document.body,
        )}
    </>
  );
}
