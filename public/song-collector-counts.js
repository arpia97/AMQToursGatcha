import {collectionLabel} from './card-collectors.js';

if(globalThis.customElements&&!customElements.get('song-collector-count')){
  const connected=new Set(),cache=new Map();
  let timer=null,running=false,generation=0;

  function paint(element){
    const counts=cache.get(element.dataset.songKey)?.counts;
    if(!counts)return;
    element.textContent=collectionLabel({owned:counts.owners,wanted:counts.wishes});
    const button=element.closest('button');
    if(button){
      button.title=`Owned by ${counts.owners} · Wishlisted by ${counts.wishes}`;
      button.setAttribute('aria-label',`Collection: ${counts.owners} owned, ${counts.wishes} wishlisted`);
    }
  }
  function schedule(){
    if(timer!==null||running||!connected.size)return;
    timer=setTimeout(async()=>{
      timer=null;
      const now=Date.now();
      const keys=[...new Set([...connected].map(element=>element.dataset.songKey))]
        .filter(key=>now-(cache.get(key)?.at??0)>60_000).slice(0,50);
      if(!keys.length)return;
      const started=generation;
      running=true;
      let data;
      try{
        const params=new URLSearchParams({view:'counts',keys:keys.join(',')});
        const response=await fetch('api/songbook?'+params,{credentials:'same-origin'});
        if(response.ok)data=await response.json();
      }catch{}finally{
        if(started===generation){
          for(const key of keys)cache.set(key,{counts:data?.counts?.[key],at:Date.now()});
          for(const element of connected)paint(element);
          if(cache.size>2000){
            const activeKeys=new Set([...connected].map(element=>element.dataset.songKey));
            for(const key of cache.keys())if(!activeKeys.has(key))cache.delete(key);
          }
        }
        running=false;
        schedule();
      }
    },45);
  }

  customElements.define('song-collector-count',class extends HTMLElement{
    connectedCallback(){connected.add(this);paint(this);schedule();}
    disconnectedCallback(){connected.delete(this);}
  });
  document.addEventListener('songbook-changed',event=>{
    if(event.detail?.flag&&event.detail.flag!=='wishlist')return;
    generation++;
    cache.clear();
    schedule();
  });
}
