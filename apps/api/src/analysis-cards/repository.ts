import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type {
  AnalysisCardBatch,
  AnalysisCardBatchResult,
  AnalysisCardSource,
  SongAnalysisContent,
} from "@english/contracts";
import { normalizeCardText } from "./schemas.js";

export class AnalysisCardsError extends Error {
  constructor(
    public code:
      "missing" | "item" | "duplicate" | "stale" | "request_conflict",
  ) {
    super(code);
  }
}

export async function saveAnalysisCards(
  pool: Pool,
  songId: string,
  analysisId: string,
  input: AnalysisCardBatch,
) {
  const hash = createHash("sha256")
    .update(JSON.stringify({ songId, analysisId, input }))
    .digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `analysis-cards:${input.requestId}`,
    ]);
    const previous = await client.query<{
      request_hash: string;
      result: AnalysisCardBatchResult;
    }>("SELECT request_hash,result FROM analysis_card_batches WHERE id=$1", [
      input.requestId,
    ]);
    if (previous.rows[0]) {
      if (previous.rows[0].request_hash !== hash)
        throw new AnalysisCardsError("request_conflict");
      await client.query("COMMIT");
      return { ...previous.rows[0].result, replayed: true };
    }
    const { collectionId } = input.target;
    if (input.target.kind === "new") {
      const created = await client.query(
        "INSERT INTO collections (id,title,description,enabled_directions,created_at,updated_at) VALUES ($1,$2,'',ARRAY['en-to-uk'],now(),now()) ON CONFLICT DO NOTHING",
        [collectionId, input.target.title],
      );
      if (!created.rowCount) throw new AnalysisCardsError("stale");
    }
    const collection = await client.query<{
      enabled_directions: ("en-to-uk" | "uk-to-en")[];
    }>("SELECT enabled_directions FROM collections WHERE id=$1 FOR UPDATE", [
      collectionId,
    ]);
    if (!collection.rows[0]) throw new AnalysisCardsError("missing");
    const analysis = await client.query<{
      analysis: SongAnalysisContent;
      lyrics: string | null;
      title: string;
      artist: string;
    }>(
      `SELECT a.analysis,COALESCE(a.lyrics_snapshot,CASE WHEN a.lyrics_hash=s.lyrics_hash THEN s.lyrics END) AS lyrics,s.title,s.artist
       FROM song_analyses a JOIN songs s ON s.id=a.song_id WHERE a.id=$1 AND s.id=$2 FOR SHARE OF a,s`,
      [analysisId, songId],
    );
    const original = analysis.rows[0];
    if (!original?.lyrics) throw new AnalysisCardsError("missing");
    const items = new Map<string, string>(
      (["vocabulary", "grammar", "subtext"] as const).flatMap((category) =>
        original.analysis[category].map(
          (item, index) => [`${category}:${index}`, item.quote] as const,
        ),
      ),
    );
    type Existing = {
      id: string;
      english: string;
      ukrainian: string;
      revision: number;
    };
    const existing = (
      await client.query<Existing>(
        "SELECT id,english,ukrainian,revision FROM cards WHERE collection_id=$1",
        [collectionId],
      )
    ).rows;
    const result: AnalysisCardBatchResult = {
      collectionId,
      direction: collection.rows[0].enabled_directions[0],
      cardIds: [],
      added: 0,
      merged: 0,
      skipped: 0,
    };
    for (const draft of input.cards) {
      const quote = items.get(draft.itemId);
      if (!quote || !original.lyrics.includes(quote))
        throw new AnalysisCardsError("item");
      if (draft.action === "skip") {
        result.skipped++;
        continue;
      }
      const expression = normalizeCardText(draft.english);
      const meaning = normalizeCardText(draft.ukrainian);
      const related = existing.filter(
        (card) => normalizeCardText(card.english) === expression,
      );
      const exact = related.filter(
        (card) => normalizeCardText(card.ukrainian) === meaning,
      );
      const source: AnalysisCardSource = {
        kind: "song",
        songId,
        analysisId,
        itemId: draft.itemId,
        quote,
        title: original.title,
        artist: original.artist,
        exampleEn: draft.exampleEn,
        exampleUk: draft.exampleUk,
        note: draft.note,
      };
      const cardSource = {
        kind: "song",
        songId,
        analysisId,
        itemId: draft.itemId,
        quote,
      };
      let cardId: string;
      if (draft.action === "merge") {
        const target = exact.find((card) => card.id === draft.merge?.cardId);
        if (!target || target.revision !== draft.merge?.revision)
          throw new AnalysisCardsError("stale");
        cardId = target.id;
        // Enrich missing context and preserve the existing content and learning schedule.
        await client.query(
          `UPDATE cards SET example_en=COALESCE(NULLIF(example_en,''),$1),example_uk=COALESCE(NULLIF(example_uk,''),$2),
           note=COALESCE(NULLIF(note,''),$3),source=COALESCE(source,$4::jsonb),revision=revision+1 WHERE id=$5`,
          [
            draft.exampleEn,
            draft.exampleUk,
            draft.note,
            JSON.stringify(cardSource),
            cardId,
          ],
        );
        result.merged++;
      } else {
        if (exact.length || (related.length && draft.action !== "separate"))
          throw new AnalysisCardsError("duplicate");
        cardId = randomUUID();
        await client.query(
          `INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,example_en,example_uk,note,source,content_version)
           VALUES ($1,$2,$3,$4,'{"english":[],"ukrainian":[]}'::jsonb,$5,$6,$7,$8,1)`,
          [
            cardId,
            collectionId,
            draft.english,
            draft.ukrainian,
            draft.exampleEn,
            draft.exampleUk,
            draft.note,
            JSON.stringify(cardSource),
          ],
        );
        existing.push({
          id: cardId,
          english: draft.english,
          ukrainian: draft.ukrainian,
          revision: 1,
        });
        result.added++;
      }
      await client.query(
        `INSERT INTO card_song_sources (card_id,analysis_id,item_id,source) VALUES ($1,$2,$3,$4)
         ON CONFLICT (card_id,analysis_id,item_id) DO UPDATE SET source=EXCLUDED.source`,
        [cardId, analysisId, draft.itemId, JSON.stringify(source)],
      );
      if (!result.cardIds.includes(cardId)) result.cardIds.push(cardId);
    }
    await client.query(
      "UPDATE collections SET revision=revision+1,updated_at=now() WHERE id=$1",
      [collectionId],
    );
    await client.query(
      "INSERT INTO analysis_card_batches (id,request_hash,result) VALUES ($1,$2,$3)",
      [input.requestId, hash, JSON.stringify(result)],
    );
    await client.query("COMMIT");
    return { ...result, replayed: false };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
