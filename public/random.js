const range32 = 2 ** 32;

function boundedIndex(length, nextWord) {
  if (!Number.isSafeInteger(length) || length < 1 || length > range32)
    throw new RangeError("Invalid random selection size.");
  if (length === 1) return 0;
  // Reject the incomplete final block so every index has exactly the same odds.
  const limit = range32 - (range32 % length);
  let word;
  do word = nextWord();
  while (word >= limit);
  return word % length;
}

export function randomIndex(length) {
  return boundedIndex(length, () => crypto.getRandomValues(new Uint32Array(1))[0]);
}

// Large shuffles and weighted draws get their entropy in batches.
export function createRandomSource() {
  const words = new Uint32Array(256);
  let cursor = words.length;
  function nextWord() {
    if (cursor === words.length) {
      crypto.getRandomValues(words);
      cursor = 0;
    }
    return words[cursor++];
  }
  return {
    index: length => boundedIndex(length, nextWord),
    unit: () => ((nextWord() >>> 5) * (2 ** 26) + (nextWord() >>> 6)) / (2 ** 53),
  };
}

export function shuffleRandom(values, index = randomIndex) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = index(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}
