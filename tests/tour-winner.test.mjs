import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../src/engine.js";
import { winnerTeams, winnerPredictionBody } from "../public/tour-winner.js";
import {
  predictionBody,
  predictionDraft,
  pickemBoard,
} from "../public/pickem-board.js";
import {
  settlementBody,
  settlementTable,
} from "../public/pickem-settlement.js";
import { winnerCreatePanel, winnerEditor, syncWinnerRewardDefault } from "../public/tour-winner-ui.js";

const teams = ["Alpha", "Beta", "Gamma", "Delta"];
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let now = Date.UTC(2026, 9, 28);
  const sql = (s, ...a) => db.prepare(s).all(...a),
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
  const e = new Engine(sql, tx, () => now);
  e.host("players", {
    players: [
      { id: "p", name: "Player" },
      { id: "q", name: "Other" },
    ],
  });
  const host = (a, b, key = crypto.randomUUID()) =>
    e.mutate("host:" + a, key, b, () => e.host(a, b));
  const act = (id, b, key = crypto.randomUUID()) =>
    e.mutate(id + ":predict", key, b, () => e.action(id, "predict", b));
  const create = (b = {}) => {
    const r = host("pickem-winner", { name: "Tour", teams, ...b });
    return e.pickemEvents.read(r.event).matches[0];
  };
  return {
    e,
    sql,
    tx,
    host,
    act,
    create,
    now: () => now,
    advance: (n) => (now += n),
  };
}
test("winner-only creation scales default rewards by four-player teams and keeps the fifteen-minute deadline", (t) => {
  const f = fixture(t);
  for (const [n, reward] of [[2,500],[3,1000],[4,1000],[6,1500],[8,2000],[64,16000]]) {
    const p = f.create({
      teams: Array.from({ length: n }, (_, i) => "Team " + i),
    });
    assert.equal(p.mode, "tour");
    assert.equal(p.ends, f.now() + 900000);
    assert.equal(p.winner_reward, reward);
    assert.equal(p.score_reward, 0);
    assert.equal(JSON.parse(p.teams).length, n);
    const event = f.e.pickemEvents.read(p.event_id);
    assert.equal(event.format, "winner");
    assert.equal(event.matches.length, 1);
  }
  assert.equal(f.create({teams:["A","B"],winnerReward:750}).winner_reward,750);
  assert.equal(f.create({teams:["A","B"],winnerReward:0}).winner_reward,0);
  assert.throws(() => f.create({ teams: ["A", "a"] }), /different/);
  assert.throws(() => f.create({ teams: ["Only"] }), /between/);
  assert.throws(() => f.create({ teams: ["A", null, "B"] }), /valid/);
  assert.deepEqual(winnerTeams(" Alpha \n\n Beta \r\nGamma"), [
    "Alpha",
    "Beta",
    "Gamma",
  ]);
});
test("winner prediction accepts any listed team without scores, remains editable and private, and closes at deadline", (t) => {
  const f = fixture(t),
    p = f.create();
  const b = winnerPredictionBody({
    pickem: String(p.id),
    winner: "Delta",
    expectedTeams: p.teams,
  });
  f.act("p", b, "vote");
  f.act("p", b, "vote");
  assert.equal(f.e.one("SELECT count(*) AS n FROM predictions").n, 1);
  assert.equal(
    f.e.pickemEvents.detail(p.event_id, "p").matches[0].prediction,
    "Delta",
  );
  assert.equal(
    f.e.pickemEvents.detail(p.event_id, "q").matches[0].prediction,
    null,
  );
  f.act("p", { ...b, winner: "Beta" });
  assert.equal(f.e.one("SELECT winner FROM predictions").winner, "Beta");
  assert.throws(() => f.act("q", { ...b, winner: "Foreign" }), /teams/);
  assert.throws(() => f.act("q", { ...b, expectedTeams: "[]" }), /changed/);
  f.advance(900000);
  assert.throws(() => f.act("q", b), /closed/);
});
test("tour settlement pays only the correct winner once and updates winner accuracy without score rewards", (t) => {
  const f = fixture(t),
    p = f.create({ winnerReward: 750 });
  f.act("p", {
    pickem: p.id,
    winner: "Delta",
    expectedTeams: p.teams,
    scoreA: 0,
    scoreB: 0,
  });
  f.act("q", { pickem: p.id, winner: "Alpha", expectedTeams: p.teams });
  const b = { pickem: p.id, winner: "Delta", expectedTeams: p.teams };
  assert.throws(() => f.host("settle", b), /close/);
  f.advance(900000);
  assert.throws(
    () => f.host("settle", { ...b, winner: "No such team" }),
    /winning team/,
  );
  const before = f.e.player("p").balance;
  const r = f.host("settle", b, "winner-once");
  assert.deepEqual(f.host("settle", b, "winner-once"), r);
  assert.equal(f.e.player("p").balance, before + 750);
  assert.equal(f.e.player("p").earned, 750);
  assert.equal(f.e.player("q").balance, 100);
  assert.deepEqual(
    { ...f.e.profile("p").stats.pickems },
    { total: 1, correct: 1 },
  );
  assert.deepEqual(
    { ...f.e.profile("q").stats.pickems },
    { total: 1, correct: 0 },
  );
  assert.throws(() => f.host("settle", b), /already settled/);
  const after = f.e.pickemEvents.match(p.id);
  assert.equal(after.result_winner, "Delta");
  assert.equal(after.result_a, null);
  assert.equal(after.result_b, null);
});
for (const [pickem, event, loserReward] of [[291, 280, 142], [317, 306, 137]]) {
  test(`pick’em ${pickem} pays each losing voter ${loserReward} once when the winner is declared`, (t) => {
    const f = fixture(t);
    f.e.host("players", {players:[{id:"r",name:"Third voter"},{id:"s",name:"Nonvoter"}]});
    f.create();
    f.e.run("UPDATE sqlite_sequence SET seq=? WHERE name='pickem_events'", event - 1);
    f.e.run("UPDATE sqlite_sequence SET seq=? WHERE name='pickems'", pickem - 1);
    const p = f.create({winnerReward:2130});
    assert.equal(p.id,pickem);
    assert.equal(f.e.pickemEvents.detail(p.id,null,true).matches[0].participation_reward,loserReward);
    for(const [id,winner] of [["p","Delta"],["q","Alpha"],["r","Beta"]])
      f.act(id,{pickem:p.id,winner,expectedTeams:p.teams});
    const balances=()=>["p","q","r","s"].map(id=>f.e.player(id).balance);
    const before=balances();
    f.advance(900000);
    const result={pickem:p.id,winner:"Delta",expectedTeams:p.teams};
    f.host("settle",result,"settle-exception");
    f.host("settle",result,"settle-exception");
    assert.throws(()=>f.host("settle",result),/already settled/);
    assert.deepEqual(balances().map((value,i)=>value-before[i]),[2130,loserReward,loserReward,0]);
    assert.equal(f.e.pickemEvents.detail(f.create().event_id).matches[0].participation_reward,100);
  });
}
test("winner roster edits require reviewed snapshots and clearing consent, preserve picks for reward/name edits and protect paid results", (t) => {
  const f = fixture(t),
    p = f.create();
  f.act("p", { pickem: p.id, winner: "Delta", expectedTeams: p.teams });
  const current = () => f.e.pickemEvents.match(p.id),
    edit = (extra) => ({
      pickem: p.id,
      expected: current(),
      name: "Renamed",
      teams,
      winnerReward: 500,
      ends: p.ends,
      ...extra,
    });
  f.host("pickem-winner-edit", edit({ winnerReward: 900 }));
  f.host("pickem-winner-edit", edit({ winnerReward: undefined }));
  assert.equal(current().winner_reward,900);
  assert.equal(f.e.one("SELECT count(*) AS n FROM predictions").n, 1);
  const reviewed = edit({ teams: ["A", "B"] });
  assert.throws(
    () => f.host("pickem-winner-edit", reviewed),
    /clears existing/,
  );
  f.host("pickem-winner-edit", { ...reviewed, clearPredictions: true });
  assert.equal(f.e.one("SELECT count(*) AS n FROM predictions").n, 0);
  assert.throws(
    () => f.act("p", { pickem: p.id, winner: "Delta", expectedTeams: p.teams }),
    /changed/,
  );
  assert.throws(() => f.host("pickem-winner-edit", reviewed), /changed/);
  f.advance(900000);
  const c = current();
  f.host("settle", { pickem: p.id, winner: "A", expectedTeams: c.teams });
  assert.throws(
    () => f.host("pickem-winner-edit", edit({ teams: ["A", "B"] })),
    /Settled/,
  );
  assert.throws(
    () =>
      f.host("pickem-delete", {
        pickem: p.id,
        expected: current(),
        confirmation: "DELETE PICKEM " + p.id,
      }),
    /Settled/,
  );
});
test("deleting an unsettled winner pickem removes its event and picks without changing credits; restart retains migration and data", (t) => {
  const f = fixture(t),
    p = f.create();
  f.act("p", { pickem: p.id, winner: "Delta", expectedTeams: p.teams });
  const restarted = new Engine(f.sql, f.tx, f.now);
  assert.equal(restarted.pickemEvents.match(p.id).mode, "tour");
  f.host("pickem-delete", {
    pickem: p.id,
    expected: f.e.pickemEvents.match(p.id),
    confirmation: "DELETE PICKEM " + p.id,
  });
  assert.equal(f.e.one("SELECT count(*) AS n FROM pickem_events").n, 0);
  assert.equal(f.e.one("SELECT count(*) AS n FROM predictions").n, 0);
  assert.equal(f.e.player("p").balance, 0);
});
test("public and host winner forms contain no score controls, retain team-keyed drafts, and render closed/settled winners", (t) => {
  const f = fixture(t),
    p = f.create(),
    esc = (s) => String(s).replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const b = predictionBody({
    mode: "tour",
    pickem: p.id,
    winner: "Delta",
    expectedTeams: p.teams,
  });
  assert.deepEqual(b, {
    pickem: p.id,
    winner: "Delta",
    expectedTeams: p.teams,
  });
  const d = predictionDraft(p);
  d.winner = "Delta";
  assert.equal(predictionDraft(p, d).winner, "Delta");
  assert.equal(predictionDraft({ ...p, teams: '["A","B"]' }, d).winner, "");
  const detail = f.e.pickemEvents.detail(p.event_id, "p"),
    html = pickemBoard(f.e.pickemEvents.page().tours, detail, {
      escape: esc,
      number: String,
      now: f.now(),
      drafts: { [p.id]: d },
      signedIn: true,
    });
  assert.match(html, /Vote Distribution/);
  assert.doesNotMatch(html, /<select name="winner"/);
  assert.match(html, /value="Delta" required checked/);
  assert.doesNotMatch(html, /name="score[AB]"|Two-game result/);
  assert.match(winnerCreatePanel(), /name="winnerReward"[^>]*value="1000"/);
  const rewardInput={value:"1000"}, form={getAttribute:()=>"tour-winner-create",dataset:{},elements:{namedItem:()=>rewardInput}};
  for(const [roster,reward] of [["A\nB", "500"],["A\nB\nC\nD\nE\nF\n", "1500"],["A\nB\nC\nD\nE\nF\nG\nH", "2000"],["\n\n", "1000"]]) {
    syncWinnerRewardDefault(form,{name:"teams",value:roster});
    assert.equal(rewardInput.value,reward);
  }
  rewardInput.value="750";
  syncWinnerRewardDefault(form,{name:"winnerReward",value:"750"});
  syncWinnerRewardDefault(form,{name:"teams",value:"A\nB"});
  assert.equal(rewardInput.value,"750");
  assert.doesNotMatch(winnerCreatePanel(), /name="format"|name="scoreReward"/);
  assert.doesNotMatch(
    winnerEditor(f.e.pickemEvents.match(p.id), esc),
    /scoreReward/,
  );
  f.advance(900000);
  const settlement = settlementBody(p, { winner: "Delta" }, f.now());
  assert.equal(settlement.winner, "Delta");
  const table = settlementTable([p], esc, {}, f.now());
  assert.match(table, /Confirm winner/);
  assert.doesNotMatch(table, /scoreA|scoreB/);
  f.host("settle", settlement);
  assert.match(settlementTable([f.e.pickemEvents.match(p.id)], esc), /Delta/);
});

