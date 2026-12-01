import type { AnalysisCardSource } from "@english/contracts";
export type Direction = "en-to-uk" | "uk-to-en";
export type PartOfSpeech = "noun" | "adj" | "verb" | "phrase";
export type CollectionInput = {
  title: string;
  description: string;
  enabledDirections: Direction[];
};
export type Collection = CollectionInput & {
  id: string;
  revision: number;
  cardCount: number;
  createdAt: string;
  updatedAt: string;
};
export type CardInput = {
  english: string;
  ukrainian: string;
  acceptedAnswers: { english: string[]; ukrainian: string[] };
  exampleEn: string;
  exampleUk: string;
  note: string;
  tags: string[];
  partOfSpeech?: PartOfSpeech | null;
};
export type Card = CardInput & {
  songSources?: AnalysisCardSource[];
  id: string;
  collectionId: string;
  revision: number;
  contentVersion: number;
  progress: Record<string, { stage: number; reviewCount: number }>;
};
export type CollectionDetails = { collection: Collection; cards: Card[] };
export class ApiError extends Error {
  constructor(
    message: string,
    public code?: string,
    public status?: number,
  ) {
    super(message);
  }
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/collections${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    throw new ApiError(
      body.error ?? "Не вдалося виконати запит.",
      body.code,
      response.status,
    );
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}
const body = (value: unknown) => JSON.stringify(value);
export const collectionsApi = {
  list: (query: string, signal?: AbortSignal) =>
    request<{ collections: Collection[] }>(`?q=${encodeURIComponent(query)}`, {
      signal,
    }),
  get: (id: string, signal?: AbortSignal) =>
    request<CollectionDetails>(`/${id}`, { signal }),
  create: (id: string, input: CollectionInput) =>
    request<{ collection: Collection }>("", {
      method: "POST",
      body: body({ id, ...input }),
    }),
  update: (collection: Collection, input: CollectionInput) =>
    request(`/${collection.id}`, {
      method: "PUT",
      body: body({ ...input, revision: collection.revision }),
    }),
  remove: (collection: Collection) =>
    request(`/${collection.id}?revision=${collection.revision}`, {
      method: "DELETE",
    }),
  createFromImport: (
    id: string,
    title: string,
    cards: Pick<CardInput, "english" | "ukrainian">[],
  ) =>
    request<{ id: string }>("/import", {
      method: "POST",
      body: body({ id, title, cards }),
    }),
  createCard: (
    collectionId: string,
    id: string,
    input: CardInput,
    allowDuplicate: boolean,
  ) =>
    request(`/${collectionId}/cards`, {
      method: "POST",
      body: body({ id, ...input, allowDuplicate }),
    }),
  updateCard: (card: Card, input: CardInput, allowDuplicate: boolean) =>
    request(`/${card.collectionId}/cards/${card.id}`, {
      method: "PUT",
      body: body({ ...input, revision: card.revision, allowDuplicate }),
    }),
  removeCard: (card: Card) =>
    request(
      `/${card.collectionId}/cards/${card.id}?revision=${card.revision}`,
      { method: "DELETE" },
    ),
};
export function errorMessage(error: unknown) {
  if (error instanceof TypeError) return "Не вдалося з'єднатися із сервером.";
  return error instanceof Error
    ? error.message
    : "Не вдалося з'єднатися із сервером.";
}
