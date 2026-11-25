import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { SavedSong } from "../songs/repository.js";

export type SongInput = {
  title: string;
  artist: string;
  spotifyUrl: string | null;
  lyrics: string;
};
export type AnalysisInput = SavedSong & {
  requestId: string;
  lyricsHash: string;
  mode: "standard" | "deep";
};
export class LibraryError extends Error {
  constructor(
    public kind: "missing" | "stale" | "conflict" | "analysis_missing",
  ) {
    super(kind);
  }
}
const hashLyrics = (lyrics: string) =>
  createHash("sha256").update(lyrics).digest("hex");
function requestHash(input: AnalysisInput) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        lyrics: input.lyrics,
        result: input.result,
        mode: input.mode,
      }),
    )
    .digest("hex");
}
type SongRow = {
  id: string;
  title: string;
  artist: string;
  spotify_url: string | null;
  lyrics: string;
  lyrics_hash: string;
  revision: number;
  created_at: Date;
  updated_at: Date;
  analysis_id: string | null;
  analysis_hash: string | null;
  analysis_snapshot: string | null;
  analysis_model: string | null;
  analysis_mode: string | null;
  analysis_created_at: Date | null;
};
const selectSong = `SELECT s.*, a.id AS analysis_id,a.lyrics_hash AS analysis_hash,a.lyrics_snapshot AS analysis_snapshot,a.model AS analysis_model,a.mode AS analysis_mode,a.created_at AS analysis_created_at
  FROM songs s LEFT JOIN LATERAL (SELECT id,lyrics_hash,lyrics_snapshot,model,mode,created_at FROM song_analyses WHERE song_id=s.id ORDER BY created_at DESC,id DESC LIMIT 1) a ON true`;
