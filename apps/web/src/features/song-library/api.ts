import type {
  AnalysisMode,
  AnalysisResult,
} from "@/features/song-analysis/api/analyze";
export type LibrarySong = {
  id: string;
  title: string;
  artist: string;
  spotifyUrl: string | null;
  lyrics: string;
  lyricsHash: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  analysis: null | {
    id: string;
    stale: boolean;
    available: boolean;
    model: string;
    mode: string | null;
    createdAt: string;
  };
};
export type LibrarySongInput = {
  title: string;
  artist: string;
  spotifyUrl: string | null;
  lyrics: string;
};
export type LibraryAnalysisSummary = {
  id: string;
  mode: AnalysisMode | null;
  model: string;
  createdAt: string;
  stale: boolean;
  available: boolean;
};
export type LibraryAnalysis = {
  id: string;
  analysisId: string;
  stale: boolean;
  lyrics: string;
  result: AnalysisResult;
};
export class LibraryApiError extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/song-library${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  };
  if (!response.ok)
    throw new LibraryApiError(
      body.error ?? "Не вдалося звернутися до бази даних.",
      body.code,
    );
  return body as T;
}
export const songLibraryApi = {
  list: (query = "", signal?: AbortSignal) =>
    request<{ songs: LibrarySong[] }>(`?q=${encodeURIComponent(query)}`, {
      signal,
    }),
  get: (id: string, signal?: AbortSignal) =>
    request<{ song: LibrarySong }>(`/${encodeURIComponent(id)}`, { signal }),
  create: (id: string, input: LibrarySongInput) =>
    request<{ song: LibrarySong }>("", {
      method: "POST",
      body: JSON.stringify({ id, ...input }),
    }),
  update: (song: LibrarySong, input: LibrarySongInput) =>
    request<{ song: LibrarySong }>(`/${song.id}`, {
      method: "PUT",
      body: JSON.stringify({ ...input, revision: song.revision }),
    }),
  analyses: (id: string, signal?: AbortSignal) =>
    request<{ analyses: LibraryAnalysisSummary[] }>(`/${id}/analyses`, {
      signal,
    }),
  analysis: (id: string, analysisId?: string, signal?: AbortSignal) =>
    request<{ analysis: LibraryAnalysis }>(
      `/${id}/analyses/${analysisId ?? "latest"}`,
      { signal },
    ),
  saveAnalysis: (
    songId: string,
    lyrics: string,
    lyricsHash: string,
    result: AnalysisResult,
    requestId: string,
    mode: AnalysisMode,
    signal?: AbortSignal,
  ) =>
    request<{ id: string; analysisId: string; created: boolean }>(
      `/${songId}/analyses`,
      {
        method: "POST",
        body: JSON.stringify({ lyrics, lyricsHash, result, requestId, mode }),
        signal,
      },
    ),
};
export function libraryError(error: unknown) {
  return error instanceof TypeError
    ? "Не вдалося з’єднатися із сервером."
    : error instanceof Error
      ? error.message
      : "Не вдалося виконати дію.";
}
