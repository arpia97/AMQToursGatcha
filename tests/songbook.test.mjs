import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Engine} from '../src/engine.js';
import {backfillAnimeTitles,decorateProgress,settleAnimeTitles} from '../src/anime-completion.js';
import {songCollectionButton,songMarkers} from '../public/song-tiles.js';
import {songListingRequest} from '../public/song-listing-form.js';
import {animeTile} from '../public/anime-completion-ui.js';
import {SongbookCatalog} from '../src/songbook-catalog.js';
import {songListingPage} from '../src/song-market.js';
import {songbookRequest,songMarketPage,profileSongPage,addSongToBook} from '../src/songbook.js';
import {musicAnimeTitle,musicSongTitle} from '../public/music-titles.js';
import {songAnimeNames} from '../src/songbook-identities.js';
import {musicAction,musicRead} from '../src/music.js';
import {SONG_PACK_PRICE,SONG_EXCHANGE_COST} from '../public/song-pack-rules.js';
import {FLASH_SONG_COUNT,FLASH_SONG_PRICE,FLASH_SHOP_MS} from '../public/community-market-rules.js';
import {inboxPage,saveNoticePreferences} from '../src/inbox.js';
import {marketNoticeHref} from '../public/market-notice-link.js';

test('Music uses verified language labels for shows and recordings independently',()=>{
  const [show]=songAnimeNames([{mal:80,name:'Mobile Suit Gundam',types:['OP']}]);
  assert.equal(musicAnimeTitle(show,'english'),'Mobile Suit Gundam');
  assert.equal(musicAnimeTitle(show,'romaji'),'Kidou Senshi Gundam');
  const song={title:'Original recording',titleEnglish:'English track',titleRomaji:'Romaji track',anime:[show]};
  assert.equal(musicSongTitle(song,'english'),'English track');
  assert.equal(musicSongTitle(song,'romaji'),'Romaji track');
  assert.equal(musicSongTitle({title:song.title,anime:[show]},'english'),song.title);
});
function fixture(){
  const db=new DatabaseSync(':memory:');
  const e=new Engine((sql,...params)=>db.prepare(sql).all(...params),fn=>{
    db.exec('BEGIN');
    try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}
  });
  e.host('players',{players:[{id:'p',name:'Player'}]});
  e.run("UPDATE players SET balance=2000 WHERE id='p'");
  for(const [mal,key] of [[22,'alpha'],[33,'beta']])
    e.run("INSERT INTO character_appearances VALUES(?,?,?,?,?,?,?)",'card'+mal,key,key,'',mal,'main',1);
  const audio=n=>'https://naedist.animemusicquiz.com/'+n+'.mp3';
  const data={version:'one',linkedAnime:new Map([[2,{myanimelist:22}],[3,{myanimelist:33}]]),
    animeLabels:new Map([[2,'Alpha'],[3,'Beta']]),preferred:[
      {amqTitle:'Theme',amqArtist:'Singer',amqId:111,titles:['Alpha']},
      {amqTitle:'Insert',amqArtist:'Singer',amqId:222,titles:['Alpha']}],
    ngmcRows:[{annId:2,amqSongId:1,type:'OP1'},{annId:3,amqSongId:1,type:'ED'},{annId:2,amqSongId:2,type:'IN'}],
    sources:[audio(1),audio(2)],alternates:[[],[]],groups:[[15,16],[17]]};
  const catalog=new SongbookCatalog(data);
  const library=async req=>catalog.request(req,()=>0);
  const call=(path,body=null,key=null,source=library)=>songbookRequest(e,'p',path.split('?')[0],new URL('https://local/'+path),!!body,body,key,source,()=>{});
  return {e,call,data};
}
test('unprotect and list is atomic for each venue and preserves other song flags',async()=>{
  for(const venue of ['shop','auction','trade']){
    const {e,call}=fixture();
    const id=(await call('songbook-pack',{},'pack')).pulls[0].id;
    await call('songbook-flag',{id,flag:'protected',enabled:true},'protect');
    await call('songbook-flag',{id,flag:'favorite',enabled:true},'favorite');
    const action=venue==='trade'?'trade-list':'list-card';
    const body={venue,song:id,price:125};
    const flags=()=>e.one('SELECT protected,favorite FROM songbook_flags WHERE player=? AND owned=?','p',id);
    const list=(args, key=crypto.randomUUID())=>e.mutate('p:'+action,key,args,()=>e.action('p',action,args));
    assert.throws(()=>list(body),/Unprotect/);
    if(venue!=='trade'){
      assert.throws(()=>list({...body,price:0,unprotect:true}));
      assert.equal(flags().protected,1);
      assert.equal(e.one('SELECT count(*) AS n FROM song_listed').n,0);
    }
    const reviewed={...body,unprotect:true};
    const receipt=list(reviewed,'confirm');
    assert.deepEqual(list(reviewed,'confirm'),receipt);
    assert.equal(flags().protected,0);
    assert.equal(flags().favorite,1);
    assert.equal(e.one('SELECT count(*) AS n FROM song_listed').n,1);
    assert.equal(e.profile('p').completion.character.owned,0);
  }
});

test('Flash Shop song stock is shared, distinct, expiry-bound and safe to buy once',async()=>{
  const {e,call,data}=fixture();
  const catalogue=new SongbookCatalog(data);
  const start=Date.UTC(2026,11,9,0);
  let now=start;
  e.now=()=>now;
  e.run("UPDATE settings SET value=? WHERE key='community_reform_at'",start);
  e.run("INSERT OR REPLACE INTO settings VALUES('flash_shop_cycle_anchor',?)",start);
  e.host('players',{players:[{id:'q',name:'Buyer'},{id:'r',name:'Other'}]});
  e.wallet('r',300,'Fixture');
  await call('songbook-pack',{},'owned');
  let lookups=0;
  const library=async query=>{lookups++;return catalogue.request(query,()=>0);};
  const [owner,guest]=await Promise.all([e.flashSongs.read('p',library),e.flashSongs.read(null,library)]);
  assert.equal(lookups,1);
  assert.equal(guest.open,true);
  assert.deepEqual(guest.rows.map(song=>song.id),owner.rows.map(song=>song.id));
  assert.deepEqual(guest.rows.map(song=>song.title).sort(),['Insert','Theme']);
  assert.ok(guest.rows.every(song=>song.price===FLASH_SONG_PRICE&&!song.audio&&!song.aliases));
  assert.equal(owner.rows.find(song=>song.title==='Theme').owned,true);
  const buy=(player,slot,key=crypto.randomUUID())=>e.mutate(player+':flash-songs',key,{slot},()=>e.flashSongs.buy(player,slot));
  const theme=owner.rows.find(song=>song.title==='Theme');
  const insert=owner.rows.find(song=>song.title==='Insert');
  assert.throws(()=>buy('p',theme.id),/already own/);
  assert.throws(()=>buy('q',insert.id),/credits/);
  assert.equal((await e.flashSongs.read(null,library)).rows.find(song=>song.id===insert.id).sold,false);
  const before=e.player('p').balance;
  assert.deepEqual(buy('p',insert.id,'receipt'),buy('p',insert.id,'receipt'));
  assert.equal(e.player('p').balance,before-FLASH_SONG_PRICE);
  assert.throws(()=>buy('r',insert.id),/sold out/);
  assert.equal((await e.flashSongs.read('r',library)).rows.find(song=>song.id===insert.id).sold,true);
  assert.equal((await call('songbook?owned=1')).rows[0].title,'Insert');
  assert.equal(lookups,1);
  now=start+FLASH_SHOP_MS;
  assert.deepEqual(await e.flashSongs.read('r',library),{open:false,rows:[]});
  assert.throws(()=>buy('r',theme.id),/closed/);
  now=start+2*FLASH_SHOP_MS;
  const next=await e.flashSongs.read('r',library);
  assert.equal(lookups,2);
  assert.ok(next.rows.every(song=>song.id>Math.max(theme.id,insert.id)&&!song.sold));
  assert.throws(()=>buy('r',theme.id),/sold out/);
});

