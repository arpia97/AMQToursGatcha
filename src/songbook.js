import animeIdentities from './song-anime-labels.json' with {type:'json'};
import {songAnimeNames,sharedRecordingId,equivalentAliases,sharedSongPlayback} from './songbook-identities.js';
import {audioFilename} from './play-watched-selection.js';
import {installSongMarket,songListingPage,marketSongAliases,sellSong,sellSongBatch,songBatchCandidates,SONG_BATCH_LIMIT} from './song-market.js';
import {noteSongs} from './anime-completion.js';
import {fail,integer,text} from './engine.js';
import {SONG_PACK_PRICE,SONG_PACK_SIZE,DUPLICATE_NOTES,SONG_EXCHANGE_COST} from '../public/song-pack-rules.js';
import {compareSongs,matchesSong,matchesSongFlags,songFilters} from '../public/song-filters.js';

function repairSongAnimeLabels(e){
  const key='songbook-anime-labels-v1';
  if(e.one('SELECT 1 FROM settings WHERE key=?',key))return;
  e.tx(()=>{
    const names=new Map();
    for(const [name,mal] of Object.values(animeIdentities)){
      if(!mal)continue;
      names.set(mal,!names.has(mal)||names.get(mal)===name?name:null);
    }
    let after=0,updated=0;
    for(;;){
      const rows=e.all('SELECT id,recording FROM songbook_owned WHERE id>? ORDER BY id LIMIT 100',after);
      if(!rows.length)break;
      for(const {id,recording} of rows){
        after=id;
        const song=JSON.parse(recording);
        let changed=false;
        for(const entry of song.anime||[]){
          const name=names.get(entry.mal);
          if(name&&name!==entry.name){entry.name=name;changed=true;}
        }
        if(changed){e.run('UPDATE songbook_owned SET recording=? WHERE id=?',JSON.stringify(song),id);updated++;}
      }
    }
    e.run('INSERT INTO settings(key,value) VALUES(?,?)',key,updated);
  });
}
export function installSongbook(e){
  installSongMarket(e);
  e.run('CREATE TABLE IF NOT EXISTS songbook_featured(player TEXT PRIMARY KEY,owned INTEGER NOT NULL)');
  e.run('CREATE TABLE IF NOT EXISTS songbook_owned (id INTEGER PRIMARY KEY, player TEXT NOT NULL, recording TEXT NOT NULL, acquired INTEGER NOT NULL)');
  e.run('CREATE INDEX IF NOT EXISTS songbook_player ON songbook_owned(player,id DESC)');
  e.run('CREATE INDEX IF NOT EXISTS songbook_acquisition ON songbook_owned(player,acquired,id)');
  e.run('CREATE TABLE IF NOT EXISTS songbook_alias (player TEXT NOT NULL, alias TEXT NOT NULL, owned INTEGER NOT NULL, PRIMARY KEY(player,alias))');
  e.run('CREATE TABLE IF NOT EXISTS songbook_notes (player TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance>=0))');
  e.run('CREATE INDEX IF NOT EXISTS songbook_alias_owned ON songbook_alias(player,owned)');
  e.run('CREATE TABLE IF NOT EXISTS songbook_wishlist (player TEXT NOT NULL, alias TEXT NOT NULL, PRIMARY KEY(player,alias))');
  e.run('CREATE INDEX IF NOT EXISTS songbook_owners_by_alias ON songbook_alias(alias,player)');
  e.run('CREATE INDEX IF NOT EXISTS songbook_wishes_by_alias ON songbook_wishlist(alias,player)');
  e.run('CREATE TABLE IF NOT EXISTS songbook_flags (player TEXT NOT NULL, owned INTEGER NOT NULL, favorite INTEGER NOT NULL DEFAULT 0, protected INTEGER NOT NULL DEFAULT 0, for_trade INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(player,owned))');
  if(!e.all('PRAGMA table_info(songbook_flags)').some(column=>column.name==='for_trade'))
    e.run('ALTER TABLE songbook_flags ADD COLUMN for_trade INTEGER NOT NULL DEFAULT 0');
  repairSongAnimeLabels(e);
}
function notes(e,player){
  return e.one('SELECT balance FROM songbook_notes WHERE player=?',player)?.balance||0;
}
export function ownership(e,player,aliases){
  return new Map(e.all('SELECT alias,owned FROM songbook_alias WHERE player=? AND alias IN (SELECT value FROM json_each(?))',player,JSON.stringify(aliases)).map(r=>[r.alias,r.owned]));
}
export function publicSong({title,titleEnglish,titleRomaji,artist,anime,difficulty,popularity,duration}){return {title,...(titleEnglish?{titleEnglish}:{}),...(titleRomaji?{titleRomaji}:{}),artist,anime,difficulty:difficulty??null,popularity:popularity??null,...(Number.isFinite(duration)&&duration>0?{duration}:{})};}
export function publicRecording(recording){
  const song=storedSong(recording);
  return {...publicSong(song),audio:song.audio,...(song.mergedAudio?{mergedAudio:true}:{})};
}
export function featuredSong(e,player){
  const row=e.one('SELECT recording FROM songbook_featured f JOIN songbook_owned s ON s.id=f.owned AND s.player=f.player WHERE f.player=?',player);
  if(row)return publicRecording(row.recording);
  return null;
}
const ownedSelect=`SELECT s.id,s.acquired,s.recording,EXISTS(SELECT 1 FROM songbook_featured sf WHERE sf.player=s.player AND sf.owned=s.id) AS showcased,EXISTS(SELECT 1 FROM song_listed l WHERE l.owned=s.id) AS listed,f.favorite,f.protected,f.for_trade,EXISTS(
  SELECT 1 FROM songbook_alias a JOIN songbook_wishlist w ON w.player=a.player AND w.alias=a.alias
  WHERE a.player=s.player AND a.owned=s.id) AS wishlist
  FROM songbook_owned s LEFT JOIN songbook_flags f ON f.player=s.player AND f.owned=s.id WHERE s.player=?`;
