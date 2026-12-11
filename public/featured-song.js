import {songPlaybackSource} from './song-playback-source.js';
import {songLength} from './song-length.js';
import {setSongVolume} from './song-normalization.js';
import {musicSongTitle,musicAnimeTitle} from './music-titles.js';
import {playerIcon} from './music-player.js';
import {musicVolume,audibleMusicVolume,setMusicVolume} from './music-volume.js';
import {songPoster} from './song-posters.js';

const autoplayKey='amqtours-profile-song-autoplay';
let fallbackAutoplay=false;

function autoplayEnabled(){
  try{return localStorage.getItem(autoplayKey)==='on';}
  catch{return fallbackAutoplay;}
}
export function autoplayControl(){
  return '<label class="check-label"><input type="checkbox" data-profile-autoplay'+(autoplayEnabled()?' checked':'')+'> Autoplay profile songs</label>';
}
export function setProfileAutoplay(enabled){
  fallbackAutoplay=enabled;
  try{localStorage.setItem(autoplayKey,enabled?'on':'off');}catch{}
}
export function featuredSongPanel(song,own,e,list){
  song=list?.tracks[0]||song;
  const label=list?'Featured playlist':'Featured song';
  if(!song&&!own&&!list)return '';
  const change=own?`<button type="button" class="text-button featured-edit" data-action="choose-profile-music">${song||list?'Change music':'Choose music'}</button>`:'';
  if(!song)return `<section class="profile-featured featured-empty"><span class="eyebrow">${label}</span>${list?`<strong>${e(list.name)}</strong><small>No songs in this playlist</small>`:''}${change}</section>`;
  return `<section class="profile-featured featured-song" data-featured-player aria-label="${label} player">
    <div class="featured-art">${songPoster(song)}</div>
    <div class="featured-track"><span class="eyebrow">${label}${list?` · ${e(list.name)}`:''}</span><h2>${e(musicSongTitle(song))}</h2>
      <p>${[song.artist,musicAnimeTitle(song.anime?.[0])].filter(Boolean).map(e).join(' · ')} · ${songLength(song,e)}</p></div>
    <div class="featured-transport">
      ${list?`<button type="button" class="featured-step" data-step="-1" aria-label="Previous song">${playerIcon('previous')}</button>`:''}
      <button type="button" class="featured-toggle" aria-label="Play featured song" data-listen>${playerIcon('play')}</button>
      ${list?`<button type="button" class="featured-step" data-step="1" aria-label="Next song">${playerIcon('next')}</button>`:''}
      <div class="featured-timeline"><input type="range" aria-label="Song position" min="0" max="1" value="0" step="0.1" data-seek disabled>
      <div><span data-elapsed>0:00</span><span data-length>—</span></div></div>
      <div class="featured-volume"><button type="button" aria-label="Mute featured song" data-mute>${playerIcon('volume')}</button>
      <input type="range" aria-label="Featured song volume" min="0" max="1" step=".01" data-volume></div>
    </div>${change}</section>`;
}
function clock(seconds){
  const whole=Math.floor(seconds||0);
  return Math.floor(whole/60)+':'+String(whole%60).padStart(2,'0');
}

