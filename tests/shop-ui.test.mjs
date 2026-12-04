import { test } from "node:test";
import assert from "node:assert/strict";
import { shopSellPage, createShopUI } from "../public/shop-ui.js";

const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
function fixture() {
  const cards = {
    a: {
      id: "a",
      kind: "character",
      name: "Card <A>",
      rarity: "S",
      series: "Series",
    },
    b: { id: "b", kind: "seiyuu", name: "Voice", rarity: "D" },
  };
  const state = {
    now: 0,
    me: { id: "p", name: "Player", balance: 100 },
    inventory: [
      { card: "a", level: 3, copies: 1 },
      { card: "b", level: 2, copies: 3 },
    ],
    shop: [{ id: 1, card: "a", price: 800, ends: 1000 }],
    myListings: [
      { venue: "shop", id: 2, card: "a", seller: "p", price: 500, level: 3 },
    ],
    catalog: Object.values(cards),
  };
  const ui = {
    shopSection: "buy",
    tab: () => "character",
    shopSell: { query: "", rarity: "", sort: "rarity", page: 1 },
    marketPage: 1,
    marketData: {
      items: [
        {
          id: 3,
          card: "a",
          seller: "q",
          seller_name: "Other",
          price: 75,
          level: 3,
        },
      ],
    },
  };
  const h = {
    getState: () => state,
    escape,
    number: String,
    cardBy: (id) => cards[id],
    image: () => "",
    gradeBadge: () => "",
    rarityClass: (x) => x.toLowerCase(),
    rarity: () => 1,
    series: (c) => c.series || "",
    empty: (a, b, c = "") => a + b + c,
    btn: (label, action, attrs = "") =>
      `<button data-action="${action}" ${attrs}>${label}</button>`,
    profileURL: (id) => "#player/" + id,
    tabs: () => "",
    countdown: () => "",
    nextWeeklyReset: () => 1000,
    pager: () => "",
  };
  return { state, ui, h, shop: createShopUI(h, ui) };
}
test("Sell Cards paginates below the grid only", () => {
  const {state, ui, h} = fixture();
  const cards = Array.from({length:25}, (_, i) => ({...state.catalog[0], id:String(i), name:"Card " + i}));
  state.inventory = cards.map(c => ({card:c.id, level:1, copies:1}));
  ui.shopSection = "sell";
  const shop = createShopUI({...h, cardBy:id => cards[Number(id)]}, ui);
  for (const page of [1, 2]) {
    ui.shopSell.page = page;
    const html = shop.render();
    const pager = html.indexOf('class="amq-pages"');
    assert.ok(html.indexOf('data-action="sell-card"') >= 0);
    assert.ok(pager > html.lastIndexOf('data-action="sell-card"'));
    assert.equal(pager, html.lastIndexOf('class="amq-pages"'));
    assert.match(html.slice(pager), new RegExp('aria-current="page" aria-label="Page '+page+' of 2"'));
    assert.match(html.slice(pager), /data-action="shop-sell-page"/);
  }
});

test("shop seller inventory combines type/search/rarity/sort and clamps pages after sales", () => {
  const cards = Array.from({ length: 60 }, (_, i) => ({
    id: String(i),
    kind: i < 30 ? "character" : "seiyuu",
    name: "Name " + i,
    series: "Story",
    rarity: i % 2 ? "S" : "D",
  }));
  const inventory = cards.map((c, i) => ({
      card: c.id,
      level: 1,
      copies: i + 1,
    })),
    lookup = (id) => cards[Number(id)];
  const options = { query: "Story", rarity: "", sort: "copies", page: 2 };
  let data = shopSellPage(inventory, lookup, options, "character");
  cards[0].favorites = 100000;
  const wishlistSort = {...options, sort:"wishlisted", page:1, wishlistCounts:{"28":9,"29":2}};
  assert.deepEqual(shopSellPage(inventory, lookup, wishlistSort, "character").items.slice(0,2).map(row=>row.card), ["28","29"]);
  assert.deepEqual(shopSellPage(inventory, lookup, {...wishlistSort, sort:"wishlisted-low", page:2}, "character").items.slice(-2).map(row=>row.card), ["29","28"]);
  assert.equal(data.total, 30);
  assert.equal(data.items.length, 6);
  assert.equal(data.items[0].card, "5");
  data = shopSellPage(
    inventory,
    lookup,
    { ...options, rarity: "S" },
    "character",
  );
  assert.equal(data.page, 1);
  assert.equal(data.total, 15);
  assert.ok(data.items.every((x) => x.c.rarity === "S"));
  assert.equal(
    shopSellPage(inventory, lookup, { ...options, query: "missing" }, "seiyuu")
      .total,
    0,
  );
});
test("shop exposes enhanced instant quotes, fixed-price listings, withdrawals, affordability and signed-out states", () => {
  const { shop, state, ui } = fixture();
  let html = shop.render();
  assert.doesNotMatch(html, /provisional/i);
  assert.match(html, /Need 700 more/);
  assert.match(html, /disabled/);
  assert.match(html, /data-action="wishlist-toggle" data-id="a" aria-pressed="false"/);
  state.wishlist = ["a"];
  assert.match(shop.render(), /data-action="wishlist-toggle" data-id="a" aria-pressed="true"/);
  ui.shopSection = "sell";
  html = shop.render();
  assert.match(html, /Sell now · ✦ 1600/);
  assert.match(html, /data-action="sell-card"/);
  assert.match(html, /data-action="card-collectors"/);
  assert.match(html, /data-collector-card="a"/);
  assert.match(html, /data-action="wishlist-toggle" data-id="a" aria-pressed="true"/);
  assert.match(html, /Card &lt;A>/);
  ui.shopSection = "market";
  ui.marketData.items[0].mineStatus = "Despaired";
  html = shop.render();
  assert.match(html, /class="card-tag">SUPPORTING<.*data-mood="Despaired"/);
  assert.match(html, /data-action="buy-listing"/);
  assert.match(html, /No listing fee or selling fee/);
  assert.match(html, /data-action="wishlist-toggle" data-id="a" aria-pressed="true"/);
  ui.shopSection = "listings";
  html = shop.render();
  assert.match(html, /data-action="cancel-listing"/);
  assert.match(html, /Lv. 3/);
  assert.match(html, /data-action="wishlist-toggle" data-id="a" aria-pressed="true"/);
  state.me = null;
  state.inventory = [];
  ui.shopSection = "buy";
  html = shop.render();
  assert.match(html, /Sign in to buy/);
  assert.doesNotMatch(html, /data-action="cancel-listing"/);
  assert.doesNotMatch(html, /data-action="wishlist-toggle"/);
  ui.shopSection = "sell";
  html = shop.render();
  assert.match(html, /Sign in/);
  assert.doesNotMatch(html, /data-action="instant-sell"/);
});
