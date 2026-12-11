import {isPlayerRoute} from './site-navigation.js';
const marker = 'amq-embedded';
export function shellParent(){
  if(window.parent===window)return null;
  try{return window.parent.amqToursShell || null;}catch{return null;}
}

export function mountShell(initial){
  const frames=new Map();
  let active=initial,player,queue,match;
  const gachaBase=location.pathname.startsWith('/gacha')||location.pathname.startsWith('/play')&&document.baseURI.includes('/gacha/')?'/gacha/':'/';
  const modeOf=url=>{
    if(url.pathname.startsWith('/play/')||url.pathname==='/play')return 'play';
    if(url.pathname.startsWith('/gacha/')||url.pathname==='/gacha')return 'gacha';
    return gachaBase==='/'&&(url.pathname==='/'||isPlayerRoute(url.pathname.slice(1).replace(/\/$/,'')))?'gacha':null;
  };
  const defaultPage=mode=>mode==='play'?'/play/':gachaBase;
  const href=url=>url.pathname+url.search+url.hash;
  const strip=url=>{url.searchParams.delete(marker);return url;};
  const stage=document.createElement('main');
  stage.className='amq-shell-stage';
  const stylesheet=document.createElement('link');
  stylesheet.rel='stylesheet';
  stylesheet.href=new URL('shell-session.css',import.meta.url);
  document.head.append(stylesheet);
  document.body.className='amq-shell-host';
  document.body.replaceChildren(stage);

  function display(){
    for(const [mode,entry] of frames)entry.frame.hidden=mode!==active;
    const doc=frames.get(active)?.window?.document;
    if(doc)player?.useDocument(doc);
  }
  function load(mode,url){
    const frame=document.createElement('iframe');
    frame.title=mode==='play'?'AMQ Tours Play':'AMQ Tours Gacha';
    frame.className='amq-shell-frame';
    const embedded=new URL(url,location.origin);
    embedded.searchParams.set(marker,'1');
    frames.set(mode,{frame,url:href(strip(new URL(url,location.origin)))});
    frame.src=embedded;
    frame.hidden=mode!==active;
    stage.append(frame);
  }
  function visit(mode,url,{push=true,restore=false}={}){
    const entry=frames.get(mode);
    const target=new URL(restore&&entry?entry.url:url,location.origin);
    active=mode;
    if(push&&href(target)!==href(location))history.pushState(null,'',target);
    if(!entry)load(mode,target);
    else if(entry.url!==href(target)&&entry.window){
      entry.window.history.replaceState(null,'',target);
      entry.window.dispatchEvent(new entry.window.PopStateEvent('popstate'));
      entry.url=href(target);
    }else if(entry.url!==href(target)){
      entry.url=href(target);
      target.searchParams.set(marker,'1');
      entry.frame.src=target;
    }
    document.title=mode==='play'?'Play · AMQ Tours':'AMQ Tours · Gatcha';
    display();
  }
  function drawQueue(){
    const doc=frames.get('gacha')?.window?.document;
    const box=doc?.querySelector('#gacha-shared-queue');
    if(!box)return;
    const activity=match||queue;
    box.hidden=!activity;
    if(activity){
      box.querySelector('strong').textContent=activity.label;
      box.querySelector('small').textContent=activity.status;
    }
  }
  window.amqToursShell={
    connect(mode,child){
      const entry=frames.get(mode);
      if(!entry||entry.frame.contentWindow!==child)return;
      entry.window=child;
      const replace=child.history.replaceState.bind(child.history);
      replace(child.history.state,'',strip(new URL(child.location.href)));
      // Keep one browser history across the two apps. Each iframe keeps its own location and state.
      for(const method of ['pushState','replaceState']){
        child.history[method]=(state,unused,url)=>{
          replace(state,unused,url);
          entry.url=href(child.location);
          if(active===mode&&entry.url!==href(location)){
            history[method](null,'',entry.url);
          }
        };
      }
      child.addEventListener('hashchange',()=>{
        entry.url=href(child.location);
        if(active===mode&&entry.url!==href(location))history.replaceState(null,'',entry.url);
      });
      child.document.addEventListener('click',event=>{
        const link=event.target.closest?.('a[href]');
        if(!link||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||link.download||link.target&&link.target!=='_self')return;
        const target=new URL(link.href);
        if(target.origin!==location.origin)return;
        const peer=modeOf(target);
        if(peer===mode)return;
        if(!peer){
          event.preventDefault();
          event.stopImmediatePropagation();
          location.assign(target);
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const restore=!!link.closest('.shell-switch')||link.matches('.play-menu-gacha,.sheet-gacha,.mobile-nav a');
        link.closest('dialog')?.close();
        visit(peer,target,{restore});
      },true);
      child.document.querySelector('#gacha-shared-queue')?.addEventListener('click',()=>visit('play',defaultPage('play'),{restore:true}));
      drawQueue();
      display();
    },
    music(child,create){
      player??=create();
      player.watchDocument(child.document);
      display();
      return player;
    },
    queue(status){queue=status;drawQueue();},
    match(status){match=status;drawQueue();},
    isActive(child){return frames.get(active)?.window===child;},
    accountChanged(child,action){
      for(const {window:peer} of frames.values()){
        if(peer&&peer!==child)peer.dispatchEvent(new peer.CustomEvent('amq-account-change',{detail:action}));
      }
    },
  };
  window.addEventListener('popstate',()=>visit(modeOf(location)||initial,location.href,{push:false}));
  load(initial,location.href);
}
