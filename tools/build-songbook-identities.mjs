import {readFile,writeFile} from 'node:fs/promises';
const read=async path=>JSON.parse(await readFile(new URL('../'+path,import.meta.url),'utf8'));
const master=await read('public/quiz-amq-master.json');
const sheets=await read('public/quiz-library/master-answers.json');
const identities=await read('src/song-anime-labels.json');
const byName=new Map();
for(const [name,mal] of Object.values(identities))if(mal){
  byName.set(name,byName.has(name)&&byName.get(name)!==mal?null:mal);
}
const groups=new Map(),owners=new Map();
for(const [id,anime] of Object.entries(master.animeMap)){
  const [name,linked]=identities[id]||[];
  for(const [type,links] of Object.entries(anime.songLinks||{}))for(const link of links){
    if(!link.annSongId||!link.songId||link.dub)continue;
    const group=groups.get(link.songId)||{aliases:new Set(),placements:new Map()};
    groups.set(link.songId,group);
    const ann='ann:'+link.annSongId;
    group.aliases.add(ann);
    const record=sheets.keys['n:'+link.annSongId],file=sheets.recordings?.[record]?.[4];
    if(file)group.aliases.add('audio:'+file);
    const mal=linked||byName.get(name);
    if(mal){
      const types=group.placements.get(mal)||new Set();
      types.add(type==='INS'?'IN':type);
      group.placements.set(mal,types);
    }
    for(const alias of [ann,...(file?['audio:'+file]:[])]){
      owners.set(alias,owners.has(alias)&&owners.get(alias)!==link.songId?null:link.songId);
    }
  }
}
const output={};
for(const [id,{aliases,placements}] of groups){
  if([...aliases].filter(a=>a.startsWith('ann:')).length<2)continue;
  output[id]=[[...aliases].filter(a=>owners.get(a)===id).sort(),[...placements].map(([mal,types])=>[mal,[...types]])];
}
await writeFile(new URL('../src/songbook-shared-recordings.json',import.meta.url),JSON.stringify(output)+'\n');
console.log('Verified shared AMQ recordings:',Object.keys(output).length);
