import {readAniListExport} from '../public/play-anilist-export.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {playRuntimeFixture} from './play-runtime-fixture.mjs';
import {lobbyDirectoryHTML} from '../public/play-lobby-ui.js';
import {importAnimeList,listAccount} from '../src/play-anime-list.js';
import {compactLibrarySong} from '../public/quiz-library-data.js';
import {PlayLibrary} from '../src/play-library.js';
import {amqAnimeOptions} from '../public/amq-anime-search.js';
import {liveMatchScore,spectatorClip,spectatorView} from '../src/play-spectator.js';
import {watchedRigOwners, watchedWeights, weightedAnimeOrder, watchedRecordings, watchedCandidates, countWatchedCandidates} from '../src/play-watched-selection.js';
import {audioBytes,PLAY_AUDIO_PROTOCOL,PLAY_AUDIO_IV_BYTES} from '../public/play-audio-format.js';
test('Watched weights sum square-root budgets from distinct MAL and AniList shows',()=>{
  const linked=new Map([
    [1,{myanimelist:101,anilist:201}],[2,{myanimelist:102,anilist:202}],
    [3,{myanimelist:103,anilist:203}],[4,{myanimelist:104,anilist:204}],
  ]);
  const weights=watchedWeights([
    {provider:'myanimelist',ids:[101,101,102,103,104]},
    {provider:'anilist',ids:[201]},
    {provider:'anilist',ids:[]}
  ],linked);
  assert.deepEqual([...watchedRigOwners([
    {player:'one',provider:'myanimelist',ids:[101,101,104]},
    {player:'two',provider:'anilist',ids:[201,202]},
  ],linked,[1,2,3])],[[1,['one','two']],[2,['two']],[3,[]]]);
  assert.deepEqual([...weights],[[1,1.5],[2,.5],[3,.5],[4,.5]]);
  assert.deepEqual(weightedAnimeOrder(weights,()=>.5),[1,2,3,4]);
});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('AMQ anime suggestions support contiguous text, sound marks, punctuation and shortest-first order',()=>{
  const titles=["Shakugan no Shana","Shakugan no Shana S","Tōkyō★ESP","Tokyo Mew Mew",
    "Masamune-kun's Revenge R","Majo no Tabitabi","Abc & D"];
  assert.deepEqual(amqAnimeOptions(titles,'shana s'),['Shakugan no Shana S']);
  assert.deepEqual(amqAnimeOptions(titles,'ge r'),["Masamune-kun's Revenge R"]);
  assert.deepEqual(amqAnimeOptions(titles,'TOKYO'),['Tōkyō★ESP','Tokyo Mew Mew']);
  assert.deepEqual(amqAnimeOptions(titles,'tokyo esp'),['Tōkyō★ESP']);
  assert.deepEqual(amqAnimeOptions(titles,'kuns revenge'),["Masamune-kun's Revenge R"]);
  assert.deepEqual(amqAnimeOptions(titles,'shna'),[]);
  assert.deepEqual(amqAnimeOptions(titles,'tōkyō@esp'),['Tōkyō★ESP']);
  assert.deepEqual(amqAnimeOptions(titles,'m',1),['Tokyo Mew Mew']);
  assert.deepEqual(amqAnimeOptions(Array.from({length:30},(_,i)=>'AB '+i),'a').length,25);
});
test('vanilla anime search preserves typed spaces at either edge of a query',()=>{
  const titles=['Hen Semi','The Eminence in Shadow','Yu☆Gi☆Oh!','Yu-Gi-Oh!',
    'W: Wish','Re:␣Hamatora','D.C.: Da Capo','A:B','Emi'];
  assert.deepEqual(amqAnimeOptions(titles,' emi'),['The Eminence in Shadow']);
  assert.deepEqual(amqAnimeOptions(titles,'emi'),['Emi','Hen Semi','The Eminence in Shadow']);
  assert.deepEqual(amqAnimeOptions(titles,' gi oh'),['Yu-Gi-Oh!','Yu☆Gi☆Oh!']);
  assert.deepEqual(amqAnimeOptions(titles,': '),['W: Wish','Re:␣Hamatora','D.C.: Da Capo']);
  assert.deepEqual(amqAnimeOptions(titles,' :'),['D.C.: Da Capo']);
  assert.deepEqual(amqAnimeOptions(titles,'  '),[]);
});
test('spectators get only the sealed clip active within the guessing window',()=>{
  const state={audioSealed:true,phase:'guess',index:1,startsAt:1000,until:1200,audioPool:[
    {round:2,ticket:'upcoming',key:'future key'},{round:null,ticket:'decoy',key:'decoy key'},
    {round:1,ticket:'active',key:'active key'},
  ]};
  assert.equal(spectatorClip(state,999),null);
  assert.deepEqual(spectatorClip(state,1000),{ticket:'active',key:'active key'});
  assert.equal(spectatorClip(state,1200),null);
  assert.equal(spectatorClip({...state,phase:'reveal'},1000),null);
  assert.equal(spectatorClip({...state,audioSealed:false},1000),null);
});
test('spectator scores cover each Arena fixture and never expose an unrevealed answer',()=>{
  const state={id:'match',mode:'2v2-arena',format:'2v2-arena',phase:'guess',index:20,
    songs:Array(60).fill({anime:'Hidden Series',animeTitles:['Hidden Alternate'],audio:'private.mp3'}),
    teams:[99,99,99,99],players:[{id:'1',team:0,name:'A',answers:{anime:'Hidden Answer'}}],
    history:[{index:19,anime:'Previous Series'}],arena:{songsPerFixture:20,rounds:[
      [],[{home:2,away:0,scores:[1,2]},{home:3,away:1,scores:[3,4]}],[],
    ]}};
  const summary=liveMatchScore(state);
  assert.equal(summary.song,21);assert.equal(summary.total,60);assert.equal(summary.round,2);
  assert.deepEqual(summary.scores.map(fixture=>fixture.map(side=>side.value)),[[1,2],[3,4]]);
  assert.equal(spectatorView(state).reveal,null);
  assert.doesNotMatch(JSON.stringify(spectatorView(state)),/Hidden|private/);
  state.phase='reveal';
  state.history.push({index:20,anime:'Now Visible',animeTitles:['Visible Alternate'],song:'Opening',artist:'Artist',
    results:[{id:'1',answers:{anime:'Now Visible'},correct:{anime:true},draft:'ignored'}]});
  const reveal=spectatorView(state).reveal;
  assert.equal(reveal.anime,'Now Visible');
  assert.deepEqual(reveal.animeTitles,['Visible Alternate']);
  assert.deepEqual(reveal.results[0].correct,{anime:true});
  assert.equal(reveal.results[0].draft,undefined);
  const ffa=liveMatchScore({...state,arena:null,format:'lobby-ffa',teams:[7,9],
    players:[{name:'A',team:0},{name:'B',team:1}]});
  assert.deepEqual(ffa.scores[0].map(side=>[side.label,side.value]),[['A',7],['B',9]]);
});
test('Watched draws uniformly by eligible type and then recording for each anime', async () => {
  const types=['Opening 1','ED1','Ending 2','Ending 3','Ending 4','Insert Song','Unknown'];
  const data={groups:types.map((_,i)=>[i]),ngmcRows:types.map((type,i)=>({annId:i===6?2:1,annSongId:i,audio:i+'.mp3',type}))};
  data.ngmcRows.push({...data.ngmcRows[1]});
  const weights=new Map([[1,2],[2,1]]);
  const candidates=watchedCandidates(data,weights,new Set(),new Set(['5.mp3']));
  assert.equal(countWatchedCandidates(data,weights),1);
  assert.equal(candidates.get(1).size,5);
  const options=new Map([[1,[...candidates.get(1).values()]]]);
  const counts=[0,0,0,0,0];
  // Enumerate both choices of type and all four choices of first ending.
  for(let t=0;t<2;t++)for(let ending=0;ending<4;ending++){
    const picks=await watchedRecordings([1],options,1,async(_,url)=>url,
      n=>n===4?ending:n===2?t:0,url=>url);
    counts[picks[0].group]++;
  }
  assert.deepEqual(counts,[4,1,1,1,1]);
});

test('Watched keeps the earliest feasible anime when shared recordings need reassignment',async()=>{
  const recordings = groups => groups.map(group=>({group,source:group}));
  const select = async (lists, count, urls = {}) => {
    const candidates = new Map(lists.map((list,i)=>[i,recordings(list)]));
    const checked = new Set();
    return watchedRecordings([...candidates.keys()],candidates,count,async group=>{
      assert.ok(!checked.has(group),'each recording group is probed at most once');
      checked.add(group);
      return Object.hasOwn(urls,group) ? urls[group] : group;
    },()=>0,url=>url.split('/').at(-1));
  };
  const assignments = result => result.map(({anime,group})=>[anime,group]);
  assert.deepEqual(assignments(await select([['shared','other'],['shared'],['later']],2)),
    [[0,'other'],[1,'shared']]);
  assert.deepEqual(assignments(await select([['a','b'],['b','c'],['a'],['later']],3)),
    [[0,'b'],[1,'c'],[2,'a']]);
  const mirrors = {a:'eu/song.mp3',b:'us/song.mp3',dead:null};
  assert.deepEqual(assignments(await select([['a','dead','extra'],['b'],['later']],2,mirrors)),
    [[0,'extra'],[1,'b']]);
  assert.deepEqual(assignments(await select([['a','dead'],['b'],['later']],2,mirrors)),
    [[0,'a'],[2,'later']]);
});

