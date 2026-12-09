import {songMarketTrack} from './song-tiles.js?v=song-length';
import {musicSongTitle} from './music-titles.js';

export function mountFlashSongs(root,{api,modal,execute,escape:e,me,demo}){
  root.innerHTML='<header class="flash-song-heading"><h3>Songs</h3><p class="subtext" hidden>One copy of each song per opening</p></header><div data-flash-song-results aria-live="polite"></div>';
  const note=root.querySelector('.flash-song-heading p');
  const results=root.querySelector('[data-flash-song-results]');
  if(demo){results.textContent='Open the Gacha site to browse Flash Shop songs.';return;}
  let stock=new Map(),revision=0;
  const price=song=>Number(song.price).toLocaleString();
  function tile(song){
    const status=song.owned?'Owned':song.sold?'Sold out':'';
    return `<li class="song-market-tile">
      ${songMarketTrack(song,e,{showTypes:true})}
      <div class="song-market-sale"><strong>✦ ${price(song)} <small>credits</small></strong>
        ${status?`<span class="flash-song-status" data-status="${song.owned?'owned':'sold'}">${status}</span>`:
          `<button type="button" class="button mint" ${me?'':'data-action="account"'} data-flash-song="${song.id}" aria-label="${me?'Buy':'Sign in to buy'} ${e(musicSongTitle(song))}">${me?'Buy':'Sign in'}</button>`}
      </div>
    </li>`;
  }

  async function draw(){
    const request=++revision;
    results.setAttribute('aria-busy','true');
    try{
      const {open,rows}=await api('flash-songs');
      if(!root.isConnected||request!==revision)return;
      stock=new Map(rows.map(song=>[song.id,song]));
      const hasStock=open&&rows.length>0;
      note.hidden=!hasStock;
      results.innerHTML=hasStock?`<ul class="song-market-grid flash-song-grid">${rows.map(tile).join('')}</ul>`:
        `<p class="subtext">${open?'No songs are available yet.':'Songs return at the next opening.'}</p>`;
    }catch(error){
      if(!root.isConnected||request!==revision)return;
      note.hidden=true;
      results.innerHTML='<p role="alert">'+e(error.message)+' <button type="button" class="text-button" data-flash-retry>Retry</button></p>';
    }finally{
      if(request===revision)results.removeAttribute('aria-busy');
    }
  }
  root.addEventListener('refresh-song-page',()=>void draw());
  root.onclick=event=>{
    if(event.target.closest('[data-flash-retry]')){void draw();return;}
    const button=event.target.closest('[data-flash-song]');
    const song=stock.get(Number(button?.dataset.flashSong));
    if(!me||!song||song.sold||song.owned)return;
    modal(`<h2>Buy ${e(musicSongTitle(song))}</h2><form class="stack" data-flash-purchase>
      <p>Add this song to My Songs for <strong>${price(song)} credits</strong>.</p>
      <div class="form-error" role="alert"></div><button type="submit" class="button mint">Buy for ${price(song)} credits</button></form>`);
    const form=document.querySelector('[data-flash-purchase]');
    form.onsubmit=event=>{
      event.preventDefault();event.stopPropagation();
      void execute('flash-songs',{slot:song.id},null,form);
    };
  };
  void draw();
}
