// Bad-word filter for player names, team names and (flagged only) public quiz text.
// English: the "obscenity" package, which also catches l33t and spaced-out spellings.
// Hebrew and French: the plain lists in wordLists.ts (edit them freely).
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";
import { HEBREW_WORDS, FRENCH_WORDS, EXTRA_WORDS } from "./wordLists";

const english = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

/** Lowercase, accents and Hebrew vowel marks removed, Hebrew final letters made regular. */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u0591-\u05c7]/g, "")
    .toLowerCase()
    .replace(/[ךםןףץ]/g, (c) => ({ ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" })[c]!);
}

const listed = new Set([...HEBREW_WORDS, ...FRENCH_WORDS, ...EXTRA_WORDS].map(normalize));
/** One-letter Hebrew prefixes ("and", "the", "that", "in", "to", "from", "like"). */
const HEBREW_PREFIX = /^[והשבלמכ]/;

/** The listed words found in the text (empty = clean). */
export function badWords(text: string): string[] {
  const found = new Set<string>();
  for (const m of english.getAllMatches(text)) {
    found.add(englishDataset.getPayloadWithPhraseMetadata(m).phraseMetadata?.originalWord ?? text.slice(m.startIndex, m.endIndex + 1));
  }
  for (const word of normalize(text).split(/[^\p{L}]+/u)) {
    if (!word) continue;
    if (listed.has(word)) found.add(word);
    else if (HEBREW_PREFIX.test(word) && listed.has(word.slice(1))) found.add(word.slice(1));
  }
  return [...found];
}

export const isClean = (text: string) => badWords(text).length === 0;
