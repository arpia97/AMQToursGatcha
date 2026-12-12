import {setupPresets} from './setup-presets.js';
import {practiceDefaults,selectedPool,filterPracticeSongs} from './quiz-practice-rules.js';

const groups={singers:'Singers',composers:'Composers',franchise:'Franchise',year:'Year','song-type':'Song Type',event:'Event'};
const pageSize=40;
export function openPracticeSetup({user,escape:e,directory,fetchPool,initial,defaults,start,onClose}){
  const dialog=document.createElement('dialog');
  dialog.className='practice-dialog';
  const settings={...practiceDefaults,...defaults},sources=new Map(),pending=new Map(),excluded=new Set();
  let quizzes=[],rows=[],visible=[],page=0,closed=false,libraryReady=false;
  const filters={title:'',anime:'',artist:'',type:''};
  const field=(name,label,min,max,value)=>`<label>${label}<input type="number" data-setting="${name}" min="${min}" max="${max}" value="${value}" required></label>`;
  const toggle=(key,label,hint='')=>`<label class="practice-toggle" title="${e(hint||label)}"><input type="checkbox" data-setting="${key}" ${settings[key]?'checked':''}><span>${label}</span>${key==='competitive'?'<small>Play offline after download</small>':''}</label>`;
  dialog.innerHTML=`<header class="practice-heading"><div><h2 id="practice-title">Quiz Practice</h2><p>Build a song pool and choose how to practice.</p></div><button type="button" data-close aria-label="Close practice settings"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4l8 8m0-8-8 8"/></svg></button></header>
    <div class="practice-columns"><main><section class="practice-settings"><h3>Session settings</h3><div data-setup-presets></div>
    <div class="practice-fields">${field('count','Total songs',1,99999,settings.count)}${field('seconds','Guess time (s)',1,120,settings.seconds)}
    <label>Sample point<select data-setting="sample"><option value="random">Random</option><option value="fixed">Set time</option></select></label>
    <span data-start-field hidden>${field('start','Start at (s)',0,86400,settings.start)}</span></div>
    <div class="practice-toggles">${toggle('infinite','Infinite mode','Keep drawing until you stop. Without repeats, finish the pool before reshuffling.')}${toggle('repeats','Allow repeats')}${toggle('continueAudio','Continue sample','Keep playing through the answer reveal.')}${toggle('suddenDeath','Sudden death','Restart at song one after a miss.')}${toggle('competitive','Competitive','Download the selected pool and grade every answer offline.')}</div></section>
    <section class="practice-pool"><div class="practice-section-title"><h3>Song selection</h3><span data-matches></span></div>
    <div class="practice-bulk"><button data-select="1">Select all</button><button data-select="0">Deselect all</button><small>Applies to filtered songs</small></div>
    <div class="practice-table-scroll"><table><thead><tr><th scope="col"><span aria-label="Selected">✓</span></th>${[['title','Song'],['anime','Anime'],['artist','Artist'],['type','Type']].map(([key,label])=>`<th scope="col"><label>${label}${key==='type'?'<select data-filter="type" aria-label="Filter by song type"><option value="">All</option></select>':`<input type="search" data-filter="${key}" aria-label="Filter by ${label.toLowerCase()}" placeholder="Filter…">`}</label></th>`).join('')}</tr></thead><tbody></tbody></table></div>
    <div class="practice-page" data-pages></div></section></main>
    <aside><div class="practice-section-title"><h3>Combine quizzes</h3><button data-library-toggle aria-expanded="false">Show quizzes</button></div><div class="practice-library-body"><p>Select quizzes to add their songs.</p><input type="search" aria-label="Search quizzes" placeholder="Search quizzes…" data-search>
    <select aria-label="Quiz category" data-group><option value="">All categories</option>${Object.entries(groups).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
    <div data-library-error></div><div class="practice-directory" data-directory></div></div></aside></div>
    <footer><div><strong data-summary>0 songs selected</strong><small data-length></small><span role="alert" data-error></span></div><button class="button mint" data-start disabled>Start practice →</button></footer>`;
  dialog.setAttribute('aria-labelledby','practice-title');
  document.body.append(dialog);
  const el=s=>dialog.querySelector(s);
  const message=s=>{el('[data-error]').textContent=s;};
  function updateSummary(){
    const n=rows.reduce((sum,s)=>sum+Number(!excluded.has(s.id)),0);
    el('[data-summary]').textContent=n.toLocaleString()+' song'+(n===1?'':'s')+' selected';
    const length=settings.repeats?settings.count:Math.min(n,settings.count);
    const target=settings.infinite?'Infinite session':Number.isInteger(length)?length+(length===1?' song this session':' songs this session'):'Choose a song count';
    el('[data-length]').textContent=target+(settings.competitive?' · Offline after download':'');
    el('[data-start]').disabled=!n||pending.size>0;
    el('[data-setting=count]').disabled=settings.infinite;
    el('[data-start-field]').hidden=settings.sample!=='fixed';
  }
  function renderRows(){
    visible=filterPracticeSongs(rows,filters);
    const pages=Math.max(1,Math.ceil(visible.length/pageSize));
    page=Math.min(page,pages-1);
    const slice=visible.slice(page*pageSize,(page+1)*pageSize);
    el('tbody').innerHTML=slice.map(s=>`<tr><td><label class="practice-song-check"><input type="checkbox" data-song="${e(s.id)}" aria-label="Select ${e(s.title)}" ${excluded.has(s.id)? '':'checked'}></label></td><td>${e(s.title||'—')}</td><td>${e(s.answers[0]||'—')}</td><td>${e(s.artist||'—')}</td><td>${[...s.types].map(t=>`<span class="practice-type" data-kind="${e(t)}">${e(t)}</span>`).join(' ')||'—'}</td></tr>`).join('')||
      `<tr><td colspan="5" class="practice-empty">${pending.size?'Loading songs…':rows.length?'No songs match these filters.':'Choose a quiz to see its songs.'}</td></tr>`;
    el('[data-matches]').textContent=visible.length.toLocaleString()+' matching';
    el('[data-pages]').innerHTML=pages===1?'':`<button data-step="-1" aria-label="Previous song page" data-button-icon="previous" ${page===0?'disabled':''}></button> ${page+1} / ${pages} <button data-step="1" aria-label="Next song page" data-button-icon="next" ${page===pages-1?'disabled':''}></button>`;
    updateSummary();
  }
  function rebuild(){
    rows=selectedPool(sources);
    const types=new Set(rows.flatMap(s=>[...s.types]));
    if(!types.has(filters.type)) filters.type='';
    el('[data-filter=type]').innerHTML='<option value="">All</option>'+[...types].sort().map(t=>`<option ${t===filters.type?'selected':''}>${e(t)}</option>`).join('');
    renderRows();
  }
  function library(){
    const query=el('[data-search]').value.trim().toLowerCase(),group=el('[data-group]').value;
    const matches=quizzes.filter(q=>(!group||q.category===group)&&q.name.toLowerCase().includes(query));
    el('[data-directory]').innerHTML=Object.entries(groups).map(([key,label])=>{
      const section=matches.filter(q=>q.category===key);
      return section.length?`<section><h4>${label}</h4>${section.map(q=>`<label><input type="checkbox" data-source="${e(q.id)}" ${sources.has(q.id)||pending.has(q.id)?'checked':''}><span>${e(q.name)}</span>${pending.has(q.id)?'<small>Loading…</small>':''}</label>`).join('')}</section>`:'';
    }).join('') || (libraryReady?'No matching quizzes.':'Loading quizzes…');
  }
  async function choose(q,checked){
    pending.get(q.id)?.abort();pending.delete(q.id);message('');
    if(!checked){sources.delete(q.id);rebuild();library();return;}
    const controller=new AbortController();pending.set(q.id,controller);library();renderRows();
    try{
      const songs=await fetchPool(q,controller.signal);
      if(!closed&&!controller.signal.aborted)sources.set(q.id,songs);
    }catch(err){if(!controller.signal.aborted)message(q.name+' · '+err.message);}
    finally{if(pending.get(q.id)===controller)pending.delete(q.id);if(!closed){rebuild();library();}}
  }
  async function populate(){
    try{
      const {available,missing}=await directory(); if(closed)return;
      quizzes=available;libraryReady=true;library();
      el('[data-library-error]').innerHTML=missing.length?e(missing.join(', ')+' unavailable. ' )+'<button data-retry>Retry</button>':'';
      const q=quizzes.find(q=>q.id===initial);
      if(q && !sources.has(q.id) && !pending.has(q.id))await choose(q,true);
    }catch(err){if(!closed){message(err.message);el('[data-directory]').innerHTML='<button data-retry>Retry quiz library</button>';}}
  }
  dialog.oninput=ev=>{
    const n=ev.target;
    if(n.hasAttribute('data-filter')){filters[n.dataset.filter]=n.value;page=0;renderRows();}
    if(n.matches('[data-group],[data-search]'))library();
    if(n.hasAttribute('data-setting')){
      settings[n.dataset.setting]=n.type==='checkbox'?n.checked:n.type==='number'?n.valueAsNumber:n.value;
      updateSummary();
    }
  };
  dialog.onchange=ev=>{
    const n=ev.target;
    if(n.hasAttribute('data-source'))void choose(quizzes.find(q=>q.id===n.dataset.source),n.checked);
    if(n.hasAttribute('data-song')){if(n.checked)excluded.delete(n.dataset.song);else excluded.add(n.dataset.song);updateSummary();}
  };
  dialog.onclick=ev=>{
    const b=ev.target.closest('button');
    if(!b)return;
    if(b.hasAttribute('data-close'))dialog.close();
    if(b.hasAttribute('data-library-toggle')){const expanded=dialog.classList.toggle('library-open');b.setAttribute('aria-expanded',String(expanded));b.textContent=expanded?'Hide quizzes':'Show quizzes';}
    if(b.hasAttribute('data-retry')){message('');void populate();}
    if(b.hasAttribute('data-select')){for(const s of visible){if(b.dataset.select==='1')excluded.delete(s.id);else excluded.add(s.id);}renderRows();}
    if(b.hasAttribute('data-step')){page+=Number(b.dataset.step);renderRows();el('.practice-table-scroll').scrollTop=0;}
    if(b.hasAttribute('data-start')){
      for(const n of dialog.querySelectorAll('input[type=number]'))if(!n.disabled && !n.closest('[hidden]') && !n.reportValidity())return;
      const songs=rows.filter(s=>!excluded.has(s.id));if(!songs.length||pending.size)return;
      dialog.close();start(songs,{...settings});
    }
  };
  dialog.addEventListener('close',()=>{closed=true;for(const c of pending.values())c.abort();dialog.remove();onClose();},{once:true});
  if(!initial && globalThis.matchMedia('(max-width:740px)').matches)el('[data-library-toggle]').click();
  function ready(){
    if(!libraryReady||pending.size)throw Error('Wait for the quizzes to load.');
  }
  setupPresets(el('[data-setup-presets]'),user,'practice',()=>{
    ready();
    return {settings,quizzes:[...sources.keys()],songs:rows.filter(s=>!excluded.has(s.id)).map(s=>s.id)};
  },async preset=>{
    ready();
    const controller=new AbortController(),loaded=new Map();
    pending.set('preset',controller);
    const columns=el('.practice-columns');
    columns.inert=true;
    try{
      for(const id of preset.quizzes){
        const q=quizzes.find(q=>q.id===id);
        if(!q)throw Error('A saved quiz is no longer available.');
        loaded.set(id,sources.get(id)??await fetchPool(q,controller.signal));
      }
      if(closed)return;
      sources.clear();for(const [id,songs] of loaded)sources.set(id,songs);
      for(const n of dialog.querySelectorAll('[data-setting]')){
        const k=n.dataset.setting;
        if(!(k in preset.settings))continue;
        settings[k]=preset.settings[k];
        if(n.type==='checkbox')n.checked=settings[k];else n.value=settings[k];
      }
      const selected=new Set(preset.songs);
      page=0;excluded.clear();
      for(const song of selectedPool(sources))if(!selected.has(song.id))excluded.add(song.id);
      message('');
    }finally{pending.delete('preset');columns.inert=false;if(!closed){rebuild();library();}}
  });
  library();renderRows();dialog.showModal();void populate();
  return dialog;
}
