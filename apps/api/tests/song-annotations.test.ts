import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getAnnotations,
  splitLyrics,
} from "../../web/src/features/song-analysis/lib/annotations.js";

test("repeated and overlapping excerpts point to every relevant explanation", () => {
  const lyrics = "Hold on\nHold on tight";
  const annotations = getAnnotations({
    summaryUk: "",
    vocabulary: [
      {
        expression: "Hold on",
        quote: "Hold on",
        meaningUk: "тримайся",
        explanationUk: "",
        exampleEn: "",
      },
    ],
    grammar: [
      {
        construction: "Imperative",
        quote: "Hold on tight",
        explanationUk: "",
        exampleEn: "",
      },
    ],
    subtext: [{ quote: "Hold on", interpretationUk: "", uncertaintyUk: "" }],
  });
  const segments = splitLyrics(lyrics, annotations);
  assert.equal(segments.map((segment) => segment.text).join(""), lyrics);
  const first = segments.find((segment) => segment.start === 0);
  const repeated = segments.find(
    (segment) => segment.start === lyrics.indexOf("Hold on", 1),
  );
  const remainder = segments.find((segment) => segment.text === " tight");
  assert.deepEqual(first?.annotationIndexes, [0, 2]);
  assert.deepEqual(repeated?.annotationIndexes, [0, 1, 2]);
  assert.deepEqual(remainder?.annotationIndexes, [1]);
});