function storedSong(recording){
  const song=JSON.parse(recording);
  const shared=sharedRecordingId(['audio:'+audioFilename(song.audio||'')]);
  return {...song,...sharedSongPlayback(song.audio,shared),anime:songAnimeNames(song.anime,shared)};
}
const ownedRecording=r=>({...storedSong(r.recording),id:r.id,acquired:r.acquired,owned:true,listed:!!r.listed,showcased:!!r.showcased,favorite:!!r.favorite,protected:!!r.protected,wishlist:!!r.wishlist,forTrade:!!r.for_trade});

export function ownedSongs(e,player,ids){
  return e.all(ownedSelect+' AND s.id IN (SELECT value FROM json_each(?))',player,JSON.stringify(ids)).map(ownedRecording);
}

export async function fillSongMetrics(e,player,songs,library){
  const missing=songs.filter(s=>!Object.hasOwn(s,'difficulty')||!Object.hasOwn(s,'popularity'));
  for(let start=0;start<missing.length;start+=250){
    const batch=missing.slice(start,start+250);
    const {metrics}=await library({action:'metrics',series:batch.map(s=>s.audio)});
    if(!Array.isArray(metrics)||metrics.length!==batch.length)fail('Song metadata is unavailable.',503);
    e.tx(()=>batch.forEach((s,i)=>{
      const {difficulty,popularity}=metrics[i];
      Object.assign(s,{difficulty,popularity});
      e.run("UPDATE songbook_owned SET recording=json_set(recording,'$.difficulty',?,'$.popularity',?) WHERE id=? AND player=?",difficulty,popularity,s.id,player);
    }));
  }
}
function setFlag(e,player,body,aliases){
  e.assertAccountUnlocked(player);
  const {flag,enabled}=body;
  if(flag==='showcased'&&typeof enabled==='boolean'){
    const id=integer(body.id,1);
    if(!e.one('SELECT id FROM songbook_owned WHERE id=? AND player=?',id,player))fail('Choose a song you own.',404);
    if(enabled){
      e.run('DELETE FROM music_featured WHERE player=?',player);
      e.run('INSERT OR REPLACE INTO songbook_featured VALUES(?,?)',player,id);
    }
    else e.run('DELETE FROM songbook_featured WHERE player=? AND owned=?',player,id);
    return {flag,enabled};
  }
  if(!['wishlist','favorite','protected','forTrade'].includes(flag)||typeof enabled!=='boolean')fail('Choose a valid song preference.');
  if(body.id!=null){
    const id=integer(body.id,1);
    if(!e.one('SELECT 1 FROM songbook_owned WHERE player=? AND id=?',player,id))fail('Choose a song you own.',404);
    if(flag==='protected'&&enabled&&e.one('SELECT 1 FROM song_listed WHERE owned=?',id))fail('Withdraw the song listing before protecting it.',409);
    if(flag!=='wishlist'){
      const column=flag==='forTrade'?'for_trade':flag;
      e.run(`INSERT INTO songbook_flags(player,owned,${column}) VALUES(?,?,?) ON CONFLICT(player,owned) DO UPDATE SET ${column}=excluded.${column}`,player,id,Number(enabled));
      return {flag,enabled};
    }
    aliases=e.all('SELECT alias FROM songbook_alias WHERE player=? AND owned=?',player,id).map(row=>row.alias);
  }
  if(flag!=='wishlist'||!aliases?.length)fail('Choose a song from the Catalogue.');
  const encoded=JSON.stringify(equivalentAliases(aliases));
  if(enabled)e.run('INSERT OR IGNORE INTO songbook_wishlist SELECT ?,value FROM json_each(?)',player,encoded);
  else e.run('DELETE FROM songbook_wishlist WHERE player=? AND alias IN (SELECT value FROM json_each(?))',player,encoded);
  return {flag,enabled};
}
async function selectionKey(song){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(song.aliases[0]));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export function addSongToBook(e,player,song,id){
  if(!id){
    id=e.one('INSERT INTO songbook_owned(player,recording,acquired) VALUES(?,?,?) RETURNING id',player,JSON.stringify({...publicSong(song),audio:song.audio}),e.now()).id;
  }
  e.run('INSERT OR IGNORE INTO songbook_alias(player,alias,owned) SELECT ?,value,? FROM json_each(?)',player,id,JSON.stringify(song.aliases));
  return id;
}

