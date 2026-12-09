import {musicAnimeTitle,musicSongTitle} from './music-titles.js';
import {SONG_SELL_PRICE} from './song-pack-rules.js';
import {songMarketTrack} from './song-tiles.js?v=song-pack-batch';

const collator=new Intl.Collator(undefined,{sensitivity:'base',numeric:true});
export function compareSongsForSale(a,b,order){
  const name=song=>order==='artist'?song.artist:musicAnimeTitle(song.anime?.[0]);
  return collator.compare(name(a)||'',name(b)||'') ||
    collator.compare(musicSongTitle(a),musicSongTitle(b));
}

export function songSaleSortControl(initial,attrs='',order=''){
  return `<label class="song-batch-sort">Sort By<select ${attrs}><option value="">${initial}</option><option value="anime" ${order==='anime'?'selected':''}>Anime title</option><option value="artist" ${order==='artist'?'selected':''}>Artist</option></select></label>`;
}

function songBatchReview({rows,hasMore},e,pack){
  return `<form class="batch-review" data-song-batch-form aria-labelledby="song-batch-review-title">
    <header><h2 id="song-batch-review-title">Review Song Batch Sale</h2>
      <p>Each song sells for ${SONG_SELL_PRICE} credits. Uncheck any you want to keep. Sold songs are removed from your playlists.</p>
      ${songSaleSortControl('Current order','data-song-batch-sort')}</header>
    <div class="batch-scroll" role="region" aria-label="Songs included in sale" tabindex="0">
      <ul class="batch-grid song-batch-grid">${rows.map((song,index)=>`
        <li class="song-market-tile"><label class="song-batch-item"><input type="checkbox" name="song" value="${index}" checked aria-label="Sell ${e(musicSongTitle(song))}">
          ${songMarketTrack(song,e,{showTypes:true})}</label></li>`).join('')}</ul></div>
    <div class="batch-footer">${hasMore?'<p>This batch shows the first '+rows.length.toLocaleString()+' eligible songs.</p>':''}
      <div class="form-error" role="alert"></div><div class="batch-actions"><div>
        <small data-song-batch-count></small><strong data-song-batch-total></strong></div>
      <button type="button" class="button secondary" ${pack?'data-song-batch-cancel':'data-close-dialog'}>Cancel</button>
      <button class="button" type="submit">Sell Songs</button></div></div>
  </form>`;
}

export async function reviewSongBatch({api,modal,execute,escape:e,params,active,cancel}){
  params.set('view','batch-sale');
  const pack=params.has('opening');
  modal('<section data-song-batch-loading><h2>Review Song Batch Sale</h2><p role="status">Loading eligible songs…</p></section>');
  const loading=document.querySelector('#modal-body [data-song-batch-loading]');
  if(!loading)return;
  let quote;
  try{quote=await api('songbook?'+params);}
  catch(error){if(loading.isConnected)loading.querySelector('p').textContent=error.message;return;}
  if(!active()||!loading.isConnected||!loading.closest('dialog')?.open)return;
  if(!quote.rows.length){
    loading.querySelector('p').textContent=pack?'No new songs from this opening are eligible to sell.':'No unprotected, unlisted songs match your search.';
    return;
  }
  modal(songBatchReview(quote,e,pack),false,'batch-dialog');
  const form=document.querySelector('#modal-body [data-song-batch-form]');
  if(!form)return;
  const submit=form.querySelector('button[type=submit]');
  const total=form.querySelector('[data-song-batch-total]');
  const count=form.querySelector('[data-song-batch-count]');
  const grid=form.querySelector('.song-batch-grid');
  const tiles=[...grid.children].map((tile,index)=>({tile,song:quote.rows[index]}));
  const fields=[...form.querySelectorAll('input[type=checkbox]')];
  const selected=()=>fields.flatMap((field,index)=>field.checked?[quote.rows[index]]:[]);
  function update(){
    const n=selected().length;
    count.textContent=n.toLocaleString()+' '+(n===1?'song':'songs');
    total.textContent='✦ '+(n*SONG_SELL_PRICE).toLocaleString()+' credits';
    submit.textContent='Sell '+count.textContent;
    submit.disabled=!n;
  }
  form.querySelector('[data-song-batch-cancel]')?.addEventListener('click',cancel);
  form.querySelector('[data-song-batch-sort]').addEventListener('change',event=>{
    const order=event.target.value;
    const ordered=order?[...tiles].sort((a,b)=>compareSongsForSale(a.song,b.song,order)):tiles;
    grid.append(...ordered.map(({tile})=>tile));
  });
  form.addEventListener('change',update);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    event.stopPropagation();
    if(submit.disabled)return;
    const items=selected().map(({id,acquired,title})=>({id,acquired,title}));
    fields.forEach(field=>{field.disabled=true;});
    try{
      const result=await execute('songbook-sell-batch',pack?{items,opening:params.get('opening')}:{items},null,form);
      if(result)document.dispatchEvent(new CustomEvent('songbook-changed',{detail:{sold:result.sold}}));
    }finally{
      fields.forEach(field=>{field.disabled=false;});
      update();
    }
  });
  update();
}
