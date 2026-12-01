import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun,judge} from '../public/rhythm/rules.js';
import {rhythmLibrary,rhythmChart} from '../src/rhythm-charts.js';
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
