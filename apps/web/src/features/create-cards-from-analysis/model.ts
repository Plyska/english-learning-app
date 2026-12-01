import type {
  AnalysisCardDraft,
  SongAnalysisContent,
} from "@english/contracts";

export function normalizeCardText(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
}

export function analysisDrafts(
  analysis: SongAnalysisContent,
  itemIds: string[],
): AnalysisCardDraft[] {
  return itemIds.map((itemId) => {
    const [category, indexText] = itemId.split(":");
    const index = Number(indexText);
    const base = { itemId, exampleUk: "", action: "create" as const };
    if (category === "vocabulary") {
      const item = analysis.vocabulary[index];
      return {
        ...base,
        english: item.expression,
        ukrainian: item.meaningUk,
        exampleEn: item.exampleEn,
        note: item.explanationUk,
      };
    }
    if (category === "grammar") {
      const item = analysis.grammar[index];
      return {
        ...base,
        english: item.quote,
        ukrainian: "",
        exampleEn: item.exampleEn,
        note: `${item.construction}\n${item.explanationUk}`,
      };
    }
    const item = analysis.subtext[index];
    return {
      ...base,
      english: item.quote,
      ukrainian: "",
      exampleEn: "",
      note: `${item.interpretationUk}\n${item.uncertaintyUk}`,
    };
  });
}