function songFromRow(row: SongRow) {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    spotifyUrl: row.spotify_url,
    lyrics: row.lyrics,
    lyricsHash: row.lyrics_hash,
    revision: row.revision,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    analysis: row.analysis_id
      ? {
          id: row.analysis_id,
          stale: row.analysis_hash !== row.lyrics_hash,
          available:
            row.analysis_snapshot !== null ||
            row.analysis_hash === row.lyrics_hash,
          model: row.analysis_model,
          mode: row.analysis_mode,
          createdAt: row.analysis_created_at!.toISOString(),
        }
      : null,
  };
}
async function transaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function listSongs(pool: Pool, query: string) {
  const result = await pool.query<SongRow>(
    `${selectSong} WHERE $1='' OR strpos(lower(s.title),lower($1))>0 OR strpos(lower(s.artist),lower($1))>0 ORDER BY s.updated_at DESC,s.id DESC`,
    [query],
  );
  return result.rows.map(songFromRow);
}
export async function getLibrarySong(pool: Pool, id: string) {
  const result = await pool.query<SongRow>(`${selectSong} WHERE s.id=$1`, [id]);
  return result.rows[0] ? songFromRow(result.rows[0]) : null;
}
export async function createLibrarySong(
  pool: Pool,
  id: string,
  input: SongInput,
) {
  const result = await pool.query<SongRow>(
    `INSERT INTO songs (id,title,artist,spotify_url,lyrics,lyrics_hash,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,now(),now()) ON CONFLICT (id) DO NOTHING RETURNING *`,
    [
      id,
      input.title,
      input.artist,
      input.spotifyUrl,
      input.lyrics,
      hashLyrics(input.lyrics),
    ],
  );
  if (!result.rows[0]) {
    const existing = await getLibrarySong(pool, id);
    if (
      !existing ||
      existing.title !== input.title ||
      existing.artist !== input.artist ||
      existing.spotifyUrl !== input.spotifyUrl ||
      existing.lyrics !== input.lyrics
    )
      throw new LibraryError("conflict");
    return { song: existing, created: false };
  }
  return { song: (await getLibrarySong(pool, id))!, created: true };
}
export async function updateLibrarySong(
  pool: Pool,
  id: string,
  revision: number,
  input: SongInput,
) {
  return transaction(pool, async (client) => {
    const current = await client.query<{
      revision: number;
      title: string;
      artist: string;
      spotify_url: string | null;
      lyrics: string;
    }>(
      "SELECT revision,title,artist,spotify_url,lyrics FROM songs WHERE id=$1 FOR UPDATE",
      [id],
    );
    if (!current.rows[0]) throw new LibraryError("missing");
    if (current.rows[0].revision !== revision) {
      const row = current.rows[0];
      if (
        row.revision !== revision + 1 ||
        row.title !== input.title ||
        row.artist !== input.artist ||
        row.spotify_url !== input.spotifyUrl ||
        row.lyrics !== input.lyrics
      )
        throw new LibraryError("stale");
      const replay = await client.query<SongRow>(
        `${selectSong} WHERE s.id=$1`,
        [id],
      );
      return songFromRow(replay.rows[0]);
    }
    await client.query(
      "UPDATE songs SET title=$1,artist=$2,spotify_url=$3,lyrics=$4,lyrics_hash=$5,revision=revision+1,updated_at=now() WHERE id=$6",
      [
        input.title,
        input.artist,
        input.spotifyUrl,
        input.lyrics,
        hashLyrics(input.lyrics),
        id,
      ],
    );
    const result = await client.query<SongRow>(`${selectSong} WHERE s.id=$1`, [
      id,
    ]);
    return songFromRow(result.rows[0]);
  });
}
export async function listLibraryAnalyses(pool: Pool, songId: string) {
  const song = await pool.query("SELECT id FROM songs WHERE id=$1", [songId]);
  if (!song.rowCount) throw new LibraryError("missing");
  const result = await pool.query<{
    id: string;
    mode: "standard" | "deep" | null;
    model: string;
    created_at: Date;
    stale: boolean;
    available: boolean;
  }>(
    `SELECT a.id,a.mode,a.model,a.created_at,
      a.lyrics_hash <> s.lyrics_hash AS stale,
      (a.lyrics_snapshot IS NOT NULL OR a.lyrics_hash=s.lyrics_hash) AS available
     FROM song_analyses a JOIN songs s ON s.id=a.song_id
     WHERE a.song_id=$1 ORDER BY a.created_at DESC,a.id DESC`,
    [songId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    mode: row.mode,
    model: row.model,
    createdAt: row.created_at.toISOString(),
    stale: row.stale,
    available: row.available,
  }));
}
type AnalysisRow = {
  song_id: string;
  lyrics_snapshot: string | null;
  lyrics_hash: string;
  song_lyrics: string;
  song_hash: string;
  model: string;
  analysis: SavedSong["result"]["analysis"];
  rejected_quotes: number;
  prompt_version: string | null;
  id: string;
};
export async function getLibraryAnalysis(
  pool: Pool,
  songId: string,
  analysisId?: string,
) {
  const result = await pool.query<AnalysisRow>(
    `SELECT a.id,a.song_id,a.lyrics_snapshot,a.lyrics_hash,s.lyrics AS song_lyrics,s.lyrics_hash AS song_hash,a.model,a.analysis,a.rejected_quotes,a.prompt_version
    FROM song_analyses a JOIN songs s ON s.id=a.song_id WHERE a.song_id=$1 AND ($2::uuid IS NULL OR a.id=$2) ORDER BY a.created_at DESC,a.id DESC LIMIT 1`,
    [songId, analysisId ?? null],
  );
  const row = result.rows[0];
  if (!row) throw new LibraryError("analysis_missing");
  const lyrics =
    row.lyrics_snapshot ??
    (row.lyrics_hash === row.song_hash ? row.song_lyrics : null);
  if (lyrics === null) throw new LibraryError("analysis_missing");
  return {
    id: row.song_id,
    analysisId: row.id,
    stale: row.lyrics_hash !== row.song_hash,
    lyrics,
    result: {
      model: row.model,
      analysis: row.analysis,
      rejectedQuotes: row.rejected_quotes,
      ...(row.prompt_version ? { promptVersion: row.prompt_version } : {}),
    },
  };
}
export async function attachAnalysis(
  pool: Pool,
  songId: string,
  input: AnalysisInput,
) {
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      input.requestId,
    ]);
    const song = await client.query<{ lyrics: string; lyrics_hash: string }>(
      "SELECT lyrics,lyrics_hash FROM songs WHERE id=$1 FOR UPDATE",
      [songId],
    );
    if (!song.rows[0]) throw new LibraryError("missing");
    const expectedHash = requestHash(input);
    const existing = await client.query<{
      song_id: string;
      request_hash: string | null;
    }>("SELECT song_id,request_hash FROM song_analyses WHERE id=$1", [
      input.requestId,
    ]);
    if (existing.rows[0]) {
      if (
        existing.rows[0].song_id !== songId ||
        existing.rows[0].request_hash !== expectedHash
      )
        throw new LibraryError("conflict");
      return { id: songId, analysisId: input.requestId, created: false };
    }
    if (
      hashLyrics(input.lyrics) !== input.lyricsHash ||
      song.rows[0].lyrics_hash !== input.lyricsHash ||
      song.rows[0].lyrics !== input.lyrics
    )
      throw new LibraryError("stale");
    await client.query(
      `INSERT INTO song_analyses (id,song_id,lyrics_hash,level,mode,model,prompt_version,schema_version,created_at,analysis,rejected_quotes,request_hash,lyrics_snapshot) VALUES ($1,$2,$3,'B2+',$4,$5,$6,1,now(),$7,$8,$9,$10)`,
      [
        input.requestId,
        songId,
        input.lyricsHash,
        input.mode,
        input.result.model,
        input.result.promptVersion ?? null,
        JSON.stringify(input.result.analysis),
        input.result.rejectedQuotes,
        expectedHash,
        input.lyrics,
      ],
    );
    await client.query("UPDATE songs SET updated_at=now() WHERE id=$1", [
      songId,
    ]);
    return { id: songId, analysisId: input.requestId, created: true };
  });
}
