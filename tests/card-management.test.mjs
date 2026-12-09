import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../src/engine.js";
import { batchSaleQuote, canUpgrade } from "../public/card-management.js";
import { collectionView } from "../public/card-display.js";
import { ENHANCEMENT_REVISION, cardInvestment } from "../public/card-values.js";
import { saveEnhancedCopy } from "../src/enhanced-copies.js";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const sql = (s, ...a) => db.prepare(s).all(...a);
  const tx = (fn) => {
    db.exec("BEGIN");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  const e = new Engine(sql, tx, () => Date.UTC(2026, 9, 27));
  e.host("players", {
    players: [
      { id: "p", name: "Player" },
      { id: "q", name: "Other" },
    ],
  });
  e.host("catalog", {
    cards: [
      { id: "d", name: "D card", kind: "character", role: "main" },
      { id: "s", name: "S card", kind: "character", role: "supporting" },
      { id: "v", name: "Voice", kind: "seiyuu" },
    ],
  });
  const map = new Map(
    e.catalogStore
      .cards(["d", "s", "v"])
      .map((c) => [c.id, { ...c, rarity: c.id === "s" ? "S" : "D" }]),
  );
  e.catalogStore.card = (id) => map.get(id);
  e.catalogStore.cards = (ids) => ids.map((id) => map.get(id)).filter(Boolean);
  e.addCard("p", "d", 4);
  e.addCard("p", "s", 2);
  e.addCard("p", "v", 2);
  e.run("UPDATE inventory SET level=3 WHERE player='p' AND card='d'");
  const act = (a, b) => e.tx(() => e.action("p", a, b));
  const filters = {
    kind: "character",
    query: "",
    rarity: "",
    role: "",
    upgradable: false,
    mode: "extras",
  };
  const quote = (f = filters) =>
    batchSaleQuote(
      e.all("SELECT * FROM inventory WHERE player='p'"),
      (id) => map.get(id),
      f,
    );
  return { e, act, filters, quote, map, sql, tx };
}
test("bulk collection actions clear only the signed-in player's requested flags", t => {
  const {e,act}=fixture(t);
  e.addCard("q","v");
  e.run("INSERT INTO card_wishlist(player,card,created) VALUES ('p','d',1),('p','s',2),('q','d',3)");
  e.run("DELETE FROM inventory WHERE player='p' AND card='s'");
  act("protect-card",{card:"d",protected:true});
  act("protect-card",{card:"v",protected:true});
  e.action("q","protect-card",{card:"v",protected:true});
  act("card-favorite",{card:"d",favorite:true});
  const inventory=()=>e.all("SELECT card,copies,level,protected FROM inventory WHERE player='p' ORDER BY card").map(row=>({...row}));
  const before=inventory();
  assert.equal(act("unwish-all",{}).count,2);
  assert.deepEqual(e.economy.wishlist.read("p"),[]);
  assert.deepEqual(e.economy.wishlist.read("q"),["d"]);
  assert.deepEqual(inventory(),before);
  act("wishlist",{card:"d",wanted:true});
  assert.equal(act("unprotect-all",{}).count,2);
  assert.deepEqual(inventory(),before.map(row=>({...row,protected:0})));
  assert.deepEqual(e.economy.wishlist.read("p"),["d"]);
  assert.deepEqual(e.economy.wishlist.favorites("p"),["d"]);
  assert.equal(e.one("SELECT protected FROM inventory WHERE player='q' AND card='v'").protected,1);
  assert.equal(act("unprotect-all",{}).count,0);
});

test("pack result sales spend only surviving pulled copies and honor current protection on retry", t => {
  const {e, act, map} = fixture(t);
  const {opening} = e.tx(() => e.grantPackPulls("p", ["d","d","s","v"].map(id => map.get(id))));
  act("protect-card", {card:"s", protected:true});
  e.economy.take("p","v","extra");
  e.addCard("p","v");
  assert.throws(() => e.action("q","pack-result-sell",{opening}), /expired/);
  const sale = () => e.mutate("p:pack-result-sell", "request-one", {opening}, () => e.action("p","pack-result-sell",{opening}));
  assert.deepEqual(sale().sold,{d:2});
  assert.equal(sale().price,50);
  assert.deepEqual(e.one("SELECT copies,level FROM inventory WHERE player='p' AND card='d'").copies,4);
  assert.equal(e.one("SELECT level FROM inventory WHERE player='p' AND card='d'").level,3);
  assert.throws(() => act("pack-result-sell",{opening}), /no unprotected/i);
  act("protect-card", {card:"s",protected:false});
  assert.deepEqual(act("pack-result-sell",{opening}).sold,{s:1});
});

