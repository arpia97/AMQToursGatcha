import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PlayLibrary} from '../src/play-library.js';
import {Engine} from '../src/engine.js';
import {songTypePools,drawSongType} from '../src/song-type-quiz.js';
import {yearQuizMove} from '../src/year-quiz.js';
import {yearDirectory} from '../public/quiz-year-ui.js';

test('decades from the 1960s onward remain available and empty earlier decades are hidden',()=>{
  const html=yearDirectory([{year:2025,id:'year-2025'}],1920);
  for(let decade=1960;decade<=Math.floor(new Date().getUTCFullYear()/10)*10;decade+=10)
    assert.ok(html.includes('data-year-decade="'+decade+'"'));
  assert.doesNotMatch(html,/data-year-decade="19[2-5]0"/);
  assert.match(html,/aria-pressed="true" data-year-decade="20\d0"/);
  assert.doesNotMatch(html,/data-quiz-open="year-1924"/);
});

const audio=name=>'https://naedist.animemusicquiz.com/'+name+'.mp3';
const plusClips=groups=>groups.map(ids=>ids.filter(id=>id>0).map(id=>({id,audio:audio(id),source:'amq'})));

test('global difficulty halves partition shared recordings before filtering by type',()=>{
  const groups=[[1,2],[3],[4],[5],[6],[7,8]];
  const songs={1:['OP',null,false,false,0],2:['ED',null,false,false,0],
    3:['IN',null,false,false,40],4:['ED',null,false,false,40],5:['ED',null,false,false,99],
    6:['ED',null,false,false,null],7:['IN',null,false,false,100],8:['IN',null,false,false,100]};
  const pools=songTypePools({groups,typeQuizClips:plusClips(groups),extras:new Map(),ngmcRows:[]},{songs});
  assert.deepEqual(pools.get('song-type-ed-hard').map(r=>r.group),[0,2]);
  assert.deepEqual(pools.get('song-type-ed-easy').map(r=>r.group),[3]);
  assert.deepEqual(pools.get('song-type-ed-all').map(r=>r.group),[0,2,3,4]);
  assert.deepEqual(pools.get('song-type-in-all').map(r=>r.group),[1,5]);
  const candidates=Array.from({length:150},(_,i)=>({group:i,shows:[i]}));
  assert.equal(new Set(drawSongType(candidates)).size,100);
  assert.deepEqual(drawSongType([{group:7,shows:[1]}]),[7]);
});

test('Chanting draws 100 distinct playable recordings across types using official occurrence categories',()=>{
  const groups=[],songs={};
  for(let id=1;id<=99;id++){
    groups.push([id]);
    songs[id]=[['OP','ED','IN'][id%3],'Chanting',false,false,null];
  }
  groups.push([101],[102],[103]);
  songs[101]=['IN','Chanting',false,true,null];
  songs[102]=['IN','Standard',false,false,null];
  const data={groups,get typeQuizClips(){return plusClips(groups);},extras:new Map(),ngmcRows:[]};
  const pool=()=>songTypePools(data,{songs}).get('song-type-in-chanting');
  assert.deepEqual(pool(),[]);
  data.extras.set(-1,{sourceIds:{annSongIds:[102,104]}});
  songs[104]=['OP','Chanting',false,false,null];
  groups.push([-1,104]);
  const entries=pool();
  assert.equal(entries.at(-1).audio,audio(104));
  assert.deepEqual(new Set(entries.map(x=>x.type)),new Set(['OP','ED','IN']));
  assert.equal(entries.length,100);
  const picks=drawSongType(entries);
  assert.equal(new Set(picks).size,100);
  assert.ok(picks.every(g=>g<99||g===102));
});

