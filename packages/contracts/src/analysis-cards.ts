export type AnalysisCardSource = {
  kind: "song";
  songId: string;
  analysisId: string;
  itemId: string;
  quote: string;
  title: string;
  artist: string;
  exampleEn: string;
  exampleUk: string;
  note: string;
};

export type AnalysisCardDraft = {
  itemId: string;
  english: string;
  ukrainian: string;
  exampleEn: string;
  exampleUk: string;
  note: string;
  action: "create" | "skip" | "merge" | "separate";
  merge?: { cardId: string; revision: number };
};

export type AnalysisCardBatch = {
  requestId: string;
  target:
    | { kind: "existing"; collectionId: string }
    | { kind: "new"; collectionId: string; title: string };
  cards: AnalysisCardDraft[];
};

export type AnalysisCardBatchResult = {
  collectionId: string;
  direction: "en-to-uk" | "uk-to-en";
  cardIds: string[];
  added: number;
  merged: number;
  skipped: number;
};
