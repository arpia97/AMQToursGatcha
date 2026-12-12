import {songTypeQuiz} from '../public/quiz-rules.js';
import {practiceResponse} from './quiz-practice-pool.js';
import {yearQuizMove} from './year-quiz.js';
import {Patreon,patreonReady,validSignature} from './patreon.js';
import {reviewMemberships} from './paypal-membership-review.js';
import {PayPalDonator,paypalEnabled} from './paypal-donator.js';
import {donorEmojiRequest} from './donor-emojis.js';
import {registerEvent,eventAction,eventAudio,storedEventAudio} from './quiz-event.js';
import {syncGameRecords} from './game-record-sync.js';
import { inboxPage, readInbox, dismissInbox, inboxSummary } from "./inbox.js";
import { savedBopCompensation, bopCompensationPlan, bopCompensationSource, applyBopCompensation } from "./bop-compensation.js";
import { quizCountdownPlan, applyQuizCountdown } from "./quiz-countdown.js";
import {songRatingPools} from '../public/ngmc-leave-policy.js';
import {playRankingPage} from './play-ranking-query.js';
import {sheetActor,currentSheet} from "./play-sheet.js";
import {masterImportAnswers,indexQuizRecordings,bestMasterRecord,sheetRecording} from './master-song-answers.js';
import { paidSpecialRefundPlan, applyPaidSpecialRefund } from "./paid-special-refund.js";
import { quizMediaSource, streamQuizTrack, streamPoolRecording, quizCacheTags } from './quiz-integrity.js';
import { quizSessionStub, quizSessionRequest, quizSessionTicket } from "./quiz-session.js";
export { QuizSession } from "./quiz-session.js";
import { stampQuizAnswer, QUIZ_ARRIVAL_HEADER } from "./quiz-ingress.js";
import { AKINO_RETIREMENT_ID, AKINO_RETIREMENT_SCOPE, quizRetirementPreview, retireAkinoQuiz } from "./quiz-retirement.js";
import { isPlayerRoute } from "../public/site-navigation.js";
import {issueRhythmTicket,validRhythmTicket} from './rhythm-ticket.js';
import {RhythmLeaderboard} from './rhythm-leaderboard.js';
import {rhythmLibrary,rhythmChart} from "./rhythm-charts.js";
import { playRoute, playQuizHref } from "../public/play-navigation.js";
import { importAnimeList, importedExportSnapshot, listSummary } from "./play-anime-list.js";
import { awardMatchCredits } from './play-rewards.js';
import { publicPlaySnapshot } from "./play-public-snapshot.js";
import { guestPlayState, playState, playAvatar, playOverviewPlayers } from "./play-state.js";
import { playAudioResponse, playAudioSource } from "./play-media.js";
import {verifiedSongPlayback} from "./songbook-playback.js";
// Only the operations available in Content & Review > Quiz accept this role.
const quizConsoleReads = new Set(["host/console-access", "host/quizzes", "host/quiz-songs", "host/quiz-master"]);
const quizConsoleWrites = new Set(["host/quiz-event", "host/quiz-save", "host/quiz-preview", "host/quiz-audio-check", "host/quiz-master-sync", "host/quiz-master-refresh", "host/quiz-scores-reset", "host/quiz-delete"]);
export { PlayQueue } from './play-queue.js';
export { PlayMatch } from './play-match.js';
import { cachedQuizCover } from "./quiz-cover-cache.js";
import { ENHANCEMENT_REVISION } from "../public/card-values.js";
import { alchemyCompensation } from "./alchemy-compensation.js";
import { repairQuizAnswers } from "./quiz-answer-repair.js";
import { checkQuizAudio, applyQuizAudioReview } from "./quiz-audio.js";
import { loadQuizMaster } from "./quiz-source.js";
import { resolveQuizImport } from "./quiz-import.js";
import { prepareQuizSongs,quizImportRows,quizRowAudio } from "../public/quiz-rules.js";
import {libraryQuery} from '../public/quiz-library-data.js';
import {quizLibraryRequest, quizLibraryResponse} from './quiz-library-actor.js';
import {OFFICIAL_AMQ_POOL} from './official-song-coverage.js';
import {backfillAnimeTitles,collectionRecordings,decorateProgress,settleAnimeTitles} from './anime-completion.js';
import {loadGallery,galleryView,changePortrait,indexGallery,nextGallery} from './card-gallery.js';
import {songMarketPage,fillSongMetrics,songbookRequest,profileSongPage} from './songbook.js';
import {mineView,changeMine} from './credit-mine.js';
import {musicRead,musicAction,featuredPlaylist} from './music.js';
import {officialActorName} from './official-reference-store.js';
import {syncQuizLibraryAnswers} from './quiz-library-sync.js';
export {QuizLibrary} from './quiz-library-actor.js';
import { durableRead, retryDurableOperation, storageUnavailableResponse } from "./durable-recovery.js";
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { settleTourStaff } from './tour-staff.js';

// RPC only. No public request route or client-supplied awards.
export class TourStaff extends WorkerEntrypoint {
  async settle(plan){
    return this.env.GAME.getByName("amqtours-economy-v1").settleTourStaff(plan);
  }
}
import { Engine, fail, text, integer } from "./engine.js";
import { registrationAllowed } from "./registration.js";
import { inspectEconomyRepair, applyEconomyRepair } from "./economy-repair.js";
import { inspectAccountRollback, applyAccountRollback } from "./account-rollback.js";
import { TARGETED_RECOVERY_ID, TARGETED_RECOVERY_DIGEST, inspectTargetedRecovery, applyTargetedRecovery } from "./targeted-recovery.js";
import { FUNDING_RECOVERY_ID, FUNDING_RECOVERY_DIGEST, inspectFundingRecovery, applyFundingRecovery } from "./funding-upgrade-recovery.js";
import { SPECIALPACK_ROLLBACK_ID, SPECIALPACK_SCOPE_DIGEST, inspectSpecialPackRollback, applySpecialPackRollback } from "./specialpack-rollback.js";
import {
  registrationForwarding,
  registrationPolicy,
} from "./registration-forwarding.js";
import { fetchJikan, voiceCards } from "./jikan.js";
import { JikanImport } from "./jikan-import.js";
import { AliasSync } from "./aliases.js";
import { BurstLimits } from "./request-limits.js";
import {
  SqlBudget,
  nextBudgetDay,
  storageQuotaResponse,
} from "./sql-budget.js";
import { syncBundledCards } from "./community-cards.js";
import { applyPortraitRepairs } from "./portrait-repairs.js";

const enc = new TextEncoder();
const token = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
const hex = (buf) =>
  Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
