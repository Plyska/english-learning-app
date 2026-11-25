import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button, Feedback, Input, Textarea } from "@/shared/ui/controls";
import { collectionsApi, errorMessage } from "./api";
import { Modal } from "./Forms";
import { parseQuizlet } from "./parseQuizlet";

import { fetchQuizletSet } from "./quizletBridge";

export function QuizletImport({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState("");
  const [method, setMethod] = useState<"url" | "text">("url");
  const [url, setUrl] = useState("");
  const [remote, setRemote] = useState<
    { english: string; ukrainian: string }[]
  >([]);
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [text, setText] = useState("");
  const [reversed, setReversed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const parsed = useMemo(() => {
    if (method === "text") return parseQuizlet(text, reversed);
    return {
      cards: reversed
        ? remote.map((card) => ({
            english: card.ukrainian,
            ukrainian: card.english,
          }))
        : remote,
    };
  }, [text, reversed, method, remote]);
  async function read() {
    if (reading || !url.trim()) return;
    setReading(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    try {
      const set = await fetchQuizletSet(url.trim(), controller.signal);
      setRemote(set.cards);
      setTitle(set.title);
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || !parsed.cards.length || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await collectionsApi.createFromImport(
        id,
        title.trim(),
        parsed.cards,
      );
      onSaved(result.id);
    } catch (cause) {
      setSaving(false);
      setError(errorMessage(cause));
    }
  }
  return (
    <Modal
      title="Імпорт із Quizlet"
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form className="grid gap-4" onSubmit={submit}>
        <fieldset disabled={saving || reading} className="flex gap-4">
          <legend className="sr-only">Джерело імпорту</legend>
          {(["url", "text"] as const).map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="quizlet-method"
                checked={method === value}
                onChange={() => {
                  setMethod(value);
                  setError("");
                }}
              />
              {value === "url" ? "За посиланням" : "З тексту"}
            </label>
          ))}
        </fieldset>
        {method === "url" ? (
          <>
            <label className="grid gap-2 font-medium">
              Посилання на набір
              <Input
                type="url"
                placeholder="https://quizlet.com/…"
                value={url}
                disabled={saving || reading}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setRemote([]);
                  setError("");
                }}
              />
            </label>
            <Button
              className="secondary"
              disabled={saving || reading || !url.trim()}
              onClick={() => void read()}
            >
              {reading ? "Читаємо набір…" : "Завантажити картки"}
            </Button>
            <details className="text-sm text-muted-foreground">
              <summary className="cursor-pointer">
                Як підключити розширення Chrome
              </summary>
              <p className="mt-2">
                Відкрий <code>chrome://extensions</code>, увімкни режим
                розробника й натисни «Завантажити розпаковане розширення».
                Вибери папку <code>apps/quizlet-extension</code> з цього проєкту
                й онови сторінку застосунку. Якщо застосунок працює на іншому
                порту, натисни значок розширення на сторінці колекцій.
              </p>
            </details>
          </>
        ) : (
          <label className="grid gap-2 font-medium">
            Слова й переклади
            <Textarea
              rows={6}
              autoFocus
              disabled={saving}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError("");
              }}
              placeholder={"to recall\nпригадувати\nto notice\nпомічати"}
            />
            <span className="text-sm font-normal text-muted-foreground">
              Слово й переклад на сусідніх рядках або через табуляцію в одному
              рядку.
            </span>
          </label>
        )}
        {parsed.error && <Feedback error>{parsed.error}</Feedback>}
        {parsed.cards.length > 0 && (
          <>
            <label className="grid gap-2 font-medium">
              Назва нової колекції
              <Input
                value={title}
                required
                maxLength={160}
                disabled={saving || reading}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Назва набору"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={reversed}
                disabled={saving}
                onChange={(e) => setReversed(e.target.checked)}
              />{" "}
              Український текст стоїть першим
            </label>
            <div className="max-h-52 overflow-auto rounded-lg border border-border">
              <table className="w-full table-fixed text-left text-sm">
                <caption className="sr-only">
                  Попередній перегляд карток
                </caption>
                <thead className="sticky top-0 bg-muted">
                  <tr>
                    <th className="p-2" scope="col">
                      Англійська
                    </th>
                    <th className="p-2" scope="col">
                      Українська
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.cards.map((card, index) => (
                    <tr key={index} className="border-t border-border">
                      <td lang="en" className="break-words p-2">
                        {card.english}
                      </td>
                      <td lang="uk" className="break-words p-2">
                        {card.ukrainian}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-muted-foreground">
              Карток для перегляду: {parsed.cards.length}. Однакові пари буде
              пропущено.
            </p>
          </>
        )}
        {error && <Feedback error>{error}</Feedback>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button className="secondary" disabled={saving} onClick={onClose}>
            Скасувати
          </Button>
          <Button
            type="submit"
            disabled={
              saving || reading || !title.trim() || !parsed.cards.length
            }
          >
            {saving ? "Імпортуємо…" : "Створити колекцію"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
