import fs from 'node:fs/promises';
import {buildArtistLibrary} from '../src/play-artists.js';
const input=process.argv[2];
const master=input?JSON.parse(await fs.readFile(input,'utf8')):await (await fetch('https://animemusicquiz.com/libraryMasterList',{signal:AbortSignal.timeout(30000)})).json();
if(!master.masterListId||Object.keys(master.artistMap||{}).length<1000)throw Error('Invalid artist library; existing file kept.');
const result=buildArtistLibrary(master);
await fs.writeFile(new URL('../public/play-artists.json',import.meta.url),JSON.stringify(result)+'\n');
const names=[''],indices=new Map([['',0]]),songs={};
function credit(song,role){
  const name=master.artistMap[song[role+'ArtistId']]?.name||master.groupMap[song[role+'GroupId']]?.name||'';
  if(!indices.has(name)){indices.set(name,names.length);names.push(name);}
  return indices.get(name);
}
for(const [id,song] of Object.entries(master.songMap)){
  const composer=credit(song,'composer'),arranger=credit(song,'arranger');
  if(composer||arranger)songs[id]=[composer,arranger];
}
await fs.writeFile(new URL('../public/quiz-library/host-song-credits.json',import.meta.url),JSON.stringify({version:master.masterListId,names,songs})+'\n');
console.log(JSON.stringify({version:result.version,artists:result.names.length,songs:Object.keys(result.songs).length}));
