import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuizlet } from "../../web/src/features/collections/parseQuizlet.js";

test("copied lines and tab-separated exports map to the same bilingual cards", () => {
  const expected = [
    { english: "to pick up", ukrainian: "підбирати, забирати" },
    { english: "follow-up", ukrainian: "продовження" },
  ];
  assert.deepEqual(
    parseQuizlet(
      "\r\nto pick up\r\nпідбирати, забирати\r\n\r\nfollow-up\r\nпродовження",
    ).cards,
    expected,
  );
  assert.deepEqual(
    parseQuizlet(
      "підбирати, забирати\tto pick up\nпродовження\tfollow-up",
      true,
    ).cards,
    expected,
  );
});

test("ambiguous or incomplete input cannot silently import a partial set", () => {
  for (const input of [
    "hello\nпривіт\nunfinished",
    "hello\tпривіт\nword",
    "term\t\nnext\tпереклад",
    "a\tb\tc",
    "https://quizlet.com/123/test-flash-cards/",
    "a\tb\n".repeat(1001),
  ]) {
    const parsed = parseQuizlet(input);
    assert.ok(parsed.error);
    assert.equal(parsed.cards.length, 0);
  }
});
