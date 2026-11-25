import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import pg from "pg";
const testUrl = process.env.TEST_DATABASE_URL;
test(
  "review mode migration preserves existing active sessions and progress",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex");
    const admin = new pg.Pool({ connectionString: testUrl });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: testUrl,
      options: `-c search_path=${schema}`,
    });
    t.after(async () => {
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    });
    for (const file of [
      "001_learning.sql",
      "002_song_storage.sql",
      "003_collection_revisions.sql",
      "004_flashcard_sessions.sql",
      "005_card_part_of_speech.sql",
    ])
      await pool.query(
        await readFile(
          new URL(`../migrations/${file}`, import.meta.url),
          "utf8",
        ),
      );
    const collection = randomUUID(),
      card = randomUUID(),
      session = randomUUID(),
      event = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Keep',ARRAY['en-to-uk'],now(),now())",
      [collection],
    );
    await pool.query(
      "INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,content_version) VALUES ($1,$2,'hope','надія',$3,1)",
      [card, collection, JSON.stringify({ english: [], ukrainian: [] })],
    );
    await pool.query(
      "INSERT INTO card_progress (card_id,direction,stage,review_count,lapses,content_version) VALUES ($1,'en-to-uk',2,1,0,1)",
      [card],
    );
    await pool.query(
      "INSERT INTO flashcard_sessions (id,collection_id,direction) VALUES ($1,$2,'en-to-uk')",
      [session, collection],
    );
    await pool.query(
      "INSERT INTO flashcard_session_cards (session_id,card_id,round,position,result,response_id) VALUES ($1,$2,1,0,'known',$3)",
      [session, card, event],
    );
    await pool.query(
      await readFile(
        new URL("../migrations/006_review_modes.sql", import.meta.url),
        "utf8",
      ),
    );
    const row = (
      await pool.query(
        "SELECT mode,scope,ended_early,round,completed_at FROM flashcard_sessions WHERE id=$1",
        [session],
      )
    ).rows[0];
    assert.deepEqual(row, {
      mode: "cards",
      scope: "all",
      ended_early: false,
      round: 1,
      completed_at: null,
    });
    const item = (
      await pool.query(
        "SELECT result,response_id,answer_text,overridden,saved_alternative FROM flashcard_session_cards WHERE session_id=$1",
        [session],
      )
    ).rows[0];
    assert.deepEqual(item, {
      result: "known",
      response_id: event,
      answer_text: null,
      overridden: false,
      saved_alternative: false,
    });
    assert.equal(
      (
        await pool.query("SELECT stage FROM card_progress WHERE card_id=$1", [
          card,
        ])
      ).rows[0].stage,
      2,
    );
  },
);
