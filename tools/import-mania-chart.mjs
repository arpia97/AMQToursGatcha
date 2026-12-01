// node tools/import-mania-chart.mjs "path/to/chart.osu" src/rhythm-charts/chart.json
import {readFileSync,writeFileSync} from 'node:fs';
const [source,destination] = process.argv.slice(2);
if (!source || !destination) throw Error('Provide an osu!mania file and an output JSON path.');
const sections = {};
let section;
for (const raw of readFileSync(source,'utf8').split(/\r?\n/)) {
  const line=raw.trim();
  if (line.startsWith('[')) section=sections[line.slice(1,-1)]=[];
  else if (section && line && !line.startsWith('//')) section.push(line);
}
const value=(s,key)=>sections[s]?.find(l=>l.startsWith(key+':'))?.slice(key.length+1).trim();
if (value('General','Mode')!=='3' || value('Difficulty','CircleSize')!=='4') throw Error('Expected a four-key osu!mania chart.');
const notes=sections.HitObjects.map(line=>{
  const [x,,start,type,,extra]=line.split(',');
  const lane=Math.min(3,Math.floor(Number(x)/128));
  if (!Number.isInteger(lane)||+x<0||+x>512||!Number.isInteger(+start)||+start<0) throw Error('Invalid note '+line);
  if (+type & 128) {
    const end=Number(extra.split(':')[0]);
    if (!Number.isInteger(end)||end<=+start) throw Error('Invalid hold '+line);
    return [lane,+start,end];
  }
  if (!(+type & 1)) throw Error('Unsupported object '+line);
  return [lane,+start];
}).sort((a,b)=>a[1]-b[1]);
if (!notes.length) throw Error('Empty chart');
writeFileSync(destination,JSON.stringify({title:value('Metadata','Title'),artist:value('Metadata','Artist'),creator:value('Metadata','Creator'),difficulty:value('Metadata','Version'),notes})+'\n');
