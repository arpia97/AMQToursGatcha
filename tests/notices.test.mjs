import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../src/engine.js";
import { AliasSync } from "../src/aliases.js";
import { noticePanel, noticeCopy } from "../public/player-notices.js";
import { inboxPage } from "../src/inbox.js";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let now = Date.UTC(2026, 9, 28);
  const query = (s, ...a) => db.prepare(s).all(...a),
    tx = (fn) => {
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
  const e = new Engine(
    query,
    tx,
    () => now,
    () => 0,
  );
  e.host("players", {
    players: [
      { id: "p", name: "Seller" },
      { id: "q", name: "Bidder" },
      { id: "r", name: "Buyer" },
    ],
  });
  for (const id of ["p", "q", "r"])
    e.host("grant", {
      player: id,
      amount: 10000,
      reason: "other",
      note: "Test",
    });
  const cards = Array.from({ length: 10 }, (_, i) => ({
    id: "card-" + i,
    kind: i < 5 ? "character" : "seiyuu",
    name: "Card " + i,
    series: "Test",
    image: "https://example.com/card.png",
    source: "https://example.com/card",
  }));
  e.host("catalog", { cards });
  e.addCard("p", "card-0");
  e.run("UPDATE inventory SET level=3 WHERE player='p' AND card='card-0'");
  const act = (player, a, b, key = crypto.randomUUID()) =>
    e.mutate(player + ":" + a, key, b, () => e.action(player, a, b));
  return { e, act, query, tx, advance: (n) => (now += n) };
}
test("marketplace sale queues one private durable seller event, acknowledgment is repeatable and cannot access another player", (t) => {
  const { e, act, query, tx } = fixture(t);
  act("p", "list-card", {
    card: "card-0",
    variant: "card",
    venue: "shop",
    price: 700,
  });
  const id = e.one("SELECT id FROM market_listings").id;
  const before = e.player("p").balance;
  e.run("UPDATE players SET display_name='Buyer Alias' WHERE id='r'");
  act("r", "buy-listing", { listing: id }, "purchase");
  act("r", "buy-listing", { listing: id }, "purchase");
  const notices = e.state("p").notices;
  assert.equal(notices.length, 1);
  assert.equal(notices[0].kind, "market-sale");
  assert.equal(notices[0].credits, 700);
  assert.equal(notices[0].level, 3);
  assert.equal(noticeCopy(notices[0]).title, "Buyer Alias bought your card");
  assert.equal(inboxPage(e,"p",new URLSearchParams()).items[0].metadata.buyerName, "Buyer Alias");
  assert.equal(e.player("p").balance, before + 700);
  assert.deepEqual(e.gameState("p").notices, notices);
  assert.deepEqual(e.state("r").notices, []);
  assert.deepEqual(e.state(null).notices, []);
  const restarted = new Engine(query, tx);
  assert.deepEqual(restarted.gameState("p").notices, notices);
  assert.throws(
    () => act("r", "notice-seen", { ids: [notices[0].id] }),
    /not available/,
  );
  assert.equal(e.gameState("p").notices.length, 1);
  act("p", "notice-seen", { ids: [notices[0].id] }, "seen");
  act("p", "notice-seen", { ids: [notices[0].id] }, "seen");
  act("p", "notice-seen", { ids: [notices[0].id] });
  assert.deepEqual(e.state("p").notices, []);
  assert.equal(e.player("p").balance, before + 700);
});
test("outbid events return held credits once, own raises/failed bids stay silent, and normal auction wins retain their existing one-time reveal", (t) => {
  const { e, act, advance } = fixture(t);
  e.run(
    "INSERT INTO auctions(card,kind,starts,ends) VALUES('card-1','character',?,?)",
    e.now(),
    e.now() + 1000,
  );
  const id = e.one("SELECT max(id) id FROM auctions").id;
  act("q", "bid", { auction: id, amount: 100 });
  act("q", "bid", { auction: id, amount: 200 });
  assert.deepEqual(e.gameState("q").notices, []);
  assert.throws(() => act("r", "bid", { auction: id, amount: 100 }), /minimum/);
  assert.deepEqual(e.gameState("q").notices, []);
  act("r", "bid", { auction: id, amount: 300 }, "bid");
  act("r", "bid", { auction: id, amount: 300 }, "bid");
  const notice = e.gameState("q").notices[0];
  assert.equal(notice.kind, "outbid");
  assert.equal(notice.metadata.auctionSection, "community");
  e.run("UPDATE player_notices SET metadata='{}' WHERE id=?", notice.id);
  assert.equal(e.gameState("q").notices[0].metadata.auctionSection, "community");
  assert.equal(notice.credits, 200);
  assert.equal(e.player("q").balance, 10000);
  assert.equal(e.gameState("r").auctionWins.length, 0);
  advance(1001);
  e.ensureAuctions();
  assert.equal(
    e.gameState("r").auctionWins.filter((a) => a.id === id).length,
    1,
  );
  act("r", "auction-notice", { auction: id });
  assert.equal(e.gameState("r").auctionWins.length, 0);
  assert.equal(e.gameState("q").notices.length, 1);
});
test('user auction 10% raises, seller rejection and bounded live snapshots preserve escrow and refunded balances',t=>{
  const {e,act,advance}=fixture(t);
  act('p','list-card',{card:'card-0',variant:'card',venue:'auction',price:100,buyout:500,hours:1});
  const id=e.one('SELECT max(id) id FROM auctions').id;
  assert.throws(()=>act('p','bid',{auction:id,amount:500}),/own auction/);
  assert.throws(()=>act('p','buyout',{auction:id}),/own auction/);
  act('q','bid',{auction:id,amount:101});
  const held=e.player('q');
  assert.throws(()=>act('r','bid',{auction:id,amount:111}),/minimum bid is 112/);
  advance(1);act('r','bid',{auction:id,amount:112});
  assert.equal(e.gameState("q").notices[0].metadata.auctionSection, "user");
  const live=e.economy.notices.auctionState('q',id+','+id);
  assert.equal(live.player,'q');assert.equal(live.balance,10000);assert.equal(live.lots.length,1);
  assert.ok(live.wallet_revision>held.wallet_revision);
  assert.equal(live.wallet_revision,e.player('q').wallet_revision);
  assert.equal(live.lots[0].bid,112);assert.equal(live.lots[0].winner_name,'Buyer');
  assert.equal(e.player('r').balance,9888);
  assert.equal(e.economy.notices.auctionState('q','').lots.length,0);
  for(const invalid of ['0','1.5','oops',Array(65).fill('1').join(',')])assert.throws(()=>e.economy.notices.auctionState('q',invalid),/64 auction IDs/);
});

