export const answerKey = value => String(value ?? '').normalize('NFKD')
  .replace(/\p{M}/gu, '').toLowerCase().replace(/[’'`]/g,'').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Compare complete answers; tolerate punctuation/spacing, never partial names.
export const titleKey = value => answerKey(value).replace(/\s+/g,'')||String(value??'').normalize('NFKC').replace(/\s+/g,'');
export const titleMatches = (expected,value) => {
  const key=titleKey(value);return !!key&&expected.some(answer=>titleKey(answer)===key);
};
export const sortedArtistKey = value => answerKey(value).split(/\s+/).sort().join(' ');
// Full credited names keep long-vowel aliases scoped to the individual performer.
const artistAliases = [
  ['Nagi Yanagi', 'yanaginagi'],
  ['Yuu Kobayashi', 'Yu Kobayashi'],
  ['Yuu Serizawa', 'Yu Serizawa'],
  // AMQ recording IDs document matching credits in the independent song sources.
  ['Fuuka Izumi', 'Fuka Izumi'],                 // 76269
  ['Hiyori Kouno', 'Hiyori Kono'],              // 53490
  ['Kanae Itou', 'Kanae Ito'],                   // 19158
  ['Kanako Itou', 'Kanako Ito'],                 // 14840
  ['Kazuhiko Katou', 'Kazuhiko Kato'],           // 14583
  ['Kazuya Ichijou', 'Kazuya Ichijo'],           // 79251
  ['Rina Satou', 'Rina Satoh'],                  // 53981
  ['Ryoutarou Okiayu', 'Ryotaro Okiayu'],        // 17009
  ['Shinichiro Kawakami', 'Shinichirou Kawakami'], // 11607
  ['Takayuki Kondou', 'Takayuki Kondo'],         // 18781
  ['Yuka Keichou', 'Yuka Keicho'],               // 64314
  ['Yuka Masui', 'Yuuka Masui'],                 // 81885
  ['Yuuko Oono', 'Yuko Ono'],                    // 46104
  ['Yurika Endou', 'Yurika Endo'],               // 22392
];
const artistAliasKeys = new Map(artistAliases.map(([alias,credit])=>[sortedArtistKey(alias),sortedArtistKey(credit)]));
export const artistAliasLabels = [...new Set(artistAliases.flat())];
export const artistKey = value => {
  const key=sortedArtistKey(value);
  return artistAliasKeys.get(key)??key;
};

export function artistMatches(expected, submitted, rules = {}) {
  const expectedKey=artistKey(expected);
  const rule=rules[expectedKey]??rules[sortedArtistKey(expected)];
  const names=[expectedKey,...(rule?.names||[]).map(artistKey)];
  const isPerformer=part=>titleMatches(names,part);
  if(typeof submitted==='string'&&isPerformer(artistKey(submitted)))return true;
  const parts=[...new Set((Array.isArray(submitted)?submitted:String(submitted??'').split(',')).map(artistKey))];
  if(!parts.length||parts.includes(''))return false;
  const members=(rule?.members||[]).map(aliases=>aliases.map(artistKey));
  const covered=part=>members.some(aliases=>titleMatches(aliases,part));
  if(parts.some(isPerformer))return parts.every(part=>isPerformer(part)||covered(part));
  // Redundant member aliases can remain unmatched, but every submitted artist
  // must belong to the group and every member still needs a distinct answer.
  if(!members.length||parts.length<members.length||!parts.every(covered))return false;
  // One-to-one bipartite matching handles overlapping aliases without factorial work.
  const assigned=Array(parts.length).fill(-1);
  const visit=(member,seen)=>parts.some((part,j)=>{
    if(seen.has(j)||!titleMatches(members[member],part))return false;
    seen.add(j);
    if(assigned[j]===-1||visit(assigned[j],seen)){assigned[j]=member;return true;}
    return false;
  });
  return members.every((_,i)=>visit(i,new Set()));
}
