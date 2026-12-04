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
      for (const rect of rects)
        words.push({ word: match[0], rect, start, end });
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
      .word { position:absolute; margin:0; border:0; border-radius:3px; padding:0; background:transparent; color:transparent; cursor:help; pointer-events:auto; }
      .word:hover,.word:focus-visible,.word.selected { background:rgba(255,230,145,.35); outline:2px solid #ffe98a; }
      .translation { position:absolute; display:flex; align-items:center; gap:.35rem; box-sizing:border-box; max-width:min(24rem,96%); width:max-content; padding:.4rem .45rem .4rem .75rem; border-radius:8px; background:#221d24; color:white; box-shadow:0 2px 8px #0006; font:500 16px/1.4 system-ui,sans-serif; pointer-events:auto; overflow-wrap:anywhere; }
      .translation[hidden] { display:none; }
      .translation p { margin:0; padding-right:.75rem; border-right:1px solid rgba(255,255,255,.2); white-space:pre-wrap; min-width:0; }
      .word-content { display:flex; flex-direction:column; align-items:flex-start; gap:3px; min-width:0; padding-right:.75rem; border-right:1px solid rgba(255,255,255,.2); }
      .word-content p { padding:0; border:0; }
      .word-content select { box-sizing:border-box; max-width:100%; border:0; padding:0; background:#221d24; color:white; font:inherit; cursor:pointer; }
      .word-content .context { border:0; padding:0; background:transparent; color:#b6c1b9; font:400 12px/1.3 system-ui,sans-serif; text-decoration:underline; text-underline-offset:2px; cursor:pointer; }
      .word-content .context:hover { color:white; }
      .word-content [hidden] { display:none; }
      .translation .add { flex:none; align-self:center; display:flex; align-items:center; justify-content:center; width:32px; height:32px; padding:0; border:0; background:transparent; color:rgba(255,255,255,.65); cursor:pointer; }
      .translation .add::before { content:""; width:14px; height:14px; background:linear-gradient(currentColor,currentColor) center / 14px 1.5px no-repeat, linear-gradient(currentColor,currentColor) center / 1.5px 14px no-repeat; }
      .translation .add:not(:disabled):hover { color:rgba(255,255,255,.95); }
      .translation .add:disabled { opacity:.45; cursor:default; }
      .translation .add:focus-visible { outline:2px solid white; outline-offset:2px; }
    `;
    const targets = document.createElement("div");
    const hint = document.createElement("div");
    hint.className = "translation";
    hint.hidden = true;
    const hintText = document.createElement("p");
    hintText.setAttribute("aria-live", "polite");
    const wordContent = document.createElement("div");
    wordContent.className = "word-content";
    const wordOptions = document.createElement("select");
    wordOptions.setAttribute("aria-label", "Значення зі словника");
    wordOptions.hidden = true;
    const contextual = document.createElement("button");
    contextual.className = "context";
    contextual.type = "button";
    contextual.textContent = "Перекласти в контексті";
    contextual.hidden = true;
    wordContent.append(hintText, wordOptions, contextual);
    const saveWord = document.createElement("button");
    saveWord.className = "add";
    saveWord.type = "button";
    saveWord.setAttribute("aria-label", "Додати до колекції");
    hint.append(wordContent, saveWord);
    const panel = document.createElement("div");
    panel.className = "translation";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Переклад фрази");
    const phraseTranslation = document.createElement("p");
    phraseTranslation.setAttribute("aria-live", "polite");
    const savePhrase = document.createElement("button");
    savePhrase.className = "add";
    savePhrase.type = "button";
    savePhrase.setAttribute("aria-label", "Додати до колекції");
    panel.append(phraseTranslation, savePhrase);
    shadow.append(css, targets, hint, panel);
    const toastHost = document.createElement("div");
    toastHost.style.cssText =
      "all:initial!important;position:fixed!important;top:24px!important;right:24px!important;z-index:2147483647!important;pointer-events:none!important";
    const toastShadow = toastHost.attachShadow({ mode: "closed" });
    const toastStyle = document.createElement("style");
    toastStyle.textContent = `
      .toast { display:flex; align-items:center; gap:10px; padding:10px 14px; border:1px solid rgba(148,220,171,.22); border-radius:10px; background:rgba(25,34,29,.95); color:#f3fff5; box-shadow:0 6px 24px #0005; font:500 14px/1.35 system-ui,sans-serif; animation:toast-in .22s ease-out both; }
      .check { display:grid; place-items:center; flex:none; width:24px; height:24px; border-radius:50%; background:rgba(94,210,130,.18); color:#79e59a; }
      .check::after { content:""; width:10px; height:6px; border-left:2px solid currentColor; border-bottom:2px solid currentColor; transform:translateY(-1px) rotate(-45deg); animation:check-in .3s ease-out both; }
      @keyframes toast-in { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:translateY(0); } }
      @keyframes check-in { from { opacity:0; transform:translateY(-1px) rotate(-45deg) scale(.5); } to { opacity:1; transform:translateY(-1px) rotate(-45deg) scale(1); } }
      @media (prefers-reduced-motion: reduce) { .toast, .check::after { animation:none; } }
    `;
    const toastStatus = document.createElement("div");
    toastStatus.setAttribute("role", "status");
    toastStatus.setAttribute("aria-live", "polite");
    toastShadow.append(toastStyle, toastStatus);
    let subtitle = null;
    let frame = 0;
    let generation = 0;
    let timer;
    let previousLayout = "";
    let currentCue = "";
    let activeButton = null;
    let hintEngaged = false;
    let hintLeaveTimer;
    let hoveredButton = null;
    let focusedButton = null;
    let pausedVideo = null;
    let resumeTimer;
    let drag = null;
    let phraseOpen = false;
    let suppressClick = false;
    let toastTimer;
    let stopped = false;
    function showSaved() {
      if (stopped) return;
      const parent = document.fullscreenElement || document.body;
      if (!parent) return;
      if (toastHost.parentNode !== parent) parent.append(toastHost);
      clearTimeout(toastTimer);
      const toast = document.createElement("div");
      toast.className = "toast";
      const check = document.createElement("span");
      check.className = "check";
      check.setAttribute("aria-hidden", "true");
      const message = document.createElement("span");
      message.textContent = "Додано до колекції";
      toast.append(check, message);
      toastStatus.replaceChildren(toast);
      toastTimer = setTimeout(() => {
        toastStatus.replaceChildren();
        toastHost.remove();
      }, 2400);
    }
    function moveToast() {
      if (!toastHost.isConnected) return;
      const parent = document.fullscreenElement || document.body;
      if (parent && toastHost.parentNode !== parent) parent.append(toastHost);
    }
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
        if (
          !hoveredButton &&
          !focusedButton &&
          !hintEngaged &&
          !hintLeaveTimer &&
          !drag &&
          !phraseOpen
        )
          resumePlayer();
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
      clearTimeout(hintLeaveTimer);
      hintLeaveTimer = undefined;
      hintEngaged = false;
      activeButton = null;
      hint.hidden = true;
    }
    function clearSelection() {
      for (const button of targets.querySelectorAll(".selected"))
        button.classList.remove("selected");
    }
    function closePanel() {
      if (!phraseOpen) return;
      phraseOpen = false;
      panel.hidden = true;
      clearSelection();
      dismiss();
      scheduleResume();
    }
    function highlightSelection() {
      if (!drag) return;
      const start = Math.min(drag.start, drag.end);
      const end = Math.max(drag.start, drag.end);
      for (const [index, button] of Array.from(targets.children).entries())
        button.classList.toggle("selected", index >= start && index <= end);
    }
    async function openPhrase(first, last, words, cue) {
      dismiss();
      phraseOpen = true;
      const version = generation;
      const word = cue.slice(words[first].start, words[last].end).trim();
      const anchor = targets.children[first].getBoundingClientRect();
      const bounds = host.getBoundingClientRect();
      phraseTranslation.textContent = "Перекладаємо…";
      savePhrase.disabled = true;
      panel.hidden = false;
      panel.style.left =
        Math.max(
          0,
          Math.min(anchor.left - bounds.left, bounds.width - panel.offsetWidth),
        ) + "px";
      const top = anchor.top - bounds.top - panel.offsetHeight - 8;
      panel.style.top =
        (top < 0
          ? Math.min(
              bounds.height - panel.offsetHeight,
              anchor.bottom - bounds.top + 8,
            )
          : top) + "px";
      let translation = "";
      try {
        const result = await chrome.runtime.sendMessage({
          type: "translate",
          word,
          cue,
        });
        if (!result.translation)
          throw new Error(result.error || "Переклад недоступний.");
        translation = result.translation;
        if (version !== generation || !phraseOpen) return;
        phraseTranslation.textContent = translation;
        savePhrase.disabled = false;
      } catch (error) {
        if (version === generation && phraseOpen)
          phraseTranslation.textContent =
            error.message || "Переклад недоступний.";
      }
      const id = crypto.randomUUID();
      savePhrase.onclick = async () => {
        savePhrase.disabled = true;
        try {
          const result = await chrome.runtime.sendMessage({
            type: "save-card",
            word,
            cue,
            translation,
            id,
          });
          if (result.error) throw new Error(result.error);
          showSaved();
          if (version === generation && phraseOpen) {
            closePanel();
            resumePlayer();
          }
        } catch (error) {
          if (version === generation && phraseOpen) {
            phraseTranslation.textContent =
              error.message || "Не вдалося зберегти картку.";
            savePhrase.disabled = false;
          }
        }
      };
    }
    function show(button, message) {
      const r = button.getBoundingClientRect(),
        h = host.getBoundingClientRect();
      hintText.textContent = message;
      hint.hidden = false;
      hint.style.left =
        Math.max(
          0,
          Math.min(
            r.left + r.width / 2 - h.left - hint.offsetWidth + 23,
            h.width - hint.offsetWidth,
          ),
        ) + "px";
      const top = r.top - h.top - hint.offsetHeight - 5;
      hint.style.top =
        (top < 0
          ? Math.min(h.height - hint.offsetHeight, r.bottom - h.top + 5)
          : top) + "px";
    }
    function select(button) {
      if (drag || phraseOpen) return;
      if (activeButton === button) return;
      dismiss();
      activeButton = button;
      const version = generation;
      const word = button.getAttribute("aria-label"),
        cue = currentCue;
      const id = crypto.randomUUID();
      saveWord.disabled = true;
      wordOptions.hidden = true;
      contextual.hidden = true;
      timer = setTimeout(async () => {
        if (version !== generation) return;
        show(button, "Перекладаємо…");
        try {
          const result = await chrome.runtime.sendMessage({
            type: "translate",
            word,
            cue,
          });
          if (!result?.translation)
            throw new Error(result?.error || "Переклад недоступний.");
          if (version !== generation) return;
          let translation = result.translation;
          if (result.source === "dictionary" && Array.isArray(result.options)) {
            wordOptions.replaceChildren();
            result.options.forEach((item, index) => {
              const option = document.createElement("option");
              option.value = String(index);
              option.textContent = item.lemma
                ? `${item.translation} (${item.lemma})`
                : item.translation;
              wordOptions.append(option);
            });
            wordOptions.hidden = false;
            contextual.hidden = false;
            contextual.disabled = false;
            wordOptions.onchange = () => {
              translation =
                result.options[Number(wordOptions.value)].translation;
            };
            show(button, "Словник");
            contextual.onclick = async () => {
              contextual.disabled = true;
              try {
                const contextualResult = await chrome.runtime.sendMessage({
                  type: "translate",
                  word,
                  cue,
                  contextual: true,
                });
                if (!contextualResult?.translation)
                  throw new Error(
                    contextualResult?.error || "Переклад недоступний.",
                  );
                if (version !== generation) return;
                translation = contextualResult.translation;
                wordOptions.hidden = true;
                contextual.hidden = true;
                show(button, translation);
              } catch (error) {
                if (version === generation) {
                  hintText.textContent =
                    error.message || "Переклад недоступний.";
                  contextual.disabled = false;
                }
              }
            };
          } else {
            show(button, translation);
          }
          saveWord.disabled = false;
          saveWord.onclick = async () => {
            saveWord.disabled = true;
            try {
              const saved = await chrome.runtime.sendMessage({
                type: "save-card",
                word,
                cue,
                translation,
                id,
              });
              if (saved.error) throw new Error(saved.error);
              showSaved();
              if (version === generation) {
                dismiss();
                resumePlayer();
              }
            } catch (error) {
              if (version === generation) {
                hintText.textContent =
                  error.message || "Не вдалося зберегти картку.";
                saveWord.disabled = false;
              }
            }
          };
        } catch (error) {
          if (version === generation)
            show(button, error.message || "Не вдалося отримати переклад.");
        }
      }, 350);
    }
    function leaveHint() {
      clearTimeout(hintLeaveTimer);
      hintLeaveTimer = setTimeout(() => {
        hintLeaveTimer = undefined;
        if (!hoveredButton && !focusedButton && !hintEngaged) {
          dismiss();
          scheduleResume();
        }
      }, 350);
    }
    hint.onpointerenter = () => {
      clearTimeout(hintLeaveTimer);
      hintLeaveTimer = undefined;
      hintEngaged = true;
      clearTimeout(resumeTimer);
    };
    hint.onpointerleave = () => {
      hintEngaged = false;
      leaveHint();
    };
    hint.onfocusin = () => {
      clearTimeout(hintLeaveTimer);
      hintLeaveTimer = undefined;
      hintEngaged = true;
      clearTimeout(resumeTimer);
    };
    hint.onfocusout = (event) => {
      if (hint.contains(event.relatedTarget)) return;
      hintEngaged = false;
      leaveHint();
    };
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
        drag = null;
        closePanel();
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
      drag = null;
      closePanel();
      dismiss();
      hoveredButton = null;
      focusedButton = null;
      scheduleResume();
      const buttons = words.map(({ word }, i) => {
        const [x, y, w, height] = bounds[i];
        const button = document.createElement("button");
        button.className = "word";
        button.type = "button";
        button.setAttribute("aria-label", word);
        button.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${height}px`;
        button.onpointerenter = () => {
          clearTimeout(hintLeaveTimer);
          hintLeaveTimer = undefined;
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
          if (
            !drag &&
            !phraseOpen &&
            activeButton === button &&
            focusedButton !== button
          ) {
            if (hint.hidden) dismiss();
            else leaveHint();
          }
          scheduleResume();
        };
        button.onblur = () => {
          if (focusedButton === button) focusedButton = null;
          if (
            !drag &&
            !phraseOpen &&
            activeButton === button &&
            hoveredButton !== button
          ) {
            if (hint.hidden) dismiss();
            else leaveHint();
          }
          scheduleResume();
        };
        button.onpointerdown = (event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          event.stopPropagation();
          closePanel();
          dismiss();
          pausePlayer();
          drag = {
            start: i,
            end: i,
            words,
            cue: currentCue,
            pointerId: event.pointerId,
          };
        };
        button.onclick = (event) => {
          event.stopPropagation();
          if (suppressClick || phraseOpen) return;
          select(button);
        };
        button.onkeydown = (event) => {
          if (event.key === "Escape") dismiss();
        };
        return button;
      });
      targets.replaceChildren(...buttons);
    }
    function moveSelection(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const buttons = Array.from(targets.children);
      const index = buttons.findIndex((button) => {
        const rect = button.getBoundingClientRect();
        return (
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom
        );
      });
      if (index >= 0 && index !== drag.end) {
        drag.end = index;
        highlightSelection();
      }
    }
    function endSelection(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const selected = drag;
      drag = null;
      const first = Math.min(selected.start, selected.end);
      const last = Math.max(selected.start, selected.end);
      if (
        event.type !== "pointercancel" &&
        selected.words[first].start !== selected.words[last].start
      ) {
        suppressClick = true;
        setTimeout(() => {
          suppressClick = false;
        }, 0);
        void openPhrase(first, last, selected.words, selected.cue);
      } else {
        clearSelection();
        scheduleResume();
      }
    }
    function dismissOutside(event) {
      if (phraseOpen && !event.composedPath().includes(host)) closePanel();
    }
    function dismissOnEscape(event) {
      if (event.key === "Escape" && phraseOpen) closePanel();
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
    document.addEventListener("fullscreenchange", moveToast);
    document.addEventListener("pointermove", moveSelection, true);
    document.addEventListener("pointerup", endSelection, true);
    document.addEventListener("pointercancel", endSelection, true);
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissOnEscape, true);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    return () => {
      stopped = true;
      clearTimeout(toastTimer);
      toastHost.remove();
      changes.disconnect();
      size.disconnect();
      playerChanges.disconnect();
      document.removeEventListener("fullscreenchange", schedule);
      document.removeEventListener("fullscreenchange", moveToast);
      document.removeEventListener("pointermove", moveSelection, true);
      document.removeEventListener("pointerup", endSelection, true);
      document.removeEventListener("pointercancel", endSelection, true);
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissOnEscape, true);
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
