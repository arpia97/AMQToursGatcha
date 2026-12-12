import {renderQueueAlert,renderQueueCard,summarizeQueues} from './play-queue-header.js?v=queue-count';
import {isPlayerRoute} from './site-navigation.js';
import {latestWallet} from './shared-wallet.js';
const marker = 'amq-embedded';
export function shellParent(){
  if(window.parent===window)return null;
  try{return window.parent.amqToursShell || null;}catch{return null;}
}

export function mountShell(initial){
  const frames=new Map();
  const wallets=new Map();
  let active=initial,player,queue,match,queueActions;
  let waiting=[],checkingQueues=false;
  const gachaBase=initial==='tour'||location.pathname.startsWith('/gacha')||location.pathname.startsWith('/play')&&document.baseURI.includes('/gacha/')?'/gacha/':'/';
  const modeOf=url=>{
    if(url.pathname.startsWith('/tour/')||url.pathname==='/tour')return 'tour';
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

  const titles={tour:'AMQ Tours · Host Platform',controls:'Tour account controls',play:'Play · AMQ Tours',gacha:'AMQ Tours · Gatcha'};
  function display(){
    if(active==='tour'&&!frames.has('controls'))load('controls','/play/');
    for(const [mode,entry] of frames){
      const visible=mode===active||mode==='controls'&&active==='tour';
      const returning=visible&&entry.frame.hidden;
      entry.frame.hidden=!visible;
      if(returning&&mode==='controls'&&entry.window)entry.window.dispatchEvent(new entry.window.Event('amq-controls-refresh'));
    }
    frames.get('controls')?.resize?.();
    const doc=frames.get(active==='tour'?'controls':active)?.window?.document;
    if(doc)player?.useDocument(doc);
  }
  function load(mode,url){
    const frame=document.createElement('iframe');
    frame.title=mode==='gacha'?'AMQ Tours Gacha':mode==='play'?'AMQ Tours Play':titles[mode];
    if(mode==='controls'){
      frame.dataset.tourControls='';
      frame.style.cssText='position:absolute;inset:0;z-index:10;clip-path:inset(100%);';
    }
    frame.className='amq-shell-frame';
    // A click before connect() installs routing would replace the wrong frame.
    frame.style.visibility='hidden';
    frame.addEventListener('load',()=>frame.style.removeProperty('visibility'),{once:true});
    const embedded=new URL(url,location.origin);
    embedded.searchParams.set(marker,'1');
    frames.set(mode,{frame,url:href(strip(new URL(url,location.origin)))});
    frame.src=embedded;
    frame.hidden=mode!==active;
    stage.append(frame);
  }
  function visit(mode,url,{push=true,restore=false}={}){
    if(active==='tour'&&mode!=='tour')frames.get('controls')?.window?.document.querySelector('#modal[open]')?.close();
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
    document.title=titles[mode];
    display();
  }
  function drawQueue(){
    for(const [mode,entry] of frames){
      const doc=entry.window?.document;
      if(!doc)continue;
      if(mode==='controls')renderQueueCard(doc,'play-current-queue',match||queue);
      if(mode==='gacha')renderQueueCard(doc,'gacha-shared-queue',match||queue);
      renderQueueAlert(doc,queue||match?[]:waiting);
    }
  }
  async function refreshQueueAlert(){
    if(document.hidden||queue||match||checkingQueues)return;
    checkingQueues=true;
    try{
      const base=new URL(gachaBase,location.origin);
      const snapshot=await fetch(new URL('api/play-queue-counts',base),{signal:AbortSignal.timeout(6000)});
      if(!snapshot.ok)throw Error('Queue counts unavailable.');
      const queues=summarizeQueues(await snapshot.json());
      waiting=[];
      if(queues.length&&!queue&&!match){
        const response=await fetch(new URL('api/play-live?view=queue-alert',base),{signal:AbortSignal.timeout(6000)});
        if(response.ok&&(await response.json()).active===false)waiting=queues;
      }
    }catch{
      waiting=[];
    }finally{
      checkingQueues=false;
      drawQueue();
    }
  }
  // Keep the existing Play account UI isolated from Tour's own forms, CSS and dialogs.
  // Only the action strip accepts input until a menu or dialog is opened.
  function bindControls(entry,child){
    const doc=child.document,strip=doc.querySelector('.play-header-actions');
    const menu=doc.querySelector('#account-menu'),popup=doc.querySelector('#inbox-pop'),modal=doc.querySelector('#modal');
    const queueBox=doc.querySelector('#play-current-queue');
    let mini;
    const resize=entry.resize=()=>{
      if(active!=='tour')return;
      const tour=frames.get('tour')?.window?.document;
      const busy=tour?.querySelector('#modal:not([hidden]),dialog[open]');
      const expanded=!menu.hidden||!popup.hidden||modal.open;
      const boxes=[...strip.children].filter(x=>!x.hidden).map(x=>x.getBoundingClientRect()).filter(x=>x.width);
      if(!boxes.length||busy){entry.frame.style.clipPath='inset(100%)';return;}
      const left=Math.min(...boxes.map(x=>x.left)),bottom=Math.max(...boxes.map(x=>x.bottom));
      entry.frame.style.clipPath=expanded?'none':`inset(0 0 calc(100% - ${bottom+4}px) ${Math.max(0,left-3)}px)`;
      if(!mini){
        mini=doc.querySelector('.gacha-music-mini');
        if(mini)layout.observe(mini);
      }
      if(!expanded&&mini?.offsetWidth){
        const box=mini.getBoundingClientRect(),x=Math.max(0,left-3);
        // Two hit regions share the right edge, leaving the Tour workspace clickable.
        entry.frame.style.clipPath=`polygon(${x}px 0,100% 0,100% 100%,${box.left-2}px 100%,${box.left-2}px ${box.top-2}px,100% ${box.top-2}px,100% ${bottom+4}px,${x}px ${bottom+4}px)`;
      }
      if(tour){
        tour.body.classList.add('has-shared-controls');
        tour.body.style.setProperty('--control-width',Math.ceil(child.innerWidth-left)+'px');
        tour.body.style.setProperty('--control-height',Math.max(58,Math.ceil(bottom+8))+'px');
      }
    };
    const observer=new child.MutationObserver(resize);
    for(const el of [menu,popup,modal,queueBox,doc.querySelector('.shell-queue-alert')])observer.observe(el,{attributes:true,attributeFilter:['hidden','open']});
    const layout=new child.ResizeObserver(resize);
    for(const el of [strip,...strip.children])layout.observe(el);
    observer.observe(doc.body,{childList:true});
    child.addEventListener('resize',resize);
    queueBox.addEventListener('click',event=>{
      const action=event.target.closest('[data-action]')?.dataset.action;
      if(action==='leave-queue'&&!match&&queue?.canLeave)queueActions?.leave();
      if(action==='view-queue'){visit('play',defaultPage('play'),{restore:true});void queueActions?.view();}
      event.stopPropagation();
    });
    resize();
  }
  window.amqToursShell={
    connect(mode,child){
      const entry=frames.get(mode);
      if(!entry||entry.frame.contentWindow!==child)return;
      entry.window=child;
      entry.frame.style.removeProperty('visibility');
      if(mode==='controls')bindControls(entry,child);
      if(mode==='tour'){
        const observer=new child.MutationObserver(()=>frames.get('controls')?.resize?.());
        observer.observe(child.document.body,{subtree:true,attributes:true,attributeFilter:['hidden','open']});
      }
      const replace=child.history.replaceState.bind(child.history);
      replace(child.history.state,'',strip(new URL(child.location.href)));
      // Keep one browser history across all three apps. Each iframe keeps its own location and state.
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
        // Controls such as the inbox bell handle their own clicks before link routing.
        if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||link.download||link.target&&link.target!=='_self')return;
        const target=new URL(link.href);
        if(target.origin!==location.origin)return;
        const peer=modeOf(target);
        if(peer===mode)return;
        if(mode==='controls'&&peer)child.document.querySelector('#modal')?.close();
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
      });
      child.document.querySelector('.shell-queue-alert')?.addEventListener('click',event=>{
        if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        visit('play',defaultPage('play'));
      });
      child.document.querySelector('#gacha-shared-queue')?.addEventListener('click',event=>{
        const action=event.target.closest('[data-queue-action]')?.dataset.queueAction;
        if(action==='leave-queue'){
          if(!match&&queue?.canLeave)queueActions?.leave();
        }else if(action==='view-queue'){
          visit('play',defaultPage('play'),{restore:true});
          if(!match)void queueActions?.view();
        }
      });
      drawQueue();
      display();
    },
    listChanged(){
      const child=frames.get('tour')?.window;
      child?.document.querySelector('[data-player-lists]')?.dispatchEvent(new child.Event('list-updated'));
    },
    tourSettings(){
      const controls=frames.get('controls')?.window;
      if(!controls||controls.document.querySelector('.account-anchor')?.hidden!==false)return false;
      controls.dispatchEvent(new controls.Event('amq-tour-settings'));
      return true;
    },
    navigate(url){
      const target=new URL(url,location.origin);
      const mode=target.origin===location.origin&&modeOf(target);
      if(!mode)return false;
      visit(mode,target);
      return true;
    },
    music(child,create){
      player??=create();
      player.watchDocument(child.document);
      display();
      return player;
    },
    queueActions(actions){queueActions=actions;},
    queue(status){
      const left=queue&&!status;
      queue=status;
      if(status||left)waiting=[];
      drawQueue();
      if(left)void refreshQueueAlert();
    },
    match(status){
      const finished=match&&!status;
      match=status;
      if(status||finished)waiting=[];
      drawQueue();
      if(finished)void refreshQueueAlert();
    },
    isActive(child){return frames.get(active)?.window===child||active==='tour'&&frames.get('controls')?.window===child;},
    syncWallet(child,me){
      if(![...frames.values()].some(entry=>entry.window===child))return;
      const previous=wallets.get(me.id),next=latestWallet(previous,me);
      if(next&&next!==previous){
        wallets.set(next.id,next);
        for(const {window:peer} of frames.values()){
          if(peer&&peer!==child)peer.dispatchEvent(new peer.CustomEvent('amq-wallet-change',{detail:next}));
        }
      }
      return next;
    },
    accountChanged(child,action){
      wallets.clear();
      waiting=[];
      drawQueue();
      void refreshQueueAlert();
      for(const {window:peer} of frames.values()){
        if(peer&&peer!==child)peer.dispatchEvent(new peer.CustomEvent('amq-account-change',{detail:action}));
      }
    },
  };
  window.addEventListener('popstate',()=>visit(modeOf(location)||initial,location.href,{push:false}));
  load(initial,location.href);
  display();
  document.addEventListener('visibilitychange',refreshQueueAlert);
  setInterval(refreshQueueAlert,30_000);
  void refreshQueueAlert();
}
