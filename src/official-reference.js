import {coverageCategory,descriptionKeys} from './official-song-coverage.js';

export function buildOfficialReference(data) {
  if (!data.masterListId || !data.songMap || !data.animeMap || !data.artistMap || !data.groupMap)
    throw Error('Expected the full official AMQ master list.');
  const eligible=new Map(), uploaded=new Set(), nonDub=new Set();
  const ann={}, exact={}, loose={}, labels={}, animeNames={};
  function add(index,key,id) {
    if (!key) return;
    const prior=index[key];
    if (prior===undefined) index[key]=id;
    else if (prior!==id) index[key]=[...new Set([].concat(prior,id))];
  }
  for (const anime of Object.values(data.animeMap)) {
    const names=[...new Set([anime.mainNames?.JA,anime.mainNames?.EN].filter(Boolean))];
    if (anime.annId && names.length) animeNames[anime.annId]=names;
    for (const [kind,links] of Object.entries(anime.songLinks||{})) for (const link of links) {
      const id=Number(link.songId),song=data.songMap[id];
      if (!song) continue;
      if (!labels[id]) labels[id]=[song.name, (data.artistMap[song.songArtistId] || data.groupMap[song.songGroupId])?.name || '',
        coverageCategory(song.category),[]];
      if (anime.annId && !labels[id][3].includes(anime.annId)) labels[id][3].push(anime.annId);
      if (link.uploaded) uploaded.add(id);
      if (!link.dub) nonDub.add(id);
      const playable=Boolean(link.uploaded && !link.dub && ['OP','ED','INS'].includes(kind));
      eligible.set(id,playable || eligible.get(id) || false);
      add(ann,Number(link.annSongId),id);
      for (const artist of [data.artistMap[song.songArtistId],data.groupMap[song.songGroupId]]) {
        const [strictKey,looseKey]=descriptionKeys(anime.annId,song.name,artist?.name);
        add(exact,strictKey,id);
        add(loose,looseKey,id);
      }
    }
  }
  const version=data.masterListId;
  if (!eligible.size || !Object.keys(ann).length || !Object.keys(exact).length) throw Error('Official AMQ export has incomplete recording data.');
  const ids=[...eligible.keys()];
  return {version,ids:ids.map(id=>eligible.get(id)?id:-id),ann,exact,loose,labels,animeNames,
    notUploaded:ids.filter(id=>!uploaded.has(id)),dubOnly:ids.filter(id=>!nonDub.has(id))};
}
