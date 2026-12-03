import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type {
  AnalysisCardBatch,
  AnalysisCardBatchResult,
  AnalysisCardDraft,
  SongAnalysisContent,
} from "@english/contracts";
import { Modal } from "@/features/collections/Forms";
import {
  ApiError,
  collectionsApi,
  errorMessage,
  type Card,
  type Collection,
} from "@/features/collections/api";
import { flashcardsApi } from "@/features/flashcards/api";
import { Button, Feedback, Input, Textarea } from "@/shared/ui/controls";
import { analysisDrafts, normalizeCardText } from "./model";

export function CreateAnalysisCards({
  songId,
  analysisId,
  analysis,
  itemIds,
  onClose,
}: {
  songId: string;
  analysisId: string;
  analysis: SongAnalysisContent;
  itemIds: string[];
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [drafts, setDrafts] = useState(() => analysisDrafts(analysis, itemIds));
  const [collections, setCollections] = useState<Collection[]>([]);
  const [destination, setDestination] = useState("new");
  const [newTitle, setNewTitle] = useState("Слова з пісні");
  const [newId] = useState(() => crypto.randomUUID());
  const [existing, setExisting] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [result, setResult] = useState<AnalysisCardBatchResult>();
  const request = useRef<{ signature: string; body: AnalysisCardBatch } | null>(
    null,
  );
  const [uncertain, setUncertain] = useState(false);
  const [studyId] = useState(() => crypto.randomUUID());
  const [activeStudy, setActiveStudy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    collectionsApi
      .list("", controller.signal)
      .then(({ collections }) => {
        if (!controller.signal.aborted) setCollections(collections);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => {
    setExisting([]);
    if (destination === "new") {
      setChecking(false);
      return;
    }
    const controller = new AbortController();
    setChecking(true);
    collectionsApi
      .get(destination, controller.signal)
      .then(({ cards }) => {
        if (!controller.signal.aborted) setExisting(cards);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => controller.abort();
  }, [destination, refresh]);

  function change(index: number, patch: Partial<AnalysisCardDraft>) {
    setDrafts((items) =>
      items.map((item, i) =>
        i === index
          ? {
              ...item,
              ...patch,
              ...("english" in patch || "ukrainian" in patch
                ? { action: "create" as const, merge: undefined }
                : {}),
            }
          : item,
      ),
    );
    setError("");
  }
  const reviewed: {
    draft: AnalysisCardDraft;
    related: Card[];
    exact: Card[];
    action: AnalysisCardDraft["action"];
    otherDraft: boolean;
    hasRelated: boolean;
  }[] = [];
  for (const draft of drafts) {
    const related = existing.filter(
      (card) =>
        normalizeCardText(card.english) === normalizeCardText(draft.english),
    );
    const exact = related.filter(
      (card) =>
        normalizeCardText(card.ukrainian) ===
        normalizeCardText(draft.ukrainian),
    );
    const prior = reviewed.filter(
      (other) =>
        other.action !== "skip" &&
        normalizeCardText(other.draft.english) ===
          normalizeCardText(draft.english),
    );
    const hasRelated = related.length > 0 || prior.length > 0;
    const action =
      draft.action === "create" && hasRelated ? "skip" : draft.action;
    const otherDraft = prior.some(
      (other) =>
        normalizeCardText(other.draft.ukrainian) ===
        normalizeCardText(draft.ukrainian),
    );
    reviewed.push({ draft, related, exact, action, otherDraft, hasRelated });
  }
  const selectedCount = reviewed.filter(
    (item) => item.action !== "skip",
  ).length;
  const blocked = reviewed.some(
    ({ action, otherDraft, exact, draft }) =>
      action !== "skip" &&
      (otherDraft ||
        (action === "separate" && exact.length > 0) ||
        (action === "merge" &&
          !exact.some((card) => card.id === draft.merge?.cardId))),
  );
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (
      busyRef.current ||
      (!uncertain &&
        (loading || checking || !!loadError || blocked || !selectedCount))
    )
      return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    const payload = {
      target:
        destination === "new"
          ? {
              kind: "new" as const,
              collectionId: newId,
              title: newTitle.trim(),
            }
          : { kind: "existing" as const, collectionId: destination },
      cards: reviewed.map(({ draft, action, exact }) => ({
        ...draft,
        action,
        english: draft.english.trim(),
        ukrainian: draft.ukrainian.trim(),
        exampleEn: draft.exampleEn.trim(),
        exampleUk: draft.exampleUk.trim(),
        note: draft.note.trim(),
        ...(action === "merge"
          ? {
              merge: {
                cardId: draft.merge!.cardId,
                revision: exact.find((card) => card.id === draft.merge!.cardId)!
                  .revision,
              },
            }
          : { merge: undefined }),
      })),
    };
    const signature = JSON.stringify(payload);
    if (!uncertain && request.current?.signature !== signature)
      request.current = {
        signature,
        body: { ...payload, requestId: crypto.randomUUID() },
      };
    try {
      const response = await fetch(
        `/api/song-library/${songId}/analyses/${analysisId}/card-batches`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request.current!.body),
        },
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new ApiError(
          data.error ?? "Не вдалося додати картки.",
          data.code,
          response.status,
        );
      }
      setResult((await response.json()) as AnalysisCardBatchResult);
      setUncertain(false);
    } catch (cause) {
      setError(errorMessage(cause));
      const ambiguous =
        !(cause instanceof ApiError) || !cause.status || cause.status >= 500;
      setUncertain(ambiguous);
      if (cause instanceof ApiError && cause.status === 409) {
        request.current = null;
        setRefresh((value) => value + 1);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function study() {
    if (!result || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const { session } = await flashcardsApi.start(
        studyId,
        result.collectionId,
        result.direction,
        "cards",
        "all",
        result.cardIds,
      );
      navigate(`/study/${session.id}`);
    } catch (cause) {
      setError(errorMessage(cause));
      if (cause instanceof ApiError && cause.code === "active")
        setActiveStudy(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      title={result ? "Картки збережено" : "Картки з розбору"}
      onClose={() => {
        if (!busyRef.current) onClose();
      }}
    >
      {result ? (
        <div className="grid gap-4">
          <p role="status">
            Додано: {result.added}. Доповнено: {result.merged}. Пропущено:{" "}
            {result.skipped}.
          </p>
          <Button disabled={busy} onClick={() => void study()}>
            {busy ? "Відкриваємо…" : "Вивчати ці картки"}
          </Button>
          <Link
            className="btn secondary"
            to={`/collections/${result.collectionId}`}
          >
            Відкрити колекцію
          </Link>
          {activeStudy && (
            <p className="text-sm text-muted-foreground">
              У колекції є інша незавершена сесія. Відкрий колекцію, щоб
              продовжити або завершити її.
            </p>
          )}
          {error && <Feedback error>{error}</Feedback>}
        </div>
      ) : (
        <form onSubmit={(event) => void save(event)} className="grid gap-5">
          <p className="text-sm text-muted-foreground">
            Перевір обидві сторони карток. Для граматики й підтексту додай
            власний переклад; пояснення залишиться в нотатці.
          </p>
          <fieldset disabled={busy || uncertain} className="grid min-w-0 gap-4">
            <label className="grid gap-2 text-sm font-medium">
              Колекція
              <select
                aria-label="Колекція"
                className="min-h-12 w-full rounded-lg border border-border bg-background px-3 text-base"
                value={destination}
                onChange={(event) => {
                  setDestination(event.target.value);
                  setLoadError("");
                  setError("");
                  setDrafts((items) =>
                    items.map((item) => ({
                      ...item,
                      action: "create",
                      merge: undefined,
                    })),
                  );
                }}
              >
                <option value="new">Створити нову колекцію</option>
                {collections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
            {destination === "new" && (
              <label className="grid gap-2 text-sm font-medium">
                Назва нової колекції
                <Input
                  required
                  maxLength={160}
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                />
              </label>
            )}
            {(loading || checking) && (
              <p role="status">Перевіряємо колекції та дублікати…</p>
            )}
            {loadError && (
              <>
                <Feedback error>{loadError}</Feedback>
                <Button
                  className="secondary"
                  onClick={() => setRefresh((value) => value + 1)}
                >
                  Повторити перевірку
                </Button>
              </>
            )}
            {reviewed.map(
              (
                { draft, related, exact, action, otherDraft, hasRelated },
                index,
              ) => (
                <section
                  key={draft.itemId}
                  aria-label={`Картка ${index + 1}`}
                  className="grid min-w-0 gap-3 rounded-xl border border-border p-4"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-2 text-sm font-semibold">
                      Англійська сторона
                      <Textarea
                        rows={2}
                        lang="en"
                        required={action !== "skip"}
                        maxLength={1000}
                        value={draft.english}
                        onChange={(event) =>
                          change(index, { english: event.target.value })
                        }
                      />
                    </label>
                    <label className="grid gap-2 text-sm font-semibold">
                      Українська сторона
                      <Textarea
                        rows={2}
                        lang="uk"
                        required={action !== "skip"}
                        maxLength={1000}
                        value={draft.ukrainian}
                        onChange={(event) =>
                          change(index, { ukrainian: event.target.value })
                        }
                      />
                    </label>
                  </div>
                  <label className="grid gap-2 text-sm">
                    Приклад англійською
                    <Textarea
                      rows={2}
                      maxLength={2000}
                      value={draft.exampleEn}
                      onChange={(event) =>
                        change(index, { exampleEn: event.target.value })
                      }
                    />
                  </label>
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">
                      Переклад прикладу й нотатка
                    </summary>
                    <div className="mt-3 grid gap-3">
                      <label className="grid gap-2 text-sm">
                        Переклад прикладу
                        <Textarea
                          rows={2}
                          maxLength={2000}
                          value={draft.exampleUk}
                          onChange={(event) =>
                            change(index, { exampleUk: event.target.value })
                          }
                        />
                      </label>
                      <label className="grid gap-2 text-sm">
                        Нотатка
                        <Textarea
                          rows={3}
                          maxLength={4000}
                          value={draft.note}
                          onChange={(event) =>
                            change(index, { note: event.target.value })
                          }
                        />
                      </label>
                    </div>
                  </details>
                  {related.length > 0 && (
                    <p className="text-sm text-muted-foreground">
                      {exact.length
                        ? "Ця пара вже є в колекції."
                        : `У колекції є цей вираз з іншим значенням: ${related.map((card) => card.ukrainian).join("; ")}`}
                    </p>
                  )}
                  {hasRelated && !related.length && (
                    <p className="text-sm text-muted-foreground">
                      {otherDraft
                        ? "Ця пара вже вибрана вище. Пропусти її або зміни значення."
                        : "Цей вираз уже вибраний вище з іншим значенням."}
                    </p>
                  )}
                  <label className="grid gap-2 text-sm font-medium">
                    Дія з карткою
                    <select
                      aria-label="Дія з карткою"
                      className="min-h-11 w-full rounded-lg border border-border bg-background px-3"
                      value={
                        action === "merge"
                          ? `merge:${draft.merge?.cardId}`
                          : action
                      }
                      onChange={(event) => {
                        const value = event.target.value;
                        const card = exact.find(
                          (card) => `merge:${card.id}` === value,
                        );
                        setDrafts((items) =>
                          items.map((item, i) =>
                            i !== index
                              ? item
                              : {
                                  ...item,
                                  action: card
                                    ? "merge"
                                    : (value as AnalysisCardDraft["action"]),
                                  merge: card
                                    ? {
                                        cardId: card.id,
                                        revision: card.revision,
                                      }
                                    : undefined,
                                },
                          ),
                        );
                      }}
                    >
                      {!hasRelated && (
                        <option value="create">Додати нову картку</option>
                      )}
                      <option value="skip">Пропустити</option>
                      {exact.map((card, i) => (
                        <option key={card.id} value={`merge:${card.id}`}>
                          Доповнити наявну картку
                          {exact.length > 1 ? ` ${i + 1}` : ""}
                        </option>
                      ))}
                      {hasRelated && !exact.length && !otherDraft && (
                        <option value="separate">
                          Зберегти як інше значення
                        </option>
                      )}
                    </select>
                  </label>
                  {action === "merge" && (
                    <p className="text-sm text-muted-foreground">
                      Додамо джерело та заповнимо порожні поля контексту.
                      Поточний текст і прогрес залишаться; новий контекст також
                      буде доступний у джерелі.
                    </p>
                  )}
                </section>
              ),
            )}
          </fieldset>
          {uncertain && (
            <p role="status" className="text-sm">
              Не отримано підтвердження збереження. Повтори той самий запит —
              картки не додадуться двічі.
            </p>
          )}
          {error && <Feedback error>{error}</Feedback>}
          <div className="flex flex-wrap gap-3">
            <Button className="secondary" disabled={busy} onClick={onClose}>
              Закрити
            </Button>
            <Button
              type="submit"
              disabled={
                busy ||
                (!uncertain &&
                  (loading ||
                    checking ||
                    !!loadError ||
                    blocked ||
                    !selectedCount))
              }
            >
              {busy
                ? "Зберігаємо…"
                : uncertain
                  ? "Повторити збереження"
                  : `Додати до колекції (${selectedCount})`}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
