import test from "node:test";
import {
  createPickemAutosave,
  focusPredictionField,
} from "../public/pickem-autosave.js";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../src/engine.js";
import { pickemVoteSummary, pickemVoteChart } from "../public/pickem-votes.js";
import { pickemBoard, tourSummaries } from "../public/pickem-board.js";
import { winnerCreatePanel, winnerEditor } from "../public/tour-winner-ui.js";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let now = 1000000000;
  const tx = (fn) => {
    db.exec("BEGIN");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  const e = new Engine(
    (s, ...a) => db.prepare(s).all(...a),
    tx,
    () => now,
  );
  e.host("players", {
    players: Array.from({ length: 5 }, (_, i) => ({
      id: "private-player-" + i,
      name: "Player " + i,
    })),
  });
  const host = (a, b) => e.tx(() => e.host(a, b));
  const vote = (i, p, winner, extra = {}) =>
    e.tx(() =>
      e.action("private-player-" + i, "predict", {
        pickem: p.id,
        winner,
        expectedTeams: p.teams,
        ...extra,
      }),
    );
  const create = (name = "Tour", options = {}) => {
    const { event } = host("pickem-winner", {
      name,
      teams: ["Alpha", "Beta", "Gamma", "Delta"],
      ...options,
    });
    return e.pickemEvents.read(event).matches[0];
  };
  return {
    e,
    host,
    vote,
    create,
    advance: (n) => {
      now += n;
    },
  };
}
test("team totals include zero-vote teams, update instead of duplicating voters, stay scoped and expose no voter identities", (t) => {
  const f = fixture(t),
    p = f.create(),
    other = f.create("Separate Tour");
  assert.deepEqual(f.e.pickemEvents.detail(p.event_id).matches[0].voteSummary, {
    total: 0,
    choices: ["Alpha", "Beta", "Gamma", "Delta"].map((team) => ({
      key: team,
      team,
      votes: 0,
    })),
  });
  f.vote(0, p, "Alpha");
  f.vote(1, p, "Alpha");
  f.vote(2, p, "Beta");
  f.vote(3, other, "Delta");
  let detail = f.e.pickemEvents.detail(p.event_id);
  assert.equal(detail.matches[0].prediction, null);
  assert.deepEqual(
    detail.matches[0].voteSummary.choices.map((c) => c.votes),
    [2, 1, 0, 0],
  );
  assert.equal(detail.matches[0].voteSummary.total, 3);
  assert.equal(
    f.e.pickemEvents.page().tours.find((t) => t.key === p.event_id).voters,
    3,
  );
  assert.doesNotMatch(JSON.stringify(detail), /private-player/);
  assert.equal(
    f.e.pickemEvents
      .page(1, "private-player-0")
      .tours.find((t) => t.key === p.event_id).participated,
    true,
  );
  assert.equal(
    f.e.pickemEvents
      .page(1, "private-player-4")
      .tours.find((t) => t.key === p.event_id).participated,
    false,
  );
  assert.equal(
    f.e.pickemEvents.page().tours.find((t) => t.key === p.event_id)
      .participated,
    null,
  );
  assert.doesNotMatch(
    JSON.stringify(f.e.pickemEvents.page(1, "private-player-0")),
    /private-player|prediction|Alpha/,
  );
  f.vote(0, p, "Gamma");
  f.vote(0, p, "Gamma");
  detail = f.e.pickemEvents.detail(p.event_id, "private-player-0");
  assert.equal(detail.matches[0].prediction, "Gamma");
  assert.deepEqual(
    detail.matches[0].voteSummary.choices.map((c) => c.votes),
    [1, 1, 1, 0],
  );
  assert.equal(detail.matches[0].voteSummary.total, 3);
  f.advance(900000);
  assert.throws(() => f.vote(4, p, "Alpha"), /closed/);
  f.host("settle", { pickem: p.id, winner: "Gamma", expectedTeams: p.teams });
  assert.equal(
    f.e.pickemEvents.detail(p.event_id).matches[0].voteSummary.total,
    3,
  );
  const restarted = new Engine(f.e.db, f.e.transaction, f.e.now);
  assert.equal(
    restarted.pickemEvents.detail(p.event_id).matches[0].voteSummary.total,
    3,
  );
});
test("payout notices identify the exact pick even when tour titles repeat", (t) => {
  const f = fixture(t), first = f.create("usual 15s"), second = f.create("usual 15s");
  const player = "private-player-0";
  f.vote(0, first, "Alpha");
  f.vote(0, second, "Beta");
  f.advance(900001);
  const read = () => f.e.all("SELECT * FROM player_notices WHERE player=? AND kind='credit-reward' ORDER BY id", player)
    .map(row => f.e.economy.notices.decode(player, row).metadata);
  function settle(p) {
    const body = { pickem:p.id, winner:"Alpha", expectedTeams:p.teams };
    f.e.mutate("host:host/settle", String(p.id), body, () => f.e.host("settle", body));
  }
  settle(first);
  f.advance(1000);
  settle(second);
  assert.deepEqual(read().map(m => m.pickem), [first.id, second.id]);
  f.e.run("UPDATE player_notices SET metadata=json_remove(metadata,'$.pickem','$.title') WHERE kind='credit-reward'");
  assert.deepEqual(read().map(m => m.pickem), [first.id, second.id]);
  f.e.run("DELETE FROM receipts WHERE scope='host:host/settle'");
  assert.deepEqual(read().map(m => m.pickem), [undefined, undefined]);
});
test("hidden vote counts stay private while open and return when voting closes", (t) => {
  const f = fixture(t), p = f.create("Private Voting", { hideVotes: true });
  f.vote(0, p, "Alpha");
  f.vote(1, p, "Beta");
  const publicView = (player) => f.e.pickemEvents.detail(p.event_id, player);
  const renderOptions = { escape: String, number: String, now: f.e.now() };
  assert.match(winnerCreatePanel(), /name="hideVotes"/);
  assert.match(winnerEditor(p, String, f.e.now()), /name="hideVotes" checked/);
  assert.equal(publicView().matches[0].voteSummary, null);
  assert.equal(f.e.pickemEvents.detail(p.id, undefined, true).matches[0].voteSummary, null);
  const mine = publicView("private-player-0");
  assert.equal(mine.matches[0].prediction, "Alpha");
  assert.equal(mine.matches[0].voteSummary, null);
  assert.equal(f.e.pickemEvents.match(p.id).votes, 2);
  const tours = f.e.pickemEvents.page().tours;
  assert.equal(tours[0].voters, null);
  const board = pickemBoard(tours, mine, renderOptions);
  assert.match(board, /name="winner" value="Alpha" required checked/);
  assert.match(board, /Vote counts appear when voting closes/);
  assert.doesNotMatch(board, /<progress|\d+ voters?/);

  f.advance(p.ends - f.e.now());
  assert.equal(publicView().matches[0].voteSummary.total, 2);
  assert.equal(f.e.pickemEvents.page().tours[0].voters, 2);
  f.host("pickem-reopen", { pickem: p.id, expected: f.e.pickemEvents.match(p.id), minutes: 10 });
  assert.equal(publicView().matches[0].voteSummary, null);
  const reopened = f.e.pickemEvents.match(p.id);
  f.host("pickem-winner-edit", {
    pickem: p.id, expected: reopened, name: p.tour, teams: ["Alpha", "Beta", "Gamma", "Delta"],
    ends: reopened.ends, hideVotes: false
  });
  assert.equal(publicView().matches[0].voteSummary.total, 2);
});

