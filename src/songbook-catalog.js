import {songTypeKey,audioFilename} from './play-watched-selection.js';
import {equivalentAliases,sharedRecordingId,recordingAliases,sharedSongTypes,songAnimeNames} from './songbook-identities.js';
import {randomInt,integer} from './engine.js';
import {playAudioSource,recordingDuration} from './play-media.js';
import {SONG_PACK_SIZE} from '../public/song-pack-rules.js';
import {unavailableQuizAudio} from '../public/quiz-rules.js';
import {compareSongValues,matchesSong,matchesSongFlags,SONG_FILTER_DEFAULTS} from '../public/song-filters.js';

// Group numbers are valid only within one Play library version. Save the source
// identifiers with each acquisition so reordering groups or changing mirrors is safe.
export class SongbookCatalog {
  constructor(data,metrics={}){
    this.metrics=metrics;
    this.data=data;
    this.version=data.version;
    this.members=new Map();
    this.sharedIds=new Map();
    this.placements=new Map();
    this.groupsByMal=new Map();
    this.malByTitle=new Map();
    for(const row of data.ngmcRows){
      const group=row.amqSongId-1, mal=Number(data.linkedAnime.get(row.annId)?.myanimelist);
      const type=songTypeKey(row.type);
      if(!Number.isSafeInteger(mal)||mal<=0||!type)continue;
      if(!this.groupsByMal.has(mal))this.groupsByMal.set(mal,new Set());
      this.groupsByMal.get(mal).add(group);
      const label=data.animeLabels.get(row.annId)?.trim().toLowerCase();
      if(label){
        if(!this.malByTitle.has(label))this.malByTitle.set(label,new Set());
        this.malByTitle.get(label).add(mal);
      }
      const old=this.placements.get(group);
      if(!old)this.placements.set(group,row);
      else if(Array.isArray(old))old.push(row);
      else this.placements.set(group,[old,row]);
    }
    const representatives=new Map();
    for(const [group,placement] of this.placements){
      const id=sharedRecordingId(this.sourceAliases(group));
      if(!id)continue;
      const first=representatives.get(id);
      if(first===undefined){
        representatives.set(id,group);
        this.sharedIds.set(group,id);
        this.members.set(group,[group]);
      }else{
        this.members.get(first).push(group);
        this.placements.set(first,[].concat(this.placements.get(first),placement));
        this.placements.delete(group);
        for(const row of [].concat(placement)){
          const mal=Number(data.linkedAnime.get(row.annId).myanimelist),groups=this.groupsByMal.get(mal);
          groups.delete(group);groups.add(first);
        }
      }
    }
    if(this.sharedIds.size)this.version+='+songbook-identity-2';
    this.groups=[...this.placements.keys()];
  }
  sourceAliases(group){
    const data=this.data,p=data.preferred[group],ids=new Set();
    for(const n of [p.amqId,...(p.quiz?.sourceIds?.amqSongIds||[])])if(n>0)ids.add('amq:'+n);
    for(const n of [...data.groups[group],...(p.quiz?.sourceIds?.annSongIds||[])])if(n>0)ids.add('ann:'+n);
    for(const url of [data.sources[group],...data.alternates[group]])ids.add('audio:'+audioFilename(url));
    return [...ids];
  }
  recording(group){
    const data=this.data,p=data.preferred[group],anime=new Map(),ids=new Set();
    const placement=this.placements.get(group);
    for(const row of Array.isArray(placement)?placement:[placement]){
      const mal=Number(data.linkedAnime.get(row.annId).myanimelist),type=songTypeKey(row.type);
      if(!anime.has(mal))anime.set(mal,{mal,name:data.animeLabels.get(row.annId)||p.titles[0],types:[]});
      const entry=anime.get(mal);
      if(!entry.types.includes(type))entry.types.push(type);
    }
    for(const member of this.members.get(group)||[group])for(const alias of this.sourceAliases(member))ids.add(alias);
    const identity=this.sharedIds.get(group);
    if(identity)for(const alias of recordingAliases(identity))ids.add(alias);
    return {...this.metadata(group),
      ...this.songMetrics(group),anime:songAnimeNames([...anime.values()],identity),aliases:[...ids].sort(),audio:data.sources[group]};
  }
  playbackGroups(){
    if(this.playbackByFile)return this.playbackByFile;
    const byFile=new Map();
    for(const group of this.groups){
      const types=new Set([].concat(this.placements.get(group)).map(row=>songTypeKey(row.type)));
      const identity=this.sharedIds.get(group);
      for(const type of sharedSongTypes(identity))types.add(type);
      if(types.size<2)continue;
      const urls=new Map();
      for(const member of this.members.get(group)||[group]){
        for(const candidate of [this.data.sources[member],...this.data.alternates[member],
          ...(this.data.typeQuizClips?.[member]||[]).map(clip=>clip.audio)]){
          const url=playAudioSource(candidate);
          if(url&&!urls.has(audioFilename(url)))urls.set(audioFilename(url),url);
        }
      }
      const files=new Set(urls.keys());
      if(identity)for(const alias of recordingAliases(identity)){
        if(!alias.startsWith('audio:'))continue;
        const file=alias.slice(6);
        files.add(file);
        const url=playAudioSource(new URL(file,this.data.sources[group]).href);
        if(url&&!unavailableQuizAudio(url)&&!urls.has(file))urls.set(file,url);
      }
      if(urls.size<2)continue;
      const record={choices:[...urls.values()],pending:null,expires:0};
      for(const file of files){
        // An ambiguous alias cannot safely redirect to a different recording.
        byFile.set(file,byFile.has(file)?null:record);
      }
    }
    return this.playbackByFile=byFile;
  }
  async playback(source,measure=recordingDuration){
    const group=this.playbackGroups().get(audioFilename(source));
    if(!group)return {audio:source};
    if(!group.pending||Date.now()>=group.expires){
      group.expires=Date.now()+30000;
      group.pending=(async()=>{
        let best=null,seconds=0,complete=true;
        for(let start=0;start<group.choices.length;start+=4){
          const batch=group.choices.slice(start,start+4);
          const lengths=await Promise.all(batch.map(async url=>{
            try{return await measure(url);}catch{return null;}
          }));
          for(const [index,length] of lengths.entries()){
            if(!length)complete=false;
            if(length>seconds){best=batch[index];seconds=length;}
          }
        }
        group.expires=Date.now()+(complete?3600000:30000);
        return {audio:best,complete};
      })();
    }
    const {audio,complete}=await group.pending;
    return {audio:audio||source,complete};
  }
  typeProgress(aliases){
    const types=['OP','ED','IN'];
    if(!this.typeIndex){
      const masks=new Map(),byAlias=new Map(),totals=[0,0,0];
      for(const group of this.groups){
        const shared=this.sharedIds.has(group)?this.recording(group):null;
        const rows=this.placements.get(group);
        const placements=new Set(shared?shared.anime.flatMap(entry=>entry.types):
          (Array.isArray(rows)?rows:[rows]).map(row=>songTypeKey(row.type)));
        let mask=0;
        types.forEach((type,i)=>{if(placements.has(type)){mask|=1<<i;totals[i]++;}});
        masks.set(group,mask);
        for(const alias of shared?.aliases||this.sourceAliases(group)){
          const previous=byAlias.get(alias);
          if(previous===undefined)byAlias.set(alias,group);
          else if(Array.isArray(previous))previous.push(group);
          else byAlias.set(alias,[previous,group]);
        }
      }
      this.typeIndex={byAlias,masks,totals};
    }
    const {byAlias,masks,totals}=this.typeIndex,owned=[0,0,0],groups=new Set();
    for(const alias of aliases){
      const group=byAlias.get(alias);
      if(Array.isArray(group))for(const id of group)groups.add(id);
      else if(group!==undefined)groups.add(group);
    }
    for(const id of groups)types.forEach((_,i)=>{if(masks.get(id)&(1<<i))owned[i]++;});
    return types.map((type,i)=>({type,owned:owned[i],total:totals[i]}));
  }
  collectionSongs(series){
    return series.map(({key,ids})=>{
      const matches=ids.length?ids:[...(this.malByTitle.get(key)||[])];
      const groups=new Set(matches.flatMap(id=>[...(this.groupsByMal.get(id)||[])]));
      return [key,[...groups].map(group=>{
        const {title,artist,aliases}=this.recording(group);
        return {title,artist,aliases};
      })];
    });
  }
  request({action,count=1,series,index,version,filters=SONG_FILTER_DEFAULTS,page=1,malIds=[],flags=[],wishlist=[],excludedAliases=[]},rand=randomInt){
    if(action==='type-progress')return {types:this.typeProgress(series)};
    if(action==='metrics'){
      if(!this.metricsByAudio){
        this.metricsByAudio=new Map();
        for(const group of this.groups){
          for(const member of this.members.get(group)||[group])for(const url of [this.data.sources[member],...this.data.alternates[member]]){
            this.metricsByAudio.set(audioFilename(url),group);
          }
        }
      }
      return {metrics:series.map(audio=>{
        const group=this.metricsByAudio.get(audioFilename(audio));
        return group===undefined?{difficulty:null,popularity:null}:this.songMetrics(group);
      })};
    }
    if(action==='collection-series')return {series:this.collectionSongs(series)};
    if(action==='flash'){
      const slots=Math.min(integer(count,1,20),this.groups.length);
      const used=new Set(excludedAliases),swaps=new Map(),songs=[];
      // Draw without replacement while materializing only the candidates we inspect.
      for(let left=this.groups.length;left>0&&songs.length<slots;left--){
        const pick=rand(left),index=swaps.get(pick)??pick;
        swaps.set(pick,swaps.get(left-1)??left-1);
        const song=this.recording(this.groups[index]),aliases=equivalentAliases(song.aliases);
        if(aliases.some(alias=>used.has(alias)))continue;
        for(const alias of aliases)used.add(alias);
        songs.push(song);
      }
      return {songs,exclusionsApplied:true};
    }
    if(action==='pack'){
      if(!this.groups.length)throw Object.assign(Error('No eligible songs are available.'),{status:503});
      return {songs:Array.from({length:SONG_PACK_SIZE*integer(count,1,100)},()=>this.recording(this.groups[rand(this.groups.length)]))};
    }
    if(action==='redeem'){
      if(version!==this.version||!Number.isSafeInteger(index)||!this.placements.has(index))
        throw Object.assign(Error('The song library changed. Reopen the songbook and choose your song again.'),{status:409});
      return {songs:[this.recording(index)]};
    }
    const offset=(page-1)*20,rows=[],progress=[];
    const preferences=new Map(flags);
    const wished=new Set(wishlist);
    const useFlags=filters.wishlist||filters.favorite||filters.protected||filters.hideProtected||filters.ownership;
    const animeIds=new Set(malIds);
    let total=0;
    for(const index of this.order(filters.order)){
      const placement=this.placements.get(index);
      const relevant=(Array.isArray(placement)?placement:[placement]).filter(row=>
        !malIds.length||animeIds.has(Number(this.data.linkedAnime.get(row.annId).myanimelist)));
      if(!relevant.length)continue;
      const metadata=this.metadata(index);
      const anime=relevant.map(row=>({
        mal:Number(this.data.linkedAnime.get(row.annId).myanimelist),
        name:this.data.animeLabels.get(row.annId)||this.data.preferred[index].titles[0],
        types:[songTypeKey(row.type)]
      }));
      const matched=matchesSong({...metadata,anime:filters.q||filters.type?songAnimeNames(anime,this.sharedIds.get(index)):anime},filters);
      if(!matched&&!malIds.length)continue;
      const song=useFlags||malIds.length||total>=offset&&total<offset+20?this.recording(index):null;
      if(malIds.length){
        const anime=song.anime.filter(a=>animeIds.has(a.mal));
        progress.push({aliases:song.aliases,theme:anime.some(a=>a.types.some(type=>type!=='IN'))});
      }
      if(!matched)continue;
      if(useFlags){
        const pref=song.aliases.map(alias=>preferences.get(alias)).filter(value=>value!==undefined);
        if(!matchesSongFlags({owned:!!pref.length,favorite:pref.some(mask=>mask&1),protected:pref.some(mask=>mask&2),
          wishlist:song.aliases.some(alias=>wished.has(alias))},filters))continue;
      }
      if(total>=offset&&rows.length<20)rows.push({...song,index});
      total++;
      if(!malIds.length&&total>offset+20)break;
    }
    return {rows,progress,total,version:this.version};
  }
  metadata(index){
    const p=this.data.preferred[index];
    return {
      title: p.quiz?.title || p.sheet?.title || p.amqTitle,
      artist: p.quiz?.artist || p.sheet?.artist || p.amqArtist,
      titleEnglish: p.quiz?.titleEnglish || p.sheet?.titleEnglish || p.titleEnglish,
      titleRomaji: p.quiz?.titleRomaji || p.sheet?.titleRomaji || p.titleRomaji,
    };
  }
  songMetrics(group){
    const rows=[].concat(this.placements.get(group));
    const ranks=rows.map(r=>this.metrics.anime?.[r.annId]?.[3]).filter(n=>Number.isFinite(n)&&n>0);
    const difficulty=this.data.groups[group].map(id=>this.metrics.songs?.[id]?.[4]??this.data.extras?.get(id)?.difficulty).find(Number.isFinite);
    return {difficulty:difficulty??null,popularity:ranks.length?Math.min(...ranks):null};
  }
  order(field){
    if(!field)return this.groups;
    this.sorted??=new Map();
    if(!this.sorted.has(field)){
      this.sorted.set(field,this.groups.map(index=>{
        const first=[].concat(this.placements.get(index))[0];
        const label=field==='anime'?this.data.animeLabels.get(first.annId)||this.data.preferred[index].titles[0]:
          ['difficulty','popularity'].includes(field)?this.songMetrics(index)[field]:this.metadata(index)[field];
        return {index,label};
      }).sort((a,b)=>compareSongValues(a.label,b.label)||a.index-b.index).map(row=>row.index));
    }
    return this.sorted.get(field);
  }
}