test("host reopening keeps votes/rewards, defaults to five minutes and retries do not extend voting twice", (t) => {
  const f = fixture(t),
    p = f.create();
  f.act("p", { pickem: p.id, winner: "Delta", expectedTeams: p.teams });
  f.advance(900000);
  const before = f.e.pickemEvents.match(p.id),
    balance = f.e.player("p").balance;
  const body = { pickem: p.id, expected: before };
  const reopened = f.host("pickem-reopen", body, "reopen-once");
  assert.equal(reopened.ends, f.now() + 300000);
  assert.equal(f.e.pickemEvents.match(p.id).votes, 1);
  assert.equal(f.e.pickemEvents.match(p.id).winner_reward, 1000);
  assert.equal(f.e.player("p").balance, balance);
  assert.ok(f.e.pickemEvents.page().tours[0].open);
  f.advance(1000);
  assert.deepEqual(f.host("pickem-reopen", body, "reopen-once"), reopened);
  assert.equal(f.e.pickemEvents.match(p.id).ends, reopened.ends);
  f.act("p", { pickem: p.id, winner: "Beta", expectedTeams: p.teams });
  f.act("q", { pickem: p.id, winner: "Beta", expectedTeams: p.teams });
  assert.equal(f.e.pickemEvents.match(p.id).votes, 2);
  f.advance(300000);
  assert.throws(
    () => f.act("q", { pickem: p.id, winner: "Delta", expectedTeams: p.teams }),
    /closed/,
  );
});
test("reopening validates duration, refuses open/stale/settled pickems, and keeps paid credits unchanged", (t) => {
  const f = fixture(t),
    p = f.create(),
    body = () => ({ pickem: p.id, expected: f.e.pickemEvents.match(p.id) });
  assert.throws(() => f.host("pickem-reopen", body()), /already open/);
  f.advance(900000);
  for (const minutes of [0, -1, 1.5, 129601, "5"])
    assert.throws(() => f.host("pickem-reopen", { ...body(), minutes }));
  const stale = body();
  f.e.run("UPDATE pickems SET title='Changed' WHERE id=?", p.id);
  assert.throws(() => f.host("pickem-reopen", stale), /changed/);
  const reopened = f.host("pickem-reopen", { ...body(), minutes: 2 });
  assert.equal(reopened.ends, f.now() + 120000);
  f.advance(120000);
  f.host("settle", { pickem: p.id, winner: "Beta", expectedTeams: p.teams });
  const before = f.e.player("p").balance;
  assert.throws(() => f.host("pickem-reopen", body()), /Settled/);
  assert.equal(f.e.player("p").balance, before);
});
test("closed pickem editors expose an editable five-minute reopening action, while open and settled pickems do not", (t) => {
  const f = fixture(t),
    p = f.create(),
    esc = String;
  assert.doesNotMatch(winnerEditor(p, esc, f.now()), /id="reopen-pickem"/);
  assert.match(winnerEditor(p, esc, f.now()), /id="extend-pickem"/);
  assert.match(winnerEditor(p, esc, f.now()), /id="close-pickem"/);
  f.advance(900000);
  const closed = f.e.pickemEvents.match(p.id),
    html = winnerEditor(closed, esc, f.now());
  assert.match(html, /id="reopen-pickem"/);
  assert.doesNotMatch(html, /id="extend-pickem"|id="close-pickem"/);
  assert.match(html, /name="minutes"[^>]*value="5"/);
  assert.match(html, /Existing|existing picks/);
  assert.doesNotMatch(
    winnerEditor({ ...closed, settled: 1 }, esc, f.now()),
    /id="reopen-pickem"/,
  );
});

