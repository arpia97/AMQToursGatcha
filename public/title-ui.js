import { rarityClass } from "./card-display.js";
import { donatorBadge, roleBadge } from "./role-label.js";
import { titleOrderKey } from "./title-order.js";

function isCard(t) {
  return t.source === "card" || !!t.card;
}
const isPremium = t => !isCard(t) && t.premium === true;
function titleBadge(t, e) {
  if(t.category==='anime-collection')return '<span class="equipped-title anime-earned-title" title="Anime Collection Completion">'+e(t.title)+'</span>';
  const card = isCard(t);
  const premium=isPremium(t);
  const label = card
    ? (t.rarity || "Pending") + " Card Title"
    : premium?"Perfect Quiz · Under 1 Minute":"Quiz Completion Title";
  return (
    '<span class="equipped-title ' +
    (card
      ? "card-earned-title tier-" + rarityClass(t.rarity)
      : "quiz-earned-title quiz-title-"+(["composers","franchise"].includes(t.category)?t.category:"singers")+(premium?" quiz-premium-title":"")) +
    '" title="' +
    e(label) +
    '">' +
    (premium?'<span class="quiz-title-label">'+e(t.title)+'</span>':e(t.title)) +
    "</span>"
  );
}
export function titleBadges(profile, escape) {
  return (
    '<div class="profile-title-stack">' +
    roleBadge(profile.role) + donatorBadge(profile.donatorTitle ?? profile.donator) +
    '<div class="profile-earned-titles">' +
    (profile.titles || []).map((t) => titleBadge(t, escape)).join("") +
    "</div></div>"
  );
}
export function titleSettingsPanel(data, e, category='All', showTurnedOff=false) {
  if (!data) return '<div class="loading">Loading Your Titles…</div>';
  const role = roleBadge(data.role) + donatorBadge(data.donator);
  const titles = data.titles || [],
    counts = new Map(),
    seen = new Map();
  for (const t of titles)
    if (isCard(t)) counts.set(t.card, (counts.get(t.card) || 0) + 1);
  function detail(t) {
    if(t.category==="anime-collection")return "Anime Collection · 100%";
    if (!isCard(t))
      return (
        "Quiz Completion · 20 / 20" + (isPremium(t)?" · Under 1 Minute":"") +
        (t.quizName &&
        t.quizName.trim().toLocaleLowerCase() !==
          t.title.trim().toLocaleLowerCase()
          ? " · " + t.quizName
          : "")
      );
    const count = counts.get(t.card),
      number = (seen.get(t.card) || 0) + 1;
    seen.set(t.card, number);
    return (
      "MAX " +
      (t.kind === "seiyuu"
        ? "Seiyuu "
        : t.kind === "character"
          ? "Character "
          : "") +
      "Card" +
      (count > 1 ? " · Award " + number + " of " + count : "")
    );
  }
  const group=t=>t.category==='anime-collection'?'Anime Collection':isCard(t)?'MAX Cards':'Quiz';
  const categories=['All','Anime Collection','MAX Cards','Quiz'];
  const matching=titles.filter(t=>category==='All'||group(t)===category);
  const visible=showTurnedOff?matching:matching.filter(t=>t.equipped);
  const filters='<nav class="tabs title-category-tabs" aria-label="Title categories">'+categories.map(name=>
    '<button type="button" class="tab '+(category===name?'active':'')+'" data-title-category="'+name+'" aria-pressed="'+(category===name)+'">'+name+' <small>'+(name==='All'?titles.length:titles.filter(t=>group(t)===name).length)+'</small></button>').join('')+'</nav>';
  const toggle='<button type="button" class="button secondary" data-title-visibility aria-pressed="'+showTurnedOff+'">'+(showTurnedOff?'Hide Turned-Off Titles':'Show Turned-Off Titles')+'</button>';
  return (
    '<div class="title-settings-heading"><div><h1>My Titles</h1><p>Choose the titles displayed on your profile.</p></div>' +
    (role
      ? '<div class="host-title-option" role="group" aria-label="' + e(data.role || 'Donator') + ' Is Always Equipped"><small>Always Equipped</small>' + role + '</div>'
      : "") + '</div>' +
    (titles.length
      ? '<form id="titles-form" class="stack title-arrange-panel"><div class="title-settings-controls">' + filters + toggle + '</div><p class="form-hint" id="title-drag-help">'+(category==='All'?'Drag titles to change their order, or use arrow keys on a handle.':'Open All to arrange your titles.')+'</p><div class="title-options title-sort-grid" role="list" aria-label="Title Display Order">' +
        visible
          .map(
            (t, index) =>
              '<div class="title-option title-sort-card" role="listitem" draggable="'+(category==='All')+'" data-title-sort-card="' +
              e(titleOrderKey(t)) +
              '"><button type="button" class="wishlist-drag-handle title-drag-handle" '+(category==='All'?'draggable="true"':'disabled')+' data-title-handle="' +
              e(titleOrderKey(t)) +
              '" aria-label="Move ' +
              e(t.title) +
              '" aria-describedby="title-drag-help">⠿</button><label class="title-option-content" for="title-choice-' +
              index +
              '">' +
              titleBadge(t, e) +
              "<small>" +
              e(detail(t)) +
              '</small></label><input type="checkbox" id="title-choice-' +
              index +
              '" data-title-choice="' +
              e(titleOrderKey(t)) +
              '" name="' +
              (isCard(t) ? "award" : "quiz") +
              '" value="' +
              e(isCard(t) ? t.award : t.quiz) +
              '" ' +
              (t.equipped ? "checked" : "") +
              "></div>",
          )
          .join("") + (!visible.length?'<p class="form-hint title-empty">'+(matching.length?'No titles are turned on in this category.':'No titles earned in this category yet.')+'</p>':'') +
        "</div>" +
        (data.orderRevision === 1
          ? ""
          : '<p class="notice">Title ordering is updating. Refresh shortly before saving.</p>') +
        '<div class="form-error" role="alert"></div><div class="title-settings-actions"><button class="button mint" type="submit" ' +
        (data.orderRevision === 1 ? "" : "disabled") +
        '>Save Displayed Titles</button><button type="button" class="text-button" data-action="title-order-reset">Reset Changes</button></div><span id="title-arrange-status" class="card-order-status" role="status"></span></form>'
      : '<div class="notice space-top">No Earned Titles Yet. Complete an anime collection, reach MAX with a card, or get a perfect quiz score to unlock a title.</div>')
  );
}