test('Flash Shop notifies song wishlists at opening, once per song and respecting preferences',async()=>{
  const {e,data}=fixture();
  const catalogue=new SongbookCatalog(data);
  const start=Date.UTC(2026,11,9,0);
  let now=start;
  e.now=()=>now;
  e.run("UPDATE settings SET value=? WHERE key='community_reform_at'",start);
  e.run("INSERT OR REPLACE INTO settings VALUES('flash_shop_cycle_anchor',?)",start);
  e.host('players',{players:[{id:'q',name:'Opted out'},{id:'r',name:'No wishlist match'}]});
  saveNoticePreferences(e,'q',{'wish-shop':false});
  const library=async query=>catalogue.request(query,()=>0);
  const theme=(await library({action:'flash',count:2})).songs.find(song=>song.title==='Theme');
  assert.ok(theme.aliases.length>1);
  for(const player of ['p','q']){
    for(const alias of theme.aliases)e.run('INSERT INTO songbook_wishlist VALUES(?,?)',player,alias);
  }
  e.run("INSERT INTO songbook_wishlist VALUES('r','amq:987654321')");
  const wishes=player=>inboxPage(e,player,new URLSearchParams('group=wishlist&unread=1')).items;
  await Promise.all([e.flashSongs.prepare(library),e.flashSongs.prepare(library)]);
  assert.equal(wishes('p').length,1);
  assert.equal(wishes('q').length,0);
  assert.equal(wishes('r').length,0);
  const [notice]=wishes('p');
  assert.equal(notice.kind,'wish-shop');
  assert.equal(notice.credits,FLASH_SONG_PRICE);
  assert.equal(notice.metadata.songName,'Theme');
  assert.equal(notice.metadata.songMal,22);
  assert.equal(marketNoticeHref(notice,null,route=>'/gacha/'+route),'/gacha/shop?section=buy&kind=song');
  await e.flashSongs.read('p',library);
  await e.flashSongs.prepare(library);
  assert.equal(wishes('p').length,1);
  now+=2*FLASH_SHOP_MS;
  await e.flashSongs.prepare(library);
  assert.equal(wishes('p').length,2);
});

test('Flash Shop expands an active six-song rotation without repeating or replacing a sold song',async()=>{
  const {e,data}=fixture();
  const start=Date.UTC(2026,11,9,0);
  e.now=()=>start;
  e.run("UPDATE settings SET value=? WHERE key='community_reform_at'",start);
  e.run("INSERT OR REPLACE INTO settings VALUES('flash_shop_cycle_anchor',?)",start);
  for(let i=2;i<14;i++){
    data.preferred.push({amqTitle:'Extra Track '+i,amqArtist:'Singer',amqId:900000+i,titles:['Alpha']});
    data.sources.push('https://naedist.animemusicquiz.com/flash-'+i+'.mp3');
    data.alternates.push([]);
    data.groups.push([900000+i]);
    data.ngmcRows.push({annId:2,amqSongId:i+1,type:'OP'});
  }
  const catalogue=new SongbookCatalog(data);
  const {songs}=catalogue.request({action:'flash',count:6},()=>0);
  songs.forEach((song,i)=>e.run('INSERT INTO flash_song_stock(starts,ends,price,recording,buyer) VALUES(?,?,?,?,?)',
    start,start+FLASH_SHOP_MS,FLASH_SONG_PRICE,JSON.stringify(song),i===0?'p':null));
  let requests=0;
  const library=async query=>{
    requests++;
    assert.equal(query.count,4);
    return catalogue.request(query,()=>0);
  };
  const [first,other]=await Promise.all([e.flashSongs.read('p',library),e.flashSongs.read(null,library)]);
  assert.equal(requests,1);
  assert.equal(first.rows.length,FLASH_SONG_COUNT);
  assert.equal(FLASH_SONG_COUNT,10);
  assert.deepEqual(first.rows,other.rows);
  assert.equal(new Set(first.rows.map(s=>s.title)).size,10);
  assert.deepEqual(first.rows.slice(0,6).map(s=>s.title),songs.map(s=>s.title));
  assert.equal(first.rows[0].sold,true);
  assert.deepEqual(first.rows, (await e.flashSongs.read('p',library)).rows);
  assert.equal(requests,1);
});

