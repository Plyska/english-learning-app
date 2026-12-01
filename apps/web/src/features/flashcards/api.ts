import { ApiError, type Direction } from "@/features/collections/api";
export type StudyMode = "cards" | "written";
export type StudyScope = "all" | "due";
export type DirectionMode = "single" | "mixed";
export type StudySession = {
  id: string;
  collectionId: string;
  title: string;
  direction: Direction;
  directionMode: DirectionMode;
  mode: StudyMode;
  scope: StudyScope;
  summary: { cards: number; mistakes: number; nextDue: string | null };
  round: number;
  completed: boolean;
  endedEarly: boolean;
  total: number;
  known: number;
  unknown: number;
  current: null | {
    id: string;
    direction: Direction;
    english: string;
    ukrainian: string;
    exampleEn: string;
    exampleUk: string;
    note: string;
    contentVersion: number;
  };
};
async function request<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/flashcard-sessions${path}`, {
    method: body === undefined ? "GET" : "POST",
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    signal,
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    throw new ApiError(
      error.error ?? "Не вдалося виконати запит.",
      error.code,
      response.status,
    );
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}
export const flashcardsApi = {
  active: (collectionId: string, signal?: AbortSignal) =>
    request<{ session: StudySession | null }>(
      `/active?collectionId=${encodeURIComponent(collectionId)}`,
      undefined,
      signal,
    ),
  start: (
    id: string,
    collectionId: string,
    direction: Direction,
    mode: StudyMode,
    scope: StudyScope,
    cardIds?: string[],
  ) =>
    request<{ session: StudySession }>("", {
      id,
      collectionId,
      direction,
      mode,
      scope,
      ...(cardIds ? { cardIds } : {}),
    }),
  get: (id: string, signal?: AbortSignal) =>
    request<{ session: StudySession }>(`/${id}`, undefined, signal),
  answer: (
    session: StudySession,
    result: "known" | "unknown",
    responseId: string,
  ) =>
    request<{ session: StudySession }>(`/${session.id}/answer`, {
      cardId: session.current?.id,
      round: session.round,
      result,
      responseId,
      direction: session.current?.direction,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    }),
  checkWritten: (session: StudySession, answerText: string) =>
    request<{ correct: boolean; expected: string; alternatives: string[] }>(
      `/${session.id}/check`,
      {
        cardId: session.current?.id,
        round: session.round,
        direction: session.current?.direction,
        answerText,
      },
    ),
  answerWritten: (
    session: StudySession,
    answerText: string,
    responseId: string,
    overrideCorrect: boolean,
    saveAlternative: boolean,
  ) =>
    request<{ session: StudySession }>(`/${session.id}/written-answer`, {
      cardId: session.current?.id,
      round: session.round,
      direction: session.current?.direction,
      answerText,
      responseId,
      overrideCorrect,
      saveAlternative,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    }),
  setDirection: (
    session: StudySession,
    direction: Direction,
    directionMode: DirectionMode,
  ) =>
    request<{ session: StudySession }>(`/${session.id}/direction`, {
      direction,
      expectedDirection: session.direction,
      directionMode,
      expectedMode: session.directionMode,
    }),
  next: (session: StudySession) =>
    request<{ session: StudySession }>(`/${session.id}/next-round`, {
      round: session.round,
    }),
  finish: (id: string) =>
    request<{ session: StudySession }>(`/${id}/finish`, {}),
};
