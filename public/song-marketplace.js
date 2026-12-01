import {songFilterBar,songFilterParams,songFilters,SONG_FILTER_DEFAULTS} from './song-filters.js?v=marketplace';
import {songPoster} from './song-posters.js';

import {songQuickActions,songCollectionButton,songAddButton} from './song-tiles.js?v=market-controls';

// Buying refreshes the wallet and remounts the shop. Retain each listing tab's
// applied filters and page for this signed-in viewer across those renders.
let viewer;
const views = new Map();
export function mountSongMarketplace(root,{api,modal,execute,escape:e,me,playSong}){
  if(viewer!==me){viewer=me;views.clear();}
  const section=root.dataset.songPanel;
  if(!views.has(section))views.set(section,{page:1,expanded:false,filters:{...SONG_FILTER_DEFAULTS}});
  const view=views.get(section);
  let revision=0, listings=new Map(), maxPage=null, hasNext=false;
  root.innerHTML='<h2 class="song-market-heading">'+(section==='market'?'Song Marketplace':'Your Song Listings')+'</h2><div data-market-toolbar></div><div aria-live="polite" data-market-results></div>';
  const toolbar=root.querySelector('[data-market-toolbar]'), results=root.querySelector('[data-market-results]');
  let lastPopulatedPage=0;
  function renderToolbar(){
    toolbar.innerHTML=songFilterBar(view.filters,{escape:e,expanded:view.expanded,defaultOrder:'Newest first',catalogue:true,marketplace:true});
  }
  function listingTile(s){
    const own=s.seller===me;
    return `<li class="song-market-tile" ${s.created?`title="Listed ${e(new Date(s.created).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'}))}"`: ''}>
      <div class="song-market-track"><div class="song-market-cover"><span aria-hidden="true">♫</span>${songPoster(s)}</div>
      <div class="song-market-info"><strong title="${e(s.title)}">${e(s.title)}</strong>
      <span title="${e(s.artist)}">${e(s.artist)}</span>
      <small title="${e(s.anime?.[0]?.name||'')}">${e(s.anime?.[0]?.name||'')}</small></div></div>
      <div class="song-tile-options">${songQuickActions(s,e)}${songCollectionButton(s,e)}</div>
      ${s.id?`<div class="song-market-playback">${s.audio?`<button type="button" class="song-dock-play" data-market-play="${Number(s.listing)}">▶ Play</button>`:''}${songAddButton(s,e)}</div>`:''}
      <div class="song-market-sale"><div><span class="song-market-seller" title="${e(s.sellerName)}">${e(s.sellerName)}</span>
      <strong>${Number(s.price).toLocaleString()} <small>credits</small></strong></div>
      ${own?`<button class="button secondary" data-action="reprice-listing" data-id="${s.listing}" data-price="${s.price}">Change price</button>`:''}
      <button type="button" class="button ${own?'secondary':'mint'}" data-market-listing="${Number(s.listing)}" ${!own&&s.owned?'disabled':''}>${own?'Withdraw':s.owned?'Owned':'Buy'}</button></div></li>`;
  }
  function pager(total){
    return `<nav class="song-market-pages" aria-label="Song marketplace pages">
      ${total===null?'':`<span>${total.toLocaleString()} ${total===1?'listing':'listings'}</span>`}
      <button type="button" class="button secondary" data-market-step="-1" ${view.page===1?'disabled':''}>Previous</button>
      <form data-market-jump><label>Page <input aria-label="Go to page" type="number" inputmode="numeric" min="1" ${maxPage===null?'':`max="${maxPage}"`} value="${view.page}" required>${maxPage===null?'':` of ${maxPage}`}</label>
      <button type="submit" class="button secondary">Go</button></form>
      <button type="button" class="button secondary" data-market-step="1" ${hasNext?'':'disabled'}>Next</button></nav>`;
  }
  async function draw(){
    const request=++revision;
    const params=songFilterParams(view.filters);
    params.set('section',section);params.set('page',view.page);
    results.setAttribute('aria-busy','true');
    try{
      const data=await api('song-market?'+params);
      if(!root.isConnected||request!==revision)return;
      view.page=data.page;
      const total=Number.isSafeInteger(data.total)&&data.total>=0?data.total:null;
      // Earlier responses carry only page, rows and hasMore.
      maxPage=Number.isSafeInteger(data.maxPage)&&data.maxPage>=1?data.maxPage:
        total!==null?Math.max(1,Math.ceil(total/20)):null;
      if(maxPage===null && !data.hasMore && !data.rows.length && view.page>1){
        // An older server does not clamp an out-of-range page after a sale or jump.
        view.page=lastPopulatedPage>0 && lastPopulatedPage<view.page?lastPopulatedPage:view.page-1;
        return draw();
      }
      if(maxPage===null && data.hasMore===false)maxPage=view.page;
      hasNext=maxPage===null?data.hasMore===true:view.page<maxPage;
      if(data.rows.length)lastPopulatedPage=view.page;
      listings=new Map(data.rows.map(s=>[s.listing,s]));
      results.innerHTML=(data.rows.length?`<ul class="song-market-grid">${data.rows.map(listingTile).join('')}</ul>`:'<p class="notice">No matching song listings.</p>')+pager(total);
    }catch(error){
      if(root.isConnected&&request===revision)results.textContent=error.message;
    }finally{
      if(request===revision)results.removeAttribute('aria-busy');
    }
  }
  function applyFilters(form){
    const params=new URLSearchParams(new FormData(form));
    view.filters=songFilters(params);
    if(['price-low','price-high'].includes(params.get('order')))view.filters.order=params.get('order');
    view.page=1;void draw();
  }
  results.addEventListener('song-preference-saved',()=>void draw());
  root.onsubmit=event=>{
    event.preventDefault();event.stopPropagation();
    const form=event.target;
    if(form.matches('[data-market-jump]')){
      const page=form.querySelector('input').valueAsNumber;
      if(Number.isInteger(page)&&page>=1&&page<=(maxPage??100000)){view.page=page;void draw();}
    }else if(form.matches('[data-song-filters]'))applyFilters(form);
  };
  root.onchange=event=>{
    if(event.target.matches('select,input[type=checkbox]')&&toolbar.contains(event.target))applyFilters(event.target.form);
  };
  root.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.dataset.marketPlay){
      const song=listings.get(Number(button.dataset.marketPlay));
      if(song?.id&&song.audio)playSong(song);
    }else if(button.dataset.music==='filters'){
      event.stopPropagation();
      view.expanded=!view.expanded;
      button.setAttribute('aria-expanded',String(view.expanded));
      toolbar.querySelector('.card-filter-options').hidden=!view.expanded;
    }else if(button.dataset.music==='clear-filters'){
      event.stopPropagation();
      view.filters={...SONG_FILTER_DEFAULTS};view.page=1;renderToolbar();void draw();
    }else if(button.dataset.marketStep){
      view.page=Math.min(maxPage??100000,Math.max(1,view.page+Number(button.dataset.marketStep)));void draw();
    }else if(button.dataset.marketListing){
      const s=listings.get(Number(button.dataset.marketListing));
      if(!s)return;
      if(s.seller===me){void execute('cancel-listing',{listing:s.listing,venue:'shop'});return;}
      modal(`<h2>Buy song</h2><p>${e(s.title)} · ${e(s.artist)}</p><form class="stack" data-song-transaction><p>${Number(s.price).toLocaleString()} credits</p><div class="form-error" role="alert"></div><button class="button mint" type="submit">Buy song</button></form>`);
      const form=document.querySelector('[data-song-transaction]');
      form.onsubmit=ev=>{ev.preventDefault();ev.stopPropagation();void execute('buy-listing',{listing:s.listing},null,form);};
    }
  };
  renderToolbar();void draw();
}
