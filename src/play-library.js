import {recordingTitles} from '../public/music-titles.js';
import animeIdentities from './song-anime-labels.json' with {type:'json'};
import {ARENA_FORMAT, arenaRules} from '../public/play-arena-config.js';
import {PLAY_SONG_SOURCE_ORDER, playSongInventory} from './play-song-inventory.js';
import {mergedTitles,registeredGroupAnswers} from './play-answer-registry.js';
import {ONE_TEAM_MODE} from '../public/play-mode-rules.js';
import {arenaSongCount} from './play-arena.js';
import {playAudioSource,playableMirror} from './play-media.js';
import {checkAudioCandidates, watchedRigOwners, watchedWeights, weightedAnimeOrder, watchedRecordings, watchedCandidates, countWatchedCandidates, audioFilename, songTypeKey} from './play-watched-selection.js';
import {randomRecordings} from './play-random-selection.js';
import {createRandomSource,shuffleRandom} from '../public/random.js';
import { libraryJSON, libraryShards } from './quiz-library.js';
import {OFFICIAL_AMQ_POOL,officialAmqShards} from './official-song-coverage.js';
import { animeTitleKey, titleKey, artistKey, artistAliasLabels, recordingArtistRules } from './play-artists.js';
import {songIsDub,unavailableQuizAudio} from "../public/quiz-rules.js";
import dubIndex from "../public/quiz-library/dub-recordings.json" with {type:"json"};
import {loadMasterSongAnswers,bestMasterRecord,indexQuizRecordings,sheetRecording,fileKey} from './master-song-answers.js';
const dubAnnIds = new Set(dubIndex.annSongIds);
const dubAmqIds = new Set(dubIndex.amqSongIds);
const dubAudioKeys = new Set(dubIndex.audioKeys);
const dubAudio = audio => dubAudioKeys.has(fileKey(audio));
function isDubRecording(row) {
  return !!row && (songIsDub(row) || dubAudio(row.audio) ||
    [row.annSongId, ...(row.sourceIds?.annSongIds || [])].some(id => dubAnnIds.has(Number(id))) ||
    [row.amqSongId, ...(row.sourceIds?.amqSongIds || [])].some(id => dubAmqIds.has(Number(id))));
}
function preferRecord(index,current,candidate) {
  if(candidate===undefined)return current;
  if(current===undefined)return candidate;
  const difference=index.records[candidate][0]-index.records[current][0];
  return difference>0||difference===0&&candidate<current?candidate:current;
}

