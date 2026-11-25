import type { WordDraft } from "@english/contracts";

// Demonstration only. These cards never contribute to the learner's totals.
export const exampleCollection = {
  title: "Англійська в контексті",
  cards: [
    {
      english: "to recall",
      ukrainian: "пригадувати",
      exampleEn: "I can still recall the melody.",
      source: { kind: "manual" },
    },
    {
      english: "to pick up",
      ukrainian: "поступово засвоювати",
      exampleEn: "I picked up the expression from a song.",
      source: { kind: "manual" },
    },
    {
      english: "in hindsight",
      ukrainian: "озираючись назад",
      exampleEn: "In hindsight, the lyrics make more sense.",
      source: { kind: "manual" },
    },
  ] satisfies WordDraft[],
};
