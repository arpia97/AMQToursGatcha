import test from 'node:test';
import assert from 'node:assert/strict';
import {mountSongPanel} from '../public/song-category.js';
import {mountSongMarketplace} from '../public/song-marketplace.js';

test('marketplace renders older listing responses and preserves navigation until exact counts arrive',async()=>{
  const results={addEventListener(){},setAttribute(){},removeAttribute(){}}, toolbar=new EventTarget();
  const root=Object.assign(new EventTarget(),{dataset:{songPanel:'market'},isConnected:true,querySelector:s=>s.includes('toolbar')?toolbar:results});
  const song={listing:1,price:125,title:'Theme',artist:'Singer',anime:[],seller:'seller',sellerName:'Seller'};
  const pages=[], responses=[
    {page:1,hasMore:true,rows:[song]},
    {page:2,hasMore:false,rows:[{...song,anime:[{types:['IN','OP']},{types:['ED','OP']}]}]},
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
  assert.doesNotMatch(results.innerHTML,/class="song-market-types"/);
  assert.match(results.innerHTML,/data-flag="wishlist" data-listing="1"/);
  assert.match(results.innerHTML,/data-action="songbook-collection" data-listing="1"/);
  assert.doesNotMatch(results.innerHTML,/data-flag="protected"|data-action="music-pick"/);
  assert.doesNotMatch(results.innerHTML,/undefined|NaN|0 listings/);
  assert.match(results.innerHTML,/aria-label="Next page"[^>]*data-market-step="1"/);
  step(1);await tick();
  assert.deepEqual([...results.innerHTML.matchAll(/title="(Opening|Ending|Insert)">([A-Z]+)<\/span>/g)].map(m=>m.slice(1)),[['Opening','OP'],['Ending','ED'],['Insert','IN']]);
  assert.match(results.innerHTML,/aria-current="page" aria-label="Page 2 of 2"/);
  assert.match(results.innerHTML,/aria-label="Next page" disabled/);
  step(-1);await tick();
  assert.match(results.innerHTML,/21 listings/);
  assert.match(results.innerHTML,/aria-current="page" aria-label="Page 1 of 2"/);
  step(1);await tick();
  assert.match(results.innerHTML,/0 listings/);
  assert.match(results.innerHTML,/No matching song listings/);
  assert.deepEqual(pages,['1','2','1','2']);
});

test('rapid page choices use the displayed pager and ignore superseded responses',async()=>{
  const results={addEventListener(){},setAttribute(){},removeAttribute(){}}, toolbar=new EventTarget();
  const root=Object.assign(new EventTarget(),{dataset:{songPanel:'market'},isConnected:true,querySelector:s=>s.includes('toolbar')?toolbar:results});
  const requests=[];
  mountSongMarketplace(root,{me:'rapid',escape:String,api:(path,body,key,{signal})=>new Promise(resolve=>{
    requests.push({page:Number(new URLSearchParams(path.split('?')[1]).get('page')),signal,resolve});
  })});
  const finish=async index=>{
    const {page,resolve}=requests[index];
    resolve({page,total:60,maxPage:3,rows:[{listing:page,title:'Song '+page,artist:'Artist',anime:[],price:200,owners:2,wishes:3}]});
    await new Promise(done=>setImmediate(done));
  };
  await finish(0);
  for(const n of [1,2])root.onclick({target:{closest:()=>({dataset:{marketStep:String(n)}})}});
  assert.deepEqual(requests.map(r=>r.page),[1,2,3]);
  assert.equal(requests[1].signal.aborted,true);
  await finish(2);
  await finish(1);
  assert.match(results.innerHTML,/Song 3/);
  assert.match(results.innerHTML,/Collection \(2\/3\)/);
  assert.doesNotMatch(results.innerHTML,/Song 2/);
});

test('an idle refresh keeps the search and page in owned songs and auction panels',async()=>{
  for(const section of ['sell','collection','favorites','wishlist','user']){
    const input={value:'Theme'},results=new EventTarget();
    const type={value:'ED',dataset:{songFilter:'type'},hasAttribute:name=>name==='data-song-filter'};
    const root=Object.assign(new EventTarget(),{dataset:{songPanel:section,owner:'p'},isConnected:true,
      querySelector:q=>q.includes('input')?input:results,querySelectorAll:()=>[type]});
    const requests=[];
    mountSongPanel(root,{me:'p',escape:String,api:async path=>{requests.push(new URL(path,'https://test.invalid'));return {rows:[],hasMore:true};}});
    root.oninput({target:input});
    root.onclick({target:{closest:()=>({dataset:{page:'1'}})}});
    root.dispatchEvent(new Event('refresh-song-page'));
    assert.deepEqual([...requests.at(-1).searchParams].slice(0,2),[['page','2'],['q','Theme']]);
    await new Promise(r=>setImmediate(r));
    assert.match(results.innerHTML,/Page 2/);
    if(['collection','favorites','wishlist'].includes(section)){
      assert.equal(requests.at(-1).searchParams.get('type'),'ED');
      type.value='IN';
      root.onchange({target:type});
      assert.equal(requests.at(-1).searchParams.get('type'),'IN');
      assert.equal(requests.at(-1).searchParams.get('page'),'1');
    }
  }
});
