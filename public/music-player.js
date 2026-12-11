import {shellParent} from './shell-session.js';
import {songPlaybackSource} from './song-playback-source.js';
import {rememberSongLength} from './song-length.js';
import {setSongVolume} from './song-normalization.js';
import {musicSongTitle} from './music-titles.js';
import {musicVolume,audibleMusicVolume,setMusicVolume} from './music-volume.js';
import {posterIds} from './song-posters.js';
import {createMusicMini} from './music-mini.js?v=play-mini';
import {shuffleRandom,createRandomSource} from './random.js';

function timestamp(seconds){
  const total=Math.floor(seconds||0);
  return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
}

const repeatPath='M17 2l4 4-4 4m4-4H7a4 4 0 0 0-4 4v2m4 10-4-4 4-4m-4 4h14a4 4 0 0 0 4-4v-2';
const repeatModes=['off','all','one'];
const repeatLabels={off:'Repeat off',all:'Repeat playlist',one:'Repeat current song'};
const paths={
  play:'M8 5v14l11-7z',pause:'M8 5v14M16 5v14',next:'m6 5 10 7-10 7z M19 5v14',
  previous:'m18 5-10 7 10 7z M5 5v14',stop:'M6 6h12v12H6z',
  volume:'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8',mute:'M3 9h4l5-4v14l-5-4H3z M16 9l5 6m0-6-5 6',
  shuffle:'M3 6h2c5 0 8 12 13 12h3m-4-4 4 4-4 4M3 18h2c2 0 4-2 5-4m4-5c2-2 3-3 5-3h2m-4-4 4 4-4 4',
  repeat:repeatPath,'repeat-one':repeatPath+' M11 10l1-1v6'
};
export const playerIcon=id=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="${['play','next','previous','stop'].includes(id)?'currentColor':'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[id]}"/></svg>`;
export function createSongbookPlayer({api,...options}){
  const create=()=>createMusicPlayer({
    ...options,
    loadLists:()=>api('music?view=playlists'),
    async loadTracks(id){
      const listParam='&id='+encodeURIComponent(id);
      const result=await api('music?view=playback'+listParam);
      // Older Game actors may still return the playlist index while a release propagates.
      if(Array.isArray(result.tracks)||id==='all')return result;
      return api('music?view=playlist'+listParam);
    },
  });
  const player=shellParent()?.music(window,create)||create();
  player.registerDocument(document,options);
  return player;
}
export function createMusicPlayer({hostCommand,refreshRoom,toast,loadLists,loadTracks}){
  let activeDocument=document, account;
  const contexts=new WeakMap(), observed=new WeakSet();
  function activeToast(...args){(contexts.get(activeDocument)?.toast||toast)(...args);}

  const audio=new Audio();
  audio.preload='metadata';
  const dock=document.createElement('aside');
  dock.className='music-dock';dock.hidden=true;dock.setAttribute('aria-label','Music player');
  dock.innerHTML=`<song-poster aria-hidden="true"></song-poster>
    <div class="music-player-track"><small></small><strong class="music-title-window"><span class="music-title-text"></span></strong><span class="music-artist"></span></div>
    <div class="music-player-progress">
      <span aria-hidden="true" data-elapsed>0:00</span>
      <input type="range" data-control="seek" min="0" max="1" value="0" step="1" disabled aria-label="Playback position">
      <span aria-hidden="true" data-duration>—</span>
    </div>
    <div class="music-player-controls">
      <button type="button" data-control="shuffle" hidden></button>
      <button type="button" data-control="previous"></button><button type="button" data-control="listen"></button><button type="button" data-control="party" hidden></button><button type="button" data-control="next">Next</button>
      <button type="button" data-control="repeat" hidden></button>
      <button type="button" data-control="close" aria-label="Stop playback">×</button>
    </div>
    <div class="music-player-volume" role="group" aria-label="Volume"><button type="button" data-control="sound"></button><input aria-label="Volume" type="range" data-control="volume" min="0" max="1" step=".01" value=".5"></div>`;
  document.body.append(dock);
  const control=id=>dock.querySelector('[data-control="'+id+'"]');
  const seek=control('seek');
  const titleWindow=dock.querySelector('.music-title-window');
  const titleText=dock.querySelector('.music-title-text');
  const artist=dock.querySelector('.music-artist');
  const titleSize=new ResizeObserver(()=>{
    const overflow=Math.max(0,titleText.offsetWidth-titleWindow.clientWidth);
    titleWindow.classList.toggle('overflows',overflow>0);
    titleWindow.style.setProperty('--title-end',-overflow+'px');
    titleWindow.style.setProperty('--title-duration',Math.max(10,Math.min(32,overflow/10+10))+'s');
  });
  titleSize.observe(titleWindow);
  titleSize.observe(titleText);
  let queue=[],at=0,room=null,myId=null,key='',enabled=false,offset=0,wantsPlay=false,lastDuration='';
  let bookQueue=null,blocked=false;
  let slot=null,listId=null,scrubbing=false;
  let playlistTracks=[],shuffling=false,repeatMode='off';
  const mini=createMusicMini({loadLists,loadTracks,start:(id,songs)=>start(songs,false,id),layout:paint});
  setSongVolume(audio,musicVolume());
  window.addEventListener('music-volume-change',()=>{
    setSongVolume(audio,musicVolume());
    paint();
  });
  function track(){return room?room.queue[0]:queue[at];}
  function target(){
    return room.position+(room.since===null?0:Math.max(0,Date.now()+offset-room.since)/1000);
  }
  function setButton(id,icon,label){
    const button=control(id);
    if(button.title===label && button.dataset.icon===icon)return;
    button.dataset.icon=icon;button.title=label;button.setAttribute('aria-label',label);
    button.innerHTML=playerIcon(icon);
  }
  function paint(){
    const s=track();
    const placement=slot?.isConnected&&slot.ownerDocument===activeDocument?slot.dataset.musicPlayer:null;
    const inline=!mini.open&&!!s&&placement!==null&&placement===(room?'jam':listId);
    const bar=!mini.open&&!!s&&placement==='book';
    const parent=inline||bar?slot:mini.slot;
    if(dock.parentNode!==parent)parent.append(dock);
    dock.classList.toggle('music-player--inline',!!inline);
    dock.classList.toggle('music-player--bar',bar);
    dock.classList.toggle('music-player--mini',parent===mini.slot);
    dock.hidden=!s;
    mini.sync({hasTrack:!!s,listId,inParty:!!room,playing:!!s&&!audio.paused});
    if(!s)return;
    const poster=dock.querySelector('song-poster'),ids=posterIds(s).join(',');
    if(poster.dataset.mal!==ids)poster.dataset.mal=ids;
    const label=musicSongTitle(s);
    if(titleText.textContent!==label){
      titleText.textContent=label;
      titleWindow.title=label;
      for(const animation of titleText.getAnimations())animation.currentTime=0;
    }
    if(artist.textContent!==s.artist){
      artist.textContent=s.artist||'';
      artist.title=s.artist||'';
    }
    dock.querySelector('small').textContent=inline?'Now Playing':room?'Jam Party · '+room.name:listId&&listId!=='all'?'Playlist':'Songbook';
    control('listen').hidden=!!room;
    if(!room)setButton('listen',audio.paused?'play':'pause',audio.paused?'Play':'Pause');
    const silent=audio.muted||musicVolume()===0||!!room&&!enabled;
    setButton('sound',silent?'mute':'volume',silent?(room?'Listen here':'Unmute'):'Mute for me');
    control('volume').value=silent?0:musicVolume();
    control('previous').hidden=!!room;
    setButton('previous','previous','Previous song');
    setButton('next','next','Next song');
    setButton('close','stop','Stop playback');
    control('party').hidden=!room||room.host!==myId;
    setButton('party',room?.since===null?'play':'pause',room?.since===null?'Resume party':'Pause party');
    control('next').hidden=!!room&&room.host!==myId;
    control('close').hidden=!!room;
    for(const [id,icon,label,pressed] of [
      ['shuffle','shuffle','Shuffle playlist',shuffling],
      ['repeat',repeatMode==='one'?'repeat-one':'repeat',repeatLabels[repeatMode],repeatMode!=='off']
    ]){
      const button=control(id);
      button.hidden=!!room||!listId;
      button.setAttribute('aria-pressed',String(pressed));
      setButton(id,icon,label);
    }
    const duration=Number.isFinite(audio.duration)?audio.duration:room?.duration;
    const elapsed=room&&audio.readyState<1?target():audio.currentTime;
    const hasDuration=Number.isFinite(duration)&&duration>0;
    seek.disabled=!hasDuration||!!room&&room.host!==myId;
    seek.max=hasDuration?Math.ceil(duration):1;
    if(!scrubbing)seek.value=hasDuration?Math.min(elapsed,Number(seek.max)):0;
    dock.querySelector('[data-elapsed]').textContent=timestamp(Number(seek.value));
    dock.querySelector('[data-duration]').textContent=Number.isFinite(duration)?timestamp(duration):'—';
  }
  control('party').onclick=()=>hostCommand(room.since===null?'play':'pause').catch(err=>toast(err.message,true));
  function play(){
    if(blocked||wantsPlay||!audio.paused)return;
    wantsPlay=true;
    const requested=key;
    audio.play().catch(err=>{
      if(requested!==key||err.name==='AbortError')return;
      enabled=false;
      if(err.name!=='NotAllowedError')activeToast('This recording could not be played.',true);
    }).finally(()=>{if(requested===key){wantsPlay=false;paint();}});
  }
  function align(){
    const s=track(),next=s?(room?'jam:'+s.key:'local:'+s.id):'';
    if(next!==key){
      key=next;wantsPlay=false;lastDuration='';scrubbing=false;audio.pause();
      if(s)audio.src=songPlaybackSource(s);
      else{audio.removeAttribute('src');audio.load();}
    }
    if(s&&room&&audio.readyState>=1){
      const seconds=Math.min(target(),Number.isFinite(audio.duration)?audio.duration:Infinity);
      if(Math.abs(audio.currentTime-seconds)>1.25)audio.currentTime=seconds;
      if(room.host===myId&&room.duration===null&&lastDuration!==key&&Number.isFinite(audio.duration)&&audio.duration>0){
        lastDuration=key;
        hostCommand('duration',audio.duration).catch(()=>{lastDuration='';});
      }
    }
    if(!enabled||!s||room&&room.since===null)audio.pause();
    else play();
    paint();
  }
  function suspend(){
    enabled=false;audio.pause();paint();
  }
  function setRepeatMode(mode){
    repeatMode=mode;
    audio.loop=mode==='one';
  }
  function stop(){
    enabled=false;room=null;bookQueue=null;queue=[];at=0;listId=null;
    playlistTracks=[];shuffling=false;setRepeatMode('off');align();
  }
  function shuffled(tracks){
    return shuffleRandom([...tracks],createRandomSource().index);
  }
  async function stepBook(delta){
    const cursor=bookQueue;
    if(!cursor||cursor.loading)return;
    const index=at+delta;
    if(index>=0&&index<queue.length){at=index;enabled=true;align();return;}
    cursor.loading=true;
    try{
      const page=delta<0?(cursor.page>1?cursor.page-1:'last'):(cursor.hasMore?cursor.page+1:1);
      const result=await cursor.loadPage(page);
      if(cursor!==bookQueue)return;
      if(!result.rows.length){stop();return;}
      queue=result.rows;at=delta<0?queue.length-1:0;
      cursor.page=result.page;cursor.hasMore=result.hasMore;
      if(key==='local:'+queue[at].id)audio.currentTime=0;
      enabled=true;align();
    }catch(err){if(bookQueue===cursor)toast(err.message,true);}
    finally{cursor.loading=false;}
  }
  function localNext(){
    if(bookQueue){void stepBook(1);return;}
    if(++at>=queue.length){
      if(repeatMode!=='all'){stop();return;}
      at=0;
      if(key==='local:'+queue[at].id)audio.currentTime=0;
    }
    align();
  }
  audio.addEventListener('loadedmetadata',()=>{
    rememberSongLength(track(),audio.duration);
    align();
  });
  audio.addEventListener('timeupdate',paint);
  audio.addEventListener('play',()=>{
    paint();
    activeDocument.dispatchEvent(new activeDocument.defaultView.Event('music-playback-start'));
  });
  audio.addEventListener('pause',paint);
  audio.addEventListener('ended',()=>{
    if(room){
      if(room.host===myId&&room.duration===null)hostCommand('next').catch(()=>refreshRoom());
      else refreshRoom();
    }else localNext();
  });
  audio.addEventListener('error',()=>{if(key){suspend();activeToast('Audio unavailable. Retry playback or skip this song.',true);}});
  dock.onclick=ev=>{
    const action=ev.target.closest('button')?.dataset.control;
    if(action==='repeat'){
      setRepeatMode(repeatModes[(repeatModes.indexOf(repeatMode)+1)%repeatModes.length]);
      paint();
      return;
    }
    if(action==='shuffle'){
      const current=track();
      shuffling=!shuffling;
      if(shuffling){
        queue=[...queue.slice(0,at+1),...shuffled(queue.slice(at+1))];
      }else{
        queue=[...playlistTracks];
        at=queue.findIndex(song=>song.id===current.id);
      }
      paint();
      return;
    }
    if(action==='previous'&&!room){
      if(bookQueue){void stepBook(-1);return;}
      if(audio.currentTime>3||at===0)audio.currentTime=0;
      else {at--;align();}
      return;
    }
    if(action==='sound'){
      const turnOn=audio.muted||musicVolume()===0||!!room&&!enabled;
      if(turnOn&&musicVolume()===0)setMusicVolume(audibleMusicVolume());
      else if(!turnOn)setMusicVolume(0);
      if(room){
        enabled=turnOn;
        if(turnOn&&audio.error)audio.load();
        align();
      }else paint();
      return;
    }
    if(action==='listen'&&!room){
      if(audio.error)audio.load();
      enabled=audio.paused;align();
    }else if(action==='next'){
      if(room)hostCommand('next').catch(err=>toast(err.message,true));
      else localNext();
    }else if(action==='close')stop();
  };
  seek.addEventListener('pointerdown',()=>{scrubbing=true;});
  window.addEventListener('pointerup',()=>{scrubbing=false;});
  window.addEventListener('pointercancel',()=>{scrubbing=false;});
  dock.oninput=ev=>{
    if(ev.target===control('volume')){
      setMusicVolume(Number(ev.target.value));
      if(room){enabled=musicVolume()>0;align();}else paint();
    }
    if(ev.target===seek)dock.querySelector('[data-elapsed]').textContent=timestamp(Number(seek.value));
  };
  dock.onchange=ev=>{if(ev.target!==seek)return;const n=Number(seek.value);
    scrubbing=false;
    if(room)hostCommand('seek',n).catch(err=>toast(err.message,true));else audio.currentTime=n;
  };
  function watchDocument(doc){
    if(observed.has(doc))return;
    observed.add(doc);
    doc.defaultView.addEventListener('storage',ev=>{if(ev.key==='amqtours-gameplay-audio')suspend();});
    doc.addEventListener('play',ev=>{if(ev.target instanceof doc.defaultView.HTMLMediaElement&&ev.target!==audio)suspend();},true);
  }
  watchDocument(document);
  function start(tracks,shuffle,id=null,cursor=null){
    if(blocked)return;
    if(room){toast('Leave your Jam Party to play a personal playlist.',true);return;}
    stop();queue=[...tracks];listId=id;bookQueue=cursor;
    if(cursor){at=queue.findIndex(s=>s.id===cursor.id);if(at<0){stop();return;}}
    if(id){playlistTracks=[...tracks];shuffling=!!shuffle;}
    if(shuffle)queue=shuffled(queue);
    enabled=true;align();
  }
  return {stop,suspend,start,watchDocument,registerDocument(doc,options){
    contexts.set(doc,options);
    if(options.hostCommand){hostCommand=options.hostCommand;refreshRoom=options.refreshRoom;}
  },useDocument(doc){
    if(activeDocument===doc)return;
    activeDocument=doc;
    doc.body.append(mini.root);
    paint();
  },setBlocked(value){
    if(blocked===value)return;
    blocked=value;
    if(blocked)suspend();
    mini.setBlocked(blocked);
  },isPlaying:()=>!audio.paused&&!audio.ended,attachAccount(id){
    if(account===id)return;
    account=id;
    stop();
    mini.attachAccount(id);
  },updateLists:mini.updateLists,place(next,focused){
    slot=next;
    paint();
    if(focused&&dock.contains(focused)&&!dock.hidden&&!focused.hidden)focused.focus({preventScroll:true});
  },room(state,id,clockOffset){
    if(!state&&!room)return;
    if(state&&room?.id!==state.id){
      bookQueue=null;queue=[];at=0;listId=null;playlistTracks=[];shuffling=false;setRepeatMode('off');enabled=false;
    }
    room=state;myId=id;offset=clockOffset;align();
  },sync(clockOffset){offset=clockOffset;if(room)align();}};
}
