function accountLockPanels(players, e) {
  const accounts = players.filter(p => p.id !== "368");
  const locked = accounts.filter(p => p.account_locked);
  const available = accounts.filter(p => !p.account_locked);
  const picker = (label, options) => `<label>${label}<select name="player" required>
    <option value="">Choose a player</option>${options.map(p => `<option value="${e(p.id)}">${e(p.name)} (${e(p.tourId || p.id)})</option>`).join("")}</select></label>`;
  return `<section class="host-panel"><h2>Unlock Account</h2>${locked.length
    ? `<p>Registered players can sign in again with their existing password after an unlock.</p>
      <form id="account-unlock" class="stack">${picker("Locked player", locked)}<button class="button" type="submit">Unlock Account</button></form>`
    : '<p>No locked accounts.</p>'}</section>
    <section class="host-panel"><h2>Lock Account</h2><p>Locking blocks access and rewards, closes open listings, and returns held items and bids.</p>${available.length
    ? `<form id="account-lock" class="stack">${picker("Player", available)}<button class="button secondary" type="submit">Lock Account</button></form>`
    : '<p>No accounts available to lock.</p>'}</section>`;
}

export function accessPanel(state, e) {
  const hosts = state.players.filter((p) => p.is_admin);
  const eligible = state.players.filter(p => !p.is_admin && p.id !== "368" && (p.registered || p.is_quiz_maker));
  const makers = eligible.filter(p => p.is_quiz_maker);
  const quizAccess = `<section class="host-panel"><h2>Quiz Maker Access</h2><p>Quiz Makers can manage quizzes in Content &amp; Review. Any host can grant or revoke this SS title.</p>
    <p>Current Quiz Makers: ${makers.map(p => e(p.name)).join(", ") || "None"}</p>
    <form id="quiz-maker-access" class="stack"><label>Player<select name="player" required><option value="">Choose a player</option>${eligible.map(p => `<option value="${e(p.id)}">${e(p.name)} (${e(p.id)})${p.is_quiz_maker ? " · Quiz Maker" : ""}</option>`).join("")}</select></label>
    <label>Permission<select name="enabled"><option value="true">Grant Quiz Maker</option><option value="false">Revoke Quiz Maker</option></select></label>
    <button class="button secondary" type="submit">Save Quiz Maker Access</button></form></section>`;
  const pending = state.players.filter(p => p.unverified);
  const review = '<section class="host-panel"><h2>Account Review</h2>' + (pending.length
    ? '<form id="verify-account" class="stack"><label>Unverified accounts<select name="player" required>' +
      pending.map(p => '<option value="'+e(p.id)+'">'+e(p.name)+'</option>').join('') +
      '</select></label><button class="button" type="submit">Approve account</button></form>'
    : '<p>No accounts awaiting review.</p>') + '</section>';
  return (state.canManageHosts ? accountLockPanels(state.players, e) : "") + review + quizAccess + `<section class="host-panel"><h2>Host Permissions</h2><p>Hosts can award credits, manage pick’ems and use the host console. Only arpia97 can grant or revoke host access, recover privileged accounts, or delete the player registry.</p><p>Current hosts: ${hosts.map((p) => `${e(p.name)} (${e(p.id)})${p.id === "368" ? " · owner" : ""}`).join(", ") || "None"}</p>${
    state.canManageHosts
      ? `<form id="host-permissions" class="stack"><label>Registered player<select name="player" required><option value="">Choose a player</option>${state.players
          .filter((p) => (p.registered || p.is_admin) && p.id !== "368")
          .map(
            (p) =>
              `<option value="${e(p.id)}">${e(p.name)} (${e(p.id)}) · ${p.is_admin ? "Host" : "Player"}</option>`,
          )
          .join(
            "",
          )}</select></label><label>Permission<select name="enabled"><option value="true">Grant host access</option><option value="false">Revoke host access</option></select></label><button class="button secondary" type="submit">Save host permissions →</button></form>`
      : '<p class="form-hint">Ask arpia97 to change host permissions.</p>'
  }</section>`;
}
export function participationPanel() {
  return `<section class="host-panel"><h2>Tour Participation</h2>
    <form id="participation-preview" class="stack">
      <label>Team Results or Signup List<textarea name="text" rows="3" maxlength="60000" required placeholder="HaruUrara (A), xeyz (B-), LordGrond (C)"></textarea></label>
      <div class="form-grid"><label>Tour Identifier<input name="event" maxlength="240" placeholder="usual-2026-10-27-1" required></label><label>Audit Note <small>(optional)</small><input name="note" maxlength="240" placeholder="Tour participation"></label></div>
      <div class="host-review-actions"><button class="button mint" type="submit">Review Participants →</button><details><summary>Accepted formats</summary><p>Paste team results or a comma-separated signup list. Scores and ranks are ignored. Each player can receive participation credits once per tour identifier. Resolve unknown aliases before awarding.</p></details></div>
    </form><div id="participation-preview-result"></div></section>`;
}

const rewardTools = [
  ["tour", "Tour Batch"], ["grant", "Individual Grant"], ["deduct", "Deduct Credits"],
];

export function rewardWorkspace(panels, selected) {
  return '<div class="host-reward-tools" role="group" aria-label="Credit reward tools">' + rewardTools.map(([key, label]) =>
    `<button type="button" data-reward-tool="${key}" aria-controls="reward-tool-${key}" aria-pressed="${key === selected}">${label}</button>`
  ).join("") + '</div>' + rewardTools.map(([key]) =>
    `<div id="reward-tool-${key}" data-reward-panel="${key}" ${key === selected ? "" : "hidden"}>${panels[key]}</div>`
  ).join("");
}

// Preserve the host's open tools when the catalogue polling refreshes the view.
const expandedTools = new Map();
export function organizeHostTools(tab) {
  if (tab !== "catalog" && tab !== "players") return;
  for (const panel of document.querySelectorAll("#host-content > .host-panel, #host-content > .table-wrap")) {
    const heading = panel.querySelector(":scope > h2");
    if (!heading && tab !== "players") continue;
    const title = heading?.textContent || "Player Directory";
    const key = tab + "/" + title;
    const group = document.createElement("details");
    const summary = document.createElement("summary");
    group.className = "host-tool-disclosure";
    group.open = expandedTools.get(key) ?? (["Account Review", "Unlock Account"].includes(title) && !!panel.querySelector("form") || ["New Account Codes", "Rarity & Portrait Scan"].includes(title));
    panel.before(group);
    if (heading) summary.append(heading);
    else summary.textContent = title;
    group.append(summary, panel);
    group.addEventListener("toggle", () => {
      if (group.isConnected) expandedTools.set(key, group.open);
    });
  }
}
