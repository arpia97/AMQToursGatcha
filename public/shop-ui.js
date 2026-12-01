import { collectorsButton } from "./card-collectors.js";
import { cardQuickActions } from "./card-quick-actions.js";
import { wishlistButton } from "./profile-cards-ui.js";
import { marketSortControl } from "./market-sort.js";
import { cardRoleTag, cardSurface } from "./card-surface.js";
import { levelLabel } from "./card-values.js";
import { roleBadge } from "./role-label.js";
import { collectionView, collectionPage, reverseCardSortOptions } from "./card-display.js";
import { RARITIES, SHOP_PRICES, instantSalePrice } from "./card-values.js";

import {songPanel} from './song-category.js';
export function shopSellPage(inventory, cardBy, options, kind) {
  const items = collectionView(inventory, cardBy, {
      kind,
      query: options.query,
      rarity: options.rarity,
      sort: options.sort?.startsWith("wishlisted") ? "name" : options.sort,
      role: options.role,
      upgradable: options.upgradable,
      hideProtected: options.hideProtected,
    });
  if (options.sort?.startsWith("wishlisted")) {
    const counts = options.wishlistCounts || {};
    const direction = options.sort === "wishlisted-low" ? -1 : 1;
    items.sort((a,b) => direction * ((counts[b.card] || 0) - (counts[a.card] || 0)));
  }
  return collectionPage(items, options.page, 24);
}

