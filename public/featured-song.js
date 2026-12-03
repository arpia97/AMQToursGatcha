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
export function featuredSongPanel(song,own,e){
  if(!song&&!own)return '';
  const change=own?`<button type="button" class="text-button featured-edit" data-action="songbook-owned">${song?'Change song':'Choose a song'}</button>`:'';
  if(!song)return `<section class="profile-featured featured-empty"><span class="eyebrow">Featured song</span>${change}</section>`;
  return `<section class="profile-featured featured-song" data-featured-player aria-label="Featured song player">
    <div class="featured-art">${songPoster(song)}</div>
    <div class="featured-track"><span class="eyebrow">Featured song</span><h2>${e(musicSongTitle(song))}</h2>
      <p>${[song.artist,musicAnimeTitle(song.anime?.[0])].filter(Boolean).map(e).join(' · ')}</p></div>
    <div class="featured-transport">
      <button type="button" class="featured-toggle" aria-label="Play featured song" data-listen>${playerIcon('play')}</button>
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

export function createFeaturedPlayer(){
  // Profile renders can replace every control, so keep the media outside #main.
  const audio=new Audio();
  audio.hidden=true;
  audio.preload='metadata';
  setSongVolume(audio,musicVolume());
  document.body.append(audio);
  let panel=null, owner=null, source='';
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
    panel=null;owner=null;source='';
    if(audio.hasAttribute('src')){audio.pause();audio.removeAttribute('src');audio.load();}
  }
  function attach(next,profile,url){
    if(!next||!url){reset();return;}
    const changed=owner!==profile||source!==url;
    panel=next;
    if(changed){audio.pause();owner=profile;source=url;audio.src=url;}
    panel.onclick=ev=>{
      if(ev.target.closest('[data-listen]')){if(audio.paused)play();else audio.pause();}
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
    if(changed&&autoplayEnabled())play();
  }
  for(const name of ['timeupdate','loadedmetadata','durationchange','pause','ended','volumechange','error'])audio.addEventListener(name,paint);
  window.addEventListener('music-volume-change',()=>{setSongVolume(audio,musicVolume());paint();});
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