export function acquireSongs(e,player,songs,exchange,count=1){
  e.assertAccountUnlocked(player);
  if(songs.length!==(exchange?1:SONG_PACK_SIZE*count)||songs.some(s=>!s.aliases?.length||!s.audio||!s.anime?.length))
    fail('The song library is unavailable.',503);
  if(exchange && notes(e,player)<SONG_EXCHANGE_COST)fail('You need more Notes to choose a song.');
  if(!exchange)e.wallet(player,-SONG_PACK_PRICE*count,'Song Pack');
  const pulls=[];
  let change=exchange?-SONG_EXCHANGE_COST:0;
  for(const song of songs){
    let id=ownership(e,player,song.aliases).values().next().value;
    const duplicate=!!id;
    if(duplicate)change+=DUPLICATE_NOTES;
    const recording=ownedSongs(e,player,[addSongToBook(e,player,song,id)])[0];
    pulls.push({...recording,...publicSong(song),audio:song.audio,duplicate});
  }
  noteSongs(e,player,pulls.filter(song=>!song.duplicate));
  const balance=notes(e,player)+change;
  e.run('INSERT OR REPLACE INTO songbook_notes VALUES(?,?)',player,balance);
  return {pulls,notes:balance};
}

function collectionCounts(e,songs){
  const wanted=JSON.stringify(songs.map(s=>s.aliases));
  return new Map(e.all(`WITH wanted AS (SELECT r.key AS position,a.value AS alias FROM json_each(?) r JOIN json_each(r.value) a),
    owners AS (SELECT position,COUNT(DISTINCT s.player) AS owners FROM wanted w JOIN songbook_alias s ON s.alias=w.alias
      JOIN players p ON p.id=s.player WHERE COALESCE(p.private_collection,0)=0 GROUP BY position),
    wishes AS (SELECT position,COUNT(DISTINCT s.player) AS wishes FROM wanted w JOIN songbook_wishlist s ON s.alias=w.alias GROUP BY position)
    SELECT r.key AS position,COALESCE(owners,0) AS owners,COALESCE(wishes,0) AS wishes FROM json_each(?) r
    LEFT JOIN owners ON owners.position=r.key LEFT JOIN wishes ON wishes.position=r.key`,wanted,wanted).map(({position,owners,wishes})=>[position,{owners,wishes}]));
}

