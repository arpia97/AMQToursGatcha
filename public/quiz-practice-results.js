import {pagination} from './pagination.js';

const pageSize=10;
export function practiceResults(history,filter,page,e){
  const correct=history.reduce((sum,h)=>sum+Number(h.correct),0);
  const missed=history.length-correct;
  const rows=filter==='missed'?history.filter(h=>!h.correct):history;
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  const current=Math.max(1,Math.min(pages,page));
  const first=(current-1)*pageSize;
  const metric=(label,value,style='')=>`<div><dt>${label}</dt><dd class="${style}">${value}</dd></div>`;
  const tab=(key,label)=>`<button type="button" data-result-filter="${key}" aria-pressed="${filter===key}">${label}</button>`;
  const acceptedRow=h=>h.expected && !h.correct?`<small>Answer · ${e(h.expected)}</small>`:'';
  return `<dl class="practice-metrics">${metric('Answered',history.length)}${metric('Correct',correct,'pr-win')}${metric('Missed',missed,'pr-loss')}${metric('Accuracy',history.length?Math.round(100*correct/history.length)+'%':'—')}</dl>
    <div class="practice-review-head"><h2>Song history</h2><div role="group" aria-label="Filter song history">${tab('all','All songs')}${tab('missed','Missed only')}</div></div>
    <div class="practice-history-list"><div class="practice-history-labels" aria-hidden="true"><span>#</span><span>Song / artist</span><span>Your answer</span><span>Result</span></div>
    ${rows.slice(first,first+pageSize).map(h=>`<div class="practice-history-row"><span class="pr-number">${h.number}</span><span class="pr-song"><b>${e(h.title||'—')}</b><small>${e(h.artist||'—')}</small></span><span class="pr-answer">${e(h.submitted||'No answer')}${acceptedRow(h)}</span><span class="pr-outcome ${h.correct?'pr-correct':'pr-missed'}">${h.correct?'Correct':h.timeout?'Timed out':'Missed'}</span></div>`).join('')||`<p class="practice-empty">${filter==='missed'?'No missed answers.':'No answers submitted.'}</p>`}</div>
    ${rows.length?`<small class="practice-range">Showing ${first+1}–${Math.min(rows.length,first+pageSize)} of ${rows.length}</small>`:''}
    ${pages>1?pagination(current,{pages,field:'data-result-page',label:'Song history pages'}):''}`;
}
