import animeNames from './song-anime-labels.json' with {type:'json'};
import {quizTitleSource} from '../public/quiz-title-source.js';
import {songTypeKey} from './play-watched-selection.js';
import {playAudioSource} from './play-media.js';

const pageSize=30;
const seasons=['Winter','Spring','Summer','Fall'];
import {titleSearchMatcher} from '../public/search.js';

const fold=value=>String(value??'').normalize('NFKC').toLowerCase().trim();
const unique=items=>[...new Set(items.filter(Boolean))];
const between=(value,min,max)=>(min===null&&max===null)||(Number.isFinite(value)&&(min===null||value>=min)&&(max===null||value<=max));
const number=value=>value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):null;
const title=p=>p.quiz?.title||p.sheet?.title||p.amqTitle||'';
const artist=p=>p.quiz?.artist||p.sheet?.artist||p.amqArtist||'';
function answerSources(p){
  return unique([p.registered&&'AMQ JSON',p.quiz?.answers?.length&&quizTitleSource(p.quiz.answerSource),
    !p.registered&&!p.quiz?.answers?.length&&(p.sheet?.titles?.length?'Google Sheets':p.hasAmqPlus?'AMQ+':null)]);
}
const sourceNames=['AMQ JSON','Google Sheets','AMQ+','Unverified'];
const audioNames=['Published Quiz','Google Sheets','AMQ+','No audio'];
const empty=[];

