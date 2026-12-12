import {donorEmojiRequest} from '../src/donor-emojis.js';
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SHOP_PRICES } from "../src/economy.js";
import { Engine, WEEK } from "../src/engine.js";
import { AliasSync, sheetPlayers } from "../src/aliases.js";
import { applyPaidSpecialRefund, paidSpecialRefundPlan } from "../src/paid-special-refund.js";
import { ENHANCEMENT_REVISION } from "../public/card-values.js";

test("numeric aliases stay separate from canonical player IDs", () => {
  const f = fixture(),
    sync = new AliasSync(f.e);
  const rows = sheetPlayers("Player Name,Player ID\nAlpha,94\n94,105");
  f.e.tx(() => sync.import(rows));
  assert.equal(f.e.resolvePlayer("94"), "94");
  assert.equal(
    f.e.one("SELECT player FROM aliases WHERE alias='94'").player,
    "105",
  );
});

test("catalogue filters combine rarity and role and reject seiyuu roles", () => {
  const { e } = fixture();
  let r = e.catalogStore.page("character", "Card", 1, 40, {
    rarity: "Pending",
    role: "main",
  });
  assert.equal(r.cards.length, 3);
  assert.ok(r.cards.every((c) => c.role === "main" && !c.rarity));
  assert.equal(
    e.catalogStore.page("character", "", 1, 1, { role: "main" }).hasMore,
    true,
  );
  assert.throws(
    () => e.catalogStore.page("seiyuu", "", 1, 40, { role: "main" }),
    /character role/,
  );
  assert.throws(
    () => e.catalogStore.page("character", "", 1, 40, { rarity: "invalid" }),
    /rarity/,
  );
});

test("collectors paginate without omission and alias searches retain a matching total", () => {
  const { e } = fixture();
  e.host("players", {
    players: Array.from({ length: 121 }, (_, i) => ({
      id: "p" + i,
      name: "Player " + i,
      aliases: ["alias-" + i],
    })),
  });
  const pages = [1, 2, 3].map((p) => e.profilesPage("", p));
  assert.deepEqual(
    pages.map((p) => p.profiles.length),
    [50, 50, 23],
  );
  assert.equal(
    new Set(pages.flatMap((p) => p.profiles.map((x) => x.id))).size,
    123,
  );
  assert.deepEqual(
    pages.map((p) => p.hasMore),
    [true, true, false],
  );
  assert.ok(pages.every((p) => p.total === 123));
  assert.equal(e.profilesPage("alias-120").profiles[0].id, "p120");
  assert.equal(e.profilesPage("alias-120").total, 1);
  const beyondLast = e.profilesPage("alias-120", 2);
  assert.equal(beyondLast.profiles.length, 0);
  assert.equal(beyondLast.total, 1);
  assert.throws(() => e.profilesPage("", 0), /whole number/);
});
test("global sorted catalogue pages include bulk cards, preserve filters, and invalidate on source changes", () => {
  const { e } = fixture();
  e.catalogStore.tenrai.upsert([
    {
      id: "mal-character-999",
      kind: "character",
      name: "Zebra",
      role: "supporting",
      series: "Bulk",
    },
    {
      id: "mal-character-2000",
      kind: "character",
      name: "Aardvark",
      role: "main",
      series: "Bulk",
    },
  ]);
  const page = (sort, p = 1, extra = {}) =>
    e.catalogStore.page("character", "", p, 2, { sort, ...extra });
  assert.equal(page("name").cards[0].name, "Aardvark");
  assert.equal(page("name-desc").cards[0].name, "Zebra");
  assert.equal(page("name").total, 8);
  const all = [1, 2, 3, 4].flatMap((p) => page("name", p).cards);
  assert.equal(new Set(all.map((c) => c.id)).size, 8);
  e.catalogStore.popularity.sync("character", [
    ["mal-character-999", 1000],
    ["mal-character-2000", 0],
  ]);
  assert.equal(page("rarity").cards[0].id, "mal-character-999");
  assert.equal(page("favorites").cards[0].id, "mal-character-999");
  assert.equal(page("newest").cards[0].id, "mal-character-2000");
  assert.ok(
    page("role", 1, { role: "main" }).cards.every((c) => c.role === "main"),
  );
  e.host("catalog", {
    cards: [
      {
        id: "mal-character-2000",
        kind: "character",
        name: "ZZZ override",
        role: "main",
      },
    ],
  });
  assert.equal(page("name-desc").cards[0].name, "ZZZ override");
  assert.throws(() => page("__proto__"), /sort/);
  assert.throws(
    () => e.catalogStore.page("seiyuu", "", 1, 40, { sort: "role" }),
    /sort/,
  );
});
test("profile preview limits card rows while preserving totals, avatar level and collection privacy", () => {
  const { e } = fixture();
  e.tx(() => {
    const cards = Array.from({length:25}, (_,i) => ({id:"preview-"+i, name:"Preview "+i, kind:"character", series:"Preview"}));
    e.host("catalog",{cards});
    cards.forEach(c=>e.addCard("seller",c.id));
    e.run("UPDATE inventory SET position=CAST(substr(card,9) AS INTEGER) WHERE player='seller' AND card LIKE 'preview-%'");
    e.run("UPDATE players SET avatar_card='preview-24' WHERE id='seller'");
    e.economy.anime.pin("seller",{series:"preview",pinned:true});
  });
  const full=e.profile("seller"), preview=e.profile("seller",null,{preview:true});
  assert.deepEqual(preview.inventory.map(i=>i.card),full.inventory.slice(0,20).map(i=>i.card));
  assert.equal(preview.collectionCount,full.inventory.length);
  assert.equal(preview.avatar_level,1);
  assert.equal(preview.pinsPending,true);
  assert.deepEqual(preview.pinnedAnime,[]);
  e.run("UPDATE players SET private_collection=1 WHERE id='seller'");
  assert.deepEqual(e.profile("seller","buyer",{preview:true}).inventory,[]);
  assert.equal(e.profile("seller","seller",{preview:true}).inventory.length,20);
});

test("anime pins track unowned series, escrow progress, public profiles, limits, and reset scopes", () => {
  const f = fixture(),
    { e } = f;
  e.host("catalog", {
    cards: Array.from({ length: 22 }, (_, i) => ({
      id: "mal-character-" + (3000 + i),
      kind: "character",
      name: "New " + i,
      series: "Anime " + i,
      series_english: "English " + i,
    })),
  });
  assert.equal(
    e.economy.anime.search("English 0", "seller").series[0].owned,
    0,
  );
  const pin = (key, pinned = true) =>
    f.act("seller", "pin-anime", { series: key, pinned });
  pin("anime 0");
  pin("anime 0");
  assert.equal(e.profile("seller").pinnedAnime.length, 1);
  assert.equal(e.profile("seller").pinnedAnime[0].owned, 0);
  e.addCard("seller", "mal-character-3000");
  assert.equal(e.profile("seller").pinnedAnime[0].owned, 1);
  f.act("seller", "list-card", {
    card: "mal-character-3000",
    variant: "card",
    venue: "shop",
    price: 20,
  });
  assert.equal(e.profile("seller").pinnedAnime[0].owned, 1);
  f.act("buyer", "buy-listing", { listing: e.economy.market().items[0].id });
  assert.equal(e.profile("seller").pinnedAnime[0].owned, 0);
  for (let i = 1; i < 20; i++) pin("anime " + i);
  assert.throws(() => pin("anime 20"), /20 anime/);
  assert.throws(() => pin("not imported"), /catalogue/);
  pin("anime 0", false);
  pin("anime 20");
  assert.equal(e.economy.anime.page("seller").pinned.length, 20);
  assert.equal(e.profile("buyer").pinnedAnime.length, 0);
  e.host("reset-player", {
    player: "seller",
    confirmation: "RESET PLAYER seller",
  });
  assert.equal(e.profile("seller").pinnedAnime.length, 0);
  assert.ok(e.economy.anime.search("English 0").series.length);
});
test("pinned anime order persists custom position and validates input", () => {
  const f = fixture(),
    { e } = f;
  e.host("catalog", {
    cards: Array.from({ length: 5 }, (_, i) => ({
      id: "mal-character-" + (4000 + i),
      kind: "character",
      name: "Hero " + i,
      series: "Anime " + i,
      series_english: "English " + i,
    })),
  });
  f.act("seller", "pin-anime", { series: "anime 0", pinned: true });
  f.act("seller", "pin-anime", { series: "anime 1", pinned: true });
  f.act("seller", "pin-anime", { series: "anime 2", pinned: true });
  const initial = e.economy.anime.pinned("seller").map((a) => a.series_key);
  assert.equal(initial.length, 3);

  // Custom reordering
  const custom = [initial[2], initial[0], initial[1]];
  const res = f.act("seller", "pinned-anime-order", {
    order: custom,
    expectedOrder: initial,
  });
  assert.equal(res.message, "Pinned anime order saved.");
  assert.deepEqual(
    e.economy.anime.pinned("seller").map((a) => a.series_key),
    custom,
  );
  assert.deepEqual(
    e.profile("seller").pinnedAnime.map((a) => a.series_key),
    custom,
  );

  // Pin a 4th anime, verify it appends
  f.act("seller", "pin-anime", { series: "anime 3", pinned: true });
  assert.deepEqual(
    e.economy.anime.pinned("seller").map((a) => a.series_key),
    [...custom, "anime 3"],
  );

  // Invalid attempts
  assert.throws(
    () => f.act("seller", "pinned-anime-order", { order: ["anime 0"] }),
    /already pinned/,
  );
  assert.throws(
    () =>
      f.act("seller", "pinned-anime-order", {
        order: [initial[0], initial[0], initial[1]],
      }),
    /already pinned/,
  );
  assert.throws(
    () =>
      f.act("seller", "pinned-anime-order", {
        order: [...custom, "anime 3"],
        expectedOrder: ["wrong"],
      }),
    /changed/,
  );
});
test("collection dates preserve first ownership across duplicate pulls and stamp transfers", () => {
  const f = fixture(),
    { e } = f;
  e.addCard("seller", "mal-character-1");
  const first = e.profile("seller").inventory[0].acquired_at;
  f.tick(10000);
  e.addCard("seller", "mal-character-1");
  assert.equal(e.profile("seller").inventory[0].acquired_at, first);
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "extra",
    venue: "shop",
    price: 10,
  });
  const id = e.economy.market().items[0].id;
  assert.equal(e.state("seller").myListings[0].id, id);
  f.act("buyer", "buy-listing", { listing: id });
  assert.equal(e.profile("buyer").inventory[0].acquired_at, first + 10000);
});
test("rankings share tied positions and reject unknown metrics", () => {
  const { e } = fixture();
  const rows = e.economy.rankings("earned").rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[1].rank, 1);
  assert.throws(() => e.economy.rankings("__proto__"), /ranking/);
});

