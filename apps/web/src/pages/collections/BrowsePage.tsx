import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Shuffle } from "lucide-react";
import {
  collectionsApi,
  errorMessage,
  type Card,
  type Collection,
  type Direction,
} from "@/features/collections/api";
import { FlashcardFaces } from "@/features/flashcards/FlashcardFaces";
import { Badge, Button, Feedback, Progress } from "@/shared/ui/controls";

export function BrowsePage() {
  const { id = "" } = useParams();
  const reduced = useReducedMotion();
  const [collection, setCollection] = useState<Collection>();
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [direction, setDirection] = useState<Direction>("en-to-uk");
  const dragging = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    collectionsApi
      .get(id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setCollection(result.collection);
          setCards(result.cards);
          setDirection(result.collection.enabledDirections[0]);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id]);
  const move = useCallback(
    (step: number) => {
      setIndex((value) =>
        Math.max(0, Math.min(cards.length - 1, value + step)),
      );
      setFlipped(false);
    },
    [cards.length],
  );
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        event.repeat ||
        target?.isContentEditable ||
        target?.closest("input,textarea,select,[role=dialog]") ||
        (target?.closest("button") && !target.closest("[data-browse-card]"))
      )
        return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        move(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        move(-1);
      } else if (event.code === "Space" && !target?.closest("button")) {
        event.preventDefault();
        setFlipped((value) => !value);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [move]);
  function shuffle() {
    const next = [...cards];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setCards(next);
    setIndex(0);
    setFlipped(false);
  }
  if (loading) return <p role="status">Завантажуємо картки…</p>;
  if (!collection)
    return (
      <div className="empty panel">
        <h1>Не вдалося відкрити колекцію</h1>
        <Feedback error>{error}</Feedback>
        <Link className="btn" to="/collections">
          До колекцій
        </Link>
      </div>
    );
  const card = cards[index];
  const frontEnglish = direction === "en-to-uk";
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Link className="back !mb-0" to={`/collections/${id}`}>
          <ArrowLeft size={16} /> До колекції
        </Link>
        <Badge>Перегляд</Badge>
      </div>
      <div className="page-heading">
        <h1 className="min-w-0 flex-[1_1_360px]">{collection.title}</h1>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <div
            className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1"
            role="group"
            aria-label="Напрямок перегляду"
          >
            {(
              [
                ["en-to-uk", "EN → UK"],
                ["uk-to-en", "UK → EN"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={direction === value}
                className={`rounded-md px-3 py-2 text-sm ${direction === value ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}
                onClick={() => {
                  setDirection(value);
                  setFlipped(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <Button
            className="secondary"
            disabled={cards.length < 2}
            onClick={shuffle}
          >
            <Shuffle size={15} /> Перемішати
          </Button>
        </div>
      </div>
      <section className="panel grid w-full gap-5" aria-label="Перегляд карток">
        <p>Перегляд не змінює навчальний прогрес і розклад повторень.</p>
        {card ? (
          <>
            <div className="grid gap-3">
              <div className="flex items-center justify-between text-sm">
                <span>
                  Картка {index + 1} з {cards.length}
                </span>
              </div>
              <Progress
                value={index + 1}
                max={cards.length}
                label="Позиція в колекції"
              />
            </div>
            <span className="sr-only" id="browse-help">
              Стрілки ліворуч і праворуч перемикають картки. Пробіл або Enter
              перевертає картку.
            </span>
            <div className="relative overflow-hidden px-1">
              <AnimatePresence mode="wait">
                <m.button
                  key={card.id}
                  data-browse-card
                  type="button"
                  className="study-card !my-2 min-h-[300px] cursor-grab touch-pan-y text-center active:cursor-grabbing"
                  aria-label={`${frontEnglish !== flipped ? card.english : card.ukrainian}. Перевернути картку`}
                  aria-describedby="browse-help"
                  aria-pressed={flipped}
                  style={{ perspective: "1200px" }}
                  initial={
                    reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
                  }
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduced ? 0.1 : 0.2 }}
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.65}
                  onDragStart={() => {
                    dragging.current = true;
                  }}
                  onDragEnd={(_event, info) => {
                    if (info.offset.x < -80 || info.velocity.x < -600) move(1);
                    else if (info.offset.x > 80 || info.velocity.x > 600)
                      move(-1);
                    setTimeout(() => {
                      dragging.current = false;
                    }, 0);
                  }}
                  onClick={() => {
                    if (!dragging.current) setFlipped((value) => !value);
                  }}
                >
                  <FlashcardFaces
                    flipped={flipped}
                    frontText={frontEnglish ? card.english : card.ukrainian}
                    backText={frontEnglish ? card.ukrainian : card.english}
                    frontLanguage={frontEnglish ? "en" : "uk"}
                    backExample={
                      (frontEnglish ? card.exampleUk : card.exampleEn) ||
                      card.note
                    }
                  />
                </m.button>
              </AnimatePresence>
            </div>
            <div className="flex flex-wrap justify-between gap-3">
              <Button
                className="secondary"
                disabled={index === 0}
                onClick={() => move(-1)}
              >
                <ArrowLeft size={16} /> Назад
              </Button>
              <Button
                className="secondary"
                disabled={index >= cards.length - 1}
                onClick={() => move(1)}
              >
                Далі <ArrowRight size={16} />
              </Button>
            </div>
          </>
        ) : (
          <p>У колекції ще немає карток.</p>
        )}
      </section>
    </>
  );
}