test('a slow mirror does not block later Watched probes or change playlist order',async()=>{
  const order=Array.from({length:10},(_,i)=>i+1);
  const options=new Map(order.map(id=>[id,[{group:id,source:String(id)}]]));
  options.get(2).push({group:22,source:'fallback'});
  const slow=Promise.withResolvers(), started=[];
  let active=0,peak=0;
  const result=watchedRecordings(order,options,9,async(group,source)=>{
    started.push(group);peak=Math.max(peak,++active);
    if(group===1)await slow.promise;
    else await Promise.resolve();
    active--;
    return group===2?null:source;
  },()=>0,url=>url);
  await new Promise(resolve=>setImmediate(resolve));
  const startedBeforeRelease=started.slice();
  slow.resolve();
  const songs=await result;
  assert.deepEqual(startedBeforeRelease,order.slice(0,9));
  assert.equal(peak,6);
  assert.deepEqual(songs.map(s=>s.group),[1,22,3,4,5,6,7,8,9]);
});
test('AniList imports all chunks, handles repeated entries and preserves provider identity',async()=>{
  const pages=[[{status:'COMPLETED',progress:0,mediaId:5},{status:'PLANNING',progress:0,mediaId:7}],[{status:'CURRENT',progress:2,mediaId:8},{status:'CURRENT',progress:2,mediaId:5}]];
  const result=await importAnimeList('anilist','https://anilist.co/user/Local/animelist',async(url,options)=>{
    assert.equal(url,'https://graphql.anilist.co');
    const {chunk,name}=JSON.parse(options.body).variables;
    assert.equal(name,'Local');
    return Response.json({data:{MediaListCollection:{hasNextChunk:chunk<2,lists:[{entries:pages[chunk-1]}]}}});
  });
  assert.deepEqual(result.ids,[5,8]);assert.equal(result.count,2);
  assert.throws(()=>listAccount('anilist','https://example.org/user/Local'));
  await assert.rejects(
    importAnimeList('anilist','Local',async()=>Response.json(
      {errors:[{status:403,message:'Upstream access denied'}]}, {status:403},
    )),
    error=>error.status===503 && error.message.includes('AniList is refusing imports from Play'),
  );
});
test('Watched imports apply selected statuses in both providers',async()=>{
  const statuses=['onHold','dropped'];
  const mal=await importAnimeList('myanimelist','Local',async url=>Response.json(url.endsWith('offset=0')
    ? [1,2,3,4,6].map(status=>({status,anime_id:status})):[]),statuses);
  assert.deepEqual(mal.ids,[3,4]);
  const entries=['CURRENT','COMPLETED','PAUSED','DROPPED','PLANNING','REPEATING'].map((status,i)=>({status,mediaId:i+1}));
  const fetcher=async()=>Response.json({data:{MediaListCollection:{hasNextChunk:false,lists:[{entries}]}}});
  assert.deepEqual((await importAnimeList('anilist','Local',fetcher,statuses)).ids,[3,4]);
  assert.deepEqual((await importAnimeList('anilist','Local',fetcher,['watching'])).ids,[1,6]);
  await assert.rejects(importAnimeList('anilist','Local',fetcher,[]),/Select at least one/);
});
test('integrated catalogue samples sheet-only and published recordings and updates after unpublishing',async()=>{
  const audio=id=>'https://naedist.animemusicquiz.com/'+id+'.mp3';
  const base=[1,2,3].map(id=>({annSongId:id,amqSongId:id,annId:id,type:'OP',audio:audio(id),title:'Song '+id,artist:'Artist',titles:['Plus '+id]}));
  base[0]=compactLibrarySong({...base[0],artists:[{names:['Group'],members:[
    {names:['Solo Name','Alias Name']},{members:[{names:['Nested Member']}]}
  ]}]},base[0].titles);
  base.push({...base[0],annSongId:10,amqSongId:10,titles:['Plus 10'],audio:audio(10)});
  const sheet={version:'sheet',records:[[0,'Sheet 1','Sheet 1: Encore!'],[0,'Sheet 4']],keys:{'a:1':0,'a:10':0,'f:4.mp3':1},
    recordings:[['Song 1','Artist',1,'OP','1.mp3'],['Song 4','Artist',4,'ED','4.mp3']],
    official:[[5,50,5,'OP','Song 5','Artist',['Official 5']],[6,60,6,'ED','Song 6','Artist',['Metadata only']]]};
  const rows=[1,2,5].map(id=>({sourceIds:{amqSongIds:[id]},audio:audio(id),title:'Song '+id,artist:'Artist',answers:['Quiz '+id]}));
  Object.assign(rows[0],{audio:audio('quiz-1'),title:'Quiz title',artist:'Quiz artist',type:'ED'});
  const core={active:async()=>({version:'base',shards:[0,1]}),shard:async(_,bucket)=>bucket?base.slice(3):base.slice(0,3),
    lookup:async({annSongIds})=>({songs:base.filter(row=>annSongIds.includes(row.annSongId))}),
    assets:{fetch:async req=>Response.json(req.url.endsWith('master-answers.json')?sheet:req.url.endsWith('artist-names.json')?['Seed Member']:{names:[],songs:{},rules:{}})}};
  let version='v1';
  const lib=new PlayLibrary(core,undefined,previous=>previous===version?null:{version,rows:version==='v1'?rows:[]});
  lib.verifiedSource=async url=>url;
  const catalog=await lib.catalog();
  assert.deepEqual(await lib.inventory(),{sourceOrder:'quiz-sheets-amq-plus',total:5,sheets:2,quiz:3,amqPlus:4,quizAdded:3,sheetsAdded:1,amqPlusAdded:1});
  for(const name of ['Solo Name','Alias Name','Nested Member','Seed Member'])assert.ok(catalog.artist.includes(name));
  assert.deepEqual(catalog.coverage,{playableRecordings:5,sheetAdded:1,quizAdded:1,seedArtistNames:1});
  assert.ok(catalog.anime.includes('Metadata only'));
  const sample=await lib.sample('song-artist',5);
  assert.deepEqual(sample.songs.map(s=>s.anime).sort(),['Plus 3','Quiz 1','Quiz 2','Quiz 5','Sheet 4']);
  assert.deepEqual(sample.songs.find(song=>song.anime==='Quiz 1').animeTitles,['Quiz 1']);
  assert.ok(!catalog.anime.includes('Sheet 1: Encore!'));
  const fromQuiz=sample.songs.find(song=>song.anime==='Quiz 1');
  assert.deepEqual([fromQuiz.audio,fromQuiz.title,fromQuiz.artist,fromQuiz.songType],
    [audio('quiz-1'),'Quiz title','Quiz artist','ED']);
  assert.deepEqual(fromQuiz.answers.artist,['Quiz artist']);
  assert.equal((await lib.load()).ngmcRows.length,6);
  lib.verifiedSource=async url=>url===audio('quiz-1')?null:url;
  const fallback=(await lib.sample('song-artist',5)).songs.find(song=>song.anime==='Quiz 1');
  assert.equal(fallback.audio,audio(1));
  assert.equal(fallback.title,'Quiz title');
  version='v2';
  assert.equal((await lib.inventory(true)).quiz,0,'Manual inventory refresh bypasses the quiz recheck interval');
  const refreshed=await lib.catalog();
  assert.notEqual(refreshed.version,catalog.version);
  assert.equal(refreshed.coverage.playableRecordings,4);
  assert.ok(refreshed.anime.includes('Plus 2')&&!refreshed.anime.includes('Quiz 2'));
  assert.deepEqual((await lib.sample('song-artist',4)).songs.find(song=>song.anime==='Sheet 1').animeTitles,['Sheet 1','Sheet 1: Encore!']);
});
test('Play drops unofficial AMQ+ entries and applies official updates to existing catalogues',async()=>{
  const audio=id=>'https://naedist.animemusicquiz.com/official-pool-'+id+'.mp3';
  const plus=[1,2,3,4,5].map(id=>({annSongId:id,amqSongId:id,annId:10+id,type:'OP',audio:audio(id),
    title:'Track '+id,artist:'Artist',titles:['AMQ+ '+id]}));
  const reference={ids:[-1,20,30],ann:{2:20},exact:{'13\ttrack 3\tartist':30},loose:{}};
  const sheet={version:'sheet',records:[[0,'Independent Sheet']],recordings:[['Independent track','Artist',18,'OP','official-pool-8.mp3']],keys:{}};
  const quizzes=[{type:'OP',audio:audio(9),title:'Independent quiz',artist:'Artist',answers:['Independent Quiz'],sourceIds:{annIds:[19]}}];
  const core={active:async()=>({version:'base',shards:[0]}),shard:async()=>plus,
    lookup:async({annSongIds})=>({songs:plus.filter(song=>annSongIds.includes(song.annSongId))}),
    assets:{fetch:async req=>Response.json(req.url.endsWith('artist-names.json')?[]:{names:[],songs:{},rules:{}})}};
  let revision='v1';
  const lib=new PlayLibrary(core,undefined,old=>old?null:{version:'quiz',rows:quizzes},()=>sheet,undefined,
    async()=>({revision,reference:()=>reference}));
  lib.verifiedSource=async url=>url;

  assert.equal((await lib.inventory()).amqPlusExcluded,2);
  const first=await lib.catalog();
  assert.equal(first.coverage.playableRecordings,5);
  const {songs}=await lib.sample('song-artist',5);
  assert.deepEqual(songs.map(song=>song.audio).sort(),[1,2,3,8,9].map(audio));
  assert.ok(!first.anime.includes('AMQ+ 4'));

  revision='v2';
  reference.ids.push(4);
  assert.equal((await lib.inventory(true)).amqPlusExcluded,1);
  const next=await lib.catalog();
  assert.notEqual(next.version,first.version);
  assert.equal(next.coverage.playableRecordings,6);
  assert.ok(next.anime.includes('AMQ+ 4'));
  assert.ok(!next.anime.includes('AMQ+ 5'));
});
test('Play sampling excludes Dubs before counting Watched anime, choosing tracks and checking replacement audio',async()=>{
  const audio=name=>'https://naedist.animemusicquiz.com/'+name+'.mp3';
  const base=[
    {annSongId:390001,amqSongId:390001,annId:1,type:'OP',audio:audio('normal'),title:'Normal',artist:'Artist',titles:['Normal']},
    compactLibrarySong({annSongId:390002,annId:2,songType:'OP',audio:'dub-only.mp3',songName:'Dub Only',songArtist:'Artist',titles:['Dub Only'],songCategory:'Dub'}),
    {annSongId:186,annId:3,type:'OP',audio:audio('7bmfnw'),title:'Legacy Dub',artist:'Artist',titles:['Legacy Dub']},
  ];
  const sheet={version:'sheet',records:[[0,'Sheet Dub']],keys:{'f:sheet-dub.mp3':0},
    recordings:[['Sheet Dub','Artist',4,'OP','sheet-dub.mp3',true]],
    animeLinks:{1:[1001,2001],2:[1002,2002],3:[1003,2003],4:[1004,2004]}};
  const quizzes=[{type:'OP',audio:audio('quiz-dub'),title:'Quiz Dub',artist:'Artist',answers:['Quiz Dub'],isDub:true}];
  const core={active:async()=>({version:'base',shards:[0]}),shard:async()=>base,
    lookup:async({annSongIds})=>({songs:base.filter(row=>annSongIds.includes(row.annSongId))}),
    assets:{fetch:async req=>Response.json(req.url.endsWith('artist-names.json')?[]:{names:[],songs:{},rules:{}})}};
  const lib=new PlayLibrary(core,undefined,previous=>previous?null:{version:'quiz',rows:quizzes},()=>sheet);
  const checked=[];
  lib.verifiedSource=async url=>{checked.push(url);return url;};
  const lists=[{provider:'myanimelist',ids:[1001,1002,1003,1004]}];
  assert.equal(base[1].isDub,true);
  assert.equal((await lib.load()).ngmcRows.length,1);
  assert.equal(await lib.watchedAnimeCount(lists,true),1);
  for(const picked of [await lib.sample('song-artist',1),await lib.sample('song-artist',1,null,lists),await lib.sample('song-artist',1,[])]){
    assert.deepEqual(picked.songs.map(song=>song.audio),[audio('normal')]);
    assert.deepEqual(picked.decoys,[]);
  }
  assert.ok(checked.every(url=>url===audio('normal')));
});

