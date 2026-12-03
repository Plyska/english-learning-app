import { useState } from "react";
import { Button, Feedback, Input } from "@/shared/ui/controls";

export function SubtitlesPage() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
          Для перекладу локальний API передає слово й поточну репліку до Gemini.
          Новий код замінює попередній.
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
