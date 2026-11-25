import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  cardProgressSchema,
  cardSchema,
  collectionSchema,
  preferencesSchema,
  reviewEventSchema,
  songAnalysisRecordSchema,
  songChatMessageSchema,
  songSchema,
  studySessionSchema,
  vocabularyProgressSchema,
  vocabularyWordSchema,
} from "../src/learning/schemas.js";

const id = () => randomUUID();
const at = "2026-11-20T12:00:00.000Z";

test("word sources support lessons, songs and subtitle context, and card data stays independent", () => {
  const wordId = id();
  const collectionId = id();
  const lessonId = id();
  const songId = id();
  const word = {
    id: wordId,
    english: "hold on",
    ukrainian: "тримайся",
    createdAt: at,
    updatedAt: at,
    sources: [
      { kind: "lesson", lessonId, page: 3 },
      {
        kind: "song",
        songId,
        quote: "hold on",
        analysisId: id(),
        itemId: id(),
      },
      {
        kind: "subtitle",
        videoUrl: "https://example.com/video",
        cue: "hold on",
        startSeconds: 1.5,
      },
      { kind: "manual" },
    ],
  };
  assert.equal(vocabularyWordSchema.safeParse(word).success, true);
  assert.equal(
    vocabularyWordSchema.safeParse({
      ...word,
      sources: [{ kind: "lesson", lessonId, page: 0 }],
    }).success,
    false,
  );
  assert.equal(
    vocabularyWordSchema.safeParse({ ...word, sources: [] }).success,
    false,
  );
  assert.equal(
    vocabularyWordSchema.safeParse({
      ...word,
      sources: [
        { kind: "subtitle", videoUrl: "javascript:alert(1)", cue: "hold on" },
      ],
    }).success,
    false,
  );
  assert.equal(
    vocabularyWordSchema.safeParse({ ...word, english: "  " }).success,
    false,
  );
  assert.equal(
    collectionSchema.safeParse({
      id: collectionId,
      title: "Words",
      description: "",
      enabledDirections: ["en-to-uk"],
      createdAt: at,
      updatedAt: at,
    }).success,
    true,
  );
  const card = {
    id: id(),
    collectionId,
    wordId,
    english: "hold on",
    ukrainian: "тримайся",
    acceptedAnswers: { english: [], ukrainian: [] },
    tags: [],
    contentVersion: 1,
    source: word.sources[1],
  };
  assert.equal(cardSchema.safeParse(card).success, true);
  assert.equal(cardSchema.safeParse({ ...card, ukrainian: "" }).success, false);
});

test("progress and queues validate stages, direction and position without inventing events for browse", () => {
  const wordId = id();
  const cardId = id();
  const collectionId = id();
  assert.equal(
    vocabularyProgressSchema.safeParse({
      wordId,
      stage: 4,
      reviewCount: 7,
      lapses: 1,
    }).success,
    true,
  );
  const cardProgress = {
    cardId,
    direction: "uk-to-en",
    stage: 5,
    reviewCount: 4,
    lapses: 0,
    contentVersion: 1,
    dueAt: at,
  };
  assert.equal(cardProgressSchema.safeParse(cardProgress).success, true);
  assert.equal(
    cardProgressSchema.safeParse({ ...cardProgress, stage: 6 }).success,
    false,
  );
  assert.equal(
    cardProgressSchema.safeParse({ ...cardProgress, reviewCount: -1 }).success,
    false,
  );
  const sessionId = id();
  const session = {
    id: sessionId,
    mode: "browse",
    queue: [{ cardId, direction: "uk-to-en" }],
    currentIndex: 1,
    startedAt: at,
  };
  assert.equal(studySessionSchema.safeParse(session).success, true);
  assert.equal(
    studySessionSchema.safeParse({ ...session, currentIndex: 2 }).success,
    false,
  );
  const event = {
    id: id(),
    sessionId,
    cardId,
    collectionId,
    direction: "uk-to-en",
    mode: "review",
    result: "correct",
    reviewedAt: at,
    localDate: "2026-11-20",
    timeZone: "Europe/Prague",
    durationMs: 100,
    scheduleChanged: true,
  };
  assert.equal(reviewEventSchema.safeParse(event).success, true);
  assert.equal(
    reviewEventSchema.safeParse({ ...event, mode: "browse" }).success,
    false,
  );
  assert.equal(
    reviewEventSchema.safeParse({ ...event, localDate: "2026-02-31" }).success,
    false,
  );
});

test("song analysis uses the existing response shape and preserves exact excerpts", () => {
  const songId = id();
  const song = {
    id: songId,
    title: "",
    artist: "",
    lyrics: "hold on",
    lyricsHash: "sha256-example",
    createdAt: at,
    updatedAt: at,
  };
  const analysis = {
    summaryUk: "Підтримка",
    vocabulary: [
      {
        expression: "hold on",
        quote: "hold on",
        meaningUk: "тримайся",
        explanationUk: "підтримка",
        exampleEn: "Hold on to hope.",
      },
    ],
    grammar: [],
    subtext: [],
  };
  const record = {
    id: id(),
    songId,
    lyricsHash: song.lyricsHash,
    level: "B2+",
    mode: "deep",
    model: "test-model",
    promptVersion: "b2-song-analysis-v2",
    schemaVersion: 1,
    createdAt: at,
    analysis,
  };
  assert.equal(songSchema.safeParse(song).success, true);
  const parsed = songAnalysisRecordSchema.parse(record);
  assert.equal(parsed.analysis.vocabulary[0].quote, song.lyrics);
  assert.equal(
    songAnalysisRecordSchema.safeParse({
      ...record,
      analysis: {
        ...analysis,
        vocabulary: [{ ...analysis.vocabulary[0], quote: 1 }],
      },
    }).success,
    false,
  );
  assert.equal(
    songChatMessageSchema.safeParse({
      id: id(),
      analysisId: record.id,
      role: "assistant",
      text: "Пояснення",
      createdAt: at,
    }).success,
    true,
  );
  assert.equal(
    songChatMessageSchema.safeParse({
      id: id(),
      analysisId: record.id,
      role: "system",
      text: "Пояснення",
      createdAt: at,
    }).success,
    false,
  );
  assert.equal(
    preferencesSchema.safeParse({
      theme: "dark",
      level: "B2+",
      dailyGoal: 20,
      timeZone: "Europe/Prague",
      defaultDirection: "both",
    }).success,
    true,
  );
  assert.equal(
    preferencesSchema.safeParse({
      theme: "dark",
      level: "B2+",
      dailyGoal: 0,
      timeZone: "Europe/Prague",
      defaultDirection: "both",
    }).success,
    false,
  );
});
