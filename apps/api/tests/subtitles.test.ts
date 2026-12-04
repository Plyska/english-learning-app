import { strict as assert } from "node:assert";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { createSubtitleRouter } from "../src/subtitles/routes.js";

test("subtitle lookup uses a revocable translation-only code and a context-specific cache", async (t) => {
  const calls: string[] = [];
  const app = express();
  app.use(
    express.json(),
    createSubtitleRouter(async ({ word, cue }) => {
      calls.push(cue);
      return word === "back" && cue.includes("soon") ? "назад" : "спина";
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const post = (
    path: string,
    value: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(`http://127.0.0.1:${address.port}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(value),
    });
  const first = {
    word: "back",
    cue: "He will be back soon.\nDon't worry.",
    contextual: true,
  };
  const page = { Origin: `http://127.0.0.1:${process.env.WEB_PORT || "5181"}` };
  assert.equal(
    (
      await post(
        "connection",
        { action: "connect" },
        { Origin: "https://hdrezka-home.tv" },
      )
    ).status,
    403,
  );
  assert.equal((await post("translate", first)).status, 401);
  const connect = await post("connection", { action: "connect" }, page);
  assert.equal(connect.status, 200);
  const { code } = await connect.json();
  const auth = { Authorization: "Bearer " + code.split(".")[1] };
  assert.equal(
    (await (await post("translate", first, auth)).json()).translation,
    "назад",
  );
  assert.equal((await post("translate", first, auth)).status, 200);
  assert.equal(
    (
      await (
        await post(
          "translate",
          { word: "back", cue: "My back hurts.", contextual: true },
          auth,
        )
      ).json()
    ).translation,
    "спина",
  );
  assert.equal(
    (await post("translate", { word: "missing", cue: first.cue }, auth)).status,
    400,
  );
  assert.equal(
    (
      await post(
        "translate",
        { word: "back soon.\nDon't worry", cue: first.cue },
        auth,
      )
    ).status,
    200,
  );
  assert.equal(
    (await post("translate", { word: "back missing", cue: first.cue }, auth))
      .status,
    400,
  );
  assert.deepEqual(calls, [first.cue, "My back hurts.", first.cue]);
  const dictionary = await (
    await post("translate", { word: "Back", cue: "Back soon." }, auth)
  ).json();
  assert.equal(dictionary.source, "dictionary");
  assert.ok(
    dictionary.options.some(
      (option: { translation: string }) => option.translation === "назад",
    ),
  );
  const form = await (
    await post("translate", { word: "dogs", cue: "Two dogs." }, auth)
  ).json();
  assert.equal(form.source, "dictionary");
  assert.ok(
    form.options.some(
      (option: { translation: string; lemma?: string }) =>
        option.translation === "собака" && option.lemma === "dog",
    ),
  );
  assert.equal(calls.length, 3);
  const pronoun = await (
    await post("translate", { word: "I", cue: "I know." }, auth)
  ).json();
  assert.equal(pronoun.translation, "я");
  assert.equal(calls.length, 3);
  const manyMeanings = await (
    await post("translate", { word: "down", cue: "Sit down." }, auth)
  ).json();
  assert.ok(manyMeanings.options.length > 12);
  assert.equal(calls.length, 3);
  assert.equal(
    (await post("translate", { word: "the", cue: "the film" }, auth)).status,
    200,
  );
  assert.equal(calls.length, 4);
  await post("connection", { action: "revoke" }, page);
  assert.equal((await post("translate", first, auth)).status, 401);
});

test("dictionary lookup works without a Gemini key", async (t) => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previous !== undefined) process.env.GEMINI_API_KEY = previous;
  });
  const app = express();
  app.use(express.json(), createSubtitleRouter());
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const connection = await fetch(base + "/connection", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: `http://127.0.0.1:${process.env.WEB_PORT || "5181"}`,
    },
    body: JSON.stringify({ action: "connect" }),
  });
  const { code } = await connection.json();
  const translate = (word: string, cue: string, contextual = false) =>
    fetch(base + "/translate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${code.split(".")[1]}`,
      },
      body: JSON.stringify({ word, cue, contextual }),
    });
  const response = await translate("dogs", "Two dogs.");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).source, "dictionary");
  assert.equal((await translate("dogs", "Two dogs.", true)).status, 503);
  assert.equal((await translate("Two dogs", "Two dogs.")).status, 503);
});
