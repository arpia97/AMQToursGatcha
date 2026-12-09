export const COMMUNITY_AUCTION_MS = 12 * 3600000;
export const USER_AUCTION_SNIPE_WINDOW_MS = 5 * 60000;
export const FLASH_SHOP_MS = 3 * 3600000;
export const FLASH_SONG_COUNT = 10;
export const FLASH_SONG_PRICE = 250;
export function flashDiscount(rand) {
  // Every whole percentage is possible. Higher percentages have fewer outcomes.
  let roll = rand((51 * 52) / 2);
  for (let discount = 0; discount <= 50; discount++) {
    roll -= 51 - discount;
    if (roll < 0) return discount;
  }
  return 50;
}
export const FLASH_WEIGHTS = Object.freeze({
  S: 30,
  SS: 30,
  SSS: 25,
  Ubers: 12,
  AG: 3,
});
export function minimumBid(auction) {
  return auction.bid
    ? Math.max(
        auction.bid + 1,
        Math.ceil((auction.bid * (auction.rolling || auction.seller ? 11 : 10)) / 10),
      )
    : auction.reserve || 1;
}