test("match editors can hide votes separately and publish them when the host closes voting", (t) => {
  const f = fixture(t);
  const { event } = f.host("pickem-event", {
    name: "Pairs", format: "double-4", teams: ["Alpha", "Beta", "Gamma", "Delta"]
  });
  const [p, other] = f.e.pickemEvents.read(event).matches;
  f.vote(0, p, "draw", { scoreA: 1, scoreB: 1 });
  f.vote(1, other, "a", { scoreA: 2, scoreB: 0 });
  f.host("pickem-edit", {
    pickem: p.id, expected: f.e.pickemEvents.match(p.id), title: p.title,
    teamA: p.team_a, teamB: p.team_b, ends: p.ends, winnerReward: p.winner_reward,
    scoreReward: p.score_reward, hideVotes: true
  });
  const detail = f.e.pickemEvents.detail(event);
  assert.equal(detail.matches[0].voteSummary, null);
  assert.equal(detail.matches[1].voteSummary.total, 1);
  const html = pickemBoard(f.e.pickemEvents.page().tours, detail, {
    escape: String, number: String, now: f.e.now(),
  });
  assert.match(html, /Vote counts appear when voting closes/);
  f.host("pickem-close", { pickem: p.id, expected: f.e.pickemEvents.match(p.id) });
  assert.equal(f.e.pickemEvents.detail(event).matches[0].voteSummary.total, 1);
});

