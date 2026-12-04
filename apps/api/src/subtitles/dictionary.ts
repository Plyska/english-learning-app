import { readFileSync } from "node:fs";

type Dictionary = {
  words: Record<string, string[]>;
  forms: Record<string, string[]>;
};
export type DictionaryOption = { translation: string; lemma?: string };

const data = JSON.parse(
  readFileSync(
    new URL("../../data/subtitle-dictionary/en-uk.json", import.meta.url),
    "utf8",
  ),
) as Dictionary;

export function lookupSubtitleWord(word: string): DictionaryOption[] {
  if (!/^[A-Za-z]+(?:['’‑-][A-Za-z]+)*$/u.test(word)) return [];
  const normalized = word.replaceAll("’", "'").toLowerCase();
  const exact = normalized === "i" ? "I" : normalized;
  const translations = Object.hasOwn(data.words, exact)
    ? data.words[exact]
    : undefined;
  if (translations) return translations.map((translation) => ({ translation }));
  const lemmas = (
    Object.hasOwn(data.forms, normalized) ? data.forms[normalized] : []
  ).filter((lemma) => lemma === lemma.toLowerCase());
  if (lemmas.length !== 1) return [];
  const options: DictionaryOption[] = [];
  for (const lemma of lemmas) {
    if (!Object.hasOwn(data.words, lemma)) continue;
    for (const translation of data.words[lemma]!) {
      if (
        !options.some(
          (item) => item.translation === translation && item.lemma === lemma,
        )
      )
        options.push({ translation, lemma });
    }
  }
  return options;
}