test('a listed song can be offered on, withdrawn and traded for a card and credits',async()=>{
  const {e,call}=fixture();
  e.host('players',{players:[{id:'q',name:'Buyer'}]});
  e.host('catalog',{cards:[{id:'community-barter',name:'Offered card',kind:'character',fixedRarity:'S'}]});
  e.addCard('q','community-barter');e.wallet('q',100,'Fixture');
  const id=(await call('songbook-pack',{},'pack')).pulls[0].id;
  const act=(player,action,body)=>e.mutate(player+':'+action,crypto.randomUUID(),body,()=>e.action(player,action,body));
  await call('songbook-flag',{id,flag:'protected',enabled:true},'on');
  assert.throws(()=>act('p','trade-list',{song:id}),/Unprotect/);
  await call('songbook-flag',{id,flag:'protected',enabled:false},'off');
  let {listing}=act('p','trade-list',{song:id});
  assert.throws(()=>act('p','list-card',{song:id,venue:'shop',price:10}),/already listed/);
  act('p','trade-cancel',{listing});
  ({listing}=act('p','trade-list',{song:id}));
  const trades=e.economy.trades;
  assert.equal(trades.page('q',{kind:'song',query:'Singer'}).items[0].song.title,'Theme');
  assert.deepEqual(trades.page('p',{kind:'song'}).items,[]);
  const copied=e.one("INSERT INTO songbook_owned(player,recording,acquired) SELECT 'q',recording,0 FROM songbook_owned WHERE id=? RETURNING id",id).id;
  e.run("INSERT INTO songbook_alias SELECT 'q',alias,? FROM songbook_alias WHERE player='p' AND owned=?",copied,id);
  assert.deepEqual(trades.page('q',{kind:'song'}).items,[]);
  assert.equal(trades.page('p',{kind:'song',view:'listings'}).items[0].id,listing);
  e.run("DELETE FROM songbook_alias WHERE player='q' AND owned=?",copied);
  e.run("DELETE FROM songbook_owned WHERE id=?",copied);
  assert.equal(trades.page('q',{kind:'both'}).items.length,0);
  act('q','trade-offer',{listing,card:'community-barter',variant:'card',expectedLevel:1,credits:20});
  const {id:offer}=trades.page('p',{kind:'song',view:'listings'}).items[0].offers[0];
  const before=e.player('p').balance;
  act('p','trade-accept',{offer});
  assert.equal(e.player('p').balance,before+20);
  assert.equal(e.one('SELECT player FROM songbook_owned WHERE id=?',id).player,'q');
  assert.equal(e.one('SELECT copies FROM inventory WHERE player=? AND card=?','p','community-barter').copies,1);
  assert.equal(e.one('SELECT count(*) n FROM song_listed').n,0);
  assert.deepEqual(trades.recent('p')[0].givenCards,['Theme']);
});
test('songs on both sides of an offer stay locked or transfer together with credits and cards',async()=>{
  const {e,call}=fixture();
  e.host('players',{players:[{id:'q',name:'Buyer'}]});
  e.wallet('q',100,'Fixture');
  e.host('catalog',{cards:[{id:'community-offer',name:'Barter',kind:'character',fixedRarity:'S'}]});
  e.addCard('q','community-offer');
  const listed=(await call('songbook-pack',{},'pack')).pulls[0].id;
  const addRecording=(owner,title)=>{
    e.run('INSERT INTO songbook_owned(player,recording,acquired) VALUES(?,?,?)',owner,JSON.stringify({title,artist:'Singer',anime:[]}),1);
    const id=e.one('SELECT last_insert_rowid() id').id;
    e.run('INSERT INTO songbook_alias(player,alias,owned) VALUES(?,?,?)',owner,title,id);
    return id;
  };
  const offered=addRecording('q','Second recording');
  const act=(player,action,body)=>e.mutate(player+':'+action,crypto.randomUUID(),body,()=>e.action(player,action,body));
  const {listing}=act('p','trade-list',{song:listed});
  const body={listing,cards:[{song:offered},{card:'community-offer',variant:'card',expectedLevel:1}],credits:25};
  assert.throws(()=>act('q','trade-offer',{...body,cards:[{song:offered},{song:offered}]}),/already listed/);
  assert.equal(e.player('q').balance,100);
  const send=()=>{
    act('q','trade-offer',body);
    assert.equal(e.profile('q').completion.character.owned,1);
    const offer=e.economy.trades.page('p',{kind:'song',view:'listings'}).items[0].offers[0];
    assert.equal(offer.cards[0].song.title,'Second recording');
    return offer.id;
  };
  for(const [actor,decision] of [['q','trade-withdraw'],['p','trade-decline']]){
    const offer=send();
    assert.throws(()=>act('q','trade-list',{song:offered}),/already listed/);
    act(actor,decision,{offer});
    assert.equal(e.player('q').balance,100);
    assert.equal(e.one('SELECT COUNT(*) n FROM song_listed WHERE owned=?',offered).n,0);
  }
  const offer=send();
  const duplicate=addRecording('p','Second recording');
  assert.throws(()=>act('p','trade-accept',{offer}),/already own/);
  assert.equal(e.one('SELECT count(*) n FROM song_listed').n,2);
  assert.equal(e.one('SELECT status FROM trade_offers WHERE id=?',offer).status,'open');
  e.run('DELETE FROM songbook_alias WHERE owned=?',duplicate);
  e.run('DELETE FROM songbook_owned WHERE id=?',duplicate);
  act('p','trade-accept',{offer});
  assert.throws(()=>act('p','trade-accept',{offer}),/no longer/);
  assert.equal(e.one('SELECT player FROM songbook_owned WHERE id=?',listed).player,'q');
  assert.equal(e.one('SELECT player FROM songbook_owned WHERE id=?',offered).player,'p');
  assert.equal(e.one('SELECT count(*) n FROM song_listed').n,0);
  assert.equal(e.player('q').balance,75);
  assert.deepEqual(e.economy.trades.recent('p')[0].receivedCards,['Second recording','Barter']);
});
test('older saved songs use the anime identity even when an accepted answer names another show',async()=>{
  const {e}=fixture();
  e.run("DELETE FROM settings WHERE key='songbook-anime-labels-v1'");
  const record={title:'Ima wa Oyasumi',anime:[{mal:80,name:"Gintama'",types:['IN']}]};
  e.run('INSERT INTO songbook_owned(player,recording,acquired) VALUES(?,?,?)','p',JSON.stringify(record),1);
  const {installSongbook}=await import('../src/songbook.js');
  installSongbook(e);installSongbook(e);
  assert.deepEqual(JSON.parse(e.one('SELECT recording FROM songbook_owned').recording),{...record,anime:[{...record.anime[0],name:'Mobile Suit Gundam'}]});
});
test('My Songs can navigate to the last page under its current filters and ordering',async()=>{
  const {call,e}=fixture();
  for(let i=0;i<44;i++)e.run('INSERT INTO songbook_owned(player,recording,acquired) VALUES(?,?,?)','p',
    JSON.stringify({title:'Song '+String(i).padStart(2,'0'),artist:i%2?'Odd':'Even',anime:[]}),i);
  const last=await call('songbook?owned=1&page=last');
  assert.equal(last.page,3);assert.equal(last.rows.at(-1).title,'Song 00');
  const filtered=await call('songbook?owned=1&q=Odd&order=title&page=last');
  assert.equal(filtered.page,2);assert.equal(filtered.rows.at(-1).title,'Song 43');
  assert.equal(filtered.hasMore,false);
});
test('trade picker sorts by acquisition time across pages, including one-letter searches',async()=>{
  const {call,e}=fixture();
  for(let i=0;i<24;i++)e.run('INSERT INTO songbook_owned(player,recording,acquired) VALUES(?,?,?)','p',
    JSON.stringify({title:'X'+i,artist:'Singer',anime:[]}),(i+7)%24);
  const ascending=await call('songbook?owned=1&q=x&acquired=oldest');
  const descending=await call('songbook?owned=1&q=x&acquired=newest&page=2');
  const newest=await call('songbook?owned=1');
  assert.deepEqual(newest.rows.map(s=>s.acquired),Array.from({length:20},(_,i)=>23-i));
  assert.deepEqual(ascending.rows.map(s=>s.acquired),Array.from({length:20},(_,i)=>i));
  assert.deepEqual(descending.rows.map(s=>s.acquired),[3,2,1,0]);
});
test('three independent draws use one wallet receipt and duplicate Notes, even on retries',async()=>{
  const {call,e}=fixture();
  const [first,repeat]=await Promise.all([call('songbook-pack',{},'one'),call('songbook-pack',{},'one')]);
  assert.deepEqual(first,repeat);
  assert.deepEqual(first.pulls.map(s=>s.duplicate),[false,true,true]);
  assert.equal(first.notes,2);
  assert.equal(e.player('p').balance,2000-SONG_PACK_PRICE);
  assert.deepEqual(await call('songbook-pack',{},'one',()=>{throw Error('offline');}),first);
  assert.equal((await call('songbook?owned=1')).rows.length,1);
  e.run("UPDATE players SET balance=0 WHERE id='p'");
  await assert.rejects(call('songbook-pack',{},'two'),/credits/);
  assert.equal((await call('songbook?owned=1')).notes,2);
});
test('shared MAL appearances advance both anime, inserts are tracked, and Notes redeem exactly the selected missing song',async()=>{
  const {call,e}=fixture();
  const missing=(await call('songbook?q=Insert')).rows[0];
  assert.equal(missing.audio,undefined);
  assert.equal(missing.aliases,undefined);
  const pick={index:missing.index,key:missing.key,version:'one'};
  await assert.rejects(call('songbook-redeem',pick,'no-notes'),/more Notes/);
  await call('songbook-pack',{},'one');
  assert.deepEqual((await call('songbook?series=alpha')).progress,{linked:true,themes:[1,1],inserts:[0,1]});
  assert.deepEqual((await call('songbook?series=beta')).progress,{linked:true,themes:[1,1],inserts:[0,0]});
  assert.equal((await call('songbook?series=unknown')).rows.length,0);
  e.run("UPDATE songbook_notes SET balance=? WHERE player='p'",SONG_EXCHANGE_COST*2);
  await assert.rejects(call('songbook-redeem',{...pick,index:0},'wrong'),/selection changed/);
  await assert.rejects(call('songbook-redeem',{...pick,version:'stale'},'old'),/library changed/);
  const result=await call('songbook-redeem',pick,'choice');
  assert.equal(result.notes,SONG_EXCHANGE_COST);
  assert.equal(result.pulls[0].title,'Insert');
  assert.deepEqual(await call('songbook-redeem',pick,'choice'),result);
  const duplicate=await call('songbook-redeem',pick,'twice');
  assert.equal(duplicate.notes,1);
  assert.equal(duplicate.pulls[0].duplicate,true);
  assert.equal(duplicate.pulls[0].id,result.pulls[0].id);
  assert.deepEqual(await call('songbook-redeem',pick,'twice'),duplicate);
  await assert.rejects(call('songbook-redeem',pick,'third'),/more Notes/);
  assert.deepEqual((await call('songbook?series=alpha')).progress.inserts,[1,1]);
  assert.equal((await call('songbook?owned=1')).notes,1);
});
test('song flags apply to exact filtered catalogue results and carry over to owned songs and playlists',async()=>{
  const {call,e}=fixture();
  const inserted=(await call('songbook?type=IN')).rows[0];
  const choice={index:inserted.index,key:inserted.key,version:'one'};
  await call('songbook-flag',{...choice,flag:'wishlist',enabled:true},'wish');
  await assert.rejects(call('songbook-flag',{...choice,flag:'favorite',enabled:true},'unowned-star'),/song you own/);
  assert.deepEqual((await call('songbook?wishlist=1&ownership=missing')).rows.map(s=>s.title),['Insert']);
  assert.deepEqual((await call('songbook?wishlist=1&q=ins&exact=1')).rows,[]);
  await call('songbook-pack',{},'pack');
  e.run("UPDATE songbook_notes SET balance=? WHERE player='p'",SONG_EXCHANGE_COST);
  const {pulls:[{id,wishlist}]}=await call('songbook-redeem',choice,'buy');
  assert.equal(wishlist,true);
  await call('songbook-flag',{id,flag:'favorite',enabled:true},'star');
  await call('songbook-flag',{id,flag:'protected',enabled:true},'shield');
  assert.deepEqual((await call('songbook?owned=1&order=title')).rows.map(s=>s.title),['Insert','Theme']);
  assert.deepEqual((await call('songbook?favorite=1&protected=1&ownership=owned')).rows.map(s=>s.id),[id]);
  assert.deepEqual((await call('songbook?owned=1&hideProtected=1')).rows.map(s=>s.title),['Theme']);
  const list=e.tx(()=>musicAction(e,'p',{op:'create-list',name:'Test',track:id}));
  const [song]=musicRead(e,'p',new URLSearchParams({view:'playlist',id:list.id})).tracks;
  assert.equal(song.protected,true);
  assert.equal(song.favorite,true);
  assert.equal(song.wishlist,true);
  await call('songbook-flag',{id,flag:'wishlist',enabled:false},'unwish');
  assert.deepEqual((await call('songbook?wishlist=1')).rows,[]);
});
test('library reordering and replacement audio preserve acquired song identity',async()=>{
  const {call,data}=fixture();
  await call('songbook-pack',{},'first');
  for(const key of ['preferred','sources','alternates','groups'])data[key].reverse();
  for(const r of data.ngmcRows)r.amqSongId=3-r.amqSongId;
  data.sources[1]='https://eudist.animemusicquiz.com/replaced.mp3';
  data.version='two';
  const updated=new SongbookCatalog(data);
  const rows=(await call('songbook',null,null,async req=>updated.request(req))).rows;
  assert.ok(rows.find(r=>r.title==='Theme').owned);
  assert.equal(rows.find(r=>r.title==='Insert').owned,false);
});

