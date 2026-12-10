export const practicePageSize = 400;
export function practiceSlice(pool, version, {offset, single}, songAt){
  const rows = pool.slice(offset,offset+(single ? 1 : practicePageSize)).map(songAt);
  return {rows,version:String(version),more:!single && offset+practicePageSize<pool.length};
}