function fixture() {
  const db = new DatabaseSync(":memory:");
  let time = Date.UTC(2026, 9, 24),
    roll = 0;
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
    () => time,
    (n) => (roll++ * 71) % n,
  );
  e.tx(() => {
    e.host("players", {
      players: [
        { id: "seller", name: "Seller" },
        { id: "buyer", name: "Buyer" },
      ],
    });
    e.host("catalog", {
      cards: Array.from({ length: 12 }, (_, i) => ({
        id: (i < 6 ? "mal-character-" : "mal-person-") + (i + 1),
        kind: i < 6 ? "character" : "seiyuu",
        name: "Card " + i,
        series: "Series",
        role: i % 2 ? "main" : "supporting",
      })),
    });
    for (const p of ["seller", "buyer"])
      e.host("grant", {
        player: p,
        amount: 10000,
        reason: "other",
        note: "Test credit",
      });
  });
  return {
    e,
    db,
    tick: (n) => (time += n),
    act: (p, a, b, key = crypto.randomUUID()) =>
      e.mutate(p + ":" + a, key, b, () => e.action(p, a, b)),
  };
}

test("net gambling rankings include losses, gains and zero, reverse direction, ties and global pagination", () => {
  const { e } = fixture();
  e.host("players", {
    players: Array.from({ length: 55 }, (_, i) => ({
      id: "g" + i,
      name: "Gambler " + i,
    })),
  });
  for (let i = 0; i < 55; i++)
    e.run(
      "INSERT INTO gambling_rounds(player,game,stake,payout,net,outcome,at) VALUES(?,'coin',100,?,?, '{}',0)",
      "g" + i,
      i * 10,
      i * 10 - 100,
    );
  const best = e.economy.rankings("gambling_won"),
    worst = e.economy.rankings("gambling_lost");
  assert.equal(best.rows[0].id, "g54");
  assert.equal(best.rows[0].value, 440);
  assert.equal(worst.rows[0].id, "g0");
  assert.equal(worst.rows[0].value, -100);
  assert.ok(best.hasMore && worst.hasMore);
  assert.equal(e.economy.rankings("gambling_won", 2).rows.length, 5);
  assert.equal(e.economy.rankings("gambling_won", 2).rows[0].rank, 51);
  assert.ok(best.rows.some((p) => p.value === 0));
  assert.ok(worst.rows.some((p) => p.value === 0));
  assert.ok(!best.rows.some((p) => p.id === "seller"));
  e.run("DELETE FROM gambling_rounds");
  for (const [id, stake, payout] of [
    ["g0", 100, 0],
    ["g1", 50, 0],
    ["g2", 50, 0],
  ])
    e.run(
      "INSERT INTO gambling_rounds(player,game,stake,payout,net,outcome,at) VALUES(?,'coin',?,?,?,'{}',0)",
      id,
      stake,
      payout,
      payout - stake,
    );
  assert.equal(e.economy.rankings("gambling_won").rows[0].value, -50);
  assert.deepEqual(
    e.economy.rankings("gambling_won").rows.map((p) => p.rank),
    [1, 1, 3],
  );
  assert.equal(e.economy.rankings("gambling_lost").rows[0].value, -100);
  e.run("UPDATE gambling_rounds SET payout=stake*3,net=stake*2");
  assert.equal(e.economy.rankings("gambling_lost").rows[0].value, 100);
  assert.equal(e.economy.rankings("gambling_won").rows[0].value, 200);
});