function collectionCountsForKeys(e,player,raw){
  const keys=[...new Set(text(raw,1200).split(','))];
  if(keys.length>50||keys.some(key=>!/^[ol][1-9]\d{0,7}$/.test(key)))fail('Choose up to 50 songs.');
  return collectionCountsByKey(e,player,keys);
}

function collectionCountsByKey(e,player,keys){
  // Probe the requested IDs first instead of scanning all listings or owned aliases.
  const records=e.all(`WITH requested AS (
    SELECT value AS key,substr(value,1,1) AS kind,CAST(substr(value,2) AS INTEGER) AS id FROM json_each(?)
  )
    SELECT r.key,a.alias FROM requested r
    CROSS JOIN songbook_alias a ON r.kind='o' AND a.player=? AND a.owned=r.id
    UNION ALL
    SELECT r.key,a.alias FROM requested r
    CROSS JOIN market_listings m ON r.kind='l' AND m.id=r.id AND m.kind='song' AND m.status='open'
    JOIN song_listed l ON l.token=m.card AND l.seller=m.seller
    JOIN songbook_alias a ON a.player=l.seller AND a.owned=l.owned`,JSON.stringify(keys),player);
  const groups=new Map();
  for(const {key,alias} of records){
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(alias);
  }
  const counts=collectionCounts(e,[...groups.values()].map(aliases=>({aliases:equivalentAliases(aliases)})));
  return {counts:Object.fromEntries([...groups.keys()].map((key,index)=>[key,counts.get(index)]))};
}

// The listing grid always displays these counts. Resolve them in the same
// snapshot so every page needs only one request, even while songs are selling.
export function songMarketPage(e,player,params){
  const section=params.get('section');
  const result=songListingPage(e,player,section,Number(params.get('page')||1),params);
  if(result.rows.length && (section==='market'||section==='listings')){
    const keys=result.rows.map(row=>'l'+row.listing);
    const {counts}=collectionCountsByKey(e,player,keys);
    for(const row of result.rows)Object.assign(row,counts['l'+row.listing]??{owners:0,wishes:0});
  }
  return result;
}

