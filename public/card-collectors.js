import { rarityClass } from "./card-display.js";
export const collectionLabel = counts => counts ? `Collection (${counts.owned}/${counts.wanted})` : "Collection";

export function collectorsButton(card, e) {
  const counts = card.collectors;
  return `<button type="button" class="text-button collector-button" data-collector-card="${e(card.id)}" data-action="card-collectors" data-id="${e(card.id)}" ${counts ? `title="Owned by ${counts.owned} · Wishlisted by ${counts.wanted}" aria-label="Collection: ${counts.owned} owned, ${counts.wanted} wishlisted"` : ""}>${collectionLabel(counts)}</button>`;
}
export function collectorsPanel(
  data,
  { escape: e, number: n, cardBy, avatarHTML, profileURL, signedIn = false },
) {
  const button = (view, page, label, disabled = false) =>
    '<button type="button" class="button secondary" data-action="card-collectors" data-id="' +
    e(data.card) +
    '" data-friends="' + (data.friendsOnly ? "1" : "0") + '" data-view="' +
    view +
    '" data-page="' +
    page +
    '" ' +
    (disabled ? "disabled" : "") +
    ">" +
    label +
    "</button>";
  return (
    '<section class="card-collectors"><h2>' +
    e(cardBy(data.card).name) +
    ` <span class="grade-badge grade-${rarityClass(data.rarity || cardBy(data.card).rarity)} collector-rarity">${e(data.rarity || cardBy(data.card).rarity || "Pending")}</span>` +
    '</h2><nav class="tabs" aria-label="Card Collectors">' +
    ["owned", "wanted"]
      .map(
        (view) =>
          '<button type="button" class="tab ' +
          (data.view === view ? "active" : "") +
          '" data-action="card-collectors" data-id="' +
          e(data.card) +
          '" data-friends="' + (data.friendsOnly ? "1" : "0") + '" data-view="' +
          view +
          '">' +
          (view === "owned" ? "Owned By" : "Wanted By") +
          " · " +
          n(data.counts[view]) +
          "</button>",
      )
      .join("") +
    '</nav><label class="check-label"><input id="collector-friends-only" type="checkbox" data-card="' + e(data.card) + '" data-view="' + data.view + '" ' + (data.friendsOnly ? 'checked' : '') + ' ' + (!signedIn ? 'disabled' : '') + '> Friends Only</label><div class="collector-people">' +
    (data.rows.length
      ? data.rows
          .map(
            (p) =>
              '<a href="' +
              profileURL(p.id) +
              '" data-close-dialog>' +
              avatarHTML(p) +
              "<span>" +
              e(p.name) +
              "</span></a>",
          )
          .join("")
      : '<p class="notice">' +
        (data.view === "owned"
          ? "No collectors own this card yet."
          : "No one has wishlisted this card yet.") +
        "</p>") +
    '</div><div class="toolbar">' +
    button(data.view, data.page - 1, "← Previous", data.page <= 1) +
    "<span>Page " +
    data.page +
    "</span>" +
    button(data.view, data.page + 1, "Next →", !data.hasMore) +
    "</div></section>"
  );
}