import {practiceSlice} from './quiz-practice-page.js';
import {songTypePools,drawSongTypeEntries} from './song-type-quiz.js';
import {SONG_TYPE_LENGTH} from '../public/quiz-rules.js';
import {yearPools,eligibleYear,drawYear} from './year-quiz-selection.js';
import {selectStudio} from './play-studio-selection.js';
export class PlayLibrary {
  constructor(core,fetcher=(...args)=>globalThis.fetch(...args),quizSource=()=>null,sheetSource=()=>loadMasterSongAnswers(core.assets),answerSource=()=>null,officialSource=()=>null) {
    this.answerSource=answerSource;
    this.officialSource=officialSource;
    this.sheetSource=sheetSource;
    this.core=core;this.fetcher=fetcher;this.audioChecks=new Map();this.quizSource=quizSource;
    this.quizzes=indexQuizRecordings([]);this.quizVersion='';this.nextCheck=0;
  }
  async refreshQuizzes() {
    const [update,official]=await Promise.all([this.quizSource(this.quizRevision),this.officialSource()]);
    this.official=official;
    if(update){
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(update.version));
      this.quizVersion=Array.from(new Uint8Array(digest).slice(0,8),b=>b.toString(16).padStart(2,'0')).join('');
      this.quizzes=indexQuizRecordings(update.rows);this.quizRevision=update.version;
    }
    this.nextCheck=Date.now()+60000;
  }
  async prepareSources(force=false) {
    if(force||Date.now()>=this.nextCheck){
      this.refreshing??=this.refreshQuizzes().finally(()=>{this.refreshing=null;});
      await this.refreshing;
    }
  }
  async load(progress,{refreshQuizzes=false,refreshSheet=false}={}) {
    await this.prepareSources(refreshQuizzes||refreshSheet);
    const manifest=await this.core.active();
    const master=await this.sheetSource(refreshSheet);
    const registrations=this.answerSource();
    const official=this.official;
    const version=JSON.stringify([manifest.version,this.quizVersion,master.version,registrations?.revision,official?.revision]);
    if(this.version!==version){this.version=version;this.loading=null;this.songTypes=null;this.years=null;}
    if(!this.loading){
      this.catalogBuild={done:0,total:manifest.shards.length};
      this.loading=this.build(manifest,this.quizzes,this.quizVersion,master,this.catalogBuild,registrations,official).catch(error=>{if(this.version===version)this.loading=null;throw error;});
    }
    if(progress)progress.catalog=this.catalogBuild;
    return this.loading;
  }
  async build(manifest,quizzes,quizVersion,master,catalogBuild,registrations,official) {
    const hasRegistrations=!!registrations?.rows.size;
    const readAsset=async (file,limit)=>libraryJSON(await this.core.assets.fetch(new Request('https://quiz-assets.invalid/'+file)),limit);
    const [artist,creditedNames]=await Promise.all([
      readAsset('play-artists.json',16000000),readAsset('quiz-library/artist-names.json',2000000),
    ]);
    const anime=new Set(),songs=new Set(),artists=new Set([...artist.names,...creditedNames,...artistAliasLabels]),playable=new Map(),ngmcRows=[];
    const occurrenceAnime=new Map(), linkedAnime=new Map(), animeLabels=new Map();
    for(const [ann,[myanimelist,anilist]] of Object.entries(master.animeLinks||{}))linkedAnime.set(Number(ann),{myanimelist,anilist});
    const extras=new Map(), officialById=new Map(), amqOccurrences=[];
    const catalogueOnly=[], catalogueDubs=new Map();
    function recordDub(row,source) {
      if(!row.title)return;
      const key=JSON.stringify([row.annId||row.sourceIds?.annIds?.[0],songTypeKey(row.type),fileKey(row.audio)||row.annSongId||[row.title,row.artist]]);
      const entry=catalogueDubs.get(key);
      if(entry){entry.sources.add(source);if(source==='Published Quiz')entry.quiz=row;return;}
      catalogueDubs.set(key,{row,sources:new Set([source]),quiz:source==='Published Quiz'?row:null});
    }
    const dubSheet = new Set();
    for (const id of dubAnnIds) dubSheet.add(master.keys['n:'+id]);
    for (const id of dubAmqIds) dubSheet.add(master.keys['a:'+id]);
    for (const key of dubAudioKeys) dubSheet.add(master.keys[key]);
    dubSheet.delete(undefined);
    for(const [amq,ann,animeId,type,title,performer,titles] of master.official||[]){
      const meta={annId:animeId,annSongId:ann,amqSongId:amq,type,title,artist:performer,titles};
      if(amq)officialById.set('a:'+amq,meta);
      if(ann)officialById.set('n:'+ann,meta);
      songs.add(title);artists.add(performer);for(const value of titles)anime.add(value);
    }
    function occurrences(group,row,id) {
      group.ids.push(id);
      const annId=row.annId||row.sourceIds?.annIds?.[0];
      if(!annId)return;
      occurrenceAnime.set(id,annId);
      if(!animeLabels.has(annId)){
        const name=animeIdentities[annId]?.[0]||row.titles?.[0];
        if(name)animeLabels.set(annId,name);
      }
      if(row.linkedIds?.myanimelist || row.linkedIds?.anilist){
        const prior=linkedAnime.get(annId);
        linkedAnime.set(annId,{myanimelist:row.linkedIds.myanimelist||prior?.myanimelist,anilist:row.linkedIds.anilist||prior?.anilist});
      }
      if(row.type)group.ngmc.push({annId,annSongId:id,type:row.type,difficulty:row.difficulty});
    }

    const inventory=playSongInventory(master,quizzes);
    function groupFor(record) {
      const key=inventory.root(record);
      if(!playable.has(key))playable.set(key,{ids:[],ngmc:[],audio:[],quizClips:[],quizId:undefined,sheetId:undefined,amqTitles:[]});
      return playable.get(key);
    }
    let amqPlusExcluded=0;
    const amqPlusRows=libraryShards(this.core,manifest,manifest.shards);
    for await(const [,rows,excluded] of officialAmqShards(amqPlusRows,await official?.reference())) {
      amqPlusExcluded+=excluded;
      for(const row of rows){
        const sheetId=bestMasterRecord(master,[row]),quizId=bestMasterRecord(quizzes,[row]);
        const record=inventory.addAmqPlus(row,sheetId,quizId);
        if(isDubRecording(row)){recordDub(row,'AMQ+');continue;}
        if(row.title)songs.add(row.title);
        if(row.artist)artists.add(row.artist);
        for(const name of row.artistNames||[])artists.add(name);
        amqOccurrences.push({record,difficulty:row.difficulty,amqSongId:row.amqSongId,annSongId:row.annSongId,annId:row.annId,type:row.type,
          audio:row.audio,title:row.title,...recordingTitles(row),artist:row.artist,artistNames:row.artistNames,titles:row.titles,linkedIds:row.linkedIds});
      }
      catalogBuild.done++;
    }
    for(const row of amqOccurrences){
      const group=groupFor(row.record);
      if(hasRegistrations)(group.registrationSources??=[]).push(row);
      group.hasAmqPlus=true;
      group.amqId||=row.amqSongId;
      group.amqTitle||=row.title;
      if(row.titleEnglish)group.titleEnglish||=row.titleEnglish;
      if(row.titleRomaji)group.titleRomaji||=row.titleRomaji;
      group.amqArtist||=row.artist;
      if(row.artistNames?.length&&!group.artistNames)group.artistNames=row.artistNames;
      for(const title of row.titles||[])group.amqTitles.push(title);
      const url=playAudioSource(row.audio);
      if(url&&!dubAudio(url))group.audio.push(url);
      if(url&&!dubAudio(url)&&!unavailableQuizAudio(url))
        group.quizClips.push({audio:url,type:row.type,id:row.annSongId,source:'amq'});
      occurrences(group,row,row.annSongId);
    }
    function addSource(record,row,id,field,index) {
      const group=groupFor(record);
      if(hasRegistrations)(group.registrationSources??=[]).push(row);
      group[field]=preferRecord(index,group[field],id);
      const url=playAudioSource(row.audio);
      if(url&&!dubAudio(url))group.audio.push(url);
      const annId=row.annId||row.sourceIds?.annIds?.[0];
      if(group.hasAmqPlus&&(!annId||group.ids.some(id=>occurrenceAnime.get(id)===annId)))return;
      const extraId=-(extras.size+1);
      extras.set(extraId,row);
      occurrences(group,row,extraId);
    }
    for(const id of new Set(quizzes.recordingIds)){
      const quiz=quizzes.rows[id];
      if(isDubRecording(quiz)){recordDub(quiz,'Published Quiz');continue;}
      const ann=quiz.sourceIds?.annSongIds?.[0],amq=quiz.sourceIds?.amqSongIds?.[0];
      const last=officialById.get('n:'+ann)||officialById.get('a:'+amq);
      addSource(inventory.quiz(id),{...last,...quiz,amqSongId:amq??last?.amqSongId,type:quiz.type||last?.type,
        annId:quiz.sourceIds?.annIds?.[0]||last?.annId,titles:quiz.answers},id,'quizId',quizzes);
    }
    for(const [id,record] of master.records.entries()){
      const row=sheetRecording(master,id)||{titles:record.slice(1)};
      if(dubSheet.has(id)||isDubRecording(row)){recordDub(row,'Google Sheets');continue;}
      const url=playAudioSource(row.audio);
      if(url&&!unavailableQuizAudio(url))groupFor(inventory.sheet(id)).quizClips.push({audio:url,type:row.type,source:'sheet'});
      addSource(inventory.sheet(id),row,id,'sheetId',master);
    }

    // Distinct uploads in one merged recording can carry different cuts.
    for(const [index,row] of quizzes.rows.entries()){
      const url=playAudioSource(row.audio);
      if(!url||unavailableQuizAudio(url)||isDubRecording(row))continue;
      const winner=quizzes.recordingIds[index], ids=row.sourceIds?.annSongIds;
      groupFor(inventory.quiz(winner)).quizClips.push({audio:url,type:row.type,
        id:ids?.length===1?ids[0]:undefined,source:index===winner?'preferredQuiz':'quiz'});
    }
    const registeredAnswers=registeredGroupAnswers(registrations,playable.values());
    const groups=[],sources=[],alternates=[],preferred=[],typeQuizClips=[];
    let registeredMatches=0;
    let sheetAdded=0,quizAdded=0;
    for(const group of playable.values()){
      const quiz=quizzes.rows[group.quizId];
      const sheet=sheetRecording(master,group.sheetId)||(group.sheetId===undefined?null:{titles:master.records[group.sheetId].slice(1)});
      const registered=registeredAnswers.get(group);
      const titles=registered ? mergedTitles(quiz?.answers||[],registered) :
        quiz?.answers?.length ? quiz.answers : sheet?.titles??group.amqTitles;
      for(const title of titles)anime.add(title);
      const title=quiz?.title||sheet?.title,performer=quiz?.artist||sheet?.artist;
      if(title)songs.add(title);
      if(performer)artists.add(performer);
      const audio=new Map();
      for(const link of [quiz?.audio,sheet?.audio,...group.audio]){
        const url=playAudioSource(link);
        if(url&&!unavailableQuizAudio(url)&&!dubAudio(url)&&!audio.has(audioFilename(url)))audio.set(audioFilename(url),url);
      }
      const primary=audio.values().next().value;
      const recordingSource=!primary?null:primary===playAudioSource(quiz?.audio)?'Published Quiz':
        primary===playAudioSource(sheet?.audio)?'Google Sheets':group.quizClips.some(c=>c.source==='amq'&&c.audio===primary)?'AMQ+':
        group.quizClips.some(c=>c.source==='sheet'&&c.audio===primary)?'Google Sheets':'Published Quiz';
      const info={quiz,sheet,titles,...recordingTitles(group),amqId:group.amqId,amqTitle:group.amqTitle,amqArtist:group.amqArtist,
        hasAmqPlus:!!group.hasAmqPlus,registered:!!registered,recordingSource,artistNames:group.artistNames,
        multipleAnime:group.ngmc.some(row=>row.annId!==group.ngmc[0].annId)};
      if(!titles.length||!audio.size||!(title||group.amqTitle)||!(performer||group.amqArtist)){
        if(title||group.amqTitle||performer||group.amqArtist||titles.length)catalogueOnly.push({info,ids:group.ids,placements:group.ngmc,audio:primary});
        continue;
      }
      if(registered)registeredMatches++;
      const [source,...mirrors]=audio.values(),groupId=groups.length;
      typeQuizClips.push(group.quizClips);
      groups.push(group.ids);sources.push(source);alternates.push(mirrors);
      preferred.push(info);
      // A single occurrence can use the preferred catalog's type. Shared tracks
      // keep the individual type for each anime and use (for example OP and ED).
      const first=group.ngmc[0];
      const preferredType=quiz?.type||sheet?.type;
      const usePreferred=songTypeKey(preferredType)&&group.ngmc.every(row=>row.annId===first.annId&&row.type===first.type);
      for(const row of group.ngmc)ngmcRows.push({...row,type:usePreferred?preferredType:row.type,amqSongId:groupId+1,audio:source});
      if(!group.hasAmqPlus){
        if(quiz)quizAdded++;
        else if(sheet)sheetAdded++;
      }
    }
    // Names are independent lists. No per-song answer mapping goes to clients.
    for(const song of Object.values(artist.songs))if(song.title)songs.add(song.title);
    const registrationVersion=hasRegistrations?'+answers-'+registrations.revision:'';
    const officialVersion=official?'+amq-'+official.revision+'+'+OFFICIAL_AMQ_POOL:'';
    const version=manifest.version+'+'+master.version+'+quiz-'+quizVersion+registrationVersion+'+no-dubs+'+PLAY_SONG_SOURCE_ORDER+officialVersion;
    const coverage={playableRecordings:groups.length,sheetAdded,quizAdded,seedArtistNames:creditedNames.length};
    const counts=inventory.counts();
    if(official)counts.amqPlusExcluded=amqPlusExcluded;
    if(registrations)Object.assign(counts,{registeredAnswers:registrations.rows.size,registeredMatches});
    return {version,inventory:counts,artist,extras,ngmcRows,occurrenceAnime,linkedAnime,animeLabels,alternates,sources,preferred,groups,typeQuizClips,catalogueOnly,catalogueDubs,
      catalog:{version,coverage,anime:[...anime].sort(),artist:[...artists].sort(),song:[...songs].sort()}};
  }
  async songTypeQuiz(id, practice){
    const data=await this.load();
    const metadata=await this.studioInfo();
    if(this.songTypes?.data!==data)this.songTypes={data,pools:songTypePools(data,metadata)};
    const {pools}=this.songTypes;
    if(id==null)return {counts:Object.fromEntries([...pools].map(([key,pool])=>[key,Math.min(pool.length,SONG_TYPE_LENGTH)]))};
    const pool=pools.get(id);
    if(!pool?.length)throw Object.assign(Error('No playable songs for this quiz.'),{status:422});
    if(practice) return practiceSlice(pool, data.version, practice, entry=>this.quizRecording(data,entry.group,entry.type,entry.audio));
    const count=Math.min(pool.length,SONG_TYPE_LENGTH);
    const songs=await this.verifiedQuizDraw(data,count,(excluded,verified,previous)=>{
      const keep=previous.filter(entry=>verified.has(entry.group));
      return drawSongTypeEntries(pool.filter(entry=>!excluded.has(entry.group)&&!verified.has(entry.group)),undefined,keep,count);
    },entry=>[entry.audio,...entry.alternates]);
    return {songs};
  }
  quizRecording(data,group,type,audio=data.sources[group]){
    const {quiz,sheet,titles,amqTitle,amqArtist}=data.preferred[group];
    return {type,audio,answers:titles,title:quiz?.title||sheet?.title||amqTitle,
      artist:quiz?.artist||sheet?.artist||amqArtist};
  }
  async yearQuiz(year, practice){
    const data=await this.load();
    if(this.years?.data!==data){
      const metadata=await this.studioInfo();
      const all=yearPools(data,metadata);
      this.years={data,pools:new Map([...all].filter(([,pool])=>eligibleYear(pool)))};
    }
    const cutoff=new Date().getUTCFullYear();
    if(year==null)return {years:[...this.years.pools.keys()].filter(y=>y<cutoff).sort((a,b)=>b-a)};
    const pool=year<cutoff&&this.years.pools.get(year);
    if(!pool)throw Object.assign(Error('This year does not have a complete 30-song quiz.'),{status:422});
    if(practice){
      this.years.practice ??= new Map();
      if(!this.years.practice.has(year)){
        const entries=[];
        for(const [type,shows] of pool){
          const groups=new Set([...shows.values()].flatMap(ids=>[...ids]));
          for(const group of groups) entries.push({group,type});
        }
        this.years.practice.set(year,entries);
      }
      return practiceSlice(this.years.practice.get(year),data.version,practice,entry=>this.quizRecording(data,entry.group,entry.type));
    }
    const songs=await this.verifiedQuizDraw(data,30,(excluded,verified)=>
      drawYear(pool,undefined,{excluded,verified}),
      ({group})=>[data.sources[group],...(data.alternates[group]||[])]);
    return {songs:shuffleRandom(songs)};
  }
  async verifiedQuizDraw(data,count,draw,candidates){
    const excluded=new Set(),verified=new Map();
    const deadline=Date.now()+30000;
    let picks=[];
    for(let attempt=0;attempt<4;attempt++){
      picks=draw(excluded,verified,picks);
      if(picks?.length!==count)break;
      const unchecked=picks.filter(entry=>!verified.has(entry.group));
      const audio=await checkAudioCandidates(unchecked,async entry=>{
        const sources=candidates(entry).slice(0,3);
        for(const [i,source] of sources.entries()){
          if(Date.now()>=deadline)break;
          const url=await this.verifiedSource(source,deadline);
          if(url)return {url,alternates:sources.slice(i+1)};
        }
        return null;
      });
      unchecked.forEach(({group},i)=>{
        if(audio[i])verified.set(group,audio[i]);
        else excluded.add(group);
      });
      if(picks.every(entry=>verified.has(entry.group)))return picks.map(({group,type})=>{
        const {url,alternates}=verified.get(group);
        return {...this.quizRecording(data,group,type,url),...(alternates.length?{audioAlternates:alternates}:{})};
      });
      if(Date.now()>=deadline)break;
    }
    throw Object.assign(Error('Could not verify enough playable audio for this quiz. Try again shortly.'),{status:503});
  }
  async studioInfo(){
    this.studioMetadata??=this.core.assets.fetch(new Request('https://quiz-assets.invalid/quiz-library/studio-metadata.json')).then(response=>libraryJSON(response,16000000));
    try{return await this.studioMetadata;}catch(error){this.studioMetadata=null;throw error;}
  }
  async inventory(refreshQuizzes) {
    const {inventory}=await this.load(undefined,{refreshQuizzes,refreshSheet:true});
    return inventory;
  }
  async catalog() { return (await this.load()).catalog; }
  async watchedAnimeCount(lists) {
    if(!lists.some(list=>list.ids.length))return 0;
    const data=await this.load();
    return countWatchedCandidates(data,watchedWeights(lists,data.linkedAnime));
  }
  async verifiedSource(source,deadline){
    const cached=this.audioChecks.get(source);
    if(cached&&cached.expires>Date.now())return cached.url;
    const fetcher=deadline===undefined?this.fetcher:(url,init)=>{
      const remaining=Math.min(4000,deadline-Date.now());
      if(remaining<=0)throw Error('Quiz audio check expired.');
      return this.fetcher(url,{...init,signal:AbortSignal.any([init.signal,AbortSignal.timeout(remaining)])});
    };
    const url=await playableMirror(source,fetcher);
    if(!url&&deadline!==undefined&&Date.now()>=deadline)return null;
    this.audioChecks.set(source,{url,expires:Date.now()+(url?3600000:60000)});
    if(this.audioChecks.size>4000)this.audioChecks.delete(this.audioChecks.keys().next().value);
    return url;
  }

  async sample(mode='song-artist',count=20,exclude=null,watched=null,excludeAnime=[],progress=null,studio=null,replacement=null) {
    const started=Date.now();
    let data=await this.load(progress),studioMeta=null;
    if(studio){
      studioMeta=await this.studioInfo();
      if(studio.dubs){
        data={...data,groups:[...data.groups],sources:[...data.sources],preferred:[...data.preferred],extras:new Map(data.extras),occurrenceAnime:new Map(data.occurrenceAnime)};
        for(const row of studioMeta.dubs){
          const id=-(data.extras.size+1);data.extras.set(id,row);data.occurrenceAnime.set(id,row.annId);
          data.groups.push([id]);data.sources.push(row.audio);data.preferred.push({titles:row.titles,...recordingTitles(row),amqTitle:row.title,amqArtist:row.artist});
        }
      }
    }
    const catalogReady=Date.now();
    const maxSongs=mode===ARENA_FORMAT?arenaSongCount(arenaRules.maxPlayers):100;
    if(!Number.isInteger(count)||count<1||count>maxSongs)throw Error('Invalid song count.');
    const allowShort=mode===ONE_TEAM_MODE&&!exclude;
    if(!allowShort&&data.groups.length<count)throw Object.assign(Error('The song pool is too small for this match.'),{status:503});
    const selected=new Set(),verifiedAudio=new Map(),random=createRandomSource();
    const ranked=mode==='ngmc-ranked';
    let target=exclude?1:ranked?35:allowShort?Math.min(count,data.groups.length):count;
    if(progress)Object.assign(progress,{stage:'songs',done:0,total:target});
    const excludedPaths=new Set((exclude||[]).map(audioFilename));
    const lists=Array.isArray(watched)?watched:watched&&Object.entries(watched).map(([provider,ids])=>({provider,ids}));
    const weights=lists?watchedWeights(lists,data.linkedAnime):null;
    for(const anime of excludeAnime)weights?.delete(anime);
    const pickedAnime=new Map(), pickedType=new Map();
    const eligible=id=>!weights||weights.has(data.occurrenceAnime.get(id));
    const excluded=new Set(),available=[];
    for(let i=0;i<data.groups.length;i++){
      if(weights && !data.groups[i].some(eligible))excluded.add(i);
      else if(exclude&&[data.sources[i],...(data.alternates[i]||[])].some(url=>excludedPaths.has(audioFilename(url))))excluded.add(i);
      else available.push(i);
    }
    const shortPool=()=>Object.assign(Error("Too few distinct anime with playable songs on the Watched lists. Add more entries, choose fewer songs in a custom lobby, or switch to Random."),{status:422});
    const checked=progress?new Set():null;
    const verify=async(group,source)=>{
      let url=await this.verifiedSource(source);
      for(const alternate of data.alternates[group]||[]){if(url)break;url=await this.verifiedSource(alternate);}
      if(url&&progress){
        checked.add(weights?audioFilename(url):group);
        progress.done=Math.min(target,checked.size);
      }
      return url;
    };
    const randomIndex=random.index;
    const tried=new Set();
    const buckets=new Map();
    if(studio){
      const picks=await selectStudio(data,studioMeta,studio,lists,verify,{exclude:exclude||[],excludeAnime,replacement});
      for(const {anime,group,url,bucket,label} of picks){selected.add(group);tried.add(group);pickedAnime.set(group,anime);verifiedAudio.set(group,url);buckets.set(group,bucket);if(label)pickedType.set(group,label);}
    }else if(weights){
      const candidates=watchedCandidates(data,weights,excluded,excludedPaths);
      if(allowShort){
        target=Math.min(target,candidates.size);
        if(progress)progress.total=target;
      }
      if(!target||candidates.size<target)throw shortPool();
      for(const anime of weights.keys())if(!candidates.has(anime))weights.delete(anime);
      const recordings=await watchedRecordings(weightedAnimeOrder(weights,random.unit),new Map([...candidates].map(([anime,options])=>[anime,[...options.values()]])),target,verify,randomIndex,audioFilename);
      if(!recordings.length||!allowShort&&recordings.length!==target)throw shortPool();
      for(const {anime,group,url,label} of recordings){
        selected.add(group);tried.add(group);pickedAnime.set(group,anime);verifiedAudio.set(group,url);pickedType.set(group,label);
      }
    }else{
      const rows=excluded.size?data.ngmcRows.filter(row=>!excluded.has(row.amqSongId-1)):data.ngmcRows;
      const picks=await randomRecordings(rows,target,verify,randomIndex,excludedPaths,tried);
      for(const {group,anime,label,url} of picks){
        selected.add(group);
        pickedAnime.set(group,anime);
        pickedType.set(group,label);
        verifiedAudio.set(group,url);
      }
    }
    if(!selected.size||!allowShort&&selected.size!==target)throw Object.assign(Error('Not enough playable MP3s. Please try again shortly.'),{status:503});
    if(progress)progress.stage='finalizing';
    // Small, real, unused audio sample for host integrity review. Never part of
    // the scored song list. Check these links even in Song/Artist mode.
    const extras=exclude?[]:available.filter(i=>!tried.has(i));
    // Partial shuffle: only twelve draws, not tens of thousands of RNG calls.
    for(let i=0;i<Math.min(12,extras.length);i++){const j=i+randomIndex(extras.length-i);[extras[i],extras[j]]=[extras[j],extras[i]];}
    const candidates=extras.slice(0,12);
    const ids=[...selected,...candidates].flatMap(index=>data.groups[index]);
    const songsChecked=Date.now();
    const result=await this.core.lookup({annSongIds:ids.filter(id=>id>0)});
    const byId=new Map(result.songs.map(song=>[song.annSongId,song]));
    const rigOwners=lists?.some(list=>list.player!=null)
      ? watchedRigOwners(lists,data.linkedAnime,pickedAnime.values()) : null;
    const buildSong=index=>{
      const variants=data.groups[index].map(id=>byId.get(id)||data.extras.get(id)).filter(Boolean),song=variants.find(s=>playAudioSource(s.audio))||variants[0], amq=data.artist.songs[song.amqSongId];
      const {quiz,sheet,titles,amqTitle,amqArtist}=data.preferred[index];
      const animeTitles=[...new Set(titles.filter(title=>animeTitleKey(title)))];
      const title=quiz?.title||sheet?.title||song.title||amqTitle||amq?.title;
      const performer=quiz?.artist||sheet?.artist||song.artist||amqArtist||amq?.artist;
      const artists=[...new Set((quiz?.artist||sheet?.artist?[performer]:[performer,amq?.artist,...variants.map(s=>s.artist)]).filter(Boolean))];
      const songNames=quiz?.title||sheet?.title?[title]:[title,amq?.title,...variants.map(s=>s.title)];
      const artistRules=recordingArtistRules(artists,data.artist.rules,song.amqSongId,amq?.artist);
      const audio=verifiedAudio.get(index)||data.sources[index];
      const songType=pickedType.get(index)||quiz?.type||sheet?.type||song.type;
      const exact=variants.find(row=>fileKey(row.audio)===fileKey(audio)&&row.annId===(pickedAnime.get(index)??song.annId)&&
        songTypeKey(row.type)===songTypeKey(songType));
      const exportIds=exact?{annId:exact.annId,annSongId:exact.annSongId,amqSongId:exact.amqSongId,
        siteIds:{annId:exact.annId,malId:exact.linkedIds?.myanimelist,kitsuId:exact.linkedIds?.kitsu,aniListId:exact.linkedIds?.anilist}}:undefined;
      return {...(buckets.has(index)?{studioBucket:buckets.get(index)}:{}),audio,...(pickedAnime.has(index)?{annId:pickedAnime.get(index),...(rigOwners?{rigOwners:rigOwners.get(pickedAnime.get(index))}:{})}:{}),anime:animeTitles[0],animeTitles,title,
        songType,artist:performer,exportIds,
        artistMembers:artistRules[artistKey(performer)]?.composition||[performer],
        answers:{anime:[...new Set(animeTitles.map(animeTitleKey))],song:[...new Set(songNames.filter(Boolean).map(titleKey))],artist:artists},
        artistRules};
    };
    const songs=[...selected].map(buildSong),decoys=[];
    const used=new Set(songs.map(s=>s.audio));
    for(let i=0;i<candidates.length&&decoys.length<3;i+=3){
      const batch=candidates.slice(i,i+3).map(buildSong).filter(s=>!used.has(s.audio));
      const urls=await Promise.all(batch.map(s=>this.verifiedSource(s.audio)));
      batch.forEach((s,j)=>{if(urls[j]&&!used.has(urls[j])&&decoys.length<3){s.audio=urls[j];decoys.push(s);used.add(s.audio);}});
    }
    const elapsed=Date.now()-started;
    if(elapsed>=2000)console.info('Slow Play song selection',{
      mode,pool:weights?'watched':'random',songs:songs.length,totalMs:elapsed,
      catalogMs:catalogReady-started,drawAndCheckMs:songsChecked-catalogReady,
      metadataAndDecoysMs:elapsed-(songsChecked-started),
    });
    return {version:data.version,songs,decoys};
  }
}