test("anime progress prioritizes pins and sorts by percentage globally before pagination", () => {
  const { e } = fixture();
  const cards = [];
  for (let anime = 1; anime <= 30; anime++)
    for (let i = 0; i < anime; i++)
      cards.push({
        id: `pct-${anime}-${i}`,
        kind: "character",
        name: `Card ${anime}-${i}`,
        series: `Anime ${String(anime).padStart(2, "0")}`,
      });
  e.host("catalog", { cards });
  for (let anime = 1; anime <= 30; anime++)
    e.addCard("seller", `pct-${anime}-0`);
  e.economy.anime.pin("seller", { series: "anime 30", pinned: true });
  const first = e.economy.anime.page("seller"),
    second = e.economy.anime.page("seller", 2);
  assert.equal(first.series[0].series_key, "anime 30");
  assert.equal(first.series[1].series_key, "anime 01");
  assert.equal(first.series[2].series_key, "anime 02");
  assert.equal(first.series.length, 24);
  assert.equal(second.series.length, 6);
  const rest = [...first.series.slice(1), ...second.series];
  assert.ok(
    rest.every(
      (s, i) =>
        !i || rest[i - 1].owned / rest[i - 1].total >= s.owned / s.total,
    ),
  );
  assert.equal(
    new Set([...first.series, ...second.series].map((s) => s.series_key)).size,
    30,
  );
  e.economy.anime.pin("seller", { series: "anime 01", pinned: true });
  assert.equal(e.economy.anime.pinned("seller")[0].series_key, "anime 01");
});
test("starting grants are once per identity, including existing users", () => {
  const { e } = fixture();
  const before=e.player("seller").balance;
  e.tx(() => e.economy.fundStarters("buyer"));
  assert.equal(e.player("seller").balance,before);
  assert.equal(e.player("buyer").balance, 15000);
  assert.equal(e.player("buyer").earned, 15000);
  e.tx(() => e.economy.fundStarters());
  assert.equal(e.player("buyer").balance, 15000);
  e.tx(() =>
    e.host("reset-player", {
      player: "buyer",
      confirmation: "RESET PLAYER buyer",
    }),
  );
  e.tx(() => e.economy.fundStarters());
  assert.equal(e.player("buyer").balance, 5000);
});
test("starter upgrade tops up the old grant once and survives restart, alias sync and reset", () => {
  const { e } = fixture();
  e.run(
    "UPDATE players SET balance=42,earned=1000,starter_granted=1 WHERE id='buyer'",
  );
  e.tx(() => e.economy.fundStarters());
  assert.equal(e.player("buyer").balance, 4042);
  assert.equal(e.player("buyer").earned, 5000);
  assert.equal(
    e.one("SELECT starter_amount FROM players WHERE id='buyer'").starter_amount,
    5000,
  );
  const restarted = new Engine(e.db, e.transaction, e.now, e.rand);
  restarted.tx(() => restarted.economy.fundStarters());
  assert.equal(restarted.player("buyer").balance, 4042);
  restarted.host("players", {
    players: [{ id: "buyer", name: "Renamed", aliases: ["newalias"] }],
  });
  restarted.tx(() => restarted.economy.fundStarters());
  assert.equal(restarted.player("buyer").balance, 4042);
  restarted.host("reset-player", {
    player: "buyer",
    confirmation: "RESET PLAYER buyer",
  });
  restarted.tx(() => restarted.economy.fundStarters());
  assert.equal(restarted.player("buyer").balance, 5000);
});
test("premium prices migrate to 1000 once while later host edits survive restarts", () => {
  const { e } = fixture();
  e.run(
    "UPDATE settings SET value=2000 WHERE key IN ('premium_character_price','premium_seiyuu_price')",
  );
  e.run("UPDATE settings SET value=0 WHERE key='premium_price_revision'");
  const migrated = new Engine(e.db, e.transaction, e.now, e.rand);
  for (const kind of ["character", "seiyuu"])
    assert.equal(
      migrated.one(
        "SELECT value FROM settings WHERE key=?",
        `premium_${kind}_price`,
      ).value,
      1000,
    );
  migrated.run(
    "UPDATE settings SET value=777 WHERE key='premium_character_price'",
  );
  const restarted = new Engine(e.db, e.transaction, e.now, e.rand);
  assert.equal(
    restarted.one(
      "SELECT value FROM settings WHERE key='premium_character_price'",
    ).value,
    777,
  );
});
test("catalogue counts remain accurate across metadata edits, deletes, and rolled-back imports", () => {
  const { e } = fixture();
  const original = e.catalogStore.summary();
  e.host("catalog", {
    cards: [{ id: "mal-person-100", kind: "seiyuu", name: "Actor" }],
  });
  assert.equal(e.catalogStore.summary().seiyuu, original.seiyuu + 1);
  e.host("catalog", {
    cards: [{ id: "mal-person-100", kind: "seiyuu", name: "Renamed Actor" }],
  });
  assert.equal(e.catalogStore.summary().seiyuu, original.seiyuu + 1);
  assert.throws(() =>
    e.tx(() => {
      e.host("catalog", {
        cards: [
          { id: "mal-person-101", kind: "seiyuu", name: "Actor" },
          { id: "bad", kind: "invalid", name: "Bad" },
        ],
      });
    }),
  );
  assert.equal(e.catalogStore.summary().seiyuu, original.seiyuu + 1);
  e.run("DELETE FROM catalog WHERE id='mal-person-100'");
  assert.equal(e.catalogStore.summary().seiyuu, original.seiyuu);
});
test("daily credits and chosen-type packs are separate manual claims, with one pack across both types per KST day", () => {
  const f = fixture(),
    e = f.e;
  const kinds = [];
  const original = e.catalogStore.draw.bind(e.catalogStore);
  e.catalogStore.draw = (kind, ...args) => {
    kinds.push(kind);
    return original(kind, ...args);
  };
  e.rand = () => 0;
  assert.throws(
    () => f.act("buyer", "daily-pack", {}),
    /Choose a character or seiyuu/,
  );
  assert.throws(
    () => f.act("buyer", "daily-pack", { kind: "mixed" }),
    /Choose a character or seiyuu/,
  );
  const result = f.act("buyer", "daily", {});
  assert.equal(result.cards.length, 0);
  assert.equal(e.all("SELECT * FROM inventory WHERE player='buyer'").length, 0);
  assert.equal(e.player("buyer").balance, 10300);
  assert.throws(() => f.act("buyer", "daily", {}), /already claimed/);
  const catchup = f.act(
    "buyer",
    "daily-pack",
    { kind: "character" },
    "daily-key",
  );
  assert.equal(catchup.credits, 0);
  assert.equal(catchup.cards.length, 5);
  assert.ok(catchup.cards.every((c) => c.kind === "character"));
  assert.deepEqual(kinds, [
    "character",
    "character",
    "character",
    "character",
    "character",
  ]);
  assert.deepEqual(
    f.act("buyer", "daily-pack", { kind: "character" }, "daily-key"),
    catchup,
  );
  assert.throws(
    () => f.act("buyer", "daily-pack", { kind: "seiyuu" }),
    /already claimed/,
  );
  assert.throws(
    () => f.act("buyer", "daily-pack", { kind: "seiyuu" }, "daily-key"),
    /different|another|reused|same/i,
  );
  assert.equal(e.player("buyer").balance, 10300);
  f.tick(86400000);
  const next = f.act("buyer", "daily-pack", { kind: "seiyuu" });
  assert.equal(next.cards.length, 5);
  assert.ok(next.cards.every((c) => c.kind === "seiyuu"));
  assert.equal(e.player("buyer").balance, 10300);
  assert.equal(f.act("buyer", "daily", {}).credits, 300);
});
test("active Donators earn one songbook Note per claimed day through expiry", () => {
  const f = fixture(), e = f.e;
  e.run("UPDATE players SET donator_until=? WHERE id='buyer'", e.now() + 2 * 86400000);
  assert.equal(f.act("buyer", "daily", {}, "day-one").notes, 1);
  assert.equal(f.act("buyer", "daily", {}, "day-one").notes, 1);
  assert.throws(() => f.act("buyer", "daily", {}), /already claimed/);
  f.tick(86400000);
  assert.equal(f.act("buyer", "daily", {}).notes, 1);
  f.tick(86400000);
  assert.equal(f.act("buyer", "daily", {}).notes, 0);
  assert.equal(e.one("SELECT balance FROM songbook_notes WHERE player='buyer'").balance, 2);
});
test("an empty chosen daily pool does not consume the claim or fall back to another type", () => {
  const f = fixture(),
    e = f.e;
  e.run("DELETE FROM catalog WHERE kind='seiyuu'");
  assert.throws(
    () => f.act("buyer", "daily-pack", { kind: "seiyuu" }),
    /catalogue has cards/,
  );
  assert.equal(e.player("buyer").daily_pack, null);
  assert.equal(e.all("SELECT * FROM inventory WHERE player='buyer'").length, 0);
  const result = f.act("buyer", "daily-pack", { kind: "character" });
  assert.equal(result.cards.length, 5);
  assert.ok(result.cards.every((c) => c.kind === "character"));
  assert.equal(e.player("buyer").daily, null);
  assert.equal(e.player("buyer").balance, 10000);
});
test("buyouts refund a third-party bidder, preserve level, and cannot pay twice", () => {
  const f = fixture(),
    e = f.e;
  e.host("players", { players: [{ id: "third", name: "Third" }] });
  e.wallet("third", 10000, "Test");
  e.addCard("seller", "mal-character-1");
  e.run("UPDATE inventory SET level=6 WHERE player='seller'");
  e.run("INSERT INTO player_portraits VALUES('seller','mal-character-1','auction-art')");
  e.run("INSERT INTO portrait_choice VALUES('seller','mal-character-1','auction-art')");
  for (const hours of [0, 169, 1.5])
    assert.throws(
      () =>
        f.act("seller", "list-card", {
          card: "mal-character-1",
          variant: "card",
          venue: "auction",
          price: 300,
          hours,
          buyout: 900,
        }),
      /whole number/,
    );
  assert.throws(
    () =>
      f.act("seller", "list-card", {
        card: "mal-character-1",
        variant: "card",
        venue: "auction",
        price: 300,
        hours: 12,
        buyout: 299,
      }),
    /whole number/,
  );
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "auction",
    price: 300,
    hours: 12,
    buyout: 900,
  });
  const a = e.one("SELECT * FROM auctions");
  assert.equal(a.ends - a.starts, 12 * 3600000);
  f.act("buyer", "bid", { auction: a.id, amount: 400 });
  f.act("third", "buyout", { auction: a.id }, "buyout");
  f.act("third", "buyout", { auction: a.id }, "buyout");
  assert.equal(e.player("buyer").balance, 10000);
  assert.equal(e.player("seller").balance, 10900);
  assert.equal(e.player("third").balance, 9100);
  assert.equal(e.state("third").inventory[0].level, 6);
  assert.equal(e.state("third").inventory[0].portrait, "auction-art");
  assert.equal(e.one("SELECT count(*) n FROM player_portraits WHERE player='seller'").n,0);
  assert.throws(
    () => f.act("buyer", "buyout", { auction: a.id }),
    /not available/,
  );
});
test("a leading bidder reaching buyout only pays the remaining difference", () => {
  const f = fixture(),
    e = f.e;
  e.addCard("seller", "mal-character-1");
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "auction",
    price: 100,
    hours: 168,
    buyout: 700,
  });
  const id = e.one("SELECT id FROM auctions").id;
  f.act("buyer", "bid", { auction: id, amount: 200 });
  f.act("buyer", "bid", { auction: id, amount: 900 });
  assert.equal(e.player("buyer").balance, 9300);
  assert.equal(e.player("seller").balance, 10700);
  assert.equal(e.state("buyer").inventory.length, 1);
});
test("anime progress counts unique owned characters, escrow, bilingual titles and primary-series changes", () => {
  const { e } = fixture();
  e.addCard("buyer", "mal-character-1", 3);
  e.addCard("buyer", "mal-character-2");
  let p = e.economy.anime.page("buyer");
  assert.equal(p.series[0].owned, 2);
  assert.equal(p.series[0].total, 6);
  e.host("catalog", {
    cards: [
      {
        id: "mal-character-2",
        kind: "character",
        name: "Card",
        series_romaji: "New Anime",
        series_english: "English Anime",
      },
    ],
  });
  p = e.economy.anime.page("buyer");
  assert.equal(p.series.length, 2);
  assert.equal(
    p.series.find((s) => s.series_romaji === "New Anime").series_english,
    "English Anime",
  );
  e.tx(() =>
    e.action("buyer", "list-card", {
      card: "mal-character-2",
      variant: "card",
      venue: "shop",
      price: 50,
    }),
  );
  assert.equal(e.economy.anime.page("buyer").series.length, 2);
});
test("marketplace escrows a copy, transfers credits/card once, and preserves enhancement correctly", () => {
  const f = fixture(),
    e = f.e;
  e.addCard("seller", "mal-character-1", 3);
  e.run("UPDATE inventory SET level=4 WHERE player='seller'");
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "shop",
    price: 700,
  });
  assert.equal(e.state("seller").inventory[0].level, 1);
  assert.equal(e.state("seller").inventory[0].copies, 2);
  const l = e.one("SELECT * FROM market_listings");
  assert.equal(l.level, 4);
  assert.throws(() => f.act("seller", "buy-listing", { listing: l.id }), /own/);
  f.act("buyer", "buy-listing", { listing: l.id }, "purchase");
  f.act("buyer", "buy-listing", { listing: l.id }, "purchase");
  assert.equal(e.player("buyer").balance, 9300);
  assert.equal(e.player("seller").balance, 10700);
  assert.equal(e.player("seller").earned, 10000);
  assert.equal(e.state("buyer").inventory[0].level, 4);
  assert.throws(
    () => f.act("buyer", "buy-listing", { listing: l.id }),
    /already/,
  );
});
test("listing rollback prevents overselling and cancellation returns an enhanced card", () => {
  const f = fixture(),
    e = f.e;
  e.addCard("seller", "mal-character-1");
  e.run("UPDATE inventory SET level=5 WHERE player='seller'");
  e.tx(() => e.action("seller", "profile", { avatar: "mal-character-1" }));
  f.act("seller", "showcase-slots", { quantity: 1, expectedSlots: 30 });
  f.act("seller", "showcase", { cards: ["mal-character-1"] });
  assert.throws(
    () =>
      f.act("seller", "list-card", {
        card: "mal-character-1",
        variant: "extra",
        venue: "shop",
        price: 100,
      }),
    /extra/,
  );
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "shop",
    price: 100,
  });
  assert.equal(e.player("seller").avatar_card, null);
  assert.equal(e.profile("seller").showcase.length, 0);
  assert.equal(e.profile("seller").completion.character.owned, 1);
  assert.throws(
    () =>
      f.act("seller", "list-card", {
        card: "mal-character-1",
        variant: "card",
        venue: "shop",
        price: 100,
      }),
    /own/,
  );
  const id = e.one("SELECT id FROM market_listings").id;
  f.act("seller", "cancel-listing", { listing: id, venue: "shop" });
  assert.equal(e.state("seller").inventory[0].level, 5);
  assert.throws(
    () => f.act("seller", "cancel-listing", { listing: id, venue: "shop" }),
    /withdrawn/,
  );
});
test("user auctions enforce reserves, refund outbids, pay the seller once and deliver enhanced cards", () => {
  const f = fixture(),
    e = f.e;
  e.addCard("seller", "mal-character-1");
  e.run("UPDATE inventory SET level=3 WHERE player='seller'");
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "auction",
    price: 500,
    days: 1,
  });
  const id = e.one("SELECT id FROM auctions").id;
  assert.throws(
    () => f.act("seller", "bid", { auction: id, amount: 500 }),
    /own/,
  );
  assert.throws(
    () => f.act("buyer", "bid", { auction: id, amount: 499 }),
    /minimum/,
  );
  f.act("buyer", "bid", { auction: id, amount: 500 });
  assert.throws(
    () => f.act("seller", "cancel-listing", { listing: id, venue: "auction" }),
    /first bid/,
  );
  f.tick(86400000);
  e.ensureAuctions();
  assert.equal(e.player("seller").balance, 10500);
  e.ensureAuctions();
  assert.equal(e.player("seller").balance, 10500);
  f.act("buyer", "claim", { auction: id });
  assert.equal(e.state("buyer").inventory[0].level, 3);
  assert.throws(() => f.act("buyer", "claim", { auction: id }), /cannot/);
  assert.equal(e.player("seller").earned, 10000);
});
test("unsold auctions return cards automatically and do not suppress community weekly lots", () => {
  const f = fixture(),
    e = f.e;
  e.addCard("seller", "mal-character-1");
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "auction",
    price: 500,
    days: 1,
  });
  e.ensureAuctions();
  assert.equal(
    e.one("SELECT count(*) AS n FROM auctions WHERE seller IS NULL").n,
    10,
  );
  f.tick(86400000);
  e.ensureAuctions();
  assert.equal(e.state("seller").inventory.length, 1);
  assert.equal(
    e.one("SELECT paid FROM auctions WHERE seller IS NOT NULL").paid,
    1,
  );
});
test("weekly shop has ten unique mixed-pool slots, one shared stock and atomic affordability checks", () => {
  const f = fixture(),
    e = f.e;
  e.ensureAuctions();
  const slots = e.state("buyer").shop;
  assert.equal(slots.length, 10);
  assert.equal(new Set(slots.map((s) => s.card)).size, 10);
  assert.equal(slots.filter((s) => s.kind === "character").length, 4);
  assert.equal(slots.filter((s) => s.kind === "seiyuu").length, 6);
  assert.deepEqual(
    ["D", "C", "B", "A", "S", "SS", "SSS", "Ubers", "AG"].map(
      (r) => SHOP_PRICES[r],
    ),
    [50, 100, 200, 400, 800, 1600, 3200, 6400, 12800],
  );
  const s = slots[0];
  e.run("UPDATE players SET balance=0 WHERE id='buyer'");
  assert.throws(() => f.act("buyer", "shop-buy", { slot: s.id }), /enough/);
  assert.equal(
    e.one("SELECT buyer FROM weekly_shop WHERE id=?", s.id).buyer,
    null,
  );
  f.act("seller", "shop-buy", { slot: s.id });
  const refilled = e.state().shop;
  assert.equal(refilled.length, 10);
  assert.equal(new Set(refilled.map((x) => x.card)).size, 10);
  const replacement = refilled.find((x) => !slots.some((y) => y.id === x.id));
  assert.ok(replacement);
  assert.notEqual(replacement.card, s.card);
  assert.equal(replacement.ends, s.ends);
  assert.equal(
    replacement.price,
    SHOP_PRICES[e.catalogStore.card(replacement.card).rarity || "Pending"],
  );
  assert.throws(() => f.act("buyer", "shop-buy", { slot: s.id }), /sold out/);
  f.tick(WEEK);
  e.ensureAuctions();
  assert.equal(e.state().communityMarket.active, true);
  assert.equal(e.state().shop.length, 0); // Pending cards never dilute S+ flash stock.
});
test("shop refill is atomic, idempotent, preserves other slots and repairs old sold gaps", () => {
  const f = fixture(),
    { e } = f;
  e.ensureAuctions();
  const before = e.state().shop,
    slot = before[0],
    balance = e.player("buyer").balance;
  const body = { slot: slot.id };
  const result = f.act("buyer", "shop-buy", body, "refill-once");
  assert.deepEqual(f.act("buyer", "shop-buy", body, "refill-once"), result);
  const after = e.state().shop;
  assert.equal(after.length, 10);
  assert.equal(e.player("buyer").balance, balance - slot.price);
  assert.deepEqual(
    after.filter((x) => before.slice(1).some((y) => y.id === x.id)),
    before.slice(1),
  );
  assert.equal(e.one("SELECT count(*) AS n FROM weekly_shop").n, 11);
  assert.equal(
    e.one("SELECT buyer FROM weekly_shop WHERE id=?", slot.id).buyer,
    "buyer",
  );
  e.run("UPDATE weekly_shop SET buyer='seller' WHERE id=?", after[0].id);
  e.ensureAuctions();
  assert.equal(e.state().shop.length, 10);
  assert.equal(e.one("SELECT count(*) AS n FROM weekly_shop").n, 12);
});
test("weekly selection refresh refunds community bids once and preserves owned cards and user listings", () => {
  const f = fixture(),
    { e } = f;
  e.ensureAuctions();
  const oldShop = e.state().shop.map((s) => s.id),
    oldLots = e
      .state()
      .auctions.filter((a) => !a.seller)
      .map((a) => a.id);
  f.act("buyer", "bid", { auction: oldLots[0], amount: 200 });
  e.addCard("seller", "mal-character-1", 2);
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "extra",
    venue: "auction",
    price: 10,
    hours: 5,
  });
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "shop",
    price: 25,
  });
  const bought = oldShop[0];
  f.act("buyer", "shop-buy", { slot: bought });
  const inventory = e.state("buyer").inventory,
    balance = e.player("buyer").balance,
    earned = e.player("buyer").earned;
  const b = { confirmation: "REFRESH WEEKLY SELECTIONS" },
    key = "weekly-reset";
  assert.throws(
    () => e.tx(() => e.host("refresh-weekly", {})),
    /REFRESH WEEKLY/,
  );
  const refresh = () =>
    e.mutate("host:host/refresh-weekly", key, b, () =>
      e.host("refresh-weekly", b),
    );
  const r = refresh();
  assert.equal(r.refunded, 200);
  assert.deepEqual(refresh(), r);
  assert.equal(e.player("buyer").balance, balance + 200);
  assert.equal(e.player("buyer").earned, earned);
  assert.deepEqual(e.state("buyer").inventory, inventory);
  assert.equal(r.auctionIds.length, 10);
  assert.equal(r.shopIds.length, 10);
  assert.ok(r.auctionIds.every((id) => !oldLots.includes(id)));
  assert.ok(r.shopIds.every((id) => !oldShop.includes(id)));
  assert.equal(e.economy.market("auction").items.length, 1);
  assert.equal(e.economy.market("shop").items.length, 1);
  e.ensureAuctions();
  assert.equal(e.state().shop.length, 10);
  assert.equal(
    e.one(
      "SELECT count(*) AS n FROM auctions WHERE seller IS NULL AND closed=0",
    ).n,
    10,
  );
  assert.throws(
    () => f.act("buyer", "claim", { auction: oldLots[0] }),
    /cannot/,
  );
});
test("an impossible premium boost rolls back the price and inventory", () => {
  const f = fixture(),
    { e } = f,
    before = e.player("buyer").balance;
  const saved = e.catalogStore.pool;
  e.catalogStore.pool = () => ({ cards: [{ id: "a", rarity: "AG" }] });
  assert.throws(
    () => f.act("buyer", "pack", { kind: "character", premium: true }),
    /not enough D/,
  );
  assert.equal(e.player("buyer").balance, before);
  assert.equal(e.state("buyer").inventory.length, 0);
  e.catalogStore.pool = saved;
});
test("premium packs charge the premium price and validate the chosen pack type", () => {
  const f = fixture(),
    e = f.e;
  e.rand = () => 0;
  f.act("buyer", "pack", { kind: "character", premium: true });
  assert.equal(e.player("buyer").balance, 9000);
  assert.equal(e.state("buyer").inventory[0].copies, 5);
  assert.throws(
    () => f.act("buyer", "pack", { kind: "character", premium: "true" }),
    /pack type/,
  );
});
test("showcase requires owned unique cards, maintains order and completion ignores duplicates", () => {
  const f = fixture(),
    e = f.e;
  e.addCard("buyer", "mal-character-1", 3);
  e.addCard("buyer", "mal-person-7");
  assert.throws(
    () => f.act("buyer", "showcase", { cards: ["mal-character-2"] }),
    /collection/,
  );
  assert.throws(
    () =>
      f.act("buyer", "showcase", {
        cards: ["mal-character-1", "mal-character-1"],
      }),
    /different/,
  );
  f.act("buyer", "showcase", { cards: ["mal-character-1"] });
  const purchase = { quantity: 2, expectedSlots: 30 };
  f.act("buyer", "showcase-slots", purchase, "slots-once");
  f.act("buyer", "showcase-slots", purchase, "slots-once");
  assert.equal(e.player("buyer").balance, 9800);
  assert.equal(e.player("buyer").earned, 10000);
  assert.equal(e.player("buyer").showcase_slots, 32);
  assert.throws(() => f.act("buyer", "showcase-slots", purchase), /changed/);
  assert.throws(
    () => f.act("buyer", "showcase-slots", { quantity: 969, expectedSlots: 32 }),
    /1000/,
  );
  e.run("UPDATE players SET balance=0 WHERE id='buyer'");
  assert.throws(
    () => f.act("buyer", "showcase-slots", { quantity: 1, expectedSlots: 32 }),
    /enough/,
  );
  assert.equal(e.player("buyer").showcase_slots, 32);
  f.act("buyer", "showcase", { cards: ["mal-person-7", "mal-character-1"] });
  const p = e.profile("buyer");
  assert.deepEqual(
    p.showcase.map((c) => c.card),
    ["mal-person-7", "mal-character-1"],
  );
  assert.equal(p.completion.character.owned, 1);
  assert.equal(p.completion.character.total, 6);
  assert.equal(p.completion.seiyuu.owned, 1);
});
test("showcase reordering persists publicly across restart, replays once and rejects stale or foreign updates without affecting cards or credits", (t) => {
  const f = fixture(),
    e = f.e;
  t.after(() => f.db.close());
  e.addCard("buyer", "mal-character-1", 3);
  e.addCard("buyer", "mal-person-7");
  e.run(
    "UPDATE inventory SET level=3 WHERE player='buyer' AND card='mal-character-1'",
  );
  const original = ["mal-character-1", "mal-person-7"],
    reversed = [...original].reverse();
  f.act("buyer", "showcase-slots", { quantity: 2, expectedSlots: 30 });
  f.act("buyer", "showcase", { cards: original });
  const before = e.player("buyer");
  const body = { cards: reversed, expectedCards: original };
  const first = f.act("buyer", "showcase", body, "ordered");
  assert.deepEqual(
    e.profile("buyer").showcase.map((c) => c.card),
    reversed,
  );
  assert.deepEqual(f.act("buyer", "showcase", body, "ordered"), first);
  assert.throws(
    () =>
      f.act("buyer", "showcase", { cards: original, expectedCards: original }),
    (error) => error.status === 409,
  );
  assert.deepEqual(
    e.profile("buyer").showcase.map((c) => c.card),
    reversed,
  );
  assert.throws(
    () => f.act("seller", "showcase", { cards: reversed, expectedCards: [] }),
    /collection/,
  );
  assert.deepEqual(e.profile("seller").showcase, []);
  assert.equal(e.player("buyer").balance, before.balance);
  assert.equal(e.player("buyer").earned, before.earned);
  assert.equal(
    e.profile("buyer").showcase.find((c) => c.card === "mal-character-1").level,
    3,
  );
  // Emulate old storage: paid slots become extras above 30; occupied slots are free.
  e.run("DELETE FROM settings WHERE key='showcase_capacity_v2'");
  e.run("DELETE FROM showcase_capacity");
  e.run("DELETE FROM settings WHERE key='showcase_slots_v1'");
  e.run("DELETE FROM showcase_slots");
  // Existing 100-slot SQL constraints must be widened without losing purchased slots.
  e.run("DELETE FROM settings WHERE key='showcase_capacity_1000'");
  e.run("DROP TABLE showcase_capacity");
  e.run("CREATE TABLE showcase_capacity(player TEXT PRIMARY KEY,slots INTEGER NOT NULL CHECK(slots BETWEEN 30 AND 100))");
  e.run("INSERT INTO showcase_capacity VALUES('buyer',32)");
  const restarted = new Engine(
    (sql, ...args) => f.db.prepare(sql).all(...args),
    (fn) => fn(),
  );
  assert.equal(restarted.player("buyer").showcase_slots, 32);
  assert.equal(restarted.player("buyer").balance, before.balance);
  assert.deepEqual(
    restarted.profile("buyer").showcase.map((c) => c.card),
    reversed,
  );
  restarted.run("UPDATE showcase_capacity SET slots=999 WHERE player='buyer'");
  restarted.wallet('buyer',100,'Fixture');
  const wallet=restarted.player('buyer').balance;
  f.act('buyer','showcase-slots',{quantity:1,expectedSlots:999},'last-slot');
  f.act('buyer','showcase-slots',{quantity:1,expectedSlots:999},'last-slot');
  assert.equal(restarted.player('buyer').showcase_slots,1000);
  assert.equal(restarted.player('buyer').balance,wallet-100);
  assert.throws(()=>f.act('buyer','showcase-slots',{quantity:1,expectedSlots:1000}),/1000/);
  assert.equal(new Engine((sql,...args)=>f.db.prepare(sql).all(...args),fn=>fn()).player('buyer').showcase_slots,1000);
});
test("seller reset refunds bidders, removes open sale inventory, and leaves catalogues intact", () => {
  const f = fixture(),
    e = f.e;
  e.addCard("seller", "mal-character-1");
  f.act("seller", "list-card", {
    card: "mal-character-1",
    variant: "card",
    venue: "auction",
    price: 500,
    days: 1,
  });
  const id = e.one("SELECT id FROM auctions").id;
  f.act("buyer", "bid", { auction: id, amount: 500 });
  e.tx(() =>
    e.host("reset-player", {
      player: "seller",
      confirmation: "RESET PLAYER seller",
    }),
  );
  assert.equal(e.player("buyer").balance, 10000);
  assert.equal(
    e.one("SELECT count(*) AS n FROM auctions WHERE seller IS NOT NULL").n,
    0,
  );
  assert.equal(e.catalogStore.summary().character, 6);
});
test("sheet aliases group IDs, reject ambiguity and migrate legacy admin identities without losing data", async () => {
  const f = fixture(),
    e = f.e;
  const players = sheetPlayers(
    '"Player Name","Player ID"\n"arpia97","368"\n"two_squirds","368"\n"Other","2.0"',
  );
  assert.equal(players.length, 2);
  assert.equal(players[0].aliases.length, 2);
  assert.throws(
    () => sheetPlayers("Player Name,Player ID\na,1\na,2"),
    /multiple/,
  );
  e.tx(() => {
    e.host("players", { players: [{ id: "arpia97", name: "arpia97" }] });
    e.run(
      "UPDATE players SET is_admin=1,password='test-hash',balance=123 WHERE id='arpia97'",
    );
    e.addCard("arpia97", "mal-character-1");
    e.run("INSERT INTO sessions VALUES('token','arpia97',9999999999999)");
  });
  const sync = new AliasSync(e, async function () {
    assert.equal(
      this,
      undefined,
      "Fetch must be called without a class receiver, as required by Workers",
    );
    return new Response("Player Name,Player ID\narpia97,368\ntwo_squirds,368");
  });
  await sync.step(true);
  assert.equal(sync.status().status, "synced");
  assert.equal(e.player("368").balance, 123);
  assert.equal(e.player("368").is_admin, 1);
  assert.equal(
    e.one("SELECT password FROM players WHERE id='368'").password,
    "test-hash",
  );
  assert.equal(e.profile("arpia97").id, "368");
  assert.equal(e.adminSession("token"), true);
  assert.equal(e.state("368").inventory.length, 1);
  assert.equal(e.resolvePlayer("two_squirds"), "368");
});

