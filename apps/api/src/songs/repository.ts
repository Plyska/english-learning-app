import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type { SongAnalysisContent } from "@english/contracts";

export type SavedSong = {
  lyrics: string;
  result: {
    model: string;
    analysis: SongAnalysisContent;
    rejectedQuotes: number;
    promptVersion?: string;
  };
};

export type SaveSong = SavedSong & {
  requestId: string;
  mode?: "standard" | "deep";
  legacy?: boolean;
};

type SongRow = {
  analysis_id: string;
  id: string;
  lyrics: string;
  model: string;
  analysis: SongAnalysisContent;
  rejected_quotes: number;
  prompt_version: string | null;
};

function toSavedSong(row: SongRow) {
  return {
    id: row.id,
    analysisId: row.analysis_id,
    lyrics: row.lyrics,
    result: {
      model: row.model,
      analysis: row.analysis,
      rejectedQuotes: row.rejected_quotes,
      ...(row.prompt_version ? { promptVersion: row.prompt_version } : {}),
    },
  };
}

export async function getLatestSong(pool: Pool) {
  const result = await pool.query<SongRow>(
    `SELECT s.id, a.id AS analysis_id, COALESCE(a.lyrics_snapshot, s.lyrics) AS lyrics, a.model, a.analysis, a.rejected_quotes, a.prompt_version
     FROM songs s JOIN song_analyses a ON a.song_id = s.id
     WHERE a.lyrics_snapshot IS NOT NULL OR a.lyrics_hash=s.lyrics_hash
     ORDER BY a.created_at DESC, a.id DESC LIMIT 1`,
  );
  return result.rows[0] ? toSavedSong(result.rows[0]) : null;
}

export async function getSong(pool: Pool, id: string) {
  const result = await pool.query<SongRow>(
    `SELECT s.id, a.id AS analysis_id, COALESCE(a.lyrics_snapshot, s.lyrics) AS lyrics, a.model, a.analysis, a.rejected_quotes, a.prompt_version
     FROM songs s JOIN song_analyses a ON a.song_id = s.id
     WHERE s.id = $1 AND (a.lyrics_snapshot IS NOT NULL OR a.lyrics_hash=s.lyrics_hash) ORDER BY a.created_at DESC, a.id DESC LIMIT 1`,
    [id],
  );
  return result.rows[0] ? toSavedSong(result.rows[0]) : null;
}

export async function saveSong(pool: Pool, input: SaveSong) {
  const normalized = JSON.stringify({
    lyrics: input.lyrics,
    result: input.result,
    mode: input.mode ?? null,
  });
  const requestHash = createHash("sha256").update(normalized).digest("hex");
  const legacyHash = input.legacy ? requestHash : null;
  const lyricsHash = createHash("sha256").update(input.lyrics).digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (legacyHash) {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        legacyHash,
      ]);
      const existingLegacy = await client.query<{ song_id: string }>(
        "SELECT song_id FROM song_analyses WHERE legacy_hash = $1",
        [legacyHash],
      );
      if (existingLegacy.rows[0]) {
        await client.query("COMMIT");
        return { id: existingLegacy.rows[0].song_id, imported: false };
      }
    }
    const insertSong = await client.query(
      `INSERT INTO songs (id, title, artist, lyrics, lyrics_hash, created_at, updated_at)
       VALUES ($1, '', '', $2, $3, now(), now()) ON CONFLICT (id) DO NOTHING`,
      [input.requestId, input.lyrics, lyricsHash],
    );
    if (insertSong.rowCount === 0) {
      const existing = await client.query<{ request_hash: string | null }>(
        "SELECT request_hash FROM song_analyses WHERE id = $1",
        [input.requestId],
      );
      if (existing.rows[0]?.request_hash !== requestHash) {
        await client.query("ROLLBACK");
        return { conflict: true as const };
      }
      await client.query("COMMIT");
      return { id: input.requestId, imported: false };
    }
    await client.query(
      `INSERT INTO song_analyses
       (id, song_id, lyrics_hash, level, mode, model, prompt_version, schema_version, created_at, analysis, rejected_quotes, request_hash, legacy_hash, lyrics_snapshot)
       VALUES ($1, $1, $2, 'B2+', $3, $4, $5, 1, now(), $6, $7, $8, $9, $10)`,
      [
        input.requestId,
        lyricsHash,
        input.mode ?? null,
        input.result.model,
        input.result.promptVersion ?? null,
        JSON.stringify(input.result.analysis),
        input.result.rejectedQuotes,
        requestHash,
        legacyHash,
        input.lyrics,
      ],
    );
    await client.query("COMMIT");
    return { id: input.requestId, imported: true };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
