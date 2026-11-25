import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import pg from "pg";
const testUrl = process.env.TEST_DATABASE_URL;
test(
  "mixed direction migration preserves active session and historical response direction",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex"),
      admin = new pg.Pool({ connectionString: testUrl });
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
      "006_review_modes.sql",
    ])
      await pool.query(
        await readFile(
          new URL(`../migrations/${file}`, import.meta.url),
          "utf8",
        ),
      );
    const collection = randomUUID(),
      first = randomUUID(),
      second = randomUUID(),
      session = randomUUID(),
      event = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Keep',ARRAY['en-to-uk'],now(),now())",
      [collection],
    );
    await pool.query(
      "INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,content_version) VALUES ($1,$3,'a','а',$4,1),($2,$3,'b','б',$4,1)",
      [
        first,
        second,
        collection,
        JSON.stringify({ english: [], ukrainian: [] }),
      ],
    );
    await pool.query(
      "INSERT INTO flashcard_sessions (id,collection_id,direction) VALUES ($1,$2,'en-to-uk')",
      [session, collection],
    );
    await pool.query(
      "INSERT INTO review_events (id,session_id,card_id,collection_id,direction,mode,result,reviewed_at,local_date,time_zone,duration_ms,schedule_changed) VALUES ($1,$2,$3,$4,'uk-to-en','review','correct',now(),current_date,'UTC',0,true)",
      [event, session, first, collection],
    );
    await pool.query(
      "INSERT INTO flashcard_session_cards (session_id,card_id,round,position,result,response_id) VALUES ($1,$2,1,0,'known',$4),($1,$3,1,1,NULL,NULL)",
      [session, first, second, event],
    );
    await pool.query(
      await readFile(
        new URL("../migrations/007_mixed_directions.sql", import.meta.url),
        "utf8",
      ),
    );
    const items = (
      await pool.query(
        "SELECT card_id,direction,result,response_id FROM flashcard_session_cards WHERE session_id=$1 ORDER BY position",
        [session],
      )
    ).rows;
    assert.deepEqual(items, [
      {
        card_id: first,
        direction: "uk-to-en",
        result: "known",
        response_id: event,
      },
      {
        card_id: second,
        direction: "en-to-uk",
        result: null,
        response_id: null,
      },
    ]);
    assert.equal(
      (
        await pool.query(
          "SELECT direction_mode FROM flashcard_sessions WHERE id=$1",
          [session],
        )
      ).rows[0].direction_mode,
      "single",
    );
  },
);
