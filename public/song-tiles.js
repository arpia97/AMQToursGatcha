import {songLength} from './song-length.js';
import {songPlaybackSource} from './song-playback-source.js';
import {setSongVolume} from './song-normalization.js';
import {musicSongTitle,musicAnimeTitle} from './music-titles.js';
import {musicVolume,setMusicVolume} from './music-volume.js';
import {SONG_EXCHANGE_COST,SONG_SELL_PRICE} from './song-pack-rules.js';
import {songPoster} from './song-posters.js';
import {collectionLabel} from './card-collectors.js';
import './song-collector-counts.js';
import {cardActionIcon} from './card-quick-actions.js';

const songTypes = [['OP','Opening'], ['ED','Ending'], ['IN','Insert']];

export function songTypeBadges(song){
  return songTypes.filter(([type]) => song.anime?.some(entry => entry.types?.includes(type)))
    .map(([type,label]) => `<span class="song-tile-type song-tile--${label.toLowerCase()}" title="${label}">${type}</span>`).join('');
}

export function songMarkers(song){
  return [['wishlist','Wishlisted','wishlist'],['forTrade','For Trade','trade']].map(([flag,label,icon])=>
    `<span class="song-marker song-marker--${flag}" data-song-marker="${flag}" role="img" aria-label="${label}" title="${label}" ${song[flag]?'':'hidden'}>${cardActionIcon(icon)}</span>`).join('');
}

export function songMarketTrack(song,e,{showTypes=false,coverAction=''}={}){
  const anime=musicAnimeTitle(song.anime?.[0]);
  const badges = showTypes ? songTypeBadges(song) : '';
  return `<div class="song-market-track"><div class="song-market-cover"><span aria-hidden="true">♫</span>${songPoster(song)}${coverAction}</div>
    <div class="song-market-info"><div class="song-market-type-line">${badges ? `<span class="song-market-types">${badges}</span>` : ''}${songMarkers(song)}${songLength(song,e)}</div><strong title="${e(musicSongTitle(song))}">${e(musicSongTitle(song))}</strong>
    <span title="${e(song.artist)}">${e(song.artist)}</span><small title="${e(anime)}">${e(anime)}</small></div></div>`;
}
export function songListButton(song,e,venue='shop',{allowUnprotect=false}={}){
  const unprotect=allowUnprotect && song.protected && !song.listed;
  const reason=song.protected&&!unprotect?'Unprotect this song to list it':song.listed?'This song is already listed':'';
  return `<button type="button" class="button secondary song-list-button" data-action="songbook-list" ${unprotect?'data-unprotect="1"':''} data-venue="${venue}" data-id="${song.id}" data-title="${e(musicSongTitle(song))}" data-artist="${e(song.artist||'')}" ${reason?'disabled title="'+reason+'"':''}>${unprotect?'Unprotect &amp; List':'List song'}</button>`;
}
export function songSellButton(song,e){
  const reason=song.protected?'Unprotect to sell':song.listed?'Withdraw listing to sell':'';
  return `<button type="button" class="song-sell-compact" aria-label="Sell ${e(musicSongTitle(song))} for ${SONG_SELL_PRICE} credits" data-action="songbook-sell-review" data-id="${song.id}" data-acquired="${song.acquired}" data-title="${e(song.title)}" data-label="${e(musicSongTitle(song))}" ${reason?'disabled title="'+reason+'"':''}>Sell · <span>✦ ${SONG_SELL_PRICE}</span></button>`;
}
export function songQuickActions(song,escape,version=''){
  if(!song.id&&!version&&!song.listing)return '';
  const identity=song.id?`data-id="${song.id}"`:song.listing?`data-listing="${Number(song.listing)}"`:`data-index="${song.index}" data-key="${escape(song.key)}" data-version="${escape(version)}"`;
  const button=(flag,label,icon)=>`<button type="button" class="card-quick-button" data-action="songbook-flag" data-flag="${flag}" ${identity}
    aria-pressed="${!!song[flag]}" aria-label="${label} ${escape(musicSongTitle(song))}" title="${label}">${cardActionIcon(icon)}</button>`;
  return `<div class="song-quick-actions card-quick-actions" role="group" aria-label="Song preferences">
    ${button('wishlist','Wishlist','wishlist')}
    ${song.id?button('protected','Protect','protect')+button('forTrade','For Trade','trade')+button('favorite','Favorite','favorite')+button('showcased','Showcase on profile','showcase'):''}
  </div>`;
}

