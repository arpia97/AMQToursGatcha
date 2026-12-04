import {normalizationEnabled,recordingGain} from '../song-normalization.js';
import {createRun, grades, hitWindow} from './rules.js';
import {showLeaderboard} from './leaderboard.js?v=board-dismiss';
import {drawBoard,loadSkin} from './board.js';
import {gameplayVolume,setMusicVolume} from '../music-volume.js';

const defaultKeys=['KeyD','KeyF','KeyJ','KeyK'];
const keyNames={
  Backquote:'`',Minus:'−',Equal:'=',BracketLeft:'[',BracketRight:']',Backslash:'\\',
  Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',
  ShiftLeft:'L Shift',ShiftRight:'R Shift',Space:'Space',Enter:'Enter',IntlBackslash:'Intl \\'
};
function keyLabel(code){
  if(typeof code!=='string')return '';
  if(/^(Key[A-Z]|Digit[0-9])$/.test(code))return code.slice(-1);
  if(/^Numpad([0-9]|Enter|Add|Subtract|Multiply|Divide|Decimal)$/.test(code))return 'Num '+code.slice(6);
  return Object.hasOwn(keyNames,code)?keyNames[code]:'';
}
const titleCase=s=>s.charAt(0).toUpperCase()+s.slice(1);
export function mountRhythm(root,{songs,api,escape:esc,onStart,playerId}) {
  const listeners=new AbortController(), options={signal:listeners.signal};
  let chartGain=1;
  let song=songs[0],difficulty=song?.charts[0].difficulty,chart,skin,buffer,context,gain,source;
  let load,revision=0,phase='select',frame=0,run,start,canvas,countdown;
  let decodedUrl,decodedBuffer,attempt,events,clockMs;
  const recordedKeys=new Set();
  function leaderboard(){showLeaderboard(root,{song,difficulty,api,escape:esc,playerId});}
  const settingsKey='amqtours-winter-jam-settings-'+playerId;
  let timingMs=0,scrollSpeed=1,codes=[...defaultKeys],laneLabels;
  try {
    const saved=JSON.parse(localStorage.getItem(settingsKey));
    if(Array.isArray(saved?.codes) && saved.codes.length===4 && new Set(saved.codes).size===4 && saved.codes.every(keyLabel)) codes=saved.codes;
    if(Number.isInteger(saved?.timingMs) && Math.abs(saved.timingMs)<=500) timingMs=saved.timingMs;
    if(Number.isFinite(saved?.scrollSpeed) && saved.scrollSpeed>=0.5 && saved.scrollSpeed<=4) scrollSpeed=saved.scrollSpeed;
  } catch {}
  function attachSettings(panel){
    const offset=panel.querySelector('[name=timing]'),speed=panel.querySelector('[name=speed]'),readout=panel.querySelector('output');
    offset.value=timingMs;
    speed.value=scrollSpeed;
    readout.textContent=scrollSpeed.toFixed(1)+'×';
    function save(){
      try{localStorage.setItem(settingsKey,JSON.stringify({timingMs,scrollSpeed,codes}));}catch{}
    }
    const group=document.createElement('fieldset');
    group.className='rhythm-bindings';
    group.innerHTML='<legend>Lane keybinds</legend><div class="rhythm-keys"></div><small role="status"></small><button type="button" class="text-button" data-reset>Reset keys</button>';
    panel.append(group);
    const row=group.querySelector('.rhythm-keys'),hint=group.querySelector('small');
    let editing=-1;
    function updateKeys(){
      Array.from(row.children).forEach((button,lane)=>{
        const label=keyLabel(codes[lane]);
        button.textContent=editing===lane?'…':label;
        button.setAttribute('aria-label','Change lane '+(lane+1)+' key, currently '+label);
        button.setAttribute('aria-pressed',String(editing===lane));
      });
    }
    for(let lane=0;lane<codes.length;lane++){
      const button=document.createElement('button');
      button.type='button';button.className='tab';
      button.onclick=()=>{
        button.focus();editing=lane;updateKeys();hint.textContent='Press a key for lane '+(lane+1)+'. Esc cancels.';
      };
      button.onblur=()=>{editing=-1;updateKeys();hint.textContent='';};
      button.onkeydown=e=>{
        if(editing!==lane || e.code==='Tab')return;
        e.preventDefault();e.stopPropagation();
        if(e.repeat)return;
        if(e.code==='Escape'){editing=-1;updateKeys();hint.textContent='';return;}
        if(!keyLabel(e.code) || e.altKey || e.ctrlKey || e.metaKey){
          hint.textContent='Choose a letter, number, arrow, punctuation key, Shift, Space or Enter.';return;
        }
        const previous=codes.indexOf(e.code);
        if(previous!==-1)codes[previous]=codes[lane];
        codes[lane]=e.code;editing=-1;save();updateKeys();
        hint.textContent=previous!==-1 && previous!==lane?'Swapped the two lane keys.':'Key saved.';
      };
      row.append(button);
    }
    updateKeys();
    group.querySelector('[data-reset]').onclick=()=>{
      codes=[...defaultKeys];editing=-1;save();updateKeys();hint.textContent='Default keys restored.';
    };
    offset.onchange=()=>{
      if(Number.isFinite(offset.valueAsNumber)) timingMs=Math.max(-500,Math.min(500,Math.round(offset.valueAsNumber)));
      offset.value=timingMs;save();
    };
    speed.oninput=()=>{
      scrollSpeed=speed.valueAsNumber;readout.textContent=scrollSpeed.toFixed(1)+'×';save();
    };
  }
  const held=Array.from({length:4},()=>new Set());
  const pointers=new Map();
  function stop(){
    cancelAnimationFrame(frame);
    if(source){source.onended=null;try{source.stop();}catch{}source.disconnect();source=null;}
    held.forEach(keys=>keys.clear());pointers.clear();
  }
  function select(message=''){
    stop(); load?.abort(); revision++; phase='select';
    root.innerHTML='<section class="rhythm-library"><h1>Winter Jam</h1><div class="rhythm-songs"></div></section>';
    const list=root.querySelector('.rhythm-songs');
    for(const row of songs){
      const selected=row===song;
      const el=document.createElement('article');
      el.className='rhythm-song';
      el.innerHTML='<header><small>4 KEYS</small><h2>'+esc(row.title)+'</h2><p>'+esc(row.artist)+'</p></header><div class="rhythm-difficulties"></div>';
      for(const c of row.charts){
        const b=document.createElement('button');
        b.className='tab';b.textContent=titleCase(c.difficulty);
        b.setAttribute('aria-pressed',String(selected&&difficulty===c.difficulty));
        b.onclick=()=>{song=row;difficulty=c.difficulty;select();};
        el.querySelector('.rhythm-difficulties').append(b);
      }
      if(selected){
        const c=row.charts.find(c=>c.difficulty===difficulty);
        el.insertAdjacentHTML('beforeend','<p>'+c.count+' notes · Chart by '+esc(c.creator)+'</p><div class="rhythm-settings"><label>Timing offset (ms)<input name="timing" type="number" min="-500" max="500" step="1" aria-describedby="rhythm-offset-help"></label><label>Note scroll speed <output></output><input name="speed" type="range" min="0.5" max="4" step="0.1"></label><small id="rhythm-offset-help">Positive timing moves notes later. Negative moves them earlier.</small></div><p class="rhythm-status" role="status"></p><div class="rhythm-actions"><button class="button mint" data-ready disabled>Ready</button><button class="button secondary" data-board-open>Leaderboard</button></div>');
      }
      list.append(el);
    }
    if(!song){list.textContent='No charts available.';return;}
    const button=list.querySelector('[data-ready]'),status=list.querySelector('.rhythm-status');
    list.querySelector('[data-board-open]').onclick=leaderboard;
    attachSettings(list.querySelector('.rhythm-settings'));
    if(message)status.textContent=message;
    async function prepare(){
      load?.abort();load=new AbortController();
      const token=++revision,signal=AbortSignal.any([load.signal,AbortSignal.timeout(45000)]);
      button.disabled=true;button.textContent='Loading…';
      try{
        const [map,images]=await Promise.all([
          api('host/rhythm?'+new URLSearchParams({song:song.id,difficulty}),undefined,undefined,{signal}),
          loadSkin()
        ]);
        if(token!==revision)return;
        if(decodedUrl!==map.audio){
          const response=await fetch(map.audio,{signal,credentials:'omit'});
          if(!response.ok)throw Error();
          const bytes=await response.arrayBuffer();
          const decoder=new OfflineAudioContext(2,1,44100);
          const decoded=await decoder.decodeAudioData(bytes);
          if(token!==revision)return;
          decodedBuffer=decoded;decodedUrl=map.audio;
        }
        chart=map;skin=images;buffer=decodedBuffer;
        if ((chart.notes.reduce((end,n)=>Math.max(end,n[2]??n[1]),0)-hitWindow)/1000>buffer.duration) throw Error('Audio ends before the chart.');
        button.textContent='Ready';button.disabled=false;button.onclick=ready;
      }catch(error){
        if(token!==revision)return;
        status.textContent='The chart or audio could not load. '+(error.status===401?'Sign in again.':'Try again.');
        button.textContent='Retry';button.disabled=false;button.onclick=prepare;
      }
    }
    void prepare();
  }
  function time(){
    // The output timestamp accounts for the device playback buffer at input and draw time.
    const stamp=context.getOutputTimestamp?.();
    const seconds=stamp?.performanceTime>0 && stamp.contextTime>0
      ? stamp.contextTime+(performance.now()-stamp.performanceTime)/1000 : context.currentTime;
    clockMs=Math.max(clockMs,Math.round((seconds-start)*1000));
    return clockMs;
  }
  function finish(endTime){
    if(phase!=='playing')return;
    stop();phase='results';
    root.innerHTML='<section class="rhythm-result"><small>'+esc(titleCase(difficulty))+' · Results</small><h1>'+esc(chart.title)+'</h1><p>'+esc(chart.artist)+'</p><strong>'+run.score.toLocaleString()+'</strong><p>Score · '+run.best+' max combo</p><dl>'+
      grades.map((label,i)=>'<div><dt>'+label+'</dt><dd>'+run.counts[i]+'</dd></div>').join('')+
      '</dl><p data-save role="status"></p><div class="rhythm-actions"><button class="button secondary" data-board-open>Leaderboard</button><button class="button mint" data-replay>Play again</button> <button class="button secondary" data-back>Charts</button></div></section>';
    const status=root.querySelector('[data-save]'),boardButton=root.querySelector('[data-board-open]');
    boardButton.onclick=leaderboard;
    const result={action:'finish',id:attempt.id,ticket:attempt,events,endTime};
    async function saveResult(){
      boardButton.disabled=true;status.textContent='Saving score…';
      try{
        const {mine}=await api('host/rhythm-leaderboard',result);
        status.textContent='Personal best · #'+mine.rank+' · '+mine.score.toLocaleString()+' points';
      }catch(error){
        const updating=[404,405,410].includes(error.status) && Date.now()-result.ticket.started<86400000;
        status.textContent=updating?'The leaderboard is updating. Keep this result open and retry shortly. ':'Score could not be saved. '+(error.message||'')+' ';
        const retry=document.createElement('button');retry.className='text-button';retry.textContent='Retry';retry.onclick=saveResult;status.append(retry);
      }finally{boardButton.disabled=false;}
    }
    void saveResult();
    root.querySelector('[data-replay]').onclick=ready;root.querySelector('[data-back]').onclick=()=>select();
  }
  function tick(){
    if(phase!=='playing')return;
    const elapsed=time(),ms=elapsed-Math.max(0,timingMs);
    countdown.textContent=elapsed<0?String(Math.min(3,Math.ceil(-elapsed/1000))):'';
    run.advance(ms);drawBoard(canvas,skin,run,ms,held,scrollSpeed,laneLabels);
    if(run.completed===run.notes.length && ms-run.completedAt>500){finish(ms);return;}
    frame=requestAnimationFrame(tick);
  }
  async function ready(){
    if(phase!=='select'&&phase!=='results')return;
    const token=++revision;phase='starting';
    const startButton=root.querySelector('[data-ready],[data-replay]');
    if(startButton){startButton.disabled=true;startButton.textContent='Starting…';}
    let issue='Audio could not start.';
    try{
      context??=new AudioContext();
      await context.resume();
      if(token!==revision)return;
      issue='Ranked run could not start.';
      const params=new URLSearchParams({song:song.id,difficulty});
      const ticket=await api('host/rhythm-start?'+params,{});
      if(token!==revision)return;
      if(!ticket.id||!ticket.proof)throw Error('The server is updating. Refresh and try again.');
      attempt=ticket;
      issue='Audio could not start.';
      onStart();
      gain??=context.createGain();
      gain.disconnect();gain.connect(context.destination);chartGain=normalizationEnabled()?recordingGain(buffer):1;
      gain.gain.value=gameplayVolume()*chartGain;
      events=[];clockMs=-Infinity;recordedKeys.clear();
      run=createRun(chart);
      laneLabels=codes.map(keyLabel);
      root.innerHTML='<section class="rhythm-game"><header><div><small>'+esc(titleCase(difficulty))+' · 4 keys</small><h2>'+esc(chart.title)+'</h2></div><button class="text-button" data-back>Charts</button></header><div class="rhythm-stage"><canvas tabindex="0" aria-label="Four lanes. Use '+esc(laneLabels.join(', '))+', or touch a lane. Hold long notes to the end."></canvas><b class="rhythm-count" aria-live="off"></b></div><footer><span>Hold long notes to the tail</span><label>Volume <input type="range" min="0" max="100"></label></footer></section>';
      canvas=root.querySelector('canvas');countdown=root.querySelector('.rhythm-count');
      root.querySelector('[data-back]').onclick=()=>select();
      const slider=root.querySelector('input');slider.value=Math.round(gameplayVolume()*100);
      slider.oninput=()=>{const level=Number(slider.value)/100;gain.gain.value=level*chartGain;setMusicVolume(level);};
      canvas.focus({preventScroll:true});
      canvas.onpointerdown=e=>{
        e.preventDefault();canvas.focus({preventScroll:true});const box=canvas.getBoundingClientRect();
        const lane=Math.max(0,Math.min(3,Math.floor((e.clientX-box.left)*4/box.width)));
        canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,lane);
        input(lane,e.pointerId,true);
      };
      canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
        const lane=pointers.get(e.pointerId);
        if(lane!==undefined){input(lane,e.pointerId,false);pointers.delete(e.pointerId);}
      };
      phase='playing';source=context.createBufferSource();source.buffer=buffer;source.connect(gain);
      start=context.currentTime+3;
      // A negative offset delays audio so even the first note stays playable after the countdown.
      source.start(start+Math.max(0,-timingMs)/1000);tick();
    }catch(error){if(token===revision)select(issue+' '+(error.message||'Press Ready to try again.'));}
  }
  function input(lane,key,down){
    if(phase!=='playing')return;
    const active=held[lane],elapsed=time(),ms=elapsed-Math.max(0,timingMs);
    if(down){
      if(!active.size && elapsed>=0){
        recordedKeys.add(lane);events.push([ms,lane]);run.press(lane,ms);
      }
      active.add(key);
    }else if(active.delete(key)&&!active.size && recordedKeys.delete(lane)){
      events.push([ms,lane+4]);run.release(lane,ms);
    }
  }
  for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
    const lane=codes.indexOf(e.code);
    if(phase!=='playing'||lane<0)return;
    if(type==='keydown' && (e.ctrlKey||e.altKey||e.metaKey||document.querySelector('dialog[open]')||document.activeElement!==canvas))return;
    e.preventDefault();if(!e.repeat)input(lane,e.code,type==='keydown');
  },options);
  function interrupt(){if(phase==='playing'||phase==='starting')select('Run interrupted. Ready up to restart.');}
  window.addEventListener('blur',interrupt,options);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt();},options);
  select();
  return {interrupt,close(){revision++;phase='closed';load?.abort();listeners.abort();stop();if(context)void context.close();}};
}
