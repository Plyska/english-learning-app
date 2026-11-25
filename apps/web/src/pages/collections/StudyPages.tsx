import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, RotateCcw } from "lucide-react";
import {
  ApiError,
  collectionsApi,
  errorMessage,
  type Direction,
} from "@/features/collections/api";
import {
  flashcardsApi,
  type StudySession,
  type StudyMode,
  type StudyScope,
  type DirectionMode,
} from "@/features/flashcards/api";
import { FlashcardFaces } from "@/features/flashcards/FlashcardFaces";
import { Badge, Button, Feedback, Input, Progress } from "@/shared/ui/controls";
import { ConfirmAction } from "@/shared/ui/dialogs";
import { StudyPage as DemoStudyPage } from "./CollectionPages";

export function StudySetup() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode: StudyMode =
    params.get("mode") === "written" ? "written" : "cards";
  const scope: StudyScope = params.get("scope") === "due" ? "due" : "all";
  const requestedDirection: Direction | null =
    params.get("direction") === "uk-to-en"
      ? "uk-to-en"
      : params.get("direction") === "en-to-uk"
        ? "en-to-uk"
        : null;
  const [triedDirection, setTriedDirection] = useState<Direction>("en-to-uk");
  const [errorCode, setErrorCode] = useState("");
  const [sessionId] = useState(() => crypto.randomUUID());
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setErrorCode("");
    async function openSession() {
      try {
        const active = await flashcardsApi.active(id, controller.signal);
        if (controller.signal.aborted) return;
        if (active.session) {
          if (active.session.mode === mode && active.session.scope === scope)
            navigate(`/study/${active.session.id}`, { replace: true });
          else setActiveSession(active.session);
          return;
        }
        setActiveSession(null);
        const details = await collectionsApi.get(id, controller.signal);
        if (controller.signal.aborted) return;
        const preferred =
          requestedDirection ?? details.collection.enabledDirections[0];
        setTriedDirection(preferred);
        const result = await flashcardsApi.start(
          sessionId,
          id,
          preferred,
          mode,
          scope,
        );
        if (!controller.signal.aborted)
          navigate(`/study/${result.session.id}`, { replace: true });
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(errorMessage(err));
          setErrorCode(err instanceof ApiError ? (err.code ?? "") : "");
        }
      }
    }
    void openSession();
    return () => controller.abort();
  }, [id, navigate, sessionId, attempt, mode, scope, requestedDirection]);
  async function finishPrevious() {
    if (!activeSession || busy) return;
    setBusy(true);
    setError("");
    try {
      await flashcardsApi.finish(activeSession.id);
      setActiveSession(null);
      setAttempt((value) => value + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  if (activeSession)
    return (
      <div className="empty panel">
        <h1>Є незавершена сесія</h1>
        <p>
          Продовж поточне навчання або заверши його, щоб почати новий режим.
          Записані відповіді збережуться.
        </p>
        {error && <Feedback error>{error}</Feedback>}
        <Link className="btn" to={`/study/${activeSession.id}`}>
          Продовжити сесію
        </Link>
        <ConfirmAction
          trigger={
            <Button className="secondary" disabled={busy}>
              Почати нову сесію
            </Button>
          }
          title="Завершити попередню сесію?"
          description="Її незавершені картки залишаться без відповіді. Збережений прогрес залишиться."
          action="Завершити і почати"
          onConfirm={() => void finishPrevious()}
        />
        <Link className="back" to={`/collections/${id}`}>
          До колекції
        </Link>
      </div>
    );
  if (!error) return <p role="status">Готуємо картки…</p>;
  return (
    <div className="empty panel">
      <h1>
        {errorCode === "nothing_due"
          ? "Поки немає карток для повторення"
          : "Не вдалося почати навчання"}
      </h1>
      <Feedback error>{error}</Feedback>
      <Button onClick={() => setAttempt((value) => value + 1)}>
        Спробувати ще раз
      </Button>
      {errorCode === "nothing_due" && (
        <Link
          className="btn secondary"
          to={`/collections/${id}/practice?scope=due${mode === "written" ? "&mode=written" : ""}&direction=${triedDirection === "en-to-uk" ? "uk-to-en" : "en-to-uk"}`}
        >
          Перевірити {triedDirection === "en-to-uk" ? "UK → EN" : "EN → UK"}
        </Link>
      )}
      {scope === "due" && (
        <Link className="btn secondary" to={`/collections/${id}/practice`}>
          Вивчати всі картки
        </Link>
      )}
      <Link className="back" to={`/collections/${id}`}>
        До колекції
      </Link>
    </div>
  );
}
export function StudyRoute() {
  const { sessionId } = useParams();
  return sessionId === "example" ? (
    <DemoStudyPage />
  ) : (
    <SessionPage key={sessionId} id={sessionId ?? ""} />
  );
}
function SessionPage({ id }: { id: string }) {
  const reduced = useReducedMotion();
  const [session, setSession] = useState<StudySession>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [error, setError] = useState("");
  const [exit, setExit] = useState(0);
  const [pending, setPending] = useState<{
    result: "known" | "unknown";
    responseId: string;
  } | null>(null);
  const [writtenText, setWrittenText] = useState("");
  const [evaluation, setEvaluation] = useState<{
    correct: boolean;
    expected: string;
    alternatives: string[];
  } | null>(null);
  const [overrideCorrect, setOverrideCorrect] = useState(false);
  const [saveAlternative, setSaveAlternative] = useState(false);
  const [writtenPending, setWrittenPending] = useState<{
    answerText: string;
    responseId: string;
    overrideCorrect: boolean;
    saveAlternative: boolean;
  } | null>(null);
  const dragging = useRef(false);
  const working = useRef(false);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const result = await flashcardsApi.get(id, signal);
        if (!signal?.aborted) {
          setSession(result.session);
          setError("");
          setPending(null);
          setWrittenPending(null);
          setWrittenText("");
          setEvaluation(null);
          setOverrideCorrect(false);
          setSaveAlternative(false);
          setFlipped(false);
        }
      } catch (err) {
        if (!signal?.aborted) setError(errorMessage(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [id],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  const submit = useCallback(
    async (
      result: "known" | "unknown",
      retry?: { result: "known" | "unknown"; responseId: string },
    ) => {
      if (!session?.current || working.current || (pending && !retry)) return;
      working.current = true;
      setBusy(true);
      setError("");
      const attempt = retry ?? { result, responseId: crypto.randomUUID() };
      setPending(attempt);
      setExit(result === "known" ? 1 : -1);
      try {
        const next = await flashcardsApi.answer(
          session,
          attempt.result,
          attempt.responseId,
        );
        setSession(next.session);
        setFlipped(false);
        setPending(null);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        working.current = false;
        setBusy(false);
      }
    },
    [session, pending],
  );
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        e.repeat ||
        !session?.current ||
        session.mode !== "cards" ||
        session.completed ||
        busy ||
        pending ||
        target?.isContentEditable ||
        target?.closest("input,textarea,select,[role=dialog]") ||
        (target?.closest("button") && !target.closest("[data-study-card]"))
      )
        return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        void submit("unknown");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        void submit("known");
      } else if (e.code === "Space") {
        if (target?.closest("button")) return;
        e.preventDefault();
        setFlipped((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, pending, session, submit]);
  async function setDirection(
    direction: Direction,
    directionMode: DirectionMode = "single",
  ) {
    if (
      !session ||
      (session.direction === direction &&
        session.directionMode === directionMode) ||
      working.current ||
      pending ||
      writtenPending
    )
      return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await flashcardsApi.setDirection(
        session,
        direction,
        directionMode,
      );
      setSession(result.session);
      setFlipped(false);
      setWrittenText("");
      setEvaluation(null);
      setOverrideCorrect(false);
      setSaveAlternative(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function checkAnswer() {
    if (
      !session?.current ||
      !writtenText.trim() ||
      working.current ||
      writtenPending
    )
      return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      setEvaluation(await flashcardsApi.checkWritten(session, writtenText));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function saveWritten(retry?: {
    answerText: string;
    responseId: string;
    overrideCorrect: boolean;
    saveAlternative: boolean;
  }) {
    if (
      !session?.current ||
      !evaluation ||
      working.current ||
      (writtenPending && !retry)
    )
      return;
    working.current = true;
    setBusy(true);
    setError("");
    const attempt = retry ?? {
      answerText: writtenText.trim(),
      responseId: crypto.randomUUID(),
      overrideCorrect,
      saveAlternative: overrideCorrect && saveAlternative,
    };
    setWrittenPending(attempt);
    try {
      const result = await flashcardsApi.answerWritten(
        session,
        attempt.answerText,
        attempt.responseId,
        attempt.overrideCorrect,
        attempt.saveAlternative,
      );
      setSession(result.session);
      setWrittenText("");
      setEvaluation(null);
      setOverrideCorrect(false);
      setSaveAlternative(false);
      setWrittenPending(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function nextRound() {
    if (!session || working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await flashcardsApi.next(session);
      setSession(result.session);
      setFlipped(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function finish() {
    if (!session || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const result = await flashcardsApi.finish(session.id);
      setSession(result.session);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  if (loading) return <p role="status">Завантажуємо навчання…</p>;
  if (!session)
    return (
      <div className="empty panel">
        <h1>Не вдалося відкрити сесію</h1>
        <Feedback error>{error}</Feedback>
        <Link className="btn" to="/collections">
          До колекцій
        </Link>
      </div>
    );
  const reviewed = session.known + session.unknown;
  const current = session.completed ? null : session.current;
  const frontEnglish = (current?.direction ?? session.direction) === "en-to-uk";
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Link
          className="back !mb-0"
          to={`/collections/${session.collectionId}`}
        >
          <ArrowLeft size={16} /> До колекції
        </Link>
        <Badge>Коло {session.round}</Badge>
        {session.directionMode === "mixed" && current && (
          <Badge>
            {current.direction === "en-to-uk" ? "EN → UK" : "UK → EN"}
          </Badge>
        )}
        {session.scope === "due" && <Badge>Повторення сьогодні</Badge>}
        {session.mode === "written" && <Badge>Письмово</Badge>}
      </div>
      <div className="page-heading">
        <h1 className="min-w-0 flex-[1_1_360px]">{session.title}</h1>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {!session.completed && (
            <div
              className="flex flex-wrap items-center gap-3"
              role="group"
              aria-label="Напрямок навчання"
            >
              <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
                <button
                  type="button"
                  className={`rounded-md px-3 py-2 text-sm ${session.directionMode === "single" && session.direction === "en-to-uk" ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}
                  aria-pressed={
                    session.directionMode === "single" &&
                    session.direction === "en-to-uk"
                  }
                  disabled={busy || !!pending || !!writtenPending}
                  onClick={() => void setDirection("en-to-uk")}
                >
                  EN → UK
                </button>
                <button
                  type="button"
                  className={`rounded-md px-3 py-2 text-sm ${session.directionMode === "single" && session.direction === "uk-to-en" ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}
                  aria-pressed={
                    session.directionMode === "single" &&
                    session.direction === "uk-to-en"
                  }
                  disabled={busy || !!pending || !!writtenPending}
                  onClick={() => void setDirection("uk-to-en")}
                >
                  UK → EN
                </button>
                <button
                  type="button"
                  className={`rounded-md px-3 py-2 text-sm ${session.directionMode === "mixed" ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}
                  aria-pressed={session.directionMode === "mixed"}
                  disabled={busy || !!pending || !!writtenPending}
                  onClick={() => void setDirection(session.direction, "mixed")}
                >
                  Змішаний
                </button>
              </div>
            </div>
          )}
          {!session.completed && (
            <ConfirmAction
              trigger={
                <Button
                  className="secondary"
                  disabled={busy || !!pending || !!writtenPending}
                >
                  Завершити сесію
                </Button>
              }
              title="Завершити сесію?"
              description="Поточне коло завершиться. Записані відповіді та навчальний прогрес залишаться."
              action="Завершити"
              onConfirm={() => void finish()}
            />
          )}
        </div>
      </div>
      <section
        className="panel grid w-full gap-5"
        aria-label="Навчальні картки"
      >
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>
              Коло {session.round} · Опрацьовано {reviewed} з {session.total}
            </span>
            <span className="font-medium">
              {session.total ? Math.round((reviewed / session.total) * 100) : 0}
              %
            </span>
          </div>
          <Progress
            value={reviewed}
            max={Math.max(session.total, 1)}
            label="Прогрес поточного кола"
          />
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            <span className="rounded-full bg-muted px-3 py-1">
              {session.mode === "written" ? "Помилки" : "Не знаю"}:{" "}
              {session.unknown}
            </span>
            <span className="rounded-full bg-muted px-3 py-1">
              {session.mode === "written" ? "Правильно" : "Знаю"}:{" "}
              {session.known}
            </span>
            <span className="rounded-full bg-muted px-3 py-1">
              Залишилось: {session.total - reviewed}
            </span>
          </div>
        </div>
        {error && <Feedback error>{error}</Feedback>}
        {error && !pending && !writtenPending && !busy && (
          <Button className="secondary" onClick={() => void load()}>
            Оновити стан
          </Button>
        )}
        {pending && !busy && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void submit(pending.result, pending)}>
              Повторити збереження
            </Button>
            <Button className="secondary" onClick={() => void load()}>
              Оновити стан
            </Button>
          </div>
        )}
        {writtenPending && !busy && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void saveWritten(writtenPending)}>
              Повторити збереження
            </Button>
            <Button className="secondary" onClick={() => void load()}>
              Оновити стан
            </Button>
          </div>
        )}
        {current && session.mode === "written" ? (
          <div className="grid gap-5">
            <div className="study-card !my-0 min-h-[220px] text-center">
              <strong lang={frontEnglish ? "en" : "uk"}>
                {frontEnglish ? current.english : current.ukrainian}
              </strong>
              {(frontEnglish ? current.exampleEn : current.exampleUk) && (
                <span>
                  {frontEnglish ? current.exampleEn : current.exampleUk}
                </span>
              )}
            </div>
            {!evaluation ? (
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void checkAnswer();
                }}
              >
                <label className="label" htmlFor="written-answer">
                  Твій переклад
                </label>
                <Input
                  id="written-answer"
                  value={writtenText}
                  onChange={(event) => setWrittenText(event.target.value)}
                  maxLength={1000}
                  required
                  autoComplete="off"
                  disabled={busy}
                  placeholder={
                    frontEnglish ? "Введи українською" : "Введи англійською"
                  }
                />
                <Button type="submit" disabled={busy || !writtenText.trim()}>
                  {busy ? "Перевіряємо…" : "Перевірити"}
                </Button>
              </form>
            ) : (
              <div className="grid gap-3" role="status">
                <h2>
                  {evaluation.correct ? "Правильно" : "Перевір відповідь"}
                </h2>
                <p>
                  Твоя відповідь: <strong>{writtenText.trim()}</strong>
                </p>
                <p>
                  Основний варіант: <strong>{evaluation.expected}</strong>
                </p>
                {evaluation.alternatives.length > 0 && (
                  <p>
                    Інші збережені варіанти:{" "}
                    {evaluation.alternatives.join(", ")}
                  </p>
                )}
                {!evaluation.correct && (
                  <>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={overrideCorrect}
                        disabled={busy || !!writtenPending}
                        onChange={(event) => {
                          setOverrideCorrect(event.target.checked);
                          if (!event.target.checked) setSaveAlternative(false);
                        }}
                      />{" "}
                      Моя відповідь правильна
                    </label>
                    {overrideCorrect && (
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={saveAlternative}
                          disabled={busy || !!writtenPending}
                          onChange={(event) =>
                            setSaveAlternative(event.target.checked)
                          }
                        />{" "}
                        Зберегти відповідь як альтернативну
                      </label>
                    )}
                  </>
                )}
                <Button
                  disabled={busy || !!writtenPending}
                  onClick={() => void saveWritten()}
                >
                  {busy ? "Зберігаємо…" : "Продовжити"}
                </Button>
              </div>
            )}
          </div>
        ) : current ? (
          <>
            <span id="study-card-help" className="sr-only">
              Стрілка ліворуч позначає «Не знаю», стрілка праворуч — «Знаю».
              Пробіл або Enter перевертає картку.
            </span>
            <div className="relative overflow-hidden px-1">
              <AnimatePresence mode="wait" custom={exit}>
                <m.button
                  data-study-card
                  key={`${session.round}-${current.id}-${current.direction}`}
                  type="button"
                  className="study-card !my-2 min-h-[300px] cursor-grab touch-pan-y text-center active:cursor-grabbing"
                  aria-label={`${frontEnglish !== flipped ? current.english : current.ukrainian}. Перевернути картку`}
                  aria-describedby="study-card-help"
                  style={{ perspective: "1200px" }}
                  aria-pressed={flipped}
                  disabled={busy || !!pending || !!writtenPending}
                  initial={
                    reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
                  }
                  animate={{ opacity: 1, scale: 1, x: 0, rotate: 0 }}
                  exit={
                    reduced
                      ? { opacity: 0 }
                      : { opacity: 0, x: exit * 220, rotate: exit * 8 }
                  }
                  transition={{ duration: reduced ? 0.1 : 0.25 }}
                  drag={busy || pending ? false : "x"}
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.65}
                  onDragStart={() => {
                    dragging.current = true;
                  }}
                  onDragEnd={(_event, info) => {
                    if (info.offset.x > 80 || info.velocity.x > 600)
                      void submit("known");
                    else if (info.offset.x < -80 || info.velocity.x < -600)
                      void submit("unknown");
                    setTimeout(() => {
                      dragging.current = false;
                    }, 0);
                  }}
                  onClick={() => {
                    if (!dragging.current) setFlipped((v) => !v);
                  }}
                >
                  <FlashcardFaces
                    flipped={flipped}
                    frontText={
                      frontEnglish ? current.english : current.ukrainian
                    }
                    backText={
                      frontEnglish ? current.ukrainian : current.english
                    }
                    frontLanguage={frontEnglish ? "en" : "uk"}
                    backExample={
                      (frontEnglish ? current.exampleUk : current.exampleEn) ||
                      current.note
                    }
                  />
                </m.button>
              </AnimatePresence>
            </div>
          </>
        ) : session.unknown > 0 && !session.completed ? (
          <div className="grid justify-items-center gap-4 py-8 text-center">
            <span className="rounded-full bg-muted p-4">
              <RotateCcw size={24} />
            </span>
            <h2 className="text-2xl font-semibold">Коло завершено</h2>
            <p>Для наступного кола залишилось карток: {session.unknown}.</p>
            <Button disabled={busy} onClick={() => void nextRound()}>
              <RotateCcw size={16} /> Повторити незнайомі
            </Button>
          </div>
        ) : (
          <div className="grid justify-items-center gap-4 py-8 text-center">
            <span className="rounded-full bg-muted p-4">
              <Check size={24} />
            </span>
            <h2 className="text-2xl font-semibold">
              {session.endedEarly
                ? "Сесію завершено достроково"
                : "Сесію завершено"}
            </h2>
            <div className="grid w-full gap-3 text-left sm:grid-cols-3">
              <div className="rounded-xl bg-muted p-4">
                <span className="text-sm">Опрацьовано карток</span>
                <strong className="mt-1 block text-2xl">
                  {session.summary.cards}
                </strong>
              </div>
              <div className="rounded-xl bg-muted p-4">
                <span className="text-sm">Помилкових відповідей</span>
                <strong className="mt-1 block text-2xl">
                  {session.summary.mistakes}
                </strong>
              </div>
              <div className="rounded-xl bg-muted p-4">
                <span className="text-sm">Найближче повторення</span>
                <strong className="mt-1 block text-base">
                  {session.summary.nextDue
                    ? new Intl.DateTimeFormat("uk-UA", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(session.summary.nextDue))
                    : "Немає даних"}
                </strong>
              </div>
            </div>
            <Link className="btn" to={`/collections/${session.collectionId}`}>
              До колекції <ArrowRight size={16} />
            </Link>
          </div>
        )}
      </section>
    </>
  );
}
