import { cardFavoriteFlag, cardQuickActions } from "./card-quick-actions.js";
import { collectorsButton } from "./card-collectors.js";
import { reverseCardSortOptions } from "./card-display.js";
import { RARITIES, levelLabel } from "./card-values.js";
import {songPoster} from './song-posters.js';

function listingRow(row, cards, escape, number, wishlist, state){
  const song=row.song,card=cards.get(row.card);
  const kind=song?'song':card?.kind;
  const venue={sale:'Marketplace',auction:'Auction',trade:'Trade'}[row.venue];
  const name=song?.title||card?.name||'Unavailable listing';
  const detail=song?[song.artist,song.anime?.[0]?.name]:card?[card.rarity,card.series,levelLabel(row.level||1)]:[];
  if(row.extra_copies)detail.push('+'+number(row.extra_copies)+' spares');
  const portrait=row.portrait||card?.image;
  const cover=song?songPoster(song):portrait?`<img alt="" src="${escape(portrait)}" loading="lazy" referrerpolicy="no-referrer">`:'';
  return `<article class="profile-listing-row"${row.listedAt ? ' title="Listed '+escape(new Date(row.listedAt).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"long"}))+'"' : ''}><div class="profile-listing-cover">${cover}</div>
    <div class="profile-listing-detail"><small>${venue} · ${({song:'Song',character:'Character',seiyuu:'Seiyuu'})[kind]||'Card'}</small>
    <strong>${escape(name)}</strong><span>${detail.filter(Boolean).map(escape).join(' · ')}</span></div>
    <div class="profile-listing-terms">${row.venue==='trade'?'Open to offers':number(row.price)+' credits'}</div>
    <button type="button" class="button secondary" data-action="profile-venue" data-venue="${escape(row.venue)}" data-kind="${escape(kind||'both')}" data-query="${escape(name)}">View ${venue} →</button>
    ${card?'<div class="profile-listing-actions">'+collectorsButton(card,escape)+wishlistButton(card,wishlist,escape,state)+'</div>':''}</article>`;
}
export function wishlistButton(card, wishlist, escape, state) {
  return cardQuickActions(card, {wishlist: wishlist.includes(card.id), favorite: cardFavoriteFlag(state,card.id)}, escape);
}
export function profileCardTabs(view, friendControl = "") {
  return (
    '<div class="profile-card-controls"><nav class="tabs profile-card-tabs" aria-label="Player Profile Views">' +
    [
      ["overview", "Overview"],
      ["collection", "Collection"],
      ["favorites", "Favorites"],
      ["wishlist", "Wishlist"],
      ["listings", "Listed"],
      ["quiz", "Quiz"],
    ]
      .map(
        ([id, label]) =>
          '<button type="button" class="tab ' +
          (view === id ? "active" : "") +
          '" data-action="profile-cards-view" data-view="' +
          id +
          '">' +
          label +
          "</button>",
      )
      .join("") +
    "</nav>" + friendControl + "</div>"
  );
}
function profileCollectionControls(
  filters = {},
  e,
  { own = false, canWishlist = false, view = "collection", ownershipHidden = false, signedIn = false } = {},
) {
  const isWishlist = view === "wishlist";
  const title = isWishlist ? "Wishlist" : view === "favorites" ? "Favorites" : "Collection";
  const prefix = "profile-" + view;
  const kind = ["character", "seiyuu", "both"].includes(filters.kind)
      ? filters.kind
      : "both",
    query = filters.query || "",
    rarity = filters.rarity || "",
    role = kind === "character" ? filters.role || "" : "",
    sort = filters.sort || "custom";
  const sorts = reverseCardSortOptions([
    ["custom", view === "favorites" ? "Collection Order" : "Custom Order"],
    ["collected", "Newest First"],
    ["rarity", "Rarity · Highest First"],
    ...(!isWishlist ? [["level", "Enhancement · Highest First"], ["copies", "Most Copies"]] : []),
    ["name", "Alphabetical · A–Z"],
    ["name-desc", "Alphabetical · Z–A"],
    ...(kind === "character" ? [["role", "Role · Main First"]] : []),
  ]);
  return (
    '<div class="filters collection-toolbar-main profile-collection-toolbar"><div class="tabs profile-collection-tabs" role="group" aria-label="'+title+' Card Type">' +
    [
      ["character", "Characters"],
      ["seiyuu", "Seiyuus"],
      ["both", "Both"],
      ["song", "Song"],
    ]
      .map(
        ([id, label]) =>
          '<button type="button" class="tab ' +
          (kind === id ? "active" : "") +
          '" data-action="'+prefix+'-kind" data-kind="' +
          id +
          '" aria-pressed="' +
          (kind === id) +
          '">' +
          label +
          "</button>",
      )
      .join("") +
    '</div><input type="search" class="search" id="'+prefix+'-search" aria-label="Search '+title+'" placeholder="Search '+title+'…" value="' +
    e(query) +
    '"><div class="catalog-refinements sort-control"><label>Sort By<select id="'+prefix+'-sort">' +
    sorts
      .map(
        ([id, label]) =>
          '<option value="' +
          id +
          '" ' +
          (sort === id ? "selected" : "") +
          ">" +
          label +
          "</option>",
      )
      .join("") +
    '</select></label></div><div class="catalog-refinements"><label>Rarity<select id="'+prefix+'-rarity"><option value="">All Rarities</option>' +
    [...RARITIES, "Pending"]
      .map(
        (r) =>
          '<option value="' +
          r +
          '" ' +
          (rarity === r ? "selected" : "") +
          ">" +
          r +
          "</option>",
      )
      .join("") +
    "</select></label>" +
    (kind === "character"
      ? '<label>Character Role<select id="'+prefix+'-role"><option value="">All Roles</option><option value="main" ' +
        (role === "main" ? "selected" : "") +
        '>Main</option><option value="supporting" ' +
        (role === "supporting" ? "selected" : "") +
        ">Supporting</option></select></label>"
      : "") +
    '<div class="collection-checkboxes" role="group" aria-label="'+title+' Filters">' +
    (!isWishlist && !own && canWishlist
      ? '<label class="check-label profile-collection-wishlist-toggle"><input type="checkbox" id="'+prefix+'-wishlist" ' +
        (filters.wishlist ? "checked" : "") +
        "> My Wishlist Only</label>"
      : "") +
    (isWishlist
      ? '<div class="wishlist-ownership-options">'+[
          ["unowned", "exclude-owned", "Exclude Owned"],
          ["owned", "owned-only", "Owned Only"],
        ].map(([value,id,label]) => {
          const reason = value === "owned"
            ? (signedIn ? "" : "Sign in to filter by the cards you own")
            : (ownershipHidden ? "This collection is private" : "");
          return '<label class="check-label"><input type="checkbox" name="wishlist-ownership" id="'+prefix+'-'+id+'" value="'+value+'" '+
            (filters.ownership === value && !reason ? 'checked' : '')+' '+
            (reason ? 'disabled title="'+e(reason)+'"' : '')+'> '+label+'</label>';
        }).join('')+'</div></div>'
      : '<label class="check-label profile-collection-tradeable-toggle"><input type="checkbox" id="'+prefix+'-tradeable" '+(filters.tradeable ? 'checked' : '')+'> Tradeable Only</label></div>') +
    '<button type="button" class="text-button" data-action="clear-'+prefix+'-filters">Clear Filters</button></div></div>'
  );
}
export function profileCardPanel(
  data,
  { cardBy, cardHTML, escape: e, number: n, own, wishlist, state, collectionFilters, wishlistFilters = {} },
) {
  if (!data) return '<p class="notice">Loading Cards…</p>';
  const title = {collection:"Collection",favorites:"Favorites",wishlist:"Wishlist",listings:"Active Listings"}[data.view];
  const inventoryView = data.view === "collection" || data.view === "favorites";
  if (data.hidden && inventoryView) {
    return '<section class="profile-card-panel"><div class="section-head"><h2>'+title+'</h2></div><p class="notice">This collector’s collection is private.</p></section>';
  }
  const wishKind = data.kind || "both";
  const filteredWishlist = wishlistFilters.query?.trim() || wishlistFilters.rarity || wishlistFilters.role || wishlistFilters.ownership || wishlistFilters.favoritesOnly;
  const listingCards=new Map((data.cards||[]).map(c=>[c.id,c]));
  const tiles = data.rows
    .map((row) => {
      if(data.view==='listings')return listingRow(row,listingCards,e,n,wishlist,state);
      const c = cardBy(row.card);
      if (!c) return "";
      const actions=collectorsButton(c,e)+wishlistButton(c,wishlist,e,state);
      return cardHTML(
        c,
        null,
        {
          preview: true,
          level: row.level,
          portrait: row.portrait,
          mineStatus: row.mineStatus,
          unlockedImages: row.unlockedImages,
          ownerFlags: {
            protectedCard: !!row.protected,
            wishlisted: data.view === "wishlist" || !!row.wishlisted,
            forTrade: !!row.for_trade,
          },
        },
        actions,
      );
    })
    .join("");
  const totalOwned = data.total ?? data.rows.length;
  return (
    '<section class="profile-card-panel"><div class="section-head' +
    (data.view === "wishlist" ? " profile-wishlist-header" : "") +
    '"><h2>' +
    title +
    "</h2>" +
    (own && data.view === "collection" && totalOwned > 1
      ? '<button type="button" class="text-button" data-action="collection-arrange" aria-pressed="false">Arrange Collection</button>'
      : own && data.view === "wishlist" && wishKind === "both" && wishlist.length > 1
        ? '<button class="text-button" data-action="wishlist-arrange" aria-pressed="false">Arrange Wishlist</button>'
        : "") +
    "</div>" +
    (data.view === "wishlist" ? profileCollectionControls({...wishlistFilters,kind:wishKind},e,{view:"wishlist",ownershipHidden:data.ownershipHidden,signedIn:!!state?.me}) : '') +
    (inventoryView
      ? profileCollectionControls(collectionFilters, e, {
          own,
          view: data.view,
          canWishlist: !own && Boolean(wishlist),
        })
      : "") +
    (tiles
      ? (data.view==='listings'?'<div class="profile-listing-list">':'<div class="card-grid">') + tiles + "</div>"
      : '<p class="notice">' +
        (data.view === "wishlist"
          ? filteredWishlist ? "No Matching Wishlisted Cards." : wishKind === "both"
            ? "No wishlisted cards yet."
            : wishKind === "seiyuu"
              ? "No wishlisted seiyuus yet."
              : "No wishlisted characters yet."
          : data.view === "favorites"
            ? "No Favorite Cards in This View."
            : data.view === "collection"
              ? totalOwned > 0
                ? "No matching cards in this collection."
                : "No cards in this collection yet."
              : "No active shop, auction or trade listings.") +
        "</p>") +
    '<div class="toolbar space-top"><button class="button secondary" data-action="profile-cards-page" data-page="' +
    (data.page - 1) +
    '" ' +
    (data.page <= 1 ? "disabled" : "") +
    ">← Previous</button><span>Page " +
    data.page +
    '</span><button class="button secondary" data-action="profile-cards-page" data-page="' +
    (data.page + 1) +
    '" ' +
    (!data.hasMore ? "disabled" : "") +
    ">Next →</button></div></section>"
  );
}
