import type {
  SongAnalysisContent,
  SongAnalysisMode,
  SongAnalysisRequest,
  SongAnalysisResponse,
} from "@english/contracts";

export type AnalysisMode = SongAnalysisMode;

export type SongAnalysis = SongAnalysisContent;

export type AnalysisResult = SongAnalysisResponse;

export async function analyzeLyrics(
  lyrics: string,
  mode: AnalysisMode,
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  const response = await fetch("/api/song-analyses", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lyrics, mode } satisfies SongAnalysisRequest),
  });
  const data: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof data.error === "string"
        ? data.error
        : "Не вдалося проаналізувати текст. Спробуй ще раз.";
    throw new Error(message);
  }
  return data as AnalysisResult;
}
