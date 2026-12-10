import {libraryPanel,mountPlayLibrary} from './play-library-ui.js?v=official-reports';
import {playReviewPanel,mountPlayReview} from './play-review-ui.js?v=host-page';

export function mountPlayConsole(main,api,esc,formatName,canReviewQuizAlerts=false){
  main.innerHTML=`<section class="play-console">
    <header class="console-header"><h1>Play Host Console</h1>
      <div class="console-sections" role="group" aria-label="Host tools">
        <button type="button" data-section="review" aria-pressed="true">Match Review</button>
        <button type="button" data-section="library" aria-pressed="false">Song Library</button>
        ${canReviewQuizAlerts?'<button type="button" data-section="quiz-alerts" aria-pressed="false">Quiz Link-Match Alerts</button>':''}
      </div></header>
    <div data-console-panel="review">${playReviewPanel(true)}</div>
    ${libraryPanel()}
    ${canReviewQuizAlerts?`<section class="host-panel" data-console-panel="quiz-alerts" hidden>
      <header class="console-library-header"><h2>Quiz Link-Match Alerts</h2><button type="button" class="button secondary" data-refresh-alerts>Refresh</button></header>
      <p>Recent answers that matched the decoy recording. Review each alert in the context of the run.</p>
      <p data-alert-status role="status"></p><div class="table-wrap" data-alert-list></div></section>`:''}</section>`;
  const root=main.querySelector('.play-console');
  const host=(path,body)=>api('host/'+path,body,undefined,
    ['play-library','play-register-amq'].includes(path)?{signal:AbortSignal.timeout(90000)}:undefined);
  const library=mountPlayLibrary(root.querySelector('.console-library'),host);
  const refresh=root.querySelector('[data-refresh-alerts]');
  async function loadAlerts(){
    if(!refresh || refresh.disabled)return;
    refresh.disabled=true;
    const status=root.querySelector('[data-alert-status]'), list=root.querySelector('[data-alert-list]');
    status.textContent='Loading alerts…';
    list.replaceChildren();
    try{
      const {integrityAlerts:rows}=await host('play-quiz-alerts');
      status.textContent=rows.length?'Showing '+rows.length+' recent '+(rows.length===1?'alert.':'alerts.'):'No alerts recorded.';
      if(rows.length)list.innerHTML='<table><thead><tr><th>Time</th><th>Player</th><th>Quiz</th><th>Song #</th><th>Played</th><th>Decoy</th><th>Submitted answer</th></tr></thead><tbody>'+
        rows.map(a=>'<tr>'+[new Date(a.at).toLocaleString(),a.player,a.quiz,a.round,a.played,a.decoy,a.answer].map(v=>'<td>'+esc(String(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
    }catch(error){status.textContent=error.message;}
    finally{refresh.disabled=false;}
  }
  if(refresh)refresh.onclick=loadAlerts;
  root.querySelector('.console-sections').onclick=event=>{
    const tab=event.target.closest('[data-section]');
    if(!tab||tab.getAttribute('aria-pressed')==='true')return;
    for(const t of root.querySelectorAll('[data-section]'))t.setAttribute('aria-pressed',String(t===tab));
    for(const panel of root.querySelectorAll('[data-console-panel]'))panel.hidden=panel.dataset.consolePanel!==tab.dataset.section;
    library.setVisible(tab.dataset.section==='library');
    if(tab.dataset.section==='quiz-alerts')void loadAlerts();
  };
  mountPlayReview(root.querySelector('.play-review'),null,host,esc,formatName);
  return library.close;
}
