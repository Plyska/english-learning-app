export type HealthResponse = { status: "ok" };

export type {
  AnalysisCardSource,
  AnalysisCardDraft,
  AnalysisCardBatch,
  AnalysisCardBatchResult,
} from "./analysis-cards.js";

export type WordSource =
  | { kind: "manual" }
  | { kind: "lesson"; lessonId: string; page: number }
  | {
      kind: "song";
      songId: string;
      quote: string;
      analysisId?: string;
      itemId?: string;
    }
  | { kind: "subtitle"; videoUrl: string; cue: string; startSeconds?: number };

/** Editable suggestion before committing a word to the local library. */
export type WordDraft = {
  english: string;
  ukrainian: string;
  exampleEn?: string;
  source: WordSource;
};

export type {
  Card,
  CardProgress,
  Collection,
  LearningStage,
  Preferences,
  ReviewEvent,
  Song,
  SongAnalysisContent,
  SongAnalysisRecord,
  SongChatMessage,
  StudyDirection,
  StudyMode,
  StudySession,
  VocabularyProgress,
  VocabularyWord,
} from "./learning.js";

export type SongAnalysisMode = "standard" | "deep";
export type SongAnalysisRequest = { lyrics: string; mode: SongAnalysisMode };
export type SongAnalysisResponse = {
  model: string;
  analysis: import("./learning.js").SongAnalysisContent;
  rejectedQuotes: number;
  promptVersion?: string;
};
