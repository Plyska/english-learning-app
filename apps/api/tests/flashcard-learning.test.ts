import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isCorrectAnswer,
  nextSchedule,
  normalizeAnswer,
} from "../src/flashcards/learning.js";

test("written answers normalize case, whitespace and apostrophes without fuzzy matching", () => {
  assert.equal(normalizeAnswer("  IT’S   TIME  "), "it's time");
  assert.equal(isCorrectAnswer("  ПРИГАДУВАТИ ", "пригадувати", []), true);
  assert.equal(isCorrectAnswer("  згадати ", "пригадувати", ["згадати"]), true);
  assert.equal(isCorrectAnswer("пригадуват", "пригадувати", []), false);
  assert.equal(isCorrectAnswer(" ", "", []), false);
});
test("schedule advances when due and early practice keeps its schedule", () => {
  const now = new Date("2026-11-22T12:00:00Z");
  const fresh = nextSchedule(null, true, now);
  assert.equal(fresh.stage, 1);
  assert.equal(fresh.dueAt.toISOString(), "2026-11-23T12:00:00.000Z");
  assert.equal(fresh.changed, true);
  const early = nextSchedule(
    { stage: 2, dueAt: new Date("2026-11-23T12:00:00Z"), lapses: 0 },
    false,
    now,
  );
  assert.equal(early.stage, 2);
  assert.equal(early.dueAt.toISOString(), "2026-11-23T12:00:00.000Z");
  assert.equal(early.changed, false);
  assert.equal(early.lapses, 0);
  const failure = nextSchedule(
    { stage: 3, dueAt: new Date("2026-11-22T11:00:00Z"), lapses: 1 },
    false,
    now,
  );
  assert.equal(failure.stage, 0);
  assert.equal(failure.lapses, 2);
  assert.equal(failure.dueAt.toISOString(), "2026-11-22T12:10:00.000Z");
  const capped = nextSchedule({ stage: 5, dueAt: now, lapses: 0 }, true, now);
  assert.equal(capped.stage, 5);
  assert.equal(capped.dueAt.toISOString(), "2026-12-22T12:00:00.000Z");
});
