import {DUEL_FORMAT, ONE_TEAM_FORMAT} from './play-mode-rules.js';
import {poolName} from './play-pool.js';

export const queueFormatLabels = {'hot-potato':'Hot Potato · Team VS','hot-potato-team':'Hot Potato · 1-Team','lobby-hot-potato':'Hot Potato · Team VS','lobby-hot-potato-team':'Hot Potato · 1-Team',[DUEL_FORMAT]:'1v1 Ranked','2v2-arena':'2v2 Arena','ngmc-ranked':'NGMC 4v4 Ranked','ngmc-3v3':'NGMC 3v3 Unranked','1v1':'Song/Artist 1v1','3v3':'Song/Artist 3v3','1-team':'Song/Artist 1-Team',[ONE_TEAM_FORMAT]:'1-Team'};

export function renderQueueCard(doc,id,status){
  const box=doc.getElementById(id);
  if(!box)return;
  box.hidden=!status;
  if(!status)return;
  const title=box.querySelector('strong'),details=box.querySelector('small');
  if(title.textContent!==status.label)title.textContent=status.label;
  if(details.textContent!==status.status)details.textContent=status.status;
  const leave=box.querySelector('.shell-queue-leave');
  leave.hidden=status.canLeave===null;
  leave.disabled=!status.canLeave;
}

export function summarizeQueues(counts){
  return Object.entries(counts)
    .filter(([,count])=>Number.isSafeInteger(count)&&count>0)
    .sort(([a,n],[b,m])=>m-n||a.localeCompare(b))
    .map(([key,count])=>{
      const watched=key.endsWith('-watched');
      const format=watched?key.slice(0,-'-watched'.length):key;
      const mode=Object.hasOwn(queueFormatLabels,format)?queueFormatLabels[format]:format.replaceAll('-',' ');
      return {label:mode+' · '+poolName(watched?'watched':'random'),count};
    });
}

export function renderQueueAlert(doc,queues){
  const alert=doc.querySelector('.shell-queue-alert');
  if(!alert)return;
  alert.hidden=!queues.length;
  if(!queues.length)return;
  const [{label,count}]=queues;
  const remaining=queues.length-1;
  const players=count=>count.toLocaleString()+(count===1?' player':' players');
  const title=alert.querySelector('strong'),details=alert.querySelector('small');
  const summary=players(count)+(remaining?' · +'+remaining+' '+(remaining===1?'queue':'queues'):'')+' · Play Overview ↗';
  if(title.textContent!==label)title.textContent=label;
  if(details.textContent!==summary)details.textContent=summary;
  alert.title=queues.map(q=>q.label+' · '+players(q.count)).join('\n');
}
