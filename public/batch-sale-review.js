import { rarityClass, rarityRank } from "./card-display.js";
import { levelLabel } from "./card-values.js";
import { batchSaleTotals } from "./card-management.js?v=batch-selection";

const copyLabel = (count, number) => number(count) + (count === 1 ? " copy" : " copies");

export function batchSaleReview(quote, mode, { cardBy, image, gradeBadge, escape, number }) {
  const copies = copyLabel(quote.count, number);
  const tiles = quote.items.map((item, index) => {
    const card = cardBy(item.card);
    const levels = new Map();
    if (mode === "all") {
      const add = (level, count) => levels.set(level, (levels.get(level) || 0) + count);
      add(item.level, 1);
      if (item.copies > 1) add(1, item.copies - 1);
      for (const copy of item.enhancedCopies || []) add(copy.level, 1);
    }
    const breakdown = [...levels].sort(([a],[b]) => b-a)
      .map(([level,count]) => count + " × " + levelLabel(level)).join(" · ");
    return `<li class="batch-card enhancement-frame tier-${rarityClass(card.rarity)}" data-rarity-rank="${rarityRank(card)}">
      <button type="button" class="batch-card-select" data-batch-item="${index}" aria-pressed="true" aria-label="${escape(card.name)}, ${copyLabel(item.count, number)} for ${number(item.price)} credits">
        <span class="batch-portrait">${image(card)}${gradeBadge(card)}
          <span class="batch-count">×${number(item.count)}</span><span class="batch-excluded" aria-hidden="true">Excluded</span></span>
        <span class="batch-caption"><strong>${escape(card.name)}</strong>
          ${breakdown ? `<small>${breakdown}</small>` : ""}
          <span class="batch-value">✦ ${number(item.price)}</span></span>
      </button></li>`;
  }).join("");
  const summary = mode === "extras" ? "Selling spare copies only. Your base cards stay in your collection."
    : "Selling all matching copies, including enhanced cards.";
  return `<form id="batch-sell-form" class="batch-review" aria-labelledby="batch-review-title">
    <header><h2 id="batch-review-title">Review Batch Sale</h2><p>${summary} Protected cards are excluded. Select a card to exclude or restore it.</p>
      <button type="button" class="button secondary" data-batch-sort>Sort by rarity</button></header>
    <div class="batch-scroll" role="region" aria-label="Cards available for this sale" tabindex="0"><ul class="batch-grid">${tiles}</ul></div>
    <div class="batch-footer">${quote.hasMore ? "<p>This batch includes the first 200 matching card titles.</p>" : ""}
      <div class="form-error" role="alert"></div><div class="batch-actions"><div role="status"><small data-batch-count>Sale total · ${copies}</small><strong data-batch-credits>✦ ${number(quote.total)} credits</strong></div>
      <button type="button" class="button secondary" data-close-dialog>Cancel</button><button class="button" type="submit">Sell ${copies}</button></div></div>
    </form>`;
}

function sortBatchReview(form) {
  const grid = form.querySelector(".batch-grid");
  const button = form.querySelector("[data-batch-sort]");
  let ascending = false;
  button.addEventListener("click", () => {
    const rank = item => Number(item.dataset.rarityRank);
    const compare = (a, b) => Number(rank(a) === 9) - Number(rank(b) === 9) ||
      (rank(a) - rank(b)) * (ascending ? -1 : 1);
    grid.append(...[...grid.children].sort(compare));
    button.textContent = ascending ? "Rarity · lowest first" : "Rarity · highest first";
    ascending = !ascending;
  });
}

export function bindBatchSaleReview(form, quote, number) {
  sortBatchReview(form);
  const buttons = [...form.querySelectorAll("[data-batch-item]")];
  const submit = form.querySelector('button[type="submit"]');
  const countLabel = form.querySelector("[data-batch-count]");
  const creditsLabel = form.querySelector("[data-batch-credits]");
  const selectedItems = () => quote.items.filter((_, index) => buttons[index].getAttribute("aria-pressed") === "true");

  form.addEventListener("click", event => {
    const button = event.target.closest("[data-batch-item]");
    if (!button || button.disabled) return;
    button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
    const {total, count} = batchSaleTotals(selectedItems());
    const copies = copyLabel(count, number);
    countLabel.textContent = "Sale total · " + copies;
    creditsLabel.textContent = "✦ " + number(total) + " credits";
    submit.textContent = "Sell " + copies;
    submit.disabled = count === 0;
  });
  return selectedItems;
}