export function createFeaturedPlayer(loadPage,onError,autoplayAllowed=()=>true){
  // Profile renders can replace every control, so keep the media outside #main.
  const audio=new Audio();
  audio.hidden=true;
  audio.preload='metadata';
  setSongVolume(audio,musicVolume());
  document.body.append(audio);
  let panel=null, owner=null, source='';
  let playlist=null, index=0, items=new Map(), request=0;
  function showTrack(){
    if(!playlist||!panel)return;
    const track=items.get(index);
    if(!track)return;
    panel.querySelector('.featured-art').innerHTML=songPoster(track);
    panel.querySelector('.featured-track h2').textContent=musicSongTitle(track);
    const detail=panel.querySelector('.featured-track p');
    detail.textContent=[track.artist,musicAnimeTitle(track.anime?.[0]),(index+1)+' / '+playlist.total].filter(Boolean).join(' · ')+' · ';
    const length=document.createElement('template');
    length.innerHTML=songLength(track,value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;'));
    detail.append(length.content);
  }
  async function move(target,resume){
    const version=++request;
    if(!playlist?.total)return;
    target=(target+playlist.total)%playlist.total;
    try{
      if(!items.has(target)){
        const page=await loadPage(owner,Math.floor(target/20)*20);
        if(version!==request)return;
        if(!page||page.id!==playlist.id||!page.tracks[target-page.offset])throw Error('This playlist changed. Reopen the profile.');
        playlist=page;
        page.tracks.forEach((track,i)=>items.set(page.offset+i,track));
      }
      index=target;source=songPlaybackSource(items.get(index));
      audio.src=source;showTrack();paint();
      if(resume)play();
    }catch(err){if(version===request)onError(err.message);}
  }
  function paint(){
    if(!panel)return;
    const duration=Number.isFinite(audio.duration)?audio.duration:0;
    const seek=panel.querySelector('[data-seek]');
    seek.disabled=!duration;
    seek.max=duration||1;
    seek.value=audio.currentTime||0;
    panel.querySelector('[data-elapsed]').textContent=clock(audio.currentTime);
    panel.querySelector('[data-length]').textContent=audio.error?'Audio unavailable':duration?clock(duration):'—';
    const muted=audio.muted||musicVolume()===0;
    panel.querySelector('[data-volume]').value=muted?0:musicVolume();
    for(const [selector,icon,label] of [
      ['[data-listen]',audio.paused?'play':'pause',audio.error?'Retry audio':audio.paused?'Play featured song':'Pause featured song'],
      ['[data-mute]',muted?'mute':'volume',muted?'Unmute featured song':'Mute featured song']
    ]){
      const button=panel.querySelector(selector);
      if(button.dataset.icon!==icon){button.innerHTML=playerIcon(icon);button.dataset.icon=icon;}
      button.setAttribute('aria-label',label);
      button.title=label;
    }
  }
  function play(){
    if(audio.error)audio.load();
    void audio.play().catch(paint);
  }
  function reset(){
    panel=null;owner=null;source='';playlist=null;items.clear();index=0;request++;
    if(audio.hasAttribute('src')){audio.pause();audio.removeAttribute('src');audio.load();}
  }
  function attach(next,profile,song,list){
    const url=songPlaybackSource(list?.tracks[0]||song);
    if(!next||!url){reset();return;}
    const changed=owner!==profile || (playlist?.id??null)!==(list?.id??null) || (list
      ? !items.has(index) || (index<list.tracks.length && items.get(index).id!==list.tracks[index]?.id) || index>=list.total
      : source!==url);
    panel=next;
    if(changed){request++;items.clear();index=0;audio.pause();owner=profile;source=url;audio.src=url;}
    playlist=list;
    if(list){list.tracks.forEach((track,i)=>items.set(i,track));showTrack();}
    panel.onclick=ev=>{
      const step=ev.target.closest('[data-step]');
      if(step)void move(index+Number(step.dataset.step),!audio.paused||audio.ended);
      if(ev.target.closest('[data-listen]')){
        if(playlist&&audio.ended)void move(0,true);
        else if(audio.paused)play();else audio.pause();
      }
      if(ev.target.closest('[data-mute]')){
        setMusicVolume(musicVolume()===0?audibleMusicVolume():0);
      }
    };
    panel.oninput=ev=>{
      if(ev.target.matches('[data-volume]')){
        setMusicVolume(ev.target.valueAsNumber);
      }
      if(ev.target.matches('[data-seek]')&&Number.isFinite(audio.duration))audio.currentTime=ev.target.valueAsNumber;
      paint();
    };
    paint();
    if(changed&&autoplayEnabled()&&autoplayAllowed())play();
  }
  for(const name of ['timeupdate','loadedmetadata','durationchange','pause','ended','volumechange','error'])audio.addEventListener(name,paint);
  window.addEventListener('music-volume-change',()=>{setSongVolume(audio,musicVolume());paint();});
  audio.addEventListener('ended',()=>{if(playlist && index+1<playlist.total)void move(index+1,true);});
  audio.addEventListener('loadedmetadata',()=>panel?.querySelector('song-length')?.recordLength?.(audio.duration));
  audio.addEventListener('play',()=>{
    paint();
    document.dispatchEvent(new CustomEvent('music-playback-start',{detail:audio}));
  });
  document.addEventListener('music-playback-start',ev=>{if(ev.detail!==audio)audio.pause();});
  document.addEventListener('play',ev=>{if(ev.target.matches?.('.song-preview audio'))audio.pause();},true);
  window.addEventListener('storage',ev=>{if(ev.key==='amqtours-gameplay-audio')audio.pause();});
  window.addEventListener('pagehide',()=>audio.pause());
  return {attach,reset};
}