test("alias refresh reconciles sheet deletions and moves while keeping account and manual mappings", async () => {
  const { e } = fixture();
  let csv = "Player Name,Player ID\nSource,101\nDiscard,101\nMove,101\nTarget,202\nRetire,303";
  const sync = new AliasSync(e, async () => new Response(csv));
  e.tx(() => {
    e.host("players", { players: [{id:"101", name:"Manual", aliases:["Both"]}] });
    e.run("INSERT INTO aliases VALUES('unclassified','101')");
  });
  csv += "\nBoth,101";
  assert.equal((await sync.step(true)).status, "synced");
  e.run("UPDATE players SET password='test-hash',balance=123 WHERE id='101'");
  e.run("INSERT INTO sessions VALUES('alias-test','101',9999999999999)");
  e.run("INSERT INTO usernames VALUES('move','101','Move',0)");

  csv = "Player Name,Player ID\nSource,101\nTarget,202\nMove,202";
  assert.equal((await sync.step(true)).status, "retrying");
  assert.equal(e.resolvePlayer("Discard"), "101");
  assert.equal(e.resolvePlayer("Move"), "101");
  assert.equal(e.resolvePlayer("Retire"), "303");

  e.run("DELETE FROM usernames WHERE username='move'");
  const status = await sync.step(true);
  assert.equal(status.status, "synced");
  assert.equal(status.removed, 2);
  assert.equal(status.moved, 1);
  assert.equal(e.resolvePlayer("Move"), "202");
  assert.equal(e.one("SELECT player FROM aliases WHERE alias='discard'"), undefined);
  assert.equal(e.one("SELECT player FROM aliases WHERE alias='retire'"), undefined);
  assert.equal(e.resolvePlayer("Manual"), "101");
  assert.equal(e.resolvePlayer("Both"), "101");
  assert.equal(e.resolvePlayer("Unclassified"), "101");
  assert.equal(e.player("303").id, "303");
  assert.equal(e.player("101").balance, 123);
  assert.equal(e.one("SELECT password FROM players WHERE id='101'").password, "test-hash");
  assert.equal(e.one("SELECT player FROM sessions WHERE token='alias-test'").player, "101");

  const repeated = await sync.step(true);
  assert.equal(repeated.removed, 0);
  assert.equal(repeated.moved, 0);
  csv += "\nManual,202";
  assert.equal((await sync.step(true)).status, "retrying");
  assert.equal(e.resolvePlayer("Manual"), "101");
});

