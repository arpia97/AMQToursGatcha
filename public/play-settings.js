import {preferencesHeader, preferencesLayout, mountPreferenceTabs} from './settings-tabs.js';
import {normalizationControl,setNormalization} from './song-normalization.js';
import { mountQuizHotkeys } from "./quiz-hotkey-settings.js";
import {readAniListExport} from "./play-anilist-export.js";
import {watchedListStatuses} from "./play-list-statuses.js";
import { cardSizeControl } from "./card-preferences.js";
import { membershipSettings } from "./donator-checkout.js?v=patreon-page";
const $ = selector => document.querySelector(selector);
export function openPlaySettings({state, currentPlayer, modal, escape, number, api, toast, currentCardSize, titleMode, onTitle, onHotkeys, onList, gachaHref}) {
  function listSourceFields(provider, list) {
    if (provider==='anilist-export') {
      const saved=list?.source==='export';
      return '<p class="form-hint">Install the <a href="https://greasyfork.org/en/scripts/370473-automail" target="_blank" rel="noopener noreferrer">Automail script</a> in Tampermonkey to enable JSON exports. In AniList, go to <a href="https://anilist.co/settings/import" target="_blank" rel="noopener noreferrer">Settings → Import Lists</a> and select <strong>Export Anime</strong>. Upload the downloaded JSON file below.</p>'+
        '<label>AniList JSON File<input type="file" name="exportFile" accept=".json,application/json" '+(saved?'':'required')+'></label>'+
        (saved?'<small>Choose a new export to replace your list, or change the statuses below.</small>':'');
    }
    return '<label>Username or public list URL<input name="username" required maxlength="180" autocomplete="off" placeholder="Username or profile URL" value="'+escape(list?.provider===provider?list.name:'')+'"></label>';
  }
  function listForm(){
    const list=state.animeList;
    const provider=list?.source==='export'?'anilist-export':list?.provider??'myanimelist';
    return '<form id="play-anime-list" class="stack"><h3>Watched Anime List</h3><p class="form-hint">Choose which entries to include in Watched games.</p>'+
      '<label>List Source<select name="provider">'+Object.entries({myanimelist:'MyAnimeList',anilist:'AniList Username','anilist-export':'AniList JSON Export'}).map(([key,label])=>'<option value="'+key+'" '+(provider===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
      '<div data-list-fields>'+listSourceFields(provider,list)+'</div>'+
      '<fieldset class="play-list-statuses"><legend>Include in Watched</legend>'+Object.entries(watchedListStatuses).map(([key,label])=>
        '<label><input type="checkbox" name="statuses" value="'+key+'" '+(!list?.statuses||list.statuses.includes(key)?'checked':'')+'>'+label+'</label>').join('')+'</fieldset>'+
      (list?'<small>'+number(list.count)+' anime · Updated '+escape(new Date(list.updated).toLocaleDateString())+'</small>':'')+
      '<p role="status" aria-live="polite"></p><div><button type="submit" class="button mint">'+(list?'Update List':'Import List')+'</button> '+(list?'<button type="button" class="button secondary" data-list-remove>Unlink</button>':'')+'</div></form>';
  }
  async function saveAnimeList(form,remove=false){
    const status=form.querySelector('[role=status]'),player=state.me?.id;
    if(!player||form.dataset.busy)return;
    const data=new FormData(form);
    const body=remove?{remove:true}:{provider:data.get('provider')};
    if(!remove){
      body.statuses=data.getAll('statuses');
      if(!body.statuses.length){status.textContent='Select at least one list status.';return;}
    }
    form.dataset.busy="1";
    for(const control of form.elements)control.disabled=true;
    status.textContent=remove?'Unlinking…':'Importing anime…';
    try{
      if (!remove && body.provider==='anilist-export') {
        const file=form.elements.exportFile.files[0];
        if (file) {
          if (file.size>64*1024*1024) throw Error('Choose an AniList export smaller than 64 MB.');
          body.file=readAniListExport(await file.text());
        }
      } else if (!remove) body.username=data.get('username');
      const result=await api('play-anime-list',body,undefined,{signal:AbortSignal.timeout(100000)});
      if(currentPlayer()!==player)return;
      state.animeList=result.animeList;
      onList?.(result.animeList);
      if(form.isConnected && $("#modal").open)settings("watched");
      toast(remove?'List unlinked.':number(result.animeList.count)+' watched anime imported.');
    }catch(error){status.textContent=error.message;}
    finally{delete form.dataset.busy;for(const c of form.elements)c.disabled=false;}
  }
  function settings(tab="general") {
    const notice=state.me?.unverified?'<p class="form-hint">Unverified · Awaiting host approval for player listings, auctions and trades.</p>':'';
    const labels='<label>Anime Titles<select id="play-settings-title-mode"><option value="romaji" '+(titleMode==='romaji'?'selected':'')+'>Romaji</option><option value="english" '+(titleMode==='english'?'selected':'')+'>English</option></select></label>';
    const sections = [
      ["general", "General", `<h3>General</h3>
        <div class="play-pref-group"><h4>Display</h4>
          <div class="play-pref-fields">${cardSizeControl(currentCardSize())}${labels}</div>
          <p class="form-hint">Your title preference is shared with Gacha.</p>
        </div>
        <div class="play-pref-group"><h4>Gameplay</h4>${normalizationControl()}</div>
        <div class="play-pref-group"><h4>Account</h4>${notice}<div class="play-settings-actions">
          ${membershipSettings(state.patreonEnabled,!!state.me)}<a class="button secondary" href="${gachaHref('profile')}">Gacha Profile ↗</a>
        </div></div>`],
      ...(state.me ? [["hotkeys", "Quiz Hotkeys", '<h3>Quiz Hotkeys</h3><form id="play-quiz-hotkeys" class="stack"></form>']] : []),
      ["watched", "Watched List", listForm()],
    ];
    modal(preferencesHeader("Play Settings")+preferencesLayout("play-settings",sections), "settings-modal preferences-modal play-settings-modal");
    const body=$("#modal-body");
    mountPreferenceTabs(body,sections,tab);
    const list = body.querySelector("#play-anime-list");
    list.onsubmit = event => { event.preventDefault(); event.stopPropagation(); saveAnimeList(list); };
    list.elements.provider.onchange = () => {
      list.querySelector("[data-list-fields]").innerHTML=listSourceFields(list.elements.provider.value,state.animeList);
      list.querySelector("[role=status]").textContent="";
    };
    const unlink = list.querySelector("[data-list-remove]");
    if (unlink) unlink.onclick = () => saveAnimeList(list,true);
    body.querySelector("#play-settings-title-mode").onchange = event => {
      titleMode=event.target.value;
      onTitle(titleMode);
    };
    body.querySelector("[data-normalize-volume]").onchange=event=>setNormalization(event.target.checked);
    const form = $("#play-quiz-hotkeys"), player = state.me?.id;
    if (form) form.addEventListener("submit",event=>event.stopPropagation());
    if (form) mountQuizHotkeys(form, state.me.quiz_hotkeys, async (quizHotkeys) => {
      await api("profile", {quizHotkeys});
      if (currentPlayer() !== player) return;
      state.me.quiz_hotkeys = quizHotkeys;
      onHotkeys(quizHotkeys);
    });
  }
  settings();
}
