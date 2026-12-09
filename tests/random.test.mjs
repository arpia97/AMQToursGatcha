import test from 'node:test';
import assert from 'node:assert/strict';
import {createRandomSource,randomIndex} from '../public/random.js';
import {randomInt} from '../src/engine.js';

test('single and buffered draws reject the uneven tail before converting to an index',t=>{
  const words=[0xffffffff,0xfffffffe,34,0xffffffff,0xfffffffe];
  t.mock.method(crypto,'getRandomValues',array=>{
    for(let i=0;i<array.length;i++)array[i]=words.shift()??0;
    return array;
  });
  assert.equal(randomInt(3),2);
  assert.equal(randomIndex(1),0);
  const source=createRandomSource();
  assert.equal(source.index(3),1);
  assert.equal(source.index(3),2);
  assert.throws(()=>source.index(0),RangeError);
});