test("linking a registry number follows sheet updates and prevents a second claim", async t => {
  const {e,db}=fixture();
  t.after(()=>db.close());
  const verified=name=>{
    const {id}=e.createSelfAccount(name,"fixture-hash");
    e.host("verify-account",{player:id});
    return id;
  };
  const first=verified("Local Collector"), second=verified("Another Collector");
  let csv="Player Name,Player ID\nMain,0501\nGuest Alias,0501\nOther,502";
  const sync=new AliasSync(e,async()=>new Response(csv));
  assert.equal((await sync.step(true)).status,"synced");
  e.tx(()=>e.host("link-alias",{player:first,tourId:"0501"}));
  assert.throws(()=>e.host("link-alias",{player:second,tourId:"0501"}),err=>err.status===409);
  assert.throws(()=>e.host("link-alias",{player:first,tourId:"502"}),err=>err.status===409);
  assert.deepEqual(e.participation.preview("Main (S), Guest Alias (S), 0501 (S)").players.map(p=>p.id),[first]);
  csv="Player Name,Player ID\nMain,0501\nNew Nick,0501\nOther,502\nGuest Alias,502";
  assert.equal((await sync.step(true)).status,"synced");
  assert.deepEqual(e.account(first).aliases,["main","new nick"]);
  assert.equal(e.resolvePlayer("New Nick"),first);
  assert.equal(e.resolvePlayer("Guest Alias"),"502");
  assert.deepEqual(e.searchProfiles("0501").map(p=>p.id),[first]);
  assert.equal(e.availableTours("0501").length,0);
});

