import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {QuizLibraryCore} from '../src/quiz-library.js';
import {PlayLinkAudit,auditInventory} from '../src/play-link-audit.js';

const url=(name,region='nae')=>'https://'+region+'dist.animemusicquiz.com/'+name+'.mp3';
const entry=name=>({title:name,artist:'Artist',anime:'Anime',sources:['Google Sheets'],audio:url(name)});

test('scan merges regional URLs across sources and retains distinct uploads and excluded files',async()=>{
  const rows=[{...entry('same'),amqSongId:99},{...entry('mdp2f8')},{...entry('alt')}];
  const play={quizSource:async()=>({rows:[{...entry('same'),audio:url('same','eu')}]}),
    sheetSource:async()=>({recordings:[['same','Artist',1,1,'same.mp3']],records:[[1,'Anime']]}),
    core:{active:async()=>({shards:[1]}),shard:async()=>rows}};
  const all=await auditInventory(play);
  assert.equal(all.length,3);
  assert.deepEqual(all[0].sources,['Published Quizzes','Google Sheets','AMQ+']);
  assert.equal(all[0].amqId,99);
});

test('host scan resumes, validates MPEG frames across mirrors, and clears repaired or removed links',async()=>{
  const sql=new DatabaseSync(':memory:');
  const db={run:(q,...p)=>sql.prepare(q).run(...p),one:(q,...p)=>sql.prepare(q).get(...p),
    tx:f=>{sql.exec('BEGIN');try{const result=f();sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}},
    all:(q,...p)=>sql.prepare(q).all(...p)};
  let now=1000,repaired=false;
  const mp3=new Uint8Array(417*8);
  for(let i=0;i<8;i++)mp3.set([0xff,0xfb,0x90,0],417*i);
  const core=new QuizLibraryCore(db,null,async address=>{
    const u=new URL(address);
    if(u.pathname==='/missing.mp3'&&!repaired || u.hostname.startsWith('naedist'))return new Response(null,{status:404});
    return new Response(u.pathname==='/corrupt.mp3'?'not an MP3':mp3,{headers:{'Content-Type':'audio/mpeg'}});
  },()=>now);
  let audit=new PlayLinkAudit(core);
  await audit.start(async()=>['missing','corrupt','mirror','four','five','six','seven'].map(entry));
  await audit.step();
  const partial=audit.report();
  assert.equal(partial.job.checked,6);
  assert.equal(partial.count,2);
  assert.match(partial.songs[0].reason,/Invalid MPEG audio/);
  audit=new PlayLinkAudit(core);
  await audit.start(()=>assert.fail('running scan must resume'));
  now+=3000;
  await audit.step();
  assert.equal(audit.report().job.completed,now);
  assert.equal(audit.report(1,'missing').count,1);
  repaired=true;
  await audit.recheck('missing.mp3');
  assert.equal(audit.report().count,1);
  await audit.start(async()=>[entry('mirror')]);
  await audit.step();
  assert.equal(audit.report().count,0);
  sql.close();
});

test('a changed audit scope cleans saved failures and queued entries before probing',async()=>{
  const sql=new DatabaseSync(':memory:');
  const db={run:(q,...p)=>sql.prepare(q).run(...p),one:(q,...p)=>sql.prepare(q).get(...p),
    tx:f=>{sql.exec('BEGIN');try{const result=f();sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}},
    all:(q,...p)=>sql.prepare(q).all(...p)};
  const core=new QuizLibraryCore(db,null);
  const checked=[];
  const audit=new PlayLinkAudit(core,async audio=>{checked.push(audio);return false;});
  const oldId='previous';
  const excluded={...entry('excluded'),amqId:99,sources:['AMQ+'],reason:'Previous failure',checkedAt:1};
  const shared={...entry('shared'),amqId:99,sources:['Google Sheets','AMQ+'],reason:'Previous failure',checkedAt:1};
  for(const song of [excluded,shared])db.run('INSERT INTO play_link_failures VALUES(?,?,?)',song.title+'.mp3',JSON.stringify(song),oldId);
  core.set('play-link-scan',{id:oldId,version:'old',running:true,next:0,checked:0,total:2});
  core.set('play-link-batch-0',[excluded,shared]);
  core.set('play-link-batch-1',[excluded]);
  await audit.step();
  assert.deepEqual(checked,[]);

  const play={quizSource:async()=>({rows:[]}),
    sheetSource:async()=>({recordings:[['shared','Artist',1,1,'shared.mp3']],records:[[1,'Anime']]}),
    officialSource:async()=>({reference:()=>({ids:[100],ann:{},exact:{},loose:{}})}),
    core:{active:async()=>({shards:[1]}),shard:async()=>['excluded','shared','official'].map(name=>
      ({...entry(name),amqSongId:name==='official'?100:99}))}};
  await audit.start(()=>auditInventory(play),'current',false);
  assert.equal(audit.report().job.total,2);
  assert.equal(audit.report().count,1);
  assert.deepEqual(audit.report().songs[0].sources,['Google Sheets']);
  assert.equal(audit.report(1,'excluded').count,0);
  assert.equal(audit.report().songs[0].checkedAt,1);
  assert.equal(core.get('play-link-batch-1'),null);
  await audit.start(()=>assert.fail('current scope should be reused'),'current',false);
  await audit.recheck('excluded.mp3');
  assert.deepEqual(checked,[]);
  await audit.step();
  assert.deepEqual(checked,[url('shared'),url('official')]);
  assert.ok(audit.report().songs.every(song=>song.title!=='excluded'));
  sql.close();
});
