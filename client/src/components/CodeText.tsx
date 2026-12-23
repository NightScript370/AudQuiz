import { textParts } from "../../../shared/richText";

/**
 * Question or answer text with its `code` shown in a code font (see shared/richText.ts).
 * With `upTo`, only that many letters are visible and the rest keeps its space, for the typing
 * effect; `cursor` then goes after the last visible letter.
 */
export default function CodeText({ text, upTo = Infinity, cursor }: { text: string; upTo?: number; cursor?: React.ReactNode }) {
  const parts = textParts(text);
  let at = 0;
  return (
    <>
      {parts.map((p, i) => {
        const shown = Math.max(0, Math.min(p.text.length, upTo - at));
        const isLast = i === parts.length - 1;
        const here = cursor && upTo >= at && (upTo < at + p.text.length || isLast);
        at += p.text.length;
        const body = (
          <>
            {p.text.slice(0, shown)}
            {here && cursor}
            {shown < p.text.length && <span className="aq-untyped">{p.text.slice(shown)}</span>}
          </>
        );
        if (p.kind === "text") return <span key={i}>{body}</span>;
        return <code key={i} dir="ltr" className={`${p.kind === "block" ? "aq-code-block" : "aq-code"} ${shown === 0 && p.text ? "aq-code-waiting" : ""}`}>{body}</code>;
      })}
    </>
  );
}
