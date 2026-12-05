import { pagination } from './pagination.js';
import {mountSongMarketplace} from './song-marketplace.js?v=market-types';
import {songPoster} from './song-posters.js';
import {songListButton,songSellButton,songCollectionButton,songMarketTrack} from './song-tiles.js';
import {minimumBid} from './community-market-rules.js';

export const itemKinds=[['character','Characters'],['seiyuu','Seiyuus'],['both','Both'],['song','Song']];
export function songPanel(section,owner='',escape=String,toolbar=''){
  return `<section data-song-panel="${escape(section)}" data-owner="${escape(owner)}" aria-label="Songs">${toolbar ? toolbar + '<div data-song-page aria-live="polite"></div>' : ''}</section>`;
}
export function mountSongPanel(root,{api,modal,execute,escape:e,me,playSong}){
  const section=root.dataset.songPanel,owner=root.dataset.owner;
  const profile=['collection','favorites','wishlist'].includes(section);
  const selling=section==='sell',shop=['listings','market'].includes(section);
  if(!me&&!profile){root.innerHTML='<p class="notice">Sign in to browse song listings.</p>';return;}
  if(shop)return mountSongMarketplace(root,{api,modal,execute,escape:e,me,playSong});
  let page=1,query='',version=0,items=[],libraryVersion='';
  if (!root.querySelector('[data-song-page]')) {
    const search = profile || selling
      ? '<label class="song-category-search"><input class="search" type="search" placeholder="Search song, artist or anime…" aria-label="Search songs"></label>' : '';
    root.innerHTML = search + '<div data-song-page aria-live="polite"></div>';
  }
  const input=root.querySelector('input[type=search]');
  const results=root.querySelector('[data-song-page]');
  function action(op,label,index){
    return `<button class="button secondary" type="button" data-song-op="${op}" data-index="${index}">${label}</button>`;
  }
  function row(s,index){
    let controls='';
    if(selling){
      const unprotect=`<button type="button" class="text-button" data-action="songbook-flag" data-flag="protected" data-id="${Number(s.id)}" aria-pressed="true" aria-label="Unprotect ${e(s.title)}">Unprotect</button>`;
      const actions=s.listed?'<span class="song-sale-status">Listed</span>':
        (s.protected?unprotect:songSellButton(s,e))+songListButton(s,e,'shop',{allowUnprotect:true});
      return `<li class="song-market-tile">${songMarketTrack(s,e)}<div class="song-sell-footer">${actions}</div></li>`;
    }
    if (section === 'collection' || section === 'wishlist') {
      let footer = '';
      if (section === 'wishlist' && me) {
        footer = '<div class="song-wishlist-footer">'+songCollectionButton(s,e,libraryVersion)+'</div>';
      } else if (section === 'collection' && owner === me) {
        const status = s.listed ? 'Listed' : s.protected ? 'Protected' : '';
        const actions = status ? '<span class="song-sale-status">'+status+'</span>' : songSellButton(s,e)+songListButton(s,e);
        footer = '<div class="song-sell-footer">'+actions+'</div>';
      }
      return '<li class="song-market-tile">'+songMarketTrack(s,e)+footer+'</li>';
    }
    if(profile&&owner===me)controls=s.protected?'Protected':s.listed?'Listed':songListButton(s,e)+songSellButton(s,e);
    else if(!profile){
      const name=e(s.sellerName);
      controls=`<small>${name} · ${Number(s.bid||s.reserve).toLocaleString()} credits</small>`;
      if(section==='claims')controls+=action('claim','Claim song',index);
      else if(s.seller===me){if(!s.winner)controls+=action('withdraw','Withdraw',index);}
      else controls+=action('bid','Bid',index);
      if(s.ends)controls+=`<small>${e(new Date(s.ends).toLocaleString())}</small>`;
    }
    return `<li ${s.created?'title="Listed '+e(new Date(s.created).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"long"}))+'"':''}>${songPoster(s)}<div><strong>${e(s.title)}</strong><small>${e(s.artist)} · ${e(s.anime?.[0]?.name||'')}</small></div><div class="song-row-controls">${controls}</div></li>`;
  }
  async function draw(){
    const seq=++version;
    const params=new URLSearchParams({page,q:query});
    let path;
    if(profile){params.set('id',owner);params.set('kind','song');params.set('view',section);path='player-cards';}
    else if(selling){params.set('owned','1');path='songbook';}
    else {params.set('section',section);path='song-market';}
    try{
      const data=await api(path+'?'+params);
      if(!root.isConnected||seq!==version)return;
      items=data.rows||[];
      libraryVersion=data.version||'';
      results.innerHTML=data.hidden?'<p class="notice">This collection is private.</p>':
        `<ul class="${selling||section==='collection'||section==='wishlist'?'song-market-grid':'song-category-list'}">`+items.map(row).join('')+'</ul>'+
        (items.length?'':'<p class="notice">No matching songs.</p>')+
        (page>1||data.hasMore?pagination(page,{pages:data.maxPage,through:data.through,more:data.hasMore,relative:true}):'');
    }catch(err){if(root.isConnected&&seq===version)results.textContent=err.message;}
  }
  root.addEventListener('refresh-song-page',()=>void draw());
  if(selling)results.addEventListener('song-preference-saved',()=>void draw());
  let timer;
  root.oninput=event=>{if(event.target!==input)return;query=input.value;page=1;++version;clearTimeout(timer);timer=setTimeout(draw,160);};
  root.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.dataset.page){page+=Number(button.dataset.page);void draw();return;}
    const s=items[Number(button.dataset.index)],op=button.dataset.songOp;
    if(!s||!op)return;
    const listing=s.listing;
    const form=(title,fields,submit,commit)=>{
      modal(`<h2>${title}</h2><p>${e(s.title)} · ${e(s.artist)}</p><form class="stack" data-song-transaction>${fields}<div class="form-error" role="alert"></div><button class="button mint" type="submit">${submit}</button></form>`);
      const el=document.querySelector('[data-song-transaction]');
      el.onsubmit=event=>{event.preventDefault();event.stopPropagation();commit(new FormData(el),el);};
    };
    if(op==='bid'){
      const min=minimumBid(s);
      form('Bid on song',`<label>Bid in credits<input type="number" min="${min}" value="${min}" required name="amount"></label>`,'Place bid',(f,el)=>execute('bid',{auction:listing,amount:Number(f.get('amount'))},null,el));
    }else if(op==='claim')void execute('claim',{auction:listing});
    else if(op==='withdraw')void execute('cancel-listing',{listing,venue:'auction'});
  };
  void draw();
}