test('multiplayer Workers authenticate sockets, form all formats, preload, score and survive reconnect through the proxy',async t=>{
  const gate=Promise.withResolvers();
  t.after(()=>gate.resolve());
  const mf=await playRuntimeFixture({beforeAudio:id=>id===4?gate.promise:undefined});t.after(()=>mf.dispose());
  const base='http://game',cookies=[];
  const watchPath=id=>base+'/api/play-watch?match='+id;
  const upgrade={Upgrade:'websocket',Origin:base};
  const slow=await (await mf.dispatchFetch(base+'/api/__slow-setup')).json();
  assert.match(slow.result.setupError,/timed out/);
  assert.equal(slow.created,false);
  for(let i=1;i<=8;i++){const response=await mf.dispatchFetch(base+'/api/__test-session?id='+i);assert.equal(response.status,200,await response.clone().text());cookies.push((await response.json()).cookie);}
  const connect=async(i,match='',proxy=false)=>{
    let r=await mf.dispatchFetch(base+(proxy?'/api/__fake-proxy':'/api/play-connect')+('?protocol='+PLAY_AUDIO_PROTOCOL+(match?'&match='+match:'')),{headers:{Upgrade:'websocket',Cookie:cookies[i],Origin:proxy?'https://amqtours.app':base}});
    for(let tries=0;r.status===429&&tries<3;tries++){await sleep(1100);r=await mf.dispatchFetch(base+(proxy?'/api/__fake-proxy':'/api/play-connect')+('?protocol='+PLAY_AUDIO_PROTOCOL+(match?'&match='+match:'')),{headers:{Upgrade:'websocket',Cookie:cookies[i],Origin:proxy?'https://amqtours.app':base}});}
    assert.equal(r.status,101,r.status===101?'':await r.text());const ws=r.webSocket;const messages=[];let revision=0;ws.addEventListener('message',e=>{
      const msg=JSON.parse(e.data);
      if(msg.type==='manifest'||msg.type==='audio-replaced')revision=msg.revision||0;
      if(msg.state?.preparingClip&&msg.state.playback&&msg.state.players.some(p=>p.id===msg.state.me&&!p.audioReady))
        ws.send(JSON.stringify({type:'clip-ready',index:msg.state.index,revision}));
      if(msg.state?.phase==='guess'&&msg.state.now<msg.state.startsAt)return;
      messages.push(msg);
    });ws.accept();
    const wait=async predicate=>{for(let n=0;n<250;n++){const found=messages.find(predicate);if(found)return found;await sleep(20);}throw Error('No matching socket message: '+JSON.stringify(messages.slice(-4)));};
    t.after(()=>{if(ws.readyState===1)ws.close();});return {ws,messages,wait,send:value=>ws.send(JSON.stringify(value))};
  };
  const host=await connect(0),visitor=await connect(1);
  assert.equal((await mf.dispatchFetch(base+'/api/host/play-sheet',{headers:{Cookie:cookies[0]}})).status,401);
  const inventoryURL=base+'/api/host/play-library';
  await mf.dispatchFetch(base+'/api/__legacy-song-reports');
  const hostReport=body=>mf.dispatchFetch(inventoryURL,{method:'POST',
    headers:{Authorization:'Bearer local-only-test-host-token-123456789','Content-Type':'application/json'},body:JSON.stringify(body)});
  const freshMissing=await (await hostReport({view:'missing-songs'})).json();
  assert.notEqual(freshMissing.version,'legacy');
  assert.ok(freshMissing.songs.every(song=>song.id!==999999));
  const freshExtras=await (await hostReport({view:'coverage-songs',list:'extras'})).json();
  assert.ok(freshExtras.songs.every(song=>!song.sources.includes('AMQ+')));
  const freshFailures=await (await hostReport({view:'broken-links',action:'report'})).json();
  assert.notEqual(freshFailures.job.id,'legacy');
  assert.deepEqual(freshFailures.songs.map(song=>song.amqId),[1001]);
  assert.equal(freshFailures.count,1);
  assert.equal((await mf.dispatchFetch(inventoryURL,{headers:{Cookie:cookies[0]}})).status,401);
  const inventoryResponse=await mf.dispatchFetch(inventoryURL,{headers:{Authorization:'Bearer local-only-test-host-token-123456789'}});
  assert.equal(inventoryResponse.status,200);
  const inventory=await inventoryResponse.json();
  assert.ok(inventory.total>=inventory.amqPlus && inventory.amqPlus>0);
  const registerUrl=base+'/api/host/play-register-amq';
  const exportData={export:[{annSongId:999999,songInfo:{animeNames:{romaji:'Registration test anime'},allAlternativeAnswers:['Registration test alias']}}]};
  const registerRequest={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(exportData)};
  assert.equal((await mf.dispatchFetch(registerUrl,registerRequest)).status,401);
  registerRequest.headers.Authorization='Bearer local-only-test-host-token-123456789';
  const registered=await mf.dispatchFetch(registerUrl,registerRequest);
  assert.equal(registered.status,200,await registered.clone().text());
  assert.deepEqual(await registered.json(),{updated:1,skipped:0,registered:1});
  const afterRegistration=await (await mf.dispatchFetch(inventoryURL,{headers:registerRequest.headers})).json();
  assert.equal(afterRegistration.registeredAnswers,1);
  assert.equal(afterRegistration.registeredMatches,0);
  assert.equal(afterRegistration.total,inventory.total);
  const refreshRequest={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:'official'})};
  assert.equal((await mf.dispatchFetch(inventoryURL,refreshRequest)).status,401);
  refreshRequest.headers.Authorization='Bearer local-only-test-host-token-123456789';
  const updated=await (await mf.dispatchFetch(inventoryURL,refreshRequest)).json();
  assert.equal(updated.version,'20990101000000-1');
  const refreshedInventory=await (await mf.dispatchFetch(inventoryURL,{headers:refreshRequest.headers})).json();
  assert.equal(refreshedInventory.coverage.checkedAt,updated.checkedAt);
  assert.equal(refreshedInventory.coverage.officialVersion,updated.version);
  const missingRequest={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({view:'missing-songs'})};
  const auditRequest={...missingRequest,body:JSON.stringify({view:'broken-links'})};
  assert.equal((await mf.dispatchFetch(inventoryURL,auditRequest)).status,401);
  const auditResponse=await mf.dispatchFetch(inventoryURL,{...auditRequest,headers:refreshRequest.headers});
  assert.equal(auditResponse.status,200);
  assert.ok(Array.isArray((await auditResponse.json()).songs));
  assert.equal((await mf.dispatchFetch(inventoryURL,missingRequest)).status,401);
  missingRequest.headers.Authorization=refreshRequest.headers.Authorization;
  const missingResponse=await mf.dispatchFetch(inventoryURL,missingRequest);
  assert.equal(missingResponse.status,200);
  const missingList=await missingResponse.json();
  assert.equal(missingList.version,refreshedInventory.coverage.listVersion);
  assert.equal(missingList.songs.length,refreshedInventory.coverage.remaining);
  assert.equal(missingList.songs.filter(song=>song.eligible).length,refreshedInventory.coverage.eligible);
  const gapsRequest={...missingRequest,body:JSON.stringify({view:'coverage-songs',list:'missing',facets:true})};
  const extrasRequest={...missingRequest,body:JSON.stringify({view:'coverage-songs',list:'extras',facets:true})};
  assert.equal((await mf.dispatchFetch(inventoryURL,{...extrasRequest,headers:{'Content-Type':'application/json'}})).status,401);
  const gapsResponse=await mf.dispatchFetch(inventoryURL,gapsRequest);
  assert.equal(gapsResponse.status,200,await gapsResponse.clone().text());
  const gaps=await gapsResponse.json();
  assert.equal(gaps.total,refreshedInventory.coverage.remaining+refreshedInventory.coverage.noPlayableAudio);
  const extrasResponse=await mf.dispatchFetch(inventoryURL,extrasRequest);
  assert.equal(extrasResponse.status,200,await extrasResponse.clone().text());
  const extras=await extrasResponse.json();
  assert.equal(extras.total,refreshedInventory.coverage.playOnly);
  assert.ok(extras.songs.every(song=>song.sources.length));
  const listUpdate=(body,cookie)=>mf.dispatchFetch(base+'/api/play-anime-list',{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
  const listBody={provider:'myanimelist',username:'https://myanimelist.net/animelist/Local'};
  assert.equal((await listUpdate(listBody)).status,401);
  const entries=['CURRENT','REPEATING','COMPLETED','PAUSED','DROPPED','PLANNING'].map((status,i)=>({status,mediaId:i+1,notes:'private',media:{idMal:99}}));
  const exported={type:'ANIME',User:{name:'Local'},MediaListCollection:{lists:[{entries},{entries:[entries[0]]}]}};
  const file=readAniListExport(JSON.stringify(exported));
  assert.deepEqual(file,{name:'Local',groups:{watching:[1,2],completed:[3],onHold:[4],dropped:[5]}});
  assert.throws(()=>readAniListExport(JSON.stringify({...exported,type:'MANGA'})),/anime list export/);
  assert.throws(()=>readAniListExport('invalid'),/valid AniList JSON/);
  const upload={provider:'anilist-export',statuses:['watching']};
  const imported=await listUpdate({...upload,file},cookies[7]);
  assert.equal(imported.status,200,await imported.clone().text());
  const importedSummary=(await imported.json()).animeList;
  assert.equal(importedSummary.count,2);
  assert.equal(importedSummary.provider,'anilist');
  assert.equal(importedSummary.source,'export');
  assert.equal(importedSummary.groups,undefined);
  assert.equal(importedSummary.ids,undefined);
  assert.equal((await listUpdate({...upload,file:{groups:{}}},cookies[7])).status,400);
  const refiltered=await listUpdate({...upload,statuses:['completed']},cookies[7]);
  assert.equal((await refiltered.json()).animeList.count,1);
  host.send({type:'lobby-create',format:'lobby-team',seconds:30,songs:1,guessFields:[]});
  await host.wait(m=>m.type==='error'&&m.message.includes('at least one'));
  host.send({type:'lobby-create',format:'lobby-team',seconds:30,songs:1,pool:'watched',guessFields:['artist','song']});
  const watchedLobby=await host.wait(m=>m.type==='lobby'&&m.pool==='watched'&&m.watchedPool?.eligible===0);
  assert.deepEqual(watchedLobby.guessFields,['song','artist']);
  const directoryEntry=message=>message.lobbies?.find(room=>room.code===watchedLobby.code);
  const listedWatched=await visitor.wait(message=>directoryEntry(message));
  assert.deepEqual(directoryEntry(listedWatched).guessFields,['song','artist']);
  assert.match(lobbyDirectoryHTML(listedWatched.lobbies,'one-team',true,String),/Guess Song · Artist</);

  host.send({type:'lobby-settings',format:'lobby-team',seconds:30,songs:1,pool:'watched'});
  const defaultListing=await visitor.wait(message=>directoryEntry(message)?.guessFields?.length===3);
  assert.match(lobbyDirectoryHTML(defaultListing.lobbies,'one-team',true,String),/Guess Anime · Song · Artist</);
  host.send({type:'lobby-password',password:'test-room'});
  const lockedListing=await visitor.wait(message=>directoryEntry(message)?.locked);
  assert.equal(directoryEntry(lockedListing).guessFields,undefined);
  assert.doesNotMatch(lobbyDirectoryHTML(lockedListing.lobbies,'one-team',true,String),/play-directory-guesses/);
  host.send({type:'lobby-password',password:''});
  await visitor.wait(message=>visitor.messages.indexOf(message)>visitor.messages.indexOf(lockedListing)&&directoryEntry(message)?.guessFields?.length===3);
  host.send({type:'lobby-start'});
  await host.wait(m=>m.type==='error'&&m.message.includes('Import'));
  const linked=await listUpdate(listBody,cookies[0]);assert.equal(linked.status,200,await linked.clone().text());
  assert.equal((await linked.json()).animeList.count,1);
  // Replace the host's MAL list (anime 3) with an AniList export. Only anime 4
  // is selected because anime 5 is still Watching.
  const switched=await listUpdate({...upload,statuses:['completed'],file:{
    name:'Local',groups:{watching:[2005],completed:[2004],onHold:[],dropped:[]},
  }},cookies[0]);
  assert.equal(switched.status,200,await switched.clone().text());
  const summary=(await switched.json()).animeList;
  assert.equal(summary.source,'export');
  assert.equal(summary.count,1);
  assert.equal(summary.ids,undefined);
  assert.equal((await listUpdate({...listBody,username:'Wide'},cookies[1])).status,200);
  visitor.send({type:'lobby-join',code:watchedLobby.code});
  await host.wait(m=>m.type==='lobby'&&m.players.length===2&&m.watchedPool?.eligible===40);
  visitor.send({type:'lobby-leave'});
  await host.wait(m=>m.type==='lobby'&&m.players.length===1&&m.watchedPool?.eligible===1);
  host.send({type:'lobby-start'});
  try{
    const checking=await host.wait(m=>m.type==='preparing'&&m.progress.stage==='songs');
    assert.deepEqual(checking.progress,{stage:'songs',done:0,total:1});
    assert.ok(!visitor.messages.some(m=>m.type==='preparing'&&m.match===checking.match));
  }finally{gate.resolve();}
  const watchedMatch=await host.wait(m=>m.type==='matched');
  const watchedScore=await mf.dispatchFetch(watchPath(watchedMatch.match),{headers:{Cookie:cookies[4]}});
  assert.equal(watchedScore.status,200);
  assert.equal((await watchedScore.json()).unit,'Points');
  const watchedInfo=await (await mf.dispatchFetch(base+'/api/__fixture-info?match='+watchedMatch.match)).json();
  assert.deepEqual(watchedInfo.animeIds,[4]);
  assert.equal(watchedInfo.song.title,'Song 4');
  const ownState=await (await mf.dispatchFetch(base+'/api/play-state',{headers:{Cookie:cookies[0]}})).json();
  assert.deepEqual(ownState.animeList,summary);
  host.send({type:'lobby-leave'});
  await host.wait(m=>m.type==='idle'&&host.messages.indexOf(m)>host.messages.indexOf(watchedMatch));
  host.messages.length=0;visitor.messages.length=0;
  host.send({type:'lobby-create',format:'lobby-ngmc',password:'private-room'});
  const lobby=await host.wait(m=>m.type==='lobby');
  const listed=await visitor.wait(m=>m.type==='idle'&&m.lobbies?.some(r=>r.code===lobby.code));
  assert.deepEqual(Object.keys(listed.lobbies[0]).sort(),['code','format','host','locked','players','pool']);
  assert.ok(listed.lobbies[0].locked);
  visitor.send({type:'lobby-join',code:lobby.code,password:'wrong'});
  await visitor.wait(m=>m.type==='error'&&m.message.includes('password'));
  visitor.send({type:'lobby-join',code:lobby.code,password:'private-room'});
  await visitor.wait(m=>m.type==='lobby'&&m.players.length===2);
  visitor.send({type:'lobby-password',password:''});
  await visitor.wait(m=>m.type==='error'&&m.message.includes('host'));
  host.send({type:'lobby-start'});
  await host.wait(m=>m.type==='error');
  host.send({type:'lobby-password',password:''});
  await visitor.wait(m=>m.type==='lobby'&&!m.locked);
  visitor.send({type:'lobby-leave'});await host.wait(m=>m.type==='lobby'&&!m.locked&&m.players.length===1);
  host.send({type:'lobby-leave'});await host.wait(m=>m.type==='idle'&&m.lobbies?.length===0&&host.messages.indexOf(m)>host.messages.indexOf(lobby));
  const privateQueues=[host,visitor,await connect(2),await connect(3)];
  for(const socket of privateQueues)socket.messages.length=0;
  host.send({type:'lobby-create',format:'lobby-arena',pool:'random'});
  await host.wait(m=>m.type==='error'&&m.message.includes('retired'));
  visitor.send({type:'join',mode:'2v2-arena',format:'2v2-arena',pool:'watched'});
  await visitor.wait(m=>m.type==='error'&&m.message.includes('retired'));
  host.send({type:'lobby-create',format:'lobby-ffa',songs:20,seconds:20});
  const privateLobby=await host.wait(m=>m.type==='lobby'&&m.format==='lobby-ffa');
  for(const socket of privateQueues.slice(1)){
    socket.send({type:'lobby-join',code:privateLobby.code});
    await socket.wait(m=>m.type==='lobby'&&m.code===privateLobby.code);
    socket.send({type:'lobby-ready',ready:true});
  }
  await host.wait(m=>m.type==='lobby'&&m.players.length===4&&m.players.slice(1).every(p=>p.ready)&&m.songs===20);
  host.send({type:'lobby-password',password:'private-match'});
  await host.wait(m=>m.type==='lobby'&&m.locked&&m.players.length===4);
  host.send({type:'lobby-start'});
  const {match:privateId}=await host.wait(m=>m.type==='matched');
  const privateRoom=await connect(0,privateId);
  const {state:privateMatch}=await privateRoom.wait(m=>m.type==='state');
  assert.equal(privateMatch.format,'lobby-ffa');
  assert.equal(privateMatch.total,20);
  assert.equal(privateMatch.lobby.code,privateLobby.code);
  assert.equal(privateMatch.lobby.seconds,20);
  assert.equal(privateMatch.readyDeadline,undefined);
  const liveOverview=async cookie=>(await mf.dispatchFetch(base+'/api/play-live?overview=1',{headers:cookie?{Cookie:cookie}:{}})).json();
  const protectedMatch=(await liveOverview(cookies[4])).matches.find(match=>match.format==='lobby-ffa');
  assert.equal(protectedMatch.locked,true);
  assert.equal(protectedMatch.id,null);
  assert.equal(protectedMatch.roster,undefined);
  assert.equal((await mf.dispatchFetch(watchPath(privateId),{headers:{Cookie:cookies[0]}})).status,404);
  assert.equal((await mf.dispatchFetch(watchPath(privateId),{headers:{...upgrade,Cookie:cookies[4]}})).status,404);
  const unlock=(cookie,password)=>mf.dispatchFetch(base+'/api/play-watch-unlock',{method:'POST',
    headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify({code:protectedMatch.lobbyCode,password})});
  assert.equal(protectedMatch.lobbyCode,privateLobby.code);
  assert.equal((await unlock(null,'private-match')).status,401);
  assert.equal((await unlock(cookies[4],'wrong')).status,403);
  assert.deepEqual(await (await unlock(cookies[4],'private-match')).json(),{match:privateId});
  assert.equal((await mf.dispatchFetch(watchPath(privateId),{headers:{Cookie:cookies[4]}})).status,200);
  assert.equal((await mf.dispatchFetch(watchPath(privateId),{headers:{Cookie:cookies[6]}})).status,404);
  for(const socket of privateQueues){
    const after=socket.messages.length;
    socket.send({type:'lobby-leave'});
    await socket.wait(m=>m.type==='idle'&&socket.messages.indexOf(m)>=after);
    socket.ws.close();
  }
  privateRoom.ws.close();
  const guest=await mf.dispatchFetch(base+'/api/play-connect',{headers:{Upgrade:'websocket',Origin:base}});assert.equal(guest.status,401);
  const cross=await mf.dispatchFetch(base+'/api/play-connect',{headers:{Upgrade:'websocket',Cookie:cookies[0],Origin:'https://wrong.test'}});assert.equal(cross.status,403);
  const madeUp=await mf.dispatchFetch(base+'/api/play-connect?match='+crypto.randomUUID(),{headers:{Upgrade:'websocket',Cookie:cookies[0],Origin:base}});assert.equal(madeUp.status,403);
  const wide={...listBody,username:'Wide'};
  for(const cookie of cookies.slice(0,2))assert.equal((await listUpdate(wide,cookie)).status,200);
  const watchedA=await connect(0),randomB=await connect(1);
  watchedA.send({type:'join',mode:'song-artist',format:'1v1',pool:'watched'});
  await watchedA.wait(m=>m.type==='queued'&&m.pool==='watched');
  randomB.send({type:'join',mode:'song-artist',format:'1v1'});
  await randomB.wait(m=>m.type==='queued'&&m.counts['1v1-watched']===1&&m.counts['1v1']===1);
  randomB.send({type:'join',mode:'song-artist',format:'1v1',pool:'watched'});
  const {match:watchedId}=await watchedA.wait(m=>m.type==='matched'&&m.pool==='watched');
  const distinct=(await(await mf.dispatchFetch(base+'/api/__fixture-info?match='+watchedId)).json()).animeIds;
  assert.equal(distinct.length,20);
  assert.equal(new Set(distinct).size,20);
  const watchedRoom=await connect(0,watchedId);
  const watchedRoomB=await connect(1,watchedId);
  const queuePositions=[watchedA.messages.length,randomB.messages.length];
  for(const r of [watchedRoom,watchedRoomB])r.send({type:'leave'});
  await Promise.all([watchedA,randomB].map((q,i)=>
    q.wait(m=>m.type==='idle'&&q.messages.indexOf(m)>=queuePositions[i])));
  for(const socket of [watchedRoom,watchedRoomB,watchedA,randomB])socket.ws.close();
  const rankedQueues=[];
  for(let i=0;i<8;i++){
    if(i>=2&&i<7)assert.equal((await listUpdate(wide,cookies[i])).status,200);
    const connection=await connect(i);
    rankedQueues.push(connection);
    connection.send({type:'join',mode:'ngmc-ranked',format:'ngmc-ranked',pool:'watched'});
  }
  const {match:rankedId}=await rankedQueues[0].wait(m=>m.type==='matched'&&m.pool==='watched'&&m.format==='ngmc-ranked');
  const live=async()=>await(await mf.dispatchFetch(base+'/api/play-live',{headers:{Cookie:cookies[0]}})).json();
  const badge=await(await mf.dispatchFetch(base+'/api/play-live?inbox=1',{headers:{Cookie:cookies[0]}})).json();
  assert.ok(Number.isInteger(badge.inboxUnread));
  const guestBadge=await(await mf.dispatchFetch(base+'/api/play-live?inbox=1')).json();
  assert.equal(guestBadge.inboxUnread,undefined);
  const playing=await live();
  assert.equal(playing.online,8);
  assert.equal(playing.waiting,0);
  assert.ok(playing.matches.some(m=>m.format==='ngmc-ranked'&&m.pool==='watched'&&m.players===8));
  const overview=await liveOverview(cookies[0]);
  assert.deepEqual(overview.counts,{});
  assert.equal(overview.onlinePlayers.length,8);
  assert.ok(overview.onlinePlayers.every(player=>player.status==='playing'&&player.name.startsWith('Local Player')));
  assert.equal(overview.onlinePlayers[0].avatar.level,2);
  const matchup=overview.matches.find(match=>match.id===rankedId);
  assert.equal(matchup.roster.length,8);
  assert.deepEqual([0,1].map(team=>matchup.roster.filter(player=>player.team===team).length),[4,4]);
  const publicOverview=await liveOverview();
  assert.equal(publicOverview.onlinePlayers,undefined);
  assert.ok(publicOverview.matches.every(match=>match.id===undefined&&match.roster===undefined));
  const observer=(await (await mf.dispatchFetch(base+'/api/__test-session?id=9')).json()).cookie;
  const presence=async(tab,idle,quiz=false,hidden=false,spectating=false)=>mf.dispatchFetch(base+'/api/play-live?'+new URLSearchParams({
    tab,idle:String(idle),quiz:quiz?'1':'0',hidden:hidden?'1':'0',spectating:spectating?'1':'0',presence:'1',
  }),{headers:{Cookie:observer}});
  const observerStatus=async()=>(await liveOverview(cookies[0])).onlinePlayers.find(p=>p.id==='9')?.status;
  const background=crypto.randomUUID(),foreground=crypto.randomUUID();
  await presence(background,180_500,true,true);
  assert.equal(await observerStatus(),'afk');
  await presence(foreground,0);
  assert.equal(await observerStatus(),'browsing');
  await presence(foreground,0,true);
  await presence(background,180_500,false,true);
  assert.equal(await observerStatus(),'quiz');
  await presence(foreground,0,false,false,true);
  assert.equal(await observerStatus(),'spectating');
  await presence(foreground,180_500,false,true,true);
  assert.equal(await observerStatus(),'afk');
  await presence(foreground,0);
  assert.equal(await observerStatus(),'browsing');
  assert.equal((await mf.dispatchFetch(watchPath(rankedId))).status,401);
  assert.equal((await mf.dispatchFetch(watchPath(rankedId),{headers:{...upgrade,Origin:'https://wrong.test',Cookie:observer}})).status,403);
  const fetchScore=async()=>await (await mf.dispatchFetch(watchPath(rankedId),{headers:{Cookie:observer}})).json();
  const summaryScore=await fetchScore();
  assert.equal(summaryScore.song,1);assert.equal(summaryScore.total,35);assert.equal(summaryScore.unit,'Lives');
  assert.equal(summaryScore.spectatorCount,0);
  assert.deepEqual(summaryScore.scores[0].map(side=>side.value),[5,5]);
  assert.deepEqual(summaryScore.playerOrder,['1','2','3','4','5','6','7','8']);
  const rankedPlayer=await connect(0,rankedId);
  const rankedOther=await connect(1,rankedId);
  const watchResponse=await mf.dispatchFetch(base+'/api/__fake-watch-proxy?match='+rankedId,
    {headers:{...upgrade,Origin:'https://amqtours.app',Cookie:observer}});
  assert.equal(watchResponse.status,101);
  const watcher=watchResponse.webSocket, observed=[];
  watcher.addEventListener('message',event=>observed.push(JSON.parse(event.data)));
  watcher.accept();
  t.after(()=>{if(watcher.readyState===1)watcher.close();});
  await rankedPlayer.wait(m=>m.type==='chat-message'&&m.row.body==='Local Player 9 started spectating.');
  assert.equal((await fetchScore()).spectatorCount,1);
  watcher.send(JSON.stringify({type:'chat-send',body:'Good luck!'}));
  const spectatorMessage=await rankedPlayer.wait(m=>m.type==='chat-message'&&m.row.body==='Good luck!');
  assert.equal(spectatorMessage.row.player,'play-spectators:9');
  assert.equal(spectatorMessage.row.name,'Local Player 9');
  rankedPlayer.send({type:'chat-send',body:'Thanks!'});
  for(let i=0;i<25&&!observed.some(m=>m.row?.body==='Thanks!');i++)await sleep(20);
  assert.ok(observed.some(m=>m.row?.body==='Thanks!'));
  const retired=await mf.dispatchFetch(watchPath(rankedId),{headers:{...upgrade,Cookie:cookies[0]}});
  assert.equal(retired.status,101);
  const readonly=retired.webSocket, closed=Promise.withResolvers();
  readonly.addEventListener('close',event=>closed.resolve(event.code),{once:true});
  readonly.accept();
  assert.equal((await fetchScore()).spectatorCount,2);
  readonly.send(JSON.stringify({type:'leave'}));
  assert.equal(await Promise.race([closed.promise,sleep(1000).then(()=>null)]),1008);
  assert.equal((await fetchScore()).spectatorCount,1);
  const rankedInfo=await(await mf.dispatchFetch(base+'/api/__fixture-info?match='+rankedId)).json();
  assert.equal(rankedInfo.animeIds.length,35);
  assert.equal(new Set(rankedInfo.animeIds).size,35);
  await mf.dispatchFetch(base+'/api/__fixture-final-song?match='+rankedId);
  for(let i=0;i<25&&!observed.some(m=>m.state?.reveal);i++)await sleep(20);
  const initial=observed[0].state;
  assert.equal(initial.reveal,null);
  assert.ok(initial.players.every(player=>!player.left));
  const revealed=observed.find(m=>m.state?.reveal).state;
  assert.equal(revealed.reveal.song,35);
  assert.match(revealed.reveal.anime,/Anime/);
  assert.equal(revealed.reveal.results.length,8);
  await mf.dispatchFetch(base+'/api/__expire?match='+rankedId);
  for(let i=0;i<25&&!observed.some(m=>m.state?.phase==='finished');i++)await sleep(20);
  assert.ok(observed.some(m=>m.state?.phase==='finished'));
  assert.ok(observed.every(event=>['spectator','chat-history','chat-message'].includes(event.type)));
  assert.doesNotMatch(JSON.stringify(observed),/audioPool|playback|decoys|ballot|ticket|draft/i);
  watcher.send(JSON.stringify({type:'chat-send',body:'Good game!'}));
  await rankedPlayer.wait(m=>m.row?.body==='Good game!');
  rankedPlayer.send({type:'leave'});
  await rankedOther.wait(m=>m.row?.body==='Local Player 1 left the lobby.');
  for(let i=0;i<25&&!observed.some(m=>m.row?.body==='Local Player 1 left the lobby.');i++)await sleep(20);
  assert.ok(observed.some(m=>m.row?.body==='Local Player 1 left the lobby.'));
  watcher.close();
  await rankedOther.wait(m=>m.row?.body==='Local Player 9 stopped spectating.');
  rankedPlayer.ws.close();rankedOther.ws.close();
  const rankingBase=base+'/api/play-rankings?format=ngmc-ranked';
  const watchedRankings=await(await mf.dispatchFetch(rankingBase+'&pool=watched')).json();
  const randomRankings=await(await mf.dispatchFetch(rankingBase+'&pool=random')).json();
  assert.equal(watchedRankings.rows.length,8);
  assert.deepEqual(watchedRankings.rows.map(row=>row.id).sort(),initial.players.map(player=>player.id).sort());
  assert.deepEqual(watchedRankings.rows[0].record,[0,0,1]);
  assert.equal(randomRankings.rows.length,0);
  const friendsPath=rankingBase+'&pool=watched&friends=1';
  assert.equal((await mf.dispatchFetch(friendsPath)).status,401);
  const addFriend=(viewer,player)=>mf.dispatchFetch(base+'/api/friend-set',{
    method:'POST',headers:{Cookie:cookies[viewer-1],'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
    body:JSON.stringify({player,added:true}),
  });
  for (const [viewer,player] of [[1,'2'],[3,'1']]) {
    const result=await addFriend(viewer,player);
    assert.equal(result.status,200,await result.clone().text());
  }
  const friendsResponse=await mf.dispatchFetch(friendsPath,{headers:{Cookie:cookies[0]}});
  assert.equal(friendsResponse.status,200,await friendsResponse.clone().text());
  const friendRankings=await friendsResponse.json();
  assert.equal(friendRankings.friendsOnly,true);
  assert.deepEqual(friendRankings.rows,watchedRankings.rows.filter(row=>['1','2'].includes(row.id)));
  assert.deepEqual(friendRankings.own,watchedRankings.rows.find(row=>row.id==='1'));
  const offPage=await(await mf.dispatchFetch(rankingBase+'&pool=watched&page=1',{headers:{Cookie:cookies[0]}})).json();
  assert.deepEqual(offPage.rows,[]);
  assert.deepEqual(offPage.own,friendRankings.own);
  assert.equal(watchedRankings.own,null);
  assert.ok(!(await live()).matches.some(m=>m.format==='ngmc-ranked'&&m.pool==='watched'));
  const rankedHistory=await(await mf.dispatchFetch(base+'/api/play-history?match='+rankedId,{headers:{Cookie:cookies[0]}})).json();
  assert.deepEqual(rankedHistory.songs[0].lobbyScore,{correct:0,total:8});
  const settlementPath=base+'/api/host/play-review?match='+rankedId+'&view=settlement';
  assert.equal((await mf.dispatchFetch(settlementPath)).status,401);
  const settlement=await(await mf.dispatchFetch(settlementPath,{headers:{Authorization:'Bearer local-only-test-host-token-123456789'}})).json();
  assert.equal(settlement.ratingReceipt.players.length,8);
  assert.equal(settlement.creditReceipt.players.length,8);
  const migrate=base+'/api/host/play-review-balanced-ratings';
  assert.equal((await mf.dispatchFetch(migrate)).status,401);
  const applyBalanced=async()=>await(await mf.dispatchFetch(migrate,{method:'POST',
    headers:{Authorization:'Bearer local-only-test-host-token-123456789','Content-Type':'application/json'},body:JSON.stringify({apply:true})})).json();
  const migration=await applyBalanced();
  assert.ok(migration.appliedAt,JSON.stringify(migration.error));
  assert.ok(migration.updates.some(g=>g.id===rankedId&&g.pool==='watched'));
  assert.deepEqual(await applyBalanced(),migration);
  for(const q of rankedQueues)q.send({type:'join',mode:'ngmc-ranked',format:'ngmc-ranked',pool:'watched'});
  const abortId=(await rankedQueues[0].wait(m=>m.type==='matched'&&m.match!==rankedId)).match;
  const voters=await Promise.all(rankedQueues.map((_,i)=>connect(i,abortId)));
  await Promise.all(voters.map(r=>r.wait(m=>m.type==='state')));
  await mf.dispatchFetch(base+'/api/__fixture-final-song?match='+abortId);
  voters[0].send({type:'abort-request'});
  const poll=(await voters[1].wait(m=>m.state?.abortPoll)).state.abortPoll;
  assert.equal(poll.required,5);
  for(let i=1;i<=3;i++)voters[i].send({type:'abort-vote',poll:poll.id,yes:true});
  await voters[0].wait(m=>m.state?.phase==='reveal'&&Object.keys(m.state.abortPoll?.votes||{}).length===4);
  voters[1].send({type:'abort-vote',poll:poll.id,yes:true});
  voters[4].send({type:'abort-vote',poll:poll.id,yes:true});
  const aborted=(await voters[7].wait(m=>m.state?.aborted&&!m.state.settlementPending)).state;
  assert.equal(aborted.phase,'cancelled');assert.equal(aborted.reason,'Match aborted');
  assert.equal(aborted.creditReward,undefined);assert.equal(aborted.ratings,undefined);
  assert.equal(aborted.songList.length,aborted.history.length);
  const abortReceipt=await(await mf.dispatchFetch(settlementPath.replace(rankedId,abortId),
    {headers:{Authorization:'Bearer local-only-test-host-token-123456789'}})).json();
  assert.equal(abortReceipt.ratingReceipt,null);assert.ok(!abortReceipt.creditReceipt);
  assert.deepEqual((await(await mf.dispatchFetch(rankingBase+'&pool=watched')).json()).rows,watchedRankings.rows);
  assert.ok(!(await live()).matches.some(m=>m.match===abortId||m.id===abortId));
  for(const r of voters)r.ws.close();
  for(const connection of rankedQueues)connection.ws.close();
  const catalogResponse=await mf.dispatchFetch(base+'/api/play-catalog');
  assert.equal(catalogResponse.headers.get('Cache-Control'),'public,max-age=600');
  const catalog=await catalogResponse.json();assert.equal(catalog.anime.length,80);assert.equal(catalog.song.length,40);assert.equal(catalog.songs,undefined);
  assert.ok(catalog.anime.includes('Sheet Anime 1')&&!catalog.anime.includes('Anime 1'));
  for(const [format,size] of [['1v1',2],['1-team',3],['3v3',6],['ngmc-ranked',8]]){
    const ngmc=format==='ngmc-ranked';
    const queues=[];for(let i=0;i<size;i++){const q=await connect(i,'',i===0);queues.push(q);
      if(i===1){
        await q.wait(m=>m.type==='idle'&&m.counts?.[format]===1);
      }
      q.send({type:'join',mode:ngmc?'ngmc-ranked':'song-artist',format});}
    const matched=await queues[0].wait(m=>m.type==='matched'),id=matched.match;
    for(const q of queues)assert.equal((await q.wait(m=>m.type==='matched')).match,id);
    const rooms=[];for(let i=0;i<size;i++)rooms.push(await connect(i,id));
    const roster=(await rooms[0].wait(m=>m.type==='state')).state.players;
    if(ngmc){
      assert.deepEqual((await rooms[0].wait(m=>m.type==='chat-history')).rows,[]);
      rooms[0].send({type:'chat-send',body:'🌋',player:'other'});
      const message=await rooms[1].wait(m=>m.type==='chat-message');
      assert.equal(message.row.player,'1');
      assert.equal(message.row.body,'🌋');
      assert.deepEqual((await rooms[0].wait(m=>m.type==='chat-message')).row,message.row);
      rooms[1].send({type:'chat-send',body:' '.repeat(10)});
      await rooms[1].wait(m=>m.type==='chat-error');
    }
    assert.equal(roster.find(p=>p.id==='1').avatar.image,'/amq-tours-logo.png');
    assert.equal(roster.find(p=>p.id==='1').avatar.level,2);
    assert.deepEqual(Object.keys(roster.find(p=>p.id==='1').avatar).sort(),['crop','image','level','rarity']);
    if(ngmc){assert.equal(roster.find(p=>p.id==='8').avatar,null);assert.deepEqual([...mf.tourSeedRequests].sort(),['1','2','3','4','5','6','7','8']);assert.equal(roster.find(p=>p.id==='5').guessRate,40);}
    const manifest=await rooms[0].wait(m=>m.type==='manifest');
    assert.equal(manifest.sealed,true);
    assert.equal(manifest.audio.length,ngmc?38:23);
    assert.equal(new Set(manifest.audio).size,manifest.audio.length);
    assert.ok(manifest.audio.every(ticket=>/^[A-Za-z0-9_-]{379}$/.test(ticket)));
    assert.equal(manifest.total,ngmc?35:20);
    const {decoys}=await (await mf.dispatchFetch(base+'/api/__fixture-info?match='+id)).json();
    assert.ok(Number.isInteger(decoys[0].assignedRound) && decoys[0].assignedRound>=1 && decoys[0].assignedRound<=manifest.total);
    assert.equal(manifest.preload,5+Number(decoys[0].assignedRound<=3));
    assert.equal(manifest.answers,undefined);
    let revision=0,liveSpectator;
    const viewFrames=[];
    const preload=Array.from({length:manifest.preload},(_,i)=>i);
    if(format==='1v1') {
      assert.equal((await mf.dispatchFetch(base+'/api/play-connect?protocol=3&match='+id,{headers:{Upgrade:'websocket',Cookie:cookies[0],Origin:base}})).status,409);
      const observing=await mf.dispatchFetch(watchPath(id),{headers:{...upgrade,Cookie:observer}});
      assert.equal(observing.status,101);
      liveSpectator=observing.webSocket;
      liveSpectator.addEventListener('message',event=>viewFrames.push(JSON.parse(event.data)));
      liveSpectator.accept();
      const path=base+'/api/play-audio/';
      const broken=(manifest.audio[0][0]==='A'?'B':'A')+manifest.audio[0].slice(1);
      assert.equal((await mf.dispatchFetch(path+broken)).status,404);
      const fixture=()=>mf.dispatchFetch(base+'/api/__fixture-info?match='+id).then(r=>r.json());
      const original=await fixture(),slot=original.slot;
      mf.unavailableAudio.add(new URL(original.song.audio).pathname);
      const unavailable=await mf.dispatchFetch(path+manifest.audio[slot]);
      assert.equal(unavailable.status,502);
      const proof=unavailable.headers.get('X-Play-Audio-Failure');
      assert.ok(proof);
      for(const r of rooms)r.send({type:'audio-failed',slot,revision,proof});
      const replacement=await rooms[0].wait(m=>m.type==='audio-replaced');
      assert.deepEqual(await rooms[1].wait(m=>m.type==='audio-replaced'),replacement);
      assert.equal(replacement.slot,slot);revision=replacement.revision;
      assert.equal(revision,1);assert.notEqual((await fixture()).song.audio,original.song.audio);
      manifest.audio[slot]=replacement.ticket;
      mf.unavailableAudio.clear();
      const media=await mf.dispatchFetch(path+replacement.ticket);
      assert.equal(media.status,200);
      assert.equal(media.headers.get('Location'),null);
      assert.match(media.headers.get('Content-Type'),/application\/octet-stream/);
      assert.match(media.headers.get('Cache-Control'),/no-store/);
      await media.arrayBuffer();
    }
    if(ngmc){for(const team of [0,1]){const initial=(await rooms[0].wait(m=>m.type==='state')).state,p=initial.players.find(p=>p.team===team);rooms[Number(p.id)-1].send({type:'volunteer'});}}
    for(const r of rooms){r.send({type:'loaded',revision,indices:preload.slice(1)});r.send({type:'ready'});}
    await sleep(80);assert.ok(!rooms[0].messages.some(m=>m.state?.phase==='guess'));
    for(const r of rooms)r.send({type:'loaded',revision,indices:[0]});
    const started=(await rooms[0].wait(m=>m.state?.phase==='guess')).state;
    assert.ok(started.players.every(p=>p.loaded===manifest.preload));
    assert.ok(started.playback);
    assert.equal(started.audioIndex,undefined);
    assert.equal(started.samplePosition,undefined);
    assert.ok(started.now>=started.startsAt);
    rooms[0].send({type:'playback',index:1});
    await sleep(30);
    assert.ok(!rooms[0].messages.some(m=>m.type==='playback'&&m.index===1));
    const {song:fixtureSong}=await (await mf.dispatchFetch(base+'/api/__fixture-info?match='+id)).json();
    const song=Number(fixtureSong.audio.match(/local-(\d+)/)[1]);
    assert.doesNotMatch(JSON.stringify(started),/animeTitles/);
    if(format==='1v1'){
      const {slot,key}=started.playback,path=base+'/api/play-audio/';
      for(let i=0;i<50&&!viewFrames.some(frame=>frame.clip);i++)await sleep(20);
      assert.equal(viewFrames[0].clip,null);
      assert.equal(viewFrames[0].state.phase,'loading');
      assert.ok(!viewFrames.some(frame=>frame.type==='manifest'||frame.type==='audio-replaced'));
      const liveClip=viewFrames.find(frame=>frame.clip);
      assert.ok(liveClip&&liveClip.now>=liveClip.state.startsAt);
      assert.deepEqual(liveClip.clip,{ticket:manifest.audio[slot],key});
      assert.equal(liveClip.state.history.length,0);
      liveSpectator.close();
      const wrong=(slot+1)%manifest.audio.length;
      const [selected,other]=await Promise.all([slot,wrong].map(async i=>new Uint8Array(await (await mf.dispatchFetch(path+manifest.audio[i])).arrayBuffer())));
      assert.equal(selected.length,other.length);
      const material=await crypto.subtle.importKey('raw',audioBytes(key),'AES-GCM',false,['decrypt']);
      const decrypt=bytes=>crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,PLAY_AUDIO_IV_BYTES)},material,bytes.subarray(PLAY_AUDIO_IV_BYTES));
      const clip=new Uint8Array(await decrypt(selected));
      assert.equal(clip[8],song);
      await assert.rejects(decrypt(other),{name:'OperationError'});
      rooms[1].ws.close();
      rooms[1]=await connect(1,id);
      assert.ok((await rooms[1].wait(m=>m.type==='state')).canCompactHistory);
      rooms[1].send({type:'compact-history'});
      assert.deepEqual((await rooms[1].wait(m=>m.state?.playback)).state.playback,started.playback);
      rooms[1].send({type:'loaded',revision,indices:preload});
      rooms[1].send({type:'ready'});
    }
    rooms[0].send({type:'audio-issue',index:0,reason:'paused'});
    rooms[0].send({type:'audio-issue',index:0,reason:'paused'});
    rooms[0].send({type:'audio-issue',index:0,reason:'unrecognized'});
    rooms[0].send({type:'activity',event:'visibility',visibility:'hidden',focused:false,clientAt:123});
    const teamFields=['1-team','3v3'].includes(format),counts={};
    const firstAnswer=teamFields?{type:'answer',index:0,field:'anime',answer:'wrong'}:{type:'answer',index:0,answers:{anime:'wrong',song:'',artist:''},lock:true};
    rooms[0].send(firstAnswer);await rooms[0].wait(m=>m.state?.players.find(p=>p.id==='1')?.submittedFields?.includes('anime'));
    const unlockCursor=rooms[0].messages.length;
    rooms[0].send({type:'unlock',index:0});
    await rooms[0].wait(m=>rooms[0].messages.indexOf(m)>=unlockCursor&&m.state?.phase==='guess'&&m.state.players.find(p=>p.id==='1')?.submittedFields?.length===0);

    for(let i=0;i<rooms.length;i++){
      if(teamFields){const team=roster.find(p=>p.id===String(i+1)).team,n=counts[team]||0;counts[team]=n+1;const field=['anime','song','artist'][n];if(format==='1-team'&&field==='artist'){rooms[i].send({type:'draft',index:0,field,answers:{anime:'',song:'',artist:'Artist '+song},artists:['Artist '+song]});await rooms[i].wait(m=>m.type==='draft-saved');}else rooms[i].send({type:'answer',index:0,field,...(field==='artist'?{artists:['Artist '+song]}:{answer:{anime:'Alternative '+song,song:'Song '+song}[field]})});}
      else rooms[i].send({type:'answer',index:0,answers:{anime:ngmc&&i>=4?'wrong':'Alternative '+song,song:'Song '+song,artist:'Artist '+song},lock:true});
    }
    if(teamFields){if(format!=='1-team')for(const r of rooms)await r.wait(m=>m.state?.players.filter(p=>p.team===m.state.players.find(p=>p.id===m.state.me).team).every(p=>p.field));await mf.dispatchFetch(base+'/api/__expire?match='+id);}

    if(ngmc){await rooms[0].wait(m=>m.state?.phase==='counting'||m.state?.phase==='reveal');await mf.dispatchFetch(base+'/api/__expire?match='+id);}
    const reveal=(await rooms[0].wait(m=>m.state?.phase==='reveal')).state;
    assert.deepEqual(reveal.history[0].animeTitles,fixtureSong.animeTitles);
    assert.ok(reveal.players.every(p=>p.score===(ngmc?Number(Number(p.id)<=4):teamFields?1:3)));if(!ngmc)assert.ok(reveal.teams.every(p=>p===3));assert.equal(reveal.history.length,1);
    let flaggedTracks;
    if(format==='1v1'){
      await mf.dispatchFetch(base+'/api/__expire?match='+id);await mf.dispatchFetch(base+'/api/__advance?match='+id);
      await rooms[0].wait(m=>m.state?.phase==='guess'&&m.state.index===1&&m.state.now>=m.state.startsAt);
      rooms[0].send({type:'answer',index:1,answers:{anime:decoys[0].anime,song:'',artist:''},lock:true});
      await rooms[0].wait(m=>m.state?.index===1&&m.state.players.find(p=>p.id==='1').locked);
      await mf.dispatchFetch(base+'/api/__expire?match='+id);
      const second=(await rooms[0].wait(m=>m.state?.history?.length===2)).state;
      const patch=(await rooms[1].wait(m=>m.state?.historyFrom===1)).state;
      assert.deepEqual(patch.history,second.history.slice(1));
      assert.equal(patch.songList,undefined);
      const {anime,song:playedSong,artist}=second.history[1];
      flaggedTracks={decoy:decoys[0].title,decoyAnime:decoys[0].anime,decoyArtist:decoys[0].artist,
        played:{anime,song:playedSong,artist},assignedRound:decoys[0].assignedRound};
      assert.equal(second.history[1].results.find(p=>p.id==='1').correct.anime,false);
      assert.equal(second.songList.length,2);assert.ok(!JSON.stringify(second).includes('decoy'));
      assert.equal(second.playback,undefined);
      assert.ok(!JSON.stringify(second.songList).includes('.mp3'));
    }
    rooms[0].ws.close();const resumed=await connect(0,id);const snapshot=(await resumed.wait(m=>m.type==='state')).state;assert.deepEqual(snapshot.teams,reveal.teams);
    const all=[resumed,...rooms.slice(1)];for(const r of all)r.send({type:'leave'});
    await all[0].wait(m=>['finished','cancelled'].includes(m.state?.phase));
    if(format==='1v1'){
      const end=(await all[1].wait(m=>['finished','cancelled'].includes(m.state?.phase))).state;
      assert.equal(end.historyFrom,undefined);assert.equal(end.history.length,2);assert.equal(end.songList.length,end.total);
    }
    if(ngmc){const rated=(await all[0].wait(m=>m.state?.ratings?.length===8)).state;const standings=await (await mf.dispatchFetch(base+'/api/play-rankings?format=ngmc-ranked')).json();
      for(const row of standings.rows){
        const p=rated.players.find(p=>p.name===row.name),rating=rated.ratings.find(r=>r.id===p.id);
        const delta=rated.teams[p.team]-rated.teams[1-p.team];
        assert.deepEqual(row.record,rating.forfeited||delta<0?[0,1,0]:delta>0?[1,0,0]:[0,0,1]);
      }
      assert.ok(rated.ratings.every(r=>Number.isFinite(r.after)&&r.seen===1));const again=await connect(0,id);assert.deepEqual((await again.wait(m=>m.state?.ratings?.length===8)).state.ratings,rated.ratings);again.ws.close();}
    const auditHeaders={Authorization:'Bearer local-only-test-host-token-123456789'};
    assert.equal((await mf.dispatchFetch(base+'/api/host/play-review?match='+id,{headers:{Cookie:cookies[0]}})).status,401);
    const reviewResponse=await mf.dispatchFetch(base+'/api/host/play-review?match='+id,{headers:auditHeaders});assert.equal(reviewResponse.status,200,await reviewResponse.clone().text());const review=await reviewResponse.json();
    const audioAudit=await(await mf.dispatchFetch(base+'/api/host/play-review?match='+id+'&player=1',{headers:auditHeaders})).json();
    assert.deepEqual(audioAudit.events.filter(e=>e.kind==='audio-issue').map(e=>e.data.reason),['paused']);
    assert.ok(review.events.some(e=>e.kind==='unlock'&&e.data.accepted&&e.player==='1'));
    assert.ok(review.events.some(e=>e.kind==='activity'&&e.player==='1'&&e.data.clientAt===123&&e.at>123));
    assert.ok(review.events.some(e=>e.kind==='submit'&&e.data.accepted&&e.data.answers.anime));
    if(format==='1v1'){
      await mf.dispatchFetch(base+'/api/__advance?match='+id);
      const indexed=await (await mf.dispatchFetch(base+'/api/host/play-review?flagged=1',{headers:auditHeaders})).json();
      assert.ok(indexed.matches.some(m=>m.id===id&&m.flags>0),'finished match indexed before a host opens it');
      assert.ok(indexed.matches.find(m=>m.id===id).counts.decoy>0);
      let highlights;
      do {
        highlights=await (await mf.dispatchFetch(base+'/api/host/play-review?match='+id+'&view=highlights',{headers:auditHeaders})).json();
      } while(highlights.highlights.pending);
      const highlight=highlights.highlights.rows.find(r=>r.kind==='decoy'&&r.player==='1'&&r.round===2);
      assert.ok(highlight);
      const {decoy,decoyAnime,decoyArtist,played,assignedRound}=highlight.data;
      assert.deepEqual({decoy,decoyAnime,decoyArtist,played,assignedRound},flaggedTracks);
      assert.equal(highlights.events,undefined);
      const timelineUrl=base+'/api/host/play-review?match='+id+'&view=timeline&round=2&player=1';
      assert.equal((await mf.dispatchFetch(timelineUrl,{headers:{Cookie:cookies[0]}})).status,401);
      const timeline=(await (await mf.dispatchFetch(timelineUrl,{headers:auditHeaders})).json()).timeline;
      assert.equal(timeline.round,2);
      assert.equal(timeline.flags[2].decoy,1);
      assert.deepEqual(Object.keys(timeline.playerFlags),['1']);
      assert.equal(timeline.playerFlags['1'].decoy,true);
      assert.deepEqual(timeline.tracks.map(track=>track.player),['1']);
      assert.deepEqual(timeline.tracks[0].answers.map(entry=>entry.fields.anime),[decoyAnime]);
      const update=headers=>mf.dispatchFetch(base+'/api/host/play-review',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({match:id,status:'reviewing',note:'Check round 1'})});
      assert.equal((await update({Cookie:cookies[0]})).status,401);
      assert.equal((await update(auditHeaders)).status,200);
      assert.equal((await (await mf.dispatchFetch(base+'/api/host/play-review?match='+id,{headers:auditHeaders})).json()).assessment.note,'Check round 1');
      for(const kind of ['submit','round-result']){
        const entry=review.events.find(e=>e.kind===kind&&e.data.round===2&&e.data.flags?.length);
        assert.deepEqual(entry?.data.flags,[{field:'anime',song:decoy,anime:decoyAnime,artist:decoyArtist,played,assignedRound}]);
        if(kind==='round-result')assert.equal(entry.data.correct.anime,false);
      }
    }
    const reviews=await (await mf.dispatchFetch(base+'/api/host/play-review?search=Local%20Player%201',{headers:auditHeaders})).json();assert.ok(reviews.matches.some(m=>m.id===id&&m.status!=='active'));
    assert.equal((await mf.dispatchFetch(base+'/api/host/play-review?match='+crypto.randomUUID(),{headers:auditHeaders})).status,404);
    for(const q of queues)q.ws.close();for(const r of all)r.ws.close();
    await mf.dispatchFetch(base+'/api/__expire?match='+id);
    assert.equal((await mf.dispatchFetch(base+'/api/host/play-review?match='+id,{headers:auditHeaders})).status,200,'review survives gameplay expiry');
    assert.deepEqual(await (await mf.dispatchFetch(base+'/api/__expire-review?match='+id)).json(),{tables:3});
    const retained=await mf.dispatchFetch(base+'/api/host/play-review?match='+id,{headers:auditHeaders});
    assert.equal(retained.status,200,'legacy expiry alarm preserves host access');
    const saved=await retained.json();assert.equal(saved.expires,null);assert.deepEqual(saved.events,review.events);
    const older=await (await mf.dispatchFetch(base+'/api/host/play-review?search='+id,{headers:auditHeaders})).json();
    assert.ok(older.matches.some(m=>m.id===id),'60-day-old match remains searchable after queue cleanup');
  }
  for(const pool of ['random','watched']){
    const queues=[await connect(0),await connect(1)];
    for(const q of queues)q.send({type:'join',mode:'1v1-ranked',format:'1v1-ranked',pool});
    const {match:id}=await queues[0].wait(m=>m.type==='matched'&&m.format==='1v1-ranked'&&m.pool===pool);
    const rooms=[await connect(0,id),await connect(1,id)];
    for(const room of rooms){
      const manifest=await room.wait(m=>m.type==='manifest');
      assert.equal(manifest.mode,'1v1-ranked');
      assert.equal(manifest.total,20);
      room.send({type:'loaded',indices:manifest.audio.map((_,i)=>i)});
      room.send({type:'ready'});
    }
    const wallet=async index=>(await (await mf.dispatchFetch(base+'/api/play-state',{headers:{Cookie:cookies[index]}})).json()).me.balance;
    const balances=await Promise.all([wallet(0),wallet(1)]);
    const started=(await rooms[0].wait(m=>m.state?.phase==='guess')).state;
    assert.equal(started.until-started.startsAt,20000);
    assert.equal(started.pool,pool);
    const {song,animeIds}=await(await mf.dispatchFetch(base+'/api/__fixture-info?match='+id)).json();
    if(pool==='watched')assert.equal(new Set(animeIds).size,20);
    if(pool==='random'){
      rooms[0].send({type:'answer',index:0,answers:{anime:song.anime},lock:true});
      await rooms[1].wait(m=>m.state?.players.find(p=>p.id==='1')?.locked);
      assert.equal(rooms[1].messages.at(-1).state.players.find(p=>p.id==='1').answers,undefined);
      rooms[1].send({type:'answer',index:0,answers:{anime:'wrong anime',song:song.title,artist:song.artist},lock:true});
      const revealed=(await rooms[0].wait(m=>m.state?.phase==='reveal')).state;
      assert.deepEqual(revealed.history[0].results.map(r=>Object.keys(r.correct)),[['anime'],['anime']]);
      assert.equal(revealed.history[0].results.find(r=>r.id==='1').earned,1);
      await mf.dispatchFetch(base+'/api/__fixture-final-song?match='+id);
      assert.equal((await mf.dispatchFetch(base+'/api/__stall-last-reveal?match='+id)).status,200);
      rooms[1].send({type:'sync'});
      const pending=(await rooms[1].wait(m=>m.state?.ratings?.length===2&&m.state.creditsPending)).state;
      assert.equal(pending.settlementPending,true);
      await queues[0].wait(m=>m.type==='idle'&&queues[0].messages.indexOf(m)>queues[0].messages.findIndex(previous=>previous.match===id));
      await mf.dispatchFetch(base+'/api/__advance?match='+id);
      await rooms[1].wait(m=>m.state?.creditReward&&!m.state.settlementPending);
    }else rooms[0].send({type:'leave'});
    const rated=(await rooms[1].wait(m=>m.state?.phase==='finished'&&m.state.ratings?.length===2)).state;
    assert.equal(rated.ratings.find(r=>r.id==='1').delta,pool==='random'?16:-25);
    assert.equal(rated.ratings.find(r=>r.id==='2').delta,pool==='random'?-16:16);
    for(const [i,q] of queues.entries()){
      q.send({type:'ping',includeRatings:true});
      const {ratings}=await q.wait(m=>m.type==='ratings');
      const own=rated.ratings.find(row=>row.id===String(i+1));
      assert.equal(ratings[pool==='random'?'1v1-ranked':'1v1-ranked-watched'],own.after);
      assert.equal(ratings['1v1-ranked'],i===0?1016:984);
      assert.equal(ratings['3v3-watched'],1000);
    }
    const expected=pool==='random'?[100,50]:[0,0];
    for(const [index,amount] of expected.entries()){
      assert.equal(await wallet(index),balances[index]+amount);
      if(amount){
        const paid=await rooms[index].wait(m=>m.state?.creditReward);
        assert.deepEqual(paid.state.creditReward,{id:String(index+1),amount,bonus:0});
      }
    }
    await mf.dispatchFetch(base+'/api/__advance?match='+id);
    assert.deepEqual(await Promise.all([wallet(0),wallet(1)]),balances.map((balance,i)=>balance+expected[i]));
    const rows=await(await mf.dispatchFetch(base+'/api/play-rankings?format=1v1-ranked&pool='+pool)).json();
    assert.deepEqual(rows.rows.map(r=>r.record),[[1,0,0],[0,1,0]]);
    assert.equal(rows.rows[0].name,'Local Player '+(pool==='random'?'1':'2'));
    if(pool==='random'){
      const history=base+'/api/play-history',detail=history+'?match='+id;
      const owned={headers:{Cookie:cookies[0]}};
      assert.equal((await mf.dispatchFetch(history)).status,401);
      assert.equal((await mf.dispatchFetch(detail+'&export=amq')).status,401);
      assert.equal((await mf.dispatchFetch(detail,{headers:{Cookie:cookies[2]}})).status,404);
      assert.equal((await mf.dispatchFetch(detail+'&export=gacha',{headers:{Cookie:cookies[2]}})).status,404);
      assert.equal((await mf.dispatchFetch(history+'?export=amq',owned)).status,400);
      assert.equal((await mf.dispatchFetch(detail+'&export=other',owned)).status,400);
      const page=await (await mf.dispatchFetch(history,owned)).json();
      const summary=page.matches.find(row=>row.id===id);
      assert.equal(summary.outcome,'W');
      assert.equal(summary.songs,undefined);
      await mf.dispatchFetch(base+'/api/__expire?match='+id);
      const response=await mf.dispatchFetch(detail,owned);
      assert.equal(response.status,200);
      assert.equal(response.headers.get('Cache-Control'),'no-store');
      const archived=await response.json();
      assert.deepEqual(archived.songs[0],{index:0,anime:song.anime,song:song.title,songType:'Opening 1',artist:song.artist,
        earned:1,correct:{anime:true},answers:{anime:song.anime},lobbyScore:{correct:1,total:2}});
      assert.equal(archived.pool,'random');
      const amqResponse=await mf.dispatchFetch(detail+'&export=amq',owned);
      assert.equal(amqResponse.headers.get('Content-Disposition'), 'attachment; filename="amq-play-'+id+'.json"');
      const amq=await amqResponse.json();
      assert.equal(amq.songs.length,archived.songs.length);
      assert.deepEqual(Object.keys(amq),['roomName','startTime','songs']);
      assert.equal(amq.songs[0].songInfo.songName,song.title);
      assert.equal(amq.songs[0].songInfo.type,1);
      assert.equal(amq.songs[0].songInfo.typeNumber,1);
      assert.equal(amq.songs[0].songInfo.annSongId,song.exportIds.annSongId);
      assert.match(amq.songs[0].videoUrl,/\.mp3$/);
      assert.equal(amq.songs[0].correctGuessPlayers[0].name,'Local Player 1');
      assert.equal(amq.songs[0].incorrectGuessPlayers[0].name,'Local Player 2');
      assert.ok(!JSON.stringify(amq).includes('decoy'));
      const {quizImportRows}=await import('../public/quiz-rules.js');
      assert.equal(quizImportRows(amq)[0].audio,amq.songs[0].videoUrl);
      const gachaResponse=await mf.dispatchFetch(detail+'&export=gacha',owned);
      assert.equal(gachaResponse.headers.get('Content-Disposition'), 'attachment; filename="gacha-play-'+id+'.json"');
      const gacha=await gachaResponse.json();
      assert.equal(gacha.schemaVersion,1);
      assert.equal(gacha.id,'play:'+id);
      assert.equal(gacha.players.find(p=>p.id==='1').ratingAfter,1016);
      assert.deepEqual(Object.fromEntries(gacha.songs[0].results.map(r=>[r.playerId,r.correct.anime])),{'1':true,'2':false});
      assert.ok(!('videoUrl' in gacha.songs[0]));
    }
    for(const connection of [...queues,...rooms])connection.ws.close();

    const [host,guest,visitor]=await Promise.all([connect(0),connect(1),connect(2)]);
    host.send({type:'lobby-create',format:'lobby-duel',pool});
    const lobby=await host.wait(m=>m.type==='lobby'&&m.format==='lobby-duel');
    assert.deepEqual([lobby.songs,lobby.seconds],[20,20]);
    await guest.wait(m=>m.lobbies?.some(room=>room.code===lobby.code));
    guest.send({type:'lobby-join',code:lobby.code});
    await guest.wait(m=>m.type==='lobby'&&m.players.length===2);
    visitor.send({type:'lobby-join',code:lobby.code});
    await visitor.wait(m=>m.type==='error'&&m.message.includes('full'));
    guest.send({type:'lobby-ready',ready:true});
    await host.wait(m=>m.type==='lobby'&&m.players[1]?.ready&&(pool==='random'||m.watchedPool?.eligible>=20));
    const songs=pool==='random'?7:20, seconds=pool==='random'?35:20;
    if(pool==='random'){
      host.send({type:'lobby-settings',format:'lobby-duel',songs,seconds,pool});
      const updated=await guest.wait(m=>m.type==='lobby'&&m.songs===songs&&m.seconds===seconds);
      assert.equal(updated.players[1].ready,false);
      guest.send({type:'lobby-ready',ready:true});
      await host.wait(m=>m.type==='lobby'&&m.songs===songs&&m.players[1]?.ready);
    }
    host.send({type:'lobby-chat',code:lobby.code,body:'Before the duel'});
    const beforeChat=(await guest.wait(m=>m.type==='lobby-chat'&&m.row.body==='Before the duel')).row;
    host.send({type:'lobby-start'});
    const {match:customId}=await host.wait(m=>m.type==='matched');
    const customRooms=[await connect(0,customId),await connect(1,customId)];
    for(const room of customRooms){
      const manifest=await room.wait(m=>m.type==='manifest');
      assert.equal(manifest.mode,'1v1-ranked');
      assert.equal(manifest.total,songs);
      room.send({type:'loaded',indices:manifest.audio.map((_,i)=>i)});
      room.send({type:'ready'});
    }
    const replay=await customRooms[1].wait(m=>m.type==='chat-history');
    assert.equal(replay.rows.find(r=>r.body==='Before the duel').seq,beforeChat.seq);
    customRooms[1].send({type:'chat-send',body:'During the duel'});
    const duringChat=(await customRooms[0].wait(m=>m.type==='chat-message'&&m.row.body==='During the duel')).row;
    assert.ok(duringChat.seq>beforeChat.seq);
    const duel=(await customRooms[0].wait(m=>m.state?.phase==='guess')).state;
    assert.equal(duel.format,'lobby-duel');
    assert.equal(duel.lobby.code,lobby.code);
    assert.equal(duel.pool,pool);
    assert.equal(duel.readyDeadline,undefined);
    assert.equal(duel.until-duel.startsAt,seconds*1000);
    if(pool==='random'){
      await mf.dispatchFetch(base+'/api/__fixture-final-song?match='+customId);
      await mf.dispatchFetch(base+'/api/__expire?match='+customId);
    }else host.send({type:'lobby-leave'});
    const completed=(await customRooms[1].wait(m=>m.state?.phase==='finished')).state;
    assert.equal(completed.ratings,undefined);
    assert.equal(completed.creditReward,undefined);
    assert.deepEqual(await Promise.all([wallet(0),wallet(1)]),balances.map((balance,i)=>balance+expected[i]));
    await guest.wait(m=>m.type==='lobby-ended');
    if(pool==='random')host.send({type:'lobby-leave'});
    const customNotice=await customRooms[1].wait(m=>m.type==='chat-message'&&m.row.body==='Local Player 1 left the lobby.');
    assert.equal(customNotice.row.player,'');
    const current=await(await mf.dispatchFetch(base+'/api/play-rankings?format=1v1-ranked&pool='+pool)).json();
    assert.deepEqual(current.rows,rows.rows);
    guest.send({type:'lobby-return',match:customId});
    await guest.wait(m=>m.type==='lobby'&&!m.busy&&m.host==='2');
    guest.send({type:'lobby-chat-history',code:lobby.code});
    const notices=await guest.wait(m=>m.type==='lobby-chat-history');
    assert.equal(notices.rows.filter(row=>row.body==='Local Player 1 left the lobby.').length,1);
    assert.deepEqual(notices.rows.filter(r=>r.body.endsWith('the duel')).map(r=>r.seq),[beforeChat.seq,duringChat.seq]);
    for(const socket of [host,guest]){
      const after=socket.messages.length;
      socket.send({type:'lobby-leave'});
      await socket.wait(m=>m.type==='idle'&&socket.messages.indexOf(m)>=after);
    }
    for(const connection of [host,guest,visitor,...customRooms])connection.ws.close();
  }

  const inactiveQueue=await connect(0),activeQueue=await connect(1);
  // Two inactive matches, one wrong guess that resets the streak, then three inactive matches.
  for(let game=0;game<6;game++){
    const pool=game%2===0?'random':'watched';
    const start=inactiveQueue.messages.length;
    for(const q of [inactiveQueue,activeQueue])q.send({type:'join',mode:'1v1-ranked',format:'1v1-ranked',pool});
    const {match:id}=await inactiveQueue.wait(m=>inactiveQueue.messages.indexOf(m)>=start&&m.type==='matched');
    const [idle,active]=await Promise.all([connect(0,id),connect(1,id)]);
    for(const room of [idle,active]){
      const manifest=await room.wait(m=>m.type==='manifest');
      room.send({type:'loaded',indices:manifest.audio.map((_,i)=>i)});
      room.send({type:'ready'});
    }
    const nextPhase=timeout=>mf.dispatchFetch(base+'/api/__advance?match='+id+(timeout?'&timeout':''));
    const rounds=game===0?3:1;
    for(let index=0;index<rounds;index++){
      await idle.wait(m=>m.state?.phase==='guess'&&m.state.index===index);
      if(index===0){
        await nextPhase(false);
        if(game===2){
          idle.send({type:'answer',index,answers:{anime:'Incorrect but answered'},lock:true});
          await idle.wait(m=>m.state?.players.find(p=>p.id==='1')?.locked);
        }
        active.send({type:'answer',index,answers:{anime:'Also incorrect'},lock:true});
        await active.wait(m=>m.state?.players.find(p=>p.id==='2')?.locked);
      }
      if(game!==2)await nextPhase(true);
      await idle.wait(m=>m.state?.phase==='reveal'&&m.state.index===index);
      assert.equal(inactiveQueue.messages.some(m=>m.type==='inactivity-ban'),false);
      if(index<rounds-1)await nextPhase(false);
    }
    await mf.dispatchFetch(base+'/api/__fixture-final-song?match='+id);
    await mf.dispatchFetch(base+'/api/__expire?match='+id);
    const {state}=await idle.wait(m=>m.state?.creditReward);
    assert.equal(state.phase,'finished');
    assert.equal(state.creditReward.amount,100,'a completed match pays credits even without guesses');
    if(game<5)assert.equal(inactiveQueue.messages.some(m=>m.type==='inactivity-ban'),false);
    for(const connection of [idle,active])connection.ws.close();
  }
  const ban=await inactiveQueue.wait(m=>m.type==='inactivity-ban');
  assert.ok(Math.abs(ban.until-Date.now()-86400000)<5000);
  assert.equal(activeQueue.messages.some(m=>m.type==='inactivity-ban'),false);
  for(const [mode,format,pool] of [['song-artist','1-team','watched'],['1v1-ranked','1v1-ranked','random']]){
    const start=inactiveQueue.messages.length;
    inactiveQueue.send({type:'join',mode,format,pool});
    await inactiveQueue.wait(m=>inactiveQueue.messages.indexOf(m)>=start&&m.type==='error'&&m.message.includes('three consecutive matches'));
  }
  activeQueue.send({type:'join',mode:'song-artist',format:'1-team'});
  await activeQueue.wait(m=>m.type==='queued'&&m.format==='1-team');
});
