import * as Dialog from "@radix-ui/react-dialog";
import { useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button, Input, Textarea, Feedback } from "@/shared/ui/controls";
import {
  ApiError,
  collectionsApi,
  errorMessage,
  type Card,
  type CardInput,
  type Collection,
  type Direction,
  type PartOfSpeech,
} from "./api";

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-20 bg-[#20151b80]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[21] max-h-[90vh] w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[var(--corner)] bg-card p-6 text-foreground shadow-xl"
        >
          <div className="mb-5 flex items-center justify-between gap-4">
            <Dialog.Title className="text-xl font-semibold">
              {title}
            </Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Закрити">
              <X size={20} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
const fieldClass = "grid gap-2";
export function CollectionForm({
  collection,
  onClose,
  onSaved,
}: {
  collection?: Collection;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState(collection?.title ?? "");
  const [description, setDescription] = useState(collection?.description ?? "");
  const [directions, setDirections] = useState<Direction[]>(
    collection?.enabledDirections ?? ["en-to-uk"],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!directions.length) {
      setError("Обери хоча б один напрямок навчання.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const input = {
        title: title.trim(),
        description: description.trim(),
        enabledDirections: directions,
      };
      if (collection) await collectionsApi.update(collection, input);
      else await collectionsApi.create(id, input);
      onSaved(collection?.id ?? id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={collection ? "Редагувати колекцію" : "Нова колекція"}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={save} className="grid gap-4">
        <label className={fieldClass}>
          Назва
          <Input
            required
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Наприклад, слова з пісень"
          />
        </label>
        <label className={fieldClass}>
          Опис{" "}
          <span className="text-sm text-muted-foreground">Необов’язково</span>
          <Textarea
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />
        </label>
        <fieldset className="grid gap-2">
          <legend className="mb-2 font-medium">Напрямки навчання</legend>
          {(["en-to-uk", "uk-to-en"] as const).map((d) => (
            <label key={d} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={directions.includes(d)}
                onChange={(e) =>
                  setDirections(
                    e.target.checked
                      ? [...directions, d]
                      : directions.filter((x) => x !== d),
                  )
                }
              />
              {d === "en-to-uk"
                ? "Англійська → українська"
                : "Українська → англійська"}
            </label>
          ))}
        </fieldset>
        {error && <Feedback error>{error}</Feedback>}
        <div className="button-row">
          <Button className="secondary" onClick={onClose} disabled={busy}>
            Скасувати
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Зберігаємо…" : "Зберегти"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
const lines = (value: string) =>
  value
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean);
export function CardForm({
  collectionId,
  card,
  onClose,
  onSaved,
}: {
  collectionId: string;
  card?: Card;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [english, setEnglish] = useState(card?.english ?? "");
  const [ukrainian, setUkrainian] = useState(card?.ukrainian ?? "");
  const [partOfSpeech, setPartOfSpeech] = useState<PartOfSpeech | "">(
    card?.partOfSpeech ?? "",
  );
  const [alternativeEn, setAlternativeEn] = useState(
    card?.acceptedAnswers.english.join("\n") ?? "",
  );
  const [alternativeUk, setAlternativeUk] = useState(
    card?.acceptedAnswers.ukrainian.join("\n") ?? "",
  );
  const [exampleEn, setExampleEn] = useState(card?.exampleEn ?? "");
  const [exampleUk, setExampleUk] = useState(card?.exampleUk ?? "");
  const [note, setNote] = useState(card?.note ?? "");
  const [tags, setTags] = useState(card?.tags.join(", ") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  async function save(allowDuplicate = false) {
    setBusy(true);
    setError("");
    setDuplicate(false);
    const input: CardInput = {
      english: english.trim(),
      ukrainian: ukrainian.trim(),
      partOfSpeech: partOfSpeech || null,
      acceptedAnswers: {
        english: lines(alternativeEn),
        ukrainian: lines(alternativeUk),
      },
      exampleEn: exampleEn.trim(),
      exampleUk: exampleUk.trim(),
      note: note.trim(),
      tags: tags
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    };
    try {
      if (card) await collectionsApi.updateCard(card, input, allowDuplicate);
      else
        await collectionsApi.createCard(
          collectionId,
          id,
          input,
          allowDuplicate,
        );
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setDuplicate(err instanceof ApiError && err.code === "duplicate");
    } finally {
      setBusy(false);
    }
  }
  const changedMeaning =
    card &&
    (english.trim() !== card.english || ukrainian.trim() !== card.ukrainian);
  return (
    <Modal
      title={card ? "Редагувати картку" : "Нова картка"}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="grid gap-4"
      >
        <label className={fieldClass}>
          Англійською
          <Input
            required
            maxLength={1000}
            value={english}
            onChange={(e) => setEnglish(e.target.value)}
          />
        </label>
        <fieldset className="grid gap-2">
          <legend className="mb-2 font-medium">
            Частина мови або тип виразу
          </legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["", "Без позначки"],
                ["noun", "noun"],
                ["adj", "adj"],
                ["verb", "verb"],
                ["phrase", "phrase"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className={`cursor-pointer rounded-lg border px-3 py-2 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${partOfSpeech === value ? "border-primary bg-muted font-semibold" : "border-border"}`}
              >
                <input
                  className="sr-only"
                  type="radio"
                  name="partOfSpeech"
                  value={value}
                  checked={partOfSpeech === value}
                  onChange={() => setPartOfSpeech(value)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={fieldClass}>
          Українською
          <Input
            required
            maxLength={1000}
            value={ukrainian}
            onChange={(e) => setUkrainian(e.target.value)}
          />
        </label>
        {changedMeaning && (
          <p className="text-sm text-muted-foreground">
            Зміна слова або перекладу скине прогрес цієї картки та прибере її з
            незавершених сесій.
          </p>
        )}
        <details>
          <summary className="cursor-pointer font-medium">
            Додаткові поля
          </summary>
          <div className="mt-4 grid gap-4">
            <label className={fieldClass}>
              Альтернативні відповіді англійською{" "}
              <span className="text-sm text-muted-foreground">
                Кожна з нового рядка
              </span>
              <Textarea
                rows={2}
                value={alternativeEn}
                onChange={(e) => setAlternativeEn(e.target.value)}
              />
            </label>
            <label className={fieldClass}>
              Альтернативні відповіді українською{" "}
              <span className="text-sm text-muted-foreground">
                Кожна з нового рядка
              </span>
              <Textarea
                rows={2}
                value={alternativeUk}
                onChange={(e) => setAlternativeUk(e.target.value)}
              />
            </label>
            <label className={fieldClass}>
              Приклад англійською
              <Textarea
                maxLength={2000}
                rows={2}
                value={exampleEn}
                onChange={(e) => setExampleEn(e.target.value)}
              />
            </label>
            <label className={fieldClass}>
              Переклад прикладу
              <Textarea
                maxLength={2000}
                rows={2}
                value={exampleUk}
                onChange={(e) => setExampleUk(e.target.value)}
              />
            </label>
            <label className={fieldClass}>
              Нотатка
              <Textarea
                maxLength={4000}
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <label className={fieldClass}>
              Теги{" "}
              <span className="text-sm text-muted-foreground">Через кому</span>
              <Input value={tags} onChange={(e) => setTags(e.target.value)} />
            </label>
          </div>
        </details>
        {error && <Feedback error>{error}</Feedback>}
        {duplicate && (
          <Button
            className="secondary"
            disabled={busy}
            onClick={() => void save(true)}
          >
            Зберегти попри дубль
          </Button>
        )}
        <div className="button-row">
          <Button className="secondary" onClick={onClose} disabled={busy}>
            Скасувати
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Зберігаємо…" : "Зберегти"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
