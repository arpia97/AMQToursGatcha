import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../src/engine.js";
import { AliasSync } from "../src/aliases.js";
import { MAX_WISHLIST } from "../src/wishlist.js";
import { migrateTradeDefaults } from "../src/trade-defaults.js";
import { installFavoriteOwnership } from "../src/card-ownership.js";
import { demoFeatures } from "../public/demo-features.js";
import {
  profileCardPanel,
  profileCardTabs,
} from "../public/profile-cards-ui.js";
import {
  collectorsButton,
  collectorsPanel,
} from "../public/card-collectors.js";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const e = new Engine(
    (s, ...a) => db.prepare(s).all(...a),
    (fn) => {
      db.exec("BEGIN");
      try {
        const r = fn();
        db.exec("COMMIT");
        return r;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    () => 1000000,
  );
  e.host("players", {
    players: [
      { id: "p", name: "Player" },
      { id: "q", name: "Other" },
    ],
  });
  const cards = Array.from({ length: 30 }, (_, i) => ({
    id: "c" + i,
    name: "Card " + i,
    kind: i % 2 ? "seiyuu" : "character",
    rarity: "D",
    series: "Series",
  }));
  e.host("catalog", { cards });
  return {
    e,
    db,
    act: (p, a, b, key = crypto.randomUUID()) =>
      e.mutate(p + ":" + a, key, b, () => e.action(p, a, b)),
  };
}
test("tradeable filter includes unprotected cards without labels and repair restores only current manual markers once",t=>{
  const {e,act}=fixture(t);
  for(const c of ['c1','c2','c3'])e.addCard('p',c);e.addCard('q','c4');
  assert.equal(e.one("SELECT for_trade FROM inventory WHERE card='c1'").for_trade,0);
  act('p','trade-card',{card:'c1',forTrade:true});
  act('p','protect-card',{card:'c1',protected:true});
  act('p','trade-card',{card:'c2',forTrade:true});
  e.run("UPDATE inventory SET acquired_at=1000001 WHERE card='c2'");
  act('p','trade-card',{card:'c3',forTrade:true});act('p','trade-card',{card:'c3',forTrade:false});
  e.run("UPDATE players SET account_locked=1 WHERE id='q'");
  e.run("UPDATE inventory SET for_trade=1");
  e.run("UPDATE settings SET value=1 WHERE key='automatic_trade_defaults_revision'");
  const before=e.all("SELECT player,card,copies,level,protected,position,acquired_at FROM inventory ORDER BY player,card");
  const balances=e.all("SELECT id,balance,earned FROM players ORDER BY id");
  assert.equal(migrateTradeDefaults(e),true);
  assert.equal(e.one("SELECT for_trade FROM inventory WHERE card='c1'").for_trade,1);
  for(const c of ['c2','c3','c4'])assert.equal(e.one('SELECT for_trade FROM inventory WHERE card=?',c).for_trade,0);
  assert.deepEqual(e.all("SELECT player,card,copies,level,protected,position,acquired_at FROM inventory ORDER BY player,card"),before);
  assert.deepEqual(e.all("SELECT id,balance,earned FROM players ORDER BY id"),balances);
  assert.equal(e.economy.wishlist.page('p','collection',1,{tradeable:true}).total,3);
  assert.equal(e.economy.wishlist.page('q','collection',1,{tradeable:true}).total,0);
  act('p','protect-card',{card:'c2',protected:true});
  assert.equal(e.economy.wishlist.page('p','collection',1,{tradeable:true}).total,2);
  act('p','protect-card',{card:'c2',protected:false});
  assert.equal(e.one("SELECT for_trade FROM inventory WHERE card='c2'").for_trade,0);
  assert.equal(e.economy.wishlist.page('p','collection',1,{tradeable:true}).total,3);
  act('p','trade-card',{card:'c1',forTrade:false});
  assert.equal(migrateTradeDefaults(e),false);
  assert.equal(e.one("SELECT for_trade FROM inventory WHERE card='c1'").for_trade,0);
  e.economy.acquire('p','c5',3);e.addCard('p','c6');
  for(const c of ['c5','c6'])assert.equal(e.one('SELECT for_trade FROM inventory WHERE card=?',c).for_trade,0);
});

test("wishlists persist, paginate and deduplicate without requiring ownership or changing credits", (t) => {
  const { e, act } = fixture(t),
    before = e.player("p").balance;
  for (let i = 0; i < 26; i++)
    act("p", "wishlist", { card: "c" + i, wanted: true });
  const result = act("p", "wishlist", { card: "c0", wanted: true }, "once");
  assert.deepEqual(
    act("p", "wishlist", { card: "c0", wanted: true }, "once"),
    result,
  );
  assert.equal(e.economy.wishlist.read("p").length, 26);
  assert.equal(e.economy.wishlist.page("p", "wishlist", 1).rows.length, 24);
  assert.equal(e.economy.wishlist.page("p", "wishlist", 1).hasMore, true);
  assert.equal(e.economy.wishlist.page("p", "wishlist", 2).rows.length, 2);
  assert.equal(e.economy.wishlist.read("q").length, 0);
  assert.equal(e.player("p").balance, before);
  const expected = e.economy.wishlist.read("p"),
    cards = [...expected].reverse();
  const reordered = act(
    "p",
    "wishlist-order",
    { cards, expectedCards: expected },
    "reorder-once",
  );
  assert.deepEqual(
    e.economy.wishlist.page("p", "wishlist").rows.map((r) => r.card),
    cards.slice(0, 24),
  );
  assert.deepEqual(
    act(
      "p",
      "wishlist-order",
      { cards, expectedCards: expected },
      "reorder-once",
    ),
    reordered,
  );
  assert.throws(
    () => act("p", "wishlist-order", { cards, expectedCards: expected }),
    /changed/,
  );
  assert.throws(
    () => act("q", "wishlist-order", { cards, expectedCards: [] }),
    /already/,
  );
  const restarted = new Engine(e.db, e.transaction, e.now);
  assert.deepEqual(restarted.economy.wishlist.read("p"), cards);
  assert.equal(restarted.economy.wishlist.read("p").length, 26);
  act("q", "wishlist", { card: "c0", wanted: true });
  act("q", "wishlist", { card: "c0", wanted: false });
  assert.equal(e.economy.wishlist.read("p").length, 26);
  assert.throws(
    () => act("p", "wishlist", { card: "missing", wanted: true }),
    /Unknown/,
  );
  assert.throws(
    () => act("p", "wishlist", { card: "c0", wanted: "yes" }),
    /Choose/,
  );
});
test("public collections paginate the selected player's cards with levels and read-only actions", (t) => {
  const { e, act } = fixture(t);
  for (let i = 0; i < 27; i++) e.addCard("p", "c" + i);
  e.addCard("q", "c29");
  e.run("UPDATE inventory SET level=3,copies=2 WHERE player='p' AND card='c0'");
  act("p", "protect-card", { card: "c0", protected: true });
  act("p", "wishlist", { card: "c0", wanted: true });
  const before = e.state("p").inventory;
  const first = e.economy.wishlist.page("p", "collection"),
    last = e.economy.wishlist.page("p", "collection", 2);
  assert.equal(first.rows.length, 24);
  assert.equal(first.hasMore, true);
  assert.equal(last.rows.length, 3);
  assert.equal(last.hasMore, false);
  assert.equal(
    new Set([...first.rows, ...last.rows].map((r) => r.card)).size,
    27,
  );
  assert.equal(first.cards.length, 24);
  assert.ok(!first.rows.some((r) => r.card === "c29"));
  const card = first.rows.find((r) => r.card === "c0");
  assert.equal(card.level, 3);
  assert.equal(card.copies, 2);
  assert.equal(card.protected, 1);
  assert.equal(card.wishlisted, true);
  assert.deepEqual(
    e.economy.wishlist.page("q", "collection").rows.map((r) => r.card),
    ["c29"],
  );
  assert.deepEqual(e.economy.wishlist.page("p", "collection", 3).rows, []);
  assert.throws(
    () => e.economy.wishlist.page("p", "collection", 0),
    /whole number/i,
  );
  assert.throws(
    () => e.economy.wishlist.page("missing", "collection"),
    /Unknown AMQ player ID/i,
  );
  assert.match(
    profileCardTabs("collection"),
    /active" data-action="profile-cards-view" data-view="collection"/,
  );
  const html = profileCardPanel(first, {
    cardBy: (id) => e.catalogStore.card(id),
    cardHTML: (_c, _a, flags, actions) => {
      assert.equal(flags.preview, true);
      return actions;
    },
    escape: (s) => String(s),
    number: String,
    own: false,
    wishlist: [],
  });
  assert.match(html, /<h2>Collection<\/h2>/);
  assert.match(html, /card-collectors/);
  assert.doesNotMatch(
    html,
    /data-action="(?:sell-card|enhance|protect-card|list-card|showcase)"/,
  );
  assert.deepEqual(e.state("p").inventory, before);
});
test("public profile listings include only current sale, auction and trade cards with enhancement levels", (t) => {
  const { e, act } = fixture(t);
  for (let i = 0; i < 4; i++) {
    e.addCard("p", "c" + i);
    e.run("UPDATE inventory SET level=3 WHERE player='p' AND card=?", "c" + i);
  }
  act("p", "list-card", {
    card: "c0",
    variant: "card",
    venue: "shop",
    price: 123,
  });
  act("p", "list-card", {
    card: "c1",
    variant: "card",
    venue: "auction",
    price: 456,
    hours: 1,
  });
  act("p", "trade-list", { card: "c2", variant: "card", expectedLevel: 3 });
  act("q", "wishlist", { card: "c3", wanted: true });
  for (const card of ["c0", "c1", "c2", "c3"])
    assert.deepEqual(
      e.economy.wishlist.collectors(card).rows.map((p) => p.id),
      ["p"],
    );
  const wanted = e.economy.wishlist.collectors("c3", "wanted");
  assert.deepEqual(
    wanted.rows.map((p) => p.id),
    ["q"],
  );
  assert.deepEqual(wanted.counts, { owned: 1, wanted: 1 });
  assert.ok(
    wanted.rows.every(
      (p) => !Object.hasOwn(p, "balance") && !Object.hasOwn(p, "password"),
    ),
  );
  let data = e.economy.wishlist.page("p", "listings");
  assert.deepEqual(
    new Set(data.rows.map((r) => r.venue)),
    new Set(["sale", "auction", "trade"]),
  );
  assert.ok(data.rows.every((r) => r.level === 3));
  assert.equal(data.cards.length, 3);
  assert.equal(data.rows.find((r) => r.venue === "sale").price, 123);
  const listingHTML = profileCardPanel(data, {
    cardBy: (id) => e.catalogStore.card(id),
    cardHTML: (_card, _auction, _flags, actions) => actions,
    escape: String, number: String, own: false, wishlist: ["c0"],
  });
  assert.equal((listingHTML.match(/data-action="wishlist-toggle"/g) || []).length, 3);
  assert.match(listingHTML, /data-action="wishlist-toggle" data-id="c0" aria-pressed="true"/);
  const shop = e.one("SELECT id FROM market_listings WHERE seller='p'");
  e.run("UPDATE players SET balance=1000 WHERE id='q'");
  act("q", "buy-listing", { listing: shop.id });
  data = e.economy.wishlist.page("p", "listings");
  assert.deepEqual(
    e.economy.wishlist.collectors("c0").rows.map((p) => p.id),
    ["q"],
  );
  assert.equal(data.rows.length, 2);
  e.run("UPDATE auctions SET ends=0 WHERE seller='p'");
  assert.equal(e.economy.wishlist.page("p", "listings").rows.length, 1);
  assert.equal(e.economy.wishlist.page("q", "listings").rows.length, 0);
  assert.throws(() => e.economy.wishlist.page("p", "private"), /Choose/);
});
test("wishlist follows canonical identity migration and player reset clears only that wishlist", (t) => {
  const { e, act } = fixture(t);
  act("p", "wishlist", { card: "c0", wanted: true });
  act("q", "wishlist", { card: "c1", wanted: true });
  const sync = new AliasSync(e, {});
  e.tx(() => sync.renamePlayer("p", "newp"));
  assert.deepEqual(e.economy.wishlist.read("newp"), ["c0"]);
  e.host("reset-player", { player: "newp", confirmation: "RESET PLAYER newp" });
  assert.deepEqual(e.economy.wishlist.read("newp"), []);
  assert.deepEqual(e.economy.wishlist.read("q"), ["c1"]);
});

test("Sell Cards counts each player wishlist once per owned card", (t) => {
  const {e, act} = fixture(t);
  e.addCard("p", "c0");
  e.addCard("p", "c0");
  e.addCard("p", "c1");
  e.economy.wishlist.setFavorite("p", {card:"c1",favorite:true});
  for (const player of ["p","q"]) act(player,"wishlist",{card:"c0",wanted:true});
  act("q","wishlist",{card:"c2",wanted:true});
  assert.deepEqual(e.economy.wishlist.sellWishlistCounts("p"), {c0:2});
  act("q","wishlist",{card:"c0",wanted:false});
  assert.deepEqual(e.economy.wishlist.sellWishlistCounts("p"), {c0:1});
});

test("public profile and wishlist card flags belong to that profile's player", (t) => {
  const { e, act } = fixture(t);
  e.addCard("p", "c0");
  e.addCard("q", "c0");
  act("p", "protect-card", { card: "c0", protected: true });
  act("p", "wishlist", { card: "c0", wanted: true });
  e.run("INSERT INTO showcase_slots VALUES('p',1)");
  act("p", "showcase", { cards: ["c0"] });
  const profile = e.profile("p");
  assert.deepEqual(profile.wishlist, ["c0"]);
  assert.equal(profile.showcase[0].protected, 1);
  const row = e.economy.wishlist.page("p", "wishlist").rows[0];
  assert.equal(row.protected, 1);
  assert.equal(row.wishlisted, true);
  const counted = e.economy.wishlist.withCounts(
    e.catalogStore.cards(["c0"]),
  )[0];
  assert.deepEqual(counted.collectors, { wanted: 1, owned: 2 });
  assert.match(collectorsButton(counted, String), />Collection \(2\/1\)<\/button>/);
  assert.match(
    collectorsButton(counted, String),
    /aria-label="Collection: 2 owned, 1 wishlisted"/,
  );
  assert.match(
    collectorsButton(counted, String),
    /title="Owned by 2 · Wishlisted by 1"/,
  );
  const panel = collectorsPanel(
    { ...e.economy.wishlist.collectors("c0"), rarity: "SSS" },
    {
      escape: String,
      number: String,
      cardBy: () => counted,
      avatarHTML: () => "",
      profileURL: () => "#profile",
    },
  );
  assert.match(panel, /grade-sss collector-rarity/);
  assert.match(panel, /Owned By/);
  assert.match(panel, /Wanted By/);
  assert.deepEqual(e.profile("q").wishlist, []);
  assert.equal(e.profile("q").inventory[0].protected, 0);
});

test("collection custom order persists, filters and sorts in profile collection view", (t) => {
  const { e, act } = fixture(t);
  e.host("catalog", {
    cards: [
      { id: "community-0", name: "Card 0", kind: "character", fixedRarity: "AG", role: "main", series: "Series" },
      { id: "community-1", name: "Card 1", kind: "seiyuu", fixedRarity: "S", series: "Series" },
      { id: "community-2", name: "Card 2", kind: "character", fixedRarity: "B", role: "supporting", series: "Series" },
    ],
  });
  e.addCard("p", "community-0");
  e.addCard("p", "community-1");
  e.addCard("p", "community-2");
  e.run("UPDATE inventory SET level=4,copies=3,acquired_at=100 WHERE player='p' AND card='community-0'");
  e.run("UPDATE inventory SET level=2,copies=5,acquired_at=300 WHERE player='p' AND card='community-1'");
  e.run("UPDATE inventory SET level=1,copies=1,acquired_at=200 WHERE player='p' AND card='community-2'");

  const initial = e.economy.wishlist.readCollection("p").map((r) => r.card);
  assert.deepEqual(initial, ["community-1", "community-2", "community-0"]);

  const customOrder = ["community-2", "community-0", "community-1"];
  const saved = act(
    "p",
    "collection-order",
    { cards: customOrder, expectedCards: initial },
    "col-order-1",
  );
  assert.deepEqual(
    saved.inventory.map((r) => r.card),
    customOrder,
  );
  assert.deepEqual(
    e.economy.wishlist.page("p", "collection", 1, { sort: "custom" }).rows.map((r) => r.card),
    customOrder,
  );
  assert.deepEqual(
    e.state("p").inventory.map((r) => r.card),
    customOrder,
  );
  assert.deepEqual(
    e.profile("p").inventory.map((r) => r.card),
    customOrder,
  );
  assert.throws(
    () =>
      act("p", "collection-order", {
        cards: customOrder,
        expectedCards: initial,
      }),
    /changed/,
  );

  assert.deepEqual(
    e.economy.wishlist.page("p", "collection", 1, { kind: "seiyuu" }).rows.map((r) => r.card),
    ["community-1"],
  );
  assert.deepEqual(
    e.economy.wishlist.page("p", "collection", 1, { kind: "character", role: "main" }).rows.map((r) => r.card),
    ["community-0"],
  );
  assert.deepEqual(
    e.economy.wishlist.page("p", "collection", 1, { rarity: "B" }).rows.map((r) => r.card),
    ["community-2"],
  );
  assert.deepEqual(
    e.economy.wishlist.page("p", "collection", 1, { query: "Card 1" }).rows.map((r) => r.card),
    ["community-1"],
  );
  assert.deepEqual(
    e.economy.wishlist.page("p", "collection", 1, { sort: "copies" }).rows.map((r) => r.card),
    ["community-1", "community-0", "community-2"],
  );
  assert.deepEqual(
    e.economy.wishlist.page("p", "collection", 1, { sort: "rarity" }).rows.map((r) => r.card),
    ["community-0", "community-1", "community-2"],
  );

  const ownHtml = profileCardPanel(
    e.economy.wishlist.page("p", "collection", 1),
    {
      cardBy: (id) => e.catalogStore.card(id),
      cardHTML: () => "<article></article>",
      escape: String,
      number: String,
      own: true,
      wishlist: [],
      collectionFilters: {
        kind: "character",
        query: "Card",
        rarity: "AG",
        role: "Main",
        sort: "custom",
      },
    },
  );
  assert.match(ownHtml, /data-action="collection-arrange"/);
  assert.match(ownHtml, /data-action="profile-collection-kind"/);
  assert.match(ownHtml, /id="profile-collection-search"/);
  assert.match(ownHtml, /id="profile-collection-sort"/);
  assert.match(ownHtml, /id="profile-collection-rarity"/);
  assert.match(ownHtml, /id="profile-collection-role"/);
});

test("trade-card toggles willing-to-trade marker, and viewer wishlist filters public collection", (t) => {
  const { e, act } = fixture(t);
  e.host("catalog", {
    cards: [
      { id: "community-trade-1", name: "Trade 1", kind: "character", fixedRarity: "AG", series: "Series" },
      { id: "community-trade-2", name: "Trade 2", kind: "character", fixedRarity: "S", series: "Series" },
      { id: "community-trade-3", name: "Trade 3", kind: "seiyuu", fixedRarity: "A", series: "Series" },
    ],
  });
  e.addCard("p", "community-trade-1");
  e.addCard("p", "community-trade-2");
  e.addCard("p", "community-trade-3");

  // Filter eligibility does not assign a manual Trade marker.
  assert.equal(e.economy.wishlist.readCollection("p")[0].for_trade, 0);

  // Toggle forTrade on
  const resOn = act("p", "trade-card", { card: "community-trade-1", forTrade: true });
  assert.match(resOn.message, /marked for trade/i);
  assert.equal(
    e.one("SELECT for_trade FROM inventory WHERE player='p' AND card='community-trade-1'").for_trade,
    1,
  );
  assert.equal(
    e.economy.wishlist.page("p", "collection", 1).rows.find((r) => r.card === "community-trade-1").for_trade,
    1,
  );

  // Toggle forTrade off
  const resOff = act("p", "trade-card", { card: "community-trade-1", forTrade: false });
  assert.match(resOff.message, /trade marker removed/i);
  assert.equal(
    e.one("SELECT for_trade FROM inventory WHERE player='p' AND card='community-trade-1'").for_trade,
    0,
  );

  // Re-enable for trade on community-trade-1
  act("p", "trade-card", { card: "community-trade-1", forTrade: true });

  // Cannot mark unowned card
  assert.throws(
    () => act("p", "trade-card", { card: "community-trade-unowned", forTrade: true }),
    /own that card/,
  );

  // Viewer q has wishlisted community-trade-2
  act("q", "wishlist", { card: "community-trade-2", wanted: true });

  // When viewer q views p's collection with wishlist: true
  const filtered = e.economy.wishlist.page("p", "collection", 1, {
    wishlist: true,
    viewer: "q",
  });
  assert.deepEqual(
    filtered.rows.map((r) => r.card),
    ["community-trade-2"],
  );
  assert.equal(filtered.total, 1);

  // When viewer q views p's collection without wishlist filter
  const allRows = e.economy.wishlist.page("p", "collection", 1, {
    viewer: "q",
  });
  assert.equal(allRows.rows.length, 3);

  // When viewing p's collection with tradeable: true
  const tradeableOnly = e.economy.wishlist.page("p", "collection", 1, {
    tradeable: true,
  });
  assert.deepEqual(
    tradeableOnly.rows.map((r) => r.card),
    ["community-trade-1","community-trade-2","community-trade-3"],
  );
  assert.equal(tradeableOnly.total, 3);

  // When viewing p's collection with both wishlist and tradeable
  const bothFilter = e.economy.wishlist.page("p", "collection", 1, {
    wishlist: true,
    tradeable: true,
    viewer: "q",
  });
  // The wishlisted unprotected card is eligible without a manual marker.
  assert.equal(bothFilter.total, 1);

  // UI tests for "My Wishlist Only" and "Tradeable Only" checkbox
  const viewerHtml = profileCardPanel(
    e.economy.wishlist.page("p", "collection", 1),
    {
      cardBy: (id) => e.catalogStore.card(id),
      cardHTML: () => "<article></article>",
      escape: String,
      number: String,
      own: false,
      wishlist: ["community-trade-2"],
      collectionFilters: {
        kind: "both",
        query: "",
        rarity: "",
        role: "",
        sort: "custom",
        wishlist: true,
        tradeable: true,
      },
    },
  );
  assert.match(viewerHtml, /id="profile-collection-wishlist"/);
  assert.match(viewerHtml, /My Wishlist Only/);
  assert.match(viewerHtml, /id="profile-collection-tradeable"/);
  assert.match(viewerHtml, /Tradeable Only/);
  assert.match(
    viewerHtml,
    /My Wishlist Only<\/label>[\s\S]*?Tradeable Only<\/label>/,
  );

  // Own collection also has Tradeable Only; the viewer wishlist filter stays separate.
  const ownHtml = profileCardPanel(
    e.economy.wishlist.page("p", "collection", 1),
    {
      cardBy: (id) => e.catalogStore.card(id),
      cardHTML: () => "<article></article>",
      escape: String,
      number: String,
      own: true,
      wishlist: ["community-trade-2"],
      collectionFilters: {},
    },
  );
  assert.doesNotMatch(ownHtml, /id="profile-collection-wishlist"/);
  assert.match(ownHtml, /id="profile-collection-tradeable"/);
  assert.match(ownHtml, /class="collection-checkboxes"/);

  const featuresCss = fs.readFileSync(
    new URL("../public/features.css", import.meta.url),
    "utf8",
  );
  assert.match(
    featuresCss,
    /\.profile-collection-toolbar[\s\S]*?align-items:\s*end;/,
  );
  assert.match(
    featuresCss,
    /\.collection-checkboxes[\s\S]*?align-self:\s*end;/,
  );
  assert.match(
    featuresCss,
    /\.collection-checkboxes \.check-label[\s\S]*?height:\s*34px;/,
  );
});

test("wishlist capacity supports 1000 cards across engine, reordering, pagination and demo mock", (t) => {
  assert.equal(MAX_WISHLIST, 1000);
  const { e, act } = fixture(t);

  // Insert 1001 catalog cards: w0..w1000
  for (let i = 0; i <= 1000; i++) {
    e.run(
      "INSERT OR IGNORE INTO catalog(id,kind,name,series) VALUES(?,?,?,?)",
      "w" + i,
      "character",
      "Wish Card " + i,
      "Series",
    );
  }

  // Prepopulate 1000 cards in wishlist for player p (w0 .. w999)
  for (let i = 0; i < 1000; i++) {
    e.run(
      "INSERT INTO card_wishlist(player,card,created,position) VALUES('p',?,?,?)",
      "w" + i,
      1000 + i,
      i,
    );
  }

  assert.equal(e.economy.wishlist.read("p").length, 1000);

  // Re-saving an already wishlisted card at capacity succeeds (idempotent)
  const resExisting = act("p", "wishlist", { card: "w0", wanted: true });
  assert.equal(resExisting.message, "Card saved to wishlist.");
  assert.equal(e.economy.wishlist.read("p").length, 1000);

  // Adding the 1001st unique card rejects with limit error
  assert.throws(
    () => act("p", "wishlist", { card: "w1000", wanted: true }),
    /Your wishlist can hold up to 1000 cards\./,
  );

  // Removing one card reduces length to 999
  const resRemove = act("p", "wishlist", { card: "w0", wanted: false });
  assert.equal(resRemove.message, "Card removed from wishlist.");
  assert.equal(e.economy.wishlist.read("p").length, 999);

  // Now adding the 1001st card succeeds, bringing total back to 1000
  const resAdd = act("p", "wishlist", { card: "w1000", wanted: true });
  assert.equal(resAdd.message, "Card saved to wishlist.");
  assert.equal(e.economy.wishlist.read("p").length, 1000);

  // Wishlist pagination works with 1000 items (42 pages: 41 * 24 + 16 = 1000)
  const page1 = e.economy.wishlist.page("p", "wishlist", 1);
  assert.equal(page1.rows.length, 24);
  assert.equal(page1.hasMore, true);

  const page42 = e.economy.wishlist.page("p", "wishlist", 42);
  assert.equal(page42.rows.length, 16);
  assert.equal(page42.hasMore, false);

  // Reorder 1000 items
  const current = e.economy.wishlist.read("p");
  const reversed = [...current].reverse();
  const reorderRes = act("p", "wishlist-order", {
    cards: reversed,
    expectedCards: current,
  });
  assert.equal(reorderRes.message, "Wishlist order saved.");
  assert.deepEqual(e.economy.wishlist.read("p"), reversed);

  // Demo features mock enforces MAX_WISHLIST
  const mockCards = Array.from({ length: 1001 }, (_, i) => ({ id: "d" + i }));
  const mockState = {
    s: { wishlist: mockCards.slice(0, 1000).map((c) => c.id) },
    cards: mockCards,
  };
  assert.throws(
    () => demoFeatures(mockState, "wishlist", { card: "d1000", wanted: true }),
    /Your wishlist can hold up to 1000 cards\./,
  );
  // Re-saving existing card in demo succeeds
  const mockResExisting = demoFeatures(mockState, "wishlist", {
    card: "d0",
    wanted: true,
  });
  assert.equal(mockResExisting.wishlist.length, 1000);
});


test("wishlist sorts the complete saved set before paging and preserves private ownership", (t) => {
  const {e,act}=fixture(t);
  e.host("catalog",{cards:Array.from({length:30},(_,i)=>({id:"community-c"+i,name:"Card "+i,kind:i%2?"seiyuu":"character",fixedRarity:i===29?"AG":"D"}))});
  for(let i=0;i<30;i++){
    act("p","wishlist",{card:"community-c"+i,wanted:true});
    e.run("UPDATE card_wishlist SET created=? WHERE player='p' AND card=?",i+1,"community-c"+i);
  }
  e.catalogStore.invalidate();
  const page=(sort,kind="both",number=1)=>e.economy.wishlist.page("p","wishlist",number,{sort,kind,viewer:"q"});
  assert.equal(page("collected").rows[0].card,"community-c29");
  assert.equal(page("collected-oldest").rows[0].card,"community-c0");
  assert.equal(page("rarity-low").rows[0].card,"community-c0");
  assert.equal(page("rarity").rows[0].card,"community-c29");
  assert.equal(page("name-desc").rows[0].card,"community-c29");
  assert.equal(page("name").rows[0].card,"community-c0");
  assert.equal(page("name","both",2).rows[0].card,"community-c24");
  assert.equal(page("name","character").total,15);
  assert.equal(page("collected","character").rows[0].card,"community-c28");
  e.addCard("p","community-c29");e.run("UPDATE inventory SET protected=1 WHERE player='p' AND card='community-c29'");
  for(let i=0;i<5;i++)e.addCard("p","community-c"+i);
  act("p","list-card",{card:"community-c1",variant:"card",venue:"shop",price:100});
  act("p","trade-list",{card:"community-c2",variant:"card",expectedLevel:1});
  act("p","list-card",{card:"community-c3",variant:"card",venue:"auction",price:100,hours:1});
  e.addCard("q","community-c6");const listing=act("q","trade-list",{card:"community-c6",variant:"card",expectedLevel:1}).listing;
  act("p","trade-offer",{listing,cards:[{card:"community-c4",variant:"card",expectedLevel:1}]});
  e.run("INSERT INTO auctions(card,kind,starts,ends,winner,bid,closed,paid) VALUES('community-c5','seiyuu',0,1,'p',1,1,1)");
  e.addCard("q","community-c29");
  e.run("UPDATE players SET private_collection=1 WHERE id='q'");
  const saved=JSON.stringify(e.all("SELECT * FROM inventory ORDER BY player,card")),balance=e.player("p").balance;
  const missing=viewer=>e.economy.wishlist.page("p","wishlist",1,{excludeOwned:true,sort:"name",viewer});
  const owned=viewer=>e.economy.wishlist.page("p","wishlist",1,{ownership:"owned",sort:"name",viewer});
  assert.equal(missing("q").total,23);assert.equal(missing("q").hasMore,false);
  const ownedCards = [0,1,2,3,4,5,29].map(i => "community-c"+i).sort();
  const viewerCards = ["community-c6", "community-c29"];
  assert.deepEqual(owned("q").rows.map(r=>r.card), viewerCards);
  assert.deepEqual(owned("p").rows.map(r=>r.card).sort(), ownedCards);
  assert.throws(()=>owned(null),e=>e.status===401);
  assert.ok(missing("q").rows.every(r=>!ownedCards.includes(r.card)));
  assert.deepEqual(e.economy.wishlist.page("p","wishlist",1,{ownership:"unowned",sort:"name",viewer:"q"}),missing("q"));
  assert.deepEqual(e.economy.wishlist.page("p","wishlist",1,{ownership:"owned",kind:"seiyuu",rarity:"AG",viewer:"q"}).rows.map(r=>r.card),["community-c29"]);
  const filtered=e.economy.wishlist.page("p","wishlist",1,{excludeOwned:true,kind:"seiyuu",query:"Card 2",rarity:"D",viewer:"q"});
  assert.deepEqual(filtered.rows.map(r=>r.card).sort(),['community-c21','community-c23','community-c25','community-c27']);
  e.run("UPDATE players SET private_collection=1 WHERE id='p'");
  assert.equal(page("rarity").rows[0].protected,null);
  assert.equal(e.economy.wishlist.page("p","wishlist",1,{sort:"rarity",viewer:"p"}).rows[0].protected,1);
  assert.equal(page("custom").rows[0].card,"community-c29");
  assert.throws(()=>missing("q"),e=>e.status===403);
  assert.throws(()=>missing(null),e=>e.status===403);
  assert.deepEqual(owned("q").rows.map(r=>r.card), viewerCards);
  assert.ok(owned("q").rows.every(r=>r.protected===null));
  assert.throws(()=>owned(null),e=>e.status===401);
  assert.equal(missing("p").total,23);
  assert.equal(owned("p").total,7);
  assert.equal(page("custom").ownershipHidden,true);
  assert.equal(JSON.stringify(e.all("SELECT * FROM inventory ORDER BY player,card")),saved);assert.equal(e.player("p").balance,balance);

});

test("personal favorites require ownership, survive escrow, and disappear after the final copy is sold", t => {
  const {e, act} = fixture(t);
  assert.throws(() => act("p", "card-favorite", {card: "c1", favorite: true}), /card you own/);
  e.addCard("p", "c1");
  for (let i = 0; i < 2; i++) act("p", "card-favorite", {card: "c1", favorite: true});
  assert.deepEqual(e.economy.wishlist.favorites("p"), ["c1"]);
  assert.deepEqual(e.economy.wishlist.favorites("q"), []);
  assert.deepEqual(e.economy.wishlist.read("p"), []);
  act("p", "list-card", {card:"c1", variant:"card", venue:"shop", price:100});
  const listing = e.one("SELECT id FROM market_listings WHERE seller='p' AND card='c1'").id;

  e.run("INSERT INTO card_favorites VALUES('p','c2'),('q','c1')");
  e.run("DELETE FROM settings WHERE key='favorite_ownership_v1'");
  installFavoriteOwnership(e);
  installFavoriteOwnership(e);
  assert.deepEqual(e.all("SELECT player,card FROM unowned_favorites_repair ORDER BY player").map(row=>({...row})),[
    {player:"p",card:"c2"},{player:"q",card:"c1"},
  ]);
  const page=viewer=>e.economy.wishlist.page("p","favorites",1,{viewer,kind:"seiyuu",query:"Card 1",strict:true});
  assert.deepEqual(page("q").rows.map(row=>row.card),["c1"]);
  assert.match(profileCardTabs("favorites"), /Collection<\/button><button[^>]+data-view="favorites"/);

  e.run("UPDATE players SET private_collection=1 WHERE id='p'");
  assert.equal(page("q").hidden,true);
  assert.equal(page("p").total,1);
  e.wallet("q",100,"Fixture purchase");
  act("q", "buy-listing", {listing});
  assert.deepEqual(e.all("SELECT player,card FROM card_favorites"), []);
  e.addCard("p","c1");
  assert.equal(page("p").total,0);
  act("p", "card-favorite", {card: "c1", favorite: true});
  act("p", "card-favorite", {card: "c1", favorite: false});
  assert.deepEqual(e.economy.wishlist.favorites("p"), []);
});

test("Favorites Only scopes card results to the viewer before pagination, including combined filters", t => {
  const { e, act } = fixture(t);
  const { wishlist, trades } = e.economy;
  e.addCard("p", "c27"); e.addCard("p", "c6"); e.addCard("q", "c2");
  act("p", "card-favorite", { card: "c27", favorite: true });
  act("p", "card-favorite", { card: "c6", favorite: true });
  act("q", "card-favorite", { card: "c2", favorite: true });
  for (let i = 0; i < 30; i++) {
    const card = "c" + i;
    act("q", "wishlist", { card, wanted: true });
    e.addCard("q", card, 4);
  }

  const matching = { favoritesOnly: true, viewer: "p", kind: "seiyuu", query: "Card 27", strict: true };
  for (const view of ["wishlist", "collection"]) {
    const page = wishlist.page("q", view, 1, matching);
    assert.deepEqual(page.rows.map(row => row.card), ["c27"]);
    assert.equal(page.total, 1);
    assert.equal(page.hasMore, false);
  }
  assert.throws(() => wishlist.page("q", "wishlist", 1, { favoritesOnly: true }), e => e.status === 401);

  const catalog = e.catalogStore.page("both", "Card 27", 1, 1, {
    sort: "name", strict: true, favoriteIds: wishlist.favorites("p"),
  });
  assert.deepEqual(catalog.cards.map(card => card.id), ["c27"]);
  assert.equal(catalog.total, 1);
  assert.deepEqual(e.catalogStore.page("both", "", 1, 40, { favoriteIds: [] }).cards, []);

  for (const card of ["c2", "c27"]) {
    for (const venue of ["shop", "auction"])
      act("q", "list-card", { card, variant: "extra", venue, price: 100, hours: 1 });
    act("q", "trade-list", { card, variant: "extra", expectedLevel: 1 });
  }
  for (const venue of ["shop", "auction"]) {
    const result = e.economy.market(venue, "both", 1, { favoritesOnly: true, sort: "price-low" }, "p");
    assert.deepEqual(result.items.map(row => row.card), ["c27"]);
  }
  assert.deepEqual(trades.page("p", { favoritesOnly: true }).items.map(row => row.card), ["c27"]);
});
