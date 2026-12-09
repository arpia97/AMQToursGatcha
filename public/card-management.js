import { searchMatcher, cardSearchText } from "./search.js";
const invalid = (message) => Object.assign(new Error(message), { status: 400 });
import {
  instantSalePrice,
  MAX_CARD_LEVEL,
  enhancementCost,
  enhancementMaterial,
} from "./card-values.js";
// The first spare becomes the new base. Only the remaining level-one spares are material.
export function enhancementTarget(item) {
  if (item.level < MAX_CARD_LEVEL) return {level:item.level, available:item.copies-1};
  if (item.level !== MAX_CARD_LEVEL) return null;
  const copies = item.enhancedCopies || [];
  const pending = copies.find(copy => copy.level < MAX_CARD_LEVEL);
  if (pending) return {copy:pending.id, level:pending.level, available:item.copies-1, number:copies.indexOf(pending)+2};
  if (item.copies>1) return {copy:'new', level:1, available:item.copies-2, number:copies.length+2};
  return null;
}
export const canUpgrade = item => {
  const target = enhancementTarget(item);
  return !!target && (target.available >= enhancementCost(target.level) || mergeMaterials(item,target).length>0);
};
export function mergeMaterials(item,target) {
  if(item.protected || !target)return [];
  return (item.enhancedCopies || []).flatMap((copy,index)=>{
    if(copy.id===target.copy)return [];
    const {loose,surplus}=enhancementMaterial(target.level,copy.level);
    return loose<=target.available ? [{...copy,number:index+2,loose,surplus}] : [];
  });
}
export function batchSaleQuote(inventory, cardBy, filters) {
  const {
    kind,
    rarity = "",
    role = "",
    query = "",
    mode = "extras",
    upgradable = false,
  } = filters;
  if (
    !["character", "seiyuu", "both"].includes(kind) ||
    !["extras", "all"].includes(mode)
  )
    throw invalid("Choose a card type and sale mode.");
  const matches = searchMatcher(query);
  const items = inventory
    .filter((i) => !i.protected && (!upgradable || canUpgrade(i)))
    .map((i) => ({ ...i, c: cardBy(i.card) }))
    .filter(
      ({ c }) =>
        c &&
        (kind === "both" || c.kind === kind) &&
        (!rarity || (c.rarity || "Pending") === rarity) &&
        (kind !== "character" || !role || c.role === role) &&
        matches(cardSearchText(c)),
    )
    .sort((a, b) => a.card.localeCompare(b.card))
    .flatMap((i) => {
      const enhanced = mode === 'all' ? i.enhancedCopies || [] : [];
      const count = mode === "extras" ? i.copies - 1 : i.copies + enhanced.length;
      if (!count) return [];
      return [
        {
          card: i.card,
          copies: i.copies,
          level: i.level,
          rarity: i.c.rarity || "Pending",
          count,
          ...(enhanced.length ? {enhancedCopies:enhanced.map(({id,level})=>({id,level}))} : {}),
          price: enhanced.reduce((sum,copy)=>sum+instantSalePrice(i.c,copy.level),0) +
            instantSalePrice(i.c, 1) * (i.copies - 1) +
            (mode === "all" ? instantSalePrice(i.c, i.level) : 0),
        },
      ];
    });
  const selected = items.slice(0, 200);
  return { items: selected, ...batchSaleTotals(selected), hasMore: items.length > 200 };
}

export function batchSaleTotals(items) {
  return {
    total: items.reduce((sum, item) => sum + item.price, 0),
    count: items.reduce((sum, item) => sum + item.count, 0),
  };
}

export function reviewedBatchSale(quote, expectedItems) {
  if (!Array.isArray(expectedItems) || !expectedItems.length || expectedItems.length > quote.items.length) return null;
  const selected = new Set(expectedItems.map(item => item?.card));
  const items = quote.items.filter(item => selected.has(item.card));
  if (JSON.stringify(items) !== JSON.stringify(expectedItems)) return null;
  return { items, ...batchSaleTotals(items) };
}
