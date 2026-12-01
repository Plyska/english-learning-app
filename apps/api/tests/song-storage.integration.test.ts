import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import pg from "pg";
import { app } from "../src/app.js";
import { closeDatabasePool } from "../src/db/pool.js";
import { migrateDatabase } from "../src/db/migrate.js";

const testUrl = process.env.TEST_DATABASE_URL;

test(
  "song storage is transactional, retry-safe and preserves browser imports",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex");
    const admin = new pg.Pool({ connectionString: testUrl });
    await admin.query('CREATE SCHEMA "' + schema + '"');
    const pool = new pg.Pool({
      connectionString: testUrl,
      options: "-c search_path=" + schema,
    });
    await migrateDatabase(pool);
    const previous = process.env.DATABASE_URL;
    const url = new URL(testUrl!);
    url.searchParams.set("options", "-c search_path=" + schema);
    process.env.DATABASE_URL = url.toString();
    const server = app.listen(0, "127.0.0.1");
    t.after(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await closeDatabasePool();
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      await pool.end();
      try {
        await admin.query('DROP SCHEMA "' + schema + '" CASCADE');
      } finally {
        await admin.end();
      }
    });
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}/api/songs`;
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
    const song = {
      lyrics: "hold on",
      result: { model: "test", analysis, rejectedQuotes: 0 },
    };
    const send = (body: object, origin?: string) =>
      fetch(base, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(origin ? { origin } : {}),
        },
        body: JSON.stringify(body),
      });

    assert.deepEqual(await (await fetch(base + "/latest")).json(), {
      song: null,
    });
    const requestId = randomUUID();
    const input = { ...song, requestId, mode: "deep" };
    const attempts = await Promise.all([send(input), send(input)]);
    assert.deepEqual(
      attempts.map((response) => response.status).sort(),
      [200, 201],
    );
    assert.equal((await pool.query("SELECT id FROM songs")).rowCount, 1);
    assert.equal(
      (await send({ ...input, lyrics: "hold on again" })).status,
      409,
    );
    assert.equal(
      (await pool.query("SELECT lyrics FROM songs WHERE id=$1", [requestId]))
        .rows[0].lyrics,
      "hold on",
    );
    assert.equal(
      (
        await send({
          ...input,
          requestId: randomUUID(),
          result: {
            ...song.result,
            analysis: {
              ...analysis,
              vocabulary: [{ ...analysis.vocabulary[0], quote: "invented" }],
            },
          },
        })
      ).status,
      400,
    );
    assert.equal((await send(input, "https://elsewhere.example")).status, 403);

    const legacy = { ...song, legacy: true };
    const [first, second] = await Promise.all([
      send({ ...legacy, requestId: randomUUID() }),
      send({ ...legacy, requestId: randomUUID() }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [200, 201]);
    const saved = (await first.json()) as { id: string };
    const retried = (await second.json()) as { id: string };
    assert.equal(saved.id, retried.id);
    assert.equal((await pool.query("SELECT id FROM songs")).rowCount, 2);
    const retrieved = await fetch(base + "/" + saved.id);
    assert.equal(retrieved.status, 200);
    assert.deepEqual((await retrieved.json()).song, {
      id: saved.id,
      analysisId: saved.id,
      ...song,
    });
    const row = (
      await pool.query(
        "SELECT mode, prompt_version FROM song_analyses WHERE id=$1",
        [saved.id],
      )
    ).rows[0];
    assert.equal(row.mode, null);
    assert.equal(row.prompt_version, null);
  },
);
