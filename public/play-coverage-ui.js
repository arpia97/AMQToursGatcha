import {pagination} from './pagination.js';

const reasons={
  'not-imported':'Not imported',
  'no-upload':'No AMQ upload',
  'video-only':'Video only · no MP3',
  'no-mp3':'No MP3 in Play',
  'unsupported-mp3':'Unsupported MP3 source',
  'unavailable-mp3':'Known unavailable MP3',
  'dub-only':'Dub only in AMQ',
  'upload-unknown':'Upload status unknown',
};
const columns=[['title','Song'],['anime','Anime'],['artist','Artist'],['category','Song category'],['id','AMQ / ANN ID']];

export function coveragePanel(list,title,description) {
  const status=list==='extras'?['source','Source']:['reason','Reason'];
  const fields=[...columns,status];
  const filter=([name,label])=>`<label>${label}${['category','reason','source'].includes(name)
    ?`<select name="${name}" aria-label="${label}"><option value="">All</option></select>`
    :`<input type="search" name="${name}" aria-label="${label}" maxlength="150" placeholder="${name==='id'?'Exact ID':'Any '+label.toLowerCase()}">`}</label>`;
  return `<details class="coverage-drawer" data-coverage-list="${list}">
    <summary>${title}<span data-list-count></span></summary>
    <div class="coverage-content">
      <p class="muted">${description}</p>
      <form class="coverage-filters" aria-label="Filter ${title}" hidden>${fields.map(filter).join('')}
        <button type="reset" class="button secondary" disabled>Clear filters</button>
      </form>
      <p class="coverage-status" role="status"></p>
      <button type="button" class="button secondary" data-list-retry hidden>Retry</button>
      <div class="coverage-table" tabindex="0" role="region" aria-label="${title} table" hidden>
        <table><thead><tr>${fields.map(([,label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody></tbody></table>
      </div>
      <div data-list-pages></div>
    </div>
  </details>`;
}

export function mountCoverageList(panel,host,refreshCoverage) {
  const list=panel.dataset.coverageList;
  const count=panel.querySelector('[data-list-count]'),form=panel.querySelector('form'), status=panel.querySelector('[role=status]');
  const retry=panel.querySelector('[data-list-retry]'),table=panel.querySelector('.coverage-table'), body=table.querySelector('tbody');
  const pages=panel.querySelector('[data-list-pages]'),clear=form.querySelector('button');
  const statusField=form.elements[list==='extras'?'source':'reason'];
  let version=null, facets=null, page=1, timer, request=0, visible=false;
  function options(select,values,labels={}) {
    const prior=select.value;
    const choices=prior&&!values.includes(prior)?[...values,prior]:values;
    select.replaceChildren(new Option('All',''),...choices.map(value=>new Option(labels[value]||value,value)));
    select.value=prior;
  }
  function draw(data,filtered) {
    if(data.facets) {
      facets=data.facets;
      options(form.elements.category,facets.categories);
      options(statusField,facets.statuses,list==='extras'?{}:reasons);
    }
    form.hidden=false;
    clear.disabled=!filtered;
    body.replaceChildren();
    for(const song of data.songs) {
      const row=body.insertRow();
      for(const value of [song.title||'Unknown song',song.anime||'Unknown anime',song.artist||'—',song.category||'Unknown',
        song.id?'AMQ '+song.id:song.annId?'ANN '+song.annId:'—',
        list==='extras'?song.sources.join(' · '):reasons[song.reason]||'Unknown']) row.insertCell().textContent=value;
      if(song.names?.length>1)row.cells[1].title=song.names.join(' · ');
      if(list!=='extras')row.cells[5].dataset.reason=song.reason;
    }
    status.textContent=data.total?`${data.total.toLocaleString()} ${filtered?'matching ':''}${data.total===1?'recording':'recordings'}`:
      filtered?'No recordings match these filters.':list==='extras'?'No Play-only recordings found.':'No coverage gaps found.';
    table.hidden=!data.songs.length;
    page=data.page;
    pages.innerHTML=data.pages>1?pagination(page,{pages:data.pages,field:'data-coverage-page',label:list==='extras'?'Play-only song pages':'Missing song pages'}):'';
  }
  async function load() {
    clearTimeout(timer);
    if(!visible||!panel.open||!version)return;
    const id=++request,current=version,filters=Object.fromEntries(new FormData(form));
    const filtered=Object.values(filters).some(value=>value.trim());
    retry.hidden=true;
    status.textContent='Loading recordings…';
    try {
      const data=await host('play-library',{view:'coverage-songs',list,page,facets:!facets,...filters});
      if(id!==request)return;
      if(data?.version!==current||!Array.isArray(data.songs))throw Error('The comparison changed. Retry to load the latest results.');
      draw(data,filtered);
    } catch(error) {
      if(id!==request)return;
      status.textContent=error.message;
      retry.hidden=false;
    }
  }
  function filter(delay) {
    page=1;
    request++;
    clearTimeout(timer);
    timer=setTimeout(()=>void load(),delay);
  }
  form.oninput=event=>{if(event.target.tagName==='INPUT')filter(240);};
  form.onchange=event=>{if(event.target.tagName==='SELECT')filter(0);};
  form.onreset=()=>filter(0);
  form.onsubmit=event=>{event.preventDefault();filter(0);};
  pages.onclick=event=>{
    const control=event.target.closest('[data-coverage-page]');
    if(control){page=Number(control.dataset.coveragePage);void load();}
  };
  panel.ontoggle=()=>{
    request++;
    clearTimeout(timer);
    if(panel.open)void load();
  };
  retry.onclick=async()=>{
    retry.hidden=true;
    try { await refreshCoverage(); }
    catch(error){status.textContent=error.message;retry.hidden=false;}
  };
  return {
    sync(coverage) {
      const current=coverage?.listVersion;
      const total=list==='extras'?coverage?.playOnly:coverage?.remaining+coverage?.noPlayableAudio;
      count.textContent=Number.isFinite(total)?total.toLocaleString():'—';
      if(version!==current){
        version=current;facets=null;page=1;request++;
        table.hidden=true;pages.replaceChildren();
      }
      if (!version || !Number.isFinite(total)) {
        version=null;form.hidden=true;table.hidden=true;
        status.textContent='Song comparison unavailable. Retry to check again.';
        retry.hidden=false;
      } else void load();
    },
    setVisible(value) {
      visible=value;request++;clearTimeout(timer);
    },
  };
}
