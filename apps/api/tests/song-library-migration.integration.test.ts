import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import pg from "pg";
const testUrl = process.env.TEST_DATABASE_URL;
test(
  "song library migration preserves legacy analyses and original lyrics",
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
      "007_mixed_directions.sql",
    ])
      await pool.query(
        await readFile(
          new URL(`../migrations/${file}`, import.meta.url),
          "utf8",
        ),
      );
    const id = randomUUID(),
      analysis = randomUUID(),
      lyrics = "First line\nSecond line",
      hash = createHash("sha256").update(lyrics).digest("hex"),
      content = { summaryUk: "Тест", vocabulary: [], grammar: [], subtext: [] };
    await pool.query(
      "INSERT INTO songs (id,title,artist,lyrics,lyrics_hash,created_at,updated_at) VALUES ($1,'','',$2,$3,now(),now())",
      [id, lyrics, hash],
    );
    await pool.query(
      "INSERT INTO song_analyses (id,song_id,lyrics_hash,level,mode,model,prompt_version,schema_version,created_at,analysis,rejected_quotes) VALUES ($1,$2,$3,'B2+',NULL,'legacy',NULL,1,now(),$4,0)",
      [analysis, id, hash, JSON.stringify(content)],
    );
    await pool.query(
      await readFile(
        new URL("../migrations/008_song_library.sql", import.meta.url),
        "utf8",
      ),
    );
    const row = (
      await pool.query(
        "SELECT s.lyrics,s.revision,a.lyrics_snapshot,a.analysis FROM songs s JOIN song_analyses a ON a.song_id=s.id WHERE s.id=$1",
        [id],
      )
    ).rows[0];
    assert.equal(row.lyrics, lyrics);
    assert.equal(row.revision, 1);
    assert.equal(row.lyrics_snapshot, lyrics);
    assert.deepEqual(row.analysis, content);
    await pool.query(
      "UPDATE songs SET spotify_url='https://open.spotify.com/track/6rqhFgbbKwnb9MLmUQDhG6',lyrics='' WHERE id=$1",
      [id],
    );
    assert.equal(
      (
        await pool.query(
          "SELECT lyrics_snapshot FROM song_analyses WHERE id=$1",
          [analysis],
        )
      ).rows[0].lyrics_snapshot,
      lyrics,
    );
  },
);
