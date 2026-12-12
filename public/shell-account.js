import { settingsTabs, preferencesHeader, preferencesLayout, mountPreferenceTabs } from "./settings-tabs.js";

export function installAccountTabs(menu, site) {
  const play = site === "play";
  const account = document.createElement("section");
  account.id = "shell-account-actions";
  const settings = document.createElement("section");
  settings.id = "shell-account-settings";
  const local = menu.querySelector(play ? '[data-action="settings"]' : '[data-action="edit-profile"]');
  const originalIcon = local.querySelector("svg").cloneNode(true);
  local.replaceChildren(originalIcon, play ? "Play Settings" : "Gacha Settings");
  const peer = document.createElement("button");
  peer.type="button";
  peer.dataset.action=play ? "edit-profile" : "settings";
  peer.append(originalIcon.cloneNode(true), play ? "Gacha Settings" : "Play Settings");

  settings.append(...(play ? [peer, local] : [local, peer]));
  if(!location.hostname.endsWith('.github.io') && location.protocol!=='file:'){
    const tour=peer.cloneNode(true);
    tour.dataset.action='tour-settings';
    tour.lastChild.textContent='Tour Settings';
    settings.prepend(tour);
  }
  account.append(...menu.children);
  const { tabs } = settingsTabs([[account, "Account"], [settings, "Settings"]]);
  tabs.className = "shell-account-tabs";
  tabs.setAttribute("aria-label", "Account menu");
  menu.append(tabs, account, settings);

  tabs.addEventListener("click",event=>event.stopPropagation());
}

export function consumeAccountDestination(allowed) {
  const url = new URL(location.href);
  const target = url.searchParams.get("account");
  if (!allowed.includes(target)) return null;
  url.searchParams.delete("account");
  history.replaceState(history.state, "", url);
  return target;
}

export function historyChoices(pachinkoUrl) {
  const pachinko = pachinkoUrl
    ? '<a class="button secondary" target="_blank" rel="noopener" href="' + pachinkoUrl + '">Pachinko Games ↗</a>'
    : '<button class="button secondary" data-action="gambling-history" data-game="all">Pachinko Games</button>';
  return '<header class="history-title"><h2>Game History</h2></header><div class="history-destinations">' +
    pachinko + '<button class="button secondary" data-action="account-play-history">Play Matches &amp; Songs</button></div>';
}

export async function loadSettingsHere({modal,load,open,currentPlayer,player}) {
  modal('<p class="loading">Loading…</p>');
  const pending=document.querySelector("#modal-body").firstElementChild;
  const current=()=>pending.isConnected && document.querySelector("#modal").open && currentPlayer()===player;
  try {
    const data=await load();
    if (!current()) return;
    if (data.me?.id!==player) throw Error("Sign in to open settings.");
    open(data);
  } catch (err) {if (current()) pending.textContent=err.message;}
}

// The Tour service owns list registration and host verification. Watched-game imports remain separate.
export async function openTourSettings(modal,player,notify){
  if(!player)return;
  const sections=[['lists','Player Lists','<div class="tour-preferences" data-tour-mount>Loading…</div>']];
  modal(preferencesHeader('Tour Settings')+preferencesLayout('tour-settings',sections),'settings-modal preferences-modal tour-settings-modal');
  mountPreferenceTabs(document.querySelector('#modal-body'),sections,'lists');
  const root=document.querySelector('[data-tour-mount]');
  try{
    const {mountPlayerLists}=await import('/portal/player-lists-view.js?v=script-hub');
    if(!root.isConnected||!document.querySelector('#modal').open)return;
    mountPlayerLists(root,{account:{id:player},settings:true,notify(message,error){
      notify(message,error);
      if(!error)window.parent.amqToursShell?.listChanged();
    }});
  }catch{if(root.isConnected)root.textContent='Could not open Tour Settings. Please try again.';}
}
