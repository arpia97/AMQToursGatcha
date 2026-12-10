import {createRandomSource,shuffleRandom} from './random.js';

export const practiceDefaults={count:20,seconds:20,infinite:false,repeats:false,sample:'random',start:0,continueAudio:false,suddenDeath:false,competitive:false};

export function practiceDraw(songs,settings,random=createRandomSource()){
  let bag=[],last=null;
  return ()=>{
    if(settings.repeats)return songs[random.index(songs.length)];
    if(!bag.length){
      bag=shuffleRandom([...songs],random.index);
      if(bag.length>1 && bag.at(-1)===last){
        const i=random.index(bag.length-1);
        [bag[i],bag[bag.length-1]]=[bag.at(-1),bag[i]];
      }
    }
    last=bag.pop();
    return last;
  };
}
export function samplePoint(duration,settings,random=createRandomSource()){
  if(!Number.isFinite(duration))return 0;
  return settings.sample==='fixed'?Math.min(settings.start,Math.max(0,duration-1)):
    random.unit()*Math.max(0,duration-settings.seconds);
}
export function selectedPool(pools) {
  const rows=new Map();
  for(const songs of pools.values())for(const song of songs){
    const current=rows.get(song.id);
    if(!current)rows.set(song.id,{...song,types:new Set([song.type].filter(Boolean)),answers:[...song.answers]});
    else{
      if(song.type)current.types.add(song.type);
      current.answers=[...new Set([...current.answers,...song.answers])];
    }
  }
  return [...rows.values()];
}
const fold=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim();
export function filterPracticeSongs(songs,filters){
  const [title,anime,artist]=['title','anime','artist'].map(k=>fold(filters[k]));
  return songs.filter(s=>(!title||fold(s.title).includes(title))&&
    (!anime||s.answers.some(a=>fold(a).includes(anime)))&&(!artist||fold(s.artist).includes(artist))&&
    (!filters.type||s.types.has(filters.type)));
}
export function practiceType(value){
  const match=/^(opening|ending|insert|op\b|ed\b|in\b)/i.exec(String(value||''));
  return match?({opening:'OP',ending:'ED',insert:'IN'}[match[1].toLowerCase()]||match[1].toUpperCase()):String(value||'');
}