export function songCollectionButton(song,escape,version=''){
  const lookup = version ? `data-index="${song.index}" data-key="${escape(song.key)}" data-version="${escape(version)}"` : song.listing ? `data-listing="${Number(song.listing)}"` : `data-id="${song.id}"`;
  const counts=Number.isInteger(song.owners)&&Number.isInteger(song.wishes)?{owned:song.owners,wanted:song.wishes}:null;
  const key=song.listing?'l'+Number(song.listing):song.id?'o'+Number(song.id):'';
  const label=counts||!key?collectionLabel(counts):`<song-collector-count data-song-key="${key}">Collection</song-collector-count>`;
  const description=counts?`Owned by ${counts.owned} · Wishlisted by ${counts.wanted}`:'Public owners / players who wishlisted this song';
  return `<button type="button" class="button secondary song-buy" data-action="songbook-collection" ${lookup} data-title="${escape(musicSongTitle(song))}" data-duplicate="${!!song.owned}" title="${description}">${label}</button>`;
}

export function songAddButton(song,escape,addToList){
  const target = addToList===undefined
    ? `data-action="music-pick" data-track="${song.id}"`
    : `data-music="add-direct" data-id="${song.id}" ${addToList?'disabled':''}`;
  return `<button type="button" class="song-add" data-button-icon="${addToList?'check':'add'}" ${target}
    title="${addToList?'Already in playlist':'Add to playlist'}" aria-label="${addToList?'Already in playlist':`Add ${escape(musicSongTitle(song))} to playlist`}"></button>`;
}

export function songTile(song, {escape, badge = '', dock = false, listingVenue = 'shop', catalogue = false, packResult = false, exchange = false, notes = 0, version = ''}){
  const anime = song.anime || [];
  const types = [...new Set(anime.flatMap(entry => entry.types || []))];
  const theme = types[0] === 'ED' ? 'ending' : types[0] === 'IN' ? 'insert' : 'opening';
  const title = escape(musicSongTitle(song));
  const series = anime.map(entry => musicAnimeTitle(entry)).join(' · ');
  const playback = dock && song.id
    ? `<button type="button" class="song-dock-play" data-music="single" data-id="${song.id}"><span aria-hidden="true">▶</span> Play</button>`
    : song.audio ? `<div class="song-preview">
        <audio preload="none" src="${escape(songPlaybackSource(song))}"></audio>
        <button type="button" class="song-play" data-song-preview aria-label="Play ${title}" data-title="${title}"><span aria-hidden="true"></span></button>
        <input type="range" data-song-seek min="0" max="1" value="0" step="0.1" aria-label="Playback position for ${title}" disabled>
        <output aria-hidden="true">0:00</output>
      </div>` : '';
  const tags = `<span class="song-tile-type">${escape(types.join(' / '))}</span>${badge}${songMarkers(song)}${songLength(song,escape)}`;
  const sold = packResult && song.sold;
  return `<li class="song-tile song-tile--${theme}"${packResult ? ` data-pack-song="${Number(song.id)}"` : ''}>
    <div class="song-tile-cover"><span class="song-art-placeholder" aria-hidden="true">♪</span>${songPoster(song)}${catalogue ? '' : tags}</div>
    <div class="song-tile-info">
      ${catalogue ? `<div class="song-tile-tags">${tags}</div>` : ''}
      <h3>${title}</h3><p>${escape(song.artist)}</p>
      ${series ? `<span class="song-tile-series" title="${escape(series)}">${escape(musicAnimeTitle(anime[0]))}${anime.length > 1 ? ` +${anime.length - 1}` : ''}</span>` : ''}
    </div>
    ${song.id||playback||exchange?`<div class="song-tile-actions">${playback}
      ${exchange?`<button type="button" class="button secondary" data-action="songbook-choice" ${notes<SONG_EXCHANGE_COST?'disabled title="More Notes needed"':''} data-title="${title}" data-index="${song.index}" data-key="${escape(song.key)}" data-version="${escape(version)}" data-duplicate="${!!song.owned}">Choose · ${SONG_EXCHANGE_COST} Notes</button>`:''}
      ${song.id && !sold ? songAddButton(song,escape) : ''}
    </div>`:''}
    ${!sold&&song.id&&song.owned&&song.acquired!=null?`<div class="song-sale-actions">${songListButton(song,escape,listingVenue)}${songSellButton(song,escape)}</div>`:''}
    ${sold?'':`<div class="song-tile-options">${songQuickActions(song,escape,version)}${songCollectionButton(song,escape,version)}</div>`}
  </li>`;
}

