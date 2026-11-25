import { useCallback, useEffect, useRef, useState } from "react";
import type { Direction } from "@/features/collections/api";

export type ProgressData = {
  today: string;
  timeZone: string;
  dailyGoal: number;
  todayCount: number;
  streak: number;
  history: { day: string; count: number }[];
  totals: {
    cards: number;
    mastered: number;
    learning: number;
    newCards: number;
    due: number;
  };
  collections: {
    id: string;
    title: string;
    total: number;
    mastered: number;
    learning: number;
    newCards: number;
    due: number;
    dueDirection: Direction | null;
  }[];
  written: { correct: number; total: number };
  selfRated: { correct: number; total: number };
  activeSession: null | {
    id: string;
    collectionId: string;
    title: string;
    mode: "cards" | "written";
    round: number;
    remaining: number;
    unknown: number;
  };
};
export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
async function read<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(body.error || "Не вдалося завантажити прогрес.");
  }
  return response.json() as Promise<T>;
}
export function getProgress(signal?: AbortSignal) {
  return fetch(
    `/api/progress?timeZone=${encodeURIComponent(browserTimeZone())}`,
    { signal },
  ).then((response) => read<ProgressData>(response));
}
export function saveGoal(dailyGoal: number, theme: "light" | "dark") {
  return fetch("/api/progress/goal", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dailyGoal, theme, timeZone: browserTimeZone() }),
  }).then((response) => read<{ dailyGoal: number }>(response));
}
export function useProgress() {
  const [data, setData] = useState<ProgressData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  const refresh = useCallback(() => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    getProgress(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setError("");
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setError(
            err instanceof TypeError
              ? "Не вдалося з’єднатися із сервером."
              : err instanceof Error
                ? err.message
                : "Не вдалося завантажити прогрес.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
  }, []);
  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 60000);
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
      current.current?.abort();
    };
  }, [refresh]);
  return { data, loading, error, refresh };
}
export function formatDay(day: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("uk-UA", {
    ...options,
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}
