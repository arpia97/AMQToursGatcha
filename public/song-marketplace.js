import { pagination } from './pagination.js';
import {liveSearch} from './live-search.js';
import {songFilterBar,songFilterParams,songFilters,SONG_FILTER_DEFAULTS} from './song-filters.js';

import {songQuickActions,songCollectionButton,songAddButton,songMarketTrack} from './song-tiles.js?v=song-length';
import {musicSongTitle} from './music-titles.js';

// Retain each listing tab's filters and page across shop renders for this viewer.
let viewer;
const views = new Map();
export function mountSongMarketplace(root,{api,modal,execute,escape:e,me,playSong}){
  if(viewer!==me){viewer=me;views.clear();}
  const section=root.dataset.songPanel;
  if(!views.has(section))views.set(section,{page:1,expanded:false,filters:{...SONG_FILTER_DEFAULTS}});
  const view=views.get(section);
  let pending, displayedPage=view.page, listings=new Map(), maxPage=null, hasNext=false;
  root.innerHTML='<h2 class="song-market-heading">'+(section==='market'?'Song Marketplace':'Your Song Listings')+'</h2><div data-market-toolbar></div><div aria-live="polite" data-market-results></div>';
  const toolbar=root.querySelector('[data-market-toolbar]'), results=root.querySelector('[data-market-results]');
  let lastPopulatedPage=0;
  function renderToolbar(){
    toolbar.innerHTML=songFilterBar(view.filters,{escape:e,expanded:view.expanded,defaultOrder:'Newest first',catalogue:true,marketplace:true,listingDate:section==='listings'});
  }
  function listingTile(s){
    const own=s.seller===me;
    const price=Number(s.price).toLocaleString();
    const play=s.id&&s.audio? `<button type="button" class="song-play song-market-preview" data-market-play="${Number(s.listing)}" aria-label="Play ${e(musicSongTitle(s))}" title="Play song"><span aria-hidden="true"></span></button>` : '';
    return `<li class="song-market-tile" ${s.created?`title="Listed ${e(new Date(s.created).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'}))}"`: ''}>
      ${songMarketTrack(s,e,{showTypes:true,coverAction:play})}
      <div class="song-tile-options">
        <div class="song-market-quick-actions">${songQuickActions(s,e)}${s.id?songAddButton(s,e):''}</div>
        ${songCollectionButton(s,e)}
      </div>
      <div class="song-market-sale">
        <div><span class="song-market-seller" title="${e(s.sellerName)}">${e(s.sellerName)}</span>
          <strong class="song-market-price" aria-label="${price} credits" title="${price} credits"><span class="coin" aria-hidden="true">✦</span> ${price}</strong></div>
        <div class="song-market-listing-actions">
          ${own?`<button type="button" class="button secondary" data-action="reprice-listing" data-id="${s.listing}" data-price="${s.price}">Change price</button>`:''}
          <button type="button" class="button ${own?'secondary':'mint'}" data-market-listing="${Number(s.listing)}" ${!own&&s.owned?'disabled':''}>${own?'Withdraw':s.owned?'Owned':'Buy'}</button>
        </div>
      </div></li>`;
  }
  function pager(total){
    return pagination(view.page,{pages:maxPage,more:hasNext,field:'data-market-step',relative:true,summary:total==null?'':total.toLocaleString()+(total===1?' listing':' listings')});
  }
  async function draw(){
    pending?.abort();
    const request=pending=new AbortController();
    const params=songFilterParams(view.filters);
    params.set('section',section);params.set('page',view.page);
    results.setAttribute('aria-busy','true');
    try{
      const data=await api('song-market?'+params,undefined,undefined,{signal:request.signal});
      if(!root.isConnected||request!==pending)return;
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
      displayedPage=view.page;
      listings=new Map(data.rows.map(s=>[s.listing,s]));
      results.innerHTML=(data.rows.length?`<ul class="song-market-grid song-market-listings">${data.rows.map(listingTile).join('')}</ul>`:'<p class="notice">No matching song listings.</p>')+pager(total);
    }catch(error){
      if(root.isConnected&&request===pending)results.textContent=error.message;
    }finally{
      if(request===pending)results.removeAttribute('aria-busy');
    }
  }
  function applyFilters(form){
    const params=new URLSearchParams(new FormData(form));
    view.filters=songFilters(params);
    if(['price-low','price-high','oldest'].includes(params.get('order')))view.filters.order=params.get('order');
    view.page=1;void draw();
  }
  root.addEventListener('refresh-song-page',()=>void draw());
  results.addEventListener('song-preference-saved',()=>void draw());
  root.onsubmit=event=>{
    event.preventDefault();event.stopPropagation();
    const form=event.target;
    if(form.matches('[data-song-filters]'))applyFilters(form);
  };
  liveSearch(toolbar,'[data-song-filters] input[name=q]',input=>applyFilters(input.form));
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
      view.page=Math.min(maxPage??100000,Math.max(1,displayedPage+Number(button.dataset.marketStep)));void draw();
    }else if(button.dataset.marketListing){
      const s=listings.get(Number(button.dataset.marketListing));
      if(!s)return;
      if(s.seller===me){void execute('cancel-listing',{listing:s.listing,venue:'shop'});return;}
      modal(`<h2>Buy song</h2><p>${e(s.title)} · ${e(s.artist)}</p><form class="stack" data-song-transaction><p>${Number(s.price).toLocaleString()} credits</p><div class="form-error" role="alert"></div><button class="button mint" type="submit">Buy song</button></form>`);
      const form=document.querySelector('[data-song-transaction]');
      form.onsubmit=async ev=>{
        ev.preventDefault();ev.stopPropagation();
        const result=await execute('buy-listing',{listing:s.listing,expectedPrice:s.price},null,form);
        if(!result)return;
        document.dispatchEvent(new Event('songbook-changed'));
        // Only remove a listing after the server commits. Older servers already
        // refresh the full shop, including this panel, through execute().
        if(result.songPurchase && root.isConnected){
          listings.delete(s.listing);
          results.querySelector(`[data-market-listing="${s.listing}"]`)?.closest('li')?.remove();
          void draw();
        }
      };
    }
  };
  renderToolbar();void draw();
}
