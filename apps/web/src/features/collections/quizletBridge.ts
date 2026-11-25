type Pair = { english: string; ukrainian: string };

export async function fetchQuizletSet(
  input: string,
  signal: AbortSignal,
): Promise<{ title: string; cards: Pair[] }> {
  const url = URL.parse(input);
  if (
    !url ||
    url.protocol !== "https:" ||
    !["quizlet.com", "www.quizlet.com"].includes(url.hostname) ||
    url.port ||
    url.username ||
    url.password ||
    !/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?\d+(?:\/[^/]+)?\/?$/i.test(url.pathname)
  ) {
    throw new Error("Вкажи посилання на сторінку набору Quizlet.");
  }
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    let timer = window.setTimeout(
      () =>
        fail(
          "Для імпорту за посиланням установи розширення Chrome й онови цю сторінку.",
        ),
      1500,
    );
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      signal.removeEventListener("abort", cancel);
    }
    function fail(message: string) {
      cleanup();
      reject(new Error(message));
    }
    function cancel() {
      fail("Імпорт скасовано.");
    }
    function receive(event: MessageEvent) {
      const data = event.data;
      if (
        event.origin !== location.origin ||
        event.source !== window ||
        data?.requestId !== requestId
      )
        return;
      if (data.type === "english:quizlet-started") {
        clearTimeout(timer);
        timer = window.setTimeout(
          () => fail("Відкрий набір у Quizlet і повтори імпорт."),
          35_000,
        );
        return;
      }
      if (data.type !== "english:quizlet-result") return;
      if (typeof data.error === "string") return fail(data.error);
      if (
        !Array.isArray(data.cards) ||
        !data.cards.length ||
        data.cards.length > 1000 ||
        !data.cards.every(
          (pair: Pair) =>
            pair &&
            [pair.english, pair.ukrainian].every(
              (value) =>
                typeof value === "string" &&
                value.trim().length &&
                value.length <= 1000,
            ),
        )
      ) {
        return fail(
          "Перевір набір. Потрібні 1–1000 карток із текстом до 1000 символів на кожному боці.",
        );
      }
      if (new TextEncoder().encode(JSON.stringify(data.cards)).length > 990_000)
        return fail("Набір завеликий. Використай імпорт тексту частинами.");
      cleanup();
      resolve({
        title: typeof data.title === "string" ? data.title.slice(0, 160) : "",
        cards: data.cards,
      });
    }
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    window.addEventListener("message", receive);
    window.postMessage(
      { type: "english:read-quizlet", requestId, url: url.href },
      location.origin,
    );
  });
}