test('song collection lists distinct public owners and wishlist players for the selected recording',async()=>{
  const {call,e}=fixture();
  const {pulls:[song]}=await call('songbook-pack',{},'pack');
  const choice=(await call('songbook?q=Theme')).rows[0];
  const ref=new URLSearchParams({index:choice.index,key:choice.key,version:'one'});
  const lookup='songbook?view=collection&';
  await call('songbook-flag',{id:song.id,flag:'wishlist',enabled:true},'wish');
  const counts=async()=>{const [s]=(await call('songbook?q=Theme')).rows;return [s.owners,s.wishes];};
  assert.deepEqual(await counts(),[1,1]);
  assert.deepEqual((await call(lookup+ref)).rows.map(r=>[r.id,r.name]),[['p','Player']]);
  e.run("UPDATE players SET private_collection=1 WHERE id='p'");
  assert.deepEqual(await counts(),[0,1]);
  assert.deepEqual((await call(lookup+'id='+song.id)).rows,[]);
  assert.deepEqual((await call(lookup+ref+'&group=wishlist')).rows.map(r=>[r.id,r.name]),[['p','Player']]);
  await assert.rejects(call(lookup+'id=999'),/song you own/);
  ref.set('key','outdated');
  await assert.rejects(call(lookup+ref),/selection changed/);
});

test('anime completion requires every character and distinct song, including inserts, and survives later loss',async()=>{
  const {e,data,call}=fixture();
  const catalog=new SongbookCatalog(data),library=input=>catalog.request(input);
  const anime=e.economy.anime;
  const status=async()=>{
    const row=anime.progress('p','alpha');
    await decorateProgress(e,'p',[row],library);
    return [row.owned,row.total,row.songOwned,row.songTotal];
  };
  const titles=()=>e.quiz.titles('p').filter(t=>t.category==='anime-collection');
  e.addCard('p','card22');
  await call('songbook-pack',{},'pack');
  assert.deepEqual(await status(),[1,1,1,2]);
  e.run("DELETE FROM inventory WHERE player='p' AND card='card22'");
  e.run("UPDATE songbook_notes SET balance=10 WHERE player='p'");
  const song=(await call('songbook?q=Insert')).rows[0];
  await call('songbook-redeem',{index:song.index,key:song.key,version:'one'},'insert');
  await settleAnimeTitles(e,library);
  assert.deepEqual(await status(),[0,1,2,2]);
  assert.deepEqual(titles(),[]);
  const insert=e.one("SELECT id FROM songbook_owned WHERE player='p' AND json_extract(recording,'$.title')='Insert'").id;
  const aliases=e.all('SELECT alias FROM songbook_alias WHERE owned=?',insert);
  e.run('DELETE FROM songbook_alias WHERE owned=?',insert);
  e.addCard('p','card22');
  assert.deepEqual(await status(),[1,1,1,2]);
  await settleAnimeTitles(e,library);
  assert.deepEqual(titles(),[]);
  for(const {alias} of aliases)e.run('INSERT INTO songbook_alias VALUES(?,?,?)','p',alias,insert);
  e.run("DELETE FROM inventory WHERE player='p' AND card='card22'");
  e.addCard('p','card22');
  // Both holdings disappear before the asynchronous verification runs.
  e.run("DELETE FROM inventory WHERE player='p' AND card='card22'");
  e.run('DELETE FROM songbook_owned WHERE id=?',insert);
  await assert.rejects(settleAnimeTitles(e,async()=>{throw Error('offline')}),/offline/);
  await settleAnimeTitles(e,library);await settleAnimeTitles(e,library);
  assert.deepEqual(await status(),[0,1,1,2]);
  assert.deepEqual(titles(),[]);
  const earned=e.quiz.titleOptions('p').find(t=>t.category==='anime-collection');
  assert.equal(earned.equipped,false);
  e.quiz.equipTitles('p',{quizzes:[earned.quiz],awards:[]});
  assert.deepEqual(titles().map(t=>t.title),['alpha']);
  e.quiz.equipTitles('p',{quizzes:[],awards:[]});
  assert.equal(titles().length,0);
  assert.equal(e.quiz.titleOptions('p').find(t=>t.category==='anime-collection').equipped,false);
});
test('completion tiles have nine equally spaced rarity bands and only display 100% at full ownership',()=>{
  const options={title:'Alpha',player:'p',own:true,escape:String};
  for(const [i,tier] of ['d','c','b','a','s','ss','sss','ubers','ag'].entries())
    assert.ok(animeTile({owned:i,total:9,series_key:'alpha'},options).includes('data-tier="'+tier+'"'));
  assert.ok(animeTile({owned:999,total:1000},options).includes('99%'));
  assert.ok(animeTile({owned:0,total:0,songOwned:1,songTotal:1},options).includes('100%'));
});