// Reuse the library's placement and metadata objects. Rich result objects are
// assembled for the requested page only, keeping the gameplay actor small.
export class HostSongCatalogue {
  constructor(data,metadata,credits={songs:{},names:[]}){
    this.data=data;
    this.metadata=metadata;
    this.credits=credits;
    this.groups=data.preferred.slice();
    this.audio=data.sources.slice();
    this.rows=[];
    const placements=new Map(data.ngmcRows.map(row=>[row.annSongId,row]));
    const add=(group,ids,map)=>{
      for(const id of ids.length?ids:[null]){
        const place=map.get(id),extra=this.groups[group].extra||data.extras.get(id);
        const ann=place?.annId||extra?.annId||extra?.sourceIds?.annIds?.[0]||data.occurrenceAnime.get(id);
        const songId=id>0?id:extra?.sourceIds?.annSongIds?.[0]||extra?.annSongId;
        this.rows.push({group,ann,songId,place,extra});
      }
    };
    data.groups.forEach((ids,i)=>add(i,ids,placements));
    const append=(info,audio,ids,map)=>{
      const group=this.groups.length;
      this.groups.push(info);
      this.audio.push(audio);
      add(group,ids,map);
    };
    for(const entry of data.catalogueOnly||[])append(entry.info,entry.audio,entry.ids,new Map(entry.placements.map(r=>[r.annSongId,r])));
    for(const {row,sources,quiz} of data.catalogueDubs?.values()||[]){
      const audio=playAudioSource(row.audio);
      append({extra:row,quiz,sheet:sources.has('Google Sheets')?row:null,hasAmqPlus:sources.has('AMQ+'),amqId:row.amqSongId,
        amqTitle:row.title,amqArtist:row.artist,titles:quiz?.answers||row.titles||[],recordingSource:audio?[...sources][0]:null},
        audio,[row.annSongId],new Map());
    }
    this.answerMasks=Uint8Array.from(this.groups,p=>answerSources(p).reduce((mask,s)=>mask|(1<<sourceNames.indexOf(s)),0));
    this.rows.sort((a,b)=>title(this.groups[a.group]).localeCompare(title(this.groups[b.group])));
    const facets={category:new Set(),format:new Set(),genre:new Set(),tag:new Set()};
    for(const [format,,,,genres,tags] of Object.values(metadata.anime)){
      if(format)facets.format.add(format);
      for(const genre of genres||empty)facets.genre.add(genre);
      for(const tag of tags||empty)facets.tag.add(tag);
    }
    for(const [,category] of Object.values(metadata.songs))if(category)facets.category.add(category);
    this.facets={...Object.fromEntries(Object.entries(facets).map(([k,set])=>[k,[...set].sort()])),recording:audioNames,answer:sourceNames};
  }
  search(input={}){
    const [q,anime,song,performer]=['q','anime','song','artist'].map(k=>fold(input[k]).slice(0,200));
    const [composer,arranger]=['composer','arranger'].map(k=>fold(input[k]).slice(0,200));
    const [from,to,low,high,minScore,top]=['from','to','low','high','minScore','top'].map(k=>number(input[k]));
    const matchers=new Map([q,anime,song,performer,composer,arranger].filter(Boolean).map(term=>[term,titleSearchMatcher(term,input.exact==='1')]));
    const match=(term,value)=>matchers.get(term)(value);
    const name=(r,p)=>this.data.animeLabels.get(r.ann)||animeNames[r.ann]?.[0]||r.extra?.titles?.[0]||p.titles[0]||'';
    const mal=r=>this.data.linkedAnime.get(r.ann)?.myanimelist||r.extra?.linkedIds?.myanimelist||animeNames[r.ann]?.[1];
    const amq=p=>p.amqId||p.quiz?.sourceIds?.amqSongIds?.[0];
    const credit=(p,index)=>this.credits.names[this.credits.songs[amq(p)]?.[index]];
    const songMeta=r=>this.metadata.songs[r.songId]||empty;
    const animeMeta=r=>this.metadata.anime[r.ann]||empty;
    const difficulty=r=>songMeta(r)[4]??r.place?.difficulty??r.extra?.difficulty;
    const placement=(r,p)=>r.place?.type||r.extra?.type||songMeta(r)[0]||p.quiz?.type||p.sheet?.type;
    const rows=this.rows.filter(r=>{
      const p=this.groups[r.group],meta=songMeta(r);
      const [format,stamp,score,rank,genres=empty,tags=empty]=animeMeta(r);
      if((input.type&&songTypeKey(placement(r,p))!==input.type)||(input.category&&meta[1]!==input.category)||(input.format&&format!==input.format)
        ||(input.genre&&!genres.includes(input.genre))||(input.tag&&!tags.includes(input.tag))||(input.season&&(stamp==null||seasons[stamp%4]!==input.season))
        ||(input.recording&&(p.recordingSource||'No audio')!==input.recording)||(input.answer&&!(this.answerMasks[r.group]&(1<<sourceNames.indexOf(input.answer))))
        ||(input.dub&&Boolean(p.extra||meta[3])!==(input.dub==='yes'))||(input.rebroadcast&&Boolean(meta[2])!==(input.rebroadcast==='yes'))
        ||!between(stamp==null?null:Math.floor(stamp/4),from,to)||!between(difficulty(r),low,high)||!between(score,minScore,null)||!between(rank,null,top))return false;
      const animeMatches=term=>match(term,name(r,p))||match(term,animeNames[r.ann]?.[2])||
        (!r.ann||!p.multipleAnime)&&p.titles.some(n=>match(term,n));
      const songMatches=term=>match(term,title(p))||match(term,p.titleRomaji)||match(term,p.titleEnglish);
      const artistMatches=term=>match(term,artist(p))||p.artistNames?.some(n=>match(term,n));
      if(anime&&!animeMatches(anime)||song&&!songMatches(song)||performer&&!artistMatches(performer)
        ||composer&&!match(composer,credit(p,0))||arranger&&!match(arranger,credit(p,1)))return false;
      return !q||songMatches(q)||artistMatches(q)||animeMatches(q)||[mal(r),r.ann,r.songId,amq(p)].some(id=>id!=null&&String(id)===q);
    });
    const numeric={newest:r=>-animeMeta(r)[1],oldest:r=>animeMeta(r)[1],hardest:difficulty,easiest:r=>difficulty(r)==null?null:-difficulty(r),popular:r=>animeMeta(r)[3]};
    if(Object.hasOwn(numeric,input.sort)){
      const key=numeric[input.sort];
      const value=r=>(input.sort==='newest'&&animeMeta(r)[1]==null?null:key(r))??Infinity;
      rows.sort((a,b)=>value(a)-value(b));
    }else if(input.sort==='anime'||input.sort==='artist'){
      const by=r=>input.sort==='anime'?name(r,this.groups[r.group]):artist(this.groups[r.group]);
      rows.sort((a,b)=>by(a).localeCompare(by(b)));
    }
    const pages=Math.max(1,Math.ceil(rows.length/pageSize)),page=Math.max(1,Math.min(pages,Math.floor(number(input.page)||1)));
    const items=rows.slice((page-1)*pageSize,page*pageSize).map(r=>{
      const p=this.groups[r.group],use=placement(r,p);
      const [,category,rebroadcast,dub]=songMeta(r),[format,stamp,score,rank,genres=[],tags=[]]=animeMeta(r);
      return {title:title(p),artist:artist(p),anime:name(r,p),type:songTypeKey(use),placement:use,aliases:p.titles,
        composer:credit(p,0),arranger:credit(p,1),format,season:stamp==null?null:seasons[stamp%4],year:stamp==null?null:Math.floor(stamp/4),score,rank,genres,tags,category,
        diff:difficulty(r),dub:Boolean(p.extra||dub),rebroadcast,ann:r.ann,songId:r.songId,amq:amq(p),mal:mal(r),audio:this.audio[r.group],
        recording:p.recordingSource||'No audio',answers:answerSources(p),sources:unique([p.quiz&&'Published Quiz',p.sheet&&'Google Sheets',p.hasAmqPlus&&'AMQ+'])};
    });
    return {items,total:rows.length,page,pages,...(input.facets==='1'?{facets:this.facets}:{})};
  }
}
