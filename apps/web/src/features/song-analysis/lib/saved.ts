import type { AnalysisMode, AnalysisResult } from "../api/analyze";

export type SavedAnalysis = { lyrics: string; result: AnalysisResult };
export type PendingAnalysis = SavedAnalysis & {
  pending: {
    requestId: string;
    mode: AnalysisMode;
    songId?: string;
    lyricsHash?: string;
  };
};
export const storageKey = "english-learning-song-analysis-v1";
const pendingKey = "english-learning-song-analysis-pending-v1";

function validSong(value: unknown): value is SavedAnalysis {
  if (!value || typeof value !== "object") return false;
  const saved = value as SavedAnalysis;
  const analysis = saved.result?.analysis;
  return (
    typeof saved.lyrics === "string" &&
    !!analysis &&
    Array.isArray(analysis.vocabulary) &&
    Array.isArray(analysis.grammar) &&
    Array.isArray(analysis.subtext)
  );
}

export function readSavedAnalysis(): SavedAnalysis | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return validSong(value) ? value : null;
  } catch {
    return null;
  }
}

export function readPendingAnalysis(): PendingAnalysis | null {
  try {
    const raw = localStorage.getItem(pendingKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!validSong(value) || !("pending" in value)) return null;
    const pending = value.pending as PendingAnalysis["pending"] | null;
    if (
      !pending ||
      typeof pending.requestId !== "string" ||
      (pending.mode !== "standard" && pending.mode !== "deep") ||
      ((pending.songId !== undefined || pending.lyricsHash !== undefined) &&
        (typeof pending.songId !== "string" ||
          typeof pending.lyricsHash !== "string"))
    )
      return null;
    return value as PendingAnalysis;
  } catch {
    return null;
  }
}

export function savePendingAnalysis(song: PendingAnalysis) {
  const existing = localStorage.getItem(pendingKey);
  if (existing) {
    const previous = readPendingAnalysis();
    if (!previous || previous.pending.requestId !== song.pending.requestId) {
      throw new Error("У браузері вже є розбір, який очікує перенесення.");
    }
  }
  localStorage.setItem(pendingKey, JSON.stringify(song));
}

export function clearPendingAnalysis(requestId: string) {
  if (readPendingAnalysis()?.pending.requestId === requestId)
    localStorage.removeItem(pendingKey);
}
