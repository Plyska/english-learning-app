import { useEffect, useState } from "react";
import { collectionsApi, type Collection } from "@/features/collections/api";
import { Button, Feedback, Input } from "@/shared/ui/controls";

export function SubtitlesPage() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionId, setCollectionId] = useState("");
  const [includeCue, setIncludeCue] = useState(true);
  const [settingsReady, setSettingsReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      collectionsApi.list("", controller.signal),
      fetch("/api/subtitles/settings", { signal: controller.signal }).then(
        async (response) => {
          if (!response.ok) throw new Error();
          return response.json() as Promise<{
            collectionId: string | null;
            includeCue: boolean;
          }>;
        },
      ),
    ])
      .then(([data, settings]) => {
        setCollections(data.collections);
        setCollectionId(settings.collectionId ?? "");
        setIncludeCue(settings.includeCue);
        setSettingsReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Не вдалося завантажити налаштування та колекції.");
      });
    return () => controller.abort();
  }, []);

  async function saveSettings() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/subtitles/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collectionId: collectionId || null,
          includeCue,
        }),
      });
      if (!response.ok) throw new Error();
      setNotice("Налаштування збережено.");
    } catch {
      setError(
        "Не вдалося зберегти налаштування. Перевір колекцію та підключення.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function connection(action: "connect" | "revoke") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/subtitles/connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { code: string | null };
      setCode(data.code ?? "");
      if (action === "revoke") setNotice("Доступ до перекладу відкликано.");
    } catch {
      setError("Не вдалося змінити підключення. Перевір локальний API.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-layout">
      <div className="page-heading">
        <h1>Субтитри HDrezka</h1>
      </div>
      <section className="panel settings-panel grid gap-4">
        <h2>Збереження слів</h2>
        <label className="grid gap-2">
          Колекція для нових карток
          <select
            value={collectionId}
            onChange={(event) => setCollectionId(event.target.value)}
            disabled={!settingsReady}
          >
            <option value="">За замовчуванням — Слова з субтитрів</option>
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.title}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-muted-foreground">
          Колекція за замовчуванням створиться під час першого збереження.
        </p>
        <label className="grid gap-2">
          Що зберігати
          <select
            value={includeCue ? "cue" : "word"}
            onChange={(event) => setIncludeCue(event.target.value === "cue")}
            disabled={!settingsReady}
          >
            <option value="cue">Слово з фразою з субтитрів</option>
            <option value="word">Лише слово</option>
          </select>
        </label>
        <p>
          Наведи на слово, щоб поставити відео на паузу й побачити переклад.
          Відведи курсор, щоб продовжити перегляд. Проведи мишею по кількох
          словах, щоб перекласти фразу. Натисни «+» біля перекладу, щоб додати
          картку.
        </p>
        <div>
          <Button
            disabled={busy || !settingsReady}
            onClick={() => void saveSettings()}
          >
            Зберегти налаштування
          </Button>
        </div>
      </section>
      <section className="panel settings-panel grid gap-4">
        <h2>Підключення Chrome</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            У <code>chrome://extensions</code> увімкни режим розробника й
            завантаж папку <code>apps/hdrezka-extension</code> як розпаковане
            розширення.
          </li>
          <li>
            Створи код і встав його в «Підключення до застосунку» в меню
            розширення. Після перезапуску API створи новий код.
          </li>
          <li>
            На <strong>hdrezka-home.tv</strong> вибери «Оригінал + субтитри» й
            англійську доріжку. Увімкни розширення для вкладки та наведи на
            слово.
          </li>
        </ol>
        <p className="text-sm text-muted-foreground">
          Для окремих слів використовується локальний словник. Фрази, відсутні в
          словнику слова та переклад за контекстом надсилаються до Gemini. Новий
          код замінює попередній.
        </p>
        <p className="text-sm text-muted-foreground">
          Дані словника — учасники Wiktionary, через kaikki.org і
          koreader-dicts.{" "}
          <a
            href="https://creativecommons.org/licenses/by-sa/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY-SA 4.0
          </a>
          .
        </p>
        <div className="button-row">
          <Button disabled={busy} onClick={() => void connection("connect")}>
            Створити код
          </Button>
          <Button
            className="secondary"
            disabled={busy}
            onClick={() => void connection("revoke")}
          >
            Відкликати доступ
          </Button>
        </div>
        {code && (
          <label className="grid gap-2">
            Код для розширення
            <Input
              value={code}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </label>
        )}
        {notice && <Feedback>{notice}</Feedback>}
        {error && <Feedback error>{error}</Feedback>}
      </section>
    </div>
  );
}
