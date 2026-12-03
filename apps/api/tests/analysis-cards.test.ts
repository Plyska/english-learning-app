import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { SongAnalysisContent } from "@english/contracts";
import {
  batchSchema,
  normalizeCardText,
} from "../src/analysis-cards/schemas.js";
import {
  analysisDrafts,
  normalizeCardText as frontendNormalize,
} from "../../web/src/features/create-cards-from-analysis/model.js";

const analysis: SongAnalysisContent = {
  summaryUk: "Приклад",
  vocabulary: [
    {
      expression: "hold on",
      quote: "Hold on",
      meaningUk: "триматися",
      explanationUk: "Фразове дієслово",
      exampleEn: "Hold on to the rail.",
    },
  ],
  grammar: [
    {
      construction: "Imperative",
      quote: "Hold on",
      explanationUk: "Наказовий спосіб",
      exampleEn: "Hold on to the rail.",
    },
  ],
  subtext: [],
};
test("analysis drafts keep lexical meanings and require a reviewed grammar translation", () => {
  const [word, grammar] = analysisDrafts(analysis, [
    "vocabulary:0",
    "grammar:0",
  ]);
  assert.equal(word.ukrainian, "триматися");
  assert.equal(grammar.english, "Hold on");
  assert.equal(grammar.ukrainian, "");
  assert.match(grammar.note, /Наказовий/);
  const batch = {
    requestId: randomUUID(),
    target: { kind: "existing", collectionId: randomUUID() },
    cards: [word, grammar],
  };
  assert.equal(batchSchema.safeParse(batch).success, false);
  assert.equal(
    batchSchema.safeParse({
      ...batch,
      cards: [word, { ...grammar, action: "skip" }],
    }).success,
    true,
  );
  assert.equal(
    batchSchema.safeParse({ ...batch, cards: [word, word] }).success,
    false,
  );
  assert.equal(
    batchSchema.safeParse({ ...batch, cards: [{ ...word, action: "merge" }] })
      .success,
    false,
  );
});
test("duplicate comparisons normalize case, whitespace and Unicode on both sides", () => {
  for (const [value, expected] of [
    ["  ＨＯＬＤ\t on  ", "hold on"],
    ["ТРИМА\u0301ТИСЯ", "трима́тися"],
  ]) {
    assert.equal(normalizeCardText(value), expected);
    assert.equal(frontendNormalize(value), expected);
  }
});
