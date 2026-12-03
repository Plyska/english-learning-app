/* global chrome, document, window, Node, MutationObserver, ResizeObserver, requestAnimationFrame, cancelAnimationFrame, setTimeout, clearTimeout, crypto */
(() => {
  const selector = "#pjs_cdnplayer_subtitle";

  // Preserve offsets into PlayerJS's original text nodes so a word split by
  // inline markup still maps to the right rendered rectangle.
  function readCue(root) {
    let cue = "";
    const nodes = [];
    function visit(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        nodes.push({ node, start: cue.length, end: cue.length + node.length });
        cue += node.data;
      } else if (node.nodeName === "BR") {
        cue += "\n";
      } else {
        for (const child of node.childNodes) visit(child);
      }
    }
    visit(root);
    const words = [];
    if (!cue.trim() || cue.length > 2000) return { cue: "", words };
    for (const match of cue.matchAll(/[A-Za-z]+(?:['’‑-][A-Za-z]+)*/gu)) {
      const start = match.index;
      const end = start + match[0].length;
      const first = nodes.find((n) => n.end > start);
      const last = nodes.find((n) => n.end >= end);
      const range = document.createRange();
      range.setStart(first.node, start - first.start);
      range.setEnd(last.node, end - last.start);
      const rects = Array.from(range.getClientRects()).filter(
        (r) => r.width && r.height,
      );
      for (const rect of rects) words.push({ word: match[0], rect });
    }
    return { cue, words };
  }

  function start() {
    const host = document.createElement("div");
    host.setAttribute("data-hdrezka-word-layer", "");
    host.style.cssText =
      "all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:2147483647!important";
    const shadow = host.attachShadow({ mode: "closed" });
    const css = document.createElement("style");
    css.textContent = `
      button { position:absolute; margin:0; border:0; border-radius:3px; padding:0; background:transparent; color:transparent; cursor:help; pointer-events:auto; }
      button:hover,button:focus-visible { background:rgba(255,230,145,.24); outline:2px solid #ffe98a; }
      output { position:absolute; display:block; box-sizing:border-box; max-width:min(23rem,96%); width:max-content; padding:.45rem .7rem; border-radius:6px; background:#221d24; color:white; box-shadow:0 2px 8px #0006; font:500 16px/1.35 system-ui,sans-serif; overflow-wrap:anywhere; }
      output[hidden] {display:none;}
    `;
    const targets = document.createElement("div");
    const hint = document.createElement("output");
    hint.hidden = true;
    hint.setAttribute("aria-live", "polite");
    shadow.append(css, targets, hint);
    let subtitle = null;
    let frame = 0;
    let generation = 0;
    let timer;
    let previousLayout = "";
    let currentCue = "";
    let activeButton = null;
    let saving = false;
    let hoveredButton = null;
    let focusedButton = null;
    let pausedVideo = null;
    let resumeTimer;
    function clearPausedVideo() {
      if (pausedVideo)
        pausedVideo.removeEventListener("play", clearPausedVideo);
      pausedVideo = null;
    }
    function resumePlayer() {
      clearTimeout(resumeTimer);
      const video = pausedVideo;
      clearPausedVideo();
      if (video?.isConnected && video.paused && !video.ended) {
        void video.play().catch(() => {});
      }
    }
    function scheduleResume() {
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        if (!hoveredButton && !focusedButton) resumePlayer();
      }, 0);
    }
    function pausePlayer() {
      clearTimeout(resumeTimer);
      for (
        let parent = subtitle?.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
      ) {
        const video = parent.querySelector("video");
        if (video) {
          if (!video.paused) {
            clearPausedVideo();
            pausedVideo = video;
            video.addEventListener("play", clearPausedVideo, { once: true });
            video.pause();
          }
          return;
        }
      }
    }
    function dismiss() {
      generation++;
      clearTimeout(timer);
      activeButton = null;
      hint.hidden = true;
    }
    function show(button, message) {
      const r = button.getBoundingClientRect(),
        h = host.getBoundingClientRect();
      hint.textContent = message;
      hint.hidden = false;
      hint.style.left =
        Math.max(0, Math.min(r.left - h.left, h.width - hint.offsetWidth)) +
        "px";
      const top = r.top - h.top - hint.offsetHeight - 5;
      hint.style.top =
        (top < 0
          ? Math.min(h.height - hint.offsetHeight, r.bottom - h.top + 5)
          : top) + "px";
    }
    function select(button) {
      if (activeButton === button) return;
      dismiss();
      activeButton = button;
      const version = generation;
      const word = button.getAttribute("aria-label"),
        cue = currentCue;
      timer = setTimeout(async () => {
        if (version !== generation) return;
        show(button, "Перекладаємо…");
        let text;
        try {
          const result = await chrome.runtime.sendMessage({
            type: "translate",
            word,
            cue,
          });
          text =
            result?.translation || result?.error || "Переклад недоступний.";
        } catch {
          text = "Онови вкладку й підключи розширення ще раз.";
        }
        if (version === generation) show(button, text);
      }, 350);
    }
    function render() {
      frame = 0;
      const parent = document.fullscreenElement || document.body;
      if (
        !parent ||
        !subtitle ||
        (document.fullscreenElement && !parent.contains(subtitle)) ||
        !subtitle.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        })
      ) {
        hoveredButton = null;
        focusedButton = null;
        scheduleResume();
        host.remove();
        previousLayout = "";
        dismiss();
        return;
      }
      if (host.parentNode !== parent) parent.append(host);
      const { cue, words } = readCue(subtitle);
      const h = host.getBoundingClientRect();
      const bounds = words.map(({ rect }) => [
        rect.left - h.left,
        rect.top - h.top,
        rect.width,
        rect.height,
      ]);
      const layout = JSON.stringify([cue, bounds]);
      if (layout === previousLayout) return;
      previousLayout = layout;
      currentCue = cue;
      dismiss();
      hoveredButton = null;
      focusedButton = null;
      scheduleResume();
      const buttons = words.map(({ word }, i) => {
        const [x, y, w, height] = bounds[i];
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("aria-label", word);
        button.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${height}px`;
        button.onpointerenter = () => {
          hoveredButton = button;
          select(button);
          pausePlayer();
        };
        button.onfocus = () => {
          if (!button.matches(":focus-visible")) return;
          focusedButton = button;
          select(button);
          pausePlayer();
        };
        button.onpointerleave = () => {
          if (hoveredButton === button) hoveredButton = null;
          if (activeButton === button && focusedButton !== button) dismiss();
          scheduleResume();
        };
        button.onblur = () => {
          if (focusedButton === button) focusedButton = null;
          if (activeButton === button && hoveredButton !== button) dismiss();
          scheduleResume();
        };
        button.onclick = async (event) => {
          event.stopPropagation();
          select(button);
          if (saving) return;
          saving = true;
          clearTimeout(timer);
          generation++;
          const version = generation;
          const word = button.getAttribute("aria-label");
          const cue = currentCue;
          try {
            show(button, "Зберігаємо…");
            const translated = await chrome.runtime.sendMessage({
              type: "translate",
              word,
              cue,
            });
            if (!translated.translation)
              throw new Error(translated.error || "Переклад недоступний.");
            const result = await chrome.runtime.sendMessage({
              type: "save-card",
              word,
              cue,
              translation: translated.translation,
              id: crypto.randomUUID(),
            });
            if (result.error) throw new Error(result.error);
            if (version === generation) show(button, "Додано до колекції");
          } catch (error) {
            if (version === generation)
              show(button, error.message || "Не вдалося зберегти картку.");
          } finally {
            saving = false;
          }
        };
        button.onkeydown = (event) => {
          if (event.key === "Escape") dismiss();
        };
        return button;
      });
      targets.replaceChildren(...buttons);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(render);
    }
    const size = new ResizeObserver(schedule);
    const changes = new MutationObserver(schedule);
    function attach() {
      const next = document.querySelector(selector);
      if (next === subtitle) return;
      size.disconnect();
      changes.disconnect();
      subtitle = next;
      previousLayout = "";
      if (next) {
        size.observe(next);
        changes.observe(next, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
        for (
          let ancestor = next.parentElement;
          ancestor;
          ancestor = ancestor.parentElement
        ) {
          changes.observe(ancestor, {
            attributes: true,
            attributeFilter: ["style", "class", "hidden"],
          });
        }
      }
      schedule();
    }
    const playerChanges = new MutationObserver(() => {
      if (!subtitle?.isConnected || !subtitle.matches(selector)) attach();
    });
    playerChanges.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["id"],
    });
    attach();
    document.addEventListener("fullscreenchange", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    return () => {
      changes.disconnect();
      size.disconnect();
      playerChanges.disconnect();
      document.removeEventListener("fullscreenchange", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      cancelAnimationFrame(frame);
      dismiss();
      host.remove();
      resumePlayer();
    };
  }

  let stop,
    toggled = false;
  function enable(value) {
    if (value && !stop) stop = start();
    else if (!value && stop) {
      stop();
      stop = undefined;
    }
  }
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "toggle") {
      toggled = true;
      enable(message.enabled);
    }
  });
  chrome.runtime
    .sendMessage({ type: "status" })
    .then((result) => {
      if (!toggled) enable(result?.enabled);
    })
    .catch(() => {});
})();
