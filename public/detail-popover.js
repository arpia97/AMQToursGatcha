const detailTrigger = "[data-detail-popup],[data-song-progress]";

export function songProgressTrigger(scope, index, details, escape) {
  const song = "Song " + (index + 1);
  return '<button type="button" class="song-progress-trigger" data-song-progress-key="' +
    escape(scope + ":" + index) + '" data-song-progress="' + escape(JSON.stringify({ song, ...details })) + '" aria-label="' +
    escape(song + ", " + details.result + ", show details") + '" aria-expanded="false"></button>';
}

function fillSongPopover(tip, details) {
  tip.classList.add("song-progress-popover");
  tip.dataset.result = details.spectator ? "revealed" : details.partial ? "partial" : details.correct ? "correct" : "incorrect";
  tip.innerHTML = '<div class="song-progress-content"><header class="song-progress-head"><span></span><div class="song-progress-status"><strong></strong><span class="song-progress-lobby" hidden></span></div></header>' +
    '<div class="song-progress-track"><strong></strong><span></span><span></span></div>' +
    '<div class="song-progress-answer"><span></span><strong></strong></div></div>';
  const [number, result, lobby, primary, secondary, tertiary, answerLabel, answer] = tip.querySelectorAll(
    ".song-progress-head > span, .song-progress-status > *, .song-progress-track > *, .song-progress-answer > *",
  );
  number.textContent = details.song;
  result.textContent = (details.spectator || details.partial ? "" : details.correct ? "✓ " : "× ") + details.result;
  tip.toggleAttribute("data-lobby", !!details.lobbyScore);
  if (details.lobbyScore) {
    lobby.textContent = "Lobby Guesses " + details.lobbyScore.correct + "/" + details.lobbyScore.total;
    lobby.hidden = false;
  }
  answerLabel.textContent = details.teamAnswer ? "Team Answer" : "Your Answer";
  answerLabel.parentElement.hidden = !!details.spectator;
  const songTitle = details.title || "Unknown Song";
  const animeFirst = !!details.lobbyScore && !!details.anime;
  primary.textContent = animeFirst ? details.anime : songTitle;
  secondary.textContent = (animeFirst ? songTitle : details.artist) || "";
  tertiary.textContent = (animeFirst ? details.artist : details.anime) || "";
  secondary.hidden = !secondary.textContent;
  tertiary.hidden = !tertiary.textContent;
  if (details.answerFields?.length) {
    const rows = details.answerFields.map(field => {
      const row = tip.ownerDocument.createElement("strong");
      row.dataset.correct = String(Boolean(field.correct));
      row.textContent = (field.correct ? "✓ " : "× ") + field.label + ": " + (field.value || "No answer");
      return row;
    });
    answer.replaceWith(...rows);
  } else {
    answer.textContent = details.answer?.trim() ? details.answer : "No Answer";
  }
}

