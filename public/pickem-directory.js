import { pickemBoard } from "./pickem-board.js?v=pickem-vote-visibility";

const trophy = '<path d="M7 4h10v5a5 5 0 0 1-10 0V4Zm0 2H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4m-4 2v5m-4 1h8"/>';
const hero = `<header class="pickem-mast">
  <div><h1>Pick’ems</h1><p>Predict tour results to earn credits. Picks are free to enter.</p></div>
  <svg class="pickem-bracket" viewBox="0 0 300 108" fill="none" aria-hidden="true">
    <g stroke="currentColor" stroke-width="2"><path d="M0 13h46v23h38v18h37M0 57h46V36M0 75h24v17h60V54M300 13h-46v23h-38v18h-37M300 57h-46V36M300 75h-24v17h-60V54"/>
    <path d="m150 20 34 34-34 34-34-34z" fill="#203c38" stroke="#70ac99"/></g>
    <g transform="translate(135 39) scale(1.25)" stroke="#c5e9cf" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${trophy}</g>
  </svg></header>`;

export function pickemDirectory(tours, detail, options, navigation, emptyState) {
  const board = (items) => pickemBoard(items, items.some(t => t.key === detail?.key) ? detail : null, options);
  let content;
  if (!tours.length) content = emptyState;
  else if (options.focused) content = board(tours);
  else {
    const groups = [
      ["Voting Open", "open", tours.filter(t => t.open > 0)],
      ["Awaiting Results", "locked", tours.filter(t => !t.open && t.settled < t.matches)],
      ["Results", "results", tours.filter(t => !t.open && t.settled === t.matches)],
    ];
    content = groups.filter(([, , items]) => items.length).map(([title, state, items]) =>
      `<section class="pickem-section pickem-${state}"><h2>${title}</h2>${board(items)}</section>`,
    ).join("");
  }
  return `<div class="pickem-directory">${hero}${content}<div class="pickem-pages">${navigation}</div></div>`;
}