test("auction state and seller myListings include bidder and seller usernames instead of user IDs", () => {
  const f = fixture(),
    { e } = f;
  e.host("players", {
    players: [
      { id: "101", name: "SellerUser" },
      { id: "202", name: "BidderUser" },
    ],
  });
  e.host("grant", { player: "202", amount: 500, reason: "other", note: "test" });
  e.addCard("101", "mal-character-1");
  e.addCard("101", "mal-character-1");
  f.act("101", "list-card", {
    card: "mal-character-1",
    variant: "extra",
    venue: "auction",
    price: 50,
    hours: 24,
  });
  const auction = e.economy.market("auction").items[0];
  f.act("202", "bid", { auction: auction.id, amount: 75 });

  assert.equal(e.economy.market("auction").items[0].winner_name, "BidderUser");
  const sellerListing = e.state("101").myListings.find((x) => x.id === auction.id);
  assert.equal(sellerListing.winner, "202");
  assert.equal(sellerListing.winner_name, "BidderUser");
  assert.equal(sellerListing.seller_name, "SellerUser");

  f.tick(25 * 3600000);
  const wonAuction = e.state("202").auctions.find((x) => x.id === auction.id);
  assert.equal(wonAuction.winner_name, "BidderUser");
  assert.equal(wonAuction.seller_name, "SellerUser");
});


test('paid Special packs charge 3000 per ten cards, keep each type/guarantee, replay once and honor auto-sell atomically',t=>{
  const f=fixture(),e=f.e;t.after(()=>f.db.close());
  const rarities=['A',...Array(10).fill('D'),'S','SS','SSS','Ubers','AG'];
  e.tx(()=>e.host('catalog',{cards:['character','seiyuu'].flatMap(kind=>rarities.map((rarity,i)=>({id:'community-paid-'+kind+'-'+String(i).padStart(2,'0'),kind,name:'Paid '+kind+' '+i,fixedRarity:rarity})))}));
  e.rand=()=>0;
  assert.equal(e.state('buyer').settings.special_character_price,3000);assert.equal(e.state('buyer').settings.special_seiyuu_price,3000);
  const purchase={kind:'character',special:true,count:1,price:1};
  const first=f.act('buyer','pack',purchase,'paid-special-once');assert.equal(first.cost,3000);assert.equal(first.cards.length,10);assert.equal(first.cardsPerPack,10);assert.equal(first.packType,'special');
  assert.ok(first.cards.every(c=>c.kind==='character'));assert.deepEqual(first.cards.slice(8).map(c=>c.rarity),['S','S']);assert.equal(first.specialPackRevision,3);assert.equal(e.player('buyer').balance,7000);
  assert.deepEqual(f.act('buyer','pack',purchase,'paid-special-once'),first);assert.equal(e.player('buyer').balance,7000);
  assert.throws(()=>f.act('buyer','pack',{...purchase,kind:'seiyuu'},'paid-special-once'),/used/);
  const two=f.act('buyer','pack',{kind:'seiyuu',special:true,count:2});assert.equal(two.cards.length,20);assert.equal(two.cost,6000);assert.ok(two.cards.every(c=>c.kind==='seiyuu'));assert.deepEqual([8,9,18,19].map(i=>two.cards[i].rarity),['S','S','S','S']);assert.equal(e.player('buyer').balance,1000);
  for(const body of [{...purchase,premium:true},{...purchase,special:'true'},{...purchase,kind:'both'},{...purchase,count:0},{...purchase,count:101}])assert.throws(()=>f.act('buyer','pack',body));
  assert.throws(()=>f.act('buyer','pack',purchase),/enough/);assert.equal(e.player('buyer').balance,1000);
  e.run("UPDATE players SET balance=3000,autosell_below='S' WHERE id='buyer'");
  const sold=f.act('buyer','pack',purchase);assert.equal(sold.autoSoldCount,8);assert.equal(sold.autoSoldCredits,1600);assert.equal(sold.cards.filter(c=>c.autoSold).length,8);assert.equal(sold.cards[9].autoSold,false);assert.equal(e.player('buyer').balance,1600);
  assert.equal(e.one('SELECT count(*) AS n FROM special_packs').n,0,'paid packs never issue or consume the one-time bonus gift');
  const pool=e.catalogStore.pool;e.catalogStore.pool=()=>({cards:Array.from({length:6},(_,i)=>({id:String(i),rarity:'D'}))});e.run("UPDATE players SET balance=5000 WHERE id='buyer'");
  assert.throws(()=>f.act('buyer','pack',purchase),/every S-or-higher tier needs cards/);assert.equal(e.player('buyer').balance,5000);e.catalogStore.pool=pool;
});

