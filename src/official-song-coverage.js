import {titleSearchMatcher} from '../public/search.js';
import {unavailableQuizAudio} from '../public/quiz-rules.js';
import animeLabels from './song-anime-labels.json' with {type:'json'};
import {bestMasterRecord,fileKey,sheetRecording} from './master-song-answers.js';
import {playAudioSource} from './play-media.js';
import {playSongInventory} from './play-song-inventory.js';
import {libraryJSON,libraryShards} from './quiz-library.js';

const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
export function descriptionKeys(ann, title, artist) {
  if (!ann || !title || !artist) return [];
  const parts = [title,artist].map(normalize);
  const loose = parts.map(value => value.replace(/[^\p{L}\p{N}]/gu,''));
  return [ann+'\t'+parts.join('\t'), loose.every(Boolean) && ann+'\t'+loose.join('\t')];
}

function candidates(keys,index) {
  const hits = new Set();
  for (const key of keys) {
    const value = index[key];
    if (Array.isArray(value)) for (const id of value) hits.add(id);
    else if (value) hits.add(value);
  }
  return hits;
}

function recordingResolver(reference,official,media) {
  return function resolve(amq, ann, files, anime, title, artist) {
    const direct = new Set(amq.map(Number).filter(id => official.has(id)));
    if (direct.size === 1) return direct.values().next().value;
    const occurrence = candidates(ann,reference.ann);
    const consistent = id => (!direct.size || direct.has(id)) && (!occurrence.size || occurrence.has(id));
    if (occurrence.size === 1 && consistent(occurrence.values().next().value)) return occurrence.values().next().value;
    const audio = candidates(files,media);
    if (audio.size === 1 && consistent(audio.values().next().value)) return audio.values().next().value;
    const keys = anime.map(id => descriptionKeys(id,title,artist));
    for (const [aliases, index] of [[keys.map(k=>k[0]),reference.exact],[keys.map(k=>k[1]),reference.loose]]) {
      const hits = candidates(aliases,index);
      if (hits.size === 1 && consistent(hits.values().next().value)) return hits.values().next().value;
    }
  };
}

export const OFFICIAL_AMQ_POOL='official-amq-v1';

export function officialAmqSongMatcher(reference) {
  const official=new Set(reference.ids.map(Math.abs));
  const resolve=recordingResolver(reference,official,{});
  return row => Boolean(
    official.has(Number(row.amqSongId)) ||
    resolve([], [row.annSongId], [], [row.annId], row.title, row.artist)
  );
}

export async function* officialAmqShards(batches, reference) {
  const matches=reference && officialAmqSongMatcher(reference);
  for await (const [bucket, rows] of batches) {
    const songs=Object.values(rows);
    const eligible=matches?songs.filter(matches):songs;
    yield [bucket,eligible,songs.length-eligible.length];
  }
}

export async function readOfficialReference(core,source,readSnapshot) {
  const url='https://quiz-assets.invalid/quiz-library/official-coverage.json';
  const reference=source.revision?JSON.parse(await readSnapshot()):
    await libraryJSON(await core.assets.fetch(new Request(url)),16000000);
  if (reference.version!==source.version) throw Error('Official export is updating.');
  return reference;
}

const idsFor=value=>Array.isArray(value)?value:value==null?[]:[value];
const unique=values=>[...new Set(values.filter(Boolean))];
const MP3=1, VIDEO=2, UNSUPPORTED=4, UNAVAILABLE=8;
const PLUS='AMQ+', SHEETS='Google Sheets', QUIZ='Published Quizzes';
const categories=['Instrumental','Chanting','Character','Standard'];
export function coverageCategory(value) {
  return categories[Number(value)-1]||categories.find(name=>normalize(name)===normalize(value))||'';
}