test('Song Type delivers the matching cut from merged uploads, Sheets and AMQ+ to the run',async()=>{
  const names=['Shared anime'];
  const plus=(id,type,file)=>({annSongId:id,amqSongId:900001,annId:10,type,audio:audio(file),
    title:'Shared song',artist:'Singer',titles:names});
  const rows=[plus(900001,'Opening 1','opening'),plus(900002,'Ending 1','ending'),plus(900003,'Insert Song','insert')];
  const meta={songs:{900001:['OP','Standard'],900002:['ED','Standard'],900003:['IN','Chanting']}};
  const asset=req=>req.url.endsWith('studio-metadata.json')?meta:req.url.endsWith('artist-names.json')?[]:{names:[],songs:{},rules:{}};
  const core={active:async()=>({version:'base',shards:[0]}),shard:async()=>rows,assets:{fetch:async req=>Response.json(asset(req))}};
  const sheet={version:'sheet',records:[[1,...names]],keys:{'a:900001':0},recordings:[['Shared song','Singer',10,'ED','sheet-ed.mp3']]};
  const quiz=(type,file)=>({title:'Shared song',artist:'Singer',type,audio:audio(file),answers:names,sourceIds:{amqSongIds:[900001]}});
  const uploads=[quiz('IN','quiz-in'),quiz('OP','quiz-op'),quiz('ED','opening')];
  const library=new PlayLibrary(core,undefined,async()=>({version:'quiz',rows:uploads}),()=>sheet);
  library.verifiedSource=async url=>url;
  const draw=async id=>(await library.songTypeQuiz('song-type-'+id+'-all')).songs[0];
  assert.equal((await draw('in')).audio,audio('quiz-in'));
  assert.equal((await draw('op')).audio,audio('quiz-op'));
  assert.equal((await draw('ed')).audio,audio('sheet-ed'));
  const data=await library.load();
  assert.equal(data.sources[0],audio('quiz-in'));
  assert.deepEqual((await draw('ed')).answers,names);
  const checked=[];
  library.verifiedSource=async url=>{checked.push(url);return url===audio('sheet-ed')?null:url;};
  assert.equal((await draw('ed')).audio,audio('ending'));
  assert.deepEqual(checked,[audio('sheet-ed'),audio('ending')]);
  const onlyOpening={...data,typeQuizClips:[data.typeQuizClips[0].filter(clip=>clip.audio===audio('opening'))]};
  assert.deepEqual(songTypePools(onlyOpening,meta).get('song-type-ed-all'),[]);
  assert.deepEqual(songTypePools(onlyOpening,meta).get('song-type-in-all'),[]);
  const many={...data,groups:Array.from({length:100},()=>data.groups[0]),typeQuizClips:Array(100).fill(data.typeQuizClips[0])};
  const chants=songTypePools(many,meta).get('song-type-in-chanting');
  assert.equal(chants.length,100);
  assert.ok(chants.every(entry=>entry.type==='IN'&&entry.audio===audio('insert')));
});

test('song type draws prefer distinct shows across shared IDs and titles and fill sparse pools',()=>{
  const candidates=Array.from({length:100},(_,i)=>({group:i,shows:[i,'anime '+i]}));
  const shared={group:100,shows:[1,'anime 0']};
  const pick=drawSongType([candidates[0],shared,...candidates.slice(1)],()=>0);
  assert.equal(new Set(pick).size,100);
  assert.ok(!pick.includes(100));
  assert.deepEqual(drawSongType([candidates[0],shared],()=>0),[0,100]);
});

test('song type attempts pay improvements once per variant and boards rank tied scores by time',async()=>{
  const db=new DatabaseSync(':memory:');
  const e=new Engine((sql,...args)=>db.prepare(sql).all(...args),fn=>{
    db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(err){db.exec('ROLLBACK');throw err;}
  });
  e.host('players',{players:[{id:'a',name:'Alpha'},{id:'b',name:'Beta'}]});
  let now=Date.now();e.now=()=>now;
  const songs=Array.from({length:100},(_,i)=>({title:'Track '+i,type:'ED',audio:'test'+i,answers:['Anime']}));
  async function complete(player,id,score,ms){
    const move=(path,body={},key=crypto.randomUUID())=>yearQuizMove(e,player,path,id,{quiz:id,...body},key,async()=>({songs}),()=>{});
    const start=await move('quiz-start');
    assert.equal(start.run.songCount,100);
    assert.deepEqual(start.run.audioWindow,songs.slice(0,6).map(s=>s.audio));
    let next;
    for(let index=0;index<100;index++){
      const ref={run:start.run.id,index};
      await move('quiz-ready',ref);now+=ms;
      const reveal=await move('quiz-answer',{...ref,answer:index<score?'Anime':'Other'});
      assert.equal(reveal.run.progressDetails,undefined);
      if(index===4){
        const resume=await move('quiz-run');
        assert.equal(resume.run.progressDetails.length,5);
        assert.deepEqual(resume.run.audioWindow,songs.slice(4,10).map(s=>s.audio));
      }
      const key=crypto.randomUUID();
      next=await move('quiz-next',ref,key);
      if(index===98)assert.deepEqual(next.run.audioWindow,[songs[99].audio]);
      if(index===99)assert.deepEqual(await move('quiz-next',ref,key),next);
    }
    return next.run.reward.total;
  }
  const id='song-type-in-chanting';
  const balance=e.player('a').balance;
  assert.equal(await complete('a',id,80,3100),4000);
  assert.equal(e.player('a').balance,balance+4000);
  assert.equal(await complete('a',id,100,3100),1000);
  assert.equal(await complete('a',id,100,2900),0);
  assert.equal(e.player('a').balance,balance+5000);
  assert.equal(await complete('b',id,100,2500),5000);
  assert.deepEqual(e.quiz.leaderboard(id).rows.map(p=>p.id),['b','a']);
  assert.equal(e.quiz.leaderboard('song-type-ed-easy').total,0);
  assert.equal(await complete('a','song-type-ed-easy',1,3100),50);
  db.close();
});