test("long team results strip statistics and use canonical AMQ aliases without a field-length cap", (t) => {
  const f = fixture(t);
  f.e.host("players", {
    players: [
      { id: "n", name: "neoburnz" },
      { id: "z", name: "Zozo", aliases: ["zozo"] },
      { id: "r", name: "RyoutaVN", aliases: ["ryoutavn"] },
      { id: "k", name: "Kazuyasouma1", aliases: ["kazuyasouma1"] },
    ],
  });
  const raw =
    "neoburnz (121.146) zozo (112.320) ryoutavn (97.909) kazuyasouma1 (50.519) | Total = 381.894 | Guesses = [5551]";
  const p = f.create({ name: "Long Tour", teams: [raw, "Opponents"] });
  assert.deepEqual(JSON.parse(p.teams), [
    "neoburnz | Zozo | RyoutaVN | Kazuyasouma1",
    "Opponents",
  ]);
  assert.equal(winnerTeams(["X".repeat(500), "Other"])[0].length, 500);
  assert.doesNotMatch(winnerCreatePanel(), /maxlength="6500"/);
});

test("host timer controls extend the current deadline, close voting, retain new picks, and retry once", t => {
  const f = fixture(t), p = f.create();
  const original = f.e.pickemEvents.match(p.id);
  f.act("p", { pickem: p.id, winner: "Alpha", expectedTeams: p.teams });
  const body = { pickem: p.id, expected: original };
  f.advance(30000);
  const extended = f.host("pickem-extend", body, "extend-once");
  assert.equal(extended.ends, original.ends + 300000);
  assert.equal(f.e.pickemEvents.match(p.id).votes, 1);
  f.advance(1000);
  assert.deepEqual(f.host("pickem-extend", body, "extend-once"), extended);
  assert.throws(() => f.host("pickem-extend", body), /changed/);
  const beforeClose = f.e.pickemEvents.match(p.id);
  f.act("q", { pickem: p.id, winner: "Beta", expectedTeams: p.teams });
  const votes = f.e.all("SELECT * FROM predictions ORDER BY player");
  const closed = f.host("pickem-close", { pickem: p.id, expected: beforeClose }, "close-once");
  assert.equal(closed.ends, f.now());
  assert.deepEqual(f.e.all("SELECT * FROM predictions ORDER BY player"), votes);
  assert.throws(() => f.act("p", { pickem: p.id, winner: "Beta", expectedTeams: p.teams }), /closed/);
  assert.deepEqual(f.host("pickem-close", { pickem: p.id, expected: beforeClose }, "close-once"), closed);
  const fresh = () => ({ pickem: p.id, expected: f.e.pickemEvents.match(p.id) });
  assert.throws(() => f.host("pickem-extend", fresh()), /closed/);
  f.host("pickem-reopen", fresh());
  assert.equal(f.e.pickemEvents.match(p.id).ends, f.now()+300000);
  for (const minutes of [0, -1, 1.5, 129601, "5"])
    assert.throws(() => f.host("pickem-extend", { ...fresh(), minutes }));
  f.host("pickem-close", fresh());
  f.host("settle", { pickem: p.id, winner: "Alpha", expectedTeams: p.teams });
  const paid = f.e.all("SELECT id,balance,earned FROM players ORDER BY id");
  for (const action of ["pickem-reopen", "pickem-extend", "pickem-close"])
    assert.throws(() => f.host(action, fresh()), /Settled/);
  assert.deepEqual(f.e.all("SELECT id,balance,earned FROM players ORDER BY id"), paid);
});
