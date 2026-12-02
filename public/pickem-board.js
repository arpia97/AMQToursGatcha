import { routeHref } from "./site-navigation.js";
import { pickemVoteChart, pickemParticipationTag, pickemShare, personalPickResult } from "./pickem-votes.js";
import { pickemOutcome } from "./pickem-formats.js";
import { winnerPredictionBody } from "./tour-winner.js";
import { winnerCard } from "./tour-winner-ui.js?v=pickem-vote-visibility";
import { countdownMarkup } from "./countdown.js";
export function tourSummaries(matches, now) {
  const groups = new Map();
  for (const p of matches) {
    const key = p.event_id || -p.id;
    let g = groups.get(key);
    if (!g)
      groups.set(
        key,
        (g = {
          key,
          name: p.tour,
          matches: 0,
          pairs: 0,
          rounds: new Set(),
          open: 0,
          settled: 0,
          nextEnds: null,
          newest: 0,
          format: p.mode === "tour" ? "winner" : null,
          participated: false,
          picks: 0,
          wins: 0,
        }),
      );
    g.matches++;
    if (p.prediction) {
      g.participated = true;
      g.picks++;
      if (personalPickResult(p) === "won") g.wins++;
    }
    if (p.mode === "pair") g.pairs++;
    g.rounds.add(p.round || 1);
    g.newest = Math.max(g.newest, p.id);
    if (p.settled) g.settled++;
    else if (p.ends > now) {
      g.open++;
      g.nextEnds = g.nextEnds === null ? p.ends : Math.min(g.nextEnds, p.ends);
    }
  }
  return [...groups.values()]
    .map((g) => ({ ...g, rounds: g.rounds.size }))
    .sort((a, b) => b.newest - a.newest);
}
export function predictionDraft(p, draft) {
  return draft?.teamA === p.team_a &&
    draft?.teamB === p.team_b &&
    (draft.mode || "match") === (p.mode || "match") &&
    (p.mode !== "tour" || draft.teams === p.teams)
    ? draft
    : {
        teamA: p.team_a,
        teamB: p.team_b,
        mode: p.mode || "match",
        ...(p.mode === "tour" ? { teams: p.teams } : {}),
        ...(p.mode === "pair"
          ? {
              result: p.prediction ? `${p.prediction_a}:${p.prediction_b}` : "",
            }
          : {}),
        winner: p.prediction || "",
        scoreA: p.prediction_a ?? "",
        scoreB: p.prediction_b ?? "",
      };
}
export function predictionBody(values) {
  if (values.mode === "tour") return winnerPredictionBody(values);
  if (Object.hasOwn(values, "result")) {
    if (!["2:0", "1:1", "0:2"].includes(values.result))
      throw Error("Choose 2:0, 1:1 or 0:2.");
    const [scoreA, scoreB] = values.result.split(":").map(Number),
      pickem = Number(values.pickem);
    if (!Number.isSafeInteger(pickem) || pickem < 1)
      throw Error("Choose a matchup.");
    return {
      pickem,
      winner: pickemOutcome(scoreA, scoreB, "pair"),
      scoreA,
      scoreB,
    };
  }
  if (!["a", "b"].includes(values.winner))
    throw Error("Choose a winning team.");
  if (
    [values.scoreA, values.scoreB].some(
      (v) => v === undefined || String(v).trim() === "",
    )
  )
    throw Error("Enter both predicted scores.");
  const pickem = Number(values.pickem),
    scoreA = Number(values.scoreA),
    scoreB = Number(values.scoreB);
  if (!Number.isSafeInteger(pickem) || pickem < 1)
    throw Error("Choose a match.");
  if (
    [scoreA, scoreB].some((v) => !Number.isSafeInteger(v) || v < 0 || v > 1000)
  )
    throw Error("Scores must be whole numbers from 0 to 1,000.");
  if (
    scoreA === scoreB ||
    (values.winner === "a" ? scoreA < scoreB : scoreB < scoreA)
  )
    throw Error("Scores must agree with the selected winner.");
  return { pickem, winner: values.winner, scoreA, scoreB };
}
function predictionCells(p, draft, form, e, open, label) {
  if (p.mode === "pair")
    return (
      '<td colspan="2" class="pair-result-cell">' +
      (open
        ? '<select name="result" form="' +
          form +
          '" required aria-label="Two-game result: ' +
          label +
          '"><option value="">Choose result…</option>' +
          ["2:0", "1:1", "0:2"]
            .map(
              (v) =>
                '<option value="' +
                v +
                '" ' +
                (draft.result === v ? "selected" : "") +
                ">" +
                v.replace(":", " : ") +
                "</option>",
            )
            .join("") +
          "</select>"
        : p.prediction
          ? p.prediction_a + " : " + p.prediction_b
          : "—") +
      "</td>"
    );
  const winner = open
    ? '<select name="winner" form="' +
      form +
      '" required aria-label="Winner: ' +
      label +
      '"><option value="">Choose…</option><option value="a" ' +
      (draft.winner === "a" ? "selected" : "") +
      ">" +
      e(p.team_a) +
      '</option><option value="b" ' +
      (draft.winner === "b" ? "selected" : "") +
      ">" +
      e(p.team_b) +
      "</option></select>"
    : p.prediction
      ? e(p.prediction === "a" ? p.team_a : p.team_b)
      : "—";
  const scoreInput = (name, value, team) =>
    '<input name="' +
    name +
    '" form="' +
    form +
    '" type="number" min="0" max="1000" step="1" required value="' +
    e(value) +
    '" aria-label="' +
    e(team) +
    ' predicted score">';
  const scores = open
    ? '<div class="pickem-score">' +
      scoreInput("scoreA", draft.scoreA, p.team_a) +
      "<span>:</span>" +
      scoreInput("scoreB", draft.scoreB, p.team_b) +
      "</div>"
    : p.prediction
      ? p.prediction_a + " : " + p.prediction_b
      : "—";
  return (
    "<td>" + winner + '</td><td class="pickem-score-cell">' + scores + "</td>"
  );
}
export function pickemBoard(
  tours,
  detail,
  { escape: e, number: n, now, drafts = {}, signedIn = true, focused = false },
) {
  const deadline = (p) =>
    new Date(p.ends).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Seoul",
    }) + " KST";
  const rows =
    detail?.matches
      .map((p) => {
        if (p.mode === "tour") return "";
        const open = !p.settled && p.ends > now,
          draft = predictionDraft(p, drafts[p.id]),
          form = "tour-prediction-" + p.id;
        const status = p.settled ? "Settled" : open ? "Open" : "Locked";
        const label = e(p.team_a + " vs " + p.team_b);
        return (
          '<tr class="pickem-table-row"' + (signedIn && p.settled && p.prediction ? ' data-pick-result="' + personalPickResult(p) + '"' : '') + ' title="' +
          e(
            deadline(p) +
              " · " +
              n(p.winner_reward) +
              " winner · " +
              n(p.score_reward) +
              " per exact team score",
          ) +
          '"><td class="round-number">' +
          (p.round || 1) +
          '</td><th scope="row" class="match-name">' +
          '<a href="' + routeHref("pickems/" + p.id) + '">' + label + "</a>" +
          (p.voteSummary === null
            ? '<small class="form-hint">Vote counts appear when voting closes.</small>'
            : '<details class="pickem-vote-details"><summary>' +
              n(p.voteSummary?.total || 0) +
              (p.voteSummary?.total === 1 ? " voter" : " voters") +
              " · View Votes</summary>" +
              pickemVoteChart(p, { escape: e, number: n }) +
              "</details>") +
          "</th>" +
          predictionCells(p, draft, form, e, open, label) +
          '<td class="pickem-state" title="' +
          e(deadline(p)) +
          '"><span class="' +
          (p.settled ? "is-settled" : open ? "ledger-positive" : "muted") +
          '">' +
          status +
          "</span>" +
          (p.settled
            ? "<small>" + p.result_a + " : " + p.result_b + "</small>"
            : open
              ? "<small>" +
                countdownMarkup(p.ends, { now, ended: "Locked" }) +
                "</small>"
              : "") +
          '</td><td class="pickem-confirm">' +
          (open
            ? '<form id="' +
              form +
              '" data-inline-prediction="' +
              p.id +
              '"><input type="hidden" name="pickem" value="' +
              p.id +
              '"><button class="button secondary" ' +
              (signedIn
                ? 'type="submit"'
                : 'type="button" data-action="account"') +
              ">" +
              (signedIn ? "Confirm" : "Sign in") +
              '</button><div class="form-error" role="alert"></div></form>'
            : p.prediction
              ? '<span class="form-hint">Submitted</span>'
              : "—") +
          (!focused && detail.matches.length > 1 ? pickemShare(p.id) : "") +
          "</td></tr>"
        );
      })
      .join("") || "";
  return (
    '<div class="pickem-tours">' +
    tours
      .map((t) => {
        if (t.format === "winner")
          return winnerCard(t, detail, {
            escape: e,
            number: n,
            now,
            drafts,
            signedIn,
            focused,
          });
        const expanded = detail?.key === t.key;
        const pairMode =
          t.pairs === t.matches ||
          (expanded && detail.matches.every((p) => p.mode === "pair"));
        const label = t.open
          ? "OPEN"
          : t.settled === t.matches
            ? "SETTLED"
            : "LOCKED · awaiting results";
        let table = "";
        if (expanded) {
          const terms = [
            ...new Map(
              detail.matches.map((p) => [
                p.winner_reward + ":" + p.score_reward,
                [p.winner_reward, p.score_reward],
              ]),
            ).values(),
          ];
          const rewardText =
            terms.length === 1 && pairMode
              ? "✦ " +
                n(terms[0][0] + 2 * terms[0][1]) +
                " for the correct two-game result"
              : terms.length === 1
                ? "✦ " +
                  n(terms[0][0]) +
                  " winner · ✦ " +
                  n(terms[0][1]) +
                  " per exact team score"
                : "Rewards vary by match; hover a match for details.";
          table =
            '<div class="tour-rounds" id="tour-rounds-' +
            t.key +
            '"><div class="pickem-table-note"><span>' +
            rewardText +
            "</span>" +
            (t.nextEnds
              ? '<span title="' +
                e(deadline({ ends: t.nextEnds })) +
                '">' +
                countdownMarkup(t.nextEnds, {
                  now,
                  prefix: "Next deadline: ",
                  ended: "Locked",
                }) +
                "</span>"
              : "") +
            '</div><div class="table-wrap pickem-table-wrap"><table class="pickem-table"><thead><tr><th>' +
            (pairMode ? "Group" : "Rd") +
            "</th><th>Match</th>" +
            (pairMode
              ? '<th colspan="2">Two-Game Result (A : B)</th>'
              : "<th>Your Winner</th><th>Score A : B</th>") +
            "<th>Status / Result</th><th>Submit</th></tr></thead><tbody>" +
            rows +
            "</tbody></table></div>" +
            (detail.byes || [])
              .map(
                (b) =>
                  '<p class="form-hint">Round ' +
                  b.round +
                  " · " +
                  e(b.team) +
                  " receives a bye</p>",
              )
              .join("") +
            "</div>";
        }
        return (
          '<article class="pickem tour-card"><div class="tour-summary"><div><span class="eyebrow">TOUR PICK’EMS</span><h3 title="' + e(t.name) + '">' +
          e(t.name) +
          '</h3><p class="form-hint">' +
          t.rounds +
          (pairMode
            ? t.rounds === 1
              ? " group · "
              : " groups · "
            : t.rounds === 1
              ? " round · "
              : " rounds · ") +
          t.matches +
          (pairMode
            ? t.matches === 1
              ? " matchup · "
              : " matchups · "
            : t.matches === 1
              ? " match · "
              : " matches · ") +
          t.open +
          " open · " +
          t.settled +
          ' settled</p></div><span class="pickem-status-tags">' +
          pickemParticipationTag(
            t.participated ??
              (expanded ? detail.matches.some((p) => !!p.prediction) : null),
            { signedIn, settled: t.settled === t.matches, picks: t.picks, wins: t.wins },
          ) +
          '<span class="pill ' +
          (t.open ? "live" : t.settled === t.matches ? "is-settled" : "") +
          '">' +
          label +
          '</span></span>' + (focused ? "" :
          '<button class="button secondary" data-action="pickem-tour" data-id="' +
          t.key +
          '" aria-expanded="' +
          expanded +
          '" aria-controls="tour-rounds-' +
          t.key +
          '">' +
          (expanded ? "Hide rounds ↑" : "View all rounds →") +
          "</button>") + "</div>" +
          table +
          (t.matches === 1 ? pickemShare(t.newest) : "") +
          "</article>"
        );
      })
      .join("") +
    "</div>"
  );
}
