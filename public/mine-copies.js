export const spareMineCopy = slot => `extra:${slot}`;
export const spareMineSlot = copy => {
  const slot = copy.startsWith('extra:') ? Number(copy.slice(6)) : 0;
  return Number.isSafeInteger(slot) && slot > 0 && spareMineCopy(slot) === copy ? slot : 0;
};

export function mineCopyConditions({ resting, shifts }) {
  const cards = new Map();
  for (const entry of [...resting, ...shifts]) {
    if (!cards.has(entry.card)) cards.set(entry.card, new Map());
    cards.get(entry.card).set(entry.copy ?? 'card', entry);
  }
  return cards;
}

// Fresh spares are equivalent until they work. Group contiguous ones so a
// large stack takes the same work to pick from as a small one.
export function mineCopyGroups(item, conditions = new Map(), perCopy = true) {
  const groups = [];
  const enhanced = perCopy ? item.enhancedCopies ?? [] : [];
  const owned = perCopy ? item.copies + enhanced.length : 1;
  const add = (copy, level, position, portrait, count = 1) => {
    const condition = conditions.get(copy);
    if (condition?.start == null) groups.push({
      card: item.card, copy, level, position, owned, count, portrait,
      efficiency: condition?.efficiency ?? 100, debt: condition?.debt ?? 0,
      status: condition?.status,
    });
  };
  add('card', item.level, 1, item.portrait);
  enhanced.forEach((copy, index) => add(copy.id, copy.level, index + 2, copy.portrait));
  if (!perCopy || item.copies <= 1) return groups;
  const spareSlots = [...conditions.keys()].map(spareMineSlot)
    .filter(slot => slot > 0 && slot < item.copies).sort((a, b) => a - b);
  const addSpares = (slot, count) => add(spareMineCopy(slot), 1, enhanced.length + slot + 1, undefined, count);
  let first = 1;
  for (const slot of spareSlots) {
    if (first < slot) addSpares(first, slot - first);
    addSpares(slot, 1);
    first = slot + 1;
  }
  if (first < item.copies) addSpares(first, item.copies - first);
  return groups;
}

export function mineCopyAt(group, offset) {
  if (!offset) return group;
  return { ...group, copy: spareMineCopy(spareMineSlot(group.copy) + offset), position: group.position + offset };
}

export function mineCopyDisplay(item, copy) {
  if (!item) return {};
  const enhanced = item.enhancedCopies ?? [];
  const slot = spareMineSlot(copy);
  const index = enhanced.findIndex(entry => entry.id === copy);
  const owned = item.copies + enhanced.length;
  if (copy === 'card') return { owned, position: 1, portrait: item.portrait };
  if (index !== -1) return { owned, position: index + 2, portrait: enhanced[index].portrait };
  if (slot && slot < item.copies) return { owned, position: enhanced.length + slot + 1 };
  return {};
}
