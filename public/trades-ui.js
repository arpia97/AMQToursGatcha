import { pagination } from './pagination.js';
import {cardSurface, cardRoleTag} from "./card-surface.js";
import {songMarketTrack} from "./song-tiles.js?v=song-length";
import {songPoster} from "./song-posters.js";
import { cardFrameClass, cardAura, enhancementBadge } from "./card-frames.js";
import { levelLabel, RARITIES } from "./card-values.js";
import { collectorsButton } from "./card-collectors.js";
import { wishlistButton } from "./profile-cards-ui.js";
import {
  reverseCardSortOptions,
  collectionView,
  collectionPage,
} from "./card-display.js";

export function createTradesUI(h, ui) {
  const {
    escape: e,
    number: n,
    btn,
    cardBy,
    image,
    gradeBadge,
    rarityClass,
    series,
    empty,
    profileURL,
    getState,
  } = h;
  let picker = null;
  const card = (id, level, extra = 0, showWishlist = false) => {
    const c = cardBy(id);
    const s = getState();
    return `<div class="collect-card trade-card-mini tier-${rarityClass(c.rarity)} ${cardFrameClass(level)}">${cardAura(level)}${image(c)}<div><strong>${e(c.name)}</strong><span>${e(c.kind === "seiyuu" ? "Seiyuu" : "Character")} · ${e(c.rarity || "Pending")} · ${enhancementBadge(level)}${extra ? ` · +${n(extra)} Spares` : ""}</span><small>${e(series(c))}</small>${showWishlist && s.me ? wishlistButton(c, s.wishlist || [], e, s) : ""}</div></div>`;
  };
  const listedItem=l=>l.song?`<div class="trade-song-mini">${songPoster(l.song)}<div><strong>${e(l.song.title)}</strong><small>${e(l.song.artist)} · ${e(l.song.anime?.[0]?.name||'')}</small></div></div>`:card(l.card,l.level);
  function itemNoun(items) {
    if (!items.length) return "Items";
    const noun = items.every(item => item.song) ? "Song" : items.some(item => item.song) ? "Item" : "Card";
    return items.length === 1 ? noun : noun + "s";
  }
  const offerCards = (o) =>
    o.cards?.length ? o.cards : [{ card: o.card, level: o.level }];
  const offer = (o) =>
    '<div class="trade-offer-cards"><p class="form-hint">' +
    offerCards(o).length +
    " " +
    itemNoun(offerCards(o)) +
    (Number(o.credits) > 0 ? " + ✦ " + n(o.credits) + " Credits" : "") +
    "</p>" +
    offerCards(o)
      .map((c) => c.song ? listedItem(c) : card(c.card, c.level, c.extra_copies, true))
      .join("") +
    (Number(o.credits) > 0
      ? '<div class="trade-offer-credits"><span class="money">+✦ ' +
        n(o.credits) +
        " Credits Offered</span></div>"
      : "") +
    "</div>";
  const withdrawOffer = offer => btn("Withdraw Offer","trade-withdraw",`data-id="${offer.id}"`,"secondary");
  function render() {
    const s = getState(),
      data = ui.tradeData,
      view = ui.tradeView || "browse";
    const query = ui.tradeQuery || "",
      kind = ui.tradeKind || "both",
      rarity = ui.tradeRarity || "",
      role = ui.tradeRole || "",
      sort = ui.tradeSort || "newest",
      noResults = !!query && data?.query === query.trim() && !data.items.length;
    const tradeTabs = (action, attribute, selected, options) => options.map(([id,label]) =>
      `<button type="button" class="tab ${selected === id ? "active" : ""}" data-action="${action}" data-${attribute}="${id}" aria-pressed="${selected === id}">${label}</button>`
    ).join("");
    const listAction = kind === "song"
      ? btn("List a Song", "songbook-owned", 'data-venue="trade"', "secondary")
      : btn("List a Card", "trade-new", "", "secondary");
    const head = `<div class="tabs" role="group" aria-label="Item type">${tradeTabs("trade-kind","kind",kind,[
        ["character","Characters"],["seiyuu","Seiyuus"],["both","Both"],["song","Song"]
      ])}</div>
      <div class="section-head trade-board-heading"><h2>${kind === "song" ? "Song Trades" : "Card Trades"}</h2>${listAction}</div>
      <details class="trade-rules"><summary>Trade rules</summary><p class="subtext">Offer up to 10 songs or card copies, plus optional credits, for one listed item. The owner chooses an offer. Offered items and credits are held until the trade ends. Withdrawing returns them. There is no trade fee.</p></details>
      <div class="trade-view-bar"><div class="tabs trade-views" role="group" aria-label="Trade views">${tradeTabs("trade-view","view",view,[
        ["browse","Browse Trades"],["listings","My Trade Listings"],["offers","My Offers"]
      ])}</div>${btn("Refresh","trade-refresh","","text-button")}</div>
      <div class="trade-search" data-trade-kind="${kind === "song" ? "song" : "card"}"><input type="search" id="trade-search" class="search ${noResults ? "no-results" : ""}" maxlength="100" aria-label="Search Trades" aria-invalid="${noResults}" placeholder="${kind==='song'?'Search songs, artists or collectors…':'Search cards, anime or collectors…'}" value="${e(query)}">${query ? btn("Clear Search", "trade-search-clear", "", "secondary") : ""}<select ${kind==='song'?'hidden':''} id="trade-rarity" aria-label="Rarity"><option value="">All Rarities</option>${[...RARITIES, "Pending"].map((r) => `<option value="${r}" ${rarity === r ? "selected" : ""}>${r}</option>`).join("")}</select>${kind === "character" ? `<select id="trade-role" aria-label="Role">${[["", "All Roles"], ["main", "Main"], ["supporting", "Supporting"]].map(([v, l]) => `<option value="${v}" ${role === v ? "selected" : ""}>${l}</option>`).join("")}</select>` : ""}<select ${kind==='song'?'hidden':''} id="trade-sort" aria-label="Sort by">${reverseCardSortOptions([["newest", "Newest"], ["rarity", "Highest Rarity"], ["level", "Highest Level"], ["name", "A → Z"]]).map(([v, l]) => `<option value="${v}" ${sort === v ? "selected" : ""}>Sort: ${l}</option>`).join("")}</select><div class="collection-checkboxes"><label ${kind==='song'?'hidden':''} class="trade-wishlist-filter check-label"><input id="trade-wishlist-only" type="checkbox" ${ui.tradeWishlistOnly ? "checked" : ""} ${!s.me ? "disabled" : ""}>My Wishlist Only</label><label class="trade-wishlist-filter check-label"><input id="trade-friends-only" type="checkbox" ${ui.tradeFriendsOnly ? "checked" : ""} ${!s.me ? "disabled" : ""}>Friends Only</label>${view === "listings" || view === "offers" ? `<label class="trade-wishlist-filter check-label"><input id="trade-hide-completed" type="checkbox" ${ui.tradeHideCompleted ? "checked" : ""} ${!s.me ? "disabled" : ""}>Hide Completed Trades</label>` : ""}</div></div>`;
    if (!s.me && view !== "browse")
      return (
        head +
        empty(
          "Sign In to See Your Trades.",
          "",
          btn("Sign In", "shop-sign-in", "", "mint"),
        )
      );
    if (!data)
      return head + '<p class="subtext" role="status">Loading trades…</p>';
    const content = data.items
      .map((l) => {
        const mine = s.me?.id === l.seller,
          open = l.status === "open",
          listedCard = l.song?null:cardBy(l.card),
          ownOffer = l.offers.find(
            (o) => o.proposer === s.me?.id && o.status === "open",
          );
        const seller = `<a href="${profileURL(l.seller)}">${e(l.seller_name)}</a>`;
        const status = open ? "Open" : l.status === "completed" ? "Traded" : "Cancelled";
        const summary = `${status} · ${n(l.offer_count)} ${l.offer_count === 1 ? "offer" : "offers"}`;
        let action = "";
        if (open) {
          if (mine) action = btn("Cancel Listing","trade-cancel",`data-id="${l.id}"`,"secondary");
          else if (ownOffer && view !== "offers") action = withdrawOffer(ownOffer);
          else if (!ownOffer && view !== "offers") action = btn("Make an Offer","trade-make",`data-id="${l.id}"`,"mint");
        }
        const tile = l.song
          ? `<div class="song-market-tile">${songMarketTrack(l.song,e)}<div class="song-market-sale"><div><span class="song-market-seller">${seller}</span><strong>${summary}</strong></div>${action}</div></div>`
          : cardSurface(listedCard, {
              level:l.level, showLevel:l.level > 1, tag:cardRoleTag(listedCard), meta:summary,
              actions:`<p class="form-hint">By ${seller} · ${levelLabel(l.level)}</p>${l.extra_copies ? `<p class="form-hint">Includes ${n(l.extra_copies)} spare copies.</p>` : ""}${action}${collectorsButton(listedCard,e)}${s.me ? wishlistButton(listedCard,s.wishlist || [],e,s) : ""}`
            }, h);
        const listedAt = l.created_at ? ' title="Listed '+e(new Date(l.created_at).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"long"}))+'"' : "";
        return `<div class="trade-board-entry"${listedAt}>${tile}${l.offers.length ? `<details class="trade-offers" ${mine || view === "offers" ? "open" : ""}><summary>${mine ? "Review Offers" : "Your Offer History"}</summary>${l.offers.map((o) => `<div class="trade-offer"><div class="trade-offer-heading"><a href="${profileURL(o.proposer)}">${e(o.proposer_name)}</a><span>${e(o.status === "open" ? "Awaiting Decision" : o.status === "accepted" ? "Accepted" : o.status[0].toUpperCase() + o.status.slice(1))}</span></div>${offer(o)}${mine && open && o.status === "open" ? `<div class="trade-offer-actions">${btn("Accept Trade", "trade-accept", `data-id="${o.id}"`, "mint")}${btn("Decline", "trade-decline", `data-id="${o.id}"`, "secondary")}</div>` : view === "offers" && open && o === ownOffer ? `<div class="trade-offer-actions">${withdrawOffer(o)}</div>` : ""}</div>`).join("")}</details>` : ""}</div>`;
      })
      .join("");
    return (
      head +
      (content
        ? `<div class="${kind === "song" ? "song-market-grid" : "card-grid market-card-grid space-top"} trade-board-grid">${content}</div>`
        : empty(
            query
              ? "No Matching Trades."
              : view === "browse"
                ? "No Open Trades Yet."
                : view === "listings"
                  ? "No Trade Listings Yet."
                  : "No Offers Yet.",
            query
              ? "Try another name or clear your search."
              : `List a ${kind === "song" ? "song" : "card"} or make an offer to another collector.`,
          )) +
      pagination(data.page,{through:data.through,more:data.hasMore,action:'trade-page'})
    );
  }
  function openPicker(listing = null) {
    if (!getState().me) throw Error("Sign in to trade cards.");
    picker = {
      owner: getState().me.id,
      listing,
      query: "",
      kind: listing?.song ? "song" : "",
      rarity: "",
      role: "",
      sort: "rarity",
      upgradable: false,
      showProtected: ui.tradePickerShowProtected || false,
      sellerWishlistOnly: false,
      sellerWishlist: null,
      page: 1,
      selected: null,
      bundle: [],
      songData: null,
      songQuery: "",
      songSort: "newest",
      credits: 0,
    };
  }
  function choose(id) {
    const item = getState().inventory.find(
      (i) => i.card === id && !i.protected,
    );
    if (!item) throw Error("This card is no longer available to trade.");
    if (picker.listing) {
      if (picker.bundle.length >= 10)
        throw Error("You can offer up to 10 items.");
      const used = picker.bundle.filter((c) => c.card === id),
        extra = used.filter((c) => c.variant === "extra").length;
      if (used.length >= item.copies)
        throw Error("All available copies are already in your offer.");
      const variant = extra < item.copies - 1 ? "extra" : "card";
      picker.bundle.push({
        card: id,
        variant,
        expectedLevel: variant === "extra" ? 1 : item.level,
      });
      return;
    }
    picker.selected = {
      card: id,
      variant: item.copies > 1 ? "extra" : "card",
      expectedLevel: item.copies > 1 ? 1 : item.level,
    };
  }
  async function loadSellerWishlist(api) {
    const current=picker;
    if(!current?.listing || current.sellerWishlist)return;
    const {cards}=await api('trades?view=seller-wishlist&listing='+encodeURIComponent(current.listing.id));
    if(picker===current)current.sellerWishlist=new Set(cards);
  }
  async function loadSongs(api) {
    const current = picker;
    if (current?.kind !== 'song') return;
    const params = new URLSearchParams({owned:'1', q:current.songQuery, acquired:current.songSort, page:current.page});
    const request = Symbol();
    current.request = request;
    const data = await api('songbook?' + params);
    if (picker === current && current.request === request && current.kind === 'song') current.songData = data;
  }
  function chooseSong(id) {
    const song = picker.songData?.rows.find(row => row.id === id);
    if (!song || song.protected || song.listed) throw Error('This song is unavailable to trade.');
    if (picker.bundle.some(row => row.song === id)) throw Error('This song is already in your offer.');
    const item = {song:id, recording:song};
    if (!picker.listing) picker.selected = item;
    else {
      if (picker.bundle.length >= 10) throw Error('You can offer up to 10 items.');
      picker.bundle.push(item);
    }
  }
  function variant(value, index = null) {
    if (index !== null) {
      const selected = picker.bundle[index],
        item = getState().inventory.find((i) => i.card === selected?.card);
      if (!item || !["extra", "card"].includes(value))
        throw Error("Choose an available copy.");
      const others = picker.bundle.filter(
        (c, i) => i !== index && c.card === item.card,
      );
      if (
        (value === "card" && others.some((c) => c.variant === "card")) ||
        (value === "extra" &&
          others.filter((c) => c.variant === "extra").length >= item.copies - 1)
      )
        throw Error("That copy is already included in your offer.");
      picker.bundle[index] = {
        card: item.card,
        variant: value,
        expectedLevel: value === "extra" ? 1 : item.level,
      };
      return;
    }
    const item = getState().inventory.find(
      (i) => i.card === picker.selected?.card,
    );
    if (
      !item ||
      !["extra", "card"].includes(value) ||
      (value === "extra" && item.copies < 2)
    )
      throw Error("Choose an available copy.");
    picker.selected = {
      card: item.card,
      variant: value,
      expectedLevel: value === "extra" ? 1 : item.level,
    };
  }
  function filter(key, value) {
    if (
      picker &&
      [
        "query",
        "songQuery",
        "songSort",
        "kind",
        "rarity",
        "role",
        "sort",
        "upgradable",
        "showProtected",
        "sellerWishlistOnly",
        "page",
      ].includes(key)
    ) {
      picker[key] = value;
      picker.songData = null;
      picker.request = null;
      if (key === "kind" && value !== "character") picker.role = "";
      if (key === "showProtected") ui.tradePickerShowProtected = !!value;
      if (key !== "page") picker.page = 1;
    }
  }
  function setCredits(value) {
    if (!picker) return;
    const num = parseInt(value, 10);
    picker.credits = Number.isInteger(num) && num > 0 ? num : 0;
  }
  const submitLabel = () =>
    "Send Offer · " +
    (picker?.bundle?.length || 0) +
    " " +
    itemNoun(picker?.bundle || []) +
    (picker?.credits > 0 ? " + ✦ " + n(picker.credits) : "");
  function payload() {
    if (
      !picker ||
      picker.owner !== getState().me?.id ||
      (picker.listing ? !picker.bundle.length : !picker.selected)
    )
      throw Error("Choose an item from your current account.");
    let credits = picker.credits || 0;
    if (typeof document !== "undefined") {
      const input = document.getElementById("trade-offer-credits");
      if (input && input.value !== "") {
        const val = parseInt(input.value, 10);
        if (Number.isInteger(val)) credits = val;
      }
    }
    if (credits < 0) throw Error("Credit offer cannot be negative.");
    const balance = getState().me?.balance || 0;
    if (credits > balance)
      throw Error("You do not have enough credits to offer.");
    picker.credits = credits;
    return {
      action: picker.listing ? "trade-offer" : "trade-list",
      body: picker.listing
        ? {
            listing: picker.listing.id,
            cards: picker.bundle.map(c => c.song ? {song:c.song} : {...c}),
            ...(credits > 0 ? { credits } : {}),
          }
        : picker.selected.song ? {song:picker.selected.song} : { ...picker.selected },
    };
  }
  function renderPicker() {
    const s = getState(),
      selected = picker.selected;
    const intro = `<h2>${picker.listing ? "Build Your Offer" : "List a Card for Trade"}</h2>${picker.listing ? `<section class="trade-request"><h3>You Receive</h3>${listedItem(picker.listing)}</section>` : ""}`;
    if (selected?.song && !picker.listing) {
      return '<h2>List a Song for Trade</h2>' + listedItem({song:selected.recording}) +
        '<form id="trade-card-form" class="stack"><div class="form-error" role="alert"></div>' +
        btn('Choose Another Song','trade-picker-back','type="button"','secondary') +
        '<button class="button mint" type="submit">List for Trade</button></form>';
    }
    if (selected && !picker.listing) {
      const item = s.inventory.find((i) => i.card === selected.card);
      return (
        intro +
        `<form id="trade-card-form" class="stack"><p class="subtext">${picker.listing ? "You offer" : "Your listing"}</p>${card(selected.card, selected.expectedLevel)}<label>Copy to Trade<select id="trade-copy"><option value="card" ${selected.variant === "card" ? "selected" : ""}>Base Card · ${levelLabel(item.level)}</option>${item.copies > 1 ? `<option value="extra" ${selected.variant === "extra" ? "selected" : ""}>Spare Copy · Lv. 1</option>` : ""}</select></label><p class="form-hint">This copy leaves your inventory while held. Enhancement levels transfer. If a recipient already owns the same card, the higher level is kept and all invested copies are preserved as spares.</p><div class="form-error" role="alert"></div><div class="trade-confirm-actions">${btn("Choose Another Card", "trade-picker-back", 'type="button"', "secondary")}<button type="submit" class="button mint">${picker.listing ? "Send Offer" : "List for Trade"}</button></div></form>`
      );
    }
    const bundle = picker.bundle;
    const basket = picker.listing
      ? '<section class="trade-bundle" aria-label="Your Offer"><div class="section-head"><h3>Your Offer</h3><span class="subtext">' +
        bundle.length +
        (bundle.length && bundle.every(c => c.card) ? " / 10 Cards" : " / 10 Items") + "</span></div>" +
        bundle
          .map((c, index) => {
            if (c.song) return '<div class="trade-bundle-item">' + listedItem({song:c.recording}) + btn("Remove", "trade-remove", `type="button" data-index="${index}"`, "secondary") + "</div>";
            const item = s.inventory.find((i) => i.card === c.card),
              others = bundle.filter(
                (other, i) => i !== index && other.card === c.card,
              );
            return (
              '<div class="trade-bundle-item">' +
              card(c.card, c.expectedLevel) +
              '<div class="trade-bundle-controls"><label>Copy<select data-trade-copy-index="' +
              index +
              '" aria-label="Copy ' +
              (index + 1) +
              ' to Trade"><option value="card" ' +
              (c.variant === "card" ? "selected" : "") +
              " " +
              (others.some((c) => c.variant === "card") ? "disabled" : "") +
              ">Base · " +
              levelLabel(item.level) +
              "</option>" +
              (item.copies > 1
                ? '<option value="extra" ' +
                  (c.variant === "extra" ? "selected" : "") +
                  " " +
                  (others.filter((c) => c.variant === "extra").length >=
                  item.copies - 1
                    ? "disabled"
                    : "") +
                  ">Spare · Lv. 1</option>"
                : "") +
              "</select></label>" +
              btn(
                "Remove",
                "trade-remove",
                'type="button" data-index="' +
                  index +
                  '" aria-label="Remove ' +
                  e(cardBy(c.card).name) +
                  " Copy " +
                  (index + 1) +
                  '"',
                "secondary",
              ) +
              "</div></div>"
            );
          })
          .join("") +
        (bundle.length
          ? ""
          : '<p class="subtext">Select songs or cards from your inventory.</p>') +
        '<form id="trade-card-form">' +
        '<div class="trade-credit-field">' +
        '<label for="trade-offer-credits"><strong>Offer Credits (Optional)</strong><span class="subtext">Available: ✦ ' +
        n(s.me?.balance || 0) +
        "</span></label>" +
        '<div class="trade-credit-input-wrap">' +
        '<span class="trade-credit-prefix">✦</span>' +
        '<input type="number" id="trade-offer-credits" min="0" max="' +
        Math.max(0, s.me?.balance || 0) +
        '" step="1" value="' +
        (picker.credits ? picker.credits : "") +
        '" placeholder="0" aria-label="Offer Credits">' +
        "</div>" +
        "</div>" +
        '<p class="form-hint">Offered items and credits are held until the trade ends.</p><div class="form-error" role="alert"></div><button type="submit" class="button mint" ' +
        (bundle.length ? "" : "disabled") +
        ">" +
        submitLabel() +
        "</button></form></section>"
      : "";
    function pickerLayout(inventory) {
      if (!picker.listing) return intro + inventory;
      return intro + '<div class="trade-builder"><section class="trade-inventory"><h3>Your Inventory</h3>' +
        inventory + '</section>' + basket + '</div>';
    }
    if (picker.kind === 'song') {
      const data = picker.songData;
      const options = [['','All Cards'],['character','Characters'],['seiyuu','Seiyuus'],['song','Songs']];
      const filters = '<div class="trade-picker-filters trade-song-filters"><select id="trade-picker-kind" aria-label="Item type">' +
        options.map(([v,label]) => '<option value="'+v+'" '+(v==='song'?'selected':'')+'>'+label+'</option>').join('') +
        '</select><form id="trade-song-search"><input name="q" class="search" aria-label="Search your songs" placeholder="Song, artist or anime" value="'+e(picker.songQuery)+'"><button class="button secondary">Search</button></form><select id="trade-picker-song-sort" aria-label="Sort by acquisition"><option value="newest">Newest</option><option value="oldest" '+(picker.songSort==='oldest'?'selected':'')+'>Oldest</option></select></div>';
      if (!data) return pickerLayout(filters + '<p data-trade-song-loading role="status">Loading songs…</p>');
      const rows = data.rows.map(song => {
        const reason = song.listed ? 'Already held' : song.protected ? 'Protected' : bundle.some(c => c.song === song.id) ? 'Added' : '';
        const state = reason || '<b aria-hidden="true">+</b><span class="sr-only">Add song</span>';
        return `<button type="button" class="trade-picker-card trade-song-option" data-action="trade-song" data-id="${e(song.id)}" ${reason || bundle.length >= 10 ? "disabled" : ""}>${listedItem({song})}<span class="trade-song-state">${state}</span></button>`;
      });
      return pickerLayout(filters + '<div class="trade-picker-grid">'+ (rows.join('') || '<p>No matching songs.</p>') +
        '</div>'+pagination(data.page,{through:data.through,more:data.hasMore,action:'trade-picker-page'}));
    }
    const sellerWishlist=picker.listing ? `<label><input type="checkbox" id="trade-picker-seller-wishlist" ${picker.sellerWishlistOnly?'checked':''}> Seller’s Wishlist Only</label>` : '';
    const available = (i) =>
      i.copies -
      (picker.listing ? bundle.filter((c) => c.card === i.card).length : 0);
    const items = collectionView(
      s.inventory.filter(
        (i) => (picker.showProtected || !i.protected) && available(i) > 0 &&
          (!picker.sellerWishlistOnly || picker.sellerWishlist?.has(i.card)),
      ),
      cardBy,
      {
        kind: picker.kind || "both",
        query: picker.query,
        rarity: picker.rarity,
        role: picker.kind === "character" ? picker.role : "",
        upgradable: !!picker.upgradable,
        sort: picker.sort || "rarity",
      },
    );
    const data = collectionPage(items, picker.page, 12);
    picker.page = data.page;
    return pickerLayout(
      `<section class="trade-card-filters" aria-label="Inventory filters"><div class="trade-card-filters-fields"><input id="trade-picker-query" class="search" aria-label="Search Trade Cards" placeholder="Search your cards…" value="${e(picker.query)}"><select id="trade-picker-kind" aria-label="Card Type">${[
        ["", "All Cards"],
        ["character", "Characters"],
        ["seiyuu", "Seiyuus"],
        ["song", "Songs"],
      ]
        .map(
          ([v, l]) =>
            `<option value="${v}" ${picker.kind === v ? "selected" : ""}>${l}</option>`,
        )
        .join(
          "",
        )}</select><select id="trade-picker-rarity" aria-label="Rarity"><option value="">All Rarities</option>${[...RARITIES, "Pending"].map((r) => `<option value="${r}" ${picker.rarity === r ? "selected" : ""}>${r}</option>`).join("")}</select><select id="trade-picker-sort" aria-label="Sort by">${reverseCardSortOptions([
        ["rarity", "Highest Rarity"],
        ["level", "Highest Level"],
        ["copies", "Most Copies"],
        ["collected", "Newest"],
        ["name", "A → Z"],
      ])
        .map(
          ([v, l]) =>
            `<option value="${v}" ${picker.sort === v ? "selected" : ""}>Sort: ${l}</option>`,
        )
        .join("")}</select>${
        picker.kind === "character"
          ? `<select id="trade-picker-role" aria-label="Role">${[
              ["", "All Roles"],
              ["main", "Main"],
              ["supporting", "Supporting"],
            ]
              .map(
                ([v, l]) =>
                  `<option value="${v}" ${picker.role === v ? "selected" : ""}>${l}</option>`,
              )
              .join("")}</select>`
          : ""
      }</div><div class="trade-card-filter-options" role="group" aria-label="Card filters"><label><input id="trade-picker-upgradable" type="checkbox" ${picker.upgradable ? "checked" : ""}> Upgradable only</label><label><input id="trade-picker-show-protected" type="checkbox" ${picker.showProtected ? "checked" : ""}> Show Protected Cards</label>${sellerWishlist}</div><p class="form-hint">${picker.showProtected ? "Protected cards are included. Unprotect a card to offer it for trade." : "Protected cards are excluded."}</p></section><div class="trade-picker-grid">${data.items.map((i) => {
          const avail = available(i);
          const disabled = picker.listing && bundle.length >= 10;
          if (i.protected) {
            return `<div class="trade-picker-card is-protected" data-action="trade-unprotect-offer" data-id="${e(i.card)}" ${disabled ? 'aria-disabled="true"' : ""}>${card(i.card, i.level)}<div class="trade-picker-card-info"><span class="trade-picker-protected-badge">🔒 Protected</span><span>${n(avail)} ${avail === 1 ? "copy" : "copies"} available</span></div><div class="trade-picker-actions"><button type="button" class="button mint small" data-action="trade-unprotect-offer" data-id="${e(i.card)}" ${disabled ? "disabled" : ""}>🔓 Unprotect &amp; ${picker.listing ? "Offer" : "Trade"}</button><button type="button" class="button secondary small" data-action="trade-unprotect-only" data-id="${e(i.card)}">Unprotect Only</button></div></div>`;
          }
          return `<button type="button" class="trade-picker-card" data-action="trade-card" data-id="${e(i.card)}" ${disabled ? "disabled" : ""}>${card(i.card, i.level)}<span>${n(avail)} ${avail === 1 ? "copy" : "copies"} available</span></button>`;
        }).join("") || "<p>No Available Cards Match.</p>"}</div>${pagination(data.page,{pages:Math.max(1,Math.ceil(data.total/12)),more:data.hasMore,action:'trade-picker-page'})}`
    );
  }
  const back = () => {
    picker.selected = null;
  };
  const setPage = (page) => {
    picker.page = Math.max(1, page);
    picker.songData = null;
  };
  return {
    render,
    openPicker,
    renderPicker,
    choose,
    chooseSong,
    loadSongs,
    loadSellerWishlist,
    listedItem,
    variant,
    filter,
    setCredits,
    submitLabel,
    payload,
    back,
    setPage,
    card,
    offer,
    remove: (index) => {
      if (Number.isInteger(index) && index >= 0 && index < picker.bundle.length)
        picker.bundle.splice(index, 1);
    },
  };
}
