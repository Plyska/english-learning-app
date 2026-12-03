/* global chrome, document */
const get = (id) => document.getElementById(id);
let active = false;
async function send(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (result.error) throw new Error(result.error);
  return result;
}
async function refresh() {
  const result = await send({ type: "status" });
  active = result.enabled;
  get("toggle").disabled = !result.onSite || !result.connected;
  get("toggle").textContent = active
    ? "Вимкнути у вкладці"
    : "Увімкнути у вкладці";
  get("settings").open = !result.connected;
  if (!result.onSite)
    get("status").textContent = "Відкрий фільм на hdrezka-home.tv.";
}
function report(error) {
  get("status").textContent = error.message;
}
get("connect").onclick = async () => {
  try {
    await send({ type: "connect", code: get("code").value.trim() });
    get("code").value = "";
    get("status").textContent = "Код збережено.";
    await refresh();
  } catch (error) {
    report(error);
  }
};
get("toggle").onclick = async () => {
  try {
    await send({ type: "set-enabled", enabled: !active });
    await refresh();
    get("status").textContent = active
      ? "Наведи на слово в субтитрах."
      : "Вимкнено.";
  } catch (error) {
    report(error);
  }
};
refresh().catch(report);
