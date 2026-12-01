const key='amqtours-music-volume';
const quizKey='amqtours-quiz-volume';
let level=.5, lastAudible=.5;
let hasPreference=false;
function restore(saved){
  if(!Number.isFinite(saved?.level)||saved.level<0||saved.level>1)return false;
  level=saved.level;
  if(saved.lastAudible>0&&saved.lastAudible<=1&&Number.isFinite(saved.lastAudible))lastAudible=saved.lastAudible;
  else if(level>0)lastAudible=level;
  hasPreference=true;
  return true;
}
function quizLevel(storage){
  const saved=storage?.getItem(quizKey);
  if(saved==null||saved==='')return null;
  const percent=Number(saved);
  return Number.isFinite(percent)?Math.min(100,Math.max(0,Math.round(percent)))/100:null;
}
try {
  if(!restore(JSON.parse(localStorage.getItem(key))))restore({level:quizLevel(localStorage)});
} catch {}
function notify(){globalThis.window?.dispatchEvent?.(new Event('music-volume-change'));}
globalThis.window?.addEventListener?.('storage',event=>{
  if(event.key!==key||!event.newValue)return;
  try{if(restore(JSON.parse(event.newValue)))notify();}catch{}
});
export function gameplayVolume(storage){
  try{return quizLevel(storage??localStorage)??(hasPreference?level:.3);}
  catch{return hasPreference?level:.3;}
}
export const musicVolume=()=>level;
export const audibleMusicVolume=()=>lastAudible;
export function setMusicVolume(next,storage){
  if(!Number.isFinite(next)||next<0||next>1)return;
  level=next;
  hasPreference=true;
  if(next>0)lastAudible=next;
  try {
    storage??=localStorage;
    storage.setItem(key,JSON.stringify({level,lastAudible}));
    storage.setItem(quizKey,String(Math.round(level*100)));
  } catch {}
  notify();
}