test('existing complete collections get a title during backfill without opening the board',async()=>{
  const {e,call,data}=fixture(),catalog=new SongbookCatalog(data);
  await call('songbook-pack',{},'pack');
  e.addCard('p','card33');
  e.run('DELETE FROM anime_completion_pending');
  e.economy.anime.save({phase:'done'});
  backfillAnimeTitles(e);
  await settleAnimeTitles(e,input=>catalog.request(input));
  assert.deepEqual(e.quiz.titleOptions('p').map(t=>[t.title,t.equipped]),[['beta',false]]);
  assert.ok(!e.one("SELECT 1 FROM catalog_meta WHERE key='anime-title-backfill'"));
});

test('one owned song can be showcased publicly and the catalogue sorts using actual AMQ difficulty and MAL rank',async()=>{
  const {call,e,data}=fixture();
  const catalog=new SongbookCatalog(data,{anime:{2:[null,null,null,500],3:[null,null,null,10]},songs:{15:[null,null,null,null,60],17:[null,null,null,null,0]}});
  const source=async req=>catalog.request(req,()=>0);
  const difficulties=await call('songbook?order=difficulty',null,null,source);
  assert.deepEqual(difficulties.rows.map(s=>s.difficulty),[0,60]);
  assert.deepEqual((await call('songbook?order=popularity',null,null,source)).rows.map(s=>s.popularity),[10,500]);
  await call('songbook-pack',{},'acquire',source);
  const owned=(await call('songbook?owned=1')).rows[0];
  await assert.rejects(call('songbook-flag',{flag:'showcased',enabled:true,id:owned.id+1},'unowned'),/own/);
  await call('songbook-flag',{flag:'showcased',enabled:true,id:owned.id},'feature');
  assert.equal(e.profile('p').featuredSong.title,owned.title);
  assert.equal((await call('songbook?owned=1')).rows[0].showcased,true);
  await call('songbook-flag',{flag:'showcased',enabled:false,id:owned.id},'clear');
  assert.equal(e.profile('p').featuredSong,null);
});

test('song marketplace filters and sorts before paging, scopes flags to the viewer, and clamps an emptied last page',()=>{
  const {e}=fixture();
  e.host('players',{players:[{id:'q',name:'Buyer'}]});
  for(let i=1;i<=41;i++){
    const recording=JSON.stringify({title:'Track '+i,artist:'Singer',anime:[{name:'Show '+i,types:[i%2?'OP':'ED']}],difficulty:42,popularity:50});
    e.run("INSERT INTO songbook_owned(id,player,recording,acquired) VALUES(?,'p',?,0)",i,recording);
    e.run("INSERT INTO songbook_alias VALUES('p',?,?)",'a'+i,i);
    e.run("INSERT INTO song_listed VALUES(?,?,'p')",'t'+i,i);
    e.run("INSERT INTO market_listings(seller,card,kind,level,price,created) VALUES('p',?,'song',1,?,0)",'t'+i,i+100);
  }
  e.run("INSERT INTO songbook_owned(id,player,recording,acquired) VALUES(42,'q','{}',0)");
  e.run("INSERT INTO songbook_alias VALUES('q','a2',42)");
  e.run("INSERT INTO songbook_flags(player,owned,favorite,protected) VALUES('q',42,1,1)");
  e.run("INSERT INTO songbook_wishlist VALUES('q','a3')");
  const read=(query='',page=1)=>songListingPage(e,'q','market',page,new URLSearchParams(query));
  assert.equal(read('',3).maxPage,3);
  assert.equal(read('order=price-high',3).rows[0].price,101);
  assert.equal(read('order=title').rows[1].title,'Track 10');
  assert.equal(read('order=artist',2).rows[0].title,'Track 21');
  const page=songMarketPage(e,'q',new URLSearchParams('section=market&page=2&order=price-low'));
  assert.equal(page.total,41);
  assert.equal(page.rows.length,20);
  assert.equal(page.rows[0].price,121);
  assert.equal(page.rows[0].owners,1);
  assert.equal(read('order=price-low',2).rows[0].price,121);
  assert.equal(read('q=show+2&exact=1&type=ED').total,1);
  assert.equal(read('q=show%E2%98%852&exact=1&type=ED').total,1);
  assert.equal(songListingPage(e,'p','listings',1,new URLSearchParams('order=oldest')).rows[0].title,'Track 1');
  assert.equal(read('favorite=1&protected=1&ownership=owned').rows[0].title,'Track 2');
  assert.equal(read('ownership=missing&hideProtected=1').total,40);
  assert.equal(read('wishlist=1').rows[0].title,'Track 3');
  const [owned]=read('ownership=owned').rows;
  assert.equal(owned.id,42);
  assert.equal(!!owned.favorite,true);
  assert.equal(!!owned.protected,true);
  assert.equal(read('q=player').total,41);
  e.run("UPDATE market_listings SET status='sold' WHERE card='t1'");
  assert.deepEqual([read('',3).page,read('',3).maxPage],[2,2]);
  assert.equal(songListingPage(e,'q','listings',1).total,0);
});

