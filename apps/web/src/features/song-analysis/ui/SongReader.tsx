import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { analyzeLyrics } from "../api/analyze";
import type { AnalysisMode } from "../api/analyze";
import { AnalysisContent } from "./AnalysisContent";
import { loadLatestSong, storeSong } from "../api/storage";
import {
  songLibraryApi,
  type LibrarySong,
  type LibraryAnalysisSummary,
} from "@/features/song-library";

import { Button, Feedback, Textarea } from "@/shared/ui/controls";
import {
  readSavedAnalysis,
  readPendingAnalysis,
  savePendingAnalysis,
  clearPendingAnalysis,
  type SavedAnalysis,
} from "../lib/saved";

export function SongReader({
  editing,
  openResult,
  edit,
  leave,
  browserOnly,
  pendingOnly,
  librarySong,
  reanalyze,
}: {
  editing: boolean;
  browserOnly: boolean;
  pendingOnly: boolean;
  openResult: (outcome?: "database" | "pending") => void;
  edit: () => void;
  leave: () => void;
  librarySong?: LibrarySong;
  reanalyze?: () => void;
}) {
  const [saved, setSaved] = useState<SavedAnalysis | null>(() =>
    librarySong
      ? null
      : pendingOnly
        ? readPendingAnalysis()
        : browserOnly
          ? readSavedAnalysis()
          : (readPendingAnalysis() ?? readSavedAnalysis()),
  );
  const [draft, setDraft] = useState(() =>
    editing ? (librarySong?.lyrics ?? "") : (saved?.lyrics ?? ""),
  );
  const [mode, setMode] = useState<AnalysisMode>("standard");
  const [memoryResult, setMemoryResult] = useState(false);
  const isEditing = editing && !memoryResult;
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), [editing]);
  const [loading, setLoading] = useState(false);
  const [phase, setPhase] = useState<"analyzing" | "saving" | null>(null);
  const [notice, setNotice] = useState("");
  const [analyses, setAnalyses] = useState<LibraryAnalysisSummary[]>([]);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>();
  const [cardSource, setCardSource] = useState<{
    songId: string;
    analysisId: string;
  }>();
  const [switchingAnalysis, setSwitchingAnalysis] = useState(false);
  const selectionRequest = useRef<AbortController | null>(null);
  useEffect(
    () => () => selectionRequest.current?.abort(),
    [editing, librarySong?.id],
  );
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [databaseLoading, setDatabaseLoading] = useState(
    !editing && !browserOnly,
  );
  const [databaseMessage, setDatabaseMessage] = useState("");
  const skipNextLoad = useRef(false);
  useEffect(() => {
    if (editing || browserOnly) {
      setDatabaseLoading(false);
      return;
    }
    if (skipNextLoad.current) {
      skipNextLoad.current = false;
      return;
    }
    const controller = new AbortController();
    setDatabaseLoading(true);
    const request = librarySong
      ? songLibraryApi
          .analyses(librarySong.id, controller.signal)
          .then(async ({ analyses: items }) => {
            if (controller.signal.aborted) throw new Error("Cancelled");
            setAnalyses(items);
            const latest = items.find((item) => item.available);
            if (!latest) throw new Error("No available analysis");
            const { analysis } = await songLibraryApi.analysis(
              librarySong.id,
              latest.id,
              controller.signal,
            );
            return {
              saved: analysis,
              stale: analysis.stale,
              analysisId: analysis.analysisId,
            };
          })
      : loadLatestSong(controller.signal).then((remote) => ({
          saved: remote,
          stale: false,
          analysisId: remote?.analysisId,
        }));
    request
      .then(({ saved: remote, stale, analysisId }) => {
        if (controller.signal.aborted) return;
        if (remote) setSaved(remote);
        setCardSource(
          remote && analysisId ? { songId: remote.id, analysisId } : undefined,
        );
        setSelectedAnalysisId(analysisId);
        setDatabaseMessage(
          stale
            ? "Цей розбір стосується попередньої версії. Нижче показано текст, який аналізувався."
            : "",
        );
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setDatabaseMessage(
            librarySong
              ? "Не вдалося завантажити розбір цієї пісні."
              : "База даних недоступна. Показуємо збережений у браузері розбір, якщо він є.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setDatabaseLoading(false);
      });
    return () => controller.abort();
  }, [editing, browserOnly, librarySong?.id]);

  async function selectAnalysis(analysisId: string) {
    if (!librarySong) return;
    selectionRequest.current?.abort();
    if (analysisId === selectedAnalysisId) {
      selectionRequest.current = null;
      setSwitchingAnalysis(false);
      return;
    }
    const controller = new AbortController();
    selectionRequest.current = controller;
    setSwitchingAnalysis(true);
    try {
      const { analysis } = await songLibraryApi.analysis(
        librarySong.id,
        analysisId,
        controller.signal,
      );
      if (controller.signal.aborted || selectionRequest.current !== controller)
        return;
      setSaved(analysis);
      setCardSource({ songId: analysis.id, analysisId: analysis.analysisId });
      setSelectedAnalysisId(analysis.analysisId);
      setDatabaseMessage(
        analysis.stale
          ? "Цей розбір стосується попередньої версії. Нижче показано текст, який аналізувався."
          : "",
      );
    } catch {
      if (!controller.signal.aborted)
        setDatabaseMessage(
          "Не вдалося завантажити обраний розбір. Спробуй ще раз.",
        );
    } finally {
      if (selectionRequest.current === controller) {
        selectionRequest.current = null;
        setSwitchingAnalysis(false);
      }
    }
  }
  function cancelAnalysis() {
    if (phase !== "analyzing") return;
    activeRequest.current?.abort();
    activeRequest.current = null;
    setLoading(false);
    setPhase(null);
    setNotice("Аналіз скасовано. Текст залишився в полі вводу.");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || loading) return;
    setError("");
    setNotice("");
    setLoading(true);
    setPhase("analyzing");
    const controller = new AbortController();
    activeRequest.current = controller;
    const requestId = crypto.randomUUID();
    try {
      const result = await analyzeLyrics(draft, mode, controller.signal);
      if (controller.signal.aborted || activeRequest.current !== controller)
        return;
      setPhase("saving");
      const next = { lyrics: draft, result };
      let outcome: "database" | "pending" | "memory" = "database";
      // Stage the paid result before the database request, so navigation or a
      // lost response can be recovered with the same idempotency key.
      let pendingSaved = false;
      try {
        savePendingAnalysis({
          ...next,
          pending: {
            requestId,
            mode,
            ...(librarySong
              ? { songId: librarySong.id, lyricsHash: librarySong.lyricsHash }
              : {}),
          },
        });
        pendingSaved = true;
      } catch {
        // Keep any earlier pending result intact; still try the database.
      }
      try {
        if (librarySong) {
          const stored = await songLibraryApi.saveAnalysis(
            librarySong.id,
            draft,
            librarySong.lyricsHash,
            result,
            requestId,
            mode,
            controller.signal,
          );
          setCardSource({ songId: stored.id, analysisId: stored.analysisId });
        } else {
          const stored = await storeSong(
            next,
            requestId,
            { mode },
            controller.signal,
          );
          setCardSource({ songId: stored.id, analysisId: requestId });
        }
        if (pendingSaved) clearPendingAnalysis(requestId);
        setDatabaseMessage("Розбір збережено в базі.");
        setStorageError(false);
      } catch {
        if (controller.signal.aborted) return;
        setCardSource(undefined);
        if (pendingSaved) {
          outcome = "pending";
          setStorageError(false);
          setDatabaseMessage(
            "Не вдалося зберегти розбір у базі. Його збережено в браузері для подальшого перенесення.",
          );
        } else {
          outcome = "memory";
          setStorageError(true);
          setDatabaseMessage("");
        }
      }
      if (controller.signal.aborted) return;
      setSaved(next);
      if (outcome === "memory") setMemoryResult(true);
      else {
        skipNextLoad.current = !librarySong;
        openResult(outcome === "pending" ? "pending" : "database");
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(
        cause instanceof Error
          ? cause.message
          : "Не вдалося зв’язатися з сервером.",
      );
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
        setPhase(null);
      }
    }
  }

  if (!isEditing && !memoryResult && databaseLoading)
    return <p role="status">Завантажуємо розбір…</p>;
  if (!isEditing && !saved)
    return (
      <div className="empty panel">
        <h1>Збереженого розбору немає</h1>
        {databaseMessage && <p role="status">{databaseMessage}</p>}
        <Button onClick={edit}>Додати текст пісні</Button>
      </div>
    );
  return (
    <div className="song-page">
      <button
        type="button"
        className="back"
        onClick={leave}
        disabled={phase === "saving"}
      >
        {librarySong ? "← До пісні" : "← До пісень"}
      </button>
      {pendingOnly && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          Розбір збережено в цьому браузері. Перенеси його до бази зі сторінки
          пісень. Якщо текст змінився, розбір залишиться в браузері, доки текст
          пісні не збігатиметься з проаналізованим.
        </p>
      )}
      {databaseMessage && !isEditing && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          {databaseMessage}
        </p>
      )}
      {saved && !isEditing && !memoryResult && (
        <button
          type="button"
          className="back edit-song"
          onClick={() => {
            setDraft(saved.lyrics);
            setError("");
            edit();
          }}
        >
          Змінити текст
        </button>
      )}
      {isEditing ? (
        <section className="song-editor panel">
          <h1>Розбір пісні</h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-muted-foreground">
            {librarySong
              ? "Досліди вирази, граматику та підтекст у збереженому тексті пісні."
              : "Встав текст пісні, щоб дослідити вирази, граматику та підтекст у контексті."}
          </p>
          <form onSubmit={submit} className="mt-8">
            <label htmlFor="lyrics" className="text-sm font-semibold">
              Текст пісні
            </label>
            <Textarea
              id="lyrics"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={20000}
              required
              disabled={loading}
              readOnly={!!librarySong}
              placeholder="Встав текст пісні сюди…"
              className="mt-2 min-h-80 resize-y"
            />
            <div className="mt-4 flex flex-wrap items-end justify-between gap-5">
              <fieldset>
                <legend className="block text-sm font-semibold">
                  Режим аналізу
                </legend>
                <div className="mt-2 inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
                  {(
                    [
                      ["standard", "Стандартний · Flash"],
                      ["deep", "Глибокий · Pro"],
                    ] as const
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className={`cursor-pointer rounded-md px-3 py-2 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${mode === value ? "bg-card font-semibold" : "text-muted-foreground"}`}
                    >
                      <input
                        className="sr-only"
                        type="radio"
                        name="mode"
                        value={value}
                        checked={mode === value}
                        disabled={loading}
                        onChange={() => setMode(value)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex items-center gap-4">
                {(saved || librarySong) && (
                  <button
                    type="button"
                    onClick={() => (librarySong ? leave() : openResult())}
                    disabled={loading}
                    className="text-sm font-semibold underline underline-offset-4"
                  >
                    Скасувати
                  </button>
                )}
                {phase === "analyzing" && (
                  <Button className="secondary" onClick={cancelAnalysis}>
                    Скасувати аналіз
                  </Button>
                )}
                <Button type="submit" disabled={loading || !draft.trim()}>
                  {phase === "saving"
                    ? "Зберігаємо…"
                    : loading
                      ? "Аналізуємо…"
                      : "Проаналізувати"}
                </Button>
              </div>
            </div>
            {librarySong && (
              <p className="mt-4 text-sm text-muted-foreground">
                Щоб змінити текст, відредагуй пісню перед аналізом.
              </p>
            )}
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              Текст надсилається до Gemini. Глибокий аналіз може використовувати
              платну модель.
            </p>
            {phase && (
              <p
                role="status"
                className="mt-5 flex items-center gap-2 text-sm text-muted-foreground"
              >
                <LoaderCircle
                  className="animate-spin motion-reduce:animate-none"
                  size={16}
                  aria-hidden="true"
                />
                {phase === "analyzing"
                  ? "Аналізуємо текст. Це може зайняти деякий час."
                  : "Зберігаємо розбір…"}
              </p>
            )}
            {notice && <Feedback>{notice}</Feedback>}
            {error && <Feedback error>{error}</Feedback>}
          </form>
        </section>
      ) : (
        saved && (
          <div className="song-result">
            <div className="max-w-3xl">
              <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
                Розбір пісні
              </h1>
              <p className="mt-4 text-base leading-7 text-muted-foreground">
                {saved.result.analysis.summaryUk}
              </p>
              <p className="mt-3 text-xs text-muted-foreground">
                Модель · {saved.result.model}
              </p>
            </div>
            {storageError && (
              <p role="alert" className="mt-5 text-sm text-destructive">
                Не вдалося зберегти цей розбір. Він доступний до оновлення
                сторінки. Перенеси попередній розбір з браузера в базу або
                скопіюй текст.
              </p>
            )}
            {librarySong && analyses.length > 0 && (
              <section aria-label="Збережені розбори" className="mt-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-bold">Збережені розбори</h2>
                  {reanalyze && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(librarySong.lyrics);
                        reanalyze();
                      }}
                      className="text-sm font-semibold text-primary underline underline-offset-4"
                    >
                      Новий аналіз
                    </button>
                  )}
                </div>
                <div
                  className="mt-3 flex flex-wrap gap-2"
                  aria-busy={switchingAnalysis}
                >
                  {analyses.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!item.available}
                      aria-pressed={item.id === selectedAnalysisId}
                      onClick={() => void selectAnalysis(item.id)}
                      className="rounded-lg border border-border px-3 py-2 text-left text-sm transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:border-primary aria-pressed:bg-muted disabled:opacity-50"
                    >
                      {item.mode === "deep"
                        ? "Глибокий · Pro"
                        : item.mode === "standard"
                          ? "Стандартний · Flash"
                          : "Попередній розбір"}
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {new Intl.DateTimeFormat("uk-UA", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        }).format(new Date(item.createdAt))}
                        {item.stale ? " · попередній текст" : ""}
                        {!item.available ? " · текст недоступний" : ""}
                      </span>
                    </button>
                  ))}
                </div>
                {switchingAnalysis && (
                  <p
                    role="status"
                    className="mt-2 text-sm text-muted-foreground"
                  >
                    Завантажуємо розбір…
                  </p>
                )}
              </section>
            )}
            <AnalysisContent
              key={selectedAnalysisId ?? "current"}
              saved={saved}
              cardSource={cardSource}
            />
          </div>
        )
      )}
    </div>
  );
}
