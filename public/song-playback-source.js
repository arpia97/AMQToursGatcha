const mirrorSource = /^https:\/\/(eu|nae|naw)dist\.animemusicquiz\.com\/([\w-]+\.mp3)$/i;

export function hasMultipleSongTypes(song) {
  return !!song?.mergedAudio || (Array.isArray(song?.anime) && new Set(song.anime.flatMap(entry => entry?.types || [])).size > 1);
}

export function songPlaybackSource(song) {
  const audio = song?.audio;
  if (!audio || !hasMultipleSongTypes(song)) return audio;
  const match = mirrorSource.exec(audio);
  if (!match) return audio;
  const [, region, file] = match;
  const route = new URL('api/songbook-audio/' + file, import.meta.url);
  route.searchParams.set('region', region.toLowerCase());
  return route.href;
}
