import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import pg from "pg";
import { app } from "../src/app.js";
import { migrateDatabase } from "../src/db/migrate.js";
import { closeDatabasePool } from "../src/db/pool.js";
import { createCollection } from "../src/collections/repository.js";

const testUrl = process.env.TEST_DATABASE_URL;
test(
  "subtitle settings persist and save a selected word with an optional cue",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex");
    const admin = new pg.Pool({ connectionString: testUrl });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: testUrl,
      options: `-c search_path=${schema}`,
    });
    const previous = process.env.DATABASE_URL;
    const scoped = new URL(testUrl!);
    scoped.searchParams.set("options", `-c search_path=${schema}`);
    process.env.DATABASE_URL = scoped.toString();
    const server = app.listen(0, "127.0.0.1");
    t.after(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await closeDatabasePool();
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    });
    await once(server, "listening");
    await migrateDatabase(pool);
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}/api/subtitles`;
    const origin = `http://127.0.0.1:${process.env.WEB_PORT || "5181"}`;
    const json = (
      method: string,
      value: unknown,
      headers: Record<string, string> = {},
    ) => ({
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(value),
    });
    const connection = await fetch(
      base + "/connection",
      json("POST", { action: "connect" }, { Origin: origin }),
    );
    const { code } = await connection.json();
    const auth = { Authorization: `Bearer ${code.split(".")[1]}` };
    const collectionId = randomUUID();
    await createCollection(pool, collectionId, {
      title: "Film",
      description: "",
      enabledDirections: ["en-to-uk"],
    });
    const saveSettings = (includeCue: boolean) =>
      fetch(
        base + "/settings",
        json("PUT", { collectionId, includeCue }, { Origin: origin }),
      );
    assert.equal((await saveSettings(true)).status, 200);
    assert.deepEqual(await (await fetch(base + "/settings")).json(), {
      collectionId,
      includeCue: true,
    });
    const card = {
      id: randomUUID(),
      word: "back",
      cue: "He will be back soon.",
      translation: "назад",
    };
    assert.equal(
      (await fetch(base + "/cards", json("POST", card))).status,
      401,
    );
    assert.equal(
      (await fetch(base + "/cards", json("POST", card, auth))).status,
      200,
    );
    assert.equal(
      (await fetch(base + "/cards", json("POST", card, auth))).status,
      200,
    );
    assert.equal(
      (
        await fetch(
          base + "/cards",
          json("POST", { ...card, id: randomUUID() }, auth),
        )
      ).status,
      409,
    );
    assert.equal((await saveSettings(false)).status, 200);
    assert.equal(
      (
        await fetch(
          base + "/cards",
          json(
            "POST",
            {
              ...card,
              id: randomUUID(),
              word: "will be back",
              translation: "повернеться",
            },
            auth,
          ),
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(
          base + "/cards",
          json(
            "POST",
            { ...card, id: randomUUID(), word: "soon", translation: "скоро" },
            auth,
          ),
        )
      ).status,
      200,
    );
    const rows = await pool.query(
      "SELECT english, example_en FROM cards WHERE collection_id = $1 ORDER BY english",
      [collectionId],
    );
    assert.deepEqual(rows.rows, [
      { english: "back", example_en: card.cue },
      { english: "soon", example_en: "" },
      { english: "will be back", example_en: "" },
    ]);
    await pool.query("DELETE FROM collections WHERE id = $1", [collectionId]);
    assert.deepEqual(await (await fetch(base + "/settings")).json(), {
      collectionId: null,
      includeCue: false,
    });
  },
);
