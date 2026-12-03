import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Layers,
  Plus,
  Pencil,
  Trash2,
  Play,
  CalendarClock,
  Import,
  PenLine,
  Eye,
} from "lucide-react";
import { Button, Input, Badge, Feedback } from "@/shared/ui/controls";
import { ConfirmAction } from "@/shared/ui/dialogs";
import {
  collectionsApi,
  errorMessage,
  type Card,
  type Collection,
  type CollectionDetails as Details,
} from "@/features/collections/api";
import { QuizletImport } from "@/features/collections/QuizletImport";
import { CardForm, CollectionForm } from "@/features/collections/Forms";
import { ExampleCollectionDetails } from "./CollectionPages";

export function CollectionsPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        setLoading(true);
        setError("");
        collectionsApi
          .list(query.trim(), controller.signal)
          .then((result) => setCollections(result.collections))
          .catch((err) => {
            if (!controller.signal.aborted) setError(errorMessage(err));
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      },
      query ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Колекції карток</h1>
          <p className="muted">Збирай слова та фрази, які хочеш запам’ятати.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="secondary" onClick={() => setImporting(true)}>
            <Import size={16} /> Імпорт із Quizlet
          </Button>
          <Button onClick={() => setCreating(true)}>
            <Plus size={16} /> Створити колекцію
          </Button>
        </div>
      </div>
      <div className="mb-5">
        <label className="label" htmlFor="collections-search">
          Пошук колекцій і слів
        </label>
        <Input
          id="collections-search"
          type="search"
          placeholder="Назва, слово або переклад"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error && <Feedback error>{error}</Feedback>}
      {loading ? (
        <p role="status" className="muted">
          Завантажуємо колекції…
        </p>
      ) : !error && collections.length === 0 ? (
        <div className="empty panel">
          <Layers size={30} />
          <h2>
            {query ? "Нічого не знайдено" : "Тут з’являться твої колекції"}
          </h2>
          <p>
            {query
              ? "Спробуй інший запит."
              : "Створи першу колекцію або переглянь приклад."}
          </p>
          {!query && (
            <Button onClick={() => setCreating(true)}>Створити колекцію</Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {collections.map((collection) => (
            <Link
              key={collection.id}
              to={`/collections/${collection.id}`}
              className="panel flex min-h-40 flex-col gap-3 transition-colors hover:border-primary"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xl font-semibold">{collection.title}</h2>
                <ArrowRight size={18} />
              </div>
              {collection.description && (
                <p className="muted line-clamp-3">{collection.description}</p>
              )}
              <span className="mt-auto text-sm text-muted-foreground">
                Карток: {collection.cardCount}
              </span>
            </Link>
          ))}
        </div>
      )}
      <div className="mt-6">
        <Link className="back" to="/collections/example">
          Переглянути демонстраційну колекцію <ArrowRight size={16} />
        </Link>
      </div>
      {importing && (
        <QuizletImport
          onClose={() => setImporting(false)}
          onSaved={(id) => navigate(`/collections/${id}`)}
        />
      )}
      {creating && (
        <CollectionForm
          onClose={() => setCreating(false)}
          onSaved={(id) => navigate(`/collections/${id}`)}
        />
      )}
    </>
  );
}
export function CollectionDetails() {
  const { id } = useParams();
  return id === "example" ? (
    <ExampleCollectionDetails />
  ) : (
    <StoredCollection key={id} id={id ?? ""} />
  );
}
function StoredCollection({ id }: { id: string }) {
  const navigate = useNavigate();
  const [data, setData] = useState<Details>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingCollection, setEditingCollection] = useState(false);
  const [editingCard, setEditingCard] = useState<Card | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const result = await collectionsApi.get(id, signal);
        if (!signal?.aborted) {
          setData(result);
          setError("");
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
  async function removeCollection() {
    if (!data) return;
    setBusy(true);
    try {
      await collectionsApi.remove(data.collection);
      navigate("/collections");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function removeCard(card: Card) {
    setBusy(true);
    try {
      await collectionsApi.removeCard(card);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <p role="status">Завантажуємо колекцію…</p>;
  if (!data)
    return (
      <div className="empty panel">
        <h1>Не вдалося відкрити колекцію</h1>
        <p role="alert">{error}</p>
        <Link className="btn" to="/collections">
          До колекцій
        </Link>
      </div>
    );
  const { collection, cards } = data;
  function status(card: Card) {
    const directions = new Set([
      ...collection.enabledDirections,
      ...Object.keys(card.progress),
    ]);
    const progress = [...directions].map(
      (direction) => card.progress[direction],
    );
    if (progress.every((entry) => !entry || entry.reviewCount === 0))
      return "new";
    if (
      progress.every(
        (entry) => entry && entry.reviewCount > 0 && entry.stage >= 4,
      )
    )
      return "mastered";
    return "learning";
  }
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Link className="back !mb-0" to="/collections">
          <ArrowLeft size={16} /> До колекцій
        </Link>
        <Badge>Карток: {collection.cardCount}</Badge>
      </div>
      <h1>{collection.title}</h1>
      <div className="mb-6 mt-5 flex flex-wrap items-center gap-2">
        {cards.length > 0 && (
          <Link className="btn" to={`/collections/${id}/practice`}>
            <Play size={15} /> Вивчати
          </Link>
        )}
        {cards.length > 0 && (
          <Link
            className="btn secondary"
            to={`/collections/${id}/practice?scope=due`}
          >
            <CalendarClock size={15} /> Повторити сьогодні
          </Link>
        )}
        {cards.length > 0 && (
          <Link className="btn secondary" to={`/collections/${id}/browse`}>
            <Eye size={15} /> Перегляд
          </Link>
        )}
        {cards.length > 0 && (
          <Link
            className="btn secondary"
            to={`/collections/${id}/practice?mode=written`}
          >
            <PenLine size={15} /> Письмово
          </Link>
        )}
        <Button onClick={() => setEditingCard("new")} disabled={busy}>
          <Plus size={16} /> Додати картку
        </Button>
        <div className="ml-auto flex gap-2">
          <Button
            className="secondary"
            aria-label="Редагувати колекцію"
            title="Редагувати колекцію"
            onClick={() => setEditingCollection(true)}
            disabled={busy}
          >
            <Pencil size={15} />
          </Button>
          <ConfirmAction
            trigger={
              <Button
                className="secondary"
                aria-label="Видалити колекцію"
                title="Видалити колекцію"
                disabled={busy}
              >
                <Trash2 size={15} />
              </Button>
            }
            title="Видалити колекцію?"
            description={`Буде видалено колекцію та всі її картки (${collection.cardCount}). Цю дію неможливо скасувати.`}
            action="Видалити"
            onConfirm={() => void removeCollection()}
          />
        </div>
      </div>
      {error && <Feedback error>{error}</Feedback>}
      <section aria-label="Картки колекції">
        {cards.length ? (
          <div className="grid gap-3">
            {cards.map((card) => (
              <article
                key={card.id}
                className="panel grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4"
              >
                <div className="grid min-w-0 gap-1 break-words">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <strong
                      lang="en"
                      className="text-xl leading-tight font-semibold text-primary sm:text-2xl"
                    >
                      {card.english}
                    </strong>
                    {card.partOfSpeech && <Badge>{card.partOfSpeech}</Badge>}
                  </div>
                  <span
                    lang="uk"
                    className="text-lg font-medium text-foreground"
                  >
                    {card.ukrainian}
                  </span>
                  {status(card) !== "learning" && (
                    <span className="text-sm text-muted-foreground">
                      {status(card) === "new" ? "Нова" : "Засвоєна"}
                    </span>
                  )}
                  {card.exampleEn && (
                    <span
                      className="mt-3 text-sm text-muted-foreground"
                      lang="en"
                    >
                      {card.exampleEn}
                    </span>
                  )}
                  {!!card.songSources?.length && (
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer font-medium">
                        Джерела з пісень ({card.songSources.length})
                      </summary>
                      <div className="mt-2 grid gap-3">
                        {card.songSources.map((source) => (
                          <div
                            key={`${source.analysisId}:${source.itemId}`}
                            className="border-l-2 border-border pl-3"
                          >
                            <Link
                              className="font-medium text-primary underline underline-offset-2"
                              to={`/songs/${source.songId}`}
                            >
                              {source.title || "Пісня без назви"}
                              {source.artist ? ` · ${source.artist}` : ""}
                            </Link>
                            <p lang="en" className="mt-1 whitespace-pre-wrap">
                              {source.quote}
                            </p>
                            {source.exampleEn && (
                              <p lang="en" className="mt-2 whitespace-pre-wrap">
                                {source.exampleEn}
                              </p>
                            )}
                            {source.exampleUk && (
                              <p className="whitespace-pre-wrap">
                                {source.exampleUk}
                              </p>
                            )}
                            {source.note && (
                              <p className="mt-2 whitespace-pre-wrap text-muted-foreground">
                                {source.note}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
                <div className="flex shrink-0 items-start">
                  <div className="flex shrink-0 items-start gap-2">
                    <Button
                      className="secondary"
                      aria-label={`Редагувати ${card.english}`}
                      title={`Редагувати ${card.english}`}
                      onClick={() => setEditingCard(card)}
                      disabled={busy}
                    >
                      <Pencil size={15} />
                    </Button>
                    <ConfirmAction
                      trigger={
                        <Button
                          className="secondary"
                          aria-label={`Видалити ${card.english}`}
                          title={`Видалити ${card.english}`}
                          disabled={busy}
                        >
                          <Trash2 size={15} />
                        </Button>
                      }
                      title="Видалити картку?"
                      description={`Картку «${card.english}» та її навчальний прогрес буде видалено.`}
                      action="Видалити"
                      onConfirm={() => void removeCard(card)}
                    />
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty panel">
            <p>Карток ще немає. Додай перше слово.</p>
          </div>
        )}
      </section>
      {editingCollection && (
        <CollectionForm
          collection={collection}
          onClose={() => setEditingCollection(false)}
          onSaved={() => {
            setEditingCollection(false);
            void load();
          }}
        />
      )}{" "}
      {editingCard && (
        <CardForm
          collectionId={id}
          card={editingCard === "new" ? undefined : editingCard}
          onClose={() => setEditingCard(null)}
          onSaved={() => {
            setEditingCard(null);
            void load();
          }}
        />
      )}
    </>
  );
}
