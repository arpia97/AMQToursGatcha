import {songLength} from './song-length.js';
import {pagination} from './pagination.js';

export function mountSongCatalogue(root,api,escape){
  const e=value=>escape(String(value??''));
  const options=values=>values.map(item=>{
    const [value,label]=Array.isArray(item)?item:[item,item];
    return '<option value="'+e(value)+'">'+e(label)+'</option>';
  }).join('');
  const select=(name,label,values=[],all='Any')=>'<label>'+label+'<select name="'+name+'"><option value="">'+all+'</option>'+options(values)+'</select></label>';
  const field=(name,label,props)=>'<label>'+label+'<input name="'+name+'" '+props+'></label>';
  const search='type="search" maxlength="200"';
  const binary=[['yes','Yes'],['no','No']];
  root.innerHTML='<section class="host-songs"><header><h1>Song Catalogue</h1><span data-total role="status"></span></header>'+
    '<form class="host-song-controls"><div class="host-song-bar">'+field('q','Search','type="search" maxlength="200" placeholder="Anime, song, artist or database ID"')+
    select('type','Song type',['OP','ED','IN'],'All types')+select('recording','Audio source',[],'All sources')+select('answer','Answer source',[],'All sources')+
    '<button type="button" class="button secondary" data-filters aria-expanded="false" aria-controls="host-song-extra">Filters</button></div>'+
    '<div class="host-song-extra" id="host-song-extra" hidden>'+field('anime','Anime title',search)+field('song','Song title',search)+field('artist','Artist',search)+
    field('composer','Composer',search)+field('arranger','Arranger',search)+select('category','Song category')+select('format','Anime format')+select('genre','Genre')+select('tag','Tag')+select('season','Season',['Winter','Spring','Summer','Fall'])+
    field('from','From year','type="number" min="1900" max="2199"')+field('to','Through year','type="number" min="1900" max="2199"')+
    field('low','Min. guess rate (%)','type="number" min="0" max="100" step="any"')+field('high','Max. guess rate (%)','type="number" min="0" max="100" step="any"')+
    field('minScore','Min. anime score','type="number" min="0" max="10" step="any"')+field('top','Within popularity rank','type="number" min="1"')+
    select('dub','Dub',binary)+select('rebroadcast','Rebroadcast',binary)+
    '<label class="host-song-exact"><input name="exact" type="checkbox" value="1"> Exact text match</label></div>'+
    '<div class="host-song-sort">'+select('sort','Sort by',[['anime','Anime title'],['artist','Artist'],['newest','Newest anime'],['oldest','Oldest anime'],['hardest','Hardest song'],['easiest','Easiest song'],['popular','Anime popularity']],'Song title')+
    '<button type="reset" class="button secondary">Clear filters</button></div></form>'+
    '<div data-results></div></section>';
  const form=root.querySelector('form'),results=root.querySelector('[data-results]'),total=root.querySelector('[data-total]');
  let page=1,facetsLoaded=false,timer,controller,closed=false;
  const pair=(label,value)=>value!=null&&value!==''?'<div><dt>'+label+'</dt><dd>'+e(value)+'</dd></div>':'';
  const renderRow=r=>{
    const type=['OP','ED','IN'].includes(r.type)?r.type:'';
    const detail=pair('Accepted anime titles',r.aliases.join(' · '))+pair('Available in',r.sources.join(' · '))+
      pair('Song category',r.category)+pair('Appearance',[r.placement,r.dub&&'Dub',r.rebroadcast&&'Rebroadcast'].filter(Boolean).join(' · '))+
      pair('Composer',r.composer)+pair('Arranger',r.arranger)+pair('Genres',r.genres.join(', '))+pair('Tags',r.tags.join(', '))+pair('Anime score',r.score)+pair('Popularity rank',r.rank)+
      pair('MAL anime ID',r.mal)+pair('ANN anime ID',r.ann)+pair('ANN song ID',r.songId)+pair('AMQ song ID',r.amq);
    return '<details class="host-song-row"><summary><span class="host-song-main"><b class="host-song-type '+type+'">'+(type||'—')+'</b><span><strong>'+e(r.title||'Unknown song')+'</strong><small>'+e(r.artist||'Unknown artist')+' · '+songLength(r,e)+'</small></span></span>'+
      '<span class="host-song-anime">'+e(r.anime||'Unknown anime')+'<small>'+e([r.format,r.season,r.year].filter(Boolean).join(' · '))+'</small></span>'+
      '<span class="host-song-origin"><small>Audio</small> '+e(r.recording)+'<br><small>Answers</small> '+e(r.answers.join(' + ')||'Unknown')+'</span>'+
      '<span class="host-song-rate">'+e(r.diff==null?'—':r.diff+'%')+'</span></summary><div class="host-song-details"><dl>'+detail+'</dl>'+
      (r.audio?'<audio controls preload="none" aria-label="Preview '+e(r.title)+'" data-src="'+e(r.audio)+'"></audio>':'')+'</div></details>';
  };
  async function load(attempt=0){
    clearTimeout(timer);
    controller?.abort();
    const active=controller=new AbortController();
    const query=new URLSearchParams([...new FormData(form)].filter(([,value])=>value!==''));
    query.set('page',page);
    if(!facetsLoaded)query.set('facets','1');
    total.textContent='Searching…';
    try{
      const data=await api('host/play-song-catalogue?'+query,undefined,undefined,{signal:active.signal});
      if(closed||active.signal.aborted)return;
      if(data.facets){
        for(const [key,list] of Object.entries(data.facets))form.elements[key].insertAdjacentHTML('beforeend',options(list));
        facetsLoaded=true;
      }
      page=data.page;
      total.textContent=data.total.toLocaleString()+' song appearance'+(data.total===1?'':'s');
      results.innerHTML=data.items.length?'<div class="host-song-columns" aria-hidden="true"><span>Song / Artist</span><span>Anime</span><span>Sources</span><span>Guess rate</span></div>'+
        data.items.map(renderRow).join('')+(data.pages>1?pagination(page,{pages:data.pages,field:'data-catalogue-page'}):''):
        '<p class="host-song-empty">No songs match these filters.</p>';
    }catch(error){
      if(closed||active.signal.aborted)return;
      if(error.status===503&&attempt<2){
        total.textContent='Song library temporarily unavailable. Retrying…';
        timer=setTimeout(()=>load(attempt+1),3000*(attempt+1));
        return;
      }
      total.textContent='';
      results.innerHTML='<p role="alert">'+e(error.message||'Could not load the song catalogue.')+'</p><button type="button" class="button secondary" data-retry>Retry</button>';
    }
  }
  function schedule(){
    controller?.abort();
    clearTimeout(timer);
    page=1;
    timer=setTimeout(load,220);
  }
  const click=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.hasAttribute('data-filters')){
      const filters=root.querySelector('.host-song-extra');
      filters.hidden=!filters.hidden;
      button.setAttribute('aria-expanded',String(!filters.hidden));
    }else if(button.hasAttribute('data-catalogue-page')){
      page=Number(button.dataset.cataloguePage);
      load().then(()=>{if(!closed)results.scrollIntoView({block:'start'});});
    }else if(button.hasAttribute('data-retry'))load();
  };
  const toggle=event=>{
    if(!event.target.matches('.host-song-row'))return;
    const audio=event.target.querySelector('audio');
    if(!audio)return;
    if(event.target.open&&!audio.hasAttribute('src')){
      audio.addEventListener('loadedmetadata',()=>event.target.querySelector('song-length')?.recordLength?.(audio.duration));
      audio.src=audio.dataset.src;
    }
    if(!event.target.open)audio.pause();
  };
  form.oninput=schedule;
  form.onreset=schedule;
  form.onsubmit=event=>{event.preventDefault();page=1;load();};
  root.addEventListener('click',click);
  root.addEventListener('toggle',toggle,true);
  load();
  return ()=>{closed=true;clearTimeout(timer);controller?.abort();root.removeEventListener('click',click);root.removeEventListener('toggle',toggle,true);};
}
