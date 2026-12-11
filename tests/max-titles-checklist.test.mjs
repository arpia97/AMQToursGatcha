import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../src/engine.js";
import { AliasSync } from "../src/aliases.js";
import { enhancementTarget, batchSaleQuote } from '../public/card-management.js';
import { listingModalHTML } from '../public/listing-form.js';
import { cardTitleName } from "../src/card-titles.js";
import { ENHANCEMENT_REVISION } from "../public/card-values.js";
import { titleBadges, titleSettingsPanel } from "../public/title-ui.js";
import { createTitleOrderEditor, titleOrderKey } from "../public/title-order.js";
import { animeChecklist } from "../public/anime-checklist-ui.js";
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const make = () =>
    new Engine(
      (s, ...a) => db.prepare(s).all(...a),
      (fn) => {
        db.exec("BEGIN");
        try {
          const r = fn();
          db.exec("COMMIT");
          return r;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
      () => 1794000000000,
      () => 0,
    );
  const e = make();
  e.host("players", {
    players: [
      { id: "p", name: "Player" },
      { id: "q", name: "Other" },
    ],
  });
  e.host("catalog", {
    cards: Array.from({ length: 30 }, (_, i) => ({
      id: "community-" + String(i).padStart(2, "0"),
      kind: "character",
      name: i === 0 ? "Miyafuji, Yoshika" : "Character " + i,
      series: "Anime",
      series_english: "English Anime",
      fixedRarity: i === 0 ? "AG" : "SSS",
    })),
  });
  const act = (a, b, key = crypto.randomUUID()) =>
    e.mutate("p:" + a, key, b, () => e.action("p", a, b));
  return { db, e, make, act };
}
test('premium quiz titles derive from saved perfect-score times and preserve title identity and equipment',t=>{
  const {e,make,act}=fixture(t);
  const cases=[['fast',59999,20,true],['artist-fast',59999,20,true],['minute',60000,20,false],['slow',60001,20,false],['untimed',null,20,false],['invalid',-1,20,false],['partial',20000,19,false]];
  for(const [id,time,best]of cases){e.run('INSERT INTO quizzes(id,name,cover,title,published,source,updated) VALUES(?,?,\'\',?,1,\'\',1)',id,id,id);
    e.run('INSERT INTO quiz_progress(player,quiz,best,at,best_duration_ms) VALUES(\'p\',?,?,1,?)',id,best,time);}
  e.run("UPDATE quizzes SET category='composers' WHERE id='fast'");
  e.run("UPDATE quizzes SET category='franchise' WHERE id='minute'");
  const before=e.player('p'),titles=e.quiz.titleOptions('p');
  for(const [id,,best,premium]of cases){const t=titles.find(t=>t.quiz===id);if(best===20)assert.equal(t.premium,premium,id);else assert.equal(t,undefined);}
  assert.equal(make().quiz.titles('p').find(t=>t.quiz==='fast').durationMs,59999);
  const html=titleBadges({titles:e.quiz.titles('p')},escape);assert.equal((html.match(/quiz-premium-title/g)||[]).length,2);assert.match(html,/Under 1 Minute/);assert.match(html,/quiz-title-composers quiz-premium-title/);assert.match(html,/quiz-title-franchise/);assert.equal(titles.find(t=>t.quiz==='minute').category,'franchise');
  assert.match(titleSettingsPanel(e.quiz.titleSettings('p'),escape),/20 \/ 20 · Under 1 Minute/);
  act('equip-titles',{quizzes:titles.filter(t=>!t.premium).map(t=>t.quiz),awards:[]});
  assert.equal(e.quiz.titleOptions('p').find(t=>t.quiz==='fast').equipped,false);assert.doesNotMatch(titleBadges({titles:e.quiz.titles('p')},escape),/quiz-premium-title/);
  assert.equal(e.player('p').balance,before.balance);assert.equal(e.player('p').earned,before.earned);
  const artist=titles.find(t=>t.quiz==='artist-fast');assert.equal(artist.durationMs,59999);
  assert.match(titleBadges({titles:[artist]},escape),/quiz-title-singers quiz-premium-title/);
  assert.match(titleSettingsPanel({titles:[artist]},escape),/Under 1 Minute/);
});

test("MAX enhancement awards a rarity title atomically, once, and keeps it after the card leaves", (t) => {
  const { e, act, make } = fixture(t);
  e.addCard("p", "community-00");
  e.run("UPDATE inventory SET level=4,copies=10 WHERE player='p'");
  act("enhance", {
    card: "community-00",
    expectedLevel: 4,
    enhancementRevision: ENHANCEMENT_REVISION,
  });
  const body = {
    card: "community-00",
    expectedLevel: 5,
    enhancementRevision: ENHANCEMENT_REVISION,
  };
  const result = act("enhance", body, "max-once");
  assert.match(result.message, /Yoshika Miyafuji/);
  assert.deepEqual(act("enhance", body, "max-once"), result);
  assert.equal(e.one("SELECT count(*) AS n FROM card_title_awards").n, 1);
  assert.equal(e.quiz.titles("p").length,1);
  assert.equal(e.quiz.titles("p")[0].rarity, "AG");
  assert.equal(e.quiz.titles("p")[0].title, "Yoshika Miyafuji");
  assert.equal(
    e.one("SELECT copies FROM inventory WHERE player='p'").copies,
    1,
  );
  e.run("DELETE FROM inventory WHERE player='p'");
  assert.equal(make().quiz.titles("p")[0].title, "Yoshika Miyafuji");
  assert.equal(e.quiz.titles("q").length, 0);
  assert.equal(cardTitleName("Iwami, Manaka"), "Manaka Iwami");
  assert.equal(cardTitleName("No Comma"), "No Comma");
  assert.equal(cardTitleName(" Last, First,  "), "First Last");
});
test('a second copy reaches MAX in inventory while the original stays equipped and retains its artwork', t => {
  const {e,act,make} = fixture(t);
  const card = 'community-00';
  const enhance = (level,copy,key) => act('enhance',{card,expectedLevel:level,enhancementRevision:ENHANCEMENT_REVISION,...(copy ? {copy} : {})},key);
  e.addCard('p',card,16);
  for(let level=1;level<6;level++) enhance(level);
  const originalTitle = e.cardTitles.options('p')[0];
  e.quiz.equipTitles('p',{quizzes:[],awards:[originalTitle.award]});
  e.run('UPDATE players SET avatar_card=? WHERE id=?',card,'p');
  e.run('INSERT INTO player_portraits VALUES(?,?,?)','p',card,'original-image');
  e.addCard('p',card);
  assert.throws(()=>enhance(1,'new'), /spare/);
  e.addCard('p',card,15);
  const start = enhance(1,'new','start-spare');
  assert.deepEqual(enhance(1,'new','start-spare'),start);
  assert.throws(()=>enhance(1,'new'), /current copy/);
  for(let level=2;level<6;level++) {
    const item = e.state('p').inventory.find(i=>i.card===card);
    assert.equal(item.level,6);
    assert.equal(enhancementTarget(item).copy,start.copy);
    assert.equal(enhancementTarget(item).level,level);
    enhance(level,start.copy);
  }
  const item = make().state('p').inventory.find(i=>i.card===card);
  assert.equal(item.level,6);
  assert.equal(item.copies,1);
  assert.deepEqual(item.enhancedCopies,[{id:start.copy,level:6}]);
  assert.equal(e.player('p').avatar_card,card);
  assert.equal(item.unlockedImages,1);
  assert.deepEqual(e.cardTitles.options('p'),[{...originalTitle,equipped:true}]);
  assert.equal(e.one('SELECT count(*) AS n FROM card_title_awards').n,1);
  const lookup = id=>e.catalogStore.card(id);
  assert.equal(batchSaleQuote([item],lookup,{kind:'both',mode:'extras'}).count,0);
  assert.equal(batchSaleQuote([item],lookup,{kind:'both',mode:'all'}).count,2);
  assert.match(listingModalHTML({card:lookup(card),item}),/Copy 2 · MAX/);
  act('list-card',{card,variant:start.copy,venue:'shop',price:100});
  const listing = e.one('SELECT * FROM market_listings WHERE seller=?','p');
  assert.equal(listing.level,6);
  act('cancel-listing',{venue:'shop',listing:listing.id});
  assert.equal(e.state('p').inventory[0].enhancedCopies[0].level,6);
  e.economy.take('p',card,'card');
  assert.equal(e.state('p').inventory[0].level,6);
  assert.equal(e.state('p').inventory[0].unlockedImages,0);
});

test("MAX listing picker compares copies and escrows the chosen artwork and wear", t => {
  const {e,act}=fixture(t);
  const card="community-00";
  for (const owner of ["p","q"]) {
    e.addCard(owner,card);
    e.run("UPDATE inventory SET level=6 WHERE player=? AND card=?",owner,card);
  }
  e.run("INSERT INTO player_portraits VALUES(?,?,?)","p",card,"primary-art");
  const artwork=JSON.stringify({images:["other-art"],selected:"other-art",wear:{debt:40,at:e.now()}});
  const id="copy:test-max";
  e.run("INSERT INTO enhanced_copies(player,card,id,level,spent,artwork) VALUES(?,?,?,?,?,?)","p",card,id,6,15,artwork);
  const item=e.state("p").inventory.find(row=>row.card===card);
  assert.equal(item.enhancedCopies[0].portrait,"other-art");
  assert.equal(item.enhancedCopies[0].unlockedImages,1);
  assert.ok(item.enhancedCopies[0].mineStatus);
  for (const venue of ["shop","auction","trade","store"]) {
    const form=listingModalHTML({card:e.catalogStore.card(card),item,venue});
    assert.equal((form.match(/type="radio"/g)||[]).length,2);
    assert.doesNotMatch(form,/ checked/);
    assert.match(form,/Copy 1 · MAX/);
    assert.match(form,/other-art/);
    assert.match(form,new RegExp(item.enhancedCopies[0].mineStatus));
  }
  act("list-card",{venue:"shop",card,variant:id,price:1});
  const listing=e.one("SELECT * FROM market_listings WHERE seller='p'");
  assert.equal(JSON.parse(listing.artwork).selected,"other-art");
  assert.equal(JSON.parse(listing.artwork).wear.debt,40);
  assert.throws(()=>act("trade-list",{card,variant:"card",expectedLevel:6,expectedCompanion:id}),/no longer/);
  assert.equal(e.state("p").inventory[0].unlockedImages,1);
  e.wallet("q",1,"test");
  e.action("q","buy-listing",{listing:listing.id});
  const buyer=e.state("q").inventory.find(row=>row.card===card);
  assert.equal(buyer.level,6);
  assert.equal(buyer.copies,1);
  assert.equal(buyer.enhancedCopies[0].portrait,"other-art");
  assert.equal(buyer.enhancedCopies[0].mineStatus,item.enhancedCopies[0].mineStatus);
  const second = buyer.enhancedCopies[0].id;
  const primaryListing = {card, variant:"card", expectedCompanion:second, expectedLevel:6};
  e.action("q","trade-list",primaryListing);
  const promoted = e.state("q").inventory.find(row=>row.card===card);
  assert.equal(promoted.portrait,"other-art");
  assert.equal(promoted.mineStatus,item.enhancedCopies[0].mineStatus);
  assert.throws(()=>e.action("q","trade-list",primaryListing),/no longer/);
  const trade = e.one("SELECT id FROM trade_listings WHERE seller='q'");
  e.action("q","trade-cancel",{listing:trade.id});
  assert.equal(e.state("q").inventory[0].enhancedCopies.length,1);
  // Older listings can contain a MAX card without a separate-copy flag.
  e.economy.acquire("q",card,6);
  assert.equal(e.state("q").inventory[0].enhancedCopies.length,2);
});

test("failed enhancement cannot award a title or consume copies", (t) => {
  const { e, act } = fixture(t);
  e.addCard("p", "community-00");
  e.run("UPDATE inventory SET level=5,copies=5 WHERE player='p'");
  assert.throws(
    () =>
      act("enhance", {
        card: "community-00",
        expectedLevel: 5,
        enhancementRevision: ENHANCEMENT_REVISION,
      }),
    /5 extra/,
  );
  assert.equal(e.cardTitles.options("p").length, 0);
  assert.equal(
    e.one("SELECT copies FROM inventory WHERE player='p'").copies,
    5,
  );
});
test("MAX catch-up includes held/escrowed cards once and gameplay reset clears awards permanently", (t) => {
  const { e, make } = fixture(t);
  for (let i = 0; i < 5; i++) e.addCard("p", "community-0" + i);
  e.run("UPDATE inventory SET level=6 WHERE player='p'");
  e.action("p", "list-card", {
    card: "community-01",
    variant: "card",
    venue: "shop",
    price: 100,
  });
  e.action("p", "list-card", {
    card: "community-02",
    variant: "card",
    venue: "auction",
    price: 100,
    days: 1,
  });
  e.economy.trades.action("p", "trade-list", {
    card: "community-03",
    variant: "card",
    expectedLevel: 6,
  });
  e.addCard("q", "community-29");
  const listing = e.economy.trades.action("q", "trade-list", {
    card: "community-29",
    variant: "card",
    expectedLevel: 1,
  }).listing;
  e.economy.trades.action("p", "trade-offer", {
    listing,
    cards: [{ card: "community-04", variant: "card", expectedLevel: 6 }],
  });
  // The new feature catches up only once; reconstruct the pre-feature marker state locally.
  e.run("DELETE FROM catalog_meta WHERE key='max-card-titles-v1'");
  const restored = make();
  assert.equal(restored.cardTitles.options("p").length, 5);
  assert.equal(make().cardTitles.options("p").length, 5);
  restored.tx(() =>
    restored.host("reset-player", {
      player: "p",
      confirmation: "RESET PLAYER p",
    }),
  );
  assert.equal(make().cardTitles.options("p").length, 0);
  assert.ok(e.catalogStore.card("community-00"));
});
test("title default repair restores affected awards and respects players' saved choices",t=>{
  const {e,act,make}=fixture(t);
  const affected=Date.parse('2026-11-30T00:00:00Z');
  const addQuiz=(id,at)=> {
    e.run("INSERT INTO quizzes(id,name,cover,title,published,source,updated) VALUES(?,?,'',?,1,'',?)",id,id,id,at);
    e.run("INSERT INTO quiz_progress(player,quiz,best,at,best_at) VALUES('p',?,20,?,?)",id,at,at);
  };
  e.cardTitles.insert("p","community-00","Saved MAX","AG",affected,1,"saved-max");
  addQuiz("saved-quiz",affected);
  act("equip-titles",{quizzes:[],awards:[]});
  e.run("UPDATE receipts SET at=? WHERE scope='p:equip-titles'",affected+100);
  // A faster later best must not overwrite a saved choice for this quiz.
  e.run("UPDATE quiz_progress SET best_at=? WHERE player='p' AND quiz='saved-quiz'",affected+200);
  e.cardTitles.insert("p","community-01","Automatic MAX","SSS",affected+200,1,"auto-max");
  e.cardTitles.insert("p","community-02","Older hidden MAX","SSS",affected-7*86400000,1,"old-max");
  addQuiz("automatic-quiz",affected+200);
  e.run("INSERT INTO profile_title_preferences VALUES('p','automatic-quiz',1)");
  e.run("INSERT INTO anime_completion_titles VALUES('p','series','Anime Award')");
  e.run("INSERT INTO anime_completion_titles VALUES('p','featured','Featured Anime')");
  e.run("INSERT INTO profile_title_preferences VALUES('p','anime-collection:featured',0)");
  e.run("DELETE FROM catalog_meta WHERE key='earned-title-visibility-defaults-v1'");
  const updated=make(),options=updated.quiz.titleOptions("p");
  const states=Object.fromEntries(options.map(title=>[titleOrderKey(title),title.equipped]));
  assert.deepEqual(states,{
    "quiz:saved-quiz":false,
    "quiz:automatic-quiz":true,
    "quiz:anime-collection:series":false,
    "quiz:anime-collection:featured":true,
    "award:saved-max":false,
    "award:auto-max":true,
    "award:old-max":false,
  });
  assert.ok(updated.cardTitles.award("p","community-03"));
  assert.equal(updated.cardTitles.options("p").find(t=>t.card==="community-03").equipped,true);
  updated.run("UPDATE card_title_awards SET hidden=1 WHERE award='auto-max'");
  assert.equal(make().cardTitles.options("p").find(t=>t.award==="auto-max").equipped,false);
});

test("My Titles can show turned-off titles and reorder visible titles without forgetting hidden choices",()=>{
  const titles=[
    {quiz:"active",title:"Active quiz",equipped:true},
    {quiz:"anime-collection:quiet",category:"anime-collection",title:"Quiet Anime",equipped:false},
    {award:"max",card:"card",source:"card",title:"MAX card",equipped:true},
  ];
  let showTurnedOff=false;
  const editor=createTitleOrderEditor({include:title=>showTurnedOff||title.equipped});
  editor.open({player:"p",orderRevision:1,titles},"p");
  assert.match(titleSettingsPanel(editor.data(),escape),/Show Turned-Off Titles/);
  assert.doesNotMatch(titleSettingsPanel(editor.data(),escape),/Quiet Anime/);
  assert.equal(editor.move("award:max",0),true);
  assert.deepEqual(editor.cards(),["award:max","quiz:active"]);
  assert.deepEqual(editor.payload("p").order,["award:max","quiz:anime-collection:quiet","quiz:active"]);
  showTurnedOff=true;
  const withHidden=titleSettingsPanel(editor.data(),escape,"Anime Collection",showTurnedOff);
  assert.match(withHidden,/Hide Turned-Off Titles/);
  assert.match(withHidden,/Quiet Anime/);
  assert.doesNotMatch(withHidden,/data-title-choice="award:max"/);
  editor.setEquipped("quiz:anime-collection:quiet",true);
  assert.deepEqual(editor.payload("p").quizzes,["anime-collection:quiet","active"]);
});

test("card title equipment is independent of quiz titles, host titles and alias migrations", (t) => {
  const { e, act, make } = fixture(t);
  e.cardTitles.award("p", "community-00");
  e.run(
    "INSERT INTO quizzes(id,name,cover,title,published,source,updated) VALUES('quiz','Quiz','','Listener',1,'',1)",
  );
  e.run(
    "INSERT INTO quiz_progress(player,quiz,best,at) VALUES('p','quiz',20,1)",
  );
  act("equip-titles", { quizzes: ["quiz"], cards: [] });
  assert.deepEqual(e.quiz.titles("p"), [{ quiz: "quiz", title: "Listener",category:"singers",premium:false,durationMs:null }]);
  assert.equal(make().cardTitles.options("p")[0].equipped, false);
  assert.throws(
    () => act("equip-titles", { quizzes: ["quiz"], cards: ["community-01"] }),
    /earned/,
  );
  act("equip-titles", { quizzes: [], cards: ["community-00"] });
  const html = titleBadges(
    { role: "Host", titles: e.quiz.titles("p") },
    escape,
  );
  assert.ok(html.indexOf("Host") < html.indexOf("Yoshika Miyafuji"));
  assert.match(html, /card-earned-title tier-ag/);
  const settings = titleSettingsPanel(e.quiz.titleSettings("p"), escape);
  assert.match(settings, /name="award"/);
  assert.match(settings, /MAX Character Card/);
  assert.doesNotMatch(settings, /MAX Card · AG/);
  e.quiz.resetScores({
    quiz: "quiz",
    confirmation: "RESET QUIZ SCORES AND TITLES",
  });
  assert.equal(e.quiz.titles("p").length, 1);
  e.tx(() => new AliasSync(e).renamePlayer("p", "12345"));
  assert.equal(e.quiz.titles("12345")[0].title, "Yoshika Miyafuji");
  assert.equal(e.cardTitles.options("p").length, 0);
});
test("anime checklists paginate primary-series cards with unique escrow ownership and independent wishlists", (t) => {
  const { e, act } = fixture(t);
  for (let i = 0; i < 4; i++) e.addCard("p", "community-0" + i);
  e.action("p", "list-card", {
    card: "community-01",
    variant: "card",
    venue: "shop",
    price: 100,
  });
  e.action("p", "list-card", {
    card: "community-02",
    variant: "card",
    venue: "auction",
    price: 100,
    days: 1,
  });
  e.economy.trades.action("p", "trade-list", {
    card: "community-03",
    variant: "card",
    expectedLevel: 1,
  });
  const first = e.economy.anime.checklist("p", "anime"),
    last = e.economy.anime.checklist("p", "anime", 2);
  assert.equal(first.total, 30);
  assert.equal(first.owned, 4);
  assert.equal(first.cards.length, 24);
  assert.equal(first.hasMore, true);
  assert.equal(last.cards.length, 6);
  assert.equal(last.hasMore, false);
  assert.equal(
    new Set([...first.cards, ...last.cards].map((c) => c.id)).size,
    30,
  );
  assert.equal(first.cards.filter((c) => c.owned).length, 4);
  assert.equal(e.economy.anime.checklist("q", "anime").owned, 0);
  act("wishlist", { card: "community-29", wanted: true });
  assert.ok(e.economy.wishlist.read("p").includes("community-29"));
  assert.equal(e.economy.wishlist.read("q").length, 0);
  const html = animeChecklist(last, {
    escape,
    cardHTML: (c) => "<article>" + escape(c.name) + "</article>",
    wishlist: e.economy.wishlist.read("p"),
    titleMode: "english",
  });
  assert.match(html, /English Anime/);
  assert.match(html, /is-missing/);
  assert.match(html, /data-action="wishlist-toggle" data-id="[^"]+" aria-pressed="true"/);
  assert.throws(
    () => e.economy.anime.checklist("p", "absent"),
    /not in the catalogue/,
  );
  assert.throws(
    () => e.economy.anime.checklist("p", "anime", 0),
    /whole number/,
  );
});

test("repeat MAX enhancements award one title per card, retries stay safe, and matching quiz names remain independent", (t) => {
  const { e, act, make } = fixture(t);
  const card = "community-actor";
  e.host("catalog", {
    cards: [
      { id: card, kind: "seiyuu", name: "Touyama, Nao", fixedRarity: "Ubers" },
    ],
  });
  function max(key) {
    e.addCard("p", card, 16);
    for (let level = 1; level < 6; level++) {
      const b = {
        card,
        expectedLevel: level,
        enhancementRevision: ENHANCEMENT_REVISION,
      };
      const result = act("enhance", b, key + "-" + level);
      assert.deepEqual(act("enhance", b, key + "-" + level), result);
    }
  }
  max("first");
  e.action("p", "list-card", {
    card,
    variant: "card",
    venue: "shop",
    price: 100,
  });
  max("second");
  const awards = e.cardTitles.options("p");
  assert.equal(awards.length, 1);
  assert.equal(e.one("SELECT count(*) AS n FROM card_title_awards WHERE player='p'").n,1);
  assert.ok(
    awards.every(
      (a) =>
        a.title === "Nao Touyama" &&
        a.rarity === "Ubers" &&
        a.kind === "seiyuu",
    ),
  );
  e.run(
    "INSERT INTO quizzes(id,name,cover,title,published,source,updated) VALUES('same','Nao Touyama','','Nao Touyama',1,'',1)",
  );
  e.run(
    "INSERT INTO quiz_progress(player,quiz,best,at) VALUES('p','same',20,1)",
  );
  act("equip-titles", { quizzes: ["same"], awards: [awards[0].award] });
  let shown = e.quiz.titles("p");
  assert.equal(shown.length, 2);
  assert.equal(shown.filter((t) => t.source === "card").length, 1);
  assert.ok(shown.every((t) => t.title === "Nao Touyama"));
  const html = titleBadges({ role: "Host", titles: shown }, escape);
  assert.match(html, /quiz-earned-title/);
  assert.match(html, /card-earned-title tier-ubers/);
  assert.equal((html.match(/>Nao Touyama<\/span>/g) || []).length, 2);
  const panel = titleSettingsPanel(e.quiz.titleSettings("p"), escape);
  assert.doesNotMatch(panel, /Award [12] of 2/);
  assert.doesNotMatch(panel, />Ubers<|>QUIZ<|♫|♬|✧/);
  assert.throws(
    () => act("equip-titles", { quizzes: [], awards: ["foreign"] }),
    /earned/,
  );
  // Old clients preserve visibility when omitting cards, or select the card ID.
  act("equip-titles", { quizzes: [] });
  assert.equal(e.quiz.titles("p").length, 1);
  act("equip-titles", { quizzes: [], cards: [card] });
  assert.equal(e.quiz.titles("p").length, 1);
  const restarted = make();
  assert.equal(restarted.cardTitles.options("p").length, 1);
  assert.equal(restarted.quiz.titles("p").length, 1);
  e.host("catalog", {
    cards: [
      { id: card, kind: "seiyuu", name: "Touyama, Nao", fixedRarity: "SSS" },
    ],
  });
  assert.ok(e.cardTitles.options("p").every((a) => a.rarity === "SSS"));
  // Cosmetic rarity refreshes never affect existing cards, listings, credits or quizzes.
  assert.equal(
    e.one("SELECT level FROM inventory WHERE player='p' AND card=?", card)
      .level,
    6,
  );
  assert.equal(
    e.one("SELECT level FROM market_listings WHERE seller='p'").level,
    6,
  );
});
test("mixed title ordering preserves same-name titles from distinct cards, rejects stale/foreign orders, and follows identity/reset", (t) => {
  const { e, act, make } = fixture(t);
  for (const award of ["one", "two"])
    e.cardTitles.insert("p", award === "one" ? "community-00" : "community-01", "Shared Name", "AG", 1, 0, award);
  e.run(
    "INSERT INTO quizzes(id,name,cover,title,published,source,updated) VALUES('same','Quiz','','Shared Name',1,'',1)",
  );
  e.run(
    "INSERT INTO quiz_progress(player,quiz,best,at) VALUES('p','same',20,1)",
  );
  const before = e.player("p"),
    original = e.quiz.titleOptions("p").map(titleOrderKey);
  const order = ["award:two", "quiz:same", "award:one"];
  const body = {
    quizzes: ["same"],
    awards: ["two"],
    order,
    expectedOrder: original,
  };
  const result = act("equip-titles", body, "ordered");
  assert.deepEqual(act("equip-titles", body, "ordered"), result);
  assert.deepEqual(result.titles.map(titleOrderKey), order);
  assert.deepEqual(e.profile("p").titles.map(titleOrderKey), order.slice(0, 2));
  assert.deepEqual(make().quiz.titleOptions("p").map(titleOrderKey), order);
  for (const invalid of [
    ["Host", "quiz:same", "award:one"],
    ["award:one", "award:one", "quiz:same"],
    order.slice(1),
  ])
    assert.throws(
      () =>
        act("equip-titles", { ...body, order: invalid, expectedOrder: order }),
      /earned/,
    );
  assert.throws(
    () => act("equip-titles", body),
    (error) => error.status === 409,
  );
  assert.throws(
    () =>
      e.tx(() => e.action("q", "equip-titles", { ...body, expectedOrder: [] })),
    /earned/,
  );
  assert.deepEqual(e.quiz.titleOptions("p").map(titleOrderKey), order);
  assert.deepEqual(e.player("p"), before);
  // Visibility-only older clients preserve the custom order.
  act("equip-titles", { quizzes: ["same"], awards: ["one", "two"] });
  assert.deepEqual(e.quiz.titles("p").map(titleOrderKey), order);
  e.cardTitles.insert("p", "community-02", "New Award", "SSS", 2, 0, "new");
  assert.deepEqual(e.quiz.titleOptions("p").map(titleOrderKey), [
    ...order,
    "award:new",
  ]);
  e.tx(() => new AliasSync(e).renamePlayer("p", "90123"));
  assert.deepEqual(e.quiz.titleOptions("90123").map(titleOrderKey), [
    ...order,
    "award:new",
  ]);
  e.tx(() =>
    e.host("reset-player", {
      player: "90123",
      confirmation: "RESET PLAYER 90123",
    }),
  );
  assert.equal(e.one("SELECT count(*) AS n FROM profile_title_order").n, 0);
  assert.equal(e.quiz.titleOptions("90123").length, 0);
});

test("title-award migration preserves visibility, recovers only evidenced repeats, and runs once across reset/restart", (t) => {
  const { e, make } = fixture(t);
  e.run(
    "INSERT INTO card_titles VALUES('p','community-00','Yoshika Miyafuji','AG',100,1)",
  );
  for (const [key, card, at, expectedLevel, message] of [
    ["before", "community-00", 50, 5, "Enhanced to MAX."],
    [
      "first",
      "community-00",
      100,
      5,
      "Enhanced to MAX. Title Unlocked: Yoshika Miyafuji.",
    ],
    [
      "repeat",
      "community-00",
      200,
      5,
      "Enhanced to MAX. Title Unlocked: Yoshika Miyafuji.",
    ],
    ["not-max", "community-00", 300, 4, "Enhanced to level 5."],
    ["other", "community-01", 400, 5, "Enhanced to MAX."],
  ])
    e.run(
      "INSERT INTO receipts VALUES(?,?,?,?,?)",
      "p:enhance",
      key,
      JSON.stringify({ card, expectedLevel }),
      JSON.stringify({ message }),
      at,
    );
  // A player's old receipts without a retained award are outside this migration's evidence.
  e.run(
    "INSERT INTO receipts VALUES(?,?,?,?,?)",
    "q:enhance",
    "old-reset",
    JSON.stringify({ card: "community-00", expectedLevel: 5 }),
    JSON.stringify({ message: "Enhanced to MAX." }),
    200,
  );
  e.run("DELETE FROM catalog_meta WHERE key='card-title-awards-v2'");
  const upgraded = make(),
    awards = upgraded.cardTitles.options("p");
  assert.equal(awards.length, 1);
  assert.ok(awards.every((a) => !a.equipped));
  assert.deepEqual(
    awards.map((a) => a.award),
    ["legacy:community-00"],
  );
  assert.equal(upgraded.cardTitles.options("q").length, 0);
  assert.equal(make().cardTitles.options("p").length, 1);
  assert.equal(upgraded.one("SELECT count(*) AS n FROM card_title_awards WHERE player='p'").n,2,"raw historical evidence remains intact");
  const marker = JSON.parse(
    upgraded.one(
      "SELECT value FROM catalog_meta WHERE key='card-title-awards-v2'",
    ).value,
  );
  assert.equal(marker.preserved, 1);
  assert.equal(marker.recovered, 1);
  upgraded.tx(() =>
    upgraded.host("reset-player", {
      player: "p",
      confirmation: "RESET PLAYER p",
    }),
  );
  assert.equal(make().cardTitles.options("p").length, 0);
});
test("same text from distinct card IDs keeps each rarity, and award IDs survive canonical migration", (t) => {
  const { e } = fixture(t);
  e.host("catalog", {
    cards: [
      {
        id: "community-01",
        kind: "character",
        name: "Miyafuji, Yoshika",
        series: "Other Anime",
        fixedRarity: "C",
      },
    ],
  });
  e.cardTitles.award("p", "community-00");
  e.cardTitles.award("p", "community-01");
  const before = e.cardTitles.options("p");
  assert.deepEqual(
    before.map((t) => t.title),
    ["Yoshika Miyafuji", "Yoshika Miyafuji"],
  );
  assert.deepEqual(new Set(before.map((t) => t.rarity)), new Set(["AG", "C"]));
  e.tx(() => new AliasSync(e).renamePlayer("p", "12345"));
  assert.deepEqual(
    new Set(e.cardTitles.options("12345").map((t) => t.award)),
    new Set(before.map((t) => t.award)),
  );
  assert.equal(e.cardTitles.options("p").length, 0);
});
test("MAX title requires at least 8 cards spent upgrading; traded Lv.5->6 fails while Lv.4->6, backfill, alias and reset behave safely", (t) => {
  const { e, act, make } = fixture(t);
  // Enhancing a newly acquired Lv. 5 card to MAX only uses 5 copies (< 8).
  e.addCard("p", "community-00", 6);
  e.run("UPDATE inventory SET level=5 WHERE player='p' AND card='community-00'");
  const first = act("enhance", {
    card: "community-00",
    expectedLevel: 5,
    enhancementRevision: ENHANCEMENT_REVISION,
  });
  assert.match(first.message, /at least 8 cards.*\(5\/8 used\)/i);
  assert.equal(e.cardTitles.options("p").length, 0);
  assert.equal(e.cardTitles.upgradeSpent("p", "community-00"), 0);

  // Even after repeating with a second Lv. 5 card (another 5 copies), reaching MAX resets each run so it still does not unlock.
  e.action("p", "list-card", {
    card: "community-00",
    variant: "card",
    venue: "shop",
    price: 100,
  });
  e.addCard("p", "community-00", 6);
  e.run("UPDATE inventory SET level=5 WHERE player='p' AND card='community-00'");
  const second = act("enhance", {
    card: "community-00",
    expectedLevel: 5,
    enhancementRevision: ENHANCEMENT_REVISION,
  });
  assert.match(second.message, /\(5\/8 used\)/);
  assert.equal(e.cardTitles.options("p").length, 0);

  // Acquiring a Lv. 4 card and enhancing Lv. 4->5->MAX uses 4 + 5 = 9 copies (>= 8), unlocking the title.
  e.addCard("p", "community-01", 10);
  e.run("UPDATE inventory SET level=4 WHERE player='p' AND card='community-01'");
  act("enhance", {
    card: "community-01",
    expectedLevel: 4,
    enhancementRevision: ENHANCEMENT_REVISION,
  });
  assert.equal(e.cardTitles.upgradeSpent("p", "community-01"), 4);
  const third = act("enhance", {
    card: "community-01",
    expectedLevel: 5,
    enhancementRevision: ENHANCEMENT_REVISION,
  });
  assert.match(third.message, /Title Unlocked: Character 1\./);
  assert.equal(e.cardTitles.options("p").length, 1);
  assert.equal(e.cardTitles.upgradeSpent("p", "community-01"), 0);

  // Partial upgrade progress survives alias migration and is cleared on player reset.
  e.addCard("p", "community-02", 4);
  act("enhance", {
    card: "community-02",
    expectedLevel: 1,
    enhancementRevision: ENHANCEMENT_REVISION,
  });
  assert.equal(e.cardTitles.upgradeSpent("p", "community-02"), 1);
  e.tx(() => new AliasSync(e).renamePlayer("p", "12345"));
  assert.equal(e.cardTitles.upgradeSpent("p", "community-02"), 0);
  assert.equal(e.cardTitles.upgradeSpent("12345", "community-02"), 1);
  e.tx(() =>
    e.host("reset-player", {
      player: "12345",
      confirmation: "RESET PLAYER 12345",
    }),
  );
  assert.equal(e.cardTitles.upgradeSpent("12345", "community-02"), 0);

  // Pre-feature Lv. 5 cards held before rollout get their prior investment credited once.
  e.addCard("q", "community-03", 6);
  e.run("UPDATE inventory SET level=5 WHERE player='q' AND card='community-03'");
  e.run("DELETE FROM catalog_meta WHERE key='max-card-title-upgrades-v1'");
  const restored = make();
  assert.equal(restored.cardTitles.upgradeSpent("q", "community-03"), 10);
  const fourth = restored.action("q", "enhance", {
    card: "community-03",
    expectedLevel: 5,
    enhancementRevision: ENHANCEMENT_REVISION,
  });
  assert.match(fourth.message, /Title Unlocked: Character 3\./);
});


test("historical repeated card titles collapse without losing equipped state or order, and settings update the whole card group",t=>{
  const {e,act,make}=fixture(t);
  e.cardTitles.insert('p','community-00','First Name','AG',1,1,'first');
  e.cardTitles.insert('p','community-00','First Name','AG',2,0,'repeat');
  e.cardTitles.insert('p','community-01','Other Name','SSS',3,0,'other');
  e.run("INSERT INTO quizzes(id,name,cover,title,published,source,updated) VALUES('same','Quiz','','First Name',1,'',1)");
  e.run("INSERT INTO quiz_progress(player,quiz,best,at) VALUES('p','same',20,1)");
  e.run('INSERT INTO profile_title_order VALUES(?,?)','p',JSON.stringify(['award:repeat','quiz:same','award:other','award:first']));
  const before=e.player('p'),originalRows=e.all("SELECT * FROM card_title_awards WHERE player='p'");
  const titles=e.quiz.titleSettings('p');
  assert.deepEqual(titles.titles.map(titleOrderKey),['award:first','quiz:same','award:other']);
  assert.equal(titles.titles[0].equipped,true);
  assert.deepEqual(make().quiz.titleSettings('p').titles,titles.titles);
  assert.deepEqual(e.all("SELECT * FROM card_title_awards WHERE player='p'"),originalRows);
  act('equip-titles',{quizzes:['same'],awards:['other'],order:['quiz:same','award:other','award:first'],expectedOrder:titles.titles.map(titleOrderKey)});
  assert.equal(e.all("SELECT * FROM card_title_awards WHERE player='p' AND card='community-00'").every(r=>r.hidden===1),true);
  assert.equal(e.quiz.titles('p').filter(t=>t.card==='community-00').length,0);
  act('equip-titles',{quizzes:['same'],awards:['first','other']});
  assert.equal(e.quiz.titles('p').filter(t=>t.card==='community-00').length,1);
  assert.equal(e.cardTitles.award('p','community-00'),null);
  assert.equal(e.one("SELECT count(*) AS n FROM card_title_awards WHERE player='p'").n,3);
  assert.deepEqual(e.player('p'),before);
});