test("pack batch sale skips listed copies while leaving unrelated spares alone", t => {
  const {e, act, map} = fixture(t);
  const {opening}=e.tx(()=>e.grantPackPulls("p",["d","d","s","s"].map(id=>map.get(id))));
  const list=(card,variant,expectedLevel)=>act("list-card",{card,variant,expectedLevel,venue:"shop",price:100});
  list("d","card",3);
  list("s","extra",1);
  assert.deepEqual(act("pack-result-sell",{opening}).sold,{d:2,s:1});
  assert.equal(e.one("SELECT copies FROM inventory WHERE player='p' AND card='d'").copies,3);
  for(const {id} of e.all("SELECT id FROM market_listings WHERE seller='p'"))act("cancel-listing",{listing:id,venue:"shop"});
  assert.throws(()=>act("pack-result-sell",{opening}),/no unprotected/i);
});

test("enhanced merge conserves investment, uses a specific donor and carries its wear", t => {
  const {e, act} = fixture(t);
  const card="d", material=saveEnhancedCopy(e,"p",card,3,JSON.stringify({wear:{debt:12,at:e.now()}}));
  const balance=()=>{
    const base=e.one("SELECT level,copies FROM inventory WHERE player='p' AND card=?",card);
    return base.copies-1+cardInvestment(base.level)+e.all("SELECT level FROM enhanced_copies WHERE player='p' AND card=?",card)
      .reduce((sum,row)=>sum+cardInvestment(row.level),0);
  };
  const before=balance();
  const body={card,expectedLevel:3,enhancementRevision:ENHANCEMENT_REVISION,material:{id:material,level:3}};
  assert.throws(()=>act("enhance",{...body,material:{id:material,level:2}}),/material copy changed/);
  act("protect-card",{card,protected:true});
  assert.throws(()=>act("enhance",body),/Unprotect/);
  act("protect-card",{card,protected:false});
  act("enhance",body);
  assert.equal(balance(),before);
  assert.equal(e.one("SELECT level FROM inventory WHERE player='p' AND card=?",card).level,4);
  assert.deepEqual(e.all("SELECT debt FROM mine_wear WHERE player='p' AND card=? ORDER BY slot",card).map(r=>r.debt),[9,3]);
  assert.equal(e.one("SELECT id FROM enhanced_copies WHERE id=?",material),undefined);

  e.run("UPDATE inventory SET level=6 WHERE player='p' AND card=?",card);
  const target=saveEnhancedCopy(e,"p",card,3,null),donor=saveEnhancedCopy(e,"p",card,2,null);
  const started=balance();
  act("enhance",{...body,copy:target,material:{id:donor,level:2}});
  assert.equal(balance(),started);
  assert.equal(e.one("SELECT level FROM inventory WHERE player='p' AND card=?",card).level,6);
  assert.equal(e.one("SELECT level FROM enhanced_copies WHERE id=?",target).level,4);
});

