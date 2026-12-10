import {pagination} from './pagination.js';

export function linkAuditPanel(){
  return `<details class="coverage-drawer missing-songs" data-link-audit>
    <summary>Broken audio links</summary>
    <div class="coverage-content">
    <p class="muted">Links appear when EU, NAE and NAW all fail playback. Fix the upload in the listed source, then recheck it. If you replace the URL, refresh that source and scan again.</p>
    <div class="link-audit-toolbar">
      <input type="search" class="search" aria-label="Search broken audio links" placeholder="Search song, anime, artist, AMQ ID or file">
      <button type="button" class="button secondary" data-scan>Scan library</button>
    </div>
    <p role="status"></p>
    <div class="missing-table-wrap" hidden><table><thead><tr><th>Recording</th><th>Source</th><th>Audio link</th><th>Last check</th><th></th></tr></thead><tbody></tbody></table></div>
    <div data-audit-pages></div>
    </div>
  </details>`;
}

export function mountLinkAudit(root,host){
  const panel=root.querySelector('[data-link-audit]'), search=panel.querySelector('input');
  const scan=panel.querySelector('[data-scan]'), status=panel.querySelector('[role=status]');
  const table=panel.querySelector('.missing-table-wrap'), pages=panel.querySelector('[data-audit-pages]');
  let visible=false, page=1, timer, revision=0, busy=false, scope;
  function draw(report){
    const {job,count,songs}=report;
    page=report.page;
    scan.disabled=!!job?.running;
    scan.textContent=job?.running?'Scan in progress':'Scan library';
    const progress=job.running?`Checked ${job.checked.toLocaleString()} of ${job.total.toLocaleString()} links. `:
      'Scan finished '+new Date(job.completed).toLocaleString()+'. ';
    status.textContent=progress+(count?count.toLocaleString()+' matching unavailable links.':
      search.value?'No matching links.':job.running?'No failures found so far.':'No broken links found.');
    const body=table.querySelector('tbody');
    body.replaceChildren();
    for(const song of songs){
      const row=body.insertRow(), recording=row.insertCell();
      const title=document.createElement('strong');
      title.textContent=song.title||'Unknown song';
      recording.append(title,document.createElement('br'),[song.artist,song.anime].filter(Boolean).join(' · '));
      row.insertCell().textContent=[song.sources.join(', '),song.amqId?'AMQ #'+song.amqId:''].filter(Boolean).join(' · ');
      const link=document.createElement('a');
      link.href=song.audio;link.target='_blank';link.rel='noopener noreferrer';
      link.textContent=song.audio.split('/').pop(); row.insertCell().append(link);
      row.insertCell().append(new Date(song.checkedAt).toLocaleString(),document.createElement('br'),song.reason);
      const check=document.createElement('button');
      check.type='button';check.className='button secondary';check.dataset.recheck=link.textContent;check.textContent='Recheck';
      row.insertCell().append(check);
    }
    table.hidden=!songs.length;
    pages.innerHTML=report.pages>1?pagination(page,{pages:report.pages,field:'data-audit-page',label:'Broken audio link pages'}):'';
  }
  async function load(action='report',file){
    clearTimeout(timer);
    if(!visible || !panel.open)return;
    const id=++revision;
    if(action!=='report'){busy=true;scan.disabled=true;status.textContent=action==='start'?'Preparing library scan…':'Checking mirrors…';}
    try{
      let result=await host('play-library',{view:'broken-links',action,file,page,query:search.value});
      if(id!==revision || !visible || !panel.open)return;
      if(!Object.hasOwn(result||{},'job'))throw Error('The link checker is updating. Reopen this section shortly.');
      if(!result.job && action==='report')return await load('start');
      draw(result);
      if(result.job.running)timer=setTimeout(()=>void load(),12000);
    }catch(error){
      if(id===revision){status.textContent=error.message;scan.disabled=false;scan.textContent='Scan library';}
    }finally{if(id===revision)busy=false;}
  }
  panel.ontoggle=()=>{clearTimeout(timer);revision++;busy=false;if(panel.open)void load();};
  panel.onclick=event=>{
    const button=event.target.closest('button');
    if(!button || busy)return;
    if(button===scan)void load('start');
    else if(button.dataset.recheck){button.disabled=true;void load('recheck',button.dataset.recheck);}
    else if(button.dataset.auditPage){page=Number(button.dataset.auditPage);void load();}
  };
  search.oninput=()=>{page=1;clearTimeout(timer);timer=setTimeout(()=>void load(),250);};
  return {
    sync(version){
      if(scope===version)return;
      scope=version;page=1;table.hidden=true;pages.replaceChildren();
      void load();
    },
    setVisible(value){visible=value;revision++;busy=false;clearTimeout(timer);if(value&&panel.open)void load();},
  };
}