test("prior Special Pack refunds reverse only original copies and auto-sales and cannot repeat", t => {
  const f = fixture(), { e } = f;
  t.after(() => f.db.close());
  f.tick(Date.parse("2026-11-18T05:00:00Z") - e.now());
  const low = { id: "mal-character-1", rarity: "D" };
  const high = { id: "community-test-refund-s", rarity: "S" };
  e.host("catalog", { cards: [{ id: high.id, kind: "character", name: "Refund Material", fixedRarity: "S" }] });
  e.addCard("buyer", high.id);
  e.run("UPDATE players SET autosell_below='S' WHERE id='buyer'");
  const buy = (key, revision) => e.mutate("buyer:pack", key, { special: true }, () => {
    e.wallet("buyer", -3000, "Special character pack");
    const cards = revision ? [...Array(9).fill(low), high] : [...Array(8).fill(low), high, high];
    return { ...e.grantPackPulls("buyer", cards),
      packType: "special", packCount: 1, cost: 3000, ...(revision && { specialPackRevision: revision }) };
  });
  const original = buy("old", 0);
  buy("new", 2);
  f.tick(10);
  f.act("buyer", "list-card", { venue: "shop", card: high.id, price: 500, variant: "extra" });
  const refine = f.act("buyer", "alchemy-feed", { materials: [{ card: high.id, variant: "extra", expectedRarity: "S", expectedLevel: 1 }],
    confirmed: true, expectedVersion: 0, enhancementRevision: ENHANCEMENT_REVISION });
  const plan = paidSpecialRefundPlan(e)[0];
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.orders.map(order => order.key), ["old"]);
  assert.deepEqual(paidSpecialRefundPlan(e, 2)[0].orders.map(order => order.key), ["new"]);
  assert.equal(plan.autoSaleCredits, 200);
  assert.equal(plan.xpRecovery, refine.xpGained);
  e.run("UPDATE card_alchemy SET xp=0 WHERE player='buyer'");
  assert.ok(paidSpecialRefundPlan(e)[0].problems.includes("Refinement XP was spent and needs review"));
  e.run("UPDATE card_alchemy SET xp=? WHERE player='buyer'", refine.xpGained);
  const body = { plan };
  const refund = key => e.mutate("host:paid-special-refunds", key, body, () => applyPaidSpecialRefund(e, body));
  const sale = original.cards[0].autoSoldId;
  e.run("UPDATE pack_auto_sales SET cancelled=1 WHERE id=?", sale);
  assert.throws(() => refund("stale"), /changed or needs review/);
  e.run("UPDATE pack_auto_sales SET cancelled=0 WHERE id=?", sale);
  const before = e.player("buyer").balance;
  assert.equal(refund("apply").refund, 3000);
  assert.equal(refund("apply").copiesRemoved, 2);
  assert.equal(refund("apply").xpRecovered, refine.xpGained);
  assert.equal(refund("apply").listingsCancelled, 1);
  assert.equal(e.one("SELECT status FROM market_listings").status, "cancelled");
  assert.equal(e.player("buyer").balance - before, 2800);
  assert.deepEqual({ ...e.economy.alchemy.read("buyer") }, { xp: 0, refinements: 0, version: 2 });
  assert.equal(e.one("SELECT copies FROM inventory WHERE player='buyer' AND card=?", high.id).copies, 2);
  assert.equal(e.one("SELECT count(*) n FROM pack_auto_sales").n, 9);
  assert.equal(paidSpecialRefundPlan(e)[0].orders.length, 0);
  assert.throws(() => refund("duplicate"), /changed or needs review/);
});

test("weekly panel distinguishes locked extras from earned Donator rewards", async()=>{
  const {streakPanel,streakReward}=await import('../public/weekly-streak.js');
  for(const donor of [false,true]){
    const panel=streakPanel(streakReward(12,donor),donor);
    assert.match(panel,/12 consecutive days/);
    assert.equal((panel.match(/<li class="streak-card/g)||[]).length,7);
    assert.equal((panel.match(/aria-label="Collected"/g)||[]).length,4);
    assert.match(panel,/character-special\.png/);
    assert.equal((panel.match(/aria-current="step"/g)||[]).length,1);
    assert.equal((panel.match(/aria-disabled="true"/g)||[]).length,donor?0:1);
    assert.ok(panel.includes(donor?'1,400 credits · 2 × Premium Pack · 1 Note':'700 credits · Premium Pack'));
  }
});

test("weekly KST streak loops, resets and delivers earned packs once",()=>{
  const f=fixture(), e=f.e;
  const start=Date.parse('2026-11-30T00:00:00+09:00');
  f.tick(start-e.now()-1);
  assert.equal(e.economy.checkIn('buyer'),null);
  assert.equal(f.act('buyer','daily-pack',{kind:'character'}).cards.length,5);
  assert.equal(f.act('buyer','daily',{}).credits,300);
  f.tick(1);
  assert.throws(()=>f.act('buyer','daily-pack',{kind:'character'}),/no earned packs/);
  e.run("UPDATE players SET donator_until=? WHERE id='seller'",start+86400000);
  const bonus=e.economy.checkIn('seller');
  assert.equal(bonus.credits,600);
  assert.equal(bonus.notes,1);
  for(const [index,credits] of [300,300,500,500,700,700,1000,300].entries()){
    const reward=e.economy.checkIn("buyer");
    assert.equal(reward.credits,credits);
    assert.equal(reward.consecutive,index+1);
    assert.equal(reward.day,index%7+1);
    assert.equal(e.economy.checkIn("buyer"),null);
    f.tick(86400000);
  }
  assert.deepEqual(e.all("SELECT tier,quantity FROM login_packs ORDER BY tier").map(x=>[x.tier,x.quantity]),[["normal",1],["premium",1],["special",1]]);
  const opened=f.act("buyer","daily-pack",{kind:"seiyuu",tier:"normal"},"daily-key");
  assert.equal(opened.cards.length,5);
  assert.ok(opened.cards.every(c=>c.kind==="seiyuu"));
  assert.deepEqual(f.act("buyer","daily-pack",{kind:"seiyuu",tier:"normal"},"daily-key"),opened);
  assert.throws(()=>f.act("buyer","daily-pack",{kind:"character",tier:"normal"}),/no earned packs/);
  f.tick(86400000);
  assert.equal(e.economy.checkIn("buyer").consecutive,1);
});

test('earned packs reveal full portraits and series for every selected card, including duplicate pulls',t=>{
  const f=fixture(), e=f.e;
  t.after(()=>f.db.close());
  f.tick(Date.parse('2026-12-06T00:00:00+09:00')-e.now());
  e.run("UPDATE catalog SET image='https://cdn.myanimelist.net/images/characters/1/10.jpg' WHERE image=''");
  const tiers=['D','D','D','D','D','S','SS','SSS','Ubers','AG'];
  e.host('catalog',{cards:['character','seiyuu'].flatMap(kind=>tiers.map((rarity,i)=>({
    id:'community-reveal-'+kind+'-'+i,kind,name:'Test '+kind+' '+i,fixedRarity:rarity,
    image:'https://cdn.myanimelist.net/images/characters/1/'+i+'.jpg',series:'Test series '+i
  })))});
  e.rand=()=>0;
  for(const kind of ['character','seiyuu']){
    for(const tier of ['normal','premium','special']){
      e.run('INSERT INTO login_packs VALUES(?,?,1) ON CONFLICT(player,tier) DO UPDATE SET quantity=1','buyer',tier);
      const key=kind+'-'+tier;
      const opened=f.act('buyer','daily-pack',{kind,tier},key);
      assert.equal(opened.cards.length,tier==='special'?10:5);
      for(const card of opened.cards){
        const original=e.catalogStore.card(card.id);
        assert.ok(original.image);
        assert.equal(card.image,original.image);
        assert.equal(card.series,original.series);
      }
      assert.deepEqual(f.act('buyer','daily-pack',{kind,tier},key),opened);
    }
  }
});

test("late Donators collect only unpaid extras for signed-in days in this streak week",()=>{
  const {e,tick}=fixture(), day=86400000;
  tick(Date.parse('2026-12-01T08:00:00+09:00')-e.now());
  const enable=() => e.run("UPDATE players SET donator_until=? WHERE id='buyer'",e.now()+day*20);
  const check=() => e.economy.checkIn('buyer');
  for(let i=1;i<=5;i++){ assert.equal(check().day,i); if(i<5)tick(day); }
  const before=e.player('buyer').balance;
  enable();
  const topUp=check().catchUp;
  assert.deepEqual(topUp,{days:[1,2,3,4,5],credits:2300,notes:5,packs:{normal:1,premium:1}});
  assert.equal(e.player('buyer').balance-before,2300);
  assert.equal(e.player('buyer').login_days,5);
  assert.equal(e.one("SELECT balance FROM songbook_notes WHERE player='buyer'").balance,5);
  assert.deepEqual(e.all("SELECT quantity FROM login_packs WHERE player='buyer' ORDER BY tier").map(r=>r.quantity),[2,2]);
  assert.equal(check(),null);
  tick(day);
  assert.equal(check().credits,1400);
  e.run("UPDATE players SET donator_until=0 WHERE id='buyer'");
  tick(day);
  assert.equal(check().day,7);
  tick(day);
  enable();
  const newWeek=check();
  assert.equal(newWeek.day,1);
  assert.equal(newWeek.catchUp,null);
  e.run("UPDATE players SET donator_until=0 WHERE id='buyer'");
  tick(day);check();
  tick(2*day);enable();
  assert.equal(check().catchUp,null);
});

test("Monday midnight KST expires prior-week Donator extras without resetting the streak",()=>{
  const {e,tick,act}=fixture(), day=86400000;
  e.host('players',{players:[{id:'late',name:'Late'}]});
  const monday=Date.parse('2026-12-07T00:00:00+09:00');
  tick(monday-day-1-e.now()); // Saturday, one millisecond before Sunday.
  const signIn=id=>e.economy.checkIn(id);
  const enable=id=>e.run("UPDATE players SET donator_until=? WHERE id=?",monday+7*day,id);
  for(const id of ['buyer','seller','late'])signIn(id);
  tick(day); // Last millisecond of Sunday.
  for(const id of ['buyer','seller','late'])signIn(id);
  enable('seller');
  assert.deepEqual(signIn('seller').catchUp,{days:[1,2],credits:600,packs:{},notes:2});
  tick(1);
  enable('buyer');
  const mondayAward=signIn('buyer');
  assert.equal(mondayAward.day,3);
  assert.equal(mondayAward.credits,1000);
  assert.equal(mondayAward.catchUp,null);
  assert.equal(signIn('buyer'),null);

  // Donate after Monday's regular reward, with a legacy account missing the paid mask.
  signIn('late');
  e.run("UPDATE players SET login_bonus_mask=NULL WHERE id='late'");
  enable('late');
  const catchUp=act('late','daily',{}).catchUp;
  assert.deepEqual(catchUp,{days:[3],credits:500,packs:{normal:1},notes:1});
  assert.equal(signIn('late'),null);
  assert.throws(()=>act('late','daily',{}),/already claimed/);
});

test("both sites request same-day catch-up only while a Donator bonus is outstanding",async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{hidden:false}});
  t.after(()=>original?Object.defineProperty(globalThis,'document',original):delete globalThis.document);
  const {checkLoginStreak}=await import('../public/weekly-streak.js');
  const state={now:Date.parse('2026-12-03T12:00:00+09:00'),me:{id:'buyer',daily:'2026-12-03',login_days:3,donator:false,login_bonus_mask:0}};
  let requests=0;
  const api=async(path,b)=>{
    assert.equal(path,'login-check-in');assert.equal(b.player,'buyer');
    requests++;
    return {...state.me,login_bonus_mask:7,balance:1000,earned:1000,reward:{catchUp:{days:[1,2,3]}}};
  };
  await checkLoginStreak(state,api);assert.equal(requests,0);
  state.me.donator=true;
  await checkLoginStreak(state,api);assert.equal(requests,1);
  assert.deepEqual(state.streakAward.catchUp.days,[1,2,3]);
  await checkLoginStreak(state,api);assert.equal(requests,1);
  // Saturday and Sunday's unpaid bits stay clear after Monday's award.
  state.now=Date.parse('2026-12-07T00:00:00+09:00');
  Object.assign(state.me,{daily:'2026-12-07',login_days:3,login_bonus_mask:4});
  await checkLoginStreak(state,api);assert.equal(requests,1);
});

