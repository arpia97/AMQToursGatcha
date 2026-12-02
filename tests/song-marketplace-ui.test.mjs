import test from 'node:test';
import assert from 'node:assert/strict';
import {mountSongMarketplace} from '../public/song-marketplace.js';

test('marketplace renders older listing responses and preserves navigation until exact counts arrive',async()=>{
  const results={addEventListener(){},setAttribute(){},removeAttribute(){}}, toolbar=new EventTarget();
  const root={dataset:{songPanel:'market'},isConnected:true,querySelector:s=>s.includes('toolbar')?toolbar:results};
  const song={listing:1,price:125,title:'Theme',artist:'Singer',anime:[],seller:'seller',sellerName:'Seller'};
  const pages=[], responses=[
    {page:1,hasMore:true,rows:[song]},
    {page:2,hasMore:false,rows:[song]},
    {page:1,hasMore:true,total:21,maxPage:2,rows:[song]},
    {page:1,total:0,maxPage:1,hasMore:false,rows:[]},
  ];
  mountSongMarketplace(root,{me:'buyer',escape:String,api:async path=>{
    pages.push(new URLSearchParams(path.split('?')[1]).get('page'));
    return responses.shift();
  }});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const step=n=>root.onclick({target:{closest:()=>({dataset:{marketStep:String(n)}})}});
  await tick();
  assert.match(results.innerHTML,/Theme/);
  assert.match(results.innerHTML,/data-flag="wishlist" data-listing="1"/);
  assert.match(results.innerHTML,/data-action="songbook-collection" data-listing="1"/);
  assert.doesNotMatch(results.innerHTML,/data-flag="protected"|data-action="music-pick"/);
  assert.doesNotMatch(results.innerHTML,/undefined|NaN|0 listings/);
  assert.match(results.innerHTML,/data-market-step="1" >Next/);
  step(1);await tick();
  assert.match(results.innerHTML,/value="2" required> of 2/);
  assert.match(results.innerHTML,/disabled>Next/);
  step(-1);await tick();
  assert.match(results.innerHTML,/21 listings/);
  assert.match(results.innerHTML,/value="1" required> of 2/);
  step(1);await tick();
  assert.match(results.innerHTML,/0 listings/);
  assert.match(results.innerHTML,/No matching song listings/);
  assert.deepEqual(pages,['1','2','1','2']);
});
