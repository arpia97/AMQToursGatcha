export function createMusicMini({loadLists,loadTracks,start,layout}){
  const root=document.createElement('div');
  root.className='gacha-music-mini';
  root.hidden=true;
  root.innerHTML=`<button class="music-mini-toggle" type="button" aria-controls="gacha-mini-player" aria-expanded="false" aria-label="Open music player">♫</button>
    <section id="gacha-mini-player" class="music-mini-panel" aria-label="Music player" hidden>
      <div class="music-mini-picker">
        <select aria-label="Playlist"><option value="all">All My Songs</option></select>
        <button class="button secondary" type="button" data-play-list>Play</button>
      </div>
      <p role="status" class="music-mini-status" hidden></p>
      <div class="music-mini-slot"></div>
    </section>`;
  document.body.append(root);
  const toggle=root.querySelector('button');
  const panel=root.querySelector('.music-mini-panel');
  const select=panel.querySelector('select');
  const play=panel.querySelector('[data-play-list]');
  const status=panel.querySelector('[role=status]');
  const slot=panel.querySelector('.music-mini-slot');
  let account=null,activeList=null,inParty=false,pending=false,request=0,played=false;
  let listsRequest=0;

  function notice(message){
    status.hidden=!message;
    status.textContent=message;
  }
  function controls(){
    select.disabled=inParty||pending;
    play.disabled=inParty||pending;
    play.hidden=inParty||played&&select.value===activeList;
  }
  function updateLists({lists=[],automaticLists=[]}){
    const selected=select.value;
    select.replaceChildren(new Option('All My Songs','all'),
      ...[...automaticLists,...lists].map(({name,id})=>new Option(name,id)));
    select.value=[...select.options].some(option=>option.value===selected)?selected:
      [...select.options].some(option=>option.value===activeList)?activeList:'all';
    controls();
  }
  function setOpen(open){
    panel.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open?'Close music player':'Open music player');
    layout();
  }
  async function show(){
    setOpen(true);
    const token=++listsRequest;
    try{
      const lists=await loadLists();
      if(token===listsRequest)updateLists(lists);
    }catch{
      if(token===listsRequest&&!pending&&!inParty)notice('Playlists couldn’t load. Reopen the player to retry.');
    }
  }
  async function playSelection(){
    if(pending||inParty)return;
    const token=++request,id=select.value;
    pending=true;
    notice('Loading playlist…');
    controls();
    try{
      const {tracks}=await loadTracks(id);
      if(token!==request||inParty)return;
      if(!tracks.length){notice(id==='all'?'Your Songbook is empty.':'This playlist is empty.');return;}
      const focused=document.activeElement===play;
      start(id,tracks);
      if(focused&&!panel.hidden)slot.querySelector('[data-control=listen]')?.focus();
      notice('');
    }catch(error){
      if(token===request)notice(error.message||'The playlist couldn’t load.');
    }finally{
      if(token===request){pending=false;controls();}
    }
  }
  toggle.onclick=()=>{if(panel.hidden)void show();else setOpen(false);};
  select.onchange=()=>void playSelection();
  play.onclick=()=>void playSelection();
  root.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||panel.hidden)return;
    event.stopPropagation();
    setOpen(false);
    toggle.focus();
  });

  return {slot,get open(){return !panel.hidden;},updateLists,attachAccount(id){
    if(id===account)return;
    account=id;
    request++;
    listsRequest++;
    pending=false;
    activeList=null;
    select.value='all';
    notice('');
    updateLists({});
    root.hidden=!id;
    setOpen(false);
  },sync({hasTrack,listId,inParty:party,playing}){
    if(root.dataset.playing!==String(playing))root.dataset.playing=String(playing);
    if(inParty!==party){
      inParty=party;
      notice(party?'You’re listening in a Jam Party.':'');
    }
    if(played===hasTrack&&activeList===listId&&select.disabled===(party||pending))return;
    played=hasTrack;
    activeList=listId;
    if(listId&&[...select.options].some(option=>option.value===listId))select.value=listId;
    controls();
  }};
}