test("protection persists across pulls and restart and blocks sales and listings for all copies", (t) => {
  const { e, act, sql, tx } = fixture(t);
  act("protect-card", { card: "d", protected: true });
  e.addCard("p", "d");
  for (const variant of ["extra", "card"]) {
    assert.throws(
      () =>
        act("sell-instant", {
          card: "d",
          variant,
          expectedPrice: variant === "extra" ? 25 : 100,
          expectedLevel: variant === "extra" ? 1 : 3,
          expectedRarity: "D",
        }),
      /protected/,
    );
    assert.throws(
      () => act("list-card", { card: "d", variant, venue: "shop", price: 100 }),
      /protected/,
    );
  }
  assert.equal(
    e.one("SELECT copies FROM inventory WHERE player='p' AND card='d'").copies,
    5,
  );
  const restarted = new Engine(sql, tx);
  assert.equal(
    restarted.one(
      "SELECT protected FROM inventory WHERE player='p' AND card='d'",
    ).protected,
    1,
  );
  act("protect-card", { card: "d", protected: false });
  act("sell-instant", {
    card: "d",
    variant: "extra",
    expectedPrice: 25,
    expectedLevel: 1,
    expectedRarity: "D",
  });
  assert.equal(e.player("p").balance, 25);
  assert.throws(
    () => e.action("q", "protect-card", { card: "d", protected: true }),
    /own/,
  );
});
test("batch extras use combined filters across pages, exclude protected cards and keep enhanced bases", (t) => {
  const { e, act, filters, quote } = fixture(t);
  act("protect-card", { card: "s", protected: true });
  const q = quote();
  assert.equal(q.count, 3);
  assert.equal(q.total, 75);
  const b = { filters, expectedItems: q.items };
  const run = () =>
    e.mutate("p:sell-batch", "batch-once", b, () =>
      e.action("p", "sell-batch", b),
    );
  run();
  run();
  assert.equal(e.player("p").balance, 75);
  assert.equal(e.player("p").earned, 0);
  assert.deepEqual(
    {
      ...e.one(
        "SELECT copies,level FROM inventory WHERE player='p' AND card='d'",
      ),
    },
    { copies: 1, level: 3 },
  );
  assert.equal(
    e.one("SELECT copies FROM inventory WHERE player='p' AND card='s'").copies,
    2,
  );
  assert.equal(quote().items.length, 0);
});
test("batch full sales account for invested levels and clean avatar/showcase only for sold cards", (t) => {
  const { e, act, filters, quote } = fixture(t),
    f = { ...filters, mode: "all", rarity: "D" },
    q = quote(f);
  assert.equal(q.total, 175);
  assert.equal(q.count, 4);
  assert.ok(
    quote({ ...filters, kind: "both" }).items.some((i) => i.card === "v"),
  );
  e.run("UPDATE players SET avatar_card='d' WHERE id='p'");
  e.run("INSERT INTO showcase_slots VALUES('p',2)");
  act("showcase", { cards: ["d", "s"] });
  act("sell-batch", { filters: f, expectedItems: q.items });
  assert.equal(e.player("p").avatar_card, null);
  assert.deepEqual(
    e
      .all("SELECT card FROM profile_showcase WHERE player='p'")
      .map((row) => ({ ...row })),
    [{ card: "s" }],
  );
  assert.equal(e.all("SELECT * FROM inventory WHERE player='p'").length, 2);
});
test("batch review can sell selected titles and keep all copies of an excluded title", (t) => {
  const { e, act, filters, quote } = fixture(t);
  const f = { ...filters, mode: "all" };
  const chosen = quote(f).items.find(item => item.card === "s");
  const b = { filters: f, expectedItems: [chosen] };
  assert.throws(() => act("sell-batch", { ...b, expectedItems: [] }), /changed/);
  assert.throws(() => act("sell-batch", { ...b, expectedItems: [chosen, chosen] }), /changed/);
  act("protect-card", { card: "s", protected: true });
  assert.throws(() => act("sell-batch", b), /changed/);
  act("protect-card", { card: "s", protected: false });

  const sell = () => e.mutate("p:sell-batch", "select-s", b, () => e.action("p", "sell-batch", b));
  const first = sell();
  assert.equal(first.count, chosen.count);
  assert.equal(first.price, chosen.price);
  assert.deepEqual(sell(), first);
  assert.equal(e.player("p").balance, chosen.price);
  assert.equal(e.one("SELECT card FROM inventory WHERE player='p' AND card='s'"), undefined);
  assert.deepEqual({ ...e.one("SELECT level, copies FROM inventory WHERE player='p' AND card='d'") }, { level: 3, copies: 4 });
});
test("batch stale protection, rarity or inventory and wallet overflow roll back the entire sale", (t) => {
  const { e, act, filters, quote, map } = fixture(t),
    q = quote(),
    b = { filters, expectedItems: q.items };
  assert.throws(
    () =>
      act("sell-batch", {
        filters,
        expectedItems: q.items.map((item) => ({
          ...item,
          price: item.price * 2,
        })),
      }),
    /changed/,
  );
  act("protect-card", { card: "s", protected: true });
  assert.throws(() => act("sell-batch", b), /changed/);
  act("protect-card", { card: "s", protected: false });
  map.get("d").rarity = "C";
  assert.throws(() => act("sell-batch", b), /changed/);
  map.get("d").rarity = "D";
  e.addCard("p", "d");
  assert.throws(() => act("sell-batch", b), /changed/);
  const fresh = quote();
  e.run("UPDATE players SET balance=1000000000000 WHERE id='p'");
  assert.throws(
    () => act("sell-batch", { filters, expectedItems: fresh.items }),
    /Wallet limit/,
  );
  assert.equal(
    e.one("SELECT copies FROM inventory WHERE player='p' AND card='d'").copies,
    5,
  );
});
test("upgradable filtering uses exact duplicate requirements, combines role and caps levels", () => {
  const c = {
    id: "x",
    name: "A",
    kind: "character",
    role: "main",
    rarity: "D",
  };
  const inventory = [
    { card: "x", copies: 5, level: 3 },
    { card: "y", copies: 3, level: 3 },
    { card: "z", copies: 99999999, level: 20 },
  ];
  assert.equal(canUpgrade(inventory[0]), true);
  assert.equal(canUpgrade(inventory[1]), false);
  assert.equal(canUpgrade(inventory[2]), false);
  assert.equal(
    collectionView(inventory, () => c, {
      kind: "character",
      upgradable: true,
      role: "main",
    }).length,
    1,
  );
  assert.equal(
    collectionView(inventory, () => c, {
      kind: "character",
      upgradable: true,
      role: "supporting",
    }).length,
    0,
  );
});
test("batch preview bounds unique cards to 200 and quotes all extra copies without consuming a base", () => {
  const inv = Array.from({ length: 205 }, (_, i) => ({
    card: String(i),
    level: 2,
    copies: 3,
  }));
  const q = batchSaleQuote(
    inv,
    (id) => ({ id, kind: "seiyuu", name: id, rarity: "D" }),
    { kind: "seiyuu", mode: "extras" },
  );
  assert.equal(q.items.length, 200);
  assert.equal(q.hasMore, true);
  assert.equal(q.total, 10000);
  assert.equal(q.count, 400);
});
