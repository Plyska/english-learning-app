import type { WordSource } from "./index.js";

/** All timestamps in these contracts are ISO 8601 UTC strings. */
export type PartOfSpeech = "noun" | "adj" | "verb" | "phrase";
export type StudyDirection = "en-to-uk" | "uk-to-en";
export type StudyMode = "browse" | "review" | "written";
export type LearningStage = 0 | 1 | 2 | 3 | 4 | 5;

export type Collection = {
  id: string;
  title: string;
  description: string;
  enabledDirections: StudyDirection[];
  createdAt: string;
  updatedAt: string;
};

export type VocabularyWord = {
  id: string;
  english: string;
  ukrainian: string;
  exampleEn?: string;
  sources: WordSource[];
  createdAt: string;
  updatedAt: string;
};

export type VocabularyProgress = {
  wordId: string;
  stage: LearningStage;
  dueAt?: string;
  lastReviewedAt?: string;
  reviewCount: number;
  lapses: number;
};

export type Card = {
  id: string;
  collectionId: string;
  wordId?: string;
  english: string;
  ukrainian: string;
  acceptedAnswers: { english: string[]; ukrainian: string[] };
  exampleEn?: string;
  exampleUk?: string;
  note?: string;
  tags: string[];
  contentVersion: number;
  partOfSpeech?: PartOfSpeech | null;
  source?: WordSource;
};

export type CardProgress = {
  cardId: string;
  direction: StudyDirection;
  stage: LearningStage;
  dueAt?: string;
  lastReviewedAt?: string;
  reviewCount: number;
  lapses: number;
  contentVersion: number;
};

export type ReviewEvent = {
  id: string;
  sessionId: string;
  cardId: string;
  collectionId: string;
  direction: StudyDirection;
  mode: Exclude<StudyMode, "browse">;
  result: "correct" | "incorrect";
  reviewedAt: string;
  localDate: string;
  timeZone: string;
  durationMs: number;
  scheduleChanged: boolean;
};

export type StudySession = {
  id: string;
  collectionId?: string;
  queue: { cardId: string; direction: StudyDirection }[];
  currentIndex: number;
  mode: StudyMode;
  startedAt: string;
  completedAt?: string;
};

export type Song = {
  id: string;
  title: string;
  artist: string;
  spotifyUrl?: string;
  lyrics: string;
  lyricsHash: string;
  createdAt: string;
  updatedAt: string;
};

export type SongAnalysisContent = {
  summaryUk: string;
  vocabulary: {
    expression: string;
    quote: string;
    meaningUk: string;
    explanationUk: string;
    exampleEn: string;
  }[];
  grammar: {
    construction: string;
    quote: string;
    explanationUk: string;
    exampleEn: string;
  }[];
  subtext: { quote: string; interpretationUk: string; uncertaintyUk: string }[];
};

export type SongAnalysisRecord = {
  id: string;
  songId: string;
  lyricsHash: string;
  level: string;
  mode: "standard" | "deep" | null;
  model: string;
  promptVersion: string | null;
  schemaVersion: number;
  createdAt: string;
  analysis: SongAnalysisContent;
};

export type SongChatMessage = {
  id: string;
  analysisId: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
};

export type Preferences = {
  theme: "light" | "dark";
  level: string;
  dailyGoal: number;
  timeZone: string;
  defaultDirection: StudyDirection | "both";
};
