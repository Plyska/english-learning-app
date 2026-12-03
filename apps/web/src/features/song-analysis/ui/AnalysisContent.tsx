import { useMemo, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button, Tab, TabList, TabPanel, Tabs } from "@/shared/ui/controls";
import { CreateAnalysisCards } from "@/features/create-cards-from-analysis";
import {
  getAnnotations,
  splitLyrics,
  type Annotation,
} from "../lib/annotations";
import type { SavedAnalysis } from "../lib/saved";

type Category = "all" | Annotation["category"];
const labels: Record<Category, string> = {
  all: "Усе",
  vocabulary: "Лексика і сленг",
  grammar: "Граматика",
  subtext: "Підтекст і стиль",
};
const itemLabels: Record<Annotation["category"], string> = {
  vocabulary: "Лексика",
  grammar: "Граматика",
  subtext: "Підтекст і стиль",
};
function scrollOptions(): ScrollIntoViewOptions {
  return {
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
    block: "center",
  };
}

export function AnalysisContent({
  saved,
  cardSource,
}: {
  saved: SavedAnalysis;
  cardSource?: { songId: string; analysisId: string };
}) {
  const [cardItems, setCardItems] = useState<string[]>([]);
  const [preparingCards, setPreparingCards] = useState(false);
  const [category, setCategory] = useState<Category>("all");
  const [selected, setSelected] = useState<number[]>([]);
  const explanationRef = useRef<HTMLElement>(null);
  const lyricRefs = useRef(new Map<number, HTMLButtonElement>());
  const annotations = useMemo(
    () => getAnnotations(saved.result.analysis),
    [saved],
  );
  const segments = useMemo(
    () => splitLyrics(saved.lyrics, annotations),
    [saved, annotations],
  );
  const filtered = annotations
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => category === "all" || item.category === category)
    .sort(
      (a, b) =>
        Number(selected.includes(b.index)) - Number(selected.includes(a.index)),
    );
  function selectQuote(indexes: number[]) {
    setCategory("all");
    setSelected(indexes);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      explanationRef.current?.scrollIntoView(scrollOptions());
    }
  }
  function selectExplanation(index: number) {
    setSelected([index]);
    const segment = segments.find((part) =>
      part.annotationIndexes.includes(index),
    );
    if (!segment) return;
    const target = lyricRefs.current.get(segment.start);
    target?.scrollIntoView(scrollOptions());
    target?.focus({ preventScroll: true });
  }
  return (
    <>
      <section
        aria-label="Картки з аналізу"
        className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-4"
      >
        <div>
          <h2 className="text-base font-semibold">
            Збережи вирази для повторення
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {cardSource
              ? "Познач потрібні елементи розбору й перевір майбутні картки."
              : "Спочатку збережи або перенеси розбір до бібліотеки пісень."}
          </p>
        </div>
        <Button
          disabled={!cardSource || !cardItems.length}
          onClick={() => setPreparingCards(true)}
        >
          Підготувати картки ({cardItems.length})
        </Button>
      </section>
      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)] lg:gap-16">
        <section aria-labelledby="lyrics-heading">
          <div className="flex items-center justify-between gap-4 border-b border-border pb-3">
            <h2
              id="lyrics-heading"
              className="text-sm font-bold uppercase tracking-[0.1em]"
            >
              Текст пісні
            </h2>
            <span className="text-xs text-muted-foreground">
              Обери виділений фрагмент
            </span>
          </div>
          <div className="mt-6 whitespace-pre-wrap break-words text-base font-medium leading-8 sm:text-lg sm:leading-9">
            {segments.map((segment) =>
              segment.annotationIndexes.length ? (
                <button
                  key={segment.start}
                  type="button"
                  ref={(node) => {
                    if (node) lyricRefs.current.set(segment.start, node);
                    else lyricRefs.current.delete(segment.start);
                  }}
                  onClick={() => selectQuote(segment.annotationIndexes)}
                  aria-pressed={segment.annotationIndexes.some((index) =>
                    selected.includes(index),
                  )}
                  className="cursor-pointer whitespace-pre-wrap rounded-sm bg-muted text-left underline decoration-transparent underline-offset-4 transition-colors hover:bg-highlight focus-visible:bg-highlight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:bg-highlight"
                >
                  {segment.text}
                </button>
              ) : (
                <span key={segment.start}>{segment.text}</span>
              ),
            )}
          </div>
          {annotations.length === 0 && (
            <p className="mt-6 text-sm text-muted-foreground">
              У цьому аналізі немає фрагментів для виділення.
            </p>
          )}
        </section>
        <aside
          ref={explanationRef}
          aria-label="Пояснення до тексту"
          className="h-fit rounded-xl border border-border bg-card p-6 sm:p-8 lg:sticky lg:top-6"
        >
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">
            Пояснення
          </p>
          <h2 className="mt-3 text-xl font-bold">Досліди текст</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Обери фрагмент у тексті або пояснення, щоб знайти його рядок.
          </p>
          <Tabs
            value={category}
            onValueChange={(value) => {
              setCategory(value as Category);
              setSelected([]);
            }}
            className="mt-5"
          >
            <TabList
              aria-label="Категорії розбору"
              className="flex flex-wrap gap-1 rounded-lg bg-muted p-1"
            >
              {(Object.keys(labels) as Category[]).map((value) => (
                <Tab
                  key={value}
                  value={value}
                  className="rounded-md px-3 py-2 text-xs font-medium text-muted-foreground outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
                >
                  {labels[value]}
                </Tab>
              ))}
            </TabList>
            <TabPanel value={category} className="mt-2" aria-live="polite">
              {filtered.length ? (
                filtered.map(({ item, index }) => (
                  <article
                    key={index}
                    className="border-b border-border py-5 last:border-0 last:pb-0"
                  >
                    <button
                      type="button"
                      onClick={() => selectExplanation(index)}
                      aria-pressed={selected.includes(index)}
                      className="group w-full rounded-sm text-left outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span className="text-xs font-bold uppercase tracking-[0.1em] text-primary">
                        {itemLabels[item.category]}
                      </span>
                      <span className="mt-2 flex items-start justify-between gap-3 text-lg font-bold leading-snug">
                        {item.title}
                        <ArrowUpRight
                          className="shrink-0 text-muted-foreground group-hover:text-primary"
                          size={17}
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                    {cardSource && (
                      <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={cardItems.includes(item.itemId)}
                          disabled={
                            !cardItems.includes(item.itemId) &&
                            cardItems.length >= 50
                          }
                          onChange={(event) =>
                            setCardItems((items) =>
                              event.target.checked
                                ? [...items, item.itemId]
                                : items.filter((id) => id !== item.itemId),
                            )
                          }
                        />
                        До навчальних карток
                        <span className="sr-only">: {item.title}</span>
                      </label>
                    )}
                    {selected.includes(index) && (
                      <div>
                        <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-foreground">
                          {item.explanation}
                        </p>
                        {item.uncertainty && (
                          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                            {item.uncertainty}
                          </p>
                        )}
                        {item.example && (
                          <p className="mt-3 whitespace-pre-wrap border-l-2 border-primary pl-4 text-sm italic leading-6 text-muted-foreground">
                            {item.example}
                          </p>
                        )}
                      </div>
                    )}
                  </article>
                ))
              ) : (
                <p className="py-5 text-sm text-muted-foreground">
                  У цій категорії поки немає пояснень.
                </p>
              )}
            </TabPanel>
          </Tabs>
        </aside>
      </div>
      {preparingCards && cardSource && (
        <CreateAnalysisCards
          {...cardSource}
          analysis={saved.result.analysis}
          itemIds={cardItems}
          onClose={() => setPreparingCards(false)}
        />
      )}
    </>
  );
}