test("older combined matchups aggregate draw and both teams independently, with standalone matches scoped by negative keys", (t) => {
  const f = fixture(t),
    { event } = f.host("pickem-event", {
      name: "Legacy",
      format: "double-4",
      teams: ["Alpha", "Beta", "Gamma", "Delta"],
    });
  const matches = f.e.pickemEvents.read(event).matches,
    p = matches[0];
  f.vote(0, p, "a", { scoreA: 2, scoreB: 0 });
  f.vote(1, p, "draw", { scoreA: 1, scoreB: 1 });
  f.vote(2, p, "b", { scoreA: 0, scoreB: 2 });
  f.vote(3, matches[1], "a", { scoreA: 2, scoreB: 0 });
  const detail = f.e.pickemEvents.detail(event);
  const linked = f.e.pickemEvents.detail(matches[1].id, "private-player-3", true);
  assert.deepEqual(linked.matches.map((match) => match.id), [matches[1].id]);
  assert.equal(linked.key, event);
  assert.equal(linked.matches[0].prediction, "a");
  assert.equal(linked.matches[0].voteSummary.total, 1);
  assert.equal(
    f.e.pickemEvents
      .page(1, "private-player-3")
      .tours.find((t) => t.key === event).participated,
    true,
  );
  assert.equal(
    f.e.pickemEvents
      .page(1, "private-player-4")
      .tours.find((t) => t.key === event).participated,
    false,
  );
  assert.deepEqual(detail.matches[0].voteSummary, {
    total: 3,
    choices: [
      { key: "a", team: p.team_a, votes: 1 },
      { key: "b", team: p.team_b, votes: 1 },
      { key: "draw", team: "Draw (1:1)", votes: 1 },
    ],
  });
  assert.equal(detail.matches[1].voteSummary.total, 1);
  assert.equal(detail.matches[2].voteSummary.total, 0);
  f.host("pickem", {
    title: "Single",
    tour: "Single",
    teamA: "One",
    teamB: "Two",
  });
  const single = f.e.one("SELECT * FROM pickems WHERE event_id IS NULL");
  f.vote(4, single, "b", { scoreA: 1, scoreB: 2 });
  assert.equal(
    f.e.pickemEvents
      .page(1, "private-player-4")
      .tours.find((t) => t.key === -single.id).participated,
    true,
  );
  assert.equal(
    f.e.pickemEvents
      .page(1, "private-player-0")
      .tours.find((t) => t.key === -single.id).participated,
    false,
  );
  assert.deepEqual(
    f.e.pickemEvents
      .detail(-single.id)
      .matches[0].voteSummary.choices.map((c) => c.votes),
    [0, 1],
  );
});
test("clearing picks after a reviewed team edit immediately resets the graph and summary voter total", (t) => {
  const f = fixture(t),
    p = f.create();
  f.vote(0, p, "Alpha");
  f.host("pickem-winner-edit", {
    pickem: p.id,
    expected: f.e.pickemEvents.match(p.id),
    name: "Updated",
    teams: ["New A", "New B"],
    ends: p.ends,
    winnerReward: 500,
    clearPredictions: true,
  });
  assert.equal(f.e.pickemEvents.page().tours[0].voters, 0);
  const summary = f.e.pickemEvents.detail(p.event_id).matches[0].voteSummary;
  assert.equal(summary.total, 0);
  assert.deepEqual(
    summary.choices.map((c) => c.team),
    ["New A", "New B"],
  );
});
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
test("vote chart shows counts, proportions and accessible labels, escapes names and handles zero votes", () => {
  const p = {
    mode: "tour",
    teams: JSON.stringify(["Alpha <script>", 'Beta "Quoted"']),
  };
  p.voteSummary = pickemVoteSummary(p, [
    { winner: "Alpha <script>", votes: 3 },
    { winner: 'Beta "Quoted"', votes: 1 },
  ]);
  const html = pickemVoteChart(p, { escape, number: String });
  assert.match(html, /4 voters/);
  assert.match(html, /3 votes · 75%/);
  assert.match(html, /1 vote · 25%/);
  assert.match(html, /<progress max="4" value="3"/);
  assert.match(html, /aria-valuetext=/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&quot;Quoted&quot;/);
  const zero = pickemVoteChart(
    { ...p, voteSummary: pickemVoteSummary(p) },
    { escape, number: String },
  );
  assert.match(zero, /No votes yet/);
  assert.match(zero, /0 voters/);
  assert.match(zero, /max="1" value="0"/);
  assert.doesNotMatch(zero, /NaN|Infinity/);
});
test("tour cards show total voters when collapsed and the chart for open, locked, settled and anonymous views", (t) => {
  const f = fixture(t),
    p = f.create();
  f.vote(0, p, "Alpha");
  const render = (detail) =>
    pickemBoard(f.e.pickemEvents.page().tours, detail, {
      escape,
      number: String,
      now: f.e.now(),
      signedIn: false,
    });
  assert.match(render(null), /1 voter/);
  assert.doesNotMatch(
    pickemBoard(f.e.pickemEvents.page(1, "private-player-0").tours, null, {
      escape,
      number: String,
      now: f.e.now(),
      signedIn: true,
    }),
    /pickem-participation/,
  );
  assert.doesNotMatch(render(null), /pickem-vote-chart/);
  assert.match(
    render(f.e.pickemEvents.detail(p.event_id)),
    /Vote Distribution/,
  );
  f.advance(900000);
  assert.match(
    render(f.e.pickemEvents.detail(p.event_id)),
    /Vote Distribution/,
  );
  f.host("settle", { pickem: p.id, winner: "Alpha", expectedTeams: p.teams });
  assert.match(render(f.e.pickemEvents.detail(p.event_id)), /1 vote · 100%/);
  const forPlayer = (id) =>
    pickemBoard(f.e.pickemEvents.page(1, id).tours, null, {
      escape,
      number: String,
      now: f.e.now(),
      signedIn: !!id,
    });
  assert.ok(
    forPlayer("private-player-0").includes(
      '>Won</span><span class="pill is-settled">Settled',
    ),
  );
  assert.doesNotMatch(
    forPlayer("private-player-4"),
    /pickem-participation|Did Not Participate/,
  );
  assert.doesNotMatch(forPlayer(null), /pickem-participation/);
});

