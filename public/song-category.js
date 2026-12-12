import { pagination } from './pagination.js';
import {mountSongMarketplace} from './song-marketplace.js?v=song-market-fast';
import {songListButton,songSellButton,songCollectionButton,songMarketTrack,songQuickActions} from './song-tiles.js?v=song-length';
import {reviewSongBatch} from './song-batch-sale.js?v=song-length';
import {songFilterBar,songFilterParams,songFilters,SONG_FILTER_DEFAULTS} from './song-filters.js?v=song-sell-filters';
import {musicSongTitle} from './music-titles.js';
import {minimumBid} from './community-market-rules.js';
import {mountFlashSongs} from './flash-song-ui.js?v=song-length';

export const itemKinds=[['character','Characters'],['seiyuu','Seiyuus'],['both','Both'],['song','Song']];
export function profileSongFilters(view){
  const byDate=view==='wishlist'?'': '<option value="oldest">Oldest first</option>';
  return `<label class="card-filter-field">Song Type<select data-song-filter="type">
    <option value="">All songs</option><option value="OP">Openings</option><option value="ED">Endings</option><option value="IN">Inserts</option>
    </select></label><label class="card-filter-field">Sort By<select data-song-filter="order">
    <option value="">${view==='wishlist'?'Catalogue order':'Newest first'}</option>${byDate}
    <option value="title">Song title</option><option value="artist">Artist</option><option value="anime">Anime title</option>
    <option value="difficulty">AMQ difficulty</option><option value="popularity">MAL popularity</option></select></label>`;
}
export function songPanel(section,owner='',escape=String,toolbar=''){
  return `<section data-song-panel="${escape(section)}" data-owner="${escape(owner)}" aria-label="Songs">${toolbar ? toolbar + '<div data-song-page aria-live="polite"></div>' : ''}</section>`;
}
export function mountSongPanel(root,{api,modal,execute,escape:e,me,playSong,countdown,demo}){
  const section=root.dataset.songPanel,owner=root.dataset.owner;
  if(section==='flash')return mountFlashSongs(root,{api,modal,execute,escape:e,me,demo});
  const profile=['collection','favorites','wishlist'].includes(section);
  const selling=section==='sell',shop=['listings','market'].includes(section);
  if(!me&&!profile){root.innerHTML='<p class="notice">Sign in to browse song listings.</p>';return;}
  if(shop)return mountSongMarketplace(root,{api,modal,execute,escape:e,me,playSong});
  const auction=!profile&&!selling;
  let page=1,query='',version=0,items=[],libraryVersion='';
  if (!root.querySelector('[data-song-page]')) {
    const search = profile || selling
      ? '<label class="song-category-search"><input class="search" type="search" placeholder="Search song, artist or anime…" aria-label="Search songs"></label>' : '';
    const heading=auction?'<h2 class="song-market-heading">'+(section==='claims'?'Songs Ready to Claim':section==='mine'?'Your Song Auctions':'Song Auctions')+'</h2>':'';
    const toolbar=selling&&!demo?songFilterBar(SONG_FILTER_DEFAULTS,{
      escape:e,expanded:false,defaultOrder:'Newest first',listingDate:true,optionsId:'song-sale-filter-options',
      sortOptions:[['anime','Anime title'],['artist','Artist']],
      actions:'<button type="button" class="card-filter-toggle" data-review-song-batch>Review Batch Sale →</button>',
    }):search;
    root.innerHTML = heading + toolbar + '<div data-song-page aria-live="polite"></div>';
  }
  const input=root.querySelector('input[type=search]');
  const sellForm=selling&&root.querySelector('form[data-song-filters]');
  const saleFilters=()=>{
    if(!sellForm?.elements)return new URLSearchParams({q:query});
    const fields=new URLSearchParams(new FormData(sellForm));
    const params=songFilterParams(songFilters(fields));
    if(fields.get('order')==='oldest')params.set('acquired','oldest');
    return params;
  };
  const results=root.querySelector('[data-song-page]');
  function action(op,label,index,primary=false){
    return `<button class="button ${primary?'mint':'secondary'}" type="button" data-song-op="${op}" data-index="${index}">${label}</button>`;
  }
  function auctionTile(s,index){
    const claim=section==='claims', own=s.seller===me;
    const leading=s.winner===me;
    const time = s.ends ? new Date(s.ends) : null;
    const timing = time && !claim
      ? `<span class="song-auction-time" title="Ends ${e(time.toLocaleString())}">${countdown?.(s.ends,'',true,'Ended',true)||e(time.toLocaleString())}</span>`
      : '';
    const buyout = s.buyout && !claim;
    const bid = !buyout || minimumBid(s) < s.buyout
      ? action('bid',leading?'Raise bid':'Bid',index,true)
      : '';
    const controls = claim? action('claim','Claim song',index,true) :
      own?(s.winner?'':action('withdraw','Withdraw',index)):
        (buyout?action('buyout','Buyout',index,!bid):'')+bid;
    return `<li class="song-market-tile" ${s.created?`title="Listed ${e(new Date(s.created).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'}))}"`:''}>
      ${songMarketTrack(s,e,{showTypes:true})}
      <div class="song-auction-footer">
        <div class="song-auction-meta"><span class="song-market-seller" title="${e(s.sellerName)}">${e(s.sellerName)}</span>${timing}</div>
        <div class="song-auction-leader"><span>Highest bidder</span><strong title="${e(s.winnerName||'')}">${s.winner?e(s.winnerName||s.winner):'—'}</strong></div>
        <div class="song-auction-deal">
          <dl class="song-auction-prices">
            <div><dt>${claim?'Winning bid':leading?'Your bid leads':s.bid?'Current bid':'Opening bid'}</dt>
              <dd><strong>${Number(s.bid||s.reserve).toLocaleString()}</strong> <small>credits</small></dd></div>
            ${!claim?`<div><dt>Buyout price</dt><dd>${buyout?'<strong>'+Number(s.buyout).toLocaleString()+'</strong> <small>credits</small>':'—'}</dd></div>`:''}
          </dl>
          ${controls?`<div class="song-auction-actions">${controls}</div>`:''}
        </div>
      </div></li>`;
  }
  function row(s,index){
    if(auction)return auctionTile(s,index);
    if(selling){
      const unprotect=`<button type="button" class="text-button" data-action="songbook-flag" data-flag="protected" data-id="${Number(s.id)}" aria-pressed="true" aria-label="Unprotect ${e(s.title)}">Unprotect</button>`;
      const actions=s.listed?'<span class="song-sale-status">Listed</span>':
        (s.protected?unprotect:songSellButton(s,e))+songListButton(s,e,'shop',{allowUnprotect:true});
      return `<li class="song-market-tile">${songMarketTrack(s,e,{showTypes:true})}<div class="song-tile-options">${songQuickActions(s,e)}</div><div class="song-sell-footer">${actions}</div></li>`;
    }
    if (profile) {
      let footer = '';
      if (section === 'wishlist' && me) {
        footer = '<div class="song-wishlist-footer">'+songCollectionButton(s,e,libraryVersion)+'</div>';
      } else if (section !== 'wishlist' && owner === me) {
        const status = s.listed ? 'Listed' : s.protected ? 'Protected' : '';
        const actions = status ? '<span class="song-sale-status">'+status+'</span>' : songSellButton(s,e)+songListButton(s,e);
        footer = '<div class="song-tile-options">'+songQuickActions(s,e)+'</div><div class="song-sell-footer">'+actions+'</div>';
      }
      return '<li class="song-market-tile">'+songMarketTrack(s,e,{showTypes:true})+footer+'</li>';
    }
  }
  async function draw(){
    const seq=++version;
    const params=new URLSearchParams({page,q:query});
    let path;
    if(profile){
      params.set('id',owner);params.set('kind','song');params.set('view',section);
      for(const field of root.querySelectorAll('[data-song-filter]'))if(field.value)params.set(field.dataset.songFilter,field.value);
      path='player-cards';
    }
    else if(selling){
      params.set('owned','1');
      for(const [key,value] of saleFilters())params.set(key,value);
      path='songbook';
    }
    else {params.set('section',section);path='song-market';}
    try{
      const data=await api(path+'?'+params);
      if(!root.isConnected||seq!==version)return;
      if(selling&&page>1&&!data.rows?.length&&!data.hasMore){page=1;return draw();}
      items=data.rows||[];
      libraryVersion=data.version||'';
      results.innerHTML=data.hidden?'<p class="notice">This collection is private.</p>':
        `<ul class="song-market-grid${auction?' song-auction-grid':''}">`+items.map(row).join('')+'</ul>'+
        (items.length?'':'<p class="notice">'+(section==='claims'?'No songs to claim.':section==='mine'?'You have no active song auctions.':auction?'No active song auctions.':'No matching songs.')+'</p>')+
        (page>1||data.hasMore?pagination(page,{pages:data.maxPage,through:data.through,more:data.hasMore,relative:true}):'');
    }catch(err){if(root.isConnected&&seq===version)results.textContent=err.message;}
  }
  root.addEventListener('refresh-song-page',()=>void draw());
  if(selling||profile&&owner===me)results.addEventListener('song-preference-saved',()=>void draw());
  let timer;
  root.oninput=event=>{if(event.target!==input)return;query=input.value;page=1;++version;clearTimeout(timer);timer=setTimeout(draw,160);};
  function applyFilters(){page=1;clearTimeout(timer);void draw();}
  root.onchange=event=>{
    const field=event.target;
    if(field.hasAttribute('data-song-filter')||sellForm&&field.form===sellForm&&field.matches('select,input[type=checkbox]'))applyFilters();
  };
  root.onsubmit=event=>{
    if(!sellForm||event.target!==sellForm)return;
    event.preventDefault();
    event.stopPropagation();
    applyFilters();
  };
  root.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(sellForm&&button.form===sellForm&&button.dataset.music==='filters'){
      event.stopPropagation();
      const options=sellForm.querySelector('#song-sale-filter-options');
      options.hidden=!options.hidden;
      button.setAttribute('aria-expanded',String(!options.hidden));
      return;
    }
    if(sellForm&&button.form===sellForm&&button.dataset.music==='clear-filters'){
      event.stopPropagation();
      sellForm.reset();query='';applyFilters();input?.focus();return;
    }
    if(button.dataset.reviewSongBatch!==undefined){
      void reviewSongBatch({api,modal,execute,escape:e,params:saleFilters(),active:()=>root.isConnected});return;
    }
    if(button.dataset.page){page+=Number(button.dataset.page);void draw();return;}
    const s=items[Number(button.dataset.index)],op=button.dataset.songOp;
    if(!s||!op)return;
    const listing=s.listing;
    const form=(title,fields,submit,commit)=>{
      modal(`<h2>${title}</h2><p>${e(musicSongTitle(s))} · ${e(s.artist)}</p><form class="stack" data-song-transaction>${fields}<div class="form-error" role="alert"></div><button class="button mint" type="submit">${submit}</button></form>`);
      const el=document.querySelector('[data-song-transaction]');
      el.onsubmit=event=>{event.preventDefault();event.stopPropagation();commit(new FormData(el),el);};
    };
    if(op==='bid'){
      const min=minimumBid(s);
      const max=s.buyout?` max="${s.buyout-1}"`:'';
      form('Bid on song',`<label>Bid in credits<input type="number" min="${min}"${max} value="${min}" required name="amount"></label>`,'Place bid',(f,el)=>execute('bid',{auction:listing,amount:Number(f.get('amount'))},null,el));
    }else if(op==='buyout'&&s.buyout){
      const due=s.buyout-(s.winner===me?s.bid:0);
      form('Buy out song',`<p>Pay ${due.toLocaleString()} credits to add this song to your collection immediately.</p>`,'Confirm buyout',(_,el)=>execute('buyout',{auction:listing},null,el));
    }else if(op==='claim')void execute('claim',{auction:listing});
    else if(op==='withdraw')void execute('cancel-listing',{listing,venue:'auction'});
  };
  void draw();
}