test("opening the calendar refreshes a stale Donator status even after today's sign-in", async t => {
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
  const button={setAttribute(){},lastElementChild:{}};
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>button}});
  t.after(()=>previous?Object.defineProperty(globalThis,'document',previous):delete globalThis.document);
  const {installStreakCalendar}=await import('../public/weekly-streak.js');
  const state={now:Date.parse('2026-12-06T12:00:00+09:00'),me:{id:'368',login_days:1,donator:false}};
  let panel;
  installStreakCalendar({before(){}},()=>state,html=>{panel=html;},async(path,body)=>{
    assert.equal(path,'login-check-in');
    assert.equal(body.player,'368');
    return {donator:true,login_days:1,daily:'2026-12-06',login_bonus_mask:1,balance:600,earned:600,streakPacks:[],reward:null};
  },error=>{throw error;})();
  await button.onclick();
  assert.equal(state.me.donator,true);
  assert.match(panel,/>Active</);
  assert.match(panel,/600 credits/);
  assert.doesNotMatch(panel,/>Locked</);
});

test("upgrading on a new day reconciles older regular and doubled login receipts",()=>{
  const {e,tick}=fixture(),day=86400000;
  tick(Date.parse('2026-12-01T23:59:59+09:00')-e.now());
  const check=()=>e.economy.checkIn('buyer');
  check();
  tick(1000);
  e.run("UPDATE players SET donator_until=? WHERE id='buyer'",e.now()+day);
  // An existing paid Day 2 receipt from before catch-up was introduced.
  e.wallet('buyer',600,'Daily login',true);
  e.run("UPDATE players SET daily='2026-12-02',login_days=2,login_bonus_mask=NULL WHERE id='buyer'");
  tick(day);
  e.run("UPDATE players SET donator_until=? WHERE id='buyer'",e.now()+day);
  const award=check();
  assert.deepEqual(award.catchUp,{days:[1],credits:300,notes:1,packs:{}});
  assert.equal(award.packs,2);
  assert.equal(award.credits,1000);
  assert.equal(check(),null);
});

test("the owner's ongoing Donator perks apply without a Donator title", () => {
  const { e, tick } = fixture();
  e.host("players", { players: [{ id: "368", name: "arpia97" }] });
  e.run("UPDATE players SET is_admin=1 WHERE id='368'");
  tick(5 * 365 * 86400000);
  assert.equal(e.player("368").donator, true);
  assert.equal(e.player("368").donator_until, 0);
  const reward = e.economy.checkIn("368");
  assert.equal(reward.credits, 600);
  assert.equal(reward.notes, 1);
  assert.equal(e.player("buyer").donator, false);
  for (const id of ["368", "buyer"]) {
    e.run("UPDATE players SET donator_until=? WHERE id=?", e.now() + 86400000, id);
    assert.equal(e.profile(id, null, { preview: true }).donatorTitle, id === "buyer");
    assert.equal(e.quiz.titleSettings(id).donator, id === "buyer");
  }
  assert.equal(e.publicRoles()["368"], "Host");
});

test("Donator months enforce the minimum, deduplicate receipts and double earned credits and packs",()=>{
  const f=fixture(), e=f.e; f.tick(Math.max(0,Date.parse("2026-11-30T00:00:00+09:00")-e.now()));
  const grant=(receipt,cents=100,player="buyer")=>e.tx(()=>e.economy.recordDonatorMonth({player,receipt,cents}));
  assert.throws(()=>grant("low",99));
  const first=grant("one");
  assert.equal(grant("one").expires,first.expires);
  assert.throws(()=>grant("one",100,"seller"));
  assert.ok(grant("two",250).expires>first.expires);
  for(const credits of [600,600,1000]){
    const award=e.economy.checkIn("buyer");assert.equal(award.credits,credits);assert.equal(award.notes,1);
    assert.equal(e.economy.checkIn("buyer"),null);f.tick(86400000);
  }
  assert.equal(e.one("SELECT quantity FROM login_packs WHERE player='buyer' AND tier='normal'").quantity,2);
  f.tick(90*86400000);
  assert.equal(e.one("SELECT balance FROM songbook_notes WHERE player='buyer'").balance,3);
  assert.equal(e.player("buyer").donator,false);
  assert.equal(e.economy.checkIn("buyer").credits,300);
});
test("personal emoji names are scoped to the sender, with ten slots and expiry",async()=>{
  const f=fixture(),e=f.e;
  const image="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
  const request=(player,body,owner=player)=>donorEmojiRequest(e,{path:"chat-emojis",post:!!body,player,body,url:new URL("https://example.com/?player="+owner)});
  assert.throws(()=>request("buyer",{name:"mine",image}),/membership/);
  for(const player of ["buyer","seller"])e.tx(()=>e.economy.recordDonatorMonth({player,receipt:player,cents:100}));
  for(let i=0;i<10;i++)request("buyer",{name:"mine"+i,image});
  assert.throws(()=>request("buyer",{name:"mine10",image}),/10 emojis/);
  assert.throws(()=>request("buyer",{name:"fire",image}),/unused/);
  const theirs=await request("seller",null,"buyer").json();
  assert.equal(theirs.manage,false);assert.equal(theirs.items.length,10);
  request("seller",{remove:theirs.items[0].id});
  assert.equal((await request("buyer").json()).items.length,10);
  request("seller",{name:"mine0",image});
  request("buyer",{remove:theirs.items[0].id});
  request("buyer",{name:"new",image});
  f.tick(40*86400000);
  assert.equal((await request("buyer").json()).items.length,0);
});

test("ranking totals backfill once and follow adjustments, renames, reverts and deletions",t=>{
  const {e,db}=fixture();
  t.after(()=>db.close());
  db.exec("DROP TRIGGER gambling_total_insert; DROP TRIGGER gambling_total_delete; DROP TRIGGER gambling_total_update; DROP TABLE gambling_totals");
  db.exec(`INSERT INTO gambling_rounds(player,game,stake,payout,net,outcome,at) VALUES
    ('buyer','coin',100,140,40,'{}',1),('buyer','coin-reverted',100,7,-93,'{}',2),('buyer','coin',0,45,45,'{}',3)`);
  for(let i=0;i<2;i++)new Engine((sql,...args)=>db.prepare(sql).all(...args),e.tx.bind(e),()=>1);
  const scores=()=>e.economy.rankings("gambling_won").rows.map(r=>[r.id,r.value]);
  assert.deepEqual(scores(),[["buyer",40]]);
  e.run("UPDATE gambling_rounds SET player='seller',payout=145 WHERE at=1");
  assert.deepEqual(scores(),[["seller",45]]);
  e.run("UPDATE gambling_rounds SET game='coin-reverted' WHERE at=1");
  e.run("UPDATE gambling_rounds SET stake=1 WHERE at=3");
  assert.deepEqual(scores(),[["buyer",44]]);
  e.run("DELETE FROM gambling_rounds");
  assert.deepEqual(scores(),[]);
});