export function createShopUI(h, ui) {
  const { escape: e, number: n, btn, cardBy, empty, profileURL, getState } = h;
  function listingCard(l, weekly = false) {
    const s = getState(),
      c = cardBy(l.card),
      mine = !weekly && !!s.me && l.seller === s.me.id;
    const shortfall = s.me ? Math.max(0, l.price - s.me.balance) : 0;
    const action = weekly ? "shop-buy" : "buy-listing";
    const discounted = weekly && l.discount_percent > 0 && l.base_price > l.price;
    const price = '<span class="coin">✦</span> <strong>'+n(l.price)+'</strong>' +
      (discounted ? ' <del class="flash-original-price">'+n(l.base_price)+'</del><span class="flash-discount-tag">'+n(l.discount_percent)+'% Off</span>' : '');
    const reprice = mine ? btn("Change price", "reprice-listing", `data-id="${l.id}" data-price="${l.price}"`, "secondary") : "";
    const control = mine
      ? btn(
          "Withdraw listing",
          "cancel-listing",
          `data-id="${l.id}" data-venue="shop"`,
          "secondary",
        )
      : btn(
          !s.me
            ? "Sign in to buy"
            : shortfall
              ? "Need " + n(shortfall) + " more"
              : "Buy card →",
          action,
          `data-id="${l.id}" ${shortfall ? "disabled" : ""}`,
          "mint",
        );
    return cardSurface(
      c,
      {
        level: l.level || 1,
        showLevel: l.level > 1,
        tag: weekly ? "" : cardRoleTag(c),
        mineStatus: l.mineStatus,
        meta: price,
        actions: `<p class="form-hint">${weekly ? (s.communityMarket?.active ? "Flash Selection · 1 Shared Copy" : "Weekly Selection · 1 Shared Copy") : `By <a href="${profileURL(l.seller)}">${e(l.seller_name || (mine ? s.me.name : l.seller))}</a> ${roleBadge(s.roles?.[l.seller])} · ${levelLabel(l.level)}${l.created ? ` · Listed <time datetime="${new Date(l.created).toISOString()}">${e(new Date(l.created).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"long"}))}</time>` : ""}`}</p>${l.extra_copies ? `<p class="form-hint">Includes ${n(l.extra_copies)} spare copies.</p>` : ""}<div class="card-price flash-card-price">${price}</div>${reprice}${control}${collectorsButton(c, e)}${s.me ? wishlistButton(c, s.wishlist || [], e, s) : ""}`,
      },
      h,
    );
  }
  function batchReview() {
    const draft = ui.shopBatchReview;
    if (!draft || draft.filters.kind !== ui.tab()) return "";
    const { filters, quote } = draft;
    return `<section class="batch-review-panel" id="batch-sale-review" aria-label="Review batch sale"><div class="section-head"><h2>Review Batch Sale</h2>${btn("Cancel review", "batch-cancel", "", "secondary")}</div><p>Sell <strong>${n(quote.count)} ${quote.count === 1 ? "copy" : "copies"}</strong> for <strong>✦ ${n(quote.total)} credits</strong>. ${filters.mode === "extras" ? "Your base cards and enhancement levels are kept." : "All matching copies, including enhanced base cards, will be consumed."} Protected cards are always excluded.${quote.hasMore ? " This batch contains the first 200 card types; review another batch afterward." : ""}</p><div class="batch-sale-review">${quote.items.map((i) => `<div><span>${e(cardBy(i.card).name)} · ${i.rarity} · ×${i.count}${filters.mode === "all" ? " · base " + levelLabel(i.level) : ""}</span><strong>✦ ${n(i.price)}</strong></div>`).join("")}</div><form id="batch-sell-form"><div class="form-error" role="alert"></div><button class="button" type="submit">Sell ${n(quote.count)} ${quote.count === 1 ? "copy" : "copies"} for ${n(quote.total)} credits</button></form></section>`;
  }
  function sell() {
    const s = getState();
    if (!s.me)
      return empty(
        "Your Cards Have a Next Chapter.",
        "Sign in to sell cards instantly or list them for another collector.",
        btn("Sign in", "shop-sign-in", "", "mint"),
      );
    const f = ui.shopSell,
      data = shopSellPage(s.inventory, cardBy, f, ui.tab());
    f.page = data.page;
    const pages = Math.max(1, Math.ceil(data.total / 24));
    const controls = `<div class="shop-controls">${h.tabs()}<input id="shop-search" class="search ${f.query && !data.total ? "no-results" : ""}" aria-label="Search cards to sell" aria-invalid="${!!f.query && !data.total}" placeholder="Search your cards…" value="${e(f.query)}"><label>Rarity<select id="shop-rarity"><option value="">All rarities</option>${[
      ...RARITIES,
    ]
      .reverse()
      .concat("Pending")
      .map((r) => `<option ${f.rarity === r ? "selected" : ""}>${r}</option>`)
      .join("")}</select></label><label>Sort by<select id="shop-sort">${reverseCardSortOptions([
      ["rarity", "Rarity · highest first"],
      ["name", "Alphabetical · A–Z"],
      ["level", "Enhancement · Highest First"],
      ["copies", "Most copies"],
      ["wishlisted", "Most Wishlisted"],
      ["wishlisted-low", "Least Wishlisted"],
    ])
      .map(
        ([value, label]) =>
          `<option value="${value}" ${f.sort === value ? "selected" : ""}>${label}</option>`,
      )
      .join(
        "",
      )}</select></label>${ui.tab() === "character" ? `<label>Role<select id="shop-role"><option value="">All roles</option><option value="main" ${f.role === "main" ? "selected" : ""}>Main</option><option value="supporting" ${f.role === "supporting" ? "selected" : ""}>Supporting</option></select></label>` : ""}<label class="check-label"><input type="checkbox" id="shop-upgradable" ${f.upgradable ? "checked" : ""}> Upgradable only</label><label class="check-label"><input type="checkbox" id="shop-hide-protected" ${f.hideProtected ? "checked" : ""}> Hide Protected Cards</label></div><div class="batch-sale-controls"><label>Batch sale<select id="shop-sale-mode"><option value="extras" ${f.mode !== "all" ? "selected" : ""}>Spare copies only · keep base cards</option><option value="all" ${f.mode === "all" ? "selected" : ""}>All matching copies · including base cards</option></select></label>${btn("Review batch sale →", "batch-sell", "", "secondary")}<span class="form-hint">Uses all matching pages. Protected cards are excluded.</span></div>`;
    const pager = `<div class="toolbar shop-pager">${btn("← Previous", "shop-sell-prev", data.page === 1 ? "disabled" : "", "secondary")}<label>Page <input id="shop-sell-page" aria-label="Go to sell cards page" type="number" min="1" max="${pages}" value="${data.page}"></label><span class="subtext">of ${n(pages)} · ${n(data.total)} ${data.total === 1 ? "card" : "cards"}</span>${btn("Next →", "shop-sell-next", data.hasMore ? "" : "disabled", "secondary")}</div>`;
    return `<div class="section-head"><h2>Sell Your Cards</h2><span class="subtext">Instant credits or your own asking price</span></div><p class="subtext">Sell to the shop for 50% of the rarity price, or list a card for another player to buy. Enhanced sale values account for every card invested. Listed cards are held until sold or withdrawn.</p>${controls}${batchReview()}${pager}${
      data.items.length
        ? `<div class="card-grid shop-card-grid paged-twentyfour-grid">${data.items
            .map((item) => {
              const c = item.c,
                count = item.copies + (item.enhancedCopies?.length || 0),
                extra = item.copies > 1,
                level = extra ? 1 : item.level;
              const wanted = f.sort?.startsWith("wishlisted") && f.wishlistCounts
                ? f.wishlistCounts[item.card] || 0 : null;
              return cardSurface(
                c,
                {
                  level: item.level,
                  unlockedImages: item.unlockedImages,
                  showLevel: true,
                  meta: `${n(count)} ${count === 1 ? "Copy" : "Copies"}${item.protected ? " · Protected" : ""}${wanted == null ? "" : " · " + n(wanted) + (wanted === 1 ? " wishlist" : " wishlists")}`,
                  actions: `<p class="form-hint">${item.protected ? "🔒 Protected · " : ""}${n(count)} ${count === 1 ? "copy" : "copies"} · ${item.enhancedCopies?.length ? "choose a copy to list" : extra ? "extra Lv. 1 copy selected" : "your " + levelLabel(item.level) + " card"}</p>${btn("Sell now · ✦ " + n(instantSalePrice(c, level)), "instant-sell", `data-id="${e(c.id)}" ${item.protected ? "disabled" : ""}`, "secondary")}${btn("List for sale", "sell-card", `data-id="${e(c.id)}" ${item.protected ? "disabled" : ""}`, "mint")}${collectorsButton(c,e)}${cardQuickActions(c, {wishlist: s.wishlist?.includes(c.id) ?? false, protect: !!item.protected, trade: !!item.for_trade, favorite: s.cardFavorites?.includes(c.id) ?? false}, e)}`,
                },
                h,
              );
            })
            .join("")}</div>`
        : empty(
            s.inventory.length
              ? "No Matching Cards."
              : "Your Collection Is Empty.",
            s.inventory.length
              ? "Try another card type, search or rarity."
              : "Buy a card or open a pack to get started.",
          )
    }${pages > 1 ? pager.replace('id="shop-sell-page"', 'id="shop-sell-page-bottom"') : ""}`;
  }
  function render() {
    const s = getState(),
      weekly = s.shop || [],
      market = ui.marketData || { items: [] },
      own = (s.myListings || []).filter((l) => l.venue === "shop" && l.kind!=='song' && (ui.tab()==='both'||(l.kind??cardBy(l.card)?.kind)===ui.tab()));
    const section = ["buy", "sell", "market", "listings", "trades"].includes(
      ui.shopSection,
    )
      ? ui.shopSection
      : "buy";
    const header = `<div class="tabs shop-sections" role="group" aria-label="Marketplace sections">${[
      ["buy", s.communityMarket?.active ? "Flash Shop" : "Weekly Shop"],
      ["market", "Player Listings"],
      ["trades", "Trades"],
      ["sell", "Sell Cards"],
      ["listings", "My Listings" + (own.length ? " · " + own.length : "")],
    ]
      .map(
        ([id, label]) =>
          `<button class="tab ${section === id ? "active" : ""}" data-action="shop-section" data-section="${id}" aria-pressed="${section === id}">${label}</button>`,
      )
      .join("")}</div>`;
    if (section === "trades") return header + h.renderTrades();
    if (['sell','market','listings'].includes(section)&&ui.tab()==='song')return header+h.tabs()+songPanel(section);
    if (section === "sell") return header + sell();
    if (section === "listings")
      return (
        header + h.tabs() +
        `<div class="section-head"><h2>Your Marketplace Listings</h2>${btn("List another card", "shop-section", 'data-section="sell"', "secondary")}</div><p class="subtext">You set the price and receive the full amount when a card sells. Withdraw any unsold listing to return the card to your collection.</p>${!s.me ? empty("Sign In to Manage Your Listings.", "Your sales and cards stay linked to your AMQ Tours account.", btn("Sign in", "shop-sign-in", "", "mint")) : own.length ? `<div class="card-grid market-card-grid space-top">${own.map((l) => listingCard(l)).join("")}</div>` : empty("No Cards Listed Yet.", "Choose a card in Sell cards and set your asking price.")}`
      );
    if (section === "market")
      return (
        header +
        `<div class="section-head"><h2>Player Marketplace</h2>${btn("Sell a card", "shop-section", 'data-section="sell"', "secondary")}</div><p class="subtext">Buy directly from another collector at their asking price. No listing fee or selling fee. Enhanced purchases keep the higher level and return the other card’s invested copies as spares.</p>${marketSortControl(ui.marketSort, ui.marketWishlistOnly, !!s.me, false, ui.marketQuery, !market.items.length, ui.marketFriendsOnly, ui.marketRarity, h.tabs())}${market.items.length ? `<div class="card-grid market-card-grid space-top">${market.items.map((l) => listingCard(l)).join("")}</div>` : empty(ui.marketQuery ? "No Matching Listings." : ui.marketWishlistOnly ? "No Wishlisted Cards Listed." : "No Cards Listed for This Type.", ui.marketQuery || ui.marketWishlistOnly ? "Try another search, card type, or wishlist filter." : "Be the first to offer a card from your collection.")}${h.pager("market", ui.marketPage, market.hasMore)}`
      );
    return (
      header +
      `<div class="section-head"><h2>${s.communityMarket?.active ? "Flash Shop" : "This Week’s Shop"}</h2><span class="subtext">${s.communityMarket?.active ? (s.communityMarket.flashOpen ? h.countdown(s.communityMarket.flashEnds, "Closes in ", true, "Shop Closed") : h.countdown(s.communityMarket.flashNext, "Opens in ", true, "Opening…")) : h.countdown(weekly[0]?.ends || h.nextWeeklyReset(s.now), "Shop resets in ", true, "Restocking…")}</span></div><p class="subtext">${s.communityMarket?.active ? "Three hours open, three hours closed. S-or-higher cards with discounts up to 50% and new stock after every purchase." : "Ten cards from the character and seiyuu pools. Each has one shared copy; every purchase brings in a new random card immediately."}</p><details class="shop-price-guide"><summary>Shop Prices and Selling Values</summary><div class="table-wrap"><table><thead><tr><th>Rarity</th><th>Buy Price</th><th>Sell at Lv. 1</th></tr></thead><tbody>${RARITIES.map((r) => `<tr><td>${r}</td><td>✦ ${n(SHOP_PRICES[r])}</td><td>✦ ${n(SHOP_PRICES[r] / 2)}</td></tr>`).join("")}</tbody></table></div><p class="form-hint">Pending uses D prices. Enhanced sale value multiplies by invested copies: Lv. 2 ×2, Lv. 3 ×4, Lv. 4 ×7, Lv. 5 ×11, MAX ×16. Shop purchase prices are fixed when a card enters stock. Player marketplace sellers choose their own prices.</p></details>${weekly.length ? `<div class="card-grid shop-card-grid weekly-card-grid">${weekly.map((l) => listingCard(l, true)).join("")}</div>` : empty(s.communityMarket?.active ? (s.communityMarket.flashOpen ? "No Flash Stock Available." : "The Flash Shop Is Closed.") : "Restocking Soon.", s.communityMarket?.active ? "The next opening follows the three-hour break." : "The shop opens once at least ten cards are available.")}`
    );
  }
  return { render };
}
