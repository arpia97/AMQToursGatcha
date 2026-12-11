import {titleSearchMatcher} from '../public/search.js';
import titles from './song-anime-labels.json' with {type:'json'};
import shared from './songbook-shared-recordings.json' with {type:'json'};
let aliasIds,names,displayNames;
function animeNames(){
  if(!names){
    names=new Map();
    displayNames=new Map();
    for(const [name,mal,...alternates] of Object.values(titles)){
      if(!mal)continue;
      const values=names.get(mal)||new Set();
      for(const value of [name,...alternates])if(value)values.add(value);
      names.set(mal,values);
      // The label builder writes English first and a distinct Romaji title second.
      const pair = {english:name,romaji:alternates[0] || name};
      const previous = displayNames.get(mal);
      if (previous === undefined) displayNames.set(mal,pair);
      else if (previous && (previous.english !== pair.english || previous.romaji !== pair.romaji))
        displayNames.set(mal,null);
    }
  }
  return names;
}
export function matchingAnimeIds(q,exact=false){
  const matches=titleSearchMatcher(q,exact),ids=[];
  for(const [id,values] of animeNames())if([...values].some(matches))ids.push(id);
  return ids;
}
export function sharedRecordingId(aliases){
  if(!aliasIds){
    aliasIds=new Map();
    for(const [id,[keys]] of Object.entries(shared)){
      aliasIds.set('amq:'+id,id);
      for(const key of keys)aliasIds.set(key,id);
    }
  }
  const ids=new Set(aliases.map(a=>aliasIds.get(a)).filter(Boolean));
  if(ids.size!==1)return null;
  const [id]=ids;
  return aliases.some(a=>a.startsWith('amq:')&&a!=='amq:'+id)?null:id;
}
export function recordingAliases(id){return ['amq:'+id,...shared[id][0]];}
export function sharedSongTypes(id){
  return id?new Set(shared[id][1].flatMap(([,types])=>types)):new Set();
}
export function sharedSongPlayback(audio,id=audio&&sharedRecordingId(['audio:'+audio.slice(audio.lastIndexOf('/')+1)])){
  return sharedSongTypes(id).size>1?{mergedAudio:true}:{};
}
export function equivalentAliases(aliases){
  const id=sharedRecordingId(aliases);
  return id?[...new Set([...aliases,...recordingAliases(id)])]:aliases;
}
export function songAnimeNames(anime=[],sharedId){
  const entries=new Map();
  for(const a of anime){
    const entry=entries.get(a.mal)||{...a,types:[]};
    for(const type of a.types||[])if(!entry.types.includes(type))entry.types.push(type);
    entries.set(a.mal,entry);
  }
  for(const [mal,types] of sharedId?shared[sharedId][1]:[]){
    const entry=entries.get(mal);
    if(!entry)continue;
    entry.types=[...new Set([...entry.types,...types])];
    entries.set(mal,entry);
  }
  const labels = animeNames();
  return [...entries.values()].map(a=>({...a,...displayNames.get(a.mal),names:[...(labels.get(a.mal)||[])].filter(n=>n!==a.name)}));
}
