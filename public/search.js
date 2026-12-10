// Commas separate name parts rather than becoming required search punctuation.
// Compile once per search, including when filtering large catalogue pools.
export function searchTerms(query = "") {
  return [
    ...new Set(
      String(query ?? "")
        .slice(0, 100)
        .toLowerCase()
        .split(/[\s,]+/u)
        .filter(Boolean),
    ),
  ];
}
export function searchMatcher(query = "") {
  const terms = searchTerms(query);
  return (value) => {
    const text = (
      Array.isArray(value)
        ? value.filter(Boolean).join(" ")
        : String(value ?? "")
    ).toLowerCase();
    return terms.every((term) => text.includes(term));
  };
}
export const cardSearchText = (c) =>
  [c.name, c.series, c.series_romaji, c.series_english]
    .filter(Boolean)
    .join(" ");

export function cardMatcher(query, strict = false) {
  const title = String(query ?? "").trim().toLowerCase();
  if (strict && title) {
    return card => [card?.name, card?.series, card?.series_romaji, card?.series_english]
      .some(value => value?.trim().toLowerCase() === title);
  }
  const matches = searchMatcher(query);
  return (card, seller) => matches([cardSearchText(card || {}), seller]);
}

// Match through punctuation while keeping the original label for display and submission.
export const titleSearchKey=value=>String(value??'').normalize('NFKD')
  .replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
export function titleSearchMatcher(query,exact=false) {
  const needle=titleSearchKey(query);
  if(!needle){
    const raw=String(query??'').trim();
    return value=>!raw || (exact ? String(value??'')===raw : String(value??'').includes(raw));
  }
  return value=>{
    const key=titleSearchKey(value);
    return exact?key===needle:key.includes(needle);
  };
}
