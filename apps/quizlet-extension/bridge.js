/* global chrome, window, location */
window.addEventListener("message", async (event) => {
  if (
    event.source !== window ||
    event.origin !== location.origin ||
    location.pathname !== "/collections"
  )
    return;
  const data = event.data;
  if (
    data?.type !== "english:read-quizlet" ||
    typeof data.requestId !== "string" ||
    typeof data.url !== "string"
  )
    return;
  const reply = (type, body = {}) =>
    window.postMessage(
      { type, requestId: data.requestId, ...body },
      location.origin,
    );
  reply("english:quizlet-started");
  try {
    const result = await chrome.runtime.sendMessage({
      type: "read-set",
      url: data.url,
    });
    reply("english:quizlet-result", result);
  } catch {
    reply("english:quizlet-result", {
      error: "Онови сторінку застосунку й повтори імпорт.",
    });
  }
});
