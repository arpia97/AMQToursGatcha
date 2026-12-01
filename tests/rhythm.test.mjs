import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun,judge} from '../public/rhythm/rules.js';
import {rhythmLibrary,rhythmChart} from '../src/rhythm-charts.js';
import {DatabaseSync} from 'node:sqlite';
import {Engine} from '../src/engine.js';
import {RhythmLeaderboard} from '../src/rhythm-leaderboard.js';
import {playRuntimeFixture} from './play-runtime-fixture.mjs';

test('both imported charts support full combos and handle missed long notes',()=>{
  const [song]=rhythmLibrary();
  assert.deepEqual(song.charts.map(c=>c.count),[159,319]);
  for(const c of song.charts){
    const chart=rhythmChart(song.id,c.difficulty);
    const run=createRun(chart);
    assert.ok(chart.notes.some(n=>n.length===3));
    for(const [lane,start] of chart.notes)run.press(lane,start);
    run.advance(1000000);
    assert.equal(run.score,1000000);
    assert.equal(run.best,c.count);
    const missed=createRun(chart);
    missed.advance(1000000);
    assert.equal(missed.counts[5],c.count);
    assert.equal(missed.score,0);
  }
  const earlyRelease=createRun({notes:[[0,1000,1800]]});
  earlyRelease.press(0,1000);earlyRelease.release(0,1200);
  assert.equal(earlyRelease.counts[5],1);
});

test('hit windows are symmetric and forgiving at their boundaries',()=>{
  for(const [grade,edge] of [30,60,95,130,175].entries()){
    for(const sign of [-1,1]){
      assert.equal(judge(sign*edge),grade);
      assert.equal(judge(sign*(edge+1)),grade+1);
    }
  }
});

test('a held note keeps the head grade, except for an early release',()=>{
  for(const [duration,release,expected] of [[1000,850,1],[1000,849,5],[1000,1250,1],[120,90,1],[120,89,5]]){
    const run=createRun({notes:[[0,1000,1000+duration]]});
    run.press(0,1040);
    run.release(0,1000+release);
    run.advance(3000);
    assert.equal(run.completed,1);
    assert.equal(run.counts[expected],1);
    assert.equal(run.last.time,expected===5?1000+release:1040);
  }
});

test('chart boards replay completed runs, keep best results and isolate difficulties and accounts',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  let now=1000000;
  const e=new Engine((sql,...args)=>db.prepare(sql).all(...args),fn=>{
    db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(err){db.exec('ROLLBACK');throw err;}
  },()=>now);
  e.host('players',{players:[{id:'p',name:'Host One'},{id:'q',name:'Host Two'}]});
  const board=new RhythmLeaderboard(e),song='fuyu-biyori',notes=rhythmChart(song,'easy').notes;
  const events=notes.flatMap(([lane,start,end])=>[[start,lane],[end??start+1,lane+4]]).sort((a,b)=>a[0]-b[0]||b[1]-a[1]);
  const endTime=100000;
  const stateless={id:crypto.randomUUID(),started:now,song,difficulty:'hard'};
  const {id}=board.begin('p',song,'easy');
  assert.throws(()=>board.finish('q',{id,events,endTime}),/expired/);
  assert.throws(()=>board.finish('p',{id,events,endTime}),/completion time/);
  now+=endTime;
  assert.throws(()=>board.finish('p',{id,events:[],endTime:500}),/Finish the chart/);
  const perfect=board.finish('p',{id,events,endTime});
  assert.equal(perfect.mine.score,1000000);assert.equal(perfect.mine.combo,notes.length);
  assert.deepEqual(board.finish('p',{id,events:[],endTime}),perfect);
  const repeat=board.begin('p',song,'easy'),other=board.begin('q',song,'easy');
  now+=endTime;
  assert.deepEqual(board.finish('p',{...repeat,events:[],endTime}),perfect);
  assert.deepEqual(board.finish('q',{...other,events,endTime}).rows.map(r=>r.rank),[1,1]);
  assert.deepEqual(board.read('p',song,'hard'),{rows:[],mine:null});
  const ticketResult={id:stateless.id,events:[],endTime};
  assert.equal(board.finish('q',ticketResult,stateless).mine.score,0);
  assert.equal(board.finish('q',ticketResult,stateless).rows.length,1);
  assert.equal(board.read('p',song,'hard').mine,null);
  assert.throws(()=>board.begin('q','missing','easy'),/Chart not found/);
  // The owner should still see their rank below the visible top twenty.
  const contestants=Array.from({length:21},(_,i)=>({id:'r'+i,name:'Ranked '+i}));
  e.host('players',{players:contestants});
  for(const {id} of contestants)e.run('INSERT INTO rhythm_bests VALUES(?,?,?,?,?)',song,'hard',id,500000,50);
  e.run('INSERT INTO rhythm_bests VALUES(?,?,?,?,?)',song,'hard','p',500000,49);
  const outside=board.read('p',song,'hard');
  assert.equal(outside.rows.length,20);
  assert.equal(outside.mine.rank,22);
  assert.equal(outside.rows.at(-1).rank,1);
});

test('only hosts can retrieve the library or the chart notes',async t=>{
  const mf=await playRuntimeFixture();t.after(()=>mf.dispose());
  const base='https://local.test/api/';
  const {cookie}=await (await mf.dispatchFetch(base+'__test-session?id=43')).json();
  const {charts}=rhythmLibrary()[0];
  const headers={Authorization:'Bearer local-only-test-host-token-123456789'};
  for(const query of ['',...charts.map(c=>'?song=fuyu-biyori&difficulty='+encodeURIComponent(c.difficulty))]){
    const url=base+'host/rhythm'+query;
    assert.equal((await mf.dispatchFetch(url)).status,401);
    assert.equal((await mf.dispatchFetch(url,{headers:{Cookie:cookie}})).status,401);
    const response=await mf.dispatchFetch(url,{headers});
    assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control'),/no-store/);
    const data=await response.json();
    assert.ok(query?data.notes.length>=159:data.songs[0].charts.length===2);
  }
  assert.equal((await mf.dispatchFetch(base+'host/rhythm?song=other&difficulty=unknown',{headers})).status,404);
});
