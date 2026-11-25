import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import pg from "pg";
const testUrl = process.env.TEST_DATABASE_URL;

test(
  "part of speech migration classifies only unambiguous known tags",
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
    ]) {
      await pool.query(
        await readFile(
          new URL(`../migrations/${file}`, import.meta.url),
          "utf8",
        ),
      );
    }
    const collection = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Migration',ARRAY['en-to-uk'],now(),now())",
      [collection],
    );
    const fixtures = [
      {
        id: randomUUID(),
        tags: ["Phrasal Verb", "communication"],
        expected: "phrase",
      },
      { id: randomUUID(), tags: [" noun ", "N."], expected: "noun" },
      { id: randomUUID(), tags: ["adjective"], expected: "adj" },
      { id: randomUUID(), tags: ["verb"], expected: "verb" },
      { id: randomUUID(), tags: ["noun", "verb"], expected: null },
      { id: randomUUID(), tags: ["music"], expected: null },
    ];
    for (const entry of fixtures)
      await pool.query(
        "INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,content_version,tags) VALUES ($1,$2,'test','тест',$3,1,$4)",
        [
          entry.id,
          collection,
          JSON.stringify({ english: [], ukrainian: [] }),
          entry.tags,
        ],
      );
    await pool.query(
      "INSERT INTO card_progress (card_id,direction,stage,review_count,lapses,content_version) VALUES ($1,'en-to-uk',3,2,0,1)",
      [fixtures[0].id],
    );
    await pool.query(
      await readFile(
        new URL("../migrations/005_card_part_of_speech.sql", import.meta.url),
        "utf8",
      ),
    );
    for (const entry of fixtures) {
      const row = (
        await pool.query(
          "SELECT part_of_speech,tags,content_version,revision FROM cards WHERE id=$1",
          [entry.id],
        )
      ).rows[0];
      assert.equal(row.part_of_speech, entry.expected);
      assert.deepEqual(row.tags, entry.tags);
      assert.equal(row.content_version, 1);
      assert.equal(row.revision, 1);
    }
    assert.equal(
      (
        await pool.query("SELECT stage FROM card_progress WHERE card_id=$1", [
          fixtures[0].id,
        ])
      ).rows[0].stage,
      3,
    );
    await assert.rejects(
      pool.query("UPDATE cards SET part_of_speech='invalid' WHERE id=$1", [
        fixtures[0].id,
      ]),
      { code: "23514" },
    );
  },
);
