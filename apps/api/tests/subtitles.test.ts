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
  const first = { word: "back", cue: "He will be back soon.\nDon't worry." };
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
        await post("translate", { word: "back", cue: "My back hurts." }, auth)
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
  await post("connection", { action: "revoke" }, page);
  assert.equal((await post("translate", first, auth)).status, 401);
});
