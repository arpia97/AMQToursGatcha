import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import bundledOfficial from '../src/official-coverage-version.json' with {type:'json'};
const require=createRequire(import.meta.url),{Miniflare,Response}=createRequire(require.resolve('wrangler/package.json'))('miniflare');
export async function playRuntimeFixture({groups=false,media,beforeAudio,songCount=40,endingSongs=false,paypal,patreon}={}){
  const bundle=await build({stdin:{resolveDir:fileURLToPath(new URL('../',import.meta.url)),contents:`
    import worker,{Game as OriginalGame} from './src/worker.js';
    import proxy from './src/short-url.js';
    import {PlayMatch as OriginalMatch} from './src/play-match.js';
    export {QuizSession} from './src/worker.js';
    import {QuizLibrary as OriginalLibrary} from './src/quiz-library-actor.js';
    export class QuizLibrary extends OriginalLibrary {
      seedLegacyReports(){
        this.linkAudit();
        const failure=(title,amqId)=>({title,amqId,audio:'https://eudist.animemusicquiz.com/'+title+'.mp3',sources:['AMQ+'],reason:'Previous failure',checkedAt:1});
        const failures=[failure('local-1',1001),failure('excluded',999999)];
        for(const row of failures)this.core.db.run('INSERT INTO play_link_failures VALUES(?,?,?)',row.title+'.mp3',JSON.stringify(row),'legacy');
        this.core.set('play-link-scan',{id:'legacy',version:'legacy',running:true,checked:0,total:2,next:Date.now()});
        this.core.set('play-link-batch-0',failures);
        this.core.set('host-official-coverage-v2',{schema:3,key:'legacy',chunks:1,reportChunks:{extras:1},counts:{remaining:1}});
        this.core.set('host-missing-songs-0',[{id:999999,title:'Old unofficial gap',reason:'not-imported'}]);
        this.core.set('host-coverage-extra-0',[{id:999999,title:'Old unofficial extra',sources:['AMQ+']}]);
      }
    }
    import {PlayQueue as OriginalQueue} from './src/play-queue.js';
    export class PlayQueue extends OriginalQueue{
      async ageReview(id){this.ctx.storage.sql.exec('UPDATE match_reviews SET created=? WHERE id=?',Date.now()-60*86400000,id);await this.alarm();}
      async ageQueue(format,pool,ms){this.ctx.storage.sql.exec('UPDATE queue SET joined=joined-? WHERE match IS NULL AND format=? AND pool=?',ms,format,pool);await this.alarm();}
    }
    export class Game extends OriginalGame{
      async handle(request){
        if(new URL(request.url).pathname==='/api/__test-legacy-pass'){
          const {cents}=await request.json();
          return Response.json(await this.paypalDonator.startPass('11', cents, new URL(request.url).origin));
        }
        if(new URL(request.url).pathname==='/api/__test-session'){
          const e=this.engine,params=new URL(request.url).searchParams,id=params.get('id');
          e.run('INSERT OR IGNORE INTO players(id,name) VALUES(?,?)',id,params.get('name')||'Local Player '+id);
          if(id!=='8'){
            e.run('INSERT OR IGNORE INTO catalog(id,kind,name,image) VALUES(?,?,?,?)','local-avatar','character','Local Avatar','/amq-tours-logo.png');
            e.run('INSERT OR IGNORE INTO inventory(player,card,copies,level) VALUES(?,?,1,2)',id,'local-avatar');
            e.run('UPDATE players SET avatar_card=?,avatar_crop=? WHERE id=?','local-avatar',JSON.stringify({x:.4,y:.3,zoom:1.2}),id);
          }
          const raw=id.padStart(48,'a'),bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
          const token=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
          e.run('INSERT OR REPLACE INTO sessions VALUES(?,?,?)',token,id,Date.now()+3600000);
          return Response.json({cookie:'amq_session='+raw});
        }
        return super.handle(request);
      }
    }
    export class PlayMatch extends OriginalMatch{
      async fixtureSetupTimeout(){
        const gate=Promise.withResolvers();
        this.buildOpening=()=>gate.promise;
        const result=await this.initialize('slow-test','1v1',[],null,'random',Date.now()+30);
        gate.resolve({state:{id:'slow-test'}});
        await gate.promise;
        return {result,created:!!this.read()};
      }
      async stallLastReveal(){
        const s=this.read();if(s.phase!=='reveal'||s.index!==s.songs.length-1)throw Error('Expected last reveal');
        s.until=Date.now()-1;this.write(s);await this.ctx.storage.deleteAlarm();this.loseCreditReply=true;
      }
      async finishCredits(s){
        const receipt=await super.finishCredits(s);
        if(this.loseCreditReply){this.loseCreditReply=false;throw Error('Simulated lost wallet reply');}
        return receipt;
      }
      fixtureInfo(){const state=this.read();return {decoys:state.decoys,song:state.songs[state.index],slot:state.audioPool.findIndex(e=>e.round===state.index),animeIds:state.songs.map(song=>song.annId)};}
      async expireReview(){this.ctx.storage.sql.exec('UPDATE review_meta SET expires=1');await this.alarm();return [...this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'review_%'")].length;}
      forcePhase(timeout=false){const s=this.read();if(s.phase==='guess'){s.startsAt=Date.now()-1;if(timeout)s.until=Date.now()-1;}else if(s.phase==='reveal')s.until=Date.now()-1;this.write(s);return this.alarm();}
      fixtureFinalSong(){const s=this.read();s.index=s.songs.length-1;s.phase='guess';s.startsAt=Date.now()-20000;s.until=Date.now()-1;this.write(s);return this.alarm();}
      expire(){const s=this.read();s.until=Date.now()-1;this.write(s);return this.alarm();}
    }
    export default {async fetch(request,env,ctx){
      const url=new URL(request.url);
      if(url.pathname==='/api/__age-queue'){await env.PLAY_QUEUE.getByName('play-queues-v1').ageQueue(url.searchParams.get('format'),url.searchParams.get('pool'),Number(url.searchParams.get('ms')));return Response.json({ok:true});}
      if(url.pathname==='/api/__legacy-song-reports'){
        await env.QUIZ_LIBRARY.getByName('quiz-song-library-v1').seedLegacyReports();
        return Response.json({ok:true});
      }
      if(url.pathname==='/api/__slow-setup')return Response.json(await env.PLAY_MATCHES.getByName('slow-test').fixtureSetupTimeout());
      if(url.pathname==='/api/__stall-last-reveal'){await env.PLAY_MATCHES.getByName(url.searchParams.get('match')).stallLastReveal();return Response.json({ok:true});}
      if(url.pathname==='/api/__advance'){await env.PLAY_MATCHES.getByName(url.searchParams.get('match')).forcePhase(url.searchParams.has('timeout'));return Response.json({ok:true});}
      if(url.pathname==='/api/__expire'){await env.PLAY_MATCHES.getByName(url.searchParams.get('match')).expire();return Response.json({ok:true});}
      if(url.pathname==='/api/__fixture-final-song'){await env.PLAY_MATCHES.getByName(url.searchParams.get('match')).fixtureFinalSong();return Response.json({ok:true});}
      if(url.pathname==='/api/__fixture-info')return Response.json(await env.PLAY_MATCHES.getByName(url.searchParams.get('match')).fixtureInfo());
      if(url.pathname==='/api/__expire-review'){const id=url.searchParams.get('match');await env.PLAY_QUEUE.getByName('play-queues-v1').ageReview(id);return Response.json({tables:await env.PLAY_MATCHES.getByName(id).expireReview()});}
      if(['/api/__fake-proxy','/api/__fake-watch-proxy'].includes(url.pathname)){
        const endpoint=url.pathname==='/api/__fake-watch-proxy'?'play-watch':'play-connect';
        const original=new Request('https://amqtours.app/gacha/api/'+endpoint+url.search,request);
        return proxy.fetch(original,{GAME_SITE:{fetch:r=>worker.fetch(r,env,ctx)}});
      }
      return worker.fetch(request,env,ctx);
    }};
  `},bundle:true,write:false,format:'esm',platform:'browser',external:['cloudflare:workers']});
  const songs=Object.fromEntries(Array.from({length:songCount},(_,i)=>{const id=i+1;return [id,{linkedIds:{myanimelist:id+1000,anilist:id+2000},annId:id,type:endingSongs?'Ending 1':'Opening 1',annSongId:id,amqSongId:1000+id,title:'Song '+id,artist:groups?'Group '+id:'Artist '+id,audio:'https://eudist.animemusicquiz.com/local-'+id+'.mp3',titles:['Anime '+id,'Alternative '+id]}];}));
  const manifest={schema:1,version:'play-fixture',count:songCount,shards:[0],amq:Object.fromEntries(Object.values(songs).map(s=>[s.amqSongId,[s.annSongId]]))};
  const asset=async request=>{
    const path=new URL(request.url).pathname;
    if(path==='/quiz-library/master-answers.json')return Response.json({version:'fixture-master',records:[[1,'Sheet Anime 1','Alternative 1']],keys:{'a:1001':0}});
    if(endingSongs&&path==='/quiz-library/studio-metadata.json')return Response.json({
      songs:Object.fromEntries(Object.keys(songs).map(id=>[id,['ED','Standard',false,false,50,null]])),
      anime:Object.fromEntries(Object.keys(songs).map(id=>[id,['TV',8000,8,200,[],[]]]))
    });
    if(path==='/quiz-library/manifest.json')return Response.json(manifest);
    if(path==='/quiz-library/0.json')return Response.json(songs);
    if(path==='/quiz-library/official-coverage.json')return Response.json({
      version:bundledOfficial.version,ids:Object.values(songs).map(song=>song.amqSongId),ann:{},exact:{},loose:{},
    });
    if(path==='/quiz-library/artist-names.json')return Response.json(['Featured Singer']);
    if(path==='/play-artists.json')return Response.json({names:Object.values(songs).flatMap(s=>groups?[s.artist,'Singer A '+s.annSongId,'Singer B '+s.annSongId]:[s.artist]),rules:groups?Object.fromEntries(Object.values(songs).map(s=>[s.annSongId+' group',{names:[s.annSongId+' group'],members:[[s.annSongId+' a singer'],[s.annSongId+' b singer']],composition:['Singer A '+s.annSongId,'Singer B '+s.annSongId]}])):{},songs:{}});
    const local=path==='/play/'?'play/index.html':path.slice(1);
    if(local.includes('..'))return new Response(null,{status:404});
    try {const bytes=await readFile(new URL('../public/'+local,import.meta.url));return new Response(bytes,{headers:{'Content-Type':local.endsWith('.js')?'text/javascript':local.endsWith('.css')?'text/css':local.endsWith('.html')?'text/html':local.endsWith('.json')?'application/json':'application/octet-stream'}});}catch{return new Response('not found',{status:404});}
  };
  const names=['Game','QuizLibrary','QuizSession','PlayQueue','PlayMatch'],bindings={GAME:'Game',QUIZ_LIBRARY:'QuizLibrary',QUIZ_SESSIONS:'QuizSession',PLAY_QUEUE:'PlayQueue',PLAY_MATCHES:'PlayMatch'};
  const tourSeedRequests=[],unavailableAudio=new Set();
  const outbound=async request=>{
    const url=new URL(request.url);
    if(patreon&&url.origin==='https://www.patreon.com'){
      const response=await patreon.send(request);
      return new Response(await response.arrayBuffer(),{status:response.status,headers:Object.fromEntries(response.headers)});
    }
    if(paypal&&['https://api-m.sandbox.paypal.com','https://api-m.paypal.com'].includes(url.origin)){
      const response=await paypal.send(request);
      const body=response.body?await response.arrayBuffer():null;
      return new Response(body,{status:response.status,headers:Object.fromEntries(response.headers)});
    }
    if(url.href==='https://animemusicquiz.com/libraryMasterList')
      return Response.json({masterListId:'20990101000000-1',artistMap:{1:{name:'Artist'}},groupMap:{},
        songMap:{1:{name:'Missing track',songArtistId:1},
          ...Object.fromEntries(Object.values(songs).map(song=>[song.amqSongId,{name:song.title,songArtistId:1}]))},
        animeMap:{999999:{annId:999999,songLinks:{OP:[{songId:1,annSongId:999999,uploaded:true}]}},
          ...Object.fromEntries(Object.values(songs).map(song=>[song.annId,{annId:song.annId,
            songLinks:{OP:[{songId:song.amqSongId,annSongId:song.annSongId,uploaded:true}]}}]))}});
    if(url.hostname==='myanimelist.net' && ['/animelist/Local/load.json','/animelist/Wide/load.json'].includes(url.pathname)){
      const rows=url.searchParams.get('offset')==='0'?[{anime_id:1003,status:2,num_watched_episodes:0},{anime_id:1004,status:6,num_watched_episodes:0}]:[];
      if(url.pathname.includes('/Wide/')&&url.searchParams.get('offset')==='0')
        return Response.json(Array.from({length:40},(_,i)=>({anime_id:1001+i,status:2,num_watched_episodes:0})));
      return Response.json(rows);
    }
    const localSong=/^\/local-(\d+)\.mp3$/.exec(url.pathname);
    if(localSong&&/^(eu|nae|naw)dist\.animemusicquiz\.com$/.test(url.hostname)){
      if(beforeAudio)await beforeAudio(Number(localSong[1]));
      if(Number(localSong[1])===1||unavailableAudio.has(url.pathname))return new Response(null,{status:404});
      if(Number(localSong[1])===2)return new Response('invalid audio',{headers:{'Content-Type':'audio/mpeg'}});
      let bytes=media;
      if(!bytes){
        bytes=new Uint8Array(417*80).fill(Number(localSong[1]));
        for(let offset=0;offset<bytes.length;offset+=417)bytes.set([0xff,0xfb,0x90,0x64],offset);
      }
      return new Response(bytes,{headers:{'Content-Type':'audio/mpeg','Content-Length':String(bytes.byteLength)}});
    }
    if(url.origin!=='https://amqtours.app'||url.pathname!=='/api/archive/profile')throw Error('Unexpected fixture fetch: '+url.origin+url.pathname);
    const id=url.searchParams.get('id'),mode=url.searchParams.get('mode');
    if(mode==='usual')tourSeedRequests.push(id);
    return Response.json({modes:[{mode,correct:[7,8,19,28,40,50,15,30][(Number(id)-1)%8],encounters:100}]});
  };
  const mf=new Miniflare({workers:[{dev:{outboundService:{type:'fetcher',handler:outbound}},config:{name:'play-test',compatibilityDate:'2026-10-01',manifest:{mainModule:'worker.js',modules:{'worker.js':{type:'esm',contents:bundle.outputFiles[0].text}}},exports:Object.fromEntries(names.map(name=>[name,{type:'durable-object',storage:'sqlite',state:'created'}])),env:{...Object.fromEntries(Object.entries(patreon?.env||{}).map(([name,value])=>[name,{type:'json',value}])),...(paypal?Object.fromEntries(Object.entries(paypal.env).map(([name,value])=>[name,{type:'json',value}])):{}),...Object.fromEntries(Object.entries(bindings).map(([key,value])=>[key,{type:'durable-object',worker:'play-test',exportName:value}])),ASSETS:{type:'fetcher',handler:asset},HOST_TOKEN:{type:'json',value:'local-only-test-host-token-123456789'}}}}]});
  mf.tourSeedRequests=tourSeedRequests;mf.unavailableAudio=unavailableAudio;
  return mf;
}