export function featuredSongPanel(song,own,e){
  if(!song&&!own)return '';
  return `<section class="profile-featured featured-song"><div><span class="eyebrow">Featured song</span>${song?`<h2>${e(musicSongTitle(song))}</h2><span class="subtext">${e(song.artist)} · ${e(musicAnimeTitle(song.anime?.[0]))}</span>`:''}</div>
    ${song?`<audio controls preload="none" src="${e(songPlaybackSource(song))}" aria-label="Play ${e(musicSongTitle(song))}"></audio>`:''}
    ${own?`<button class="text-button" data-action="songbook-owned">${song?'Change song':'Choose a song'}</button>`:''}</section>`;
}
export function installSongPreviews(toast){
  const dialog = document.getElementById('modal');
  let active;
  window.addEventListener('music-volume-change',()=> {
    if(active)setSongVolume(active,musicVolume());
    const control=dialog.querySelector('[data-song-volume]');
    if(control)control.value=musicVolume();
  });
  function stop(){
    active?.pause();
    active = undefined;
  }
  function paint(audio){
    const root = audio.parentElement;
    if(!root)return;
    const button = root.querySelector('[data-song-preview]');
    const slider = root.querySelector('[data-song-seek]');
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    root.closest('.song-tile').classList.toggle('is-listening', !audio.paused);
    button.setAttribute('aria-label', (audio.paused ? 'Play ' : 'Pause ') + button.dataset.title);
    slider.disabled = !duration;
    slider.max = duration || 1;
    slider.value = audio.currentTime;
    slider.style.setProperty('--played', (duration ? audio.currentTime / duration * 100 : 0) + '%');
    const elapsed = Math.floor(audio.currentTime || 0);
    root.querySelector('output').textContent = Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');
  }
  dialog.addEventListener('click', async event => {
    const button = event.target.closest('[data-song-preview]');
    if(!button)return;
    const audio = button.parentElement.querySelector('audio');
    const shouldPlay = audio.paused;
    stop();
    if(!shouldPlay)return;
    active = audio;
    setSongVolume(audio,musicVolume());
    try{
      if(audio.error)audio.load();
      await audio.play();
    }catch(error){
      if(active === audio && error.name !== 'AbortError'){
        stop();
        toast('Audio unavailable for this recording.',true);
      }
    }
  });
  for(const name of ['play','pause','loadedmetadata','timeupdate','ended','error']){
    dialog.addEventListener(name, event => {
      if(event.target.matches?.('.song-preview audio')){
        const audio=event.target;
        if(name==='loadedmetadata')audio.closest('.song-tile').querySelector('song-length')?.recordLength?.(audio.duration);
        paint(audio);
      }
    }, true);
  }
  dialog.addEventListener('input', event => {
    const input = event.target;
    if(input.matches('[data-song-seek]'))input.parentElement.querySelector('audio').currentTime = Number(input.value);
    if(input.matches('[data-song-volume]')){
      setMusicVolume(Number(input.value));
    }
  });
  new MutationObserver(() => {
    if(active && !active.isConnected)stop();
    const control = dialog.querySelector('[data-song-volume]');
    if(control)control.value = musicVolume();
  }).observe(document.getElementById('modal-body'), {childList:true});
  dialog.addEventListener('close', () => { if(!dialog.open)stop(); });
  document.addEventListener('music-playback-start', stop);
  window.addEventListener('storage', event => { if(event.key === 'amqtours-gameplay-audio')stop(); });
}