test('song listings isolate card categories and transfer exactly once on purchase, cancellation and auction claim',async()=>{
  const {e,call,data}=fixture();
  e.host('players',{players:[{id:'q',name:'Buyer'},{id:'r',name:'Bidder'}]});
  for(const id of ['q','r'])e.wallet(id,1000,'Fixture');
  const id=(await call('songbook-pack',{},'pack')).pulls[0].id;
  const act=(player,action,body,key=crypto.randomUUID())=>e.mutate(player+':'+action,key,body,()=>e.action(player,action,body));
  const list=(player,venue)=>act(player,'list-card',{song:id,venue,price:100,hours:1});
  await call('songbook-flag',{flag:'protected',enabled:true,id},'protect');
  assert.throws(()=>list('p','shop'),/Unprotect/);
  await call('songbook-flag',{flag:'protected',enabled:false,id},'unprotect');
  list('p','shop');
  const profile=e.economy.wishlist.page('p','listings');
  assert.equal(profile.rows[0].song.title,'Theme');
  assert.equal(profile.rows[0].song.artist,'Singer');
  assert.deepEqual(profile.cards,[]);
  assert.throws(()=>list('p','auction'),/already listed/);
  assert.equal(e.economy.market('shop','both').items.length,0);
  const fixed=songListingPage(e,'q','market',1).rows[0];
  assert.equal(fixed.title,'Theme');
  const buyer=(path,body=null)=>songbookRequest(e,'q',path.split('?')[0],new URL('https://local/'+path),!!body,body,crypto.randomUUID(),()=>{throw Error('Unexpected catalog lookup');},()=>{});
  const listing=fixed.listing;
  assert.equal(fixed.id,null);
  assert.equal(fixed.audio,undefined);
  await buyer('songbook-flag',{listing,flag:'wishlist',enabled:true});
  assert.equal(songListingPage(e,'q','market',1).rows[0].wishlist,true);
  const owners=await buyer('songbook?view=collection&listing='+listing);
  assert.deepEqual(owners.rows.map(row=>row.id),['p']);
  const wishes=await buyer('songbook?view=collection&group=wishlist&listing='+listing);
  assert.deepEqual(wishes.rows.map(row=>row.id),['q']);
  assert.deepEqual({...wishes.counts},{owned:1,wanted:1});
  assert.deepEqual({...((await buyer('songbook?view=collection&listing='+listing+'&friends=1')).counts)},{owned:0,wanted:0});
  e.run("INSERT INTO player_friends(player,friend,created) VALUES('q','p',?)",e.now());
  const friends=await buyer('songbook?view=collection&listing='+listing+'&friends=1');
  assert.deepEqual(friends.rows.map(row=>row.id),['p']);
  assert.deepEqual({...friends.counts},{owned:1,wanted:0});
  await assert.rejects(buyer('songbook-flag',{listing,flag:'favorite',enabled:true}),/own/);
  await buyer('songbook-flag',{listing,flag:'wishlist',enabled:false});
  const before=e.player('p').balance,b={listing:fixed.listing,expectedPrice:fixed.price};
  assert.throws(()=>act('q','buy-listing',{...b,expectedPrice:101}),/price changed/);
  assert.equal(e.player('q').balance,1000);
  const receipt=act('q','buy-listing',b,'purchase');
  const {balance,earned,wallet_revision}=e.player('q');
  assert.equal(balance,900);
  assert.deepEqual(receipt.songPurchase,{id:'q',balance,earned,wallet_revision});
  assert.deepEqual(act('q','buy-listing',b,'purchase'),receipt);
  assert.throws(()=>act('r','buy-listing',b),/already sold/);
  assert.equal(e.player('r').balance,1000);
  await assert.rejects(buyer('songbook?view=collection&listing='+listing),/no longer available/);
  assert.equal(e.player('p').balance,before+100);
  assert.equal(e.one('SELECT player FROM songbook_owned WHERE id=?',id).player,'q');
  assert.equal(e.one('SELECT count(*) n FROM song_listed').n,0);
  list('q','auction');
  let lot=songListingPage(e,'r','auction',1).rows[0].listing;
  act('q','cancel-listing',{listing:lot,venue:'auction'});
  list('q','auction');lot=songListingPage(e,'r','auction',1).rows[0].listing;
  const start=e.now();e.now=()=>start;
  const funds=e.player('q').balance;
  act('p','bid',{auction:lot,amount:100});act('r','bid',{auction:lot,amount:110});
  await assert.rejects(buyer('songbook?view=collection&listing='+listing),/no longer available/);
  assert.equal(e.player('p').balance,before+100);
  assert.throws(()=>act('q','cancel-listing',{listing:lot,venue:'auction'}),/first bid/);
  e.now=()=>start+3600001;
  e.tx(()=>e.economy.tick());
  act('r','claim',{auction:lot},'claim');act('r','claim',{auction:lot},'claim');
  assert.equal(e.player('q').balance,funds+110);
  assert.equal(e.one('SELECT player FROM songbook_owned WHERE id=?',id).player,'r');
  assert.equal(songListingPage(e,'r','claims',1).rows.length,0);
  const library=input=>new SongbookCatalog(data).request(input);
  const params=new URLSearchParams({id:'r',view:'collection'});
  const visible=await profileSongPage(e,'p',params,library);
  assert.equal(visible.rows[0].title,'Theme');assert.equal(visible.rows[0].audio,undefined);
  params.set('type','ED');params.set('q','Singer');params.set('order','title');
  assert.equal((await profileSongPage(e,'p',params,library)).rows[0].title,'Theme');
  params.set('type','IN');
  assert.equal((await profileSongPage(e,'p',params,library)).rows.length,0);
  params.delete('type');
  e.run("UPDATE players SET private_collection=1 WHERE id='r'");
  assert.equal((await profileSongPage(e,'p',params,library)).hidden,true);
  assert.equal((await profileSongPage(e,'r',params,library)).rows.length,1);
  act('r','list-card',{song:id,venue:'auction',price:100,buyout:200,hours:1});
  const buyoutListing=songListingPage(e,'q','auction',1).rows[0];
  assert.equal(buyoutListing.buyout,200);
  const buyoutLot=buyoutListing.listing;
  act('q','buyout',{auction:buyoutLot});
  for (const [owner,kind] of [['p','market-sale'],['p','outbid'],['r','auction-sale'],['q','auction-buyout']]) {
    const event=e.economy.notices.pending(owner).find(row=>row.kind===kind);
    assert.equal(event.metadata.songName,'Theme');
    assert.equal(event.metadata.songArtist,'Singer');
    assert.equal(event.metadata.songMal,22);
  }
});
test('selling a song pays a flat 100 once, enforces ownership and removes it from playlists',async()=>{
  const {e,call}=fixture();
  const pack=await call('songbook-pack',{},'pack');
  const {id,title,acquired}=pack.pulls[0],body={id,title,acquired,price:999};
  const sell=key=>call('songbook-sell',body,key);
  await assert.rejects(call('songbook-sell',{...body,acquired:acquired-1},'stale'),/changed/);
  await call('songbook-flag',{id,flag:'protected',enabled:true},'protect');
  await assert.rejects(sell('shielded'),/Unprotect/);
  await call('songbook-flag',{id,flag:'protected',enabled:false},'unprotect');
  e.action('p','list-card',{song:id,venue:'shop',price:200});
  await assert.rejects(sell('listed'),/Withdraw/);
  e.action('p','cancel-listing',{listing:e.one('SELECT id FROM market_listings').id,venue:'shop'});
  const list=e.tx(()=>musicAction(e,'p',{op:'create-list',name:'For sale',track:id}));
  const before=e.player('p').balance;
  assert.equal((await sell('sale')).credits,100);
  assert.equal((await sell('sale')).credits,100);
  await assert.rejects(sell('new-key'),/changed/);
  assert.equal(e.player('p').balance,before+100);
  assert.equal(e.one('SELECT tracks FROM music_lists WHERE id=?',list.id).tracks,'[]');
  assert.equal((await call('songbook?owned=1')).rows.length,0);
  assert.equal(e.one('SELECT count(*) AS n FROM songbook_alias WHERE owned=?',id).n,0);
});
test('song batch review spans pages and a sale revalidates the chosen recordings in one transaction',async()=>{
  const {e,call}=fixture();
  e.host('players',{players:[{id:'other',name:'Other'}]});
  const insert=(i,player='p')=>addSongToBook(e,player,{title:'Recording '+i,artist:i===0?'Side project':'Band',audio:'audio'+i,
    aliases:['test:'+i],anime:[{mal:22,name:'Alpha',types:['OP']}]});
  const ids=Array.from({length:25},(_,i)=>insert(i));
  const other=insert(99,'other');
  const [protectedId,listedId,auctionId,tradeId]=ids.slice(-4);
  await call('songbook-flag',{id:protectedId,flag:'protected',enabled:true},'protect');
  e.action('p','list-card',{song:listedId,venue:'shop',price:200});
  e.action('p','list-card',{song:auctionId,venue:'auction',price:200,hours:1});
  e.action('p','trade-list',{song:tradeId});
  const preview=()=>call('songbook?view=batch-sale&q=Band');
  const {rows}=await preview();
  assert.deepEqual(new Set(rows.map(s=>s.id)),new Set(ids.slice(1,-4)));
  assert.equal((await call('songbook?view=batch-sale&q=Alpha')).rows.length,21);
  assert.equal((await call('songbook?view=batch-sale&q=Side')).rows[0].id,ids[0]);
  const byArtist=await call('songbook?view=batch-sale&order=artist');
  assert.equal(byArtist.rows.at(-1).id,ids[0]);
  assert.ok(rows.every(song=>!('audio' in song)));
  const choices=rows.slice(-2).map(({id,title,acquired})=>({id,title,acquired}));
  const [first,second]=choices;
  await call('songbook-flag',{id:first.id,flag:'favorite',enabled:true},'favorite-for-batch');
  await call('songbook-flag',{id:first.id,flag:'wishlist',enabled:true},'wishlist-for-batch');
  const combined='&q=Band&exact=1&type=OP&favorite=1&wishlist=1&hideProtected=1';
  const filteredOwned=await call('songbook?owned=1'+combined);
  const filteredBatch=await call('songbook?view=batch-sale'+combined);
  assert.deepEqual(filteredOwned.rows.map(song=>song.id),[first.id]);
  assert.deepEqual(filteredBatch.rows.map(song=>song.id),[first.id]);
  assert.deepEqual((await call('songbook?view=batch-sale&type=ED&favorite=1')).rows,[]);
  assert.deepEqual((await call('songbook?view=batch-sale&protected=1')).rows,[]);
  const list=e.tx(()=>musicAction(e,'p',{op:'create-list',name:'Sale fixture',track:first.id}));
  e.run('UPDATE music_lists SET tracks=? WHERE id=?',JSON.stringify([first.id,protectedId,second.id]),list.id);
  const rev=e.one('SELECT rev FROM music_lists WHERE id=?',list.id).rev;
  await call('songbook-flag',{id:first.id,flag:'showcased',enabled:true},'showcase');
  await call('songbook-flag',{id:second.id,flag:'protected',enabled:true},'protect-late');
  const sell=(items,key)=>call('songbook-sell-batch',{items},key);
  const before=e.player('p').balance;
  await assert.rejects(sell(choices,'stale'),/no longer available/);
  await assert.rejects(sell([first,{...second,id:other}],'not-owned'),/no longer available/);
  await assert.rejects(sell([first,first],'duplicate'),/Review the songs/);
  await assert.rejects(sell([{...first,acquired:first.acquired-1}],'stale-copy'),/no longer available/);
  assert.equal(e.player('p').balance,before);
  assert.equal(e.one('SELECT rev FROM music_lists WHERE id=?',list.id).rev,rev);
  await call('songbook-flag',{id:second.id,flag:'protected',enabled:false},'unprotect');
  const sold=await sell(choices,'sale');
  assert.deepEqual(sold.sold,choices.map(song=>song.id));
  assert.equal(sold.credits,200);
  assert.deepEqual(await sell(choices,'sale'),sold);
  await assert.rejects(sell(choices,'new-key'),/no longer available/);
  assert.equal(e.player('p').balance,before+200);
  const saved=e.one('SELECT tracks,rev FROM music_lists WHERE id=?',list.id);
  assert.equal(saved.rev,rev+1);
  assert.deepEqual(JSON.parse(saved.tracks),[protectedId]);
  assert.equal(e.one('SELECT owned FROM songbook_featured WHERE player=?','p'),undefined);
  assert.equal((await preview()).rows.length,18);
});

