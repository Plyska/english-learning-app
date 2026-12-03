import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  createCardInTransaction,
  createCollection,
} from "../collections/repository.js";

export async function saveSubtitleCard(
  pool: Pool,
  input: { id: string; word: string; cue: string; translation: string },
) {
  for (let attempt = 0; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO subtitle_settings (singleton) VALUES (true) ON CONFLICT (singleton) DO NOTHING",
      );
      const settings = await client.query<{
        collection_id: string | null;
        default_collection_id: string | null;
        include_cue: boolean;
      }>(
        "SELECT collection_id, default_collection_id, include_cue FROM subtitle_settings WHERE singleton = true FOR UPDATE",
      );
      const current = settings.rows[0]!;
      let collectionId = current.collection_id ?? current.default_collection_id;
      if (!collectionId) {
        collectionId = randomUUID();
        await createCollection(client, collectionId, {
          title: "Слова з субтитрів",
          description: "",
          enabledDirections: ["en-to-uk", "uk-to-en"],
        });
        await client.query(
          "UPDATE subtitle_settings SET default_collection_id = $1 WHERE singleton = true",
          [collectionId],
        );
      }
      const saved = await createCardInTransaction(
        client,
        collectionId,
        input.id,
        {
          english: input.word,
          ukrainian: input.translation,
          acceptedAnswers: { english: [], ukrainian: [] },
          exampleEn: current.include_cue ? input.cue : "",
          exampleUk: "",
          note: "",
          tags: [],
        },
        false,
      );
      if (!saved) throw new Error("Subtitle collection no longer exists");
      await client.query("COMMIT");
      return saved;
    } catch (error) {
      await client.query("ROLLBACK");
      if (
        attempt < 2 &&
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error.code === "40P01" || error.code === "40001")
      )
        continue;
      throw error;
    } finally {
      client.release();
    }
  }
}
