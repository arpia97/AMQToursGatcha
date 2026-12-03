const preference = 'amqtours-normalize-song-volume';
const media = new WeakMap();
const playing = new Set();
const gains = new Map();
let enabled = false;
try { enabled = localStorage.getItem(preference) === 'on'; } catch {}

export const normalizationEnabled = () => enabled;
export function normalizationControl() {
  return '<label class="check-label"><input type="checkbox" data-normalize-volume'+(enabled?' checked':'')+'> Normalize song volume</label>';
}
function change(enabledValue) {
  enabled = enabledValue;
  for (const element of playing) update(element);
}
globalThis.window?.addEventListener?.('storage', event => {
  if (event.key === preference) change(event.newValue === 'on');
});
export function setNormalization(value) {
  try { localStorage.setItem(preference, value ? 'on' : 'off'); } catch {}
  change(value);
}

// Average the power of audible 100 ms blocks. Silence before and after a sample
// should not make a recording louder. Limit boosts for unusually quiet recordings.
export function recordingGain(buffer) {
  const blocks = [];
  const size = Math.max(1,Math.round(buffer.sampleRate / 10));
  const channels = Array.from({length:buffer.numberOfChannels}, (_,i)=>buffer.getChannelData(i));
  let sum=0;
  for (let offset=0;offset<buffer.length;offset+=size) {
    let power=0;
    const end=Math.min(offset+size,buffer.length);
    for(const channel of channels) for(let i=offset;i<end;i+=4) power+=channel[i]*channel[i];
    power/=Math.ceil((end-offset)/4)*channels.length;
    if(power>1e-6){blocks.push(power);sum+=power;}
  }
  if(!blocks.length)return 1;
  const gate=sum/blocks.length/10;
  let count=0;sum=0;
  for(const power of blocks)if(power>=gate){sum+=power;count++;}
  return Math.min(3,Math.max(.2,.125/Math.sqrt(sum/count)));
}

async function measure(url) {
  const Context = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if(!Context)return 1;
  // A separate, bounded read keeps unsupported formats or cross-origin servers
  // from interfering with playback. Downloaded quiz blobs stay on the device.
  const mp3=/\.mp3(?:[?#]|$)/i.test(url);
  const sampleBytes=1024*1024;
  const response=await fetch(url,{signal:AbortSignal.timeout(12000),credentials:'same-origin',
    ...(mp3?{headers:{Range:'bytes=0-'+(sampleBytes-1)}}:{})});
  const partial=mp3 || /audio\/(?:mpeg|mp3)/i.test(response.headers.get('content-type')||'');
  const limit=partial?sampleBytes:8*1024*1024;
  if(!response.ok || (!partial && Number(response.headers.get('content-length'))>limit)){
    await response.body?.cancel();return 1;
  }
  const reader=response.body.getReader(),parts=[];
  let length=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(length+value.length>limit){
      if(!partial){await reader.cancel();return 1;}
      parts.push(value.subarray(0,limit-length));
      length=limit;await reader.cancel();break;
    }
    length+=value.length;parts.push(value);
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  return recordingGain(await new Context(1,1,12000).decodeAudioData(bytes.buffer));
}
function apply(element,state) {
  element.volume=Math.min(1,state.base*(enabled?state.gain:1));
}
function update(element) {
  const state=media.get(element);
  const url=element.currentSrc || element.src;
  if(state.url!==url){state.url=url;state.gain=1;}
  apply(element,state);
  if(!enabled || !url || !playing.has(element))return;
  if(!gains.has(url)){
    if(gains.size>=64)gains.delete(gains.keys().next().value);
    gains.set(url,measure(url).catch(()=>1));
  }
  gains.get(url).then(gain=>{
    if(state.url!==url || (element.currentSrc||element.src)!==url)return;
    state.gain=gain;apply(element,state);
  });
}
export function setSongVolume(element,base) {
  let state=media.get(element);
  if(!state){
    state={base,gain:1,url:''};media.set(element,state);
    element.addEventListener?.('playing',()=>{playing.add(element);update(element);});
    for(const event of ['pause','ended','emptied','error'])
      element.addEventListener?.(event,()=>playing.delete(element));
    element.addEventListener?.('loadstart',()=>{state.url='';state.gain=1;apply(element,state);});
    if(element.paused===false)playing.add(element);
  }
  state.base=base;update(element);
}