for(const [id,count,credits] of [['year-2025',30,30],['song-type-ed-hard',100,50]]){
  test(id+' saves a stopped result once, recaps only played songs and can restart in Sudden Death',async()=>{
    const db=new DatabaseSync(':memory:');
    const e=new Engine((sql,...args)=>db.prepare(sql).all(...args),fn=>{
      db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(err){db.exec('ROLLBACK');throw err;}
    });
    e.host('players',{players:[{id:'a',name:'Alpha'}]});
    let now=Date.UTC(2026,10,29),draws=0;
    e.now=()=>now;
    const draw=()=>({songs:Array.from({length:count},(_,i)=>({title:'Song '+i,type:'ED',
      artist:'Singer',audio:'audio'+i,answers:['Anime '+i]}))});
    const move=(path,body={},key=crypto.randomUUID())=>yearQuizMove(e,'a',path,id,{quiz:id,...body},key,()=>{draws++;return draw();},()=>{});
    const balance=e.player('a').balance;
    const start=await move('quiz-start',{suddenDeath:true});
    assert.equal(start.run.suddenDeath,true);
    let ref={run:start.run.id,index:0};
    await move('quiz-ready',ref);now+=3000;
    await move('quiz-answer',{...ref,answer:'Anime 0'});
    await move('quiz-next',ref);ref.index++;await move('quiz-ready',ref);now+=500;
    const stopped=await move('quiz-stop',ref,'stop-on-second');
    assert.equal(stopped.run.score,1);
    assert.equal(stopped.run.stoppedEarly,true);
    assert.deepEqual(stopped.run.history.map(t=>[t.title,t.correct,t.skipped]),[['Song 0',true,false],['Song 1',false,true]]);
    assert.equal(stopped.me.balance,balance+credits);
    assert.deepEqual(await move('quiz-stop',ref,'stop-on-second'),stopped);
    assert.deepEqual((await move('quiz-run')).run,stopped.run);
    if(id.startsWith('song-type'))assert.equal(e.quiz.leaderboard(id).rows[0].durationMs,null);

    const next=await move('quiz-start',{suddenDeath:true});ref={run:next.run.id,index:0};
    const missed=await move('quiz-answer',{...ref,skip:true});
    assert.equal(missed.run.correct,false);
    const restart=await move('quiz-restart',{...ref,suddenDeath:true});
    assert.notEqual(restart.run.id,next.run.id);
    assert.equal(draws,3);
    ref={run:restart.run.id,index:0};
    assert.equal((await move('quiz-ready',ref)).run.startsAt,now);
    const ready=await move('quiz-start');
    assert.equal(ready.run.id,ref.run);
    await move('quiz-stop',ref);
    const fresh=await move('quiz-start');
    const freshRef={run:fresh.run.id,index:0};
    assert.ok((await move('quiz-ready',freshRef)).run.startsAt>now);
    const beforeAudio=await move('quiz-stop',freshRef);
    assert.deepEqual(beforeAudio.run.history,[]);
    assert.equal(beforeAudio.run.reward.best,1);
    assert.equal(beforeAudio.me.balance,balance+credits);
    if(id.startsWith('song-type')){
      const full=await move('quiz-start');
      for(let index=0;index<count;index++){
        ref={run:full.run.id,index};await move('quiz-ready',ref);now+=3000;
        await move('quiz-answer',{...ref,answer:index===0?'Anime 0':'miss'});
        await move('quiz-next',ref);
      }
      assert.ok(e.quiz.leaderboard(id).rows[0].durationMs>0);
      assert.equal(e.player('a').balance,balance+credits);
    }
    db.close();
  });
}
