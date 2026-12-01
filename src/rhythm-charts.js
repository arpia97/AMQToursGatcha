import easy from './rhythm-charts/fuyu-biyori-easy.json' with {type:'json'};
import hard from './rhythm-charts/fuyu-biyori-hard.json' with {type:'json'};

// Register finished maps here after running tools/import-mania-chart.mjs.
const songs = [{id:'fuyu-biyori',audio:'https://naedist.animemusicquiz.com/xtzsny.mp3',charts:[easy,hard]}];
export function rhythmLibrary() {
  return songs.map(({id,charts})=>({id,title:charts[0].title,artist:charts[0].artist,
    charts:charts.map(({difficulty,creator,notes})=>({difficulty,creator,count:notes.length}))}));
}
export function rhythmChart(id,difficulty) {
  const song=songs.find(s=>s.id===id);
  const chart=song?.charts.find(c=>c.difficulty===difficulty);
  return chart ? {...chart,audio:song.audio} : null;
}