test('pack batch sale uses the current opening and only sells eligible new recordings',async()=>{
  const {e,call}=fixture();
  const song=(title,name)=>({title,artist:'Artist',anime:[{mal:22,name,types:['OP']}],audio:title+'.mp3',aliases:[title]});
  const already=song('Already owned','Andromeda'),unrelated=song('Unrelated','Gundam');
  const alreadyId=addSongToBook(e,'p',already),unrelatedId=addSongToBook(e,'p',unrelated);
  const z=song('First New Song','Zephyr'),a=song('Second New Song','Alpha');
  const listed=song('Listed New Song','Beta'),shielded=song('Protected New Song','Gamma');
  const source=async()=>({songs:[already,z,a,listed,shielded,z]});
  const pack=await call('songbook-pack',{count:2},'opening',source);
  assert.equal(pack.opening,'opening');
  assert.equal(pack.pulls[0].duplicate,true);
  assert.equal(pack.pulls[5].duplicate,true);
  assert.equal(pack.pulls[5].id,pack.pulls[1].id);
  const keep=pack.pulls[4].id,lock=pack.pulls[3].id;
  await call('songbook-flag',{id:keep,enabled:true,flag:'protected'},'protect');
  e.action('p','list-card',{song:lock,venue:'shop',price:200});
  const preview=()=>call('songbook?view=batch-sale&opening=opening&order=anime');
  const {rows}=await preview();
  assert.deepEqual(rows.map(s=>s.title),[a.title,z.title]);
  const sorted=await call('songbook?owned=1&order=anime');
  assert.deepEqual(sorted.rows.map(s=>s.anime[0].name),['Alpha','Andromeda','Beta','Gamma','Gundam','Zephyr']);
  await assert.rejects(call('songbook?view=batch-sale&opening=missing'),/opening is no longer available/);
  const items=rows.map(({id,title,acquired})=>({id,title,acquired}));
  const nonPull=sorted.rows.find(s=>s.id===unrelatedId);
  const sell=(items,key)=>call('songbook-sell-batch',{opening:pack.opening,items},key);
  await assert.rejects(sell([items[0],nonPull],'outside'),/Only new songs/);
  await assert.rejects(sell([pack.pulls[0]],'duplicate-only'),/Only new songs/);
  const balance=e.player('p').balance;
  const result=await sell(items,'sell');
  assert.equal(result.credits,200);
  assert.deepEqual(await sell(items,'sell'),result);
  assert.equal(e.player('p').balance,balance+200);
  assert.deepEqual((await preview()).rows,[]);
  assert.deepEqual((await call('songbook?owned=1')).rows.map(s=>s.id).sort(),[alreadyId,unrelatedId,lock,keep].sort());
  assert.equal((await call('songbook?owned=1')).notes,pack.notes);
});

test('batched song Collection labels count public owners and unique wishlist users across aliases',async()=>{
  const {e,call}=fixture();
  e.host('players',{players:[{id:'private',name:'Private'},{id:'fan',name:'Fan'}]});
  const shared={title:'Shared song',artist:'Artist',anime:[{mal:22,name:'Alpha',types:['OP']}],
    audio:'audio',aliases:['shared:one','shared:two']};
  const mine=addSongToBook(e,'p',shared);
  const privateId=addSongToBook(e,'private',shared);
  e.run('UPDATE players SET private_collection=1 WHERE id=?','private');
  for(const alias of shared.aliases)e.run('INSERT INTO songbook_wishlist(player,alias) VALUES(?,?)','fan',alias);
  e.action('private','list-card',{song:privateId,venue:'shop',price:200});
  const listing=e.one('SELECT id FROM market_listings WHERE seller=?','private').id;
  const [listed]=songMarketPage(e,'p',new URLSearchParams('section=market')).rows;
  assert.deepEqual([listed.id,listed.owners,listed.wishes],[mine,1,1]);
  const keys=['o'+mine,'l'+listing,'o'+privateId];
  const data=await call('songbook?view=counts&keys='+keys.join(','));
  assert.deepEqual(data.counts,{[keys[0]]:{owners:1,wishes:1},[keys[1]]:{owners:1,wishes:1}});
  assert.match(songCollectionButton({id:mine,title:shared.title,...data.counts[keys[0]]},String),/Collection \(1\/1\)/);
  assert.match(songCollectionButton({listing,title:shared.title},String),/data-song-key="l[0-9]+"/);
  const detail=await call('songbook?view=collection&id='+mine);
  assert.deepEqual({...detail.counts},{owned:1,wanted:1});
});

