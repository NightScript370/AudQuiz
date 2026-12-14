// Words refused in player and team names (and flagged in public quizzes), besides the English
// package's list. Whole words only; case, accents and Hebrew vowel marks don't matter, and a Hebrew
// word also matches with a one-letter prefix (ו, ה, ש, ב, ל, מ, כ). Add or remove words freely.
//
// Left out on purpose, because they are also everyday words: French "con", "chatte", "tapette",
// Hebrew "תחת", "ביצים", "הומו", and the Latin spelling "zona".

export const HEBREW_WORDS = [
  // Hebrew script
  "זין", "זיון", "זיונים", "לזיין", "מזדיין", "מזדיינת", "תזדיין", "תזדייני", "יזדיין",
  "כוס", "כוסית", "כוסאמק", "כוסעמק", "כוסאמא", "כוסעמו", "כוסומו",
  "זונה", "זונות", "שרמוטה", "שרמוטות", "שרמוט",
  "מניאק", "מניאקית", "מניאקים",
  "חרא", "חרה", "פאק", "שיט",
  "קוקסינל", "כושי", "כושים", "ערבוש", "ערבושים", "נאצי", "נאצים",
  // Hebrew slang written in Latin letters
  "kusemek", "kusamak", "kusomo", "kusemak", "kusit",
  "sharmuta", "sharmouta", "sharmota",
  "manyak", "zayin", "lezayen", "mizdayen",
];

export const FRENCH_WORDS = [
  "merde", "merdes", "putain", "pute", "putes", "salope", "salopes", "salaud", "salauds",
  "connard", "connards", "connasse", "connasses",
  "encule", "encules", "enculee", "enculer", "nique", "niquer", "niquez", "ntm", "fdp",
  "bite", "bites", "couille", "couilles", "cul", "trouduc", "foutre",
  "branleur", "branleuse", "branlette",
  "batard", "batards", "pd", "pede", "pedes",
  "negre", "negres", "bougnoule", "bougnoules", "youpin", "youpins",
];

/** In any language: names nobody should show on a projector. */
export const EXTRA_WORDS = ["nazi", "nazis", "hitler", "kkk"];