const digest = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function passwordHash(password, salt = token(), minimum = 12) {
  if (
    typeof password !== "string" ||
    password.length < minimum ||
    password.length > 256
  )
    fail(`Use a password between ${minimum} and 256 characters.`);
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: enc.encode(salt),
      iterations: 100000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return `${salt}:${hex(hash)}`;
}
function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}
async function multiplayerRankings(env,params,friendIds=null,viewer=null) {
  const format=params.get('format')||'ngmc-ranked';
  const page=Number(params.get('page'));
  const pool=params.get('pool')||'random';
  const ranked=format==='ngmc-ranked'||Object.hasOwn(songRatingPools,format);
  if(!['random','watched'].includes(pool)||!ranked||!Number.isSafeInteger(page)||page<0||page>100000)
    return json({error:'Invalid rankings page.'},400);
  const result=await env.PLAY_QUEUE.getByName('play-queues-v1')
    .rankings(format,page,params.get('sort'),params.get('dir'),pool,friendIds,viewer);
  return json(result);
}
const cookie = (value, secure, age = 2592000) =>
  `amq_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;

export class Game extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    // Remove the temporary solo-Quiz export staging from the initial archive rollout.
    if(ctx.storage.sql.exec("SELECT 1 FROM sqlite_master WHERE name='quiz_record_outbox'").toArray().length)
      ctx.storage.transactionSync(()=>{
        ctx.storage.sql.exec('DROP TABLE IF EXISTS quiz_record_outbox');
        ctx.storage.sql.exec('DROP TABLE IF EXISTS quiz_record_scan');
      });
    this.bursts = new BurstLimits();
    const startup = { read: 0, written: 0 };
    // Short diagnostic window. Aggregate code locations only, never query text, parameters or user data.
    const readSites = new Map();
    let lastSample = Date.now(), totalReads = 0;
    const measureReads = count => {
      if(Date.now()>Date.UTC(2026,11,12,18,15))return;
      totalReads+=count;
      if(count>=100){
        const site=String(new Error().stack).split('\n').slice(3,7).map(frame=>frame.match(/(\w+(?:\.\w+)*) [^(]*\(.*:(\d+):(\d+)\)/)?.slice(1).join(':')||frame.match(/\d+:\d+/)?.[0]||'-').join('/');
        if(readSites.size<300||readSites.has(site)){
          const row=readSites.get(site)||[0,0];
          row[0]+=count;row[1]++;readSites.set(site,row);
        }
      }
      if(Date.now()-lastSample>=15000){
        const top=[...readSites].sort((a,b)=>b[1][0]-a[1][0]).slice(0,12);
        console.log('AMQREADS '+[totalReads,...top.map(([k,r])=>r.join(',')+','+k)].join('|'));
        readSites.clear();totalReads=0;lastSample=Date.now();
      }
    };
    this.engine = new Engine(
      (s, ...a) => {
        const cursor = ctx.storage.sql.exec(s, ...a),
          rows = [...cursor];
        if(cursor.rowsRead)measureReads(cursor.rowsRead);
        if (this.budget)
          this.budget.observe(
            cursor.rowsRead,
            cursor.rowsWritten,
            this.engine.usageSource || "requests",
          );
        else {
          startup.read += cursor.rowsRead;
          startup.written += cursor.rowsWritten;
        }
        return rows;
      },
      (fn) => ctx.storage.transactionSync(fn),
    );
    this.fetchVoiceSource = (path) =>
      fetchJikan(path, fetch, { serverKey: env.TENRAI_SERVER_KEY });
    this.jikan = new JikanImport(this.engine, this.fetchVoiceSource, {
      accessMode: env.TENRAI_SERVER_KEY?.trim() ? "server-key" : "public",
    });
    this.aliases = new AliasSync(this.engine);
    this.budget = new SqlBudget(
      () => {
        const row = [
          ...ctx.storage.sql.exec(
            "SELECT value FROM catalog_meta WHERE key='sql-budget'",
          ),
        ][0];
        return row ? JSON.parse(row.value) : null;
      },
      (value) =>
        ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO catalog_meta VALUES('sql-budget',?)",
          JSON.stringify(value),
        ),
      Date.now,
      { mode: env.BACKGROUND_IMPORT_MODE },
    );
    this.budget.observe(startup.read, startup.written, "startup");
    if(patreonReady(env))this.patreon=new Patreon(this.engine,env);
    if(paypalEnabled(env,'https://amqtours.app')){
      this.paypalDonator=new PayPalDonator(this.engine,env);
      ctx.waitUntil(reviewMemberships(this.engine,env));
    }
  }
  async quizDirectory(path){
    // Only catalogue availability is shared. Personal bests stay per player.
    this.drawnDirectories??=new Map();
    let entry=this.drawnDirectories.get(path);
    if(!entry||Date.now()>=entry.until){
      entry={until:Date.now()+15000,pending:quizLibraryRequest(this.env,path,{})};
      this.drawnDirectories.set(path,entry);
    }
    try{
      const result=await entry.pending;
      if(!result&&this.drawnDirectories.get(path)===entry)this.drawnDirectories.delete(path);
      return result;
    }catch(error){
      if(this.drawnDirectories.get(path)===entry)this.drawnDirectories.delete(path);
      throw error;
    }
  }
  syncCommunityCards() {
    if (this._communitySynced) return;
    if (syncBundledCards(this.engine)) applyPortraitRepairs(this.engine);
    this._communitySynced = true;
  }
  async animeSongLibrary(input){
    const result=await quizLibraryRequest(this.env,'/songbook',input);
    if(!result)fail('The song library is unavailable.',503);
    return result;
  }
  async animeBoard(player,rows){
    try{await decorateProgress(this.engine,player,rows,input=>this.animeSongLibrary(input));}
    catch(error){
      console.error('Anime completion unavailable',error.message);
      for(const row of rows)row.completionUnavailable=true;
    }
  }
  async alarm() {
    // Rescue an interrupted import without losing its checkpoint or racing a lease.
    if (this.jikan.nextAlarm() || this.aliases.nextAlarm())
      await this.ctx.storage.setAlarm(Date.now() + 65000);
    if (!this.budget.paused()){
      await this.jikan.step();
      await indexGallery(this.engine,this.fetchVoiceSource);
    }
    await this.aliases.step();
    await this.patreon?.due();
    if(this.env.PAYPAL_LIVE_ENABLED==='1')await this.paypalDonator?.checkDueSubscription();
    this.engine.track("maintenance", () =>
      this.engine.tx(() => this.engine.economy.fundStarters()),
    );
    if (!this.budget.paused())
      this.engine.track("indexing", () =>
        this.engine.tx(() => this.engine.economy.anime.step()),
      );
    let next = this.engine.track("maintenance", () =>
      this.engine.ensureAuctions(),
    );
    try{await this.engine.flashSongs.prepare(input=>this.animeSongLibrary(input));}
    catch(error){
      console.warn('Flash Shop songs pending',error.message);
      next=Math.min(next,Date.now()+60_000);
    }
    this.engine.track("maintenance", () => this.cleanup());
    if(!this.budget.paused())backfillAnimeTitles(this.engine);
    try{await settleAnimeTitles(this.engine,input=>this.animeSongLibrary(input));}
    catch(error){console.error('Anime completion awards pending',error.message);}
    this.budget.flush(true);
    await this.scheduleAlarm(next);
  }
  recordQuizAlert(hit) {
    this.engine.quiz.recordAlert(hit);
  }
  async quizTrackSource(hash, quiz, runId, path) {
    const e=this.engine;
    const session=e.one("SELECT s.player FROM sessions s JOIN players p ON p.id=s.player WHERE token=? AND expires>? AND p.account_locked=0",hash,e.now());
    if (!session) return null;
    if (runId===null) {
      if (!this.env.HOST_TOKEN || !/^[0-9a-f]{32}$/.test(path)) return null;
      try {
        const pool=await e.quiz.audioPool(quiz,session.player,this.env.HOST_TOKEN);
        return pool.byTag.get(path) || null;
      } catch (error) {
        if (error.status===404) return null;
        throw error;
      }
    }
    const row=e.one(`SELECT data FROM quiz_runs WHERE player=? AND quiz=? AND json_extract(data,'$.id')=?
      UNION ALL SELECT draw AS data FROM quiz_preloads WHERE player=? AND quiz=? AND created>? AND json_extract(draw,'$.id')=? LIMIT 1`,
      session.player,quiz,runId,session.player,quiz,e.now()-3600000,runId);
    return row ? quizMediaSource(JSON.parse(row.data),path,quiz) : null;
  }
  async openQuizSession(session, sessionHash, q, run) {
    const view = await quizSessionStub(this.env, run.id).initialize({
      player: session.player, sessionHash, expires: session.expires, q, run,
    });
    view.run.sessionTicket = await quizSessionTicket(this.env, run.id, sessionHash, session.expires);
    return view;
  }
  quizSessionIds(player = null) {
    if (!this.env.QUIZ_SESSIONS) return [];
    return this.engine.all("SELECT player,data FROM quiz_runs" + (player ? " WHERE player=?" : ""),
      ...(player ? [player] : [])).flatMap(row => {
      const run = JSON.parse(row.data);
      return run.fast && !run.finished ? [{ player: row.player, run: run.id }] : [];
    });
  }
  async cancelQuizSessions(sessions, sessionHash = null) {
    await Promise.all(sessions.map(({ player, run }) =>
      quizSessionStub(this.env, run).revoke(player, sessionHash).catch(() => {
        console.warn(JSON.stringify({ event: "quiz_session_revoke_failed" }));
      })));
  }
  async quizAnswersMaster(){
    if(!this.quizMaster||Date.now()-this.quizMaster.at>86400000){
      try{this.quizMaster={at:Date.now(),...await loadQuizMaster(fetch,this.env.ASSETS,true)};}
      catch{this.quizMaster={at:Date.now()-86400000+60000,data:{masterListId:'export-or-song-cache',animeMap:{}},mode:'export-or-song-cache'};}
    }return this.quizMaster;
  }
  awardPlayOutcomeCredits(match, format, players, completedRounds, survivalResult) {
    return awardMatchCredits(this.engine, match, format, players, completedRounds, survivalResult);
  }
  watchedAnimeLists(players) {
    if (!Array.isArray(players) || players.length < 1) fail("Invalid lobby roster.");
    return this.engine.all("SELECT id,play_anime_list FROM players WHERE id IN (SELECT value FROM json_each(?)) AND play_anime_list IS NOT NULL",JSON.stringify(players))
      .map(row=>{const {provider,ids}=JSON.parse(row.play_anime_list);return {player:row.id,provider,ids};});
  }
  publishedQuizSongs(previousVersion, includeExportTitles = false) {
    const quizzes=this.engine.all('SELECT id,updated FROM quizzes WHERE published=1 ORDER BY id');
    const version=JSON.stringify(quizzes.map(q=>[q.id,q.updated]));
    if(previousVersion===version)return null;
    const rows=[];
    for(const quiz of quizzes){
      for(const entry of this.engine.all('SELECT data FROM quiz_songs WHERE quiz=? ORDER BY id',quiz.id)){
        const {audio,title,artist,type,answers,sourceIds,isDub,answerSource,workingTitles}=JSON.parse(entry.data);
        rows.push({audio,title,artist,type,answers,sourceIds,isDub,...(answerSource ? {answerSource} : {}),...(includeExportTitles && answerSource === "amq-export" ? {exportTitles:workingTitles?.length ? workingTitles : answers} : {})});
      }
    }
    return {version,rows};
  }
  maintainMarket(force = false) {
    const now = this.engine.now();
    if (!force && now < this.marketCheckedAt + 5000 && now < this.marketNext)
      return this.marketNext;
    this.marketNext = this.engine.ensureAuctions();
    this.marketCheckedAt = now;
    return this.marketNext;
  }
  async scheduleAlarm(auctionEnd = this.maintainMarket(true)) {
    const next = Math.min(
      auctionEnd,
      this.patreon?Math.max(Date.now()+30000,this.patreon.next()):Infinity,
      this.env.PAYPAL_LIVE_ENABLED==='1' && this.paypalDonator ? Math.max(Date.now()+30000,this.paypalDonator.nextSubscriptionCheck()) : Infinity,
      this.budget.paused()?Infinity:nextGallery(this.engine),
      this.engine.one('SELECT 1 FROM anime_completion_pending LIMIT 1') ||
        (!this.budget.paused() && this.engine.one("SELECT 1 FROM catalog_meta WHERE key='anime-title-backfill'"))
        ?Date.now()+30000:Infinity,
      this.budget.paused()
        ? nextBudgetDay(Date.now())
        : this.jikan.nextAlarm() || Infinity,
      this.aliases.nextAlarm() || Infinity,
      this.budget.paused()
        ? Infinity
        : this.engine.economy.anime.nextAlarm() || Infinity,
    );
    const existing=await this.ctx.storage.getAlarm();
    if(existing>Date.now() && existing<=next)return;
    if (existing !== next)
      await this.ctx.storage.setAlarm(next);
  }
  cleanup() {
    const e = this.engine,
      n = Date.now();
    e.run("DELETE FROM sessions WHERE expires<?", n);
    e.run("DELETE FROM throttle WHERE expires<?", n);
    e.run(
      "UPDATE players SET invite=NULL,invite_expires=NULL WHERE invite_expires<?",
      n,
    );
    // Economic receipts are retained so old retries can never repeat a credit award.
  }
  rate(key, limit) {
    const e = this.engine,
      n = Date.now();
    e.tx(() => {
      const r = e.one("SELECT * FROM throttle WHERE key=?", key);
      if (!r || r.expires < n)
        e.run("INSERT OR REPLACE INTO throttle VALUES(?,1,?)", key, n + 900000);
      else {
        if (r.count >= limit)
          fail("Too many attempts. Try again in 15 minutes.", 429);
        e.run("UPDATE throttle SET count=count+1 WHERE key=?", key);
      }
    });
  }
  settleTourStaff(plan) { return settleTourStaff(this.engine,plan); }
  async fetch(request) {
    try {
      return await this.handle(request);
    } catch (err) {
      const limited =
        storageQuotaResponse(err) || storageUnavailableResponse(err,"account-storage");
      if (limited) return limited;
      if (!err.status)
        console.error(
          JSON.stringify({ event: "request_failed", name: err.name }),
        );
      return json(
        {
          error: err.status
            ? err.message
            : "The request could not be completed. Please try again.",
        },
        err.status || 500,
        err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {},
      );
    } finally {
      try {
        this.budget.flush();
      } catch {
        /* The original quota failure must remain visible. */
      }
    }
  }
  async handle(request) {
    const e = this.engine,
      url = new URL(request.url),
      path = url.pathname.slice(5),
      post = request.method === "POST";
    // The Tours portal keys its archive, wallet check and appearance by numeric Tours ID.
    const portalIdentity = p => p?.tourId && url.hostname==="accounts.amqtours.app" ? {...p,id:p.tourId} : p;
    const patreonAction=path.startsWith('patreon-');
    const paypalAction = ['paypal-donator-start','paypal-donator-sync','paypal-donator-webhook'].includes(path);
    const authenticating = post && (path==="login"||path==="register");
    if(!authenticating&&!patreonAction&&!paypalAction)this.syncCommunityCards();
    // Timed quiz moves do not award starters or alter market/import alarms.
    // Leave shared housekeeping to normal requests and the existing alarm.
    const quizMove = [
      "quiz-start",
      "quiz-restart",
      "quiz-stop",
      "quiz-ready",
      "quiz-answer",
      "quiz-next",
    ].includes(path);
    const quizRun = path === "quiz-run" && !post;
    const quizPreference = ["quiz-favorite", "friend-set"].includes(path) && post;
    const friendsRead = path === "friends" && !post;
    const leaderboardRead = path === "quiz-leaderboard" && !post;
    const practiceRead = ["quiz-practice-pool","quiz-practice-audio"].includes(path) && !post;
    const playRead = ["play-state", "play-connect", "play-live", "play-history", "play-watch", "play-rankings", "quiz-play-rankings"].includes(path) && !post;
    if(path==="registration-policy-actor" && !post) return json(registrationPolicy);
    const reviewedRepair = ["host/quiz-countdown", "host/paid-special-refunds", "host/bop-xp-compensation"].includes(path);
    if (!authenticating && !patreonAction && !paypalAction && !quizMove && !quizRun && !quizPreference && !friendsRead && !leaderboardRead && path!=="music" && path!=="credit-mine" && !practiceRead && !playRead && !['chat-emojis','chat-emoji-image','login-check-in'].includes(path) && path!=='play-watch-unlock' && !path.startsWith('host/play-review') && !['host/play-library','host/play-register-amq','host/console-access','host/rhythm-leaderboard'].includes(path) && !path.startsWith('host/quiz-master') && !["quiz-event","quiz-event-audio","host/quiz-event"].includes(path) && !reviewedRepair) e.tx(() => e.economy.fundStarters());
    if (!["GET", "POST"].includes(request.method))
      fail("Method not allowed.", 405);
    let b = {};
    if (post) {
      // Drain the forwarded body before rejecting so the proxy does not try to
      // transfer a request stream after this object has returned its response.
      const reader = request.body?.getReader();
      let bytes = 0;
      const parts = [];
      if (reader)
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (
            bytes >
            (["host/quiz-save", "host/quiz-preview", "host/play-register-amq"].includes(path)
              ? 5000000
              : 1000000)
          ) {
            await reader.cancel();
            fail("Request too large.", 413);
          }
          parts.push(value);
        }
      const buffer = new Uint8Array(bytes);
      let offset = 0;
      for (const part of parts) {
        buffer.set(part, offset);
        offset += part.byteLength;
      }
      if(path==='patreon-webhook'&&(!this.patreon||!await validSignature(buffer,request.headers.get('X-Patreon-Signature'),this.env.PATREON_WEBHOOK_SECRET)))fail('Invalid webhook signature.',403);
      const raw = new TextDecoder().decode(buffer);
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin)
        fail("Cross-origin requests are not allowed.", 403);
      const mediaType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
      if (mediaType !== "application/json" && !(path === "patreon-webhook" && mediaType === "application/vnd.api+json"))
        fail("JSON is required.", 415);
      try {
        b = JSON.parse(raw);
      } catch {
        fail("Invalid JSON.");
      }
      if (!b || Array.isArray(b) || typeof b !== "object")
        fail("A JSON object is required.");
    }
    const secure = url.protocol === "https:",
      ip = request.headers.get("CF-Connecting-IP") || "local";
    const raw = request.headers
      .get("Cookie")
      ?.match(/(?:^|;\s*)amq_session=([a-f0-9]{48})(?:;|$)/)?.[1];
    const sessionHash = raw ? await digest(raw) : null;
    if (path === "health")
      return json({ ok: true, service: "AMQ Tours Gatcha" });
    if (path === "quiz-event" && post) return json(await eventAction(this.ctx.storage,b));
    if (path === "quiz-event-audio" && !post) return eventAudio(this.ctx.storage,url,request);
    if (path.startsWith("host/")) {
      const provided = request.headers.get("Authorization") || "";
      const hostTokenValid =
        this.env.HOST_TOKEN?.length >= 32 &&
        equal(
          await digest(provided),
          await digest("Bearer " + this.env.HOST_TOKEN),
        );
      const quizRoute = (post ? quizConsoleWrites : quizConsoleReads).has(path);
      const requireHost = () => {
        if (!hostTokenValid && !e.adminSession(sessionHash)) {
          if (e.quizMakerSession(sessionHash)) {
            if (quizRoute) return;
            fail("Quiz Maker access is limited to the Quiz tab.", 403);
          }
          // Opening a signed-out console is a normal session check.
          const checkingSession = !post && !provided && !raw && (path === "host/console-access" ||
            (path === "host/state" && url.searchParams.get("section") === "rewards"));
          if (!checkingSession) this.rate("host:" + ip, 20);
          fail(
            "Sign in with an administrator account or supply a valid host token.",
            401,
          );
        }
      };
      requireHost();
      if (path === "host/quiz-event" && post) return json(await registerEvent(this.ctx.storage,b));
      const quizEditor = () => hostTokenValid ? "Host API" : e.one(
        "SELECT COALESCE(p.display_name,p.name) AS name FROM sessions s JOIN players p ON p.id=s.player WHERE s.token=?",
        sessionHash,
      ).name;
      if (path === "host/rhythm-leaderboard") {
        const player=e.hostIdentity(sessionHash);
        if(!player)fail('Sign in with your host account to use the leaderboard.',401);
        const board=this.rhythmLeaderboard ??= new RhythmLeaderboard(e);
        if(!post)return json(board.read(player,url.searchParams.get('song'),url.searchParams.get('difficulty')));
        if(b.action==='start')return json(board.begin(player,b.song,b.difficulty));
        if(b.action==='finish'){
          if(b.ticket!==undefined && !await validRhythmTicket(this.env.HOST_TOKEN,sessionHash,b.id,b.ticket))
            fail('Your ranked run authorization is invalid or has expired.',403);
          return json(board.finish(player,b,b.ticket));
        }
        fail('Unknown leaderboard action.');
      }
      if (path === "host/console-access" && !post)
        return json({role: hostTokenValid || e.adminSession(sessionHash) ? "Host" : "Quiz Maker",
          ...(e.quiz.canReviewAlerts(e.hostIdentity(sessionHash)) ? {canReviewQuizAlerts:true} : {})});
      if (path === "host/play-quiz-alerts" && !post)
        return json({integrityAlerts:e.quiz.alerts(e.hostIdentity(sessionHash))});
      if (path === "host/quiz-maker-access" && post) {
        const actor = hostTokenValid ? "host-token" : e.hostIdentity(sessionHash);
        return json(e.mutate("host:quiz-maker-access", request.headers.get("Idempotency-Key"), {actor, player:b.player, enabled:b.enabled},
          () => e.setQuizMakerAccess(actor, b)));
      }
      if(path==='host/play-register-amq' && post){
        const result=await quizLibraryRequest(this.env,'/play-register-amq',b);
        if(!result)fail('Song library unavailable.',503);
        return json(result);
      }
      if(path==='host/play-library'){
        if (post && b.view==='broken-links') return json(await quizLibraryRequest(this.env,'/play-link-audit',b));
        if (post && b.view==='missing-songs') return json(await quizLibraryRequest(this.env,'/play-missing-songs'));
        if (post && b.view==='coverage-songs') return json(await quizLibraryRequest(this.env,'/play-coverage-songs',b));
        const refreshOfficial=post && b.source==='official';
        const inventory=refreshOfficial
          ? await quizLibraryRequest(this.env,'/refresh-official',{},undefined,officialActorName)
          : await quizLibraryRequest(this.env,'/play-inventory',post?{}:undefined);
        if(!inventory)fail('Song library unavailable.',503);
        return json(inventory);
      }
      if(path==='host/play-sheet'){
        const actor=sheetActor(this.env);
        if(!actor)fail('Sheet refresh is unavailable.',503);
        return json(post?await actor.startSheetRefresh():await actor.sheetStatus());
      }
      if(path==='host/play-review'&&post){
        const queue=this.env.PLAY_QUEUE?.getByName('play-queues-v1');
        if(!queue||typeof b.match!=='string'||!await queue.hasReview(b.match))fail('Match review not found.',404);
        if(!['unreviewed','reviewing','resolved'].includes(b.status)||typeof b.note!=='string'||b.note.length>1000)fail('Choose a review status and use at most 1,000 characters.');
        requireHost();
        const actor=e.hostIdentity(sessionHash)||(hostTokenValid?'Host console':null);
        return json(await this.env.PLAY_MATCHES.getByName(b.match).saveReview({status:b.status,note:b.note,by:actor,at:Date.now()}));
      }
      if(path==='host/play-review'&&!post){
        const queue=this.env.PLAY_QUEUE?.getByName('play-queues-v1');
        if(!queue)fail('Match review is unavailable.',503);
        const id=url.searchParams.get('match');
        if(!id){const result=await queue.reviews(Object.fromEntries(url.searchParams));requireHost();return json(result);}
        if(!/^[a-f0-9-]{36}$/.test(id)||!await queue.hasReview(id))fail('Match review not found or expired.',404);
        const result=await this.env.PLAY_MATCHES.getByName(id).review(Object.fromEntries(url.searchParams));
        if(result&&url.searchParams.get('view')==='settlement'){
          result.ratingReceipt=await queue.ratingReceipt(id);
          const wallet=e.one("SELECT at,result FROM receipts WHERE scope='play:match-credits' AND key=?",id);
          result.creditReceipt=wallet?{at:wallet.at,players:JSON.parse(wallet.result)}:null;
        }
        requireHost();if(!result)fail('Match review not ready or expired.',404);return json(result);
      }
      const requireOwner = () => {
        requireHost();
        if (!hostTokenValid && e.hostIdentity(sessionHash) !== "368")
          fail(
            "Only arpia97 can manage host permissions or privileged accounts.",
            403,
          );
      };
      if(path==='host/donator-receipt' && post){
        requireOwner();
        return json(e.tx(()=>e.economy.recordDonatorMonth(b)));
      }
      if(path==='host/play-review-rating-repair'){
        requireOwner();
        return json(await this.env.PLAY_QUEUE.getByName('play-queues-v1').repairDelayedRatings(post&&b.apply===true));
      }
      if(path==='host/play-review-balanced-ratings'){
        requireOwner();
        return json(await this.env.PLAY_QUEUE.getByName('play-queues-v1').migrateBalancedRatings(post&&b.apply===true));
      }
      if (
        [
          "host/quiz-countdown",
          "host/paid-special-refunds",
          "host/quiz-retirement-preview",
          "host/quiz-retirement",
          "host/quiz-retirement-receipt",
          "host/permissions",
          "host/account-lock",
          "host/fusion-revert-preview",
          "host/fusion-revert",
          "host/fusion-revert-receipt",
          "host/admin-account",
          "host/mahjong-revert",
          "host/mahjong-reversal-preview",
          "host/mahjong-reversal-receipt",
          "host/economy-repair-preview",
          "host/economy-repair",
          "host/economy-repair-receipt",
          "host/account-rollback-preview",
          "host/account-rollback",
          "host/account-rollback-receipt",
        ].includes(path) ||
        (path === "host/reset-all" && b.deleteRegistry) ||
        (["host/reset", "host/invite"].includes(path) &&
          e.one("SELECT is_admin FROM players WHERE id=?", b.player || "")
            ?.is_admin)
      )
        requireOwner();
      if (path === "host/fusion-revert-preview" && !post)
        return json(
          e.economy.fusion.reversalPreview(
            url.searchParams.get("player"),
            url.searchParams.get("key"),
          ),
        );
      if (path === "host/fusion-revert-receipt" && !post) {
        const receipt = e.one(
          "SELECT result FROM receipts WHERE scope='host:fusion-revert' AND key=?",
          text(url.searchParams.get("key"), 100),
        );
        return json({ result: receipt ? JSON.parse(receipt.result) : null });
      }
      if (path === "host/fusion-revert" && post) {
        if (b.confirmation !== "REVERT FUSION")
          fail("Confirm the reviewed fusion restoration.");
        const key = text(request.headers.get("Idempotency-Key"), 100);
        if (key !== b.sourceKey)
          fail("Use the original fusion key for this restoration.");
        return json(
          e.mutate("host:fusion-revert", key, b, () =>
            e.economy.fusion.reverse(
              text(b.player, 100),
              text(b.sourceKey, 100),
            ),
          ),
        );
      }
      if (path === "host/quiz-countdown") {
        if (!post) return json(quizCountdownPlan(e, integer(Number(url.searchParams.get("after") || 0), 0)));
        const key = text(request.headers.get("Idempotency-Key"), 100);
        return json(e.mutate("host:quiz-countdown", key, b, () => applyQuizCountdown(e, b)));
      }
      if (path === "host/paid-special-refunds") {
        if (!post) return json({ buyers: paidSpecialRefundPlan(e, Number(url.searchParams.get("revision") || 1)) });
        const key = text(request.headers.get("Idempotency-Key"), 100);
        return json(e.mutate("host:paid-special-refunds", key, b, () => applyPaidSpecialRefund(e, b)));
      }
      if (path === "host/quiz-retirement-preview" && !post)
        return json(e.tx(() => quizRetirementPreview(e)));
      if (path === "host/quiz-retirement-receipt" && !post) {
        const saved = e.one("SELECT result FROM receipts WHERE scope=? AND key=?", AKINO_RETIREMENT_SCOPE, AKINO_RETIREMENT_ID);
        return json({ result: saved ? JSON.parse(saved.result) : null });
      }
      if (path === "host/quiz-retirement" && post) {
        const key = text(request.headers.get("Idempotency-Key"), 100);
        if (key !== AKINO_RETIREMENT_ID) fail("Use the authorized quiz removal ID.");
        const bookmark = await this.ctx.storage.getCurrentBookmark();
        requireOwner();
        return json(e.mutate(AKINO_RETIREMENT_SCOPE, key, b, () => retireAkinoQuiz(e, b, bookmark)));
      }
      if (path === "host/quiz-scores-reset" && post)
        return json(
          e.mutate(
            "host:quiz-scores-reset",
            request.headers.get("Idempotency-Key"),
            b,
            () => e.quiz.resetScores(b),
          ),
        );
      if (path === "host/quiz-delete" && post)
        return json(
          e.mutate(
            "host:quiz-delete",
            request.headers.get("Idempotency-Key"),
            b,
            () => e.quiz.deleteQuiz(b),
          ),
        );
      if (path === "host/permissions" && post) {
        return json(
          e.mutate(
            "host:permissions",
            request.headers.get("Idempotency-Key"),
            b,
            () => e.setHostAccess("368", b),
          ),
        );
      }
      if (["host/account-rollback-preview", "host/account-rollback"].includes(path) && post) {
        const { digest: expected,...plan } = b;
        const actual = await digest(JSON.stringify(plan));
        if (actual !== expected) fail("Rollback manifest digest changed.",409);
        requireOwner();
        const funding = plan.repairId === FUNDING_RECOVERY_ID;
        if (funding && actual !== FUNDING_RECOVERY_DIGEST)
          fail("The funding manifest is not the reviewed correction.", 409);
        const targeted = plan.repairId === TARGETED_RECOVERY_ID;
        if (targeted && actual !== TARGETED_RECOVERY_DIGEST)
          fail("The recovery manifest is not the reviewed correction.", 409);
        let scopeDigest = null;
        const group = plan.repairId === SPECIALPACK_ROLLBACK_ID;
        if (group) {
          scopeDigest = await digest(JSON.stringify(plan.scope));
          if (scopeDigest !== SPECIALPACK_SCOPE_DIGEST)
            fail("The rollback scope is not the reviewed correction.", 409);
          requireOwner();
        }
        if (path.endsWith("-preview"))
          return json(e.tx(() => funding ? inspectFundingRecovery(e,plan,actual) : targeted ? inspectTargetedRecovery(e,plan,actual) : group ? inspectSpecialPackRollback(e,plan,scopeDigest) : inspectAccountRollback(e,plan)));
        const key = text(request.headers.get("Idempotency-Key"),100);
        if (key !== plan.repairId) fail("Use the rollback ID as the request key.");
        const bookmark = await this.ctx.storage.getCurrentBookmark();
        requireOwner();
        return json(e.mutate("host:account-rollback",key,b,() => funding ? applyFundingRecovery(e,plan,actual,bookmark) : targeted ? applyTargetedRecovery(e,plan,actual,bookmark) : group ? applySpecialPackRollback(e,plan,actual,bookmark,scopeDigest) : applyAccountRollback(e,plan,actual,bookmark)));
      }
      if (path === "host/account-rollback-receipt" && !post) {
        const saved = e.one("SELECT result FROM receipts WHERE scope='host:account-rollback' AND key=?",text(url.searchParams.get("id"),100));
        return json({result:saved ? JSON.parse(saved.result) : null});
      }
      if (
        ["host/economy-repair-preview", "host/economy-repair"].includes(path) &&
        post
      ) {
        const { digest: expected, ...plan } = b;
        const actual = await digest(JSON.stringify(plan));
        if (actual !== expected)
          fail("Repair digest does not match the reviewed manifest.", 409);
        requireOwner();
        if (path.endsWith("-preview"))
          return json(e.tx(() => inspectEconomyRepair(e, plan)));
        const key = text(request.headers.get("Idempotency-Key"), 100);
        if (key !== plan.repairId)
          fail("Use the repair ID as the idempotency key.");
        const bookmark = await this.ctx.storage.getCurrentBookmark();
        requireOwner();
        return json(
          e.mutate("host:economy-repair", key, b, () =>
            applyEconomyRepair(e, plan, actual, bookmark),
          ),
        );
      }
      if (path === "host/economy-repair-receipt" && !post) {
        const saved = e.one(
          "SELECT result FROM receipts WHERE scope='host:economy-repair' AND key=?",
          text(url.searchParams.get("id"), 100),
        );
        return json({ result: saved ? JSON.parse(saved.result) : null });
      }
      if (path === "host/mahjong-reversal-preview" && !post)
        return json(
          e.economy.mahjong.reversalPreview(
            url.searchParams.get("player"),
            Number(url.searchParams.get("limit") || 100),
          ),
        );
      if (path === "host/mahjong-reversal-receipt" && !post) {
        const r = e.one(
          "SELECT result FROM receipts WHERE scope='host:host/mahjong-revert' AND key=?",
          text(url.searchParams.get("key"), 100),
        );
        return json({ result: r ? JSON.parse(r.result) : null });
      }
      if (path === "host/enhancement-migration" && !post) {
        const requestedRevision = url.searchParams.get("revision");
        const migration = requestedRevision
          ? e.one(
              "SELECT * FROM enhancement_migrations WHERE revision=?",
              integer(Number(requestedRevision), 2, ENHANCEMENT_REVISION),
            )
          : e.one(
              "SELECT * FROM enhancement_migrations ORDER BY revision DESC LIMIT 1",
            );
        if (!migration) fail("Enhancement migration receipt not found.", 404);
        const result = {
          ...migration,
          invalidInventoryLevels: e.one(
            "SELECT count(*) AS n FROM inventory WHERE level<1 OR level>6",
          ).n,
        };
        if (url.searchParams.get("audit") === "1") {
          requireOwner();
          result.rows = (
            migration.revision >= 3
              ? e.all(
                  "SELECT * FROM enhancement_revision_rows WHERE revision=? ORDER BY location,record_key",
                  migration.revision,
                )
              : e.all(
                  "SELECT * FROM enhancement_migration_rows ORDER BY location,record_key",
                )
          ).map((r) => ({
            ...r,
            before: JSON.parse(r.before_json),
            after: JSON.parse(r.after_json),
          }));
          result.enhancements = e
            .all(
              "SELECT scope,key,input,result,at FROM receipts WHERE scope LIKE '%:enhance' AND at<=? ORDER BY at,key",
              migration?.at || 0,
            )
            .map((r) => ({
              scope: r.scope,
              key: r.key,
              at: r.at,
              input: JSON.parse(r.input),
              result: JSON.parse(r.result),
            }));
          const auditPlayer = url.searchParams.get("player");
          if (auditPlayer) {
            const player = text(auditPlayer, 100);
            const actions = [
              "pack",
              "daily-pack",
              "enhance",
              "sell-instant",
              "sell-batch",
              "alchemy-feed",
              "alchemy-draw",
              "shop-buy",
              "buyout",
              "claim",
              "trade-list",
              "trade-offer",
              "trade-accept",
              "trade-withdraw",
              "list-card",
              "cancel-listing",
              "fusion",
            ];
            result.history = e
              .all(
                "SELECT scope,key,input,result,at FROM receipts WHERE scope IN (" +
                  actions.map(() => "?").join(",") +
                  ") AND at<=? ORDER BY at,key LIMIT 3000",
                ...actions.map((a) => player + ":" + a),
                migration.at,
              )
              .map((r) => ({
                ...r,
                input: JSON.parse(r.input),
                result: JSON.parse(r.result),
              }));
            result.playerLedger = e.all(
              "SELECT * FROM ledger WHERE player=? AND at<=? ORDER BY id",
              player,
              migration.at,
            );
            const card = url.searchParams.get("card");
            if (card)
              result.cardTransactions = {
                market: e.all(
                  "SELECT * FROM market_listings WHERE card=?",
                  card,
                ),
                auctions: e.all("SELECT * FROM auctions WHERE card=?", card),
                tradeListings: e.all(
                  "SELECT * FROM trade_listings WHERE card=?",
                  card,
                ),
                tradeOffers: e.all(
                  "SELECT * FROM trade_offer_cards WHERE card=?",
                  card,
                ),
              };
          }

          result.current = result.rows
            .filter((r) => r.location === "inventory")
            .map((r) => ({
              player: r.before.player,
              card: r.before.card,
              inventory:
                e.one(
                  "SELECT * FROM inventory WHERE player=? AND card=?",
                  r.before.player,
                  r.before.card,
                ) || null,
            }));
        }
        return json(result);
      }
      if (path === "host/bop-xp-compensation") {
        requireOwner();
        if (post && b.confirmation !== "compensate historical bop XP")
          fail("Confirm the historical bop XP compensation.");
        const saved = savedBopCompensation(e);
        if (saved) return json(saved);
        const plan = bopCompensationPlan(e);
        const source = bopCompensationSource(plan), sourceDigest = await digest(source);
        requireOwner();
        if (!post) {
          const { source: evidence, ...preview } = plan;
          return json({ ...preview, expectedDigest: sourceDigest, sourceReceipts: evidence.length });
        }
        if (b.expectedDigest !== sourceDigest)
          fail("The historical draw evidence changed. Preview compensation again.", 409);
        const bookmark = await this.ctx.storage.getCurrentBookmark();
        requireOwner();
        return json(e.tx(() => applyBopCompensation(e, plan, source, sourceDigest, bookmark)));
      }
      if (path === "host/alchemy-compensation") {
        requireOwner();
        if (post && b.confirmed !== true)
          fail("Confirm the Alchemy XP compensation.");
        return json(e.tx(() => alchemyCompensation(e, post)));
      }
      if (path === "host/quiz-answer-repair") {
        requireOwner();
        if (post && b.confirmed !== true)
          fail("Confirm the quiz answer repair.");
        const saved = e.tx(() => repairQuizAnswers(e, null));
        if (saved) return json(saved);
        const master = await loadQuizMaster(fetch, this.env.ASSETS, true);
        requireOwner();
        return json(
          e.tx(() => repairQuizAnswers(e, master.data, post, b.signature, post ? quizEditor() : null)),
        );
      }
      if (path === "host/quiz-songs" && !post)
        return json(e.quiz.hostSongs(url.searchParams.get("id")));
      if(path==='host/quiz-master'&&!post){const result=await quizLibraryRequest(this.env,'/status');requireHost();if(!result)fail('The Song Cache Is Not Configured.',503);return json(result);}
      if(path==='host/quiz-master-refresh'&&post){const result=await quizLibraryRequest(this.env,'/refresh',b,text(request.headers.get('Idempotency-Key'),100));requireHost();if(!result)fail('The Song Cache Is Not Configured.',503);if(b.action==='start')this.quizMaster=null;return json(result);}
      if(path==='host/quiz-master-sync'&&post){
        const id=text(b.quiz,100),key=text(request.headers.get('Idempotency-Key'),100),fingerprint={digest:await digest(JSON.stringify(b))};
        const before=e.all('SELECT id,data FROM quiz_songs WHERE quiz=? ORDER BY id',id);if(!before.length)fail('Choose a Saved Quiz.');
        const library=await quizLibraryRequest(this.env,'/lookup',libraryQuery(before.map(row=>JSON.parse(row.data))));if(!library)fail('The Song Cache Is Not Configured.',503);
        const master=await this.quizAnswersMaster();requireHost();return json(e.mutate('host:quiz-master-sync',key,fingerprint,()=>syncQuizLibraryAnswers(e,id,before,master.data,library,quizEditor())));
      }
      if (path === "host/quizzes" && !post)
        return json({quizzes:e.quiz.list(null,true)});
      if (path === "host/quiz-audio-check" && post) {
        this.quizLinkCache ||= new Map();
        const result = await checkQuizAudio(
          b.songs,
          fetch,
          this.quizLinkCache,
          Date.now(),
          b.force === true,
        );
        requireHost();
        return json(result);
      }
      if (["host/quiz-save", "host/quiz-preview"].includes(path) && post) {
        const preview = path === "host/quiz-preview";
        const key = text(request.headers.get("Idempotency-Key"), 100);
        const fingerprint = { digest: await digest(JSON.stringify(b)) };
        const saved =
          !preview &&
          e.one(
            "SELECT input,result FROM receipts WHERE scope='host:quiz-save' AND key=?",
            key,
          );
        if (saved) {
          if (saved.input !== JSON.stringify(fingerprint))
            fail("This request ID was used for a different action.", 409);
          return json(JSON.parse(saved.result));
        }
        if (b.input !== undefined) {
          await this.quizAnswersMaster();
          let prepared;
          try {
            const sheet=await (this.sheetSource??=currentSheet(this.env))();
            const published=this.publishedQuizSongs(this.importQuizIndex?.version,true);
            if (published) {
              const uploads = published.rows.filter(row => row.exportTitles?.length)
                .map(row => ({...row,answers:row.exportTitles}));
              this.importQuizIndex = {...indexQuizRecordings(published.rows),uploads:indexQuizRecordings(uploads),version:published.version};
            }
            const quizzes=this.importQuizIndex;
            const official=new Map();
            for(const entry of sheet.official||[]){
              if(entry[0])official.set('a:'+entry[0],entry);
              if(entry[1])official.set('n:'+entry[1],entry);
            }
            const importedRows=quizImportRows(b.input).map(row=>{
              if(!row||typeof row!=='object')return row;
              const top=sheetRecording(sheet,bestMasterRecord(sheet,[row]));
              const saved=quizzes.rows[bestMasterRecord(quizzes,[row])];
              const last=official.get('n:'+row.annSongId)||official.get('a:'+row.amqSongId);
              return {...row,audio:quizRowAudio(row)||top?.audio||saved?.audio,
                annId:row.annId??top?.annId??saved?.sourceIds?.annIds?.[0]??last?.[2],
                songName:row.songInfo?.songName||top?.title||saved?.title||row.songName||row.songTitle||last?.[4],
                songArtist:row.songInfo?.artist||top?.artist||saved?.artist||row.songArtist||row.artist||last?.[5],
                songType:row.songInfo?.type||top?.type||saved?.type||row.songType||last?.[3]};
            });
            const query=libraryQuery(importedRows.filter(Boolean));
            const unknown=importedRows.filter(row=>row&&!row.annSongId&&!row.amqSongId&&
              (quizRowAudio(row)||((row.songName||row.songTitle)&&(row.artist||row.songArtist)))&&
              bestMasterRecord(sheet,[row])===undefined&&bestMasterRecord(quizzes,[row])===undefined);
            query.recordings=unknown.map(row=>({audio:quizRowAudio(row),title:row.songName||row.songTitle,artist:row.songArtist||row.artist,annId:row.annId}));
            const library=await quizLibraryRequest(this.env,'/lookup',query)||{songs:[]};
            for(const [i,id] of (library.resolvedIds||[]).entries())if(id)unknown[i].annSongId=id;
            this.quizAudioCache ||= new Map();
            const rows = await resolveQuizImport(
              importedRows,
              fetch,
              this.quizAudioCache,
              Date.now(),
              library.songs,
            );
            const matched=masterImportAnswers(sheet,rows);
            prepared = prepareQuizSongs(rows, this.quizMaster.data,library,matched,masterImportAnswers(quizzes,rows),masterImportAnswers(quizzes.uploads,rows));
            if(matched.size)prepared.masterListId+=' + '+sheet.version;
          } catch (err) {
            fail(err.message, err.status || 400);
          }
          if (preview) {
            requireHost();
            return json({
              songs: prepared.songs,
              rejected: prepared.rejected,
            });
          }
          prepared = applyQuizAudioReview(
            prepared,
            b,
            this.quizLinkCache || new Map(),
          );
          if (!prepared.songs.length)
            fail(
              "No playable MP3 songs matched AMQ. " +
                (prepared.rejected
                  .slice(0, 3)
                  .map((r) => "Row " + r.row + ": " + r.reason)
                  .join("; ") || "The uploaded song list is empty."),
            );
          b = {
            ...b,
            songs: prepared.songs,
            rejected: prepared.rejected,
            source: prepared.masterListId,
          };
          delete b.input;
        } else {
          if (preview) fail("Select a song JSON to review.");
          delete b.songs;
        }
        requireHost();
        return json(
          e.mutate("host:quiz-save", key, fingerprint, () => ({
            ...e.quiz.save(b, quizEditor()),
            answerSource: this.quizMaster?.mode || "saved",
            answerVersion: b.source,
          })),
        );
      }
      if (path === "host/credit-audit" && !post)
        return json(e.creditAudit.page(Object.fromEntries(url.searchParams)));
      if (path === "host/activity-csv" && !post)
        return new Response(e.creditAudit.recentCSV(), {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition":
              'attachment; filename="amqtours-recent-activity-12h.csv"',
            "Cache-Control": "no-store",
          },
        });
      if (path === "host/state" && !post) {
        // Older clients request the full overview. The console requests one section.
        const section = url.searchParams.get("section");
        const needs = (...sections) => !section || sections.includes(section);
        const data = {};
        if (needs('rewards')) {
          const hostId = sessionHash ? e.hostIdentity(sessionHash) : null;
          data.currentHost = hostId ? {id:hostId,name:e.player(hostId).name} : null;
        }
        if (needs("rewards", "players", "credit-audit", "resets")) {
          const fields = needs("players") ? ",earned,is_admin,is_quiz_maker,account_locked,unverified,password IS NOT NULL AS registered" : "";
          data.players = e.all("SELECT id,COALESCE(display_name,name) AS name,balance,(SELECT tour_id FROM tour_account_links WHERE player=players.id) AS tourId" + fields + " FROM players WHERE id NOT IN (SELECT tour_id FROM tour_account_links) ORDER BY name");
        }
        if (needs("players", "rewards")) data.aliases = e.all("SELECT player,alias FROM account_aliases ORDER BY alias");
        if (needs("rewards")) data.usernames = e.all("SELECT player,label FROM usernames ORDER BY player,at");
        if (needs("players")) {
          data.availableTours=e.availableTours();
          data.canManageHosts = hostTokenValid || e.hostIdentity(sessionHash) === "368";
          data.aliasSync = this.aliases.status();
        }
        if (needs("pickems")) {
          data.pickems = e.all("SELECT * FROM pickems ORDER BY id DESC LIMIT 100");
          data.pickemEvents = e.all("SELECT * FROM pickem_events ORDER BY id DESC LIMIT 30")
            .map(event => ({ ...event, teams: JSON.parse(event.teams) }));
        }
        if (needs("catalog")) {
          data.settings = Object.fromEntries(e.all("SELECT * FROM settings").map(s => [s.key, s.value]));
          data.catalogSummary = e.catalogStore.summary();
          data.catalog = ["character", "seiyuu"].map(kind => ({ kind, count: data.catalogSummary[kind] }));
          data.seiyuuImport = this.jikan.status();
          data.resourceBudget = this.budget.status();
          data.cards = e.catalogStore.page("character", "", 1, 40).cards;
        }
        if (needs("activity")) data.ledger = e.all("SELECT * FROM ledger ORDER BY id DESC LIMIT 100");
        return json(data);
      }
      if (path === "host/jikan-status" && !post)
        return json(this.jikan.status());
      if (path === "host/pickem-event" && !post)
        return json(e.pickemEvents.read(Number(url.searchParams.get("event"))));
      if (path === "host/pickem-match" && !post)
        return json(
          e.pickemEvents.match(Number(url.searchParams.get("pickem"))),
        );
      if (path === "host/acdb-retirement" && !post)
        return json(e.catalogStore.retirementPreview());
      if (!post) fail("POST required.", 405);
      if (path === "host/deduction-preview") return json(e.deductionQuote(b));
      if (path === "host/participation-preview")
        return json(e.participation.preview(b.text));
      if (path === "host/aliases-sync") {
        const status = await this.aliases.step(true);
        requireHost();
        await this.scheduleAlarm();
        return json({
          message:
            status.status === "synced"
              ? "AMQ Tours aliases synchronized."
              : "Alias sync: " + status.status,
          aliasSync: status,
        });
      }
      if (path === "host/replace-acdb") {
        const result = e.mutate(
          "host:replace-acdb",
          request.headers.get("Idempotency-Key"),
          b,
          () => ({
            ...e.catalogStore.retireAcdb(b.confirmation),
            import: this.jikan.enableCharacters(),
          }),
        );
        await this.scheduleAlarm();
        return json(result);
      }
      if (path === "host/anime-appearances-start") {
        const status = e.mutate(
          "host:anime-appearances-start",
          request.headers.get("Idempotency-Key"),
          b,
          () => this.jikan.startAppearances(b.priority || []),
        );
        await this.scheduleAlarm();
        return json({
          message:
            "Anime appearance enrichment scheduled. Existing cards and discovery checkpoints are preserved.",
          import: status,
        });
      }
      if (path === "host/favorites-refresh") {
        const status = e.tx(() =>
          this.jikan.refreshFavorites(b.intervalDays ?? 15),
        );
        await this.scheduleAlarm();
        return json({
          message:
            "Favorites refresh scheduled. Progress and retries are automatic.",
          import: status,
        });
      }
      if (path === "host/jikan-start" || path === "host/jikan-pause") {
        const status = path.endsWith("start")
          ? this.jikan.start()
          : this.jikan.pause();
        await this.scheduleAlarm();
        return json({
          message:
            status.status === "paused"
              ? "Tenrai import and favorites refresh paused."
              : "Tenrai import scheduled. Progress is saved automatically.",
          import: status,
        });
      }
      if (path === "host/admin-account") {
        const id = text(b.player, 100);
        if (id !== "368") fail("Host access belongs only to arpia97.", 403);
        const hash = await passwordHash(b.password, undefined, 8);
        requireOwner();
        e.tx(() => {
          if (e.one("SELECT password FROM players WHERE id=?", id)?.password)
            fail(
              "This player already has an account. Existing passwords are not overwritten.",
              409,
            );
          e.host("players", {
            players: [{ id, name: text(b.name || id, 100) }],
          });
          e.run(
            "UPDATE players SET password=?,is_admin=1,invite=NULL,invite_expires=NULL WHERE id=?",
            hash,
            id,
          );
          e.run("DELETE FROM sessions WHERE player=?", id);
        });
        return json({ message: "Administrator account created.", player: id });
      }
      if (path === "host/jikan-probe") {
        const data = await this.fetchVoiceSource("/anime/1/characters");
        const cards = voiceCards(data.data, "Cowboy Bebop");
        return json({
          available: true,
          provider: "Tenrai",
          actorCount: cards.length,
          examples: cards.slice(0, 3),
        });
      }
      if (path === "host/acdb-chunk")
        return json(e.tx(() => e.catalogStore.importChunk(b)));
      if (path === "host/acdb-chunks") {
        if (
          !Array.isArray(b.chunks) ||
          b.chunks.length < 1 ||
          b.chunks.length > 8
        )
          fail("Send one to eight catalog chunks.");
        return json(
          e.tx(() => ({
            saved: b.chunks.map((c) => e.catalogStore.importChunk(c)),
          })),
        );
      }
      if (path === "host/acdb-activate") {
        const result = e.tx(() => e.catalogStore.activate(b));
        const next = e.ensureAuctions();
        if (!(await this.ctx.storage.getAlarm()))
          await this.ctx.storage.setAlarm(next);
        return json(result);
      }
      if (path === "host/invite") {
        const id = text(b.player, 100),
          p = e.player(id);
        e.assertAccountUnlocked(id);
        if (e.one("SELECT password FROM players WHERE id=?", id).password)
          fail("This player already registered. Use account reset instead.");
        const custom = b.code !== undefined;
        if (custom) requireOwner();
        const code = custom ? text(b.code, 128) : token();
        if (code.length < 4) fail("Use at least four characters for a one-use code.");
        const hash = await digest(code);
        requireHost();
        const expiresAt = e.tx(() => {
          e.assertAccountUnlocked(id);
          if(e.resolvePlayer(id)!==id) fail("This Tours ID is linked to a registered account.",409);
          const current = e.one("SELECT password,is_admin,invite,invite_expires FROM players WHERE id=?", id);
          if (current.password) fail("This player already registered. Use account reset instead.");
          if (current.is_admin || custom) requireOwner();
          // Retrying the same owner-issued code must not extend its lifetime.
          if (custom && equal(current.invite, hash) && current.invite_expires > Date.now())
            return current.invite_expires;
          const expires = Date.now() + 7 * 86400000;
          e.run("UPDATE players SET invite=?,invite_expires=? WHERE id=?", hash, expires, p.id);
          return expires;
        });
        return json({
          message: "One-use code created. It expires in seven days.",
          code,
          player: id,
          expiresAt,
        });
      }
      if (path === "host/reset") {
        const id = text(b.player, 100);
        e.player(id);
        const code = token(),
          hash = await digest(code);
        requireHost();
        if (e.player(id).is_admin) requireOwner();
        e.tx(() => {
          if(e.resolvePlayer(id)!==id) fail("Select the linked account to recover access.",409);
          e.run(
            "UPDATE players SET password=NULL,invite=?,invite_expires=?,access_reset=1 WHERE id=?",
            hash,
            Date.now() + 7 * 86400000,
            id,
          );
          e.run("DELETE FROM sessions WHERE player=?", id);
        });
        await this.cancelQuizSessions(this.quizSessionIds(id));
        return json({
          message:
            "Account access reset. Existing sessions revoked; wallet and cards preserved.",
          code,
          player: id,
        });
      }
      const revokedQuizSessions = (path === "host/account-lock" && b.locked === true) ||
          path === "host/reset-player" || path === "host/reset-all"
        ? this.quizSessionIds(path === "host/reset-all" ? null : b.player) : [];
      const result = e.mutate(
        "host:" + path,
        request.headers.get("Idempotency-Key"),
        b,
        () =>
          e.creditAudit.asHost(
            (sessionHash ? e.hostIdentity(sessionHash) : null) || (hostTokenValid ? 'host-token' : null),
            () => e.host(path.slice(5), b),
          ),
      );
      await this.cancelQuizSessions(revokedQuizSessions);
      const next = e.ensureAuctions();
      await this.scheduleAlarm(next);
      return json(result);
    }
    if (["login", "register"].includes(path) && post) {
      this.rate("auth:" + ip, 20);
      const supplied = text(b.player, 110).toLowerCase(),
        alias = supplied.replace(/^(?:alias|id):/, "");
      const direct = !supplied.startsWith("alias:") && e.one("SELECT * FROM players WHERE id=COALESCE((SELECT player FROM tour_account_links WHERE tour_id=?),?)", alias,alias);
      let p = direct || null;
      if (!p && !supplied.startsWith("id:")) {
        const official = e.one("SELECT player FROM account_aliases WHERE alias=?", alias);
        const personal = e.one("SELECT player FROM usernames WHERE username=? AND player LIKE 'self-%'", alias);
        const owner = supplied.startsWith("alias:") || path==="register" && b.code
          ? official || personal : personal || official;
        if (owner) p = e.one("SELECT * FROM players WHERE id=?", owner.player);
      }
      let expectedPassword;
      if(p?.account_locked) fail("This account is locked. Contact the host.",403);
      if (path === "register") {
        const invite = await digest(String(b.code || "").trim()),
          hash = await passwordHash(b.password);

        e.tx(() => {
          if (b.signupType === "self" && !String(b.code || "").trim()) {
            p = e.createSelfAccount(b.player, hash);
            return;
          }
          const current = p
            ? e.one("SELECT * FROM players WHERE id=?", p.id)
            : null;
          if (
            !registrationAllowed(
              current,
              equal(current?.invite, invite),
              Date.now(),
            )
          )
            fail(
              !current
                ? "Choose a registered AMQ Tours player ID or alias."
                : current.password
                  ? "This player already has an account. Sign in or recover account access."
                  : "A valid one-use recovery code is required for this account.",
              401,
            );
          e.run(
            "UPDATE players SET password=?,invite=NULL,invite_expires=NULL,access_reset=0 WHERE id=?",
            hash,
            p.id,
          );
        });
        expectedPassword = hash;
      } else {
        const salt =
          p?.password?.split(":")[0] || "unregistered-player-placeholder";
        const hash = await passwordHash(b.password, salt, 8);
        if (!p?.password || !equal(p.password, hash))
          fail("Player ID/alias or password is incorrect.", 401);
        // Re-check after the asynchronous hash so a concurrent host reset cannot be bypassed.
        if (
          e.one("SELECT password FROM players WHERE id=?", p.id).password !==
          p.password
        )
          fail("Account access changed. Please try again.", 401);
        expectedPassword = p.password;
      }
      const session = token(),
        hash = await digest(session);
      // Registration and token hashing can yield; a host reset in between must revoke this login too.
      const valid = e.one("SELECT password,account_locked FROM players WHERE id=?", p.id);
      if(valid?.account_locked) fail("This account is locked. Contact the host.",403);
      if (!valid?.password || valid.password !== expectedPassword)
        fail("Account access changed. Please try again.", 401);
      e.tx(()=>{
        e.economy.fundStarters(p.id);
        e.run("INSERT INTO sessions VALUES(?,?,?)",hash,p.id,Date.now()+30*86400000);
      });
      return json({ message: "Welcome back." }, 200, {
        "Set-Cookie": cookie(session, secure),
      });
    }
    const session = sessionHash
      ? e.one(
          "SELECT player,expires FROM sessions WHERE token=? AND expires>?",
          sessionHash,
          Date.now(),
        )
      : null;
    if(session)e.friends.recordActivity(session.player);
    if(patreonAction){
      if(!this.patreon||url.origin!=='https://amqtours.app')fail('Patreon is not configured.',503);
      if(path==='patreon-webhook'&&post){
        if(this.patreon.webhook(request.headers.get('X-Patreon-Event'),b))await this.scheduleAlarm();
        return json({received:true});
      }
      if(!session)fail('Sign in to your AMQ Tours account first.',401);
      e.assertAccountUnlocked(session.player);
      this.bursts.take('patreon:'+session.player,10,0.5);
      if(path==='patreon-status'&&!post)return json(this.patreon.status(session.player));
      if(path==='patreon-start'&&post)return json(this.patreon.start(session.player,sessionHash,b.back));
      if(path==='patreon-complete'&&post){
        const result=await this.patreon.complete(session.player,sessionHash,b);
        await this.scheduleAlarm();
        return json(result);
      }
      fail('Unknown Patreon action.',404);
    }
    if(paypalAction){
      if(path==='paypal-donator-start'&&url.origin==='https://amqtours.app')fail('New memberships are available through Patreon.',409);
      if(!post)fail('Method not allowed.',405);
      const webhook=path==='paypal-donator-webhook';
      if(!webhook&&!session)fail('Sign in to your AMQ Tours account first.',401);
      this.bursts.take('paypal-donator:'+(webhook?ip:session.player),webhook?60:5,webhook?1:0.2);
      this.paypalDonator??=new PayPalDonator(e,this.env);
      const result=await this.paypalDonator.action({path,session,body:b,headers:request.headers,origin:url.origin});
      if(path==='paypal-donator-start'&&b.kind!=='pass'&&this.env.PAYPAL_LIVE_ENABLED==='1')await this.scheduleAlarm();
      return json(result);
    }
    if(path==='chat-emojis'||path==='chat-emoji-image'){
      if(post)this.bursts.take('donor-emojis:'+(session?.player||ip),6,1/10);
      return donorEmojiRequest(e,{path,post,url,body:b,player:session?.player});
    }
    if (!post && (path==='quiz-play-rankings'||path==='play-rankings')) {
      const viewer=session?.player??null;
      let friendIds=null;
      if (url.searchParams.get('friends')==='1') {
        if (!session) fail('Sign in to filter by friends.',401);
        friendIds=[viewer,...e.all('SELECT friend FROM player_friends WHERE player=?',viewer).map(row=>row.friend)];
      }
      if(path==='quiz-play-rankings'){
        const page=Number(url.searchParams.get('page'));
        if(!Number.isSafeInteger(page)||page<0||page>100000)return json({error:'Invalid page.'},400);
        const source=`SELECT p.player,coalesce(u.display_name,u.name) AS name,sum(p.best) AS correct,
          count(*)*20 AS seen,count(*) AS matches,AVG(p.best_duration_ms) AS avgTimeMs
          FROM quiz_progress p JOIN quizzes q ON q.id=p.quiz JOIN players u ON u.id=p.player
          WHERE q.published=1 GROUP BY p.player`;
        return json(playRankingPage(e.all.bind(e),source,[],{quiz:true,page,friendIds,viewer,
          sort:url.searchParams.get('sort'),dir:url.searchParams.get('dir')}));
      }
      return multiplayerRankings(this.env,url.searchParams,friendIds,viewer);
    }
    if (path === "logout" && post) {
      if (raw) e.run("DELETE FROM sessions WHERE token=?", await digest(raw));
      if (session) await this.cancelQuizSessions(this.quizSessionIds(session.player), sessionHash);
      return json({ message: "Signed out." }, 200, {
        "Set-Cookie": cookie("", secure, 0),
      });
    }
    // Shared identity only: the tour portal must not load games, claim rewards,
    // settle auctions or scan the catalogue just to verify an account.
    if (path === "account" && !post) {
      return json({ account: portalIdentity(e.account(session?.player)) });
    }
    if(path==="play-anime-list" && post){
      if(!session)fail("Sign in to manage your anime list.",401);
      const id=session.player;
      this.bursts.take("watched-list:"+id,3,1/30);
      this.listImports??=new Map();
      if(b.remove===true){
        this.listImports.delete(id);
        e.run("UPDATE players SET play_anime_list=NULL WHERE id=?",id);
        return json({animeList:null});
      }
      if(this.listImports.has(id))fail("Your list is already importing.",409);
      const requestId=crypto.randomUUID();
      this.listImports.set(id,requestId);
      try{
        const snapshot=b.provider==='anilist-export'
          ? importedExportSnapshot(e,id,b.file,b.statuses)
          : await importAnimeList(b.provider,b.username,undefined,b.statuses??listSummary(e,id)?.statuses);
        if(this.listImports.get(id)!==requestId)fail("The import was cancelled.",409);
        if(!e.one("SELECT 1 FROM sessions WHERE player=? AND token=? AND expires>?",id,sessionHash,e.now()))fail("Sign in again to import your list.",401);
        e.run("UPDATE players SET play_anime_list=? WHERE id=?",JSON.stringify(snapshot),id);
        return json({animeList:listSummary(e,id)});
      }finally{if(this.listImports.get(id)===requestId)this.listImports.delete(id);}
    }
    if(path==='play-connect' && !post){
      if(!session)fail('Sign in to play.',401);
      e.assertAccountUnlocked(session.player);
      if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')fail('WebSocket required.',426);
      if(request.headers.get('Origin')!==url.origin)fail('Cross-origin requests are not allowed.',403);
      this.bursts.take('play-connect:'+session.player,12,1);
      const match=url.searchParams.get('match');
      if(match&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(match))fail('Choose a valid match.');
      if(!this.env.PLAY_QUEUE||!this.env.PLAY_MATCHES)fail('Matchmaking is updating. Try again shortly.',503);
      // Room IDs are authorized against the queue before allocating a room.
      const queue=this.env.PLAY_QUEUE.getByName('play-queues-v1');
      if(match&&!await queue.canAccess(session.player,match))fail('You are not in this match.',403);
      const playPlayer=e.player(session.player);
      const headers=new Headers({Upgrade:'websocket','X-Play-Identity':JSON.stringify({id:session.player,name:playPlayer.name,avatar:playAvatar(e,playPlayer),protocol:Number(url.searchParams.get('protocol'))||1,expires:Math.min(session.expires,Date.now()+30*60000)})});
      return (match?this.env.PLAY_MATCHES.getByName(match):queue).fetch(new Request('https://play.internal/socket',{headers}));
    }
    if(post&&path==='play-watch-unlock'){
      if(!session)fail('Sign in to watch matches.',401);
      e.assertAccountUnlocked(session.player);
      if(typeof b.code!=='string'||!/^[A-Z0-9]{8}$/.test(b.code)||typeof b.password!=='string'||!b.password||b.password.length>128)fail('Enter the lobby password.');
      this.rate('private-watch:'+session.player,12);
      const match=await this.env.PLAY_QUEUE.getByName('play-queues-v1').unlockWatch(session.player,b.code,b.password);
      if(!match)fail('Incorrect password or the match has ended.',403);
      return json({match});
    }
    if (playRead) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      if(path==='play-history'){
        if(!session)fail('Sign in to see your Play history.',401);
        this.bursts.take('play-history:'+session.player,12,2);
        const match=url.searchParams.get('match'),before=url.searchParams.get('before'),exportFormat=url.searchParams.get('export');
        const valid=id=>!id||/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
        if(!valid(match)||!valid(before))fail('Choose a valid match.',400);
        if(exportFormat!==null&&(!match||!['amq','gacha'].includes(exportFormat)))fail('Choose a match and JSON format.',400);
        const queue=this.env.PLAY_QUEUE.getByName('play-queues-v1');
        const data=await queue.playerHistory(session.player,{before,match,exportFormat});
        if(!data)fail('Match history is unavailable.',404);
        return json(data,200,exportFormat?{'Content-Disposition':`attachment; filename="${exportFormat}-play-${match}.json"`}:{});
      }
      if(path==='play-watch'){
        if(!session)fail('Sign in to watch matches.',401);
        e.assertAccountUnlocked(session.player);
        const id=url.searchParams.get('match');
        if(!id||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))fail('Choose a valid match.',400);
        const upgrade=request.headers.get('Upgrade')?.toLowerCase()==='websocket';
        if(upgrade&&request.headers.get('Origin')!==url.origin)fail('Cross-origin requests are not allowed.',403);
        this.bursts.take('play-watch:'+session.player,10,1);
        const queue=this.env.PLAY_QUEUE.getByName('play-queues-v1');
        if(!await queue.canWatch(id,session.player))fail('This public match is no longer available.',404);
        const room=this.env.PLAY_MATCHES.getByName(id);
        if(upgrade){
          const player=e.player(session.player);
          const headers=new Headers({Upgrade:'websocket','X-Play-Identity':JSON.stringify({
            id:session.player,name:player.name,avatar:playAvatar(e,player),expires:Math.min(session.expires,Date.now()+30*60_000),
          })});
          return room.fetch(new Request('https://play.internal/spectator',{headers}));
        }
        const score=await room.liveScore();
        if(!score)fail('This public match is no longer available.',404);
        return json(score);
      }
      if(path==='play-live'){
        if(url.searchParams.get('view')==='queue-alert'){
          const active=!!session&&await this.env.PLAY_QUEUE.getByName('play-queues-v1').hasQueueActivity(session.player);
          return json({active});
        }
        const overview=url.searchParams.get('overview')==='1';
        const tab=url.searchParams.get('tab');
        const details=tab&&/^[a-f0-9-]{36}$/.test(tab)?{
          tab,idle:Number(url.searchParams.get('idle')),hidden:url.searchParams.get('hidden')==='1',
          quiz:url.searchParams.get('quiz')==='1',spectating:url.searchParams.get('spectating')==='1',
        }:null;
        const data=await this.env.PLAY_QUEUE.getByName('play-queues-v1')
          .liveActivity(session?.player||null,overview,details,url.searchParams.get('presence')==='1');
        if(session && url.searchParams.get("inbox")==="1")Object.assign(data,inboxSummary(e,session.player));
        if(overview&&session&&data.onlinePlayers)data.onlinePlayers=playOverviewPlayers(e,data.onlinePlayers);
        return json(data);
      }
      return json({...playState(e,session?.player),patreonEnabled:!!session&&!!this.patreon,donatorCheckout:!!session&&(url.origin==='https://amqtours.app'||paypalEnabled(this.env,url.origin))});
    }
    if (path === "quiz-cover" && !post) {
      const cover = e.quiz.cover(
        url.searchParams.get("quiz"),
        session?.player,
        url.searchParams.get("v"),
      );
      return new Response(
        Uint8Array.from(atob(cover.base64), (c) => c.charCodeAt(0)),
        {
          headers: {
            "Content-Type": cover.type,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": cover.published
              ? "public, max-age=86400, immutable"
              : "private, no-store",
          },
        },
      );
    }
    if(practiceRead){
      this.bursts.take('practice-read:'+(session?.player||ip),100,10);
      return practiceResponse(this,session,url,request);
    }
    if(path==='quiz-song-types'&&!post){
      this.bursts.take('quiz-song-types:'+(session?.player||ip),30,5);
      const result=await this.quizDirectory('/song-type-quiz');
      if(!result)fail('Song Type quizzes are temporarily unavailable.',503);
      const bests=session?e.all("SELECT quiz,best FROM quiz_progress WHERE player=? AND quiz GLOB 'song-type-*'",session.player):[];
      return json({...result,bests:Object.fromEntries(bests.map(r=>[r.quiz,r.best]))});
    }
    if(path==="quiz-years"&&!post){
      this.bursts.take("quiz-years:"+(session?.player||ip),30,5);
      const result=await this.quizDirectory('/year-quiz');
      if(!result)fail('Year quizzes are temporarily unavailable.',503);
      return json({...result,bests:session?Object.fromEntries(e.all('SELECT year,best FROM year_quiz_bests WHERE player=?',session.player).map(r=>[r.year,r.best])):{}});
    }
    if (quizMove || quizRun) {
      if (!session) fail("Sign in to play quizzes.", 401);
      const yearId=post?b.quiz:url.searchParams.get("quiz");
      const typeQuiz=songTypeQuiz(yearId);
      if(typeQuiz||/^year-\d{4}$/.test(yearId)){
        if(!post&&!quizRun)fail('POST required.',405);
        this.bursts.take("year-quiz:"+session.player,60,5);
        return json(await yearQuizMove(e,session.player,path,yearId,b,request.headers.get('Idempotency-Key'),
          async year=>{
            const result=typeQuiz?await quizLibraryRequest(this.env,'/song-type-quiz',{id:yearId}):await quizLibraryRequest(this.env,'/year-quiz',{year});
            if(!result)fail('Quiz library temporarily unavailable.',503);
            return result;
          },()=>{if(!e.one('SELECT 1 FROM sessions WHERE token=? AND expires>?',sessionHash,e.now()))fail('Your session ended.',401);},
          Number(request.headers.get(QUIZ_ARRIVAL_HEADER))));
      }
      if (post && b.competitive !== true && b.fastSession !== true) {
        this.bursts.take("play:" + session.player);
        const result = e.mutate(session.player + ":" + path,
          request.headers.get("Idempotency-Key"), b,
          () => e.action(session.player, path, b, {
            quizAnswerReceivedAt: path === "quiz-answer"
              ? Number(request.headers.get(QUIZ_ARRIVAL_HEADER)) : undefined,
          }));
        return json({ ...e.quiz.receiptView(session.player, b.quiz, result), now: e.now() });
      }
      if (post) {
        const saved = e.one("SELECT input,result FROM receipts WHERE scope=? AND key=?",
          session.player + ":" + path, request.headers.get("Idempotency-Key") || "");
        if (saved) {
          e.assertAccountUnlocked(session.player);
          if (saved.input !== JSON.stringify(b)) fail("This request ID was used for a different action.", 409);
          const result = JSON.parse(saved.result);
          const active = e.quiz.run(session.player, b.quiz);
          if (active?.fast && !active.finished && active.id === result.run?.id &&
              ["quiz-start", "quiz-restart"].includes(path)) {
            const q = e.quiz.definition(b.quiz, session.player);
            const view = await this.openQuizSession(session, sessionHash, q, active);
            return json({ ...result, ...view, now: e.now() });
          }
          return json({ ...e.quiz.receiptView(session.player, b.quiz, result), now: e.now() });
        }
      }
      const id = post ? b.quiz : url.searchParams.get("quiz");
      const q = e.quiz.definition(id, session.player);
      let current = e.quiz.run(session.player, q.id);
      const stub = current?.fast && this.env.QUIZ_SESSIONS
        ? quizSessionStub(this.env, current.id) : null;
      if (!post) {
        if (path !== "quiz-run") fail("Unknown endpoint.", 404);
        this.bursts.take("read:" + session.player, 60, 5);
        if (stub && !current.finished) {
          e.assertAccountUnlocked(session.player);
          return json(await this.openQuizSession(session, sessionHash, q, current));
        }
        return json(e.quiz.view(session.player, id));
      }
      this.bursts.take("play:" + session.player);
      e.assertAccountUnlocked(session.player);
      if (stub && !current.finished && !["quiz-start", "quiz-restart", "quiz-stop"].includes(path)) {
        if (path !== "quiz-next" || b.run !== current.id || b.index !== 19)
          fail("Continue through the quiz session.", 409);
        // Only the private actor snapshot can supply scored answers/timing.
        // Client batches, score fields and timestamps never enter settlement.
        const snapshot = await stub.snapshot(session.player, sessionHash);
        if (snapshot.id !== current.id || snapshot.index !== 19 || snapshot.answers.length !== 20)
          fail("Answer all songs before finishing.", 409);
        current = snapshot;
      }
      if (stub && ["quiz-restart", "quiz-stop"].includes(path)) {
        const snapshot = await stub.snapshot(session.player, sessionHash);
        // Check the actual current question before cancelling a live run.
        if (snapshot.id !== b.run || snapshot.index !== b.index)
          fail("The quiz run changed. Reopen it before continuing.", 409);
        current = snapshot;
      }
      // External RPC may yield: never overwrite a newer restart/stop.
      const latest = e.quiz.run(session.player, q.id);
      if (current && latest?.id !== current.id) fail("The quiz run changed. Reopen it.", 409);
      if (!e.one("SELECT player FROM sessions WHERE token=? AND expires>?", sessionHash, Date.now()))
        fail("Your session ended. Please sign in again.", 401);
      const result = e.mutate(
        session.player + ":" + path,
        request.headers.get("Idempotency-Key"),
        b,
        () => {
          e.assertAccountUnlocked(session.player);
          if (current?.fast && !current.finished) e.quiz.persist(session.player, q.id, current);
          const result = e.action(session.player, path, b, {
            verifiedSession: !!current?.fast && path === "quiz-next",
            quizAnswerReceivedAt: path === "quiz-answer"
              ? Number(request.headers.get(QUIZ_ARRIVAL_HEADER)) : undefined,
          });
          if (["quiz-start", "quiz-restart"].includes(path) && (b.competitive === true || b.fastSession === true) && this.env.QUIZ_SESSIONS && this.env.HOST_TOKEN?.length >= 32) {
            const next = e.quiz.run(session.player, q.id);
            if (!next.finished && !next.timing && !next.answers.length) {
              next.fast = true;
              next.startedAt = null;
              e.quiz.persist(session.player, q.id, next);
              return { ...result, ...e.quiz.runView(q, next) };
            }
          }
          return result;
        },
      );
      if (stub && ["quiz-restart", "quiz-stop"].includes(path))
        await stub.cancel(session.player);
      const active = e.quiz.run(session.player, q.id);
      if (active?.fast && !active.finished && ["quiz-start", "quiz-restart"].includes(path)) {
        const view = await this.openQuizSession(session, sessionHash, q, active);
        return json({ ...result, ...view, now: e.now() });
      }
      return json({ ...result, now: e.now() });
    }
    // Paid game moves never need catalogue, inventory, auction settlement or
    // global rankings. Keep their authoritative wallet/state response small.
    if (
      (path === "game-state" && !post) ||
      (post &&
        (path.startsWith("mahjong-") ||
          path.startsWith("gem-") ||
          path.startsWith("horse-") ||
          path.startsWith("roulette-") ||
          path.startsWith("blackjack-") ||
          path.startsWith("climb-") ||
          path === "notice-seen" ||
          path === "gamble"))
    ) {
      if (!session) fail("Sign in to play.", 401);
      this.bursts.take("play:" + session.player);
      if (!post) {
        e.tx(() => {
          e.economy.horse.settleDue(session.player);
          e.economy.pachinko.settleDue(session.player);
        });
        const state=e.gameState(session.player);
        state.me=portalIdentity(state.me);
        return json(state);
      }
      const result = e.mutate(
        session.player + ":" + path,
        request.headers.get("Idempotency-Key"),
        b,
        () => e.action(session.player, path, b),
      );
      return json({ ...result, gameState: e.gameState(session.player) });
    }
    if (quizPreference) {
      if (!session) fail(path === "friend-set" ? "Sign in to add friends." : "Sign in to favorite quizzes.", 401);
      this.bursts.take("play:" + session.player);
      return json(e.mutate(
        session.player + ":" + path,
        request.headers.get("Idempotency-Key"),
        b,
        () => e.action(session.player, path, b),
      ));
    }
    if (friendsRead) {
      this.bursts.take("read:" + (session?.player || ip),60,5);
      return json(e.friends.page(session?.player,url.searchParams.get("view") || "added",Number(url.searchParams.get("page") || 1),url.searchParams.get("presence")==="1"));
    }
    const next = this.maintainMarket();
    if (!(await this.ctx.storage.getAlarm()))
      await this.ctx.storage.setAlarm(next);
    if (path === "featured" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json({ cards: e.featuredCards() });
    }
    if (path === "fusion-outcomes" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        e.economy.fusion.outcomes({
          rarity: url.searchParams.get("rarity") || "",
          kind: url.searchParams.get("kind") || "mixed",
          query: url.searchParams.get("q") || "",
          page: Number(url.searchParams.get("page") || 1),
        }),
      );
    }
    const favoritesOnly = !post && url.searchParams.get("favorites") === "1";
    if (path === "alchemy-targets" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        e.economy.alchemy.targetsPage(
          {
            rarity: url.searchParams.get("rarity") || "",
            kind: url.searchParams.get("kind") || "mixed",
            query: url.searchParams.get("q") || "",
            strict: url.searchParams.get("strict") === "1",
            page: Number(url.searchParams.get("page") || 1),
            wishlistOnly: url.searchParams.get("wishlist") === "1",
            favoritesOnly,
          },
          session?.player || null,
        ),
      );
    }
    if (path === "card-counts" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      let ids;
      try {
        ids = JSON.parse(url.searchParams.get("cards") || "[]");
      } catch {
        fail("Choose a valid card list.");
      }
      if (
        !Array.isArray(ids) ||
        ids.length > 50 ||
        ids.some((id) => typeof id !== "string" || !id || id.length > 100)
      )
        fail("Choose up to 50 card IDs.");
      return json({
        cards: e.economy.wishlist.withCounts(
          e.catalogStore.cards([...new Set(ids)]),
        ),
      });
    }
    if (path === "card-collectors" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        e.economy.wishlist.collectors(
          url.searchParams.get("card"),
          url.searchParams.get("view") || "owned",
          Number(url.searchParams.get("page") || 1),
          session?.player, url.searchParams.get("friends") === "1",
        ),
      );
    }
    if ((path === "catalog-recent" || path === "catalog") && !post) {
      if (path === "catalog" && favoritesOnly && !session) fail("Sign in to filter by favorites.", 401);
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      const result =
        path === "catalog-recent"
          ? e.catalogStore.recentPage(Number(url.searchParams.get("page") || 1))
          : e.catalogStore.page(
              url.searchParams.get("kind") || "character",
              url.searchParams.get("q") || "",
              Number(url.searchParams.get("page") || 1),
              40,
              {
                strict: url.searchParams.get("strict") === "1",
                favoriteIds: favoritesOnly ? e.economy.wishlist.favorites(session.player) : null,
                rarity: url.searchParams.get("rarity") || "",
                role: url.searchParams.get("role") || "",
                sort: url.searchParams.get("sort") || "",
              },
            );
      return json({
        ...result,
        cards: e.economy.wishlist.withCounts(result.cards),
      });
    }
    if (path === "rankings" && !post)
      return json(
        e.economy.rankings(
          url.searchParams.get("metric") || "earned",
          Number(url.searchParams.get("page") || 1),
          session?.player, url.searchParams.get("friends") === "1",
        ),
      );
    if (path === "anime-collection" && !post) {
      if (!session) fail("Sign in to view your anime collection.", 401);
      const data=e.economy.anime.page(session.player,Number(url.searchParams.get('page')||1));
      await this.animeBoard(session.player,[...data.series,...data.pinned]);
      return json(data);
    }
    if(path==='anime-progress-details'&&!post){
      const player=text(url.searchParams.get('player')||session?.player,100);
      const series=text(url.searchParams.get('series'),1000);
      const checkAccess=()=>{
        if(player!==session?.player && (e.player(player).private_collection || !e.one('SELECT 1 FROM profile_anime WHERE player=? AND series_key=?',player,series)))
          fail('This collection is private.',403);
      };
      checkAccess();
      const rows=await collectionRecordings(e,player,[series],input=>this.animeSongLibrary(input));
      checkAccess();
      return json({characterTotal:e.economy.anime.progress(player,series)?.total||0,songTotal:rows.get(series).length,characters:e.economy.anime.collectedCharacters(player,series),
        songs:rows.get(series).filter(song=>song.ownedId).map(({title,artist})=>({title,artist})).sort((a,b)=>a.title.localeCompare(b.title))});
    }
    if (path === "anime-checklist" && !post) {
      if (!session) fail("Sign in to view your anime checklist.", 401);
      this.bursts.take("read:" + session.player, 60, 5);
      return json(
        e.economy.anime.checklist(
          session.player,
          url.searchParams.get("series"),
          Number(url.searchParams.get("page") || 1),
        ),
      );
    }
    if (path === "anime-search" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      const data=e.economy.anime.search(url.searchParams.get("q"),session?.player);
      if(session)await this.animeBoard(session.player,data.series);
      return json(data);
    }
    if (path === "pickem-tours" && !post)
      return json(
        e.pickemEvents.page(
          Number(url.searchParams.get("page") || 1),
          session?.player,
        ),
      );
    if (path === "pickem-tour" && !post)
      return json(
        e.pickemEvents.detail(
          Number(url.searchParams.get("id") ?? url.searchParams.get("key")),
          session?.player,
          url.searchParams.has("id"),
        ),
      );
    if (path === "pickems" && !post)
      return json(
        e.pickemPage(
          session?.player,
          Number(url.searchParams.get("page") || 1),
        ),
      );
    if (path === "inbox" && !post || (path === "inbox-read" || path === "inbox-delete") && post) {
      if (!session) fail("Sign in to view notifications.", 401);
      if (!post) return json(inboxPage(e,session.player,url.searchParams));
      const update = path === "inbox-delete" ? dismissInbox : readInbox;
      return json(e.tx(() => update(e,session.player,b)));
    }
    if (path === "notices" && !post) {
      if (!session) fail("Sign in to view notifications.", 401);
      const notices = e.economy.notices.pending(session.player);
      return json({
        notices,
        ...inboxSummary(e,session.player),
        ...(url.searchParams.has('auctions')?{auctionState:e.economy.notices.auctionState(session.player,url.searchParams.get('auctions'))}:{}),
        cards: e.catalogStore.cards(notices.map((n) => n.card).filter(Boolean)),
      });
    }
    if (path === "trades" && !post) {
      if(url.searchParams.get("view")==="seller-wishlist"){
        if(!session)fail("Sign in to build a trade offer.",401);
        this.bursts.take("read:" + session.player, 60, 5);
        return json({cards:e.economy.trades.sellerWishlist(session.player,integer(Number(url.searchParams.get("listing")),1))});
      }
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        e.economy.trades.page(session?.player, {
          view: url.searchParams.get("view") || "browse",
          page: Number(url.searchParams.get("page") || 1),
          query: url.searchParams.get("q") || "",
          strict: url.searchParams.get("strict") === "1",
          kind: url.searchParams.get("kind") || "both",
          rarity: url.searchParams.get("rarity") || "",
          role: url.searchParams.get("role") || "",
          sort: url.searchParams.get("sort") || "newest",
          wishlistOnly: url.searchParams.get("wishlist") === "1",
          favoritesOnly,
          friendsOnly: url.searchParams.get("friends") === "1",
          hideCompleted: url.searchParams.get("hide_completed") === "1",
        }),
      );
    }
    if (path === "market" && !post)
      return json(
        e.economy.market(
          url.searchParams.get("venue") || "shop",
          url.searchParams.get("kind") || "character",
          Number(url.searchParams.get("page") || 1),
          {
            sort: url.searchParams.get("sort") || "newest",
            wishlistOnly: url.searchParams.get("wishlist") === "1",
            favoritesOnly,
            friendsOnly: url.searchParams.get("friends") === "1",
            query: url.searchParams.get("q") || "",
            strict: url.searchParams.get("strict") === "1",
            rarity: url.searchParams.get("rarity") || "",
          },
          session?.player,
        ),
      );
    if (path === "quizzes" && !post)
      return json({ quizzes: e.quiz.list(session?.player) });
    if (path === "quiz-songs" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        e.quiz.songs(url.searchParams.get("quiz"), session?.player),
      );
    }
    if (path === "quiz-leaderboard" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      const id=url.searchParams.get("quiz");
      const directory=/^decade-\d{4}$/.test(id)?await this.quizDirectory('/year-quiz'):null;
      return json(
        e.quiz.leaderboard(
          id,
          session?.player,
          Number(url.searchParams.get("page") || 1),
          url.searchParams.get("friends") === "1",
          directory?.years,
        ),
      );
    }
    if (path === "quiz-answers" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        url.searchParams.get("bank") === "1"
          ? e.quiz.answerBank(
              url.searchParams.get("quiz"),
              session?.player,
              Number(url.searchParams.get("page") || 1),
            )
          : e.quiz.suggestions(
              url.searchParams.get("quiz"),
              url.searchParams.get("q"),
              session?.player,
            ),
      );
    }
    if (path === "player-cards" && !post) {
      if(url.searchParams.get('kind')==='song'){
        this.bursts.take('song-profile:'+(session?.player||ip),30,5);
        return json(await profileSongPage(e,session?.player,url.searchParams,input=>quizLibraryRequest(this.env,'/songbook',input)));
      }
      const result = e.economy.wishlist.page(
        url.searchParams.get("id"),
        url.searchParams.get("view"),
        Number(url.searchParams.get("page") || 1),
        {
          kind: url.searchParams.get("kind") || "both",
          query: url.searchParams.get("q") || "",
          strict: url.searchParams.get("strict") === "1",
          rarity: url.searchParams.get("rarity") || "",
          role: url.searchParams.get("role") || "",
          sort: url.searchParams.get("sort") || "custom",
          wishlist: url.searchParams.get("wishlist") === "1",
          favoritesOnly,
          tradeable: url.searchParams.get("tradeable") === "1",
          ownership: url.searchParams.get("ownership"),
          excludeOwned: url.searchParams.get("excludeOwned") === "1",
          viewer: session?.player,
        },
      );
      const choices=new Map(['collection','favorites'].includes(result.view)&&result.rows.length?e.all('SELECT card,image FROM portrait_choice WHERE player=? AND card IN (SELECT value FROM json_each(?))',e.resolvePlayer(url.searchParams.get('id')),JSON.stringify(result.rows.map(r=>r.card))).map(r=>[r.card,r.image]):[]);
      return json({
        ...result,
        rows:['collection','favorites'].includes(result.view)?result.rows.map(r=>({...r,portrait:choices.get(r.card)})):result.rows,
        cards: e.economy.wishlist.withCounts(result.cards),
      });
    }
    if (path === "profiles" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      const result = e.profilesPage(
        url.searchParams.get("q"),
        Number(url.searchParams.get("page") || 1),
        session?.player,
      );
      const profiles = result.profiles;
      const cards=e.catalogStore.cards([...new Set(profiles.map(p=>p.avatar_card).filter(Boolean))]);
      if(url.searchParams.get('view')==='directory'){
        const portraits=new Map(cards.map(({id,name,rarity,image})=>[id,{id,name,rarity,image}]));
        return json({...result,profiles:profiles.map(p=>({...p,avatarPreview:portraits.get(p.avatar_card)}))});
      }
      return json({...result,cards});
    }
    if (path === "player-quiz" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      const id=e.resolvePlayer(text(url.searchParams.get("id"),100));
      e.player(id);
      const stats=e.quiz.profileStats(id);
      try {
        stats.rankedHistory=await this.env.PLAY_QUEUE.getByName('play-queues-v1').rankedProfileHistory(id);
      } catch(error) {
        console.error('Ranked profile history unavailable',error);
        stats.rankedHistory=null;
      }
      return json(stats);
    }
    if (path === "player" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      const profileId=text(url.searchParams.get("id"),100);
      if(url.searchParams.get('view')==='featured-playlist'){
        const offset=Number(url.searchParams.get('offset')||0);
        if(!Number.isSafeInteger(offset)||offset<0)fail('Invalid playlist offset.');
        return json({playlist:featuredPlaylist(e,e.resolvePlayer(profileId),offset)});
      }
      const viewer=session?.player||null;
      if(url.searchParams.get('view')==='overview')return json(e.profile(profileId,viewer,{preview:true}));
      if(url.searchParams.get('view')==='pins'){
        const id=e.resolvePlayer(profileId);
        const privateCollection=()=>viewer!==id && !!e.player(id).private_collection;
        const hidden=privateCollection();
        let rows=e.economy.anime.pinned(id,{hideOwnership:hidden});
        if(rows.length && !hidden){
          await this.animeBoard(id,rows);
          if(privateCollection())rows=e.economy.anime.pinned(id,{hideOwnership:true});
        }
        return json({pinnedAnime:rows,titles:e.quiz.titles(id)});
      }
      const profile=e.profile(profileId,viewer);
      if(!profile.collectionHidden && profile.pinnedAnime.length){
        await this.animeBoard(profile.id,profile.pinnedAnime);
        if(profile.id!==session?.player && e.player(profile.id).private_collection)return json(portalIdentity(e.profile(profile.id,session?.player||null)));
        profile.titles=e.quiz.titles(profile.id);
      }
      return json(portalIdentity(profile));
    }
    if (path === "state" && !post && url.searchParams.get("view")==="settings") {
      if (!session) fail("Sign in to open settings.",401);
      const inventory=e.all("SELECT card,level FROM inventory WHERE player=? ORDER BY position IS NULL,position",session.player);
      return json({me:e.player(session.player),inventory,catalog:e.catalogStore.cards(inventory.map(i=>i.card)),patreonEnabled:!!this.patreon});
    }
    if (path === "state" && !post) {
      if (session)
        e.tx(() => {
          e.economy.horse.settleDue(session.player);
          e.economy.pachinko.settleDue(session.player);
          e.economy.specialPack.ensureGranted(session.player);
        });
      return json({
        ...e.state(session?.player, { includeRanks: url.searchParams.get("view") !== "compact" }),
        patreonEnabled:!!session&&!!this.patreon,
        donatorCheckout: !!session && (url.origin==='https://amqtours.app'||paypalEnabled(this.env, url.origin)),
        betaRegistration: false,
        openRegistration: true,
      });
    }
    if(path==='flash-songs'&&!post){
      this.bursts.take('flash-songs:'+(session?.player||ip),30,5);
      return json(await e.flashSongs.read(session?.player,input=>this.animeSongLibrary(input)));
    }
    if (!session) fail("Sign in to use credits and collect cards.", 401);
    if (
      !e.one(
        "SELECT player FROM sessions WHERE token=? AND expires>?",
        sessionHash,
        Date.now(),
      )
    )
      fail("Your session ended. Please sign in again.", 401);
    if(path==='flash-songs'&&post){
      this.bursts.take('play:'+session.player);
      const result=e.mutate(session.player+':flash-songs',request.headers.get('Idempotency-Key'),b,()=>e.flashSongs.buy(session.player,b.slot));
      await this.scheduleAlarm();
      return json(result);
    }
    if(path==="login-check-in" && post){
      if(b.player!==session.player)fail("Account changed.",409);
      const reward=e.economy.checkIn(session.player);
      const p=e.player(session.player);
      return json({reward,donator:p.donator,daily:p.daily,login_days:p.login_days,login_bonus_mask:p.login_bonus_mask,balance:p.balance,earned:p.earned,wallet_revision:p.wallet_revision,
        streakPacks:e.all("SELECT tier,quantity FROM login_packs WHERE player=? AND quantity>0",session.player)});
    }
    if(path==='card-gallery'){
      this.bursts.take('gallery:'+session.player,24,5);
      if(post)return json(e.mutate(session.player+':card-gallery',request.headers.get('Idempotency-Key'),b,()=>changePortrait(e,session.player,b)));
      const card=e.catalogStore.card(text(url.searchParams.get('card'),100));
      if(!card)fail('Card unavailable.',404);
      await loadGallery(e,card,this.fetchVoiceSource);
      return json(galleryView(e,session.player,card,url.searchParams.get('copy')));
    }
    if(path==='credit-mine'){
      this.bursts.take('mine:'+session.player,24,5);
      if(!post)return json(mineView(e,session.player));
      return json(e.mutate(session.player+':mine',request.headers.get('Idempotency-Key'),b,()=>changeMine(e,session.player,b)));
    }
    if(path==='song-market'&&!post){
      this.bursts.take('read:'+session.player,60,5);
      return json(songMarketPage(e,session.player,url.searchParams));
    }
    if(path==='music'){
      this.bursts.take('music:'+session.player,60,5);
      if(!post){
        const result=musicRead(e,session.player,url.searchParams);
        if(url.searchParams.get('view')==='playlist')await fillSongMetrics(e,session.player,result.tracks,input=>quizLibraryRequest(this.env,'/songbook',input));
        return json(result);
      }
      return json(e.mutate(session.player+':music',request.headers.get('Idempotency-Key'),b,()=>musicAction(e,session.player,b)));
    }
    if (['songbook','songbook-pack','songbook-redeem','songbook-flag','songbook-sell','songbook-sell-batch'].includes(path)) {
      this.bursts.take('songbook:'+session.player,30,5);
      const result=await songbookRequest(e,session.player,path,url,post,b,request.headers.get('Idempotency-Key'),async input=>{
        const data=await quizLibraryRequest(this.env,'/songbook',input);
        if(!data)fail('The Play song library is unavailable.',503);
        return data;
      },()=>{
        if(!e.one('SELECT player FROM sessions WHERE player=? AND token=? AND expires>?',session.player,sessionHash,e.now()))fail('Your session ended.',401);
      });
      if(post && (path==='songbook-pack' || path==='songbook-redeem'))await this.scheduleAlarm();
      return json(result);
    }
    if (path === "quiz-audio" && !post) {
      this.bursts.take("read:" + session.player, 60, 5);
      const id=url.searchParams.get("quiz"), secret=this.env.HOST_TOKEN;
      const pool=url.searchParams.get("pool")==="2" && secret?.length>=32
        ? await e.quiz.audioPool(id,session.player,secret) : null;
      return json(await e.quiz.audioManifest(id, session.player, url.searchParams.get("restart"),
        secret?.length>=32 ? pairs=>quizCacheTags(secret,pairs) : null, pool));
    }
    if (path === "wishlist-order" && !post) {
      const wishlist = e.economy.wishlist.read(session.player);
      return json({ wishlist, cards: e.catalogStore.cards(wishlist) });
    }
    if (path === "sell-wishlist-counts" && !post)
      return json({ counts: e.economy.wishlist.sellWishlistCounts(session.player) });
    if (path === "sell-favorite-counts" && !post) {
      const rows = e.all(`SELECT i.card,COUNT(f.player) AS n FROM inventory i
        JOIN card_favorites f ON f.card=i.card WHERE i.player=? GROUP BY i.card`,session.player);
      return json({counts:Object.fromEntries(rows.map(row => [row.card,row.n]))});
    }
    if (path === "collection-order" && !post) {
      const collection = e.economy.wishlist.readCollection(session.player);
      return json({
        collection,
        cards: e.catalogStore.cards(collection.map((r) => r.card)),
      });
    }
    if (path === "my-titles" && !post) {
      try{await settleAnimeTitles(e,input=>this.animeSongLibrary(input),session.player);}
      catch(error){console.error('Anime completion awards pending',error.message);}
      return json(e.quiz.titleSettings(session.player));
    }
    if (path === "alchemy" && !post)
      return json({ alchemyState: e.economy.alchemy.state(session.player) });
    if (path === "gambling-history" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        e.economy.pachinko.history(
          session.player,
          url.searchParams.get("game") || "",
          Number(url.searchParams.get("page") || 1),
        ),
      );
    }
    if (path === "mahjong-history" && !post) {
      this.bursts.take("read:" + (session?.player || ip), 60, 5);
      return json(
        e.economy.mahjong.history(
          session.player,
          Number(url.searchParams.get("page") || 1),
        ),
      );
    }
    if (path === "special-pack-seen") {
      e.economy.specialPack.markSeen(session.player);
      return json({ ok: true });
    }
    if (!post) fail("Unknown endpoint.", 404);
    if (path === "fusion")
      fail(
        "Card Fusion has been replaced by Card Alchemy. Refresh the page to use refinements and XP.",
        410,
      );
    this.bursts.take("play:" + session.player);
    const result = e.mutate(
      session.player + ":" + path,
      request.headers.get("Idempotency-Key"),
      b,
      () => e.action(session.player, path, b),
    );
    await this.scheduleAlarm(
      this.maintainMarket(
        !result?.songPurchase && [
          "bid",
          "buyout",
          "list-card",
          "cancel-listing",
          "buy-listing",
          "shop-buy",
        ].includes(path),
      ),
    );
    return json(result);
  }
}

export default {
  async scheduled(event,env){
    if(event.cron==='*/2 * * * *')return syncGameRecords(env);
    await sheetActor(env).startSheetRefresh();
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if(['/quiz-library/master-answers.json','/quiz-library/host-song-credits.json'].includes(url.pathname))return new Response(null,{status:404});
    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/quiz-event-audio" && request.method === "GET" && env.EVENT_CLIPS) {
        const sample = await storedEventAudio(env.EVENT_CLIPS,url,request);
        if (sample) return sample;
      }
      if (url.pathname.startsWith('/api/songbook-audio/')) {
        if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
        const match=/^\/api\/songbook-audio\/([\w-]{1,100}\.mp3)$/i.exec(url.pathname);
        const region=url.searchParams.get('region');
        if(!match||!['eu','nae','naw'].includes(region))return new Response(null,{status:404});
        const source='https://'+region+'dist.animemusicquiz.com/'+match[1];
        let result;
        try{result=await (verifiedSongPlayback(source)??quizLibraryRequest(env,'/songbook-audio',{source}));}
        catch(error){console.warn('Merged song playback lookup failed',error.message);}
        return new Response(null,{status:302,headers:{Location:playAudioSource(result?.audio)||source,
          'Cache-Control':result?.complete?'public, max-age=900':'public, max-age=30'}});
      }
      if (url.pathname.startsWith("/api/play-audio/")) return playAudioResponse(request, env, ctx);
      if(request.method==='GET'){
        const guest=!/(?:^|;\s*)amq_session=/.test(request.headers.get('Cookie')||'');
        if(guest&&url.pathname==='/api/play-rankings'&&url.searchParams.get('friends')!=='1')
          return multiplayerRankings(env,url.searchParams);
        if(guest&&url.pathname==='/api/play-live'&&url.searchParams.get('view')==='queue-alert')return json({active:false});
        if(guest&&url.pathname==='/api/play-state')return json(guestPlayState(Date.now()));
        if(url.pathname==='/api/play-lobbies'||url.pathname==='/api/play-queue-counts'||(guest&&url.pathname==='/api/play-live'))
          return publicPlaySnapshot(url,env.PLAY_QUEUE,globalThis.caches?.default,ctx);
      }
      if(url.pathname==='/api/play-catalog'&&request.method==='GET'){
        const cache=globalThis.caches?.default,key=new Request(url.origin+'/api/play-catalog?source='+OFFICIAL_AMQ_POOL);
        const saved=await cache?.match(key);if(saved)return saved;
        try {
          const source = await quizLibraryResponse(env, '/play-catalog');
          if (!source?.ok) return json({error:'Song library unavailable.'},503);
          // Older library actors omit this policy while a release is propagating.
          const policy = source.headers.get('X-Play-Catalog-Policy')===OFFICIAL_AMQ_POOL
            ? source.headers.get('Cache-Control') || 'no-store' : 'no-store';
          const response = new Response(source.body, {headers: {
            'Content-Type':'application/json', 'Cache-Control':policy, 'X-Content-Type-Options':'nosniff',
          }});
          if (cache && policy === 'public,max-age=600') ctx.waitUntil(cache.put(key,response.clone()));
          return response;
        }catch{return json({error:'Song library is warming up. Please retry.'},503);}
      }
      if (
        url.pathname === "/api/registration-policy" &&
        request.method === "GET"
      )
        return json(registrationPolicy);
      if (url.pathname === "/api/quiz-pool" || url.pathname.startsWith("/api/quiz-media/")) {
        const miss = () => new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
        if (!["GET","HEAD"].includes(request.method)) return new Response(null,{status:405});
        const cookie = request.headers.get("Cookie")?.match(/(?:^|;\s*)amq_session=([a-f0-9]{48})(?:;|$)/)?.[1];
        if (!cookie) return new Response(null,{status:401,headers:{"Cache-Control":"no-store"}});
        if (url.pathname === "/api/quiz-pool") {
          const quiz = url.searchParams.get("quiz"), id = request.headers.get("X-Quiz-Recording");
          const region = request.headers.get("X-Quiz-Region") || "EU";
          if (request.method !== "GET" || !quiz || quiz.length > 100 || !/^[0-9a-f]{32}$/.test(id || "") || !["EU","NAE","NAW"].includes(region)) return miss();
          const hash = await digest(cookie);
          const source = await retryDurableOperation(()=>env.GAME.getByName("amqtours-economy-v1").quizTrackSource(hash,quiz,null,id));
          return source ? streamPoolRecording(source,region,request) : miss();
        }
        const quiz=url.searchParams.get("quiz"), run=url.searchParams.get("run"), region=url.searchParams.get("region")||"EU";
        const poolRequest=url.searchParams.get("pool")==="1" && run===null;
        if (!quiz || quiz.length>100 || !/^\/api\/quiz-media\/[a-z0-9_-]+\.mp3$/i.test(url.pathname)) return miss();
        if (!poolRequest && !/^[a-f0-9-]{36}$/.test(run||"")) return miss();
        const path=poolRequest ? url.pathname.split("/").pop().slice(0,-4) :
          url.pathname.slice(1)+"?quiz="+encodeURIComponent(quiz)+"&run="+run;
        const hash=await digest(cookie);
        const source=await retryDurableOperation(()=>env.GAME.getByName("amqtours-economy-v1").quizTrackSource(hash,quiz,run,path));
        return source ? streamQuizTrack(source,region,request) : miss();
      }
      if (url.pathname === "/api/quiz-session")
        return await quizSessionRequest(request, env);
      const size = Number(request.headers.get("Content-Length") || 0);
      if (
        size >
        (["/api/host/quiz-save", "/api/host/quiz-preview", "/api/host/play-register-amq"].includes(
          url.pathname,
        )
          ? 5000000
          : 1000000)
      )
        return json({ error: "Request too large." }, 413);
      let forwarded = await registrationForwarding(request, env);
      if (forwarded instanceof Response) return forwarded;
      try {
        if (url.pathname === '/api/host/play-song-catalogue') {
          if (request.method !== 'GET') return json({error:'Use GET to search the catalogue.'},405,{Allow:'GET'});
          const cookie=request.headers.get('Cookie')?.match(/(?:^|;\s*)(amq_session=[a-f0-9]{48})(?:;|$)/)?.[1];
          if (!cookie) return json({error:'Sign in with your host account to use the catalogue.'},request.headers.has('Authorization')?403:401);
          // Use the established account route: an active Game actor can still run the previous release.
          const checkHost=async()=>{
            const access=await durableRead(env.GAME,new Request(new URL('/api/host/console-access',url),{headers:{Cookie:cookie}}));
            if (!access.ok) return access;
            return (await access.json()).role==='Host'?null:json({error:'Host access is required.'},403);
          };
          const denied=await checkHost();
          if (denied) return denied;
          const result=await quizLibraryResponse(env,'/host-song-catalogue',Object.fromEntries(url.searchParams));
          if (!result || result.status===404 || result.status===405)
            return json({error:'The song library is updating. Please retry shortly.',retryable:true},503,{'Retry-After':'3'});
          if (!result.ok) return json({error:'Song catalogue temporarily unavailable. Please retry.'},result.status);
          const revoked=await checkHost();
          if (revoked) return revoked;
          return new Response(result.body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
        }
        const startRhythm=url.pathname==="/api/host/rhythm-start";
        if (url.pathname === "/api/host/rhythm" || startRhythm) {
          const method=startRhythm?"POST":"GET";
          if (request.method!==method) return json({error:"Method not allowed."},405,{Allow:method});
          const headers=new Headers(request.headers);
          let session;
          if(startRhythm){
            const origin=headers.get("Origin");
            if(origin && origin!==url.origin)return json({error:"Cross-origin requests are not allowed."},403);
            if(headers.get("Content-Type")?.split(";")[0].trim().toLowerCase()!=="application/json")
              return json({error:"JSON is required."},415);
            session=headers.get("Cookie")?.match(/(?:^|;\s*)amq_session=([a-f0-9]{48})(?:;|$)/)?.[1];
            if(!session)return json({error:"Sign in with your host account to start a ranked run."},401);
            // The ticket must be authorized by the same session that will submit the score.
            headers.delete("Authorization");
            headers.delete("Content-Length");
          }
          // The chart registry ships with this Worker. Ask the account actor only for its established role check.
          const roleRequest = new Request(new URL("/api/host/console-access",url),{headers});
          const access = await durableRead(env.GAME,roleRequest);
          if (!access.ok) return access;
          if ((await access.json()).role !== "Host") return json({error:"Host access is required."},403);
          if(startRhythm){
            const song=url.searchParams.get("song"),difficulty=url.searchParams.get("difficulty");
            if(!rhythmChart(song,difficulty))return json({error:"Chart not found."},404);
            return json(await issueRhythmTicket(env.HOST_TOKEN,await digest(session),song,difficulty));
          }
          if (!url.searchParams.has("song")) return json({songs:rhythmLibrary()});
          const chart = rhythmChart(url.searchParams.get("song"),url.searchParams.get("difficulty"));
          return chart ? json(chart) : json({error:"Chart not found."},404);
        }
        forwarded = await stampQuizAnswer(forwarded);
        if (forwarded instanceof Response) return forwarded;
        // Require an actor that enforces host review for new self-created identities.
        if(url.pathname==="/api/register" && request.method==="POST") {
          const policyResponse=await durableRead(env.GAME,new Request(url.origin+"/api/registration-policy-actor"));
          if(!policyResponse.ok || !(await policyResponse.json()).selfRegistration)
            return json({error:"Registration is updating. Please try again shortly."},503);
        }
        if (url.pathname === "/api/quiz-cover")
          return await cachedQuizCover(
            forwarded,
            () => durableRead(env.GAME, forwarded),
            typeof caches === "undefined" ? null : caches.default,
            ctx?.waitUntil?.bind(ctx),
          );
        return await durableRead(env.GAME, forwarded);
      } catch (err) {
        const limited =
          storageQuotaResponse(err) || storageUnavailableResponse(err,"account-forward");
        if (limited) return limited;
        console.error(
          JSON.stringify({ event: "durable_forward_failed", name: err.name }),
        );
        return json(
          {
            error:
              "The request could not be completed. Please try again shortly.",
          },
          500,
        );
      }
    }
    const route = url.pathname.slice(1).replace(/\/$/, "");
    if (["GET","HEAD"].includes(request.method) && route === "play/limited-edition")
      return Response.redirect(new URL("/play/winter-jam"+url.search,url),308);
    if (["GET", "HEAD"].includes(request.method) && playRoute(url.pathname)) {
      const shell = await env.ASSETS.fetch(new Request(new URL("/play/", url), request));
      const base = url.hostname === "amqtours.app" ? "/gacha/" : "/";
      return new HTMLRewriter().on("head", {
        element(head) { head.prepend(`<base href="${base}">`, { html: true }); },
      }).transform(shell);
    }
    if (url.pathname === "/play/index.html" && ["GET", "HEAD"].includes(request.method))
      return Response.redirect(url.origin + "/play/" + url.search, 308);
    if (url.pathname.startsWith("/play/") && !["/play/app.js", "/play/play.css"].includes(url.pathname))
      return new Response("Not Found", { status: 404 });
    if (["GET", "HEAD"].includes(request.method) && route === "quiz")
      return Response.redirect(url.origin + playQuizHref() + url.search, 308);
    if (["GET", "HEAD"].includes(request.method) && isPlayerRoute(route)) {
      const shell = await env.ASSETS.fetch(new Request(new URL("/", url), request));
      // Relative to the requested document, including when served behind /gacha/.
      const base = "../".repeat(url.pathname.split("/").length - 2) || "./";
      return new HTMLRewriter().on("head", {
        element(head) { head.prepend(`<base href="${base}">`, { html: true }); },
      }).transform(shell);
    }
    const response = await env.ASSETS.fetch(request),
      headers = new Headers(response.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self' https:; media-src 'self' https: blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    return new Response(response.body, { status: response.status, headers });
  },
};