test("results paginate independently of open tours and keep an odd final result", (t) => {
  const f = fixture(t);
  const settled = Array.from({length:21}, (_,i) => f.create("Finished " + i));
  f.advance(900000);
  for (const p of settled) f.host("settle", {pickem:p.id, winner:"Alpha", expectedTeams:p.teams});
  const open = f.create("Still open");
  const first = f.e.pickemEvents.page(1), last = f.e.pickemEvents.page(2);
  assert.ok(first.hasMore);
  assert.equal(first.tours.length, 21);
  assert.ok(first.tours.some(tour => tour.key === open.event_id));
  assert.deepEqual([...first.tours, ...last.tours].filter(tour => tour.settled).map(tour => tour.key),
    settled.map(p => p.event_id).reverse());
  assert.equal(last.hasMore, false);
});

test("directory and direct links agree about a viewer's win, loss, or unplayed result", (t) => {
  const f = fixture(t), p = f.create("No prize", {winnerReward:0});
  f.vote(0, p, "Alpha");
  f.vote(1, p, "Beta");
  f.advance(900000);
  f.host("settle", {pickem:p.id, winner:"Alpha", expectedTeams:p.teams});
  for (const [viewer, result] of [["private-player-0","won"],["private-player-1","lost"],["private-player-2",null],[null,null]]) {
    const detail = f.e.pickemEvents.detail(p.id, viewer, true);
    for (const tours of [f.e.pickemEvents.page(1,viewer).tours,tourSummaries(detail.matches,f.e.now())]) {
      const html = pickemBoard(tours,null,{escape:String,number:String,now:f.e.now(),signedIn:!!viewer});
      assert.equal(html.match(/data-pick-result="(\w+)"/)?.[1] ?? null, result);
      assert.match(html,/is-settled/);
    }
  }
});

