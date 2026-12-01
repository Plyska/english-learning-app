import type { AnalysisMode } from "./analyze";
import { songLibraryApi } from "@/features/song-library";
import type { PendingAnalysis, SavedAnalysis } from "../lib/saved";

export type StoredSong = SavedAnalysis & { id: string; analysisId: string };

async function readResponse(response: Response) {
  const data: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof data.error === "string"
        ? data.error
        : "Не вдалося зв’язатися з базою даних.";
    throw new Error(message);
  }
  return data;
}

export async function loadLatestSong(
  signal?: AbortSignal,
): Promise<StoredSong | null> {
  const response = await fetch("/api/songs/latest", { signal });
  const data = (await readResponse(response)) as { song: StoredSong | null };
  return data.song;
}

export async function loadSong(
  id: string,
  signal?: AbortSignal,
): Promise<StoredSong> {
  const response = await fetch(`/api/songs/${encodeURIComponent(id)}`, {
    signal,
  });
  const data = (await readResponse(response)) as { song: StoredSong };
  return data.song;
}

export async function storeSong(
  song: SavedAnalysis,
  requestId: string,
  options: { mode?: AnalysisMode; legacy?: boolean },
  signal?: AbortSignal,
) {
  const response = await fetch("/api/songs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...song, requestId, ...options }),
    signal,
  });
  return (await readResponse(response)) as { id: string; imported: boolean };
}

// JSON objects from PostgreSQL may have a different key order.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function importBrowserSong(
  song: SavedAnalysis | PendingAnalysis,
  signal?: AbortSignal,
) {
  const payload = { lyrics: song.lyrics, result: song.result };
  const pending = "pending" in song ? song.pending : undefined;
  const saved =
    pending?.songId && pending.lyricsHash
      ? await (async () => {
          const result = await songLibraryApi.saveAnalysis(
            pending.songId!,
            payload.lyrics,
            pending.lyricsHash!,
            payload.result,
            pending.requestId,
            pending.mode,
            signal,
          );
          return (
            await songLibraryApi.analysis(result.id, result.analysisId, signal)
          ).analysis;
        })()
      : await (async () => {
          const result = await storeSong(
            payload,
            pending?.requestId ?? crypto.randomUUID(),
            pending ? { mode: pending.mode } : { legacy: true },
            signal,
          );
          return loadSong(result.id, signal);
        })();
  if (
    canonical({ lyrics: saved.lyrics, result: saved.result }) !==
    canonical(payload)
  ) {
    throw new Error("Збережені дані не збігаються з браузерним розбором.");
  }
  return saved;
}