export async function profileSongPage(e,viewer,params,library){
  const player=e.resolvePlayer(params.get('id')),owner=e.player(player);
  const view=params.get('view'),page=integer(Number(params.get('page')||1),1,100000);
  if(!['collection','favorites','wishlist'].includes(view))fail('Unknown song collection.');
  if(view!=='wishlist'&&owner.private_collection&&viewer!==player)return {hidden:true,rows:[],page};
  const {q,type,order,exact}=songFilters(params);
  const oldest=params.get('order')==='oldest';
  if(view==='wishlist'){
    const wishes=e.all('SELECT alias FROM songbook_wishlist WHERE player=?',player).map(r=>r.alias);
    if(!wishes.length)return {rows:[],page};
    const filters={...songFilters(new URLSearchParams({wishlist:'1'})),q,type,order,exact};
    const result=await library({action:'browse',filters,wishlist:wishes,page});
    const counts=collectionCounts(e,result.rows);
    const rows=await Promise.all(result.rows.map(async (song,i)=>({...publicSong(song),index:song.index,key:await selectionKey(song),wishlist:true,...counts.get(i)})));
    return {rows,page,version:result.version,maxPage:Math.max(1,Math.ceil(result.total/20)),hasMore:page*20<result.total};
  }
  const mine=viewer===player;
  const direction=oldest?'ASC':'DESC',offset=(page-1)*20;
  const query=ownedSelect+(view==='favorites'?' AND f.favorite=1':'')+` ORDER BY s.acquired ${direction},s.id ${direction}`;
  const filtered=q||type||order;
  let rows=filtered?e.all(query,player).map(ownedRecording):
    e.all(query+' LIMIT 81 OFFSET ?',player,offset).map(ownedRecording);
  if(filtered){
    rows=rows.filter(song=>matchesSong(song,{q,type,exact}));
    if(['difficulty','popularity'].includes(order))await fillSongMetrics(e,player,rows,library);
    if(order)rows.sort((a,b)=>compareSongs(a,b,order));
    rows=rows.slice(offset,offset+81);
  }
  return {rows:rows.slice(0,20).map(song=>({...publicSong(song),forTrade:song.forTrade,wishlist:song.wishlist,
    ...(mine?{id:song.id,acquired:song.acquired,listed:song.listed,protected:song.protected,favorite:song.favorite,showcased:song.showcased}:{})})),
    through:page-1+Math.ceil(rows.length/20),hasMore:rows.length>20,page};
}

function songOpeningPulls(e,player,opening){
  const receipt=e.one('SELECT result FROM receipts WHERE scope=? AND key=?',player+':songbook-pack',text(opening,100));
  if(!receipt)fail('This song pack opening is no longer available.',404);
  return new Map(JSON.parse(receipt.result).pulls.filter(song=>!song.duplicate).map(song=>[song.id,song]));
}
const sameSongCopy=(a,b)=>a&&b&&a.acquired===b.acquired&&a.title===b.title;

function songBatchQuote(e,player,params){
  const filters=songFilters(params),sortOrder=['anime','artist'].includes(filters.order)?filters.order:'';
  const opening=params.get('opening');
  const pulls=opening===null?null:songOpeningPulls(e,player,opening);
  const rows=[];
  for(const row of songBatchCandidates(e,player,{ids:pulls&&[...pulls.keys()],filters,oldest:params.get('acquired')==='oldest'})){
    const song=storedSong(row.recording);
    if(pulls&&!sameSongCopy(pulls.get(row.id),{acquired:row.acquired,title:song.title}))continue;
    if(!matchesSong(song,filters))continue;
    rows.push({...publicSong(song),id:row.id,acquired:row.acquired});
    if(!sortOrder&&rows.length>SONG_BATCH_LIMIT)break;
  }
  if(sortOrder)rows.sort((a,b)=>compareSongs(a,b,sortOrder));
  return {rows:rows.slice(0,SONG_BATCH_LIMIT),hasMore:rows.length>SONG_BATCH_LIMIT};
}

