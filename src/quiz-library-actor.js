import { DurableObject } from "cloudflare:workers";
import { QuizLibraryCore,libraryJSON } from "./quiz-library.js";
import { PlayLibrary } from './play-library.js';
import { SongbookCatalog } from './songbook-catalog.js';
import { HostSongCatalogue } from './host-song-catalogue.js';
import {PlayAnswerRegistry} from './play-answer-registry.js';
import {PlayLinkAudit,auditInventory} from './play-link-audit.js';
import {coverageSongPage,libraryCoverage,missingSongList,OFFICIAL_AMQ_POOL,readOfficialReference} from './official-song-coverage.js';
import {OfficialReferenceStore,officialActorName} from './official-reference-store.js';
import {SheetRefresh,currentSheet} from "./play-sheet.js";
export class QuizLibrary extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.selections = new Map();
    const all = (sql, ...args) => [...ctx.storage.sql.exec(sql, ...args)];
    this.core = new QuizLibraryCore(
      {
        all,
        one: (...args) => all(...args)[0],
        run: (...args) => {
          ctx.storage.sql.exec(...args);
        },
        tx: (fn) => ctx.storage.transactionSync(fn),
      },
      env.ASSETS,
    );
    this.officialSource=()=>env.QUIZ_LIBRARY.getByName(officialActorName);
    this.sheetSource=currentSheet(env);
    this.play = new PlayLibrary(this.core,undefined,version=>
      env.GAME.getByName('amqtours-economy-v1').publishedQuizSongs(version),this.sheetSource,()=>this.answerRegistry().snapshot(),async()=>{
        const source=this.officialSource(), status=await source.officialStatus();
        return {revision:status.revision||status.version,
          reference:()=>readOfficialReference(this.core,status,()=>source.officialSnapshot(status.revision))};
      });
  }
  answerRegistry(){return this.registrations??=new PlayAnswerRegistry(this.core);}
  linkAudit(){return this.audit??=new PlayLinkAudit(this.core);}
  async songCoverage(){
    await this.play.prepareSources();
    const source=this.officialSource(), state=await source.officialStatus();
    const counts=await libraryCoverage(this.play,state,()=>source.officialSnapshot(state.revision));
    return {...counts,checkedAt:state.checkedAt,source:state.source,sourceCheckedAt:state.sourceCheckedAt};
  }
  async startLinkScan(version,force=false){
    const audit=this.linkAudit();
    version??=(await this.songCoverage()).listVersion;
    if(!force&&!audit.needsScopeUpdate(version))return;
    await audit.start(()=>auditInventory(this.play),version,force);
    await this.schedule();
  }
  sheetManager(){return this.sheet??=new SheetRefresh(this.ctx,this.core.assets);}
  selectionProgress(id){
    const job=this.selections.get(id);
    if(!job)return null;
    const {done,total}=job.stage==='catalog'?(job.catalog||{}):job;
    return {stage:job.stage,done,total};
  }
  officialStatus(){return new OfficialReferenceStore(this.core).status();}
  officialSnapshot(revision){return new OfficialReferenceStore(this.core).snapshot(revision);}
  sheetStatus(){return this.sheetManager().status();}
  sheetSnapshot(version){return this.sheetManager().snapshot(version);}
  async startSheetRefresh(){
    this.core.set("sheet-actor",true);
    return this.sheetManager().start();
  }
  async schedule() {
    const due=[this.core.nextAlarm(),this.linkAudit().nextAlarm()].filter(time=>time!==null);
    if (due.length)
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, Math.min(...due)));
    else await this.ctx.storage.deleteAlarm();
  }
  async alarm() {
    if(this.core.get("sheet-actor"))return this.sheetManager().step();
    await this.ctx.storage.setAlarm(Date.now() + 95000);
    try {
      const audit=this.linkAudit();
      if(audit.nextAlarm()!==null&&audit.needsScopeUpdate())await this.startLinkScan();
      await Promise.all([this.core.step(),audit.step()]);
    } finally {
      await this.schedule();
    }
  }
  async fetch(request) {
    try {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path === "/status")
        return Response.json(await this.core.status());
      if(path==='/refresh-official' && request.method==='POST'){
        this.officialStore??=new OfficialReferenceStore(this.core);
        try { return Response.json(await this.officialStore.refresh()); }
        catch(error){return Response.json({error:'Official AMQ update failed. '+error.message},{status:502});}
      }
      if(path==='/play-missing-songs' && request.method==='GET'){
        await this.songCoverage();
        return Response.json(missingSongList(this.core));
      }
      if(path==='/play-inventory'&&['GET','POST'].includes(request.method)){
        const inventory=await this.play.inventory(request.method==='POST');
        let coverage;
        try { coverage=await this.songCoverage(); }
        catch(error){ console.warn('Official catalog comparison unavailable',error.message); }
        if(coverage?.listVersion&&this.linkAudit().needsScopeUpdate(coverage.listVersion))
          this.ctx.waitUntil(this.startLinkScan(coverage.listVersion).catch(error=>console.warn('Could not start Play link scan',error.message)));
        return Response.json({...inventory,coverage});
      }
      if (request.method === 'GET' && path === '/play-catalog') {
        const catalog = await this.play.catalog();
        return Response.json(catalog, {headers: {
          'X-Play-Catalog-Policy': OFFICIAL_AMQ_POOL,
          'Cache-Control': 'public,max-age=600',
          'X-Content-Type-Options': 'nosniff',
        }});
      }
      if (request.method !== "POST")
        return new Response("Method Not Allowed", { status: 405 });
      const raw = await request.text();
      if (raw.length > (path==='/songbook' ? 8000000 : path==='/play-register-amq' ? 5000000 : 1000000))
        return new Response("Request Too Large", { status: 413 });
      const body = JSON.parse(raw);
      if(path==='/play-coverage-songs'){
        await this.songCoverage();
        return Response.json(coverageSongPage(this.core,body));
      }
      if(path==='/host-song-catalogue'){
        const data=await this.play.load();
        if(!data.hostCatalogue){
          const [studio,credits]=await Promise.all([this.play.studioInfo(),this.core.assets.fetch(new Request('https://quiz-assets.invalid/quiz-library/host-song-credits.json')).then(r=>libraryJSON(r,3000000))]);
          data.hostCatalogue??=new HostSongCatalogue(data,studio,credits);
        }
        return Response.json(data.hostCatalogue.search(body));
      }
      if(path==='/play-link-audit'){
        const audit=this.linkAudit();
        if(body.action==='recheck'){
          if(typeof body.file!=='string' || !/^[\w-]+\.mp3$/i.test(body.file)) return Response.json({error:'Choose a reported MP3.'},{status:400});
        } else if(body.action && !['start','report'].includes(body.action))return Response.json({error:'Unknown scan action.'},{status:400});
        await this.startLinkScan(undefined,body.action==='start');
        if(body.action==='recheck')await audit.recheck(body.file);
        return Response.json(audit.report(body.page,body.query));
      }
      if(path==='/songbook'||path==='/songbook-audio'){
        const data=await this.play.load();
        data.songbook??=new SongbookCatalog(data,null);
        if(path==='/songbook-audio')return Response.json(await data.songbook.playback(body.source));
        data.songbook.metrics??=await this.play.studioInfo();
        return Response.json(data.songbook.request(body));
      }
      if(path==='/song-type-quiz')return Response.json(await this.play.songTypeQuiz(body.id,body.practice));
      if(path==='/year-quiz')return Response.json(await this.play.yearQuiz(body.year,body.practice));
      if(path==='/play-register-amq')return Response.json(this.answerRegistry().register(body.export));
      if(path==='/play-ballot-catalog'){
        const catalog=await this.play.catalog();
        const fields=['anime','song','artist'].filter(field=>body.fields?.includes(field));
        return Response.json(Object.fromEntries(fields.map(field=>[field,catalog[field]])));
      }
      if(path==='/play-watched-count')
        return Response.json({eligible:await this.play.watchedAnimeCount(body.lists,body.ranked)});
      if(path==='/play-sample'){
        const job=body.matchId?{stage:'catalog'}:null;
        if(job)this.selections.set(body.matchId,job);
        try{return Response.json(await this.play.sample(body.mode,body.count,body.exclude,body.watched,body.excludeAnime,job,body.studio,body.replacement));}
        finally{if(job&&this.selections.get(body.matchId)===job)this.selections.delete(body.matchId);}
      }
      if (path === "/lookup")
        return Response.json(await this.core.lookup(body));
      if (path === "/refresh") {
        const result = await this.core.action(
          body,
          request.headers.get("Idempotency-Key"),
        );
        await this.schedule();
        return Response.json(result);
      }
      return new Response("Not Found", { status: 404 });
    } catch (error) {
      return Response.json(
        {
          error: error.status
            ? error.message
            : "The Song Cache Is Temporarily Unavailable.",
        },
        { status: error.status || 503 },
      );
    }
  }
}
export function quizLibraryResponse(env, path, body, key, name = "quiz-song-library-v1") {
  if (!env.QUIZ_LIBRARY) return null;
  const stub = env.QUIZ_LIBRARY.getByName(name);
  return stub.fetch(new Request("https://quiz-library.internal" + path, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) },
    body: JSON.stringify(body),
  } : undefined));
}

export async function quizLibraryRequest(env, path, body, key, name) {
  const r = await quizLibraryResponse(env, path, body, key, name);
  if (!r) return null;
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(
      Error(data.error || "Song Cache Is Temporarily Unavailable."),
      { status: r.status },
    );
  return data;
}
