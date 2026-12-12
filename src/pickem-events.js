import { pickemVoteSummary } from "../public/pickem-votes.js";
import {
  PICKEM_WINNER_REWARD,
  PICKEM_PARTICIPATION_REWARD,
  PICKEM_WINDOW,
  PICKEM_REOPEN_WINDOW,
  tourWinnerRewardDefault,
} from "../public/site-defaults.js";
import { winnerTeams, pickemTeams } from "../public/tour-winner.js";
import { fail, integer, text } from "./engine.js";
import {
  validateTeams,
  pickemRounds,
  swissRound,
} from "../public/pickem-formats.js";

function participationReward(p) {
  if (p.mode === "tour") {
    if (p.id === 291 && p.event_id === 280) return 142;
    if (p.id === 317 && p.event_id === 306) return 137;
  }
  return PICKEM_PARTICIPATION_REWARD;
}

export class PickemEvents {
  constructor(e) {
    this.e = e;
    e.run(
      "CREATE TABLE IF NOT EXISTS pickem_events(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,format TEXT NOT NULL,teams TEXT NOT NULL,created INTEGER NOT NULL)",
    );
    const columns = e.all("PRAGMA table_info(pickems)");
    for (const [name, type] of [
      ["event_id", "INTEGER"],
      ["round", "INTEGER"],
      ["mode", "TEXT NOT NULL DEFAULT 'match'"],
      ["teams", "TEXT"],
      ["result_winner", "TEXT"],
      ["hide_votes", "INTEGER NOT NULL DEFAULT 0"],
    ])
      if (!columns.some((c) => c.name === name))
        e.run(`ALTER TABLE pickems ADD COLUMN ${name} ${type}`);
    e.run(
      "CREATE INDEX IF NOT EXISTS pickem_event_round ON pickems(event_id,round,id)",
    );
    e.run(
      "CREATE TABLE IF NOT EXISTS pickem_byes(event_id INTEGER NOT NULL,round INTEGER NOT NULL,team TEXT NOT NULL,PRIMARY KEY(event_id,round),UNIQUE(event_id,team))",
    );
  }
  publish(event, rounds, deadlines, b, startRound = 1) {
    const e = this.e;
    deadlines ??= rounds.map(() => null);
    if (!Array.isArray(deadlines) || deadlines.length !== rounds.length)
      fail("Set a deadline for each round.");
    const winner = integer(b.winnerReward ?? PICKEM_WINNER_REWARD, 0, 100000),
      score = integer(b.scoreReward ?? 500, 0, 100000);
    const ends = deadlines.map((d) =>
      integer(
        d ?? e.now() + PICKEM_WINDOW,
        e.now() + 60000,
        e.now() + 90 * 86400000,
      ),
    );
    if (ends.some((d, i) => i && d < ends[i - 1]))
      fail("Round deadlines must be in chronological order.");
    let count = 0;
    rounds.forEach((pairs, i) =>
      pairs.forEach(([a, c]) => {
        e.run(
          "INSERT INTO pickems(title,tour,team_a,team_b,ends,winner_reward,score_reward,event_id,round,mode,hide_votes) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          `${event.name} · ${event.format === "double-4" ? "Group" : "Round"} ${startRound + i} · ${a} vs ${c}`,
          event.name,
          a,
          c,
          ends[i],
          winner,
          score,
          event.id,
          startRound + i,
          event.format === "double-4" ? "pair" : "match",
          Number(b.hideVotes === true),
        );
        count++;
      }),
    );
    return {
      message: `Published ${count} pick’ems across ${rounds.length} ${event.format === "double-4" ? "prediction group" : "round"}${rounds.length === 1 ? "" : "s"}.`,
      event: event.id,
    };
  }
  predictWinner(player, p, b) {
    if (b.expectedTeams !== p.teams)
      fail("The team list changed. Reload this tour and choose again.", 409);
    if (!pickemTeams(p).includes(b.winner))
      fail("Choose one of this tour’s teams.");
    this.e.run(
      "INSERT INTO predictions VALUES(?,?,?,?,?) ON CONFLICT(pickem,player) DO UPDATE SET winner=excluded.winner,score_a=0,score_b=0",
      p.id,
      player,
      b.winner,
      0,
      0,
    );
    return {
      message:
        "Tour winner saved. You can change your pick until voting closes.",
    };
  }
  payReward(p, player, amount, participationOnly) {
    const reason = (participationOnly ? "Pick’em participation: " : "Pick’em: ") + p.title;
    if (this.e.wallet(player, amount, reason, true) === false) return;
    // The ledger insert and its inbox trigger run in the same settlement transaction.
    // SQLite restores the ledger rowid after the trigger completes.
    this.e.run(`UPDATE player_notices SET metadata=json_set(metadata,'$.pickem',?,'$.title',?)
      WHERE event_key='inbox:credit-reward:'||last_insert_rowid()||':'||?`, p.id, p.title, player);
  }
  settleWinner(p, b) {
    if (b.expectedTeams !== p.teams)
      fail("The team list changed. Reload before posting the winner.", 409);
    if (!pickemTeams(p).includes(b.winner))
      fail("Choose the winning team from this tour.");
    const participation = participationReward(p);
    for (const v of this.e.all(
      "SELECT player,winner FROM predictions WHERE pickem=?",
      p.id,
    )) {
      if (v.winner === b.winner) {
        if (p.winner_reward)
          this.payReward(p, v.player, p.winner_reward, false);
      } else if (participation > 0) {
        this.payReward(p, v.player, participation, true);
      }
    }
    this.e.run(
      "UPDATE pickems SET settled=1,result_winner=? WHERE id=?",
      b.winner,
      p.id,
    );
    return {
      message: "Tour winner posted and correct-winner rewards distributed.",
    };
  }
  read(id) {
    const e = this.e,
      event = e.one("SELECT * FROM pickem_events WHERE id=?", integer(id, 1));
    if (!event) fail("Pick’em event not found.", 404);
    return {
      ...event,
      teams: JSON.parse(event.teams),
      matches: e.all(
        "SELECT p.*,(SELECT count(*) FROM predictions v WHERE v.pickem=p.id) AS votes FROM pickems p WHERE event_id=? ORDER BY round,id",
        event.id,
      ),
      byes: e.all(
        "SELECT team,round FROM pickem_byes WHERE event_id=? ORDER BY round",
        event.id,
      ),
    };
  }
  page(page = 1, player = null) {
    const e = this.e;
    integer(page, 1, 10000);
    const now = e.now();
    const rows = e.all(
      `WITH tours AS (SELECT CASE WHEN p.event_id IS NULL THEN -p.id ELSE p.event_id END AS key,
      COALESCE(ev.name,p.tour) AS name,ev.format,COUNT(*) AS matches,SUM(CASE WHEN p.mode='pair' THEN 1 ELSE 0 END) AS pairs,
      COUNT(DISTINCT COALESCE(p.round,1)) AS rounds,SUM(p.settled) AS settled,
      SUM(CASE WHEN p.settled=0 AND p.ends>? THEN 1 ELSE 0 END) AS open,
      MIN(CASE WHEN p.settled=0 AND p.ends>? THEN p.ends END) AS nextEnds,
      MAX(p.id) AS newest,MAX(CASE WHEN viewer.player IS NOT NULL THEN 1 ELSE 0 END) AS participated,
      COUNT(viewer.player) AS picks,
      SUM(CASE WHEN p.settled AND viewer.winner = CASE
        WHEN p.mode='tour' THEN p.result_winner
        WHEN p.result_a>p.result_b THEN 'a' WHEN p.result_a<p.result_b THEN 'b'
        WHEN p.result_a=p.result_b THEN 'draw' END THEN 1 ELSE 0 END) AS wins,
      CASE WHEN ev.format='winner' AND (p.hide_votes=0 OR p.settled=1 OR p.ends<=?)
        THEN p.id END AS voterKey FROM pickems p LEFT JOIN pickem_events ev ON ev.id=p.event_id
      LEFT JOIN predictions viewer ON viewer.pickem=p.id AND viewer.player=?
      GROUP BY CASE WHEN p.event_id IS NULL THEN -p.id ELSE p.event_id END),
      results AS (SELECT * FROM tours WHERE matches=settled ORDER BY newest DESC LIMIT 21 OFFSET ?),
      pending AS (SELECT * FROM tours WHERE matches>settled ORDER BY newest DESC LIMIT 21 OFFSET ?)
      SELECT visible.*,CASE WHEN voterKey IS NOT NULL THEN
        (SELECT count(*) FROM predictions v WHERE v.pickem=visible.voterKey) END AS voters
      FROM (SELECT * FROM pending UNION ALL SELECT * FROM results) visible ORDER BY newest DESC`,
      now,
      now,
      now,
      player || "",
      (page - 1) * 20,
      (page - 1) * 20,
    );
    const pending = rows.filter(row => row.settled < row.matches);
    const results = rows.filter(row => row.settled === row.matches);
    return {
      tours: [...pending.slice(0, 20), ...results.slice(0, 20)]
        .sort((a, b) => b.newest - a.newest)
        .map(({voterKey,...row}) => ({
          ...row,
          participated: player ? !!row.participated : null,
        })),
      page,
      hasMore: pending.length > 20 || results.length > 20,
    };
  }
  detail(key, player, single = false) {
    const e = this.e;
    if (single && (!Number.isSafeInteger(key) || key < 1)) fail("Pick’em not found.", 404);
    if (!single) integer(key, -100000000, 100000000);
    if (!key) fail("Choose a pick’em tour.");
    const where = single ? "p.id=?" : key > 0 ? "p.event_id=?" : "p.id=? AND p.event_id IS NULL";
    const matches = e.all(
      `SELECT p.*,v.winner AS prediction,v.score_a AS prediction_a,v.score_b AS prediction_b
      FROM pickems p LEFT JOIN predictions v ON v.pickem=p.id AND v.player=?
      WHERE ${where} ORDER BY p.round,p.id`,
      player || "",
      Math.abs(key),
    );
    if (!matches.length) fail("Pick’em tour not found.", 404);
    const now = e.now();
    const tallies = e.all(
      "SELECT v.pickem,v.winner,count(*) AS votes FROM predictions v JOIN pickems p ON p.id=v.pickem WHERE " +
        where +
        " AND (p.hide_votes=0 OR p.settled=1 OR p.ends<=?) GROUP BY v.pickem,v.winner",
      Math.abs(key),
      now,
    );
    const grouped = new Map();
    for (const row of tallies) {
      if (!grouped.has(row.pickem)) grouped.set(row.pickem, []);
      grouped.get(row.pickem).push(row);
    }
    if (single) key = matches[0].event_id || -matches[0].id;
    const event =
      key > 0
        ? e.one("SELECT name,format FROM pickem_events WHERE id=?", key)
        : null;
    return {
      key,
      name: event?.name || matches[0].tour,
      format: event?.format || null,
      matches: matches.map((p) => ({
        ...p,
        participation_reward: participationReward(p),
        voteSummary: p.hide_votes && !p.settled && p.ends > now
          ? null
          : pickemVoteSummary(p, grouped.get(p.id) || []),
      })),
      byes:
        !single && key > 0
          ? e.all(
              "SELECT team,round FROM pickem_byes WHERE event_id=? ORDER BY round",
              key,
            )
          : [],
    };
  }
  match(id) {
    const p = this.e.one(
      "SELECT p.*,(SELECT count(*) FROM predictions v WHERE v.pickem=p.id) AS votes FROM pickems p WHERE p.id=?",
      integer(id, 1),
    );
    if (!p) fail("Pick’em not found.", 404);
    return p;
  }
  assertUnchanged(p, expected) {
    const fields = [
      "id",
      "title",
      "tour",
      "team_a",
      "team_b",
      "ends",
      "winner_reward",
      "score_reward",
      "settled",
      "votes",
      "mode",
    ];
    if (!expected || fields.some((k) => p[k] !== expected[k]) ||
        (Object.hasOwn(expected, "hide_votes") && p.hide_votes !== expected.hide_votes))
      fail("This pick’em changed. Reload it and review again.", 409);
    if (p.mode === "tour" && p.teams !== expected.teams)
      fail("The team list changed. Reload it and review again.", 409);
    if (p.settled)
      fail(
        "Settled pick’ems cannot be edited or deleted because rewards have been paid.",
        409,
      );
  }
  action(action, b) {
    const e = this.e;
    if (["pickem-extend", "pickem-close"].includes(action)) {
      const p = this.match(b.pickem);
      // New votes don't make a timer-only edit stale; preserve every pick.
      this.assertUnchanged(p, { ...b.expected, votes: p.votes });
      if (p.ends <= e.now()) fail("Voting is closed. Reopen it to start a new timer.", 409);
      const minutes = action === "pickem-extend"
        ? integer(b.minutes ?? PICKEM_REOPEN_WINDOW / 60000, 1, 90 * 24 * 60) : 0;
      const ends = action === "pickem-close" ? e.now()
        : integer(p.ends + minutes * 60000, e.now() + 1, e.now() + 90 * 86400000);
      e.run("UPDATE pickems SET ends=? WHERE id=?", ends, p.id);
      return { pickem: p.id, ends, message: action === "pickem-close"
        ? "Voting closed. Existing picks kept."
        : `Voting extended by ${minutes} minute${minutes === 1 ? "" : "s"}. Existing picks kept.` };
    }
    const canonicalAlias = (name) =>
      e.one(
        "SELECT p.name FROM players p LEFT JOIN account_aliases a ON a.player=p.id WHERE p.id NOT IN (SELECT tour_id FROM tour_account_links) AND (a.alias=? OR lower(p.name)=?) ORDER BY p.id LIMIT 1",
        name.toLowerCase(),
        name.toLowerCase(),
      )?.name || name;
    if (action === "pickem-reopen") {
      const p = this.match(b.pickem);
      this.assertUnchanged(p, b.expected);
      if (p.ends > e.now())
        fail("Voting is already open. Edit its deadline to extend it.", 409);
      const minutes = integer(
          b.minutes ?? PICKEM_REOPEN_WINDOW / 60000,
          1,
          90 * 24 * 60,
        ),
        ends = e.now() + minutes * 60000;
      e.run("UPDATE pickems SET ends=? WHERE id=?", ends, p.id);
      return {
        message:
          "Voting reopened for " +
          minutes +
          " minute" +
          (minutes === 1 ? "" : "s") +
          ". Existing picks kept.",
        pickem: p.id,
        ends,
      };
    }
    if (action === "pickem-winner") {
      const teams = winnerTeams(b.teams, canonicalAlias),
        name = text(b.name, 1000000),
        ends = integer(
          b.ends ?? e.now() + PICKEM_WINDOW,
          e.now() + 60000,
          e.now() + 90 * 86400000,
        ),
        reward = integer(b.winnerReward ?? tourWinnerRewardDefault(teams.length), 0, 100000);
      e.run(
        "INSERT INTO pickem_events(name,format,teams,created) VALUES(?,'winner',?,?)",
        name,
        JSON.stringify(teams),
        e.now(),
      );
      const event = e.one("SELECT last_insert_rowid() AS id").id;
      e.run(
        "INSERT INTO pickems(title,tour,team_a,team_b,ends,winner_reward,score_reward,event_id,round,mode,teams,hide_votes) VALUES(?,?,?,?,?,?,0,?,1,'tour',?,?)",
        name,
        name,
        teams[0],
        teams[1],
        ends,
        reward,
        event,
        JSON.stringify(teams),
        Number(b.hideVotes === true),
      );
      return { message: "Tour winner pick’em published.", event, pickem: e.one("SELECT last_insert_rowid() AS id").id };
    }
    if (action === "pickem-winner-edit") {
      const p = this.match(b.pickem);
      this.assertUnchanged(p, b.expected);
      if (p.mode !== "tour") fail("Choose a tour-winner pick’em.");
      const teams = winnerTeams(b.teams, canonicalAlias),
        name = text(b.name, 1000000),
        ends =
          b.ends === p.ends
            ? p.ends
            : integer(b.ends, e.now() + 60000, e.now() + 90 * 86400000),
        reward = integer(b.winnerReward ?? p.winner_reward, 0, 100000);
      const changed =
        JSON.stringify([...teams].sort()) !==
        JSON.stringify([...pickemTeams(p)].sort());
      if (changed && p.votes && b.clearPredictions !== true)
        fail(
          "Changing teams clears existing picks. Confirm this before saving.",
          409,
        );
      if (changed) e.run("DELETE FROM predictions WHERE pickem=?", p.id);
      e.run(
        "UPDATE pickems SET title=?,tour=?,team_a=?,team_b=?,ends=?,winner_reward=?,score_reward=0,teams=?,hide_votes=? WHERE id=?",
        name,
        name,
        teams[0],
        teams[1],
        ends,
        reward,
        JSON.stringify(teams),
        b.hideVotes === undefined ? p.hide_votes : Number(b.hideVotes === true),
        p.id,
      );
      e.run(
        "UPDATE pickem_events SET name=?,teams=? WHERE id=?",
        name,
        JSON.stringify(teams),
        p.event_id,
      );
      return { message: "Tour pick’em updated." };
    }
    if (action === "pickem-combine") {
      const event = this.read(b.event);
      if (event.format !== "double-4")
        fail("Choose a four-team double-round-robin tour.");
      if (event.matches.length && event.matches.every((p) => p.mode === "pair"))
        return {
          message: "This tour already uses combined matchup results.",
          event: event.id,
        };
      if (b.confirmation !== `COMBINE TOUR ${event.id}`)
        fail("Confirm conversion to combined matchup results.");
      if (
        !Array.isArray(b.expectedMatches) ||
        b.expectedMatches.length !== event.matches.length
      )
        fail("The tour changed. Reload it and review again.", 409);
      for (const p of event.matches)
        this.assertUnchanged(
          p,
          b.expectedMatches.find((x) => x.id === p.id),
        );
      const votes = event.matches.reduce((n, p) => n + p.votes, 0);
      if (votes && b.clearPredictions !== true)
        fail(
          "Combining matchups replaces the old prediction format. Confirm clearing existing predictions first.",
          409,
        );
      const pairKey = (p) => JSON.stringify([p.team_a, p.team_b].sort()),
        groups = new Map();
      for (const p of event.matches) {
        const key = pairKey(p);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(p);
      }
      const expectedPairs = pickemRounds("double-4", event.teams)
        .flat()
        .map(([a, c]) => pairKey({ team_a: a, team_b: c }));
      if (
        groups.size !== 6 ||
        event.matches.length !== 12 ||
        expectedPairs.some((key) => !groups.has(key))
      )
        fail(
          "Conversion needs the original twelve matches, with each team pairing appearing twice.",
        );
      for (const rows of groups.values()) {
        const [a, c] = rows;
        if (
          rows.length !== 2 ||
          a.mode !== "match" ||
          c.mode !== "match" ||
          a.team_a !== c.team_b ||
          a.team_b !== c.team_a
        )
          fail(
            "Both legs must have matching reversed team names before combining.",
          );
        if (
          a.winner_reward !== c.winner_reward ||
          a.score_reward !== c.score_reward
        )
          fail("Make both legs’ rewards equal before combining.");
      }
      e.run(
        "DELETE FROM predictions WHERE pickem IN (SELECT id FROM pickems WHERE event_id=?)",
        event.id,
      );
      for (const [a, c] of groups.values()) {
        e.run(
          "UPDATE pickems SET mode='pair',ends=?,title=?,hide_votes=? WHERE id=?",
          Math.min(a.ends, c.ends),
          `${event.name} · Group ${a.round} · ${a.team_a} vs ${a.team_b}`,
          Math.max(a.hide_votes, c.hide_votes),
          a.id,
        );
        e.run("DELETE FROM pickems WHERE id=?", c.id);
      }
      return {
        message:
          "Combined into six matchup pick’ems. Choose 2:0, 1:1 or 0:2 for each pair.",
        event: event.id,
      };
    }
    if (action === "pickem-event-edit") {
      const event = e.one(
        "SELECT * FROM pickem_events WHERE id=?",
        integer(b.event, 1),
      );
      if (!event) fail("Pick’em tour not found.", 404);
      if (event.name !== b.expectedName)
        fail("The tour name changed. Reload it and review again.", 409);
      const name = text(b.name, 100);
      e.run("UPDATE pickem_events SET name=? WHERE id=?", name, event.id);
      const prefix = event.name + " · ";
      e.run(
        "UPDATE pickems SET tour=?,title=CASE WHEN instr(title,?)=1 THEN ?||substr(title,length(?)+1) ELSE title END WHERE event_id=?",
        name,
        prefix,
        name + " · ",
        prefix,
        event.id,
      );
      return { message: "Tour name updated." };
    }
    if (action === "pickem-edit" || action === "pickem-delete") {
      const p = this.match(b.pickem);
      this.assertUnchanged(p, b.expected);
      if (action === "pickem-delete") {
        if (b.confirmation !== `DELETE PICKEM ${p.id}`)
          fail("Confirm deletion of this pick’em.");
        e.run("DELETE FROM predictions WHERE pickem=?", p.id);
        e.run("DELETE FROM pickems WHERE id=?", p.id);
        if (p.mode === "tour")
          e.run("DELETE FROM pickem_events WHERE id=?", p.event_id);
        return {
          message:
            "Pick’em deleted. Its predictions were removed; no credits were changed.",
        };
      }
      if (p.mode === "tour")
        fail("Use the tour-winner editor for this pick’em.");
      const title = text(b.title),
        teamA = text(b.teamA, 100),
        teamB = text(b.teamB, 100);
      if (teamA.toLowerCase() === teamB.toLowerCase())
        fail("Choose two different teams.");
      const ends =
        b.ends === p.ends
          ? p.ends
          : integer(b.ends, e.now() + 60000, e.now() + 90 * 86400000);
      const winner = integer(b.winnerReward, 0, 100000),
        score = integer(b.scoreReward, 0, 100000);
      const changedTeams = teamA !== p.team_a || teamB !== p.team_b;
      if (changedTeams && p.votes && b.clearPredictions !== true)
        fail(
          "Changing teams clears existing predictions. Confirm this before saving.",
          409,
        );
      if (changedTeams) e.run("DELETE FROM predictions WHERE pickem=?", p.id);
      e.run(
        "UPDATE pickems SET title=?,team_a=?,team_b=?,ends=?,winner_reward=?,score_reward=?,hide_votes=? WHERE id=?",
        title,
        teamA,
        teamB,
        ends,
        winner,
        score,
        b.hideVotes === undefined ? p.hide_votes : Number(b.hideVotes === true),
        p.id,
      );
      return { message: "Pick’em updated." };
    }
    if (action === "pickem-event-delete") {
      const event = this.read(b.event);
      if (event.matches.some((p) => p.settled))
        fail(
          "A tour with settled pick’ems cannot be deleted because rewards have been paid.",
          409,
        );
      const ids = event.matches.map((p) => p.id);
      const votes = event.matches.reduce((n, p) => n + p.votes, 0);
      if (
        JSON.stringify(ids) !== JSON.stringify(b.expectedIds) ||
        votes !== b.expectedVotes
      )
        fail("The tour changed. Reload it and review deletion again.", 409);
      if (b.confirmation !== `DELETE TOUR ${event.id}`)
        fail("Confirm deletion of this tour.");
      e.run(
        "DELETE FROM predictions WHERE pickem IN (SELECT id FROM pickems WHERE event_id=?)",
        event.id,
      );
      e.run("DELETE FROM pickems WHERE event_id=?", event.id);
      e.run("DELETE FROM pickem_byes WHERE event_id=?", event.id);
      e.run("DELETE FROM pickem_events WHERE id=?", event.id);
      return { message: "Tour pick’ems deleted. No credits were changed." };
    }
    if (action === "pickem-event") {
      const teams = validateTeams(b.format, b.teams),
        name = text(b.name, 100);
      const swiss = b.format === "swiss" ? swissRound(teams) : null;
      const rounds = swiss ? [swiss.pairs] : pickemRounds(b.format, teams);
      e.run(
        "INSERT INTO pickem_events(name,format,teams,created) VALUES(?,?,?,?)",
        name,
        b.format,
        JSON.stringify(teams),
        e.now(),
      );
      const event = e.one(
        "SELECT * FROM pickem_events WHERE id=last_insert_rowid()",
      );
      if (swiss?.bye)
        e.run("INSERT INTO pickem_byes VALUES(?,1,?)", event.id, swiss.bye);
      return this.publish(event, rounds, b.deadlines, b);
    }
    if (action !== "pickem-swiss-round") return null;
    const event = e.one(
      "SELECT * FROM pickem_events WHERE id=?",
      integer(b.event, 1),
    );
    if (event?.format !== "swiss") fail("Choose a Swiss event.");
    const matches = e.all(
      "SELECT * FROM pickems WHERE event_id=? ORDER BY round,id",
      event.id,
    );
    const round = Math.max(0, ...matches.map((m) => m.round)) + 1;
    if (b.expectedRound !== round)
      fail("The Swiss event changed. Prepare this round again.", 409);
    const teams = JSON.parse(event.teams);
    if (round > teams.length - (teams.length % 2 ? 0 : 1))
      fail("All possible rematch-free rounds have been played.");
    const { pairs, bye } = swissRound(
      teams,
      matches,
      e.all(
        "SELECT team,round FROM pickem_byes WHERE event_id=? ORDER BY round",
        event.id,
      ),
    );
    if (
      JSON.stringify(pairs) !== JSON.stringify(b.expectedPairs) ||
      (b.expectedBye ?? null) !== (bye ?? null)
    )
      fail("Swiss results or pairings changed. Review this round again.", 409);
    if (bye)
      e.run("INSERT INTO pickem_byes VALUES(?,?,?)", event.id, round, bye);
    const hideVotes = b.hideVotes ?? matches.some(p => p.round === round - 1 && p.hide_votes);
    return this.publish(event, [pairs], b.deadlines, { ...b, hideVotes }, round);
  }
}