test('bulk song packs validate quantity and charge and reveal all draws once',async()=>{
  const {e,call}=fixture();
  const buy=(count,key)=>call('songbook-pack',{count},key);
  for(const count of [0,1.5,101])await assert.rejects(buy(count,'bad'));
  await assert.rejects(buy(5,'too-expensive'),/credits/);
  const opened=await buy(4,'bulk');
  assert.equal(opened.pulls.length,12);
  assert.equal(opened.notes,11);
  assert.equal(e.player('p').balance,0);
  assert.deepEqual(await buy(4,'bulk'),opened);
  await assert.rejects(buy(1,'bulk'),/different action/);
});

test('two Winning Run appearances merge and play the longest available recording without changing quiz sources',async()=>{
  const {data}=fixture();
  data.groups=[[3105],[46564]];
  data.sources=['https://eudist.animemusicquiz.com/pe5kcw.mp3','https://eudist.animemusicquiz.com/wa74rl.mp3'];
  data.preferred=data.preferred.map(p=>({...p,amqId:12623,amqTitle:'Winning Run!-Kaze ni Naritai-',amqArtist:'Yukio Yamagata'}));
  data.ngmcRows=[{annId:2,amqSongId:1,type:'OP1'},{annId:2,amqSongId:2,type:'IN'}];
  const catalog=new SongbookCatalog(data);
  const [row]=catalog.request({action:'browse'}).rows;
  assert.equal(catalog.groups.length,1);
  assert.ok(['ann:3105','ann:46564','amq:12623'].every(id=>row.aliases.includes(id)));
  assert.deepEqual(row.anime[0].types,['OP','IN']);
  const [shorter,longer]=data.sources;
  const probes=[];
  const longest=source=>catalog.playback(source,async audio=>{
    probes.push(audio);
    return audio===shorter?33:96;
  });
  assert.deepEqual(await Promise.all([longest(shorter),longest(longer)]),
    [{audio:longer,complete:true},{audio:longer,complete:true}]);
  assert.deepEqual(probes,[shorter,longer]);
  assert.equal(row.audio,shorter);
  const partial=await new SongbookCatalog(data).playback(longer,async audio=>{
    if(audio===longer)throw Error('Media unavailable');
    return 33;
  });
  assert.deepEqual(partial,{audio:shorter,complete:false});
  data.preferred[1].amqId=81850;
  assert.equal(new SongbookCatalog(data).groups.length,2);
});

test('English and romaji anime titles return the same catalogue and owned song',async()=>{
  const {data,call}=fixture();
  data.linkedAnime.get(2).myanimelist=5114;
  data.animeLabels.set(2,'Fullmetal Alchemist: Brotherhood');
  const catalog=new SongbookCatalog(data),source=async req=>catalog.request(req,()=>0);
  await call('songbook-pack',{},'titles',source);
  for(const prefix of ['songbook?q=','songbook?owned=1&q=']){
    const read=async q=>(await call(prefix+encodeURIComponent(q),null,null,source)).rows.map(s=>s.title);
    const en=await read('Fullmetal Alchemist: Brotherhood');
    assert.ok(en.includes('Theme'));
    assert.deepEqual(await read('Hagane no Renkinjutsushi: Brotherhood'),en);
  }
});

test('collection meters count distinct catalogue recordings in each applicable type',async()=>{
  const {call,e}=fixture();
  const progress=async()=>(await call('songbook?view=type-progress')).types.map(({type,owned,total})=>[type,owned,total]);
  assert.deepEqual(await progress(),[['OP',0,1],['ED',0,1],['IN',0,1]]);
  await call('songbook-pack',{},'pack');
  assert.deepEqual(await progress(),[['OP',1,1],['ED',1,1],['IN',0,1]]);
  e.run("DELETE FROM songbook_alias WHERE player='p'");
  assert.deepEqual(await progress(),[['OP',0,1],['ED',0,1],['IN',0,1]]);
});

test('song listings notify each interested listener once, using their venue preference',async()=>{
  for(const venue of ['shop','auction','trade']){
    const {e,call}=fixture();
    const id=(await call('songbook-pack',{},'pack')).pulls[0].id;
    const kind='wish-'+venue;
    e.host('players',{players:[{id:'listener',name:'Listener'},{id:'muted',name:'Muted'}]});
    for(const player of ['p','listener','muted']){
      e.run('INSERT OR IGNORE INTO songbook_wishlist SELECT ?,alias FROM songbook_alias WHERE player=? AND owned=?',player,'p',id);
    }
    e.run('UPDATE players SET notice_preferences=? WHERE id=?',JSON.stringify({[kind]:false}),'muted');
    const body={song:id,venue,price:125},op=venue==='trade'?'trade-list':'list-card';
    const list=()=>e.mutate('p:'+op,'confirm',body,()=>e.action('p',op,body));
    list();list();
    const notices=e.all('SELECT player,card,metadata,inbox_read FROM player_notices WHERE kind=?',kind);
    assert.deepEqual(notices.map(n=>n.player),['listener']);
    assert.equal(notices[0].inbox_read,0);
    assert.match(notices[0].card,/^song-listing:/);
    assert.equal(JSON.parse(notices[0].metadata).songName,'Theme');
  }
});

test('a song auction accepts the form buyout, including submissions from the previous form',async()=>{
  for(const option of ['current','legacy','blank']){
    const {e,call}=fixture();
    const {id}= (await call('songbook-pack',{},'pack')).pulls[0];
    const fields=new URLSearchParams({price:'676',hours:'67',buyout:option==='blank'?'':'1500'});
    const {action,body}=songListingRequest(id,'auction',fields);
    const submitted=option==='legacy'?{...body,buyout:'1500'}:body;
    assert.equal(body.buyout,option==='blank'?null:1500);
    assert.throws(()=>e.tx(()=>e.action('p',action,{...body,buyout:675})),/676/);
    assert.equal(e.one('SELECT count(*) AS n FROM song_listed').n,0);
    e.tx(()=>e.action('p',action,submitted));
    const listing=e.one("SELECT reserve, buyout, ends-starts AS duration FROM auctions WHERE seller='p'");
    assert.equal(listing.reserve,676);
    assert.equal(listing.buyout,body.buyout);
    assert.equal(listing.duration,67*3600000);
  }
});

test('song trade and wish markers are independent and shown on public song collections',async()=>{
  const {e,call}=fixture();
  e.host('players',{players:[{id:'q',name:'Visitor'}]});
  const {id}= (await call('songbook-pack',{},'pack')).pulls[0];
  await assert.rejects(call('songbook-flag',{id:id+10,flag:'forTrade',enabled:true},'missing'),/you own/);
  for(const flag of ['forTrade','wishlist','protected'])
    await call('songbook-flag',{id,flag,enabled:true},flag);
  let song=(await call('songbook?owned=1')).rows.find(row=>row.id===id);
  assert.equal(song.forTrade,true);
  assert.equal(song.wishlist,true);
  assert.doesNotMatch(songMarkers(song),/hidden>/);
  const page=await profileSongPage(e,'q',new URLSearchParams({id:'p',view:'collection'}));
  assert.equal(page.rows.find(row=>row.title===song.title).forTrade,true);
  await call('songbook-flag',{id,flag:'forTrade',enabled:false},'clear-trade');
  song=(await call('songbook?owned=1')).rows.find(row=>row.id===id);
  assert.equal(song.forTrade,false);
  assert.equal(song.wishlist,true);
  assert.equal(song.protected,true);
});
