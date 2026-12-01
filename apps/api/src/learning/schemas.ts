import { z } from "zod";
import type {
  Card,
  CardProgress,
  Collection,
  Preferences,
  ReviewEvent,
  Song,
  SongAnalysisRecord,
  SongChatMessage,
  StudySession,
  VocabularyProgress,
  VocabularyWord,
  WordSource,
} from "@english/contracts";
import { analysisSchema } from "../song-analysis.js";

const id = z.uuid();
const instant = z.iso.datetime();
const text = z.string().refine((value) => value.trim().length > 0, "Required");
const count = z.number().int().nonnegative();
const stage = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);
const direction = z.enum(["en-to-uk", "uk-to-en"]);
const scoredStudyMode = z.enum(["review", "written"]);
const studyMode = z.enum(["browse", "review", "written"]);

export const wordSourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("manual") }),
  z.strictObject({
    kind: z.literal("lesson"),
    lessonId: id,
    page: z.number().int().positive(),
  }),
  z.strictObject({
    kind: z.literal("song"),
    songId: id,
    quote: text,
    analysisId: id.optional(),
    itemId: z.string().min(1).max(100).optional(),
  }),
  z.strictObject({
    kind: z.literal("subtitle"),
    videoUrl: z.url({ protocol: /^https?$/ }),
    cue: text,
    startSeconds: z.number().nonnegative().optional(),
  }),
]) satisfies z.ZodType<WordSource>;

export const collectionSchema = z.strictObject({
  id,
  title: text,
  description: z.string(),
  enabledDirections: z.array(direction).min(1),
  createdAt: instant,
  updatedAt: instant,
}) satisfies z.ZodType<Collection>;

export const vocabularyWordSchema = z.strictObject({
  id,
  english: text,
  ukrainian: text,
  exampleEn: z.string().optional(),
  sources: z.array(wordSourceSchema).min(1),
  createdAt: instant,
  updatedAt: instant,
}) satisfies z.ZodType<VocabularyWord>;

export const vocabularyProgressSchema = z.strictObject({
  wordId: id,
  stage,
  dueAt: instant.optional(),
  lastReviewedAt: instant.optional(),
  reviewCount: count,
  lapses: count,
}) satisfies z.ZodType<VocabularyProgress>;

export const cardSchema = z.strictObject({
  id,
  collectionId: id,
  wordId: id.optional(),
  english: text,
  ukrainian: text,
  acceptedAnswers: z.strictObject({
    english: z.array(text),
    ukrainian: z.array(text),
  }),
  exampleEn: z.string().optional(),
  exampleUk: z.string().optional(),
  note: z.string().optional(),
  tags: z.array(text),
  partOfSpeech: z.enum(["noun", "adj", "verb", "phrase"]).nullable().optional(),
  contentVersion: z.number().int().positive(),
  source: wordSourceSchema.optional(),
}) satisfies z.ZodType<Card>;

export const cardProgressSchema = z.strictObject({
  cardId: id,
  direction,
  stage,
  dueAt: instant.optional(),
  lastReviewedAt: instant.optional(),
  reviewCount: count,
  lapses: count,
  contentVersion: z.number().int().positive(),
}) satisfies z.ZodType<CardProgress>;

export const reviewEventSchema = z.strictObject({
  id,
  sessionId: id,
  cardId: id,
  collectionId: id,
  direction,
  mode: scoredStudyMode,
  result: z.enum(["correct", "incorrect"]),
  reviewedAt: instant,
  localDate: z.iso.date(),
  timeZone: text,
  durationMs: count,
  scheduleChanged: z.boolean(),
}) satisfies z.ZodType<ReviewEvent>;

export const studySessionSchema = z
  .strictObject({
    id,
    collectionId: id.optional(),
    queue: z.array(z.strictObject({ cardId: id, direction })),
    currentIndex: count,
    mode: studyMode,
    startedAt: instant,
    completedAt: instant.optional(),
  })
  .refine((session) => session.currentIndex <= session.queue.length, {
    path: ["currentIndex"],
    message: "Current index cannot exceed queue length",
  }) satisfies z.ZodType<StudySession>;

export const songSchema = z.strictObject({
  id,
  title: z.string(),
  artist: z.string(),
  spotifyUrl: z.url().optional(),
  lyrics: text.max(20000),
  lyricsHash: text,
  createdAt: instant,
  updatedAt: instant,
}) satisfies z.ZodType<Song>;

export const songAnalysisRecordSchema = z.strictObject({
  id,
  songId: id,
  lyricsHash: text,
  level: text,
  mode: z.enum(["standard", "deep"]).nullable(),
  model: text,
  promptVersion: text.nullable(),
  schemaVersion: z.number().int().positive(),
  createdAt: instant,
  analysis: analysisSchema,
}) satisfies z.ZodType<SongAnalysisRecord>;

export const songChatMessageSchema = z.strictObject({
  id,
  analysisId: id,
  role: z.enum(["user", "assistant"]),
  text,
  createdAt: instant,
}) satisfies z.ZodType<SongChatMessage>;

export const preferencesSchema = z.strictObject({
  theme: z.enum(["light", "dark"]),
  level: text,
  dailyGoal: z.number().int().positive(),
  timeZone: text,
  defaultDirection: z.enum(["en-to-uk", "uk-to-en", "both"]),
}) satisfies z.ZodType<Preferences>;