export async function songbookRequest(e,player,path,url,post,body,key,library,checkSession){
  e.assertAccountUnlocked(player);
  if(path==='songbook'&&!post){
    if(url.searchParams.get('view')==='counts')return collectionCountsForKeys(e,player,url.searchParams.get('keys'));
    if(url.searchParams.get('view')==='batch-sale')return songBatchQuote(e,player,url.searchParams);
    const tail=url.searchParams.get('owned')==='1'&&!url.searchParams.has('view')&&url.searchParams.get('page')==='last';
    let page=tail?1:integer(Number(url.searchParams.get('page')||1),1,100000);
    if(url.searchParams.get('view')==='type-progress'){
      const aliases=e.all('SELECT alias FROM songbook_alias WHERE player=?',player);
      return library({action:'type-progress',series:aliases.map(row=>row.alias)});
    }
    if(url.searchParams.get('view')==='collection'){
      const params=url.searchParams;
      let aliases;
      if(params.has('listing')){
        aliases=marketSongAliases(e,Number(params.get('listing')));
      }else if(params.has('index')){
        const result=await library({action:'redeem',index:integer(Number(params.get('index')),0,1000000),version:text(params.get('version'),1000)});
        const song=result.songs[0];
        if(await selectionKey(song)!==params.get('key'))fail('This selection changed. Choose your song again.',409);
        checkSession();
        aliases=song.aliases;
      }else{
        aliases=e.all('SELECT alias FROM songbook_alias WHERE player=? AND owned=?',player,integer(Number(params.get('id')),1)).map(row=>row.alias);
        if(!aliases.length)fail('Choose a song you own.',404);
      }
      aliases=equivalentAliases(aliases);
      const view=params.get('group')==='wishlist'?'wanted':'owned', friendsOnly=params.get('friends')==='1';
      const scope=e.friends.filter('p.id',player,friendsOnly);
      const people=kind=>`FROM (SELECT DISTINCT player FROM ${kind==='wanted'?'songbook_wishlist':'songbook_alias'} WHERE alias IN (SELECT value FROM json_each(?))) a
        JOIN players p ON p.id=a.player WHERE ${kind==='wanted'?'1':'COALESCE(p.private_collection,0)=0'}${scope.sql}`;
      const args=[JSON.stringify(aliases),...scope.args];
      const counts=e.one(`SELECT (SELECT count(*) ${people('owned')}) AS owned,(SELECT count(*) ${people('wanted')}) AS wanted`,...args,...args);
      const all=e.all(`SELECT p.id,COALESCE(p.display_name,p.name) AS name,p.avatar_card,p.avatar_crop,
        (SELECT level FROM inventory i WHERE i.player=p.id AND i.card=p.avatar_card) AS avatar_level ${people(view)}
        ORDER BY name COLLATE NOCASE,p.id LIMIT 26 OFFSET ?`,...args,(page-1)*25);
      const rows=all.slice(0,25);
      return {rows,counts,view,page,friendsOnly,hasMore:all.length>25,notes:notes(e,player),
        cards:e.catalogStore.cards(rows.map(p=>p.avatar_card).filter(Boolean))};
    }
    const filters=songFilters(url.searchParams);
    const series=url.searchParams.get('series');
    if(url.searchParams.get('owned')==='1'){
      const filtered=Object.values(filters).some(Boolean);
      if(tail&&!filtered)page=Math.max(1,Math.ceil(e.one('SELECT count(*) AS n FROM songbook_owned WHERE player=?',player).n/20));
      let offset=(page-1)*20;
      const direction=url.searchParams.get('acquired')==='oldest'?'ASC':'DESC';
      const ordering=' ORDER BY s.acquired '+direction+', s.id '+direction;
      let rows=filtered?e.all(ownedSelect+ordering,player).map(ownedRecording)
        :e.all(ownedSelect+ordering+' LIMIT 81 OFFSET ?',player,offset).map(ownedRecording);
      if(filtered){
        rows=rows.filter(song=>matchesSong(song,filters)&&matchesSongFlags(song,filters));
        if(['difficulty','popularity'].includes(filters.order))await fillSongMetrics(e,player,rows,library);
        if(filters.order)rows.sort((a,b)=>compareSongs(a,b,filters.order)||b.id-a.id);
        if(tail){page=Math.max(1,Math.ceil(rows.length/20));offset=(page-1)*20;}
        rows=rows.slice(offset,offset+81);
      }
      return {rows:rows.slice(0,20),page,through:page-1+Math.ceil(rows.length/20),hasMore:rows.length>20,notes:notes(e,player)};
    }
    const malIds=series?e.all('SELECT DISTINCT anime_id FROM character_appearances WHERE series_key=? AND anime_id>0',text(series,1000)).map(r=>r.anime_id):[];
    const flags=filters.ownership||filters.favorite||filters.protected||filters.hideProtected
      ?e.all('SELECT a.alias,coalesce(f.favorite,0)+2*coalesce(f.protected,0) AS mask FROM songbook_alias a LEFT JOIN songbook_flags f ON f.player=a.player AND f.owned=a.owned WHERE a.player=?',player)
        .map(row=>[row.alias,row.mask]):[];
    const wishlistFilter=filters.wishlist?e.all('SELECT alias FROM songbook_wishlist WHERE player=?',player).map(r=>r.alias):[];
    const result=series&&!malIds.length?{rows:[],progress:[],total:0}:await library({action:'browse',filters,page,malIds,flags,wishlist:wishlistFilter});
    const keys=[...new Set([...result.rows,...result.progress].flatMap(s=>s.aliases))];
    const aliases=ownership(e,player,keys);
    const wishlist=new Set(e.all('SELECT alias FROM songbook_wishlist WHERE player=? AND alias IN (SELECT value FROM json_each(?))',player,JSON.stringify(keys)).map(row=>row.alias));
    const ownedDetails=new Map(ownedSongs(e,player,[...new Set(aliases.values())]).map(row=>[row.id,row]));
    const owned=s=>s.aliases.some(a=>aliases.has(a));
    const themes=result.progress.filter(s=>s.theme),inserts=result.progress.filter(s=>!s.theme);
    const counts=collectionCounts(e,result.rows);
    const rows=await Promise.all(result.rows.map(async (song,i)=>{
      const id=aliases.get(song.aliases.find(alias=>aliases.has(alias)));
      return {...ownedDetails.get(id),...publicSong(song),...counts.get(i),index:song.index,key:await selectionKey(song),owned:!!id,
        wishlist:song.aliases.some(alias=>wishlist.has(alias)),...(id?{audio:song.audio}:{})};
    }));
    return {rows,
      progress:series?{linked:malIds.length>0,themes:[themes.filter(owned).length,themes.length],inserts:[inserts.filter(owned).length,inserts.length]}:null,
      version:result.version,page,maxPage:Math.max(1,Math.ceil(result.total/20)),hasMore:page*20<result.total,notes:notes(e,player)};
  }
  if(post&&path==='songbook-sell')return e.mutate(player+':songbook-sell',key,body,()=>sellSong(e,player,body));
  if(post&&path==='songbook-sell-batch')return e.mutate(player+':songbook-sell-batch',key,body,()=>{
    if(body.opening!==undefined){
      const pulls=songOpeningPulls(e,player,body.opening);
      if(!Array.isArray(body.items)||body.items.some(item=>!sameSongCopy(pulls.get(item?.id),item)))
        fail('Only new songs from this pack opening can be sold here.',409);
    }
    return sellSongBatch(e,player,body);
  });
  if(!post||!['songbook-pack','songbook-redeem','songbook-flag'].includes(path))fail('Unknown songbook action.',404);
  const exchange=path==='songbook-redeem',scope=player+':'+path;
  const preference=path==='songbook-flag';
  text(key,100);
  const saved=e.one('SELECT input,result FROM receipts WHERE scope=? AND key=?',scope,key);
  if(saved){
    if(saved.input!==JSON.stringify(body))fail('This request ID was used for a different action.',409);
    return JSON.parse(saved.result);
  }
  if(preference&&body.id!=null)return e.mutate(scope,key,body,()=>setFlag(e,player,body));
  if(preference&&body.flag!=='wishlist')fail('Choose a song you own.');
  if(preference&&body.listing!=null)return e.mutate(scope,key,body,()=>setFlag(e,player,body,marketSongAliases(e,body.listing)));
  const count=exchange||preference?1:integer(body.count===undefined?1:body.count,1,100);
  const request=exchange||preference?{action:'redeem',index:integer(body.index,0,1000000),version:text(body.version,1000)}:{action:'pack',count};
  const result=await library(request);
  if((exchange||preference)&&await selectionKey(result.songs[0])!==body.key)fail('This selection changed. Choose your song again.',409);
  checkSession();
  if(preference)return e.mutate(scope,key,body,()=>setFlag(e,player,body,result.songs[0].aliases));
  return e.mutate(scope,key,body,()=>{
    const acquired=acquireSongs(e,player,result.songs,exchange,count);
    return exchange?acquired:{...acquired,opening:key};
  });
}
