import {practiceResults} from './quiz-practice-results.js';
import {practiceDraw,samplePoint} from './quiz-practice-rules.js';
import {artistKey,artistMatches,titleMatches} from './quiz-artist-grading.js';
import {animeAnswerKey} from './quiz-rules.js';
import {setSongVolume} from './song-normalization.js';
import {amqAnimeOptions,answerAutolock,autolockAnswer} from './amq-anime-search.js?v=punctuation';

export function createPracticePlayer({songs,settings,escape:e,volume,setVolume,storage,exit}){
  const root=document.createElement('section');
  root.className='practice-player';
  let phase='loading',draw=practiceDraw(songs,settings),current,history=[],audio,tick,timeout,deadline,
    round=0,restarts=0,serial=0,objectUrl=null,detail='',progress='',resultPage=1,resultFilter='all',store;
  const controller=new AbortController(),storeName='amq-practice-'+crypto.randomUUID();
  function onPageHide(event){if(!event.persisted)close();}
  if(settings.competitive)window.addEventListener('pagehide',onPageHide);
  const limit=settings.infinite?Infinity:settings.repeats?settings.count:Math.min(songs.length,settings.count);
  const bank=[...new Set(songs.flatMap(s=>s.answers))];
  const eventTitles=[...new Set(songs.flatMap(s=>s.songTitles||[]))];
  const el=s=>root.querySelector(s);
  const button=(key,label,primary=false)=>`<button type="button" class="button ${primary?'mint':'secondary'}" data-act="${key}">${label}</button>`;
  function release(){
    clearInterval(tick);clearTimeout(timeout);
    if(audio){audio.onplaying=audio.onended=audio.onerror=audio.onloadedmetadata=audio.onseeked=null;audio.pause();audio.removeAttribute('src');audio.load();audio=null;}
    if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}
  }
  function close(){window.removeEventListener('pagehide',onPageHide);++serial;phase='closed';controller.abort();release();if(store)void caches.delete(storeName).catch(()=>{});}
  function paint(){
    const done=phase==='results';
    let body;
    if(done){
      body=practiceResults(history,resultFilter,resultPage,e);
    }else if(phase==='guess'){
      body=`<form data-guess><label>${current.event?'Song title':'Anime title'}<input name="answer" autocomplete="off" maxlength="600" list="practice-answer-options" placeholder="${current.event?'Enter the song title…':'Start typing an anime title…'}"></label><datalist id="practice-answer-options"></datalist>
      ${current.event?'<label>Artist<input name="artist" maxlength="600" autocomplete="off" placeholder="Enter the artist…"></label>':''}
      <div class="practice-run-actions"><button class="button mint">Lock answer →</button>${button('skip','Skip song')}</div></form>`;
    }else if(phase==='reveal'){
      const last=history.at(-1);
      body=`<h2 class="${last.correct?'pr-win':'pr-loss'}">${last.correct?'Correct!':last.timeout?'Time’s up':'Incorrect'}</h2><p>${e(current.title)} · ${e(current.artist)}</p><dl class="practice-result-pair"><div><dt>Your answer</dt><dd>${e(last.submitted||'No answer')}</dd></div><div><dt>Correct answer</dt><dd>${e(current.event?current.title+' · '+current.artist:current.answers[0])}</dd></div></dl>${button('next',settings.suddenDeath&&!last.correct?'Restart at song 1 →':round>=limit?'See results →':'Next song →',true)}`;
    }else if(phase==='error'){
      body=`<p role="alert">${e(detail)}</p>${button('retry','Retry',true)}`;
    }else{
      body=`<p role="status">${phase==='preload'?'Downloading selected songs…':'Loading audio…'} <span data-progress>${e(progress)}</span></p>`;
    }
    root.innerHTML=`<header><div><small>Quiz Practice</small><h1>${done?'Practice results':phase==='preload'?'Preparing session':'Song '+(round||1)+(Number.isFinite(limit)?' / '+limit:' · ∞')}</h1></div>${done?'<div class="practice-run-actions">'+button('exit','Back to lobby')+button('again','Practice again',true)+'</div>':button('stop','Stop practice')}</header>
      <div class="practice-play-body">${phase==='guess'?'<p class="practice-clock"><strong data-seconds></strong> seconds left</p>':''}${body}</div>
      ${done?'':`<footer><label>Volume <input type="range" aria-label="Practice volume" min="0" max="100" value="${volume()}"></label><span>${settings.suddenDeath?'Sudden death · '+restarts+(restarts===1?' restart':' restarts'):''}</span></footer>`}`;
    if(phase==='guess'){clock();el('[name=answer]')?.focus();}
    if(phase==='reveal')el('[data-act=next]')?.focus();
  }
  function clock(){
    if(phase!=='guess')return;
    const left=Math.max(0,Math.ceil((deadline-performance.now())/1000));el('[data-seconds]').textContent=left;
    if(!left)void grade(true);
  }
  const address=s=>new URL(s.media,import.meta.url).href;
  async function prepare(){
    if(!settings.competitive){nextRound();return;}
    phase='preload';progress='';paint();
    const token=++serial;
    try{
      store=await caches.open(storeName);
      if(controller.signal.aborted){await caches.delete(storeName);return;}
      let cursor=0,loaded=0;
      async function worker(){
        while(cursor<songs.length && serial===token){
          const url=address(songs[cursor++]);
          if(!await store.match(url)){
            const response=await fetch(url,{credentials:'same-origin',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])});
            if(!response.ok||!response.body||!/^audio\/|application\/octet-stream/i.test(response.headers.get('Content-Type')||''))throw Error('A recording could not be downloaded.');
            await store.put(url,response);
          }
          if(serial===token){progress=++loaded+' / '+songs.length;el('[data-progress]').textContent=progress;}
        }
      }
      await Promise.all([worker(),worker()]);
      if(serial===token)nextRound();
    }catch(err){if(serial===token){++serial;phase='error';detail='Competitive download could not finish. '+err.message;paint();}}
  }
  async function play(){
    release();const token=++serial;
    phase='loading';progress='';paint();
    function fail(msg){if(token!==serial||!['loading','guess'].includes(phase))return;++serial;release();phase='error';detail=msg;paint();}
    try{
      let url=address(current);
      if(store){
        const response=await store.match(url);
        if(!response)throw Error('The downloaded recording is unavailable.');
        const blob=await response.blob();if(token!==serial)return;
        url=objectUrl=URL.createObjectURL(blob);
      }
      if(token!==serial)return;
      audio=new Audio();setSongVolume(audio,volume()/100);
      const start=()=>{if(token===serial)audio.play().catch(()=>fail('Playback could not start. Press Retry to play this song.'));};
      audio.onloadedmetadata=()=>{
        const pos=samplePoint(audio.duration,settings);
        if(pos>0.05){audio.onseeked=start;audio.currentTime=pos;}else start();
      };
      audio.onplaying=()=>{
        if(token!==serial||phase!=='loading')return;
        clearTimeout(timeout);phase='guess';deadline=performance.now()+settings.seconds*1000;paint();tick=setInterval(clock,125);
      };
      audio.onerror=()=>fail('This recording could not load. Retry the song or stop practice.');
      timeout=setTimeout(()=>fail('The recording took too long to load.'),25000);
      audio.preload='auto';audio.src=url;audio.load();
    }catch(err){fail(err.message);}
  }
  function nextRound(){
    if(phase==='reveal'&&settings.suddenDeath&&!history.at(-1).correct){round=0;restarts++;draw=practiceDraw(songs,settings);}
    if(round>=limit){finish();return;}
    round++;current=draw();void play();
  }
  function grade(timed=false,skip=false){
    if(phase!=='guess')return;
    let answer=skip?'':el('[name=answer]').value.trim();
    const artist=skip?'':el('[name=artist]')?.value.trim()||'';
    if(!timed&&!skip&&!answer&&!artist)return;
    if(!current.event&&answerAutolock(storage)&&answer){
      answer=autolockAnswer(answer,amqAnimeOptions(bank,answer,12),-1,true);
    }
    clearInterval(tick);
    if(!settings.continueAudio)audio?.pause();
    const hit=!timed && (current.event
      ? titleMatches(current.songTitles,answer) && artistMatches(current.artist,artist,{[artistKey(current.artist)]:current.rule})
      : !!answer && current.answers.some(a=>animeAnswerKey(a)===animeAnswerKey(answer)));
    history.push({number:history.length+1,expected:current.event?current.title+' · '+current.artist:current.answers[0],title:current.title,artist:current.artist,submitted:[answer,artist].filter(Boolean).join(' · '),correct:hit,timeout:timed});
    phase='reveal';paint();
  }
  function finish(){
    ++serial;release();resultPage=1;resultFilter='all';phase='results';paint();
  }
  root.onsubmit=ev=>{ev.preventDefault();if(phase==='guess')void grade();};
  root.oninput=ev=>{
    if(ev.target.type==='range'){setVolume(Number(ev.target.value));if(audio)setSongVolume(audio,volume()/100);}
    if(ev.target.name==='answer'){
      const options=amqAnimeOptions(current.event?eventTitles:bank,ev.target.value,12);
      el('datalist').innerHTML=options.map(s=>`<option value="${e(s)}"></option>`).join('');
    }
  };
  root.onkeydown=ev=>{if(ev.key==='Enter'&&ev.repeat){ev.preventDefault();}};
  root.onclick=ev=>{
    const b=ev.target.closest('button');
    if(!b)return;
    if(phase==='results'){
      if(b.dataset.resultFilter){resultFilter=b.dataset.resultFilter;resultPage=1;paint();el('[data-result-filter="'+resultFilter+'"]').focus({preventScroll:true});return;}
      if(b.dataset.resultPage){resultPage=Number(b.dataset.resultPage);paint();el('[aria-current=page]')?.scrollIntoView({block:'nearest'});return;}
    }
    switch(b.dataset.act){
      case 'stop':finish();break;
      case 'next':if(phase==='reveal')nextRound();break;
      case 'retry':if(current)void play();else void prepare();break;
      case 'skip':void grade(false,true);break;
      case 'again':history=[];round=0;restarts=0;current=null;draw=practiceDraw(songs,settings);void prepare();break;
      case 'exit':exit();break;
    }
  };
  return {root,close,start:prepare,active:()=>!['closed','results'].includes(phase)};
}
