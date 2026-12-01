// Music, including pack previews, shares one listener preference on this device.
const key='amqtours-music-volume';
let level=.5, lastAudible=.5;
try {
  const saved=JSON.parse(localStorage.getItem(key));
  if(Number.isFinite(saved?.level)&&saved.level>=0&&saved.level<=1)level=saved.level;
  if(Number.isFinite(saved?.lastAudible)&&saved.lastAudible>0&&saved.lastAudible<=1)lastAudible=saved.lastAudible;
} catch {}
export const musicVolume=()=>level;
export const audibleMusicVolume=()=>lastAudible;
export function setMusicVolume(next){
  if(!Number.isFinite(next)||next<0||next>1)return;
  level=next;
  if(next>0)lastAudible=next;
  try {localStorage.setItem(key,JSON.stringify({level,lastAudible}));} catch {}
  window.dispatchEvent(new Event('music-volume-change'));
}
