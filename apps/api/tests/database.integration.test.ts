import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import pg from "pg";
import { migrateDatabase } from "../src/db/migrate.js";
import { app } from "../src/app.js";
import { closeDatabasePool } from "../src/db/pool.js";

const testUrl = process.env.TEST_DATABASE_URL;

test(
  "migrations are transactional, concurrent-safe and enforce relational constraints",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex");
    const admin = new pg.Pool({ connectionString: testUrl });
    await admin.query('CREATE SCHEMA "' + schema + '"');
    const pool = new pg.Pool({
      connectionString: testUrl,
      options: "-c search_path=" + schema,
    });
    t.after(async () => {
      await pool.end();
      try {
        await admin.query('DROP SCHEMA "' + schema + '" CASCADE');
      } finally {
        await admin.end();
      }
    });
    const results = await Promise.all([
      migrateDatabase(pool),
      migrateDatabase(pool),
    ]);
    assert.deepEqual(results.flat(), [
      "001_learning.sql",
      "002_song_storage.sql",
      "003_collection_revisions.sql",
      "004_flashcard_sessions.sql",
      "005_card_part_of_speech.sql",
      "006_review_modes.sql",
      "007_mixed_directions.sql",
      "008_song_library.sql",
      "009_analysis_cards.sql",
      "010_subtitle_settings.sql",
      "011_subtitle_default_collection.sql",
    ]);
    assert.deepEqual(await migrateDatabase(pool), []);
    const collection = randomUUID();
    const card = randomUUID();
    const word = randomUUID();
    const now = new Date().toISOString();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,$2,$3,$4,$4)",
      [collection, "Test", ["en-to-uk"], now],
    );
    await pool.query(
      "INSERT INTO vocabulary_words (id,english,ukrainian,created_at,updated_at) VALUES ($1,$2,$3,$4,$4)",
      [word, "hope", "надія", now],
    );
    await pool.query(
      "INSERT INTO cards (id,collection_id,word_id,english,ukrainian,accepted_answers,content_version) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [
        card,
        collection,
        word,
        "hope",
        "надія",
        JSON.stringify({ english: [], ukrainian: [] }),
        1,
      ],
    );
    await pool.query(
      "INSERT INTO card_progress (card_id,direction,stage,review_count,lapses,content_version) VALUES ($1,$2,$3,$4,$5,$6)",
      [card, "en-to-uk", 4, 1, 0, 1],
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO card_progress (card_id,direction,stage,review_count,lapses,content_version) VALUES ($1,$2,$3,$4,$5,$6)",
        [card, "en-to-uk", 4, 1, 0, 1],
      ),
      { code: "23505" },
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO card_progress (card_id,direction,stage,review_count,lapses,content_version) VALUES ($1,$2,$3,$4,$5,$6)",
        [card, "uk-to-en", 6, 1, 0, 1],
      ),
      { code: "23514" },
    );
    const event = randomUUID();
    await pool.query(
      "INSERT INTO review_events (id,session_id,card_id,collection_id,direction,mode,result,reviewed_at,local_date,time_zone,duration_ms,schedule_changed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
      [
        event,
        randomUUID(),
        card,
        collection,
        "en-to-uk",
        "review",
        "correct",
        now,
        "2026-11-20",
        "Europe/Prague",
        1000,
        true,
      ],
    );
    await pool.query("DELETE FROM collections WHERE id=$1", [collection]);
    assert.equal(
      (await pool.query("SELECT id FROM cards WHERE id=$1", [card])).rowCount,
      0,
    );
    assert.equal(
      (await pool.query("SELECT id FROM review_events WHERE id=$1", [event]))
        .rowCount,
      1,
    );
    await pool.query(
      "UPDATE schema_migrations SET checksum='changed' WHERE name='001_learning.sql'",
    );
    await assert.rejects(
      migrateDatabase(pool),
      /Migration history does not match/,
    );
    assert.equal(
      (await pool.query("SELECT COUNT(*)::int AS count FROM vocabulary_words"))
        .rows[0].count,
      1,
    );
  },
);

test(
  "database health checks real connectivity without disclosing the connection string",
  { skip: !testUrl },
  async (t) => {
    const previous = process.env.DATABASE_URL;
    process.env.DATABASE_URL = testUrl;
    const server = app.listen(0, "127.0.0.1");
    t.after(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await closeDatabasePool();
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    });
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/health/database`,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  },
);

test(
  "a failed migration rolls back all earlier statements",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex");
    const admin = new pg.Pool({ connectionString: testUrl });
    await admin.query('CREATE SCHEMA "' + schema + '"');
    const pool = new pg.Pool({
      connectionString: testUrl,
      options: "-c search_path=" + schema,
    });
    t.after(async () => {
      await pool.end();
      try {
        await admin.query('DROP SCHEMA "' + schema + '" CASCADE');
      } finally {
        await admin.end();
      }
    });

    await pool.query("CREATE TABLE vocabulary_words (sentinel text)");
    await assert.rejects(migrateDatabase(pool), { code: "42P07" });
    const tables = await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename",
      [schema],
    );
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      ["vocabulary_words"],
    );
  },
);
