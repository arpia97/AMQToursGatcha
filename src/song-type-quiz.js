import {SONG_TYPE_QUIZZES,SONG_TYPE_LENGTH} from '../public/quiz-rules.js';
import {audioFilename,songTypeKey} from './play-watched-selection.js';
import {createRandomSource} from '../public/random.js';

const priority={preferredQuiz:0,quiz:1,sheet:2,amq:3};

function recordingClips(clips,metadata){
  // The same filename on regional mirrors is the same cut. A shared AMQ song
  // ID alone does not establish that two different files have the same use.
  const byFile=new Map(),byType=new Map();
  const chants=[];
  for(const clip of clips){
    if(clip.source!=='amq')continue;
    const file=audioFilename(clip.audio),meta=metadata.songs[clip.id];
    if(!byFile.has(file))byFile.set(file,[]);
    byFile.get(file).push({type:songTypeKey(meta?.[0]||clip.type),chanting:meta?.[1]==='Chanting',dub:meta?.[3]});
  }
  for(const clip of clips){
    const meta=metadata.songs[clip.id],type=songTypeKey(clip.type)||songTypeKey(meta?.[0]);
    const uses=byFile.get(audioFilename(clip.audio))??[{type,chanting:meta?.[1]==='Chanting'&&type===meta[0],dub:meta?.[3]}];
    for(const use of uses){
      if(!use.type||use.dub)continue;
      const rank=priority[clip.source],pick={type:use.type,audio:clip.audio,rank};
      if(!byType.has(use.type))byType.set(use.type,[]);
      byType.get(use.type).push(pick);
      if(use.chanting)chants.push(pick);
    }
  }
  const bestFirst=(a,b)=>a.rank-b.rank;
  const sources=picks=>{
    const [{type,audio}]=picks;
    const seen=new Set([audioFilename(audio)]),alternates=[];
    for(const pick of picks){
      const file=audioFilename(pick.audio);
      if(pick.type!==type||seen.has(file))continue;
      seen.add(file);
      alternates.push(pick.audio);
    }
    return {type,audio,alternates};
  };
  for(const [type,picks] of byType)byType.set(type,sources(picks.sort(bestFirst)));
  return {byType,chanting:chants.length?sources(chants.sort(bestFirst)):null};
}

export function songTypePools(data,metadata){
  const rows=new Map(data.ngmcRows.map(row=>[row.annSongId,row]));
  const recordings=[], chanting=[];
  for(const [group,ids] of data.groups.entries()){
    const links=recordingClips(data.typeQuizClips[group],metadata);
    const rates=new Map(),animeIds=new Set();
    for(const id of ids){
      const extra=data.extras.get(id),row=rows.get(id);
      const sourceId=extra?.sourceIds?.annSongIds?.[0]??extra?.annSongId??id;
      const meta=metadata.songs[sourceId];
      const type=meta?.[0]||songTypeKey(row?.type||extra?.type);
      if(!songTypeKey(type)||meta?.[3])continue;
      const anime=data.occurrenceAnime?.get(id)??row?.annId;
      if(anime>0)animeIds.add(anime);
      const rate=meta?.[4]??row?.difficulty??extra?.difficulty;
      if(Number.isFinite(rate)&&rate>=0&&rate<=100)rates.set(sourceId,rate);
    }
    const title=data.preferred?.[group]?.titles?.[0]?.normalize('NFKC').trim().toLowerCase();
    const shows=[...animeIds,...(title?[title]:[])];
    if(links.chanting)chanting.push({group,shows,...links.chanting});
    if(links.byType.size)recordings.push({group,links:links.byType,shows,rate:rates.size?[...rates.values()].reduce((a,b)=>a+b,0)/rates.size:null});
  }
  // AMQ difficulty measures the percentage of correct guesses. Split the whole
  // ranked catalogue once, then filter each half by its eligible song types.
  const ranked=recordings.filter(r=>r.rate!==null).sort((a,b)=>a.rate-b.rate||a.group-b.group);
  const mid=Math.ceil(ranked.length/2);
  const halves={hard:ranked.slice(0,mid),easy:ranked.slice(mid),all:recordings};
  return new Map(SONG_TYPE_QUIZZES.map(q=>{
    const pool=q.difficulty==='chanting'
      ? (chanting.length>=SONG_TYPE_LENGTH?chanting:[])
      : halves[q.difficulty].filter(r=>r.links.has(q.type)).map(r=>({group:r.group,shows:r.shows,...r.links.get(q.type)}));
    return [q.id,pool];
  }));
}

export function drawSongTypeEntries(pool,random,keep=[],count=Math.min(pool.length,SONG_TYPE_LENGTH)){
  const selected=[...keep], deferred=[];
  const seenShows=new Set(keep.flatMap(entry=>entry.shows)), swaps=new Map();
  const randomIndex=random?(n=>Math.floor(random()*n)):createRandomSource().index;
  // Sample a random permutation lazily. Large catalogues generally need only
  // about 100 visits. A sparse pool can reuse a show after scanning every option.
  for(let i=0;i<pool.length && selected.length<count;i++){
    const j=i+randomIndex(pool.length-i);
    const candidate=pool[swaps.get(j)??j];
    swaps.set(j,swaps.get(i)??i);
    swaps.delete(i);
    if(candidate.shows.some(show=>seenShows.has(show)))deferred.push(candidate);
    else{
      selected.push(candidate);
      for(const show of candidate.shows)seenShows.add(show);
    }
  }
  for(const candidate of deferred){
    if(selected.length===count)break;
    selected.push(candidate);
  }
  return selected;
}

export function drawSongType(pool,random){
  return drawSongTypeEntries(pool,random).map(entry=>entry.group);
}