test("graph choices preserve form values and drafts, and settled winner styling follows the result rather than the vote leader", () => {
  const p = {
    mode: "tour",
    teams: JSON.stringify(["A", "B"]),
    prediction: "A",
    voteSummary: {
      total: 5,
      choices: [
        { key: "A", team: "A", votes: 4 },
        { key: "B", team: "B", votes: 1 },
      ],
    },
  };
  const open = pickemVoteChart(p, {
    escape,
    number: String,
    selectable: true,
    selected: "B",
  });
  assert.match(open, /type="radio" name="winner" value="B" required checked/);
  assert.match(open, /pickem-vote-check/);
  assert.doesNotMatch(open, /<select|is-winner/);
  const settled = pickemVoteChart(
    { ...p, settled: 1, result_winner: "B" },
    { escape, number: String },
  );
  assert.match(settled, /class="pickem-vote-row is-winner"/);
  assert.match(settled, /pickem-winner-label/);
  assert.doesNotMatch(settled, /type="radio"/);
});

test("automatic picks serialize rapid changes, save only the last queued choice and report the latest save failure", async () => {
  let focused = null;
  const group = [
    { checked: false, focus: () => (focused = "A") },
    { checked: true, focus: () => (focused = "B") },
  ];
  focusPredictionField({ elements: { namedItem: () => group } }, "winner");
  assert.equal(focused, "B");
  focusPredictionField(null, "winner");
  const sent = [],
    saved = [],
    failed = [],
    releases = [];
  const choose = createPickemAutosave({
    send: (body) => {
      sent.push(body.winner);
      return new Promise((resolve, reject) =>
        releases.push({ resolve, reject }),
      );
    },
    saved: (body) => saved.push(body.winner),
    failed: (error) => failed.push(error.message),
  });
  const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  choose({ pickem: 1, winner: "A" }, "p");
  choose({ pickem: 1, winner: "B" }, "p");
  choose({ pickem: 1, winner: "C" }, "p");
  assert.deepEqual(sent, ["A"]);
  releases[0].resolve();
  await flush();
  assert.deepEqual(sent, ["A", "C"]);
  assert.deepEqual(saved, []);
  releases[1].resolve();
  await flush();
  assert.deepEqual(saved, ["C"]);
  choose({ pickem: 1, winner: "B" }, "p");
  releases[2].reject(Error("Voting Closed"));
  await flush();
  assert.deepEqual(failed, ["Voting Closed"]);
  choose({ pickem: 1, winner: "A" }, "p");
  releases[3].resolve();
  await flush();
  assert.deepEqual(saved, ["C", "A"]);
});
