/* global chrome, URL, setTimeout */
function setId(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !["quizlet.com", "www.quizlet.com"].includes(url.hostname) ||
      url.port ||
      url.username ||
      url.password
    )
      return null;
    return (
      url.pathname.match(
        /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(\d+)(?:\/[^/]+)?\/?$/i,
      )?.[1] ?? null
    );
  } catch {
    return null;
  }
}

const defaultOrigins = [
  "http://localhost:5181",
  "http://127.0.0.1:5181",
  "http://localhost:3011",
  "http://127.0.0.1:3011",
];
function collectionsOrigin(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.pathname === "/collections"
    )
      return url.origin;
  } catch {
    /* This tab has no application URL. */
  }
  return null;
}
chrome.action.onClicked.addListener(async (tab) => {
  const origin = collectionsOrigin(tab.url);
  if (origin) {
    await chrome.storage.local.set({ appOrigin: origin });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "OK" });
  }
});

async function readSet(url, appTabId, origin) {
  if (
    !defaultOrigins.includes(origin) &&
    (await chrome.storage.local.get("appOrigin")).appOrigin !== origin
  ) {
    throw new Error(
      "Для цього локального порту натисни значок розширення на сторінці колекцій і повтори імпорт.",
    );
  }
  const id = setId(url);
  if (!id) throw new Error("Вкажи посилання на набір Quizlet.");
  const tabs = await chrome.tabs.query({
    url: ["https://quizlet.com/*", "https://www.quizlet.com/*"],
    currentWindow: true,
  });
  const existing = tabs.find((tab) => setId(tab.url) === id);
  const tab = existing
    ? await chrome.tabs.update(existing.id, { active: true })
    : await chrome.tabs.create({ url, active: true });
  let hint =
    "Відкрий список карток у вкладці Quizlet, за потреби увійди й повтори імпорт.";
  for (let attempt = 0; attempt < 45; attempt++) {
    const current = await chrome.tabs.get(tab.id);
    if (current.status === "complete" && setId(current.url) === id) {
      const frames = await chrome.scripting
        .executeScript({ target: { tabId: tab.id }, files: ["read-set.js"] })
        .catch(() => []);
      const result = frames[0]?.result;
      if (result?.cards?.length) {
        await chrome.tabs.update(appTabId, { active: true });
        return result;
      }
      if (result?.error) {
        hint = result.error;
        break;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 550));
  }
  await chrome.tabs.update(appTabId, { active: true });
  throw new Error(hint);
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const origin = collectionsOrigin(sender.tab?.url ?? sender.url);
  if (
    !origin ||
    !sender.tab ||
    sender.frameId !== 0 ||
    message?.type !== "read-set"
  )
    return;
  readSet(message.url, sender.tab.id, origin).then(reply, (error) =>
    reply({ error: error.message || "Не вдалося відкрити набір." }),
  );
  return true;
});
