import test from 'node:test';
import assert from 'node:assert/strict';
import {filterPracticeSongs,practiceDraw,practiceType,samplePoint,selectedPool} from '../public/quiz-practice-rules.js';
import {practiceSlice,practicePageSize} from '../src/quiz-practice-page.js';

test('combined practice pools deduplicate recordings, preserve aliases and combine column filters',()=>{
  const row={id:'one',title:'Signal',artist:'LiSA',answers:['Show'],type:'OP'};
  const rows=selectedPool(new Map([['singers',[row]],['year',[{...row,answers:['Series'],type:'ED'}]]]));
  assert.equal(rows.length,1);
  assert.equal(filterPracticeSongs(rows,{title:'sig',artist:'lis',anime:'seri',type:'ED'}).length,1);
  assert.equal(filterPracticeSongs(rows,{artist:'else'}).length,0);
  assert.deepEqual(['Opening 1','Ending 2','Insert Song'].map(practiceType),['OP','ED','IN']);
});
test('infinite no-repeat practice shuffles whole cycles and avoids adjacent duplicates',()=>{
  const pool=[1,2,3],draw=practiceDraw(pool,{repeats:false},{index:n=>n-1});
  const rounds=Array.from({length:9},draw);
  for(const i of [0,3,6])assert.equal(new Set(rounds.slice(i,i+3)).size,3);
  assert.notEqual(rounds[2],rounds[3]);assert.notEqual(rounds[5],rounds[6]);
  const repeat=practiceDraw(pool,{repeats:true},{index:()=>0});
  assert.equal(repeat(),repeat());
  assert.equal(samplePoint(10,{sample:'fixed',start:50}),9);
  assert.equal(samplePoint(30,{sample:'random',seconds:10},{unit:()=>.5}),10);
});
test('practice pages reach the full catalogue and media resolves the exact listed row',()=>{
  const rows=Array.from({length:practicePageSize+1},(_,i)=>i);
  const first=practiceSlice(rows,7,{offset:0},i=>i);
  assert.equal(first.more,true);assert.equal(first.rows.length,practicePageSize);
  const end=practiceSlice(rows,7,{offset:practicePageSize},i=>i);
  assert.deepEqual(end.rows,[practicePageSize]);assert.equal(end.more,false);
  assert.deepEqual(practiceSlice(rows,7,{offset:12,single:true},i=>i).rows,[12]);
});