test("auction buyouts queue winner/seller/refund events atomically, with direct-reveal acknowledgment IDs and no duplicates", (t) => {
  const { e, act } = fixture(t);
  act("p", "list-card", {
    card: "card-0",
    variant: "card",
    venue: "auction",
    hours: 1,
    price: 100,
    buyout: 500,
  });
  const id = e.one("SELECT max(id) id FROM auctions").id;
  act("q", "bid", { auction: id, amount: 100 });
  const result = act("r", "buyout", { auction: id }, "buyout");
  act("r", "buyout", { auction: id }, "buyout");
  assert.equal(result.noticeIds.length, 1);
  assert.equal(e.gameState("r").notices[0].kind, "auction-buyout");
  assert.equal(e.gameState("r").notices[0].id, result.noticeIds[0]);
  assert.equal(e.gameState("p").notices[0].kind, "auction-sale");
  assert.equal(noticeCopy(e.gameState("p").notices[0]).title, "Buyer bought out your auction");
  assert.equal(e.gameState("q").notices[0].kind, "outbid");
  assert.equal(e.player("q").balance, 10000);
  assert.equal(e.gameState("r").auctionWins.length, 0);
  act("r", "notice-seen", { ids: result.noticeIds });
  assert.deepEqual(e.gameState("r").notices, []);
});
test("auction seller settlements are exactly-once across tick and claim, while unsold listings do not invent sale notices", (t) => {
  const { e, act, advance } = fixture(t);
  act("p", "list-card", {
    card: "card-0",
    variant: "card",
    venue: "auction",
    hours: 1,
    price: 100,
  });
  const id = e.one("SELECT max(id) id FROM auctions").id;
  act("q", "bid", { auction: id, amount: 300 });
  advance(3600001);
  e.ensureAuctions();
  e.ensureAuctions();
  act("q", "claim", { auction: id });
  assert.equal(e.state("p").notices.length, 1);
  assert.equal(e.state("p").notices[0].credits, 300);
  assert.equal(noticeCopy(e.state("p").notices[0]).title, "Bidder won your auction");
  e.run("UPDATE player_notices SET metadata='{}' WHERE kind='auction-sale'");
  assert.equal(inboxPage(e,"p",new URLSearchParams()).items[0].metadata.buyerName,"Bidder");
  assert.equal(e.state("p").notices[0].metadata.buyerName,"Bidder");
  e.addCard("p", "card-1");
  act("p", "list-card", {
    card: "card-1",
    variant: "card",
    venue: "auction",
    hours: 1,
    price: 100,
  });
  advance(3600001);
  e.ensureAuctions();
  assert.equal(e.state("p").notices.length, 1);
});
test("a rejected financial transaction rolls back its event records with wallets and escrow", (t) => {
  const { e, act } = fixture(t);
  act("p", "list-card", {
    card: "card-0",
    variant: "card",
    venue: "auction",
    hours: 1,
    price: 100,
    buyout: 500,
  });
  const id = e.one("SELECT max(id) id FROM auctions").id;
  act("q", "bid", { auction: id, amount: 100 });
  e.run("UPDATE players SET balance=1000000000000 WHERE id='p'");
  assert.throws(() => act("r", "buyout", { auction: id }), /Wallet/);
  assert.equal(e.player("r").balance, 10000);
  assert.equal(e.player("q").balance, 9900);
  for (const player of ["p", "q", "r"])
    assert.deepEqual(e.gameState(player).notices, []);
  assert.equal(e.one("SELECT winner FROM auctions WHERE id=?", id).winner, "q");
});
test("notice batches are bounded, old sales are not backfilled, and identity/reset scopes preserve or clear the right inbox", (t) => {
  const { e, act, query, tx } = fixture(t);
  for (let i = 0; i < 25; i++)
    e.tx(() =>
      e.economy.notices.add("p", "event:" + i, "market-sale", "card-0", 1, 100),
    );
  assert.equal(e.gameState("p").notices.length, 20);
  const ids = e.gameState("p").notices.map((n) => n.id);
  act("p", "notice-seen", { ids });
  assert.equal(e.gameState("p").notices.length, 5);
  assert.throws(() => act("p", "notice-seen", { ids: [] }), /between/);
  assert.throws(
    () => act("p", "notice-seen", { ids: [ids[0], ids[0]] }),
    /between/,
  );
  e.tx(() => new AliasSync(e).renamePlayer("p", "canonical"));
  assert.equal(e.gameState("canonical").notices.length, 5);
  e.tx(() =>
    e.host("reset-player", {
      player: "canonical",
      confirmation: "RESET PLAYER canonical",
    }),
  );
  assert.deepEqual(e.gameState("canonical").notices, []);
  const restarted = new Engine(query, tx);
  assert.deepEqual(restarted.gameState("canonical").notices, []);
  e.tx(() =>
    e.economy.notices.add("q", "other-event", "outbid", "card-0", 1, 200),
  );
  e.tx(() =>
    e.host("reset-all", {
      deleteRegistry: false,
      confirmation: "RESET ALL GAME DATA",
    }),
  );
  assert.deepEqual(e.gameState("q").notices, []);
});
test("no-event visits render no popup, and event copy clearly distinguishes received credits, refunds and buyouts", () => {
  const options = {
    escape: (s) => String(s ?? "").replaceAll("<", "&lt;"),
    number: String,
    cardBy: () => ({ name: "<Name>", rarity: "S" }),
    image: () => '<img alt="card">',
    rarityClass: () => "s",
  };
  assert.equal(noticePanel([], options), "");
  const html = noticePanel(
    [{ kind: "market-sale", card: "x", level: 3, credits: 500 }],
    options,
  );
  assert.match(html, /Your Marketplace Card Sold/);
  assert.match(html, /&lt;Name>/);
  assert.match(html, /Lv. 3/);
  assert.equal(noticeCopy({ kind: "outbid" }).credit, "Refunded");
  assert.equal(noticeCopy({ kind: "auction-buyout" }).sign, "−");
  const songOptions = {...options, cardBy: () => assert.fail("Songs use their own artwork")};
  const song = {card:"song-listing:example",level:1,metadata:{songName:"Yokubou",songMal:22}};
  const sale = noticePanel([{...song,kind:"market-sale",credits:200}],songOptions);
  assert.match(sale,/data-mal="22"/);
  assert.match(sale,/data-flow="received"/);
  assert.doesNotMatch(sale,/enhancement-badge|Lv\. 1/);
  const offer = noticePanel([{...song,kind:"trade-request",credits:0,
    metadata:{songName:"Yokubou",name:"Collector",count:3,songCount:2}}],songOptions);
  assert.match(offer,/Collector offered 1 card and 2 songs/);
  assert.doesNotMatch(offer,/update-amount/);
  const quizHtml = noticePanel(
    [
      {
        kind: "quiz-leader-beaten",
        card: "",
        level: 1,
        credits: 0,
        metadata: {
          quiz: "op-quiz",
          quizName: "<Opening Quiz>",
          cover: "",
          byId: "r",
          byName: "<Rival>",
          score: 20,
          durationMs: 41250,
          previousScore: 19,
          previousDurationMs: 45000,
        },
      },
    ],
    options,
  );
  assert.match(quizHtml, /Your Quiz Updates/);
  assert.match(quizHtml, /Your #1 Quiz Score Was Beaten/);
  assert.match(quizHtml, /&lt;Opening Quiz>/);
  assert.match(
    quizHtml,
    /&lt;Rival> took #1 with 20 \/ 20 \(0:41\.250\), beating your #1 score of 19 \/ 20 \(0:45\.000\)\./,
  );
  assert.match(
    quizHtml,
    /href="\/play\/quiz\?quiz=op-quiz">View Quiz Leaderboard →/,
  );
});

test("shop and auction notices open the venue, card type and trade sub-tab across sites", async () => {
  const { marketNoticeHref, applyMarketNotice } = await import("../public/market-notice-link.js");
  const card = {id:"actor",name:"An Actor & Singer",kind:"seiyuu"};
  for (const [kind,metadata,page,section,view] of [
    ["flash-open",{},"shop","buy"], ["wish-shop",{venue:"Community shop"},"shop","buy"],
    ["wish-shop",{seller:"Collector"},"shop","market"], ["market-sale",{},"shop","listings"],
    ["wish-trade",{},"shop","trades","browse"], ["trade-request",{},"shop","trades","listings"],
    ["community-auction",{},"auctions","community"], ["wish-auction",{seller:null},"auctions","community"],
    ["wish-auction",{seller:"Collector"},"auctions","user"], ["outbid",{auctionSection:"user"},"auctions","user"],
    ["auction-sale",{},"auctions","user"], ["auction-buyout",{},"auctions","user"],
  ]) {
    const row = {kind,metadata,card:kind==="flash-open"?null:card.id};
    for (const route of [p => "/gacha/"+p, p => "/?demo=1#"+p]) {
      const url = new URL(marketNoticeHref(row, row.card ? card : null, route), "https://amqtours.app");
      assert.equal(url.hash.slice(1) || url.pathname.split("/").pop(), page);
      const ui = {};
      const selection = applyMarketNotice(page, url.searchParams, ui);
      assert.equal(selection.kind, row.card ? "seiyuu" : "both");
      assert.equal(ui.shopSection || selection.auctionSection, section);
      assert.equal(ui.tradeView, view);
      if (section==="market") assert.equal(ui.marketQuery, card.name);
      if (view) assert.equal(ui.tradeQuery, card.name);
    }
  }
});

test("quiz notifications link to the specific quiz in Play", async () => {
  const {createInbox} = await import("../public/inbox-ui.js");
  const inbox = createInbox({escape:String,cardBy:()=>null,routeHref:route=>"/gacha/"+route});
  const row={id:1,created:0,kind:"quiz-new",metadata:{quiz:"openings & endings",quizName:"Openings and Endings"}};
  assert.match(inbox.detail(1,[row]),/href="\/play\/quiz\?quiz=openings\+%26\+endings"/);
  assert.match(inbox.detail(1,[{...row,metadata:{}}]),/href="\/play\/quiz"/);
});

test("Pick’em details link to the match and ambiguous legacy rewards open the directory", async () => {
  const {createInbox} = await import("../public/inbox-ui.js");
  const inbox = createInbox({escape:String,cardBy:()=>null,routeHref:route=>"/gacha/"+route});
  const row = {id:1,created:0,kind:"credit-reward",credits:1500};
  const popup = metadata => inbox.detail(1,[{...row,metadata}]);
  assert.match(popup({reason:"Pick’em: usual 15s",title:"usual 15s",pickem:18}), /href="\/gacha\/pickems\/18">View results/);
  assert.match(popup({reason:"Pick’em participation: usual 15s"}), /href="\/gacha\/pickems">Browse Pick’ems/);
  assert.match(popup({reason:"Quiz reward"}), /href="\/gacha\/profile"/);
});

test("inbox uses account preferences, delivers once per opening, and scopes read receipts to the recipient", async t => {
  const { e } = fixture(t);
  const { dismissInbox, inboxPage, installInbox, readInbox, saveNoticePreferences } = await import("../src/inbox.js");
  e.run("UPDATE players SET password='local-test'");
  const page = (id, opts={}) => inboxPage(e,id,new URLSearchParams(opts));
  const kind = (id,k) => page(id).items.filter(r=>r.kind===k);
  const now=e.now();
  saveNoticePreferences(e,"r",{"flash-open":false,"credit-reward":false});
  e.run("INSERT INTO card_wishlist(player,card,created) VALUES('q','card-0',?)",now);
  for(const card of ["card-0","card-1"])
    e.run("INSERT INTO weekly_shop(card,kind,price,starts,ends) VALUES(?,'character',100,?,?)",card,now,now+10800000);
  assert.equal(kind("q","flash-open").length,1);
  assert.equal(kind("r","flash-open").length,0);
  assert.equal(kind("q","wish-shop").length,1);
  assert.equal(kind("p","wish-shop").length,0);
  const initial=kind("r","credit-reward").length;
  e.wallet("r",100,"Tour participation",true);
  assert.equal(kind("r","credit-reward").length,initial);
  e.friends.set("q",{player:"p",added:true});
  e.friends.set("q",{player:"p",added:true});
  assert.equal(kind("p","friend-add").length,1);
  const before=page("p").latest;
  readInbox(e,"q",{id:before});
  assert.equal(kind("p","friend-add")[0].inbox_read,0);
  e.wallet("p",200,"Tour participation",true);
  readInbox(e,"p",{id:before,all:true});
  const fresh=page("p",{unread:"1",group:"social"});
  assert.equal(fresh.unread,1);
  assert.equal(fresh.items[0].metadata.reason,"Tour participation");
  assert.equal(e.economy.notices.pending("p").length,0);

  // Upgrade an inbox that already contains read and unread notices.
  e.run("DROP INDEX inbox_history");
  e.run("DROP INDEX inbox_unread");
  e.run("ALTER TABLE player_notices DROP COLUMN inbox_dismissed");
  e.run("DELETE FROM settings WHERE key='inbox_schema_v2'");
  installInbox(e);
  installInbox(e);
  const single=kind("p","friend-add")[0];
  assert.equal(single.inbox_read,1);
  dismissInbox(e,"q",{id:single.id});
  assert.equal(kind("p","friend-add").length,1);
  dismissInbox(e,"p",{id:fresh.latest});
  assert.equal(page("p").unread,1);
  dismissInbox(e,"p",{id:single.id});
  dismissInbox(e,"p",{id:single.id});
  assert.equal(kind("p","friend-add").length,0);
  assert.equal(e.one("SELECT inbox_dismissed FROM player_notices WHERE id=?",single.id).inbox_dismissed,1);

  for(let i=0;i<44;i++) e.wallet("p",1,"Fixture reward",true);
  const latest=page("p").latest;
  assert.equal(page("p").more,true);
  readInbox(e,"p",{id:latest,all:true});
  e.wallet("p",1,"New reward",true);
  dismissInbox(e,"p",{id:latest,all:true});
  const remaining=page("p");
  assert.equal(remaining.more,false);
  assert.equal(remaining.unread,1);
  assert.deepEqual(remaining.items.map(row=>row.metadata.reason),["New reward"]);
});
