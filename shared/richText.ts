// Code inside question and answer text: `inline code`, and ```blocks``` that keep their line breaks.
// Everything else is plain text. A backtick without a partner stays an ordinary character.

export interface TextPart {
  kind: "text" | "code" | "block";
  text: string;
}

const CODE = /```([\s\S]+?)```|`([^`\n]+)`/g;
/** "```python⏎…": a language name alone on the first line isn't part of the code. */
const LANGUAGE_LINE = /^[\w+#.-]*[ \t]*\n/;

export function textParts(source: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  const plain = (to: number) => {
    if (to > from) parts.push({ kind: "text", text: source.slice(from, to) });
  };
  for (const m of source.matchAll(CODE)) {
    const code = m[1] === undefined ? m[2] : m[1].replace(LANGUAGE_LINE, "").replace(/\s+$/, "");
    if (!code.trim()) continue; // only spaces between the backticks: leave them as written
    plain(m.index);
    parts.push({ kind: m[1] === undefined ? "code" : "block", text: code });
    from = m.index + m[0].length;
  }
  plain(source.length);
  return parts;
}

/** The text without its code marks, for screen readers and places that can't show code. */
export function plainText(source: string): string {
  return textParts(source).map((p) => p.text).join("");
}

/** Line breaks are kept only when the text holds (or is about to hold) a code block; elsewhere they become spaces. */
export function tidyLineBreaks(source: string): string {
  return source.includes("```") ? source : source.replace(/\n/g, " ");
}
