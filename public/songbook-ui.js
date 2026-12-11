import { pagination } from './pagination.js';
import {preserveSearch} from './live-search.js';
import {collectionPeoplePanel} from './card-collectors.js';
import {songListingForm,songListingRequest} from './song-listing-form.js';
import {DUPLICATE_NOTES,SONG_SELL_PRICE,SONG_EXCHANGE_COST,SONG_PACK_PRICE,SONG_PACK_SIZE} from './song-pack-rules.js';
import {songTile,songListButton,songSellButton} from './song-tiles.js?v=song-length';
import {reviewSongBatch,songSaleSortControl,compareSongsForSale} from './song-batch-sale.js?v=song-length';

import {quantityInput} from './quantity-input.js';

const packArt = '<span class="song-pack-art" aria-hidden="true"><span class="song-pack-disc"></span><span class="song-pack-sleeve">✦</span></span>';
const volumeControl = '<label class="song-preview-volume">Volume <input type="range" data-song-volume min="0" max="1" step=".01" value=".5"></label>';

export function songPackTile(catalogueHref){
  return `<section class="songbook-tile"><div><h2>Song Pack</h2><p>${SONG_PACK_SIZE} recordings per pack · ${DUPLICATE_NOTES} Note per duplicate</p><div class="song-pack-buttons"><button class="button" data-action="songbook-review">✦ ${SONG_PACK_PRICE} · Open pack</button><a class="button secondary" href="${catalogueHref}&amp;choose=1">Choose a song · ${SONG_EXCHANGE_COST} Notes</a><a class="text-button" href="${catalogueHref}">Song Catalogue</a></div></div>${packArt}</section>`;
}
export function songProgress({themes,inserts,linked}){
  if(linked===false)return '<small>This anime has no verified MAL link yet.</small>';
  if(!themes[1]&&!inserts[1])return '<small>No collectible songs are linked to this anime yet.</small>';
  return `<div class="songbook-progress"><strong>Songs · ${themes[0]} / ${themes[1]} OP &amp; ED</strong><progress aria-label="Opening and ending collection" max="${themes[1]||1}" value="${themes[0]}"></progress><small>Inserts · ${inserts[0]} / ${inserts[1]}</small></div>`;
}
export function createSongbookUI({api,modal,itemModal=()=>modal,dismiss,escape:e,execute,balance,rememberCards,avatarHTML,profileURL,number}){
  let current={owned:false,series:'',q:'',page:1}, version='';
  let opening=null,pullOrder='';
  const button=(action,label,attrs='')=>`<button class="button secondary" data-action="${action}" ${attrs}>${label}</button>`;
  const badge=(label,kind)=>`<span class="song-badge song-badge--${kind}">${label}</span>`;
  const notes=amount=>`<span class="song-notes"><span aria-hidden="true">♫</span> ${amount} Notes</span>`;
  let browseRevision=0;
  async function browse(options,live=false){
    const revision=++browseRevision;
    current={owned:false,series:'',q:'',page:1,...options};
    if(!live)modal('<div class="songbook-loading" role="status">Loading songbook…</div>',true);
    const target=document.querySelector(live?'#modal #songbook-search':'#modal .songbook-loading');
    let data;
    try{data=await api('songbook?'+new URLSearchParams({...current,owned:current.owned?'1':'0'}));}
    catch(error){if(target?.isConnected&&revision===browseRevision&&!live)target.textContent=error.message;return;}
    if(revision!==browseRevision||!target?.isConnected||!target.closest('dialog').open)return;
    const restore=preserveSearch(document,"#songbook-search input[name=q]");
    version=data.version;
    const tiles=data.rows.map(song=>songTile(song,{
      escape:e, listingVenue:current.venue||'shop',
      badge:song.owned?badge('Owned','owned'):'',
      version:data.version,
    })).join('');
    modal(`<section><header class="songbook-heading"><h2>${current.series?'Anime Songbook':'Songbook'}</h2>${notes(data.notes)}</header>
      <div class="songbook-tools"><div class="songbook-tabs">${button('songbook-open','All Songs',`data-venue="${e(current.venue||'shop')}" aria-pressed="${!current.owned&&!current.series}"`)}${button('songbook-owned','My Songs',`data-venue="${e(current.venue||'shop')}" aria-pressed="${current.owned}"`)}</div>
      <form id="songbook-search" role="search"><input class="search" type="search" name="q" maxlength="120" aria-label="${current.owned?'Search my songs':'Search songs'}" placeholder="Song, artist or anime" value="${e(current.q)}"><button class="button secondary">Search</button></form></div>
      ${data.progress?songProgress(data.progress):''}
      ${data.rows.some(song=>song.audio)?volumeControl:''}
      ${tiles?`<ul class="song-tiles">${tiles}</ul>`:current.q?'<p class="subtext">No songs match your search.</p>':'<p class="subtext">No songs to show.</p>'}
      ${pagination(current.page,{pages:data.maxPage,through:data.through,more:data.hasMore,action:'songbook-page'})}</section>`,true,'songbook-dialog');
    restore();
  }
  function pullTile(song){
    return songTile(song,{
      escape:e,catalogue:true,packResult:true,
      badge:song.duplicate?badge(`Duplicate · +${DUPLICATE_NOTES} Note`,'duplicate'):song.sold?badge('Sold','duplicate'):badge('New','new'),
    });
  }
  function updatePulls(id,changes){
    const pulls=opening?.pulls.filter(song=>song.id===id);
    if(!pulls?.length)return;
    for(const song of pulls)Object.assign(song,changes);
    const song=pulls[0];
    for(const tile of document.querySelectorAll(`[data-pack-song="${id}"]`)){
      if(song.sold)tile.outerHTML=pullTile(song);
      else {
        const sale=tile.querySelector('.song-sale-actions');
        if(sale)sale.innerHTML=songListButton(song,e)+songSellButton(song,e);
      }
    }
    syncPackSaleButton();
  }
  const canSellPull=song=>!song.duplicate&&!song.sold&&!song.protected&&!song.listed;
  function syncPackSaleButton(){
    const control=document.querySelector('[data-action="songbook-pack-batch-sale"]');
    if(control)control.disabled=!opening?.pulls.some(canSellPull);
  }
  document.addEventListener('songbook-changed',event=>{
    for(const id of event.detail?.sold||[])updatePulls(id,{sold:true});
  });
  function reveal(result,page=1){
    if(opening!==result)pullOrder='';
    opening=result;
    const pages=Math.ceil(result.pulls.length/20);
    const ordered=pullOrder?[...result.pulls].sort((a,b)=>compareSongsForSale(a,b,pullOrder)):result.pulls;
    const tiles=ordered.slice((page-1)*20,page*20).map(pullTile).join('');
    const pack = result.pulls.length > 1;
    const quantity=result.pulls.length/SONG_PACK_SIZE;
    const heading=pack?(quantity>1?`Your ${quantity} Song Packs`:'Your Song Pack'):result.pulls[0].duplicate?'Duplicate Song':'Song Collected';
    modal(`<header class="songbook-heading" data-pack-opening><h2>${heading}</h2>${notes(result.notes)}</header>
      ${pack?`<div class="song-pack-result-tools">${result.opening?button('songbook-pack-batch-sale','Review Batch Sale →',result.pulls.some(canSellPull)?'':'disabled'):''}${songSaleSortControl('Pull order','data-song-pull-sort',pullOrder)}</div>`:''}
      <ul class="song-tiles song-tiles--reveal song-tiles--catalogue">${tiles}</ul>
      ${pages>1?pagination(page,{pages,action:'songbook-results'}):''}
      <div class="songbook-footer">${volumeControl}${pack?button('songbook-review',quantity===1?'Open another pack':`Open ${quantity} more packs`,`data-count="${quantity}" ${balance()<quantity*SONG_PACK_PRICE?'disabled':''}`):''}${button('songbook-owned','My Songs')}</div>`,pack,'songbook-dialog');
    document.querySelector('[data-song-pull-sort]')?.addEventListener('change',event=>{
      pullOrder=event.target.value;
      reveal(result);
      document.querySelector('[data-song-pull-sort]')?.focus({preventScroll:true});
    });
  }
  async function click(action,t){
    if(action==='songbook-pack-batch-sale'&&opening?.opening){
      const result=opening;
      await reviewSongBatch({api,modal:itemModal(t),execute,escape:e,cancel:dismiss,
        params:new URLSearchParams({opening:result.opening}),active:()=>opening===result});
      return;
    }
    if(action==='songbook-list'){
      const {title,artist='',id,venue='shop'}=t.dataset;
      const unprotect=t.dataset.unprotect==='1';
      itemModal(t)(songListingForm({id:Number(id),title,artist},venue,e,unprotect));
      const form=document.querySelector('[data-song-listing-form]');
      form.onsubmit=async event=>{
        event.preventDefault();event.stopPropagation();
        const fields=new FormData(form),song=Number(id);
        const {action,body}=songListingRequest(song,venue,fields,unprotect);
        const result=await execute(action,body,null,form);
        if(result){updatePulls(song,{listed:true,...(unprotect?{protected:false}:{})});document.dispatchEvent(new Event('songbook-changed'));}
      };
      return;
    }
    if(action==='songbook-sell-review'){
      const {id,acquired,title}=t.dataset;
      itemModal(t)(`<h2>Sell ${e(t.dataset.label||title)}?</h2><p>You’ll receive ${SONG_SELL_PRICE} credits. This removes the song from your Songbook and playlists.</p><div class="form-error" role="alert"></div>${button('songbook-sell','Sell for '+SONG_SELL_PRICE+' credits',`data-id="${Number(id)}" data-acquired="${Number(acquired)}" data-title="${e(title)}"`)}`);
      return;
    }
    if(action==='songbook-sell'){
      const result=await execute(action,{id:Number(t.dataset.id),acquired:Number(t.dataset.acquired),title:t.dataset.title});
      if(result){updatePulls(Number(t.dataset.id),{sold:true});document.dispatchEvent(new Event('songbook-changed'));}
      return;
    }
    if(action==='songbook-results'&&opening)return reveal(opening,Number(t.dataset.page));
    if(action==='songbook-open')return browse({series:t.dataset.series||'',venue:t.dataset.venue||'shop'});
    if(action==='songbook-owned')return browse({owned:true,venue:t.dataset.venue||'shop'});
    if(action==='songbook-page')return browse({...current,page:Number(t.dataset.page)});
    if(action==='songbook-collection'){
      const {id,index,listing,version,key,title,duplicate}=t.dataset;
      const group=t.dataset.view==='wanted'?'wishlist':'owners',friends=t.dataset.friends||'0';
      const page=Number(t.dataset.page)||1;
      const identity=listing?{listing}:index===undefined?{id}:{index,version,key};
      const attrs=Object.entries({...identity,title,duplicate}).filter(([,v])=>v!==undefined).map(([k,v])=>`data-${k}="${e(v)}"`).join(' ');
      itemModal(t)('<p class="song-collection-loading" role="status">Loading collection…</p>');
      const placeholder=document.querySelector('.song-collection-loading');
      let data;
      try{data=await api('songbook?'+new URLSearchParams({view:'collection',...identity,group,page,friends}));}
      catch(err){if(placeholder?.isConnected)placeholder.textContent=err.message;return;}
      if(!placeholder?.isConnected||!placeholder.closest('dialog').open)return;
      const buy=index===undefined?'':button('songbook-choice',`Buy for ${SONG_EXCHANGE_COST} Notes`,attrs+(data.notes<SONG_EXCHANGE_COST?' disabled':''));
      rememberCards(data.cards);
      const panel=collectionPeoplePanel(data,{escape:e,number,avatarHTML,profileURL,signedIn:true,
        kind:'song',heading:e(title),identity:attrs,action});
      modal(panel+(buy?`<footer class="songbook-footer">${notes(data.notes)}${buy}</footer>`:''),true);
      return;
    }
    if(action==='songbook-flag'){
      t.disabled=true;
      const {flag,id,index,key,version,listing}=t.dataset;
      const enabled=t.getAttribute('aria-pressed')!=='true';
      try{
        await api('songbook-flag',{flag,enabled,...(id?{id:Number(id)}:listing?{listing:Number(listing)}:{index:Number(index),key,version})});
        for(const song of opening?.pulls||[]){
          if(flag==='showcased'&&enabled)song.showcased=false;
          if(String(song.id)===id)song[flag]=enabled;
        }
        for(const button of document.querySelectorAll('[data-action="songbook-flag"]')){
          if(flag==='showcased'&&enabled&&button.dataset.flag===flag)button.setAttribute('aria-pressed','false');
          if(button.dataset.flag===flag&&(id?button.dataset.id===id:listing?button.dataset.listing===listing:button.dataset.key===key)){
            button.setAttribute('aria-pressed',String(enabled));
            const marker=button.closest('li')?.querySelector('[data-song-marker="'+flag+'"]');
            if(marker)marker.hidden=!enabled;
          }
        }
        if(id&&['protected','wishlist','forTrade'].includes(flag))updatePulls(Number(id),{[flag]:enabled});
        t.dispatchEvent(new Event('song-preference-saved',{bubbles:true}));
        document.dispatchEvent(new CustomEvent('songbook-changed',{detail:{flag}}));
      }finally{t.disabled=false;}
      return;
    }
    if(action==='songbook-review'){
      const max=Math.min(100,Math.max(0,Math.floor(balance()/SONG_PACK_PRICE)));
      const count=Math.min(max,Math.max(1,Number(t.dataset.count)||1));
      modal(`${packArt}<h2>Open Song Packs</h2><p>${SONG_PACK_SIZE} songs per pack · ${DUPLICATE_NOTES} Note per duplicate</p>
        <form id="song-pack-form" data-pack-price="${SONG_PACK_PRICE}">
          ${quantityInput({id:'song-pack-count',name:'count',label:'Packs to Open',min:max?1:0,max,value:count})}
          <div class="form-error" role="alert"></div><button type="submit" class="button full" data-pack-total ${max?'':'disabled'}>${max?'✦ Open for '+(count*SONG_PACK_PRICE).toLocaleString('en-US')+' credits':'Insufficient credits'}</button></form>`,false,'song-pack-confirm');
      return;
    }
    if(action==='songbook-choice'){
      const copy=t.dataset.duplicate==='true'?'You already own this song. Buying it again returns '+DUPLICATE_NOTES+' Note.':'Add this recording to your Songbook.';
      modal(`<h2>${e(t.dataset.title)}</h2><p>${copy}</p><div class="form-error" role="alert"></div>${button('songbook-redeem','Buy for '+SONG_EXCHANGE_COST+' Notes',`data-index="${Number(t.dataset.index)}" data-key="${e(t.dataset.key)}" data-version="${e(t.dataset.version||version)}"`)}`);
      return;
    }
    if(action==='songbook-redeem')
      await execute(action,{version:t.dataset.version||version,index:Number(t.dataset.index),key:t.dataset.key},result=>{
        reveal(result);
        document.dispatchEvent(new Event('songbook-changed'));
      });
  }
  return {click,openPacks:(count,form)=>execute('songbook-pack',{count},result=>{
    reveal(result);
    document.dispatchEvent(new Event('songbook-changed'));
  },form),search:q=>browse({...current,q,page:1},true)};
}
