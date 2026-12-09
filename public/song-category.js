import { pagination } from './pagination.js';
import {mountSongMarketplace} from './song-marketplace.js?v=listing-controls';
import {songListButton,songSellButton,songCollectionButton,songMarketTrack} from './song-tiles.js';
import {SONG_SELL_PRICE} from './song-pack-rules.js';
import {musicSongTitle} from './music-titles.js';
import {minimumBid} from './community-market-rules.js';
import {mountFlashSongs} from './flash-song-ui.js?v=flash-song-grid';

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
export function songBatchReview({rows,hasMore},e){
  return `<form class="batch-review" data-song-batch-form aria-labelledby="song-batch-review-title">
    <header><h2 id="song-batch-review-title">Review Song Batch Sale</h2>
      <p>Each song sells for ${SONG_SELL_PRICE} credits. Uncheck any you want to keep. Sold songs are removed from your playlists.</p></header>
    <div class="batch-scroll" role="region" aria-label="Songs included in sale" tabindex="0">
      <ul class="batch-grid song-batch-grid">${rows.map((song,index)=>`
        <li class="song-market-tile"><label class="song-batch-item"><input type="checkbox" name="song" value="${index}" checked aria-label="Sell ${e(musicSongTitle(song))}">
          ${songMarketTrack(song,e,{showTypes:true})}</label></li>`).join('')}</ul></div>
    <div class="batch-footer">${hasMore?'<p>This batch shows the first '+rows.length.toLocaleString()+' eligible songs.</p>':''}
      <div class="form-error" role="alert"></div><div class="batch-actions"><div>
        <small data-song-batch-count></small><strong data-song-batch-total></strong></div>
      <button type="button" class="button secondary" data-close-dialog>Cancel</button>
      <button class="button" type="submit">Sell Songs</button></div></div>
  </form>`;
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
    const toolbar=selling&&!demo?`<div class="song-batch-toolbar">${search}<button type="button" class="button secondary" data-review-song-batch>Review Batch Sale →</button></div>`:search;
    root.innerHTML = heading + toolbar + '<div data-song-page aria-live="polite"></div>';
  }
  const input=root.querySelector('input[type=search]');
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
        <div class="song-auction-prices">
          <div><small>${claim?'Winning bid':leading?'Your bid leads':s.bid?'Current bid':'Opening bid'}</small>
            <strong>${Number(s.bid||s.reserve).toLocaleString()}</strong> <small>credits</small></div>
          ${buyout?`<div><small>Buyout price</small><strong>${Number(s.buyout).toLocaleString()}</strong> <small>credits</small></div>`:''}
        </div>
        ${controls?`<div class="song-auction-actions">${controls}</div>`:''}
      </div></li>`;
  }
  function row(s,index){
    if(auction)return auctionTile(s,index);
    if(selling){
      const unprotect=`<button type="button" class="text-button" data-action="songbook-flag" data-flag="protected" data-id="${Number(s.id)}" aria-pressed="true" aria-label="Unprotect ${e(s.title)}">Unprotect</button>`;
      const actions=s.listed?'<span class="song-sale-status">Listed</span>':
        (s.protected?unprotect:songSellButton(s,e))+songListButton(s,e,'shop',{allowUnprotect:true});
      return `<li class="song-market-tile">${songMarketTrack(s,e)}<div class="song-sell-footer">${actions}</div></li>`;
    }
    if (profile) {
      let footer = '';
      if (section === 'wishlist' && me) {
        footer = '<div class="song-wishlist-footer">'+songCollectionButton(s,e,libraryVersion)+'</div>';
      } else if (section !== 'wishlist' && owner === me) {
        const status = s.listed ? 'Listed' : s.protected ? 'Protected' : '';
        const actions = status ? '<span class="song-sale-status">'+status+'</span>' : songSellButton(s,e)+songListButton(s,e);
        footer = '<div class="song-sell-footer">'+actions+'</div>';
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
    else if(selling){params.set('owned','1');path='songbook';}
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
  if(selling)results.addEventListener('song-preference-saved',()=>void draw());
  async function reviewBatch(){
    const params=new URLSearchParams({view:'batch-sale',q:input.value});
    modal('<section data-song-batch-loading><h2>Review Song Batch Sale</h2><p role="status">Loading eligible songs…</p></section>');
    const loading=document.querySelector('[data-song-batch-loading]');
    let quote;
    try{quote=await api('songbook?'+params);}
    catch(error){if(loading?.isConnected)loading.querySelector('p').textContent=error.message;return;}
    if(!root.isConnected||!loading?.isConnected||!loading.closest('dialog')?.open)return;
    if(!quote.rows.length){loading.querySelector('p').textContent='No unprotected, unlisted songs match your search.';return;}
    modal(songBatchReview(quote,e),false,'batch-dialog');
    const form=document.querySelector('[data-song-batch-form]');
    const submit=form.querySelector('button[type=submit]');
    const total=form.querySelector('[data-song-batch-total]');
    const count=form.querySelector('[data-song-batch-count]');
    const selected=()=>new FormData(form).getAll('song').map(index=>quote.rows[Number(index)]);
    function update(){
      const n=selected().length;
      count.textContent=n.toLocaleString()+' '+(n===1?'song':'songs');
      total.textContent='✦ '+(n*SONG_SELL_PRICE).toLocaleString()+' credits';
      submit.textContent='Sell '+count.textContent;
      submit.disabled=!n;
    }
    form.addEventListener('change',update);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      event.stopPropagation();
      const items=selected().map(({id,acquired,title})=>({id,acquired,title}));
      if(!items.length)return;
      const fields=form.querySelectorAll('input[type=checkbox]');
      fields.forEach(field=>{field.disabled=true;});
      try{
        const result=await execute('songbook-sell-batch',{items},null,form);
        if(result)document.dispatchEvent(new CustomEvent('songbook-changed',{detail:{sold:result.sold}}));
      }finally{
        fields.forEach(field=>{field.disabled=false;});
        update();
      }
    });
    update();
  }
  let timer;
  root.oninput=event=>{if(event.target!==input)return;query=input.value;page=1;++version;clearTimeout(timer);timer=setTimeout(draw,160);};
  root.onchange=event=>{if(event.target.hasAttribute('data-song-filter')){page=1;clearTimeout(timer);void draw();}};
  root.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.dataset.reviewSongBatch!==undefined){void reviewBatch();return;}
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
