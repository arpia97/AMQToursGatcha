function preference(){
  try { return localStorage.getItem('amqtours-title-mode') === 'english' ? 'english' : 'romaji'; }
  catch { return 'romaji'; }
}
export function musicAnimeTitle(anime,mode=preference()){
  return anime?.[mode] || anime?.name || '';
}
export function musicSongTitle(song,mode=preference()){
  return (mode === 'english' ? song.titleEnglish : song.titleRomaji) || song.title || '';
}

// Only use explicitly labelled track translations. Anime aliases describe a different entity.
export function recordingTitles(row){
  const result={};
  for(const field of ['titleEnglish','titleRomaji']){
    if(typeof row[field]==='string'&&row[field].trim())result[field]=row[field].trim().slice(0,200);
  }
  return result;
}