function mediaFlags(row) {
  const audio=playAudioSource(row.audio);
  if (audio) return unavailableQuizAudio(audio)?UNAVAILABLE:MP3;
  if (/\.mp3(?:[?#].*)?$/i.test(row.audio||'')) return UNSUPPORTED;
  return row.hasVideo || /\.(?:mp4|webm)(?:[?#].*)?$/i.test(row.audio||'')?VIDEO:0;
}
function audioReason(flags) {
  if (flags&UNAVAILABLE) return 'unavailable-mp3';
  if (flags&UNSUPPORTED) return 'unsupported-mp3';
  return flags&VIDEO?'video-only':'no-mp3';
}
function namesFor(ann,reference) {
  const legacy=animeLabels[ann];
  return reference.animeNames?.[ann] || (legacy?unique([legacy[2],legacy[0]]):[]);
}

export async function compareSongCoverage(reference,batches,master,quizzes,studio={}) {
  const official=new Set(reference.ids.map(Math.abs)), media=Object.create(null);
  const resolve=recordingResolver(reference,official,media);
  const inventory=playSongInventory(master,quizzes);
  const plusRecords=new Map(), groups=new Map(), amqPlus=new Set(), sheets=new Set(), covered=new Map();
  function add(target,record,source,id,row,amq,ann,anime) {
    if (!target.has(record)) target.set(record,{ids:new Set(),sources:new Set(),flags:0});
    const entry=target.get(record);
    entry.sources.add(source);
    entry.flags|=mediaFlags(row);
    if (id) entry.ids.add(id);
    // Matched rows use official labels. Keep source details for potential Play-only rows.
    else if (!entry.details?.title || (!entry.details.anime && (row.titles?.length || row.answers?.length))) {
      const names=anime.map(id=>namesFor(id,reference));
      entry.details={title:row.title||'',artist:row.artist||'',
        anime:unique(names.map(titles=>titles[0])).join(' · ')||row.titles?.[0]||row.answers?.[0]||'',
        names:unique([...names.flat(),row.titles?.[0],row.answers?.[0]]),
        category:coverageCategory(row.songCategory)||ann.map(id=>studio[id]?.[1]).find(Boolean)||'',
        id:amq.find(id=>Number(id)>0)||null,annId:ann.find(id=>Number(id)>0)||null};
    }
  }
  for await (const [,rows] of batches) for (const row of Object.values(rows)) {
    const amq=[row.amqSongId],ann=[row.annSongId],anime=[row.annId];
    const id=resolve(amq,ann,[],anime,row.title,row.artist);
    const record=inventory.addAmqPlus(row,bestMasterRecord(master,[row]),bestMasterRecord(quizzes,[row]));
    add(plusRecords,record,PLUS,id,row,amq,ann,anime);
    if (!id) continue;
    amqPlus.add(id);
    const file=fileKey(row.audio)?.toLowerCase();
    if (file) media[file]=unique([...idsFor(media[file]),id]);
  }
  for (const [record,entry] of plusRecords) {
    const root=inventory.root(record),prior=groups.get(root);
    if (!prior) groups.set(root,entry);
    else {
      for (const id of entry.ids) prior.ids.add(id);
      prior.flags|=entry.flags;
      prior.details??=entry.details;
    }
  }
  plusRecords.clear();
  // The sheet retains aliases even where the chosen row has only one upload.
  const aliases = new Map();
  for (const key in master.keys) {
    const index=master.keys[key],prefix=key.slice(0,2);
    if (!['a:','n:','f:'].includes(prefix)) continue;
    if (!aliases.has(index)) aliases.set(index,{amq:[],ann:[],files:[]});
    const entry=aliases.get(index);
    if (prefix==='f:') entry.files.push(key.toLowerCase());
    else (prefix==='a:'?entry.amq:entry.ann).push(Number(key.slice(2)));
  }
  for (const [index,record] of master.records.entries()) {
    const row=sheetRecording(master,index)||{titles:record.slice(1)};
    const {amq=[],ann=[],files=[]}=aliases.get(index)||{};
    const anime=[row.annId], id=resolve(amq,ann,files,anime,row.title,row.artist);
    if (id && !amqPlus.has(id)) sheets.add(id);
    add(groups,inventory.root(inventory.sheet(index)),SHEETS,id,row,amq,ann,anime);
  }
  for (const [index,row] of quizzes.rows.entries()) {
    const {amqSongIds:amq=[],annSongIds:ann=[],annIds:anime=[]}=row.sourceIds||{};
    const id=resolve(amq,ann,[fileKey(row.audio)?.toLowerCase()],anime,row.title,row.artist);
    add(groups,inventory.root(inventory.quiz(quizzes.recordingIds[index])),QUIZ,id,row,amq,ann,anime);
  }
  const extras=[];
  let plusOnly=0;
  for (const entry of groups.values()) {
    if (entry.ids.size) {
      for (const id of entry.ids) covered.set(id,(covered.get(id)||0)|entry.flags);
    } else {
      if (entry.sources.has(PLUS)) plusOnly++;
      extras.push({...entry.details,sources:[QUIZ,SHEETS,PLUS].filter(source=>entry.sources.has(source))});
    }
  }
  const notUploaded=new Set(reference.notUploaded), dubOnly=new Set(reference.dubOnly);
  const songs=[], audio=[], pendingMetadata=new Map();
  for (const signed of reference.ids) {
    const id=Math.abs(signed),flags=covered.get(id);
    if (flags&MP3) continue;
    const [title='',artist='',category='',anime=[]]=reference.labels?.[id]||[];
    const reason=flags!==undefined?audioReason(flags):dubOnly.has(id)?'dub-only':
      notUploaded.has(id)?'no-upload':signed>0?'not-imported':'upload-unknown';
    const row={id,title,artist,category,eligible:signed>0,reason};
    pendingMetadata.set(id,{row,anime:new Set(anime)});
    (flags===undefined?songs:audio).push(row);
  }
  // Older bundled and mirrored references can recover placements from exact keys.
  if (!reference.animeNames) {
    for (const key in reference.exact) {
      let parts;
      for (const id of idsFor(reference.exact[key])) {
        const entry=pendingMetadata.get(id);
        if (!entry) continue;
        parts??=key.split('\t');
        const [ann,title,artist]=parts;
        entry.anime.add(Number(ann));
        entry.row.title||=title;
        entry.row.artist||=artist;
      }
    }
  }
  for(const [ann,ids] of Object.entries(reference.ann)) {
    const category=studio[ann]?.[1];
    if (!category) continue;
    for (const id of idsFor(ids)) {
      const entry=pendingMetadata.get(id);
      if (entry) entry.row.category||=category;
    }
  }
  for(const {row,anime} of pendingMetadata.values()) {
    const names=[...anime].map(ann=>namesFor(ann,reference));
    row.anime=unique(names.map(aliases=>aliases[0])).join(' · ');
    row.names=unique(names.flat());
  }
  const compare=(a,b)=>(a.title||'').localeCompare(b.title||'')||(a.artist||'').localeCompare(b.artist||'')||(a.id||0)-(b.id||0);
  for(const list of [songs,audio,extras])list.sort(compare);
  const counts={officialVersion:reference.version,missing:official.size-amqPlus.size,sheets:sheets.size,
    remaining:songs.length,eligible:songs.filter(song=>song.eligible).length,plusOnly,noPlayableAudio:audio.length,playOnly:extras.length};
  return {counts,songs,audio,extras};
}

const coverageKey='host-official-coverage-v2';
const schema=3, chunkSize=200;
const pageCache=new WeakMap();
const chunkKeys={songs:'host-missing-songs-',audio:'host-coverage-audio-',extras:'host-coverage-extra-'};
const chunkKey=(list,i)=>chunkKeys[list]+i;
const savedChunks=(saved,list)=>(list==='songs'?saved?.chunks:saved?.reportChunks?.[list])||0;

export function saveCoverage(core,key,{counts,songs,audio=[],extras=[]}) {
  core.db.tx(()=>{
    const previous=core.get(coverageKey), chunks={};
    for (const [list,rows] of Object.entries({songs,audio,extras})) {
      const total=Math.ceil(rows.length/chunkSize);
      for (let i=0;i<total;i++) core.set(chunkKey(list,i),rows.slice(i*chunkSize,(i+1)*chunkSize));
      const prior=savedChunks(previous,list);
      for (let i=total;i<prior;i++) core.db.run('DELETE FROM library_meta WHERE key=?',chunkKey(list,i));
      chunks[list]=total;
    }
    core.set(coverageKey,{key,chunks:chunks.songs,reportChunks:{audio:chunks.audio,extras:chunks.extras},counts,schema});
  });
  pageCache.set(core,{key,missing:[...songs,...audio],extras});
}
function readRows(core,saved,list) {
  const rows=[];
  const chunks=savedChunks(saved,list);
  for (let i=0;i<chunks;i++) rows.push(...core.get(chunkKey(list,i)));
  return rows;
}
function savedCoverage(core) {
  const saved=core.get(coverageKey);
  if (!saved) throw Error('Refresh Song Library to compare the official export first.');
  return saved;
}
export function missingSongList(core) {
  const saved=savedCoverage(core);
  return {version:saved.key,songs:readRows(core,saved,'songs')};
}
export function coverageSongPage(core,input) {
  const saved=savedCoverage(core);
  if (saved.schema!==schema) throw Error('Reopen Song Library to load the updated comparison.');
  const extras=input.list==='extras';
  let cached=pageCache.get(core);
  if (cached?.key!==saved.key) {
    cached={key:saved.key,missing:[...readRows(core,saved,'songs'),...readRows(core,saved,'audio')],extras:readRows(core,saved,'extras')};
    pageCache.set(core,cached);
  }
  const all=extras?cached.extras:cached.missing;
  const filters=['title','anime','artist','id','category',extras?'source':'reason'];
  const active=filters.map(field=>[field,normalize(input[field]).slice(0,150)]).filter(([,term])=>term);
  const matchers=new Map(active.map(([field,term])=>[field,titleSearchMatcher(term)]));
  const rows=all.filter(song=>active.every(([field,term])=>{
    if (field==='category') return normalize(song.category||'Unknown')===term;
    if (field==='reason') return song.reason===term;
    if (field==='source') return song.sources.some(value=>normalize(value)===term);
    if (field==='anime') return [song.anime,...(song.names||[])].some(matchers.get(field));
    if (field==='id') return [song.id,song.annId].some(value=>value!=null&&String(value)===term);
    return matchers.get(field)(song[field]);
  }));
  const pageSize=40, pages=Math.max(1,Math.ceil(rows.length/pageSize));
  const page=Math.min(pages,Math.max(1,Number.isSafeInteger(input.page)?input.page:1));
  const facets=input.facets===true?{
    categories:unique(all.map(row=>row.category||'Unknown')).sort(),
    statuses:unique(all.flatMap(row=>extras?row.sources:[row.reason])),
  }:undefined;
  return {version:saved.key,page,pages,total:rows.length,songs:rows.slice((page-1)*pageSize,page*pageSize),facets};
}

export async function libraryCoverage(play,source,readSnapshot) {
  const referenceKey=source.revision||source.version;
  const core=play.core, master=await play.sheetSource(), manifest=await core.active(), quizzes=play.quizzes;
  const key=JSON.stringify([referenceKey,manifest.version,master.version,play.quizVersion,OFFICIAL_AMQ_POOL]);
  if (play.comparing?.key === key) return play.comparing.result;
  const saved=core.get(coverageKey);
  if (saved?.schema===schema && saved.key===key) return {...saved.counts,listVersion:key};
  const result=(async()=>{
    const [ref,metadata]=await Promise.all([
      readOfficialReference(core,source,readSnapshot),
      play.studioInfo().catch(()=>null),
    ]);
    const batches=officialAmqShards(libraryShards(core,manifest,manifest.shards),ref);
    const report=await compareSongCoverage(ref,batches,master,quizzes,metadata?.songs);
    if (play.comparing?.key===key) saveCoverage(core,key,report);
    return {...report.counts,listVersion:key};
  })();
  play.comparing={key,result};
  try { return await result; }
  finally { if (play.comparing?.result===result) play.comparing=null; }
}
