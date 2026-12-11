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

export function renderQueueAlert(doc,waiting){
  const alert=doc.querySelector('.shell-queue-alert');
  if(!alert)return;
  alert.hidden=!waiting;
  if(!waiting)return;
  const title=alert.querySelector('strong');
  const text=waiting===1?'1 player in queue':waiting.toLocaleString()+' players in queue';
  if(title.textContent!==text)title.textContent=text;
}