// One page-lifetime controller. Float outside scrollable tables and game panels.
export function installDetailPopovers(root) {
  const win = root.defaultView;
  let active = null, tip = null, pinned = false, timer;
  const detach = new win.MutationObserver(() => {
    if (active && !active.isConnected) position();
  });
  function dismiss() {
    detach.disconnect();
    win.clearTimeout(timer);
    active?.setAttribute("aria-expanded", "false");
    active?.removeAttribute("aria-describedby");
    tip?.remove();
    active = tip = null;
    pinned = false;
  }
  function position() {
    if (!active) return;
    if (!active.isConnected) {
      const key = active.dataset.songProgressKey;
      const replacement = key && root.querySelector('[data-song-progress-key="' + win.CSS.escape(key) + '"]');
      if (!replacement) return dismiss();
      active = replacement;
      active.setAttribute("aria-expanded", "true");
      active.setAttribute("aria-describedby", tip.id);
      fillSongPopover(tip, JSON.parse(active.dataset.songProgress));
    }
    const rect = active.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= win.innerHeight) return dismiss();
    const bounds = active.closest(".table-wrap, .sa-song-list-body")?.getBoundingClientRect();
    if (bounds && (rect.right <= bounds.left || rect.left >= bounds.right || rect.bottom <= bounds.top || rect.top >= bounds.bottom)) return dismiss();
    const center = rect.left + rect.width / 2;
    if (active.hasAttribute("data-song-progress")) {
      const viewport = win.visualViewport;
      const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? win.innerWidth, height = viewport?.height ?? win.innerHeight;
      if (rect.bottom <= y || rect.top >= y + height || rect.right <= x || rect.left >= x + width) return dismiss();
      const scale = tip.currentCSSZoom || 1;
      const edge = 8, gap = 9;
      tip.style.maxWidth = Math.max(0,(width - edge * 2) / scale) + "px";
      tip.style.removeProperty("--song-progress-height");
      const below = y + height - edge - rect.bottom - gap;
      const above = rect.top - gap - y - edge;
      const natural = tip.getBoundingClientRect();
      const openAbove = natural.height > below && above > below;
      const available = Math.max(0, openAbove ? above : below);
      tip.dataset.placement = openAbove ? "above" : "below";
      tip.style.setProperty("--song-progress-height", Math.max(0,(available - 2 * scale) / scale) + "px");
      const box = tip.getBoundingClientRect();
      const left = Math.max(x + edge, Math.min(x + width - box.width - edge, center - box.width / 2));
      const top = openAbove ? rect.top - gap - box.height : rect.bottom + gap;
      tip.style.left = left / scale + "px";
      tip.style.top = top / scale + "px";
      tip.style.setProperty("--song-progress-anchor", Math.max(12, Math.min(box.width / scale - 12, (center - left) / scale)) + "px");
      return;
    }
    const box = tip.getBoundingClientRect();
    const left = Math.max(6, Math.min(win.innerWidth - box.width - 6, center - box.width / 2));
    tip.style.left = left + "px";
    const top = rect.top >= box.height + 8 ? rect.top - box.height - 4 : rect.bottom + 4;
    tip.style.top = Math.max(6, Math.min(win.innerHeight - box.height - 6, top)) + "px";
  }
  function show(button) {
    win.clearTimeout(timer);
    if (button === active) return;
    dismiss();
    active = button;
    tip = root.createElement("div");
    tip.id = "detail-popover";
    tip.className = "detail-popover";
    tip.setAttribute("role", "tooltip");
    if (button.dataset.songProgress) fillSongPopover(tip, JSON.parse(button.dataset.songProgress));
    else tip.textContent = button.dataset.detailPopup;
    const container = button.closest("dialog[open]") || root.body;
    container.append(tip);
    if (button.dataset.songProgress && typeof tip.showPopover === "function") {
      tip.setAttribute("popover", "manual");
      tip.showPopover();
    }
    detach.observe(root.body, { childList: true, subtree: true });
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-describedby", tip.id);
    position();
    tip.onpointerenter = () => win.clearTimeout(timer);
    tip.onpointerleave = hideSoon;
  }
  function hideSoon() {
    if (!pinned && root.activeElement !== active) {
      win.clearTimeout(timer);
      timer = win.setTimeout(dismiss, 120);
    }
  }
  root.addEventListener("pointerover", (event) => {
    const button = event.target.closest?.(detailTrigger);
    if (button && event.pointerType !== "touch" && !pinned) show(button);
  });
  root.addEventListener("pointerout", (event) => { if (active?.contains(event.target)) hideSoon(); });
  root.addEventListener("focusin", (event) => { if (event.target.matches?.(detailTrigger)) show(event.target); });
  root.addEventListener("focusout", (event) => { if (event.target === active && active.isConnected && !tip.contains(event.relatedTarget)) dismiss(); });
  root.addEventListener("click", (event) => {
    const button = event.target.closest?.(detailTrigger);
    if (!button || button.dataset.quizMode) return;
    if (button === active && pinned) dismiss();
    else {
      show(button);
      pinned = active === button;
    }
  });
  root.addEventListener("pointerdown", (event) => { if (active && !active.contains(event.target) && !tip.contains(event.target)) dismiss(); });
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && active) { dismiss(); event.preventDefault(); event.stopImmediatePropagation(); }
  });
  root.addEventListener("scroll", position, true);
  const visualPosition = () => { if (active?.dataset.songProgress) position(); };
  win.visualViewport?.addEventListener("resize", visualPosition);
  win.visualViewport?.addEventListener("scroll", visualPosition);
  win.addEventListener("resize", () => {
    if (active?.dataset.songProgress) position();
    else dismiss();
  });
  return { dismiss };
}
