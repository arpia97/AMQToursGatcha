// Keep the actual receipt nodes so paging, card controls and pending preference
// updates still refer to the same opening while the player inspects an item.
export function createPackDialog(dialog, show, afterRestore) {
  const body = dialog.querySelector("#modal-body");
  let saved;
  let latestRequest = 0;

  function discard() {
    if (!saved) return;
    saved.items.remove();
    saved.back.remove();
    saved = null;
  }

  function forItem(trigger) {
    if (!dialog.open || !trigger?.closest?.("#modal-body") || !body.querySelector("[data-pack-opening]")) return show;
    const request = ++latestRequest;
    let detail;
    return (...args) => {
      if (!dialog.open || request !== latestRequest) return;
      if (detail) {
        if (saved === detail) show(...args);
        return;
      }
      if (!body.contains(trigger)) return;
      const items = document.createElement("div");
      items.hidden = true;
      const back = document.createElement("button");
      back.type = "button";
      back.className = "text-button";
      back.textContent = "← Back to pack";
      back.onclick = dismiss;
      detail = { items, back, trigger, className: dialog.className, scroll: dialog.scrollTop };
      saved = detail;
      dialog.append(items);
      items.append(...body.childNodes);
      body.before(back);
      show(...args);
      dialog.scrollTop = 0;
      back.focus({ preventScroll: true });
    };
  }

  function dismiss() {
    if (!saved) return dialog.close();
    const { items, trigger, className, scroll } = saved;
    dialog.className = className;
    body.replaceChildren(...items.childNodes);
    discard();
    afterRestore(trigger);
    trigger.focus({ preventScroll: true });
    if (document.activeElement !== trigger) trigger.closest("[data-card-interactive]")?.focus({ preventScroll: true });
    dialog.scrollTop = scroll;
  }

  dialog.addEventListener("cancel", event => {
    if (saved) {
      event.preventDefault();
      dismiss();
    }
  });
  dialog.addEventListener("close", () => { if (!dialog.open) discard(); });
  function leave() {
    if (!dialog.open || !dialog.querySelector("[data-pack-opening]")) return;
    discard();
    dialog.close();
  }
  return { forItem, dismiss, discard, leave };
}
