import Field from "../components/Field";
import { useT } from "../i18n";
import { MAX_LOOKS, MAX_LOOK_NAME_LENGTH, mergeTheme, type MediaInfo, type QuizInput, type SegmentLook, type ThemeOverride } from "../../../shared/types";
import { PresetSwatch } from "./presets";
import { ThemeFields } from "./fields";

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Adds a look to the quiz, for the segments `use` says; null when the quiz has as many as it may. */
export function addLook(quiz: QuizInput, name: string, theme: ThemeOverride, use: (segment: number) => boolean = () => false): { patch: Pick<QuizInput, "looks" | "segments">; id: string } | null {
  const looks = quiz.looks ?? [];
  if (looks.length >= MAX_LOOKS) return null;
  const id = newId();
  const { mascot: _, ...look } = theme;
  return {
    id,
    patch: {
      looks: [...looks, { id, name: name.trim().slice(0, MAX_LOOK_NAME_LENGTH), theme: look }],
      segments: quiz.segments.map((s, i) => (use(i) ? { ...s, lookId: id } : s)),
    },
  };
}

/** The quiz's shared looks: a list, or the one being edited (its colors, and which segments use it). */
export default function SegmentLooks({ draft, open, onOpen, media, upload, update }: {
  draft: QuizInput;
  /** The look being edited. */
  open: SegmentLook | null;
  onOpen: (id: string | null) => void;
  media: MediaInfo[];
  upload: (file: File) => Promise<MediaInfo>;
  update: (patch: Partial<QuizInput>) => void;
}) {
  const t = useT();
  const l = t.editor.looks;
  const looks = draft.looks ?? [];
  const uses = (id: string) => draft.segments.filter((s) => s.lookId === id).length;
  const change = (patch: Partial<SegmentLook>) => update({ looks: looks.map((x) => (x.id === open!.id ? { ...x, ...patch } : x)) });
  const setSegments = (fn: (lookId: string | undefined, i: number) => string | undefined) =>
    draft.segments.map((s, i) => {
      const { lookId, ...rest } = s;
      const next = fn(lookId, i);
      return next ? { ...rest, lookId: next } : rest;
    });

  if (open) {
    return (
      <div className="stack">
        <div className="row">
          <button onClick={() => onOpen(null)}>{l.back}</button>
          <button
            className="danger"
            onClick={() => {
              if (!confirm(l.deleteConfirm(open.name, uses(open.id)))) return;
              update({ looks: looks.filter((x) => x.id !== open.id), segments: setSegments((id) => (id === open.id ? undefined : id)) });
              onOpen(null);
            }}
          >{l.delete}</button>
        </div>
        <Field label={l.name}>
          <input value={open.name} maxLength={MAX_LOOK_NAME_LENGTH} dir="auto" onChange={(e) => change({ name: e.target.value })} onBlur={() => { if (!open.name.trim()) change({ name: l.unnamed }); }} />
        </Field>
        <details className="theme-group" open={uses(open.id) === 0 || undefined}>
          <summary>{l.usedBy(uses(open.id))}</summary>
          <div className="stack look-segments">
            {draft.segments.map((s, i) => (
              <label key={i} className="check">
                <input type="checkbox" checked={s.lookId === open.id} onChange={(e) => update({ segments: setSegments((id, k) => (k === i ? (e.target.checked ? open.id : undefined) : id)) })} />
                <span dir="auto">{s.name || t.editor.segmentN(i + 1)}
                  {s.lookId && s.lookId !== open.id && <span className="muted"> — {looks.find((x) => x.id === s.lookId)?.name}</span>}
                </span>
              </label>
            ))}
          </div>
        </details>
        <p className="muted hint">{l.tickHint}</p>
        <ThemeFields theme={open.theme} base={draft.theme} media={media} onUpload={upload} onChange={(theme) => change({ theme })} />
      </div>
    );
  }
  return (
    <div className="stack">
      {looks.map((x) => (
        <button key={x.id} className="look-row" onClick={() => onOpen(x.id)}>
          <PresetSwatch theme={mergeTheme(draft.theme, x.theme)} />
          <span className="look-name" dir="auto">{x.name}</span>
          <span className="muted">{l.usedBy(uses(x.id))}</span>
        </button>
      ))}
      {draft.segments.length === 0
        ? <p className="muted hint">{l.needSegments}</p>
        : (
          <div>
            <button
              disabled={looks.length >= MAX_LOOKS}
              onClick={() => {
                const added = addLook(draft, l.lookN(looks.length + 1), {});
                if (!added) return;
                update(added.patch);
                onOpen(added.id);
              }}
            >＋ {l.add}</button>
          </div>
        )}
    </div>
  );
}
