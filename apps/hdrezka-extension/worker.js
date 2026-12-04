/* global chrome, fetch, URL, AbortSignal */
const playerOrigin = "https://hdrezka-home.tv";
const tabKey = (id) => `enabled:${id}`;
const ready = chrome.storage.local.setAccessLevel({
  accessLevel: "TRUSTED_CONTEXTS",
});
const keyPattern = /^(\d{1,5})\.([0-9a-f]{64})$/;

async function enabled(id) {
  return (await chrome.storage.session.get(tabKey(id)))[tabKey(id)] === true;
}

async function handle(message, sender) {
  await ready;
  if (sender.url === chrome.runtime.getURL("popup.html")) {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    const onSite = tab?.url && new URL(tab.url).origin === playerOrigin;
    if (message.type === "status") {
      return {
        onSite,
        connected: !!(await chrome.storage.local.get("code")).code,
        enabled: onSite && (await enabled(tab.id)),
      };
    }
    if (message.type === "connect") {
      const match = keyPattern.exec(message.code);
      if (!match || +match[1] < 1 || +match[1] > 65535)
        throw new Error("Скопіюй повний код зі сторінки «Субтитри».");
      await chrome.storage.local.set({ code: message.code });
      return {};
    }
    if (
      message.type === "set-enabled" &&
      onSite &&
      typeof message.enabled === "boolean"
    ) {
      await chrome.storage.session.set({ [tabKey(tab.id)]: message.enabled });
      await chrome.tabs
        .sendMessage(tab.id, { type: "toggle", enabled: message.enabled })
        .catch(() => {
          throw new Error(
            "Онови вкладку фільму після встановлення розширення.",
          );
        });
      return {};
    }
    return {};
  }

  if (
    !sender.tab?.url ||
    !sender.url ||
    new URL(sender.url).origin !== playerOrigin ||
    new URL(sender.tab.url).origin !== playerOrigin
  )
    return {};
  const active = await enabled(sender.tab.id);
  if (message.type === "status") return { enabled: active };
  if (!active || !["translate", "save-card"].includes(message.type)) return {};
  const { code } = await chrome.storage.local.get("code");
  const parts = keyPattern.exec(code ?? "");
  if (!parts) throw new Error("Підключи розширення на сторінці «Субтитри».");
  const response = await fetch(
    `http://127.0.0.1:${parts[1]}/api/subtitles/${message.type === "translate" ? "translate" : "cards"}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${parts[2]}`,
      },
      body: JSON.stringify(
        message.type === "translate"
          ? {
              word: message.word,
              cue: message.cue,
              ...(message.contextual ? { contextual: true } : {}),
            }
          : {
              word: message.word,
              cue: message.cue,
              translation: message.translation,
              id: message.id,
            },
      ),
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(15000),
    },
  );
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error ?? "Не вдалося отримати переклад.");
  return data;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  handle(message, sender).then(respond, (error) =>
    respond({
      error:
        error instanceof TypeError || error.name === "TimeoutError"
          ? "Не вдалося з’єднатися з локальним API."
          : error.message,
    }),
  );
  return true;
});
chrome.tabs.onRemoved.addListener((id) => {
  void chrome.storage.session.remove(tabKey(id));
});
