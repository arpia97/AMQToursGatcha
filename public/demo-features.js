import { sortMarketItems } from "./market-sort.js";
import { demoHeldCards, demoFavorites } from "./demo-ownership.js";
import { searchMatcher, cardMatcher } from "./search.js";
import { collectionView } from "./card-display.js";
import { demoAlchemy } from "./demo-alchemy.js";
import { pickemVoteSummary } from "./pickem-votes.js";
import { tourSummaries } from "./pickem-board.js";
import { pickemTeams } from "./tour-winner.js";
import {
  makeRaceField,
  quoteHorseCart,
  drawRaceOrder,
  horsePayout,
  RACE_COUNTDOWN,
  RACE_DURATION,
  RACE_MODEL,
} from "./horse-rules.js";
import {
  DAILY_CREDITS,
  PICKEM_WINNER_REWARD,
  MAX_PINNED_ANIME,
  MAX_SPOTLIGHTS,
  FREE_SPOTLIGHTS,
  MAX_WISHLIST,
} from "./site-defaults.js";
import { batchSaleQuote } from "./card-management.js";
import {
  GEM_CLICK_PRICE,
  gemCounts,
  gemValue,
  nextFacetChance,
} from "./gem-rules.js";
import { demoPachinko } from "./demo-pachinko.js";
import { fusionOutcomesPage } from "./fusion-outcomes.js";
import {
  instantSalePrice,
  SHOP_PRICES,
  SHOP_PRICE_REVISION,
} from "./card-values.js";
import { cardComparator, animeProgressComparator } from "./card-display.js";
import {
  dealMahjong,
  replaceMahjong,
  scoreMahjong,
  publicMahjong,
  MAHJONG_START,
  MAHJONG_DISCARD,
  exhaustMahjong,
  declareRiichi,
  MAHJONG_RIICHI,
  kanMahjong,
} from "./mahjong-rules.js";
// Browser-only examples. The shared economy never reads this state.
export function demoFeatures(d, path, b) {
  const s = d.s,
    me = s.me,
    now = Date.now();
  s.wishlist ||= [];
  s.friends ||= [];
  const friendship = id => ({added:s.friends.includes(id),mutual:false,followers:s.friends.includes(id)?1:0});
  if(path==='friend-set') {
    if(b.player===me.id || !s.ranks.some(p=>p.id===b.player) || typeof b.added!=='boolean')throw Error('Choose another player.');
    s.friends=s.friends.filter(id=>id!==b.player);if(b.added)s.friends.push(b.player);
    return {player:b.player,friendship:friendship(b.player)};
  }
  if(path.startsWith('friends?')) {
    const params=new URLSearchParams(path.split('?')[1]),view=params.get('view')||'added',page=Number(params.get('page')||1);
    const all=view==='added'?s.ranks.filter(p=>s.friends.includes(p.id)):[];
    return {view,page,rows:all.slice((page-1)*25,page*25).map(p=>({...p,friendship:friendship(p.id)})),hasMore:all.length>page*25,cards:d.cards};
  }
  if(path.startsWith('player-quiz?'))return {player:new URLSearchParams(path.split('?')[1]).get('id'),played:0,maxScores:0,averageScore:null,firstPlaces:0,averageTimeMs:null,timedQuizzes:0,firsts:[]};
  for(const item of s.inventory || [])if(item.for_trade===undefined)item.for_trade=0;
  if (me && me.showcase_slots === undefined)
    me.showcase_slots = FREE_SPOTLIGHTS;
  if (path === "play-history") return {matches:[], next:null};
  if (path === "sell-wishlist-counts") return {counts:Object.fromEntries(s.wishlist.map(id => [id,1]))};
  if (path === "sell-favorite-counts") return {counts:Object.fromEntries((s.cardFavorites || []).map(id => [id,1]))};
  if (path === "special-pack-seen") return { ok: true };
  if (path === "pack-result-sell") {
    const result = s.packResult;
    if (!result || result.opening !== b.opening) throw Error("This opening is no longer available.");
    const sold = {};
    let count = 0, price = 0;
    for (const card of result.cards) {
      if (card.autoSold && !s.packAutoSales?.[card.autoSoldId]?.cancelled) continue;
      sold[card.id] = (sold[card.id] || 0) + 1;
    }
    for (const id of Object.keys(sold)) {
      const item = s.inventory.find(i => i.card === id);
      const available = item && !item.protected ? item.copies - Math.max(result.baseline[id] || 0, Number(item.level > 1)) : 0;
      sold[id] = Math.max(0, Math.min(sold[id] - (result.sold[id] || 0), available));
      for (let i = 0; i < sold[id]; i++) take(id, item.copies > 1 ? "extra" : "card");
      result.sold[id] = (result.sold[id] || 0) + sold[id];
      price += sold[id] * instantSalePrice(d.cards.find(c => c.id === id), 1);
      count += sold[id];
    }
    if (!count) throw Error("No unprotected pack copies available.");
    d.wallet(price, "Pack result sale");
    return {sold,count,price,balance:me.balance,message:`Sold ${count} cards for ${price} credits.`};
  }
  if (path === "pack-autosell-cancel") {
    const sale = s.packAutoSales?.[b.sale];
    if (!sale) throw Error("This pack auto-sale is unavailable.");
    if (!sale.cancelled) {
      d.wallet(-sale.price, `Cancel pack auto-sell: ${sale.card}`);
      d.add(sale.card);
      sale.cancelled = true;
    }
    return { message: "Auto-sell cancelled. Card added to your collection.", sale: b.sale, card: sale.card, price: sale.price, balance: me.balance };
  }
  if (path === "wishlist-order" && !b)
    return {
      wishlist: [...s.wishlist],
      cards: d.cards.filter((c) => s.wishlist.includes(c.id)),
    };
  if (path === "collection-order" && !b)
    return {
      collection: s.inventory.map((i) => ({ ...i })),
      cards: d.cards.filter((c) => s.inventory.some((i) => i.card === c.id)),
    };
  if (path === "collection-order" && b) {
    const current = s.inventory.map((i) => i.card);
    if (JSON.stringify(current) !== JSON.stringify(b.expectedCards))
      throw Error("Your collection changed.");
    if (
      b.cards.length !== current.length ||
      new Set(b.cards).size !== current.length ||
      b.cards.some((id) => !current.includes(id))
    )
      throw Error("Arrange your current collection.");
    const byId = new Map(s.inventory.map((i) => [i.card, i]));
    s.inventory = b.cards.map((id, position) => ({
      ...byId.get(id),
      position,
    }));
    return {
      message: "Demo collection order saved.",
      inventory: s.inventory,
    };
  }
  if (path === "card-favorite") {
    if (!me || typeof b.favorite !== "boolean" || !d.cards.some(c => c.id === b.card)) throw Error("Choose a valid card.");
    if (b.favorite && ![...s.inventory, ...demoHeldCards(s)].some(row=>row.card===b.card && row.copies>0)) throw Error("You can only favorite a card you own.");
    s.cardFavorites = (s.cardFavorites || []).filter(id => id !== b.card);
    if (b.favorite) s.cardFavorites.push(b.card);
    return {card: b.card, favorite: b.favorite, message: b.favorite ? "Card favorited." : "Card removed from favorites."};
  }
  if (path === "unwish-all" || path === "unprotect-all") {
    if (!me || !b) throw Error("Sign in to manage your collection.");
    if (path === "unwish-all") {
      const count = s.wishlist.length;
      s.wishlist = [];
      return {count, message: `Removed ${count} ${count === 1 ? "card" : "cards"} from your wishlist.`};
    }
    const protectedCards = s.inventory.filter(item => item.protected);
    for (const item of protectedCards) item.protected = 0;
    const count = protectedCards.length;
    return {count, message: `Unprotected ${count} ${count === 1 ? "card" : "cards"}.`};
  }
  if (path === "wishlist") {
    if (!d.cards.some((c) => c.id === b.card) || typeof b.wanted !== "boolean")
      throw Error("Choose a catalogue card.");
    if (
      b.wanted &&
      !s.wishlist.includes(b.card) &&
      s.wishlist.length >= MAX_WISHLIST
    )
      throw Error(`Your wishlist can hold up to ${MAX_WISHLIST} cards.`);
    s.wishlist = s.wishlist.filter((id) => id !== b.card);
    if (b.wanted) s.wishlist.unshift(b.card);
    return { message: "Demo wishlist updated.", wishlist: s.wishlist };
  }
  if (path === "wishlist-order" && b) {
    if (JSON.stringify(s.wishlist) !== JSON.stringify(b.expectedCards))
      throw Error("Your wishlist changed.");
    if (
      b.cards.length !== s.wishlist.length ||
      new Set(b.cards).size !== s.wishlist.length ||
      b.cards.some((id) => !s.wishlist.includes(id))
    )
      throw Error("Arrange your current wishlist.");
    s.wishlist = [...b.cards];
    return { message: "Demo wishlist order saved." };
  }
  if (path.startsWith("card-counts?")) {
    const ids = JSON.parse(
      new URLSearchParams(path.split("?")[1]).get("cards"),
    );
    return {
      cards: d.cards
        .filter((c) => ids.includes(c.id))
        .map((c) => ({
          ...c,
          collectors: {
            owned: s.inventory.some((i) => i.card === c.id) ? 1 : 0,
            wanted: s.wishlist.includes(c.id) ? 1 : 0,
          },
        })),
    };
  }
  if (path.startsWith("card-collectors?")) {
    const params = new URLSearchParams(path.split("?")[1]),
      card = params.get("card"),
      view = params.get("view") || "owned";
    const friendsOnly=params.get("friends")==="1";
    const owners = !friendsOnly && s.inventory.some((i) => i.card === card) ? [me] : [];
    const wanted = !friendsOnly && s.wishlist.includes(card) ? [me] : [];
    return {
      card,
      rarity: d.cards.find((c) => c.id === card)?.rarity,
      view,
      page: 1,
      counts: { owned: owners.length, wanted: wanted.length },
      friendsOnly,
      rows: view === "wanted" ? wanted : owners,
      hasMore: false,
      cards: d.cards,
    };
  }
  if (path.startsWith("player-cards?")) {
    const params = new URLSearchParams(path.split("?")[1]),
      id = params.get("id"),
      view = params.get("view"),
      page = Number(params.get("page") || 1),
      wishlistOnly = params.get("wishlist") === "1",
      tradeableOnly = params.get("tradeable") === "1";
    const favoriteInventory = new Map();
    if (view === "favorites" && id === me.id) {
      const favorites = new Set(demoFavorites(s));
      for (const row of [...s.inventory, ...demoHeldCards(s)]) {
        if (!favorites.has(row.card)) continue;
        const saved = favoriteInventory.get(row.card);
        favoriteInventory.set(row.card, saved ? {...saved,level:Math.max(saved.level,row.level),copies:saved.copies+row.copies} : row);
      }
    }
    let rows =
      id === me.id && view === "wishlist"
        ? collectionView(s.wishlist.map((card, position) => ({ card, position, acquired_at: s.wishlist.length-position })),
            (cid) => d.cards.find((c) => c.id === cid),
            { kind: params.get("kind") || "both", sort: params.get("sort") || "custom", query:params.get("q")||"", strict:params.get("strict")==="1",rarity:params.get("rarity")||"",role:params.get("role")||"" })
            .map(({ c, acquired_at, position, ...row }) => row)
        : id === me.id && (view === "collection" || view === "favorites")
          ? collectionView(
              view === "favorites" ? [...favoriteInventory.values()] : s.inventory,
              (cid) => d.cards.find((c) => c.id === cid),
              {
                kind: params.get("kind") || "both",
                query: params.get("q") || "", strict: params.get("strict") === "1",
                rarity: params.get("rarity") || "",
                role: params.get("role") || "",
                sort: params.get("sort") || "custom",
              },
            ).map(({ c: _c, ...row }) => row)
          : [];
    const ownership = params.get("excludeOwned") === "1" ? "unowned" : params.get("ownership");
    if (view === "wishlist" && (ownership === "owned" || ownership === "unowned")) {
      const owned=new Set([...s.inventory, ...demoHeldCards(s)].filter(row=>row.copies>0).map(row=>row.card));
      rows = rows.filter(row => owned.has(row.card) === (ownership === "owned"));
    }
    if (params.get("favorites") === "1") {
      const favorites = new Set(s.cardFavorites || []);
      rows = rows.filter(row => favorites.has(row.card));
    }
    if (wishlistOnly) {
      const wishSet = new Set(s.wishlist || []);
      rows = rows.filter((r) => wishSet.has(r.card));
    }
    if (tradeableOnly) {
      rows = me.account_locked ? [] : rows.filter((r) => !!r.for_trade || !r.protected);
    }
    return {
      player: id,
      view,
      page,
      kind: params.get("kind") || "both",
      total: rows.length,
      rows: rows.slice((page - 1) * 24, page * 24),
      hasMore: rows.length > page * 24,
      cards: d.cards,
    };
  }
  if (path === "showcase-slots") {
    if (
      b.expectedSlots !== me.showcase_slots ||
      !Number.isSafeInteger(b.quantity) ||
      b.quantity < 1 ||
      b.quantity + me.showcase_slots > MAX_SPOTLIGHTS
    )
      throw Error("Review your showcase slots.");
    d.wallet(-100 * b.quantity, "Showcase slots");
    me.showcase_slots += b.quantity;
    return { message: "Demo showcase slots unlocked." };
  }
  s.betaRegistration = false;
  s.openRegistration = true;
  const newGame = demoPachinko(d, path, b);
  if (newGame !== undefined) return newGame;
  const racing = s.horseRace;
  if (racing?.status === "running" && now >= racing.endsAt) {
    const result = horsePayout(racing.tickets, racing.order, racing.field);
    if (result.payout) d.wallet(result.payout, "Horse racing: winning tickets");
    Object.assign(racing, result, {
      status: "complete",
      version: racing.version + 1,
    });
    const row = s.gambling.find(
      (r) => r.game === "horse-racing" && r.id === racing.id,
    );
    Object.assign(row, {
      payout: result.payout,
      net: result.payout - racing.stake,
    });
  }
  if (path === "horse-prepare") {
    if (racing && racing.status !== "complete")
      throw Error("Finish your current race first.");
    if (b.previousRace !== (racing?.id ?? null))
      throw Error("Your race changed. Refresh first.");
    s.horseRace = {
      id: (s.horseCounter = (s.horseCounter || 0) + 1),
      version: 0,
      model: RACE_MODEL,
      status: "betting",
      field: makeRaceField((n) => Math.floor(Math.random() * n)),
      stake: 0,
      tickets: [],
      createdAt: now,
    };
    return {
      message: "The runners are ready. Odds are locked for this field.",
    };
  }
  if (path === "horse-start") {
    if (
      !racing ||
      racing.status !== "betting" ||
      b.race !== racing.id ||
      b.version !== racing.version
    )
      throw Error("Betting has closed or the race changed.");
    const quote = quoteHorseCart(racing.field, b.tickets);
    if (me.balance < quote.stake) throw Error("Not enough credits.");
    d.wallet(-quote.stake, "Horse racing: tickets");
    Object.assign(racing, quote, {
      status: "running",
      version: 1,
      order: drawRaceOrder(racing.field, (n) => Math.floor(Math.random() * n)),
      animationSeed: Math.floor(Math.random() * 100000000),
      startsAt: now + RACE_COUNTDOWN,
      endsAt: now + RACE_COUNTDOWN + RACE_DURATION,
    });
    s.gambling ||= [];
    s.gambling.push({
      id: racing.id,
      game: "horse-racing",
      stake: quote.stake,
      payout: 0,
      net: -quote.stake,
    });
    return { message: "Tickets purchased. The gates are opening!" };
  }
  if (path === "gem-start" || path === "gem-facet") {
    let g = s.gem ? structuredClone(s.gem) : null;
    s.gambling ||= [];
    if (path === "gem-start") {
      if (g?.status === "active") throw Error("Finish the current gem first.");
      if (b.previousGame !== (g?.id ?? null)) throw Error("Your gem changed.");
      g = {
        id: (s.gemCounter = (s.gemCounter || 0) + 1),
        version: 0,
        good: [],
        bad: [],
        chance: 75,
        cost: 0,
        payout: 0,
        status: "active",
        last: null,
      };
      s.gambling.push({
        game: "faceting",
        id: g.id,
        stake: 0,
        payout: 0,
        net: 0,
      });
    } else {
      if (
        !g ||
        g.status !== "active" ||
        b.game !== g.id ||
        b.version !== g.version
      )
        throw Error("Your gem changed. Refresh before faceting.");
      if (!["good", "bad"].includes(b.row) || g[b.row].length >= 10)
        throw Error("Choose a row with an empty node.");
      d.wallet(-GEM_CLICK_PRICE, "Demo gem facet");
      const success = Math.random() * 100 < g.chance;
      g.last = { row: b.row, success, chance: g.chance };
      g[b.row].push(success);
      g.chance = nextFacetChance(g.chance, success);
      g.cost += GEM_CLICK_PRICE;
      g.version++;
      if (g.good.length === 10 && g.bad.length === 10) {
        const c = gemCounts(g);
        g.payout = gemValue(c.good, c.bad);
        g.status = "complete";
        if (g.payout) d.wallet(g.payout, "Demo gem payout");
      }
    }
    s.gem = g;
    Object.assign(
      s.gambling.find((r) => r.game === "faceting" && r.id === g.id),
      { stake: g.cost, payout: g.payout, net: g.payout - g.cost },
    );
    return {
      message:
        g.status === "complete"
          ? "Gem complete. " + g.payout + " demo credits paid."
          : "Demo gem saved.",
      gem: g,
    };
  }

  s.mahjong = publicMahjong(s._mahjong);
  if (path.startsWith("gambling-history")) {
    const params = new URLSearchParams(path.split("?")[1]);
    const page = Number(params.get("page") || 1);
    const game = params.get("game") || "";
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw Error("Choose a valid history page.");
    const gameMap = {
      mahjong: "mahjong",
      horse: "horse-racing",
      "horse-racing": "horse-racing",
      gem: "faceting",
      faceting: "faceting",
      roulette: "roulette",
      blackjack: "blackjack67",
      blackjack67: "blackjack67",
      climb: "climb",
    };
    const targetGame = gameMap[game] || (game === "all" ? "" : game);
    const rows = (s.gambling || [])
      .filter((r) => !targetGame || r.game === targetGame)
      .filter((r) => {
        const status = r.outcome?.status || r.status;
        return ["complete", "won", "ended", "exhausted", "archived"].includes(
          status,
        );
      })
      .map((r) => ({
        id: r.id,
        game: r.game,
        stake: r.stake,
        payout: r.payout,
        net: r.payout - r.stake,
        at: r.at || now,
        outcome: r.outcome || (typeof r === "object" ? r : null),
      }))
      .sort((a, b) => b.id - a.id);
    return {
      page,
      game: game || "all",
      items: rows.slice((page - 1) * 10, page * 10),
      hasMore: rows.length > page * 10,
    };
  }
  if (path.startsWith("mahjong-history")) {
    const page = Number(
      new URLSearchParams(path.split("?")[1]).get("page") || 1,
    );
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw Error("Choose a valid history page.");
    const rows = (s.gambling || [])
      .filter((r) => r.game === "mahjong" && r.status !== "archived")
      .map((r) => {
        const detail = s._mahjong?.id === r.id ? publicMahjong(s._mahjong) : r;
        return {
          ...detail,
          id: r.id,
          at: r.at || now,
          cost: r.stake,
          payout: r.payout,
          net: r.payout - r.stake,
          status: detail.status || (r.payout ? "won" : "ended"),
          hand: detail.hand || [],
          discards: Array.isArray(detail.discards) ? detail.discards : [],
          discardCount: Array.isArray(detail.discards)
            ? detail.discards.length
            : detail.discardCount || 0,
        };
      })
      .filter((r) => r.status !== "active")
      .sort((a, b) => b.id - a.id);
    return {
      page,
      items: rows.slice((page - 1) * 10, page * 10),
      hasMore: rows.length > page * 10,
    };
  }
  if (path.startsWith("mahjong-")) {
    let g = s._mahjong;
    if (path === "mahjong-start") {
      if (g?.status === "active")
        throw Error("Finish or end your current hand first.");
      if (b.previousGame !== (g?.id ?? null))
        throw Error("Your Mahjong hand changed.");
      d.wallet(-MAHJONG_START, "Demo Mahjong: start hand");
      g = dealMahjong((n) => Math.floor(Math.random() * n));
      g.id = s.mahjongCounter = (s.mahjongCounter || 0) + 1;
      s.gambling ||= [];
      s.gambling.push({
        at: now,
        id: g.id,
        game: "mahjong",
        stake: g.cost,
        payout: 0,
        net: -g.cost,
      });
    } else {
      if (
        !g ||
        g.status !== "active" ||
        g.id !== b.game ||
        g.version !== b.version
      )
        throw Error("Your Mahjong hand changed. Refresh before acting.");
      if (path === "mahjong-kan") {
        const next = kanMahjong(g, b.tile);
        if (!next)
          throw Error("This Kan is not legal or no replacement remains.");
        g = next;
        if (g.refund)
          d.wallet(g.refund, "Demo Mahjong: tenpai entry fee refund");
      } else if (path === "mahjong-discard" || path === "mahjong-riichi") {
        if (
          !Number.isInteger(b.index) ||
          b.index < 0 ||
          b.index >= g.hand.length ||
          !g.wall.length
        )
          throw Error("Choose a tile while replacements remain.");
        if (g.riichi && b.index !== g.hand.length - 1)
          throw Error(
            "After Riichi, only the newly drawn tile may be discarded.",
          );
        const declaring = path === "mahjong-riichi";
        const next = declaring
          ? declareRiichi(g, b.index)
          : replaceMahjong(g, b.index);
        if (!next)
          throw Error(
            "Choose a tenpai-preserving discard with at least four live tiles and no prior Riichi.",
          );
        d.wallet(
          -(MAHJONG_DISCARD + (declaring ? MAHJONG_RIICHI : 0)),
          "Demo Mahjong: " +
            (declaring ? "Riichi stake and discard/draw" : "discard and draw"),
        );
        g = next;
        if (g.refund)
          d.wallet(g.refund, "Demo Mahjong: tenpai entry fee refund");
      } else if (path === "mahjong-tsumo") {
        const score = scoreMahjong(g, { revealUra: true });
        if (!score) throw Error("This hand does not qualify for tsumo.");
        g.riichiReturned = g.riichi ? g.riichiStake || 0 : 0;
        d.wallet(score.payout + g.riichiReturned, "Demo Mahjong: tsumo");
        g.result = score;
        g.payout = score.payout + g.riichiReturned;
        g.status = "won";
        g.version++;
      } else if (path === "mahjong-end") {
        if (!g.wall.length) {
          exhaustMahjong(g);
          if (g.refund)
            d.wallet(g.refund, "Demo Mahjong: tenpai entry fee refund");
        } else g.status = "ended";
        g.version++;
      } else throw Error("Unknown Mahjong action.");
    }
    const prior = s.gambling
      .filter((r) => r.game === "mahjong")
      .sort((a, b) => b.id - a.id)
      .slice(50);
    for (const r of prior) {
      const { id, at, game, stake, payout, net } = r;
      Object.keys(r).forEach((k) => delete r[k]);
      Object.assign(r, {
        id,
        at,
        game,
        stake,
        payout,
        net,
        status: "archived",
      });
    }
    s._mahjong = g;
    s.mahjong = publicMahjong(g);
    const round = s.gambling.find((r) => r.game === "mahjong" && r.id === g.id);
    Object.assign(round, {
      ...publicMahjong(g),
      stake: g.cost,
      payout: g.payout,
      net: g.payout - g.cost,
    });
    return {
      message:
        g.status === "won"
          ? "Tsumo! " + g.payout.toLocaleString("en-US") + " demo credits won."
          : "Demo Mahjong hand saved.",
      mahjong: s.mahjong,
    };
  }
  if (!s.featureVersion) {
    s.featureVersion = 1;
    s.showcase = s.inventory.slice(0, 2).map((i) => i.card);
    s.gambling ||= [];
    s.market = [
      {
        id: 1,
        card: d.cards[2].id,
        kind: "character",
        seller: "demo-002",
        seller_name: "Lunar",
        level: 2,
        price: 350,
        status: "open",
      },
    ];
    s.shop = d.cards
      .filter((c) => c.kind === "character")
      .slice(0, 5)
      .concat(d.cards.filter((c) => c.kind === "seiyuu").slice(0, 5))
      .map((c, i) => ({
        id: i + 1,
        card: c.id,
        kind: c.kind,
        price: 400,
        ends: now + 4 * 86400000,
        buyer: null,
      }));
    s.auctions.push({
      id: 1001,
      card: d.cards[3].id,
      kind: "character",
      seller: "demo-002",
      seller_name: "Lunar",
      level: 3,
      reserve: 300,
      bid: 0,
      winner: null,
      starts: now,
      ends: now + 3 * 86400000,
      claimed: 0,
    });
    const p = s.pickems[0];
    if (p) {
      p.id = 3;
      s.pickems.push(
        {
          ...p,
          id: 2,
          title: "Saturday semifinal",
          ends: now - 3600000,
          prediction: null,
        },
        {
          ...p,
          id: 1,
          title: "Last week’s final",
          ends: now - 4 * 86400000,
          settled: 1,
          result_a: 2,
          result_b: 1,
          prediction: null,
        },
      );
    }
  }
  if (s.shopMixVersion !== 2) {
    const pool = [...d.cards];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    s.shop = pool.slice(0, 10).map((c, i) => ({
      id: i + 1,
      card: c.id,
      kind: c.kind,
      price: SHOP_PRICES[c.rarity || "Pending"],
      ends: now + 4 * 86400000,
      buyer: null,
    }));
    s.shopMixVersion = 2;
    s.settings.shop_price_revision = SHOP_PRICE_REVISION;
  }
  if ((s.settings.shop_price_revision || 0) < SHOP_PRICE_REVISION) {
    for (const slot of s.shop || [])
      if (!slot.buyer && slot.ends > now)
        slot.price = Math.max(1, Math.floor(slot.price / 2));
    s.settings.shop_price_revision = SHOP_PRICE_REVISION;
  }
  if (!s.premiumPriceRevision) {
    s.settings.premium_character_price = 1000;
    s.settings.premium_seiyuu_price = 1000;
    s.premiumPriceRevision = 1;
  }
  s.settings.premium_character_price ??= 1000;
  s.settings.special_character_price ??= 3000;
  s.settings.special_seiyuu_price ??= 3000;
  const starterReceived = s.starterAmount || (s.starterGranted ? 1000 : 0);
  if (starterReceived < 5000) {
    d.wallet(
      5000 - starterReceived,
      s.starterGranted ? "Starting credits adjustment" : "Starting credits",
      true,
    );
    s.starterGranted = true;
    s.starterAmount = 5000;
  }
  s.pinnedAnime ||= [];
  if (!s.tourWinnerDemo) {
    const teams = [
      "Opening Theory",
      "Ending Credits",
      "Encore",
      "Final Chorus",
    ];
    const id = Math.max(0, ...s.pickems.map((p) => p.id)) + 1;
    s.pickems.push({
      id,
      event_id: id,
      round: 1,
      mode: "tour",
      tour: "Demo tour winner",
      title: "Demo tour winner",
      teams: JSON.stringify(teams),
      team_a: teams[0],
      team_b: teams[1],
      ends: now + 3600000,
      winner_reward: PICKEM_WINNER_REWARD,
      score_reward: 0,
      settled: 0,
    });
    s.tourWinnerDemo = true;
  }
  if (
    path === "predict" &&
    s.pickems.find((p) => p.id === b.pickem)?.mode === "tour"
  ) {
    const p = s.pickems.find((p) => p.id === b.pickem);
    if (p.settled || now >= p.ends) throw Error("Predictions closed.");
    if (p.teams !== b.expectedTeams || !pickemTeams(p).includes(b.winner))
      throw Error("Choose a team from this tour.");
    p.prediction = b.winner;
    return { message: "Demo tour winner saved." };
  }
  if (path === "auction-notice") {
    const a = s.auctions.find(
      (a) => a.id === b.auction && a.winner === me.id && a.ends <= now,
    );
    if (!a) throw Error("Auction win unavailable.");
    a.notified = 1;
    return { message: "Auction win notification seen." };
  }
  if (path === "state") {
    delete s.loginReward;
    s.auctionWins = s.auctions.filter(
      (a) => a.winner === me.id && a.ends <= now && !a.claimed && !a.notified,
    );
    s.myListings = [
      ...s.market
        .filter((l) => l.seller === me.id && l.status === "open")
        .map((l) => ({ ...l, venue: "shop" })),
      ...s.auctions
        .filter((a) => a.seller === me.id && !a.closed && a.ends > now)
        .map((a) => ({ ...a, venue: "auction" })),
    ];
  }
  if (["daily", "daily-pack"].includes(path)) {
    const day = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
    if (path === "daily-pack") {
      if (!["character", "seiyuu"].includes(b.kind))
        throw Error("Choose a character or seiyuu daily pack.");
      if (me.daily_pack === day) throw Error("Already claimed today.");
      const pool = d.cards.filter((c) => c.kind === b.kind);
      if (!pool.length) throw Error("This daily pack has no cards yet.");
      const cards = Array.from(
        { length: 5 },
        () => pool[Math.floor(Math.random() * pool.length)],
      );
      const outcome = d.grantPackPulls(cards, "Daily pack");
      me.daily_pack = day;
      return {
        ...outcome,
        message: "Daily pack claimed.",
        credits: 0,
        kind: b.kind,
      };
    }
    if (me.daily === day) throw Error("Already claimed today.");
    d.wallet(DAILY_CREDITS, "Daily login", true);
    me.daily = day;
    return {
      message: `${DAILY_CREDITS} daily credits added.`,
      credits: DAILY_CREDITS,
      cards: [],
    };
  }
  function animeGroups(owner = me.id) {
    const inv = owner === me.id ? s.inventory : [{ card: d.cards[2].id }],
      ids = new Set(inv.map((i) => i.card)),
      groups = new Map();
    if (owner === me.id) for (const l of s.myListings || []) ids.add(l.card);
    for (const c of d.cards.filter((c) => c.kind === "character")) {
      const title = c.series_romaji || c.series,
        key = title.trim().toLowerCase();
      if (!groups.has(key))
        groups.set(key, {
          series_key: key,
          series_romaji: title,
          series_english: c.series_english || "",
          owned: 0,
          total: 0,
        });
      const g = groups.get(key);
      g.total++;
      if (ids.has(c.id)) g.owned++;
    }
    return [...groups.values()];
  }
  if (path === "pin-anime") {
    if (b.pinned) {
      if (s.pinnedAnime.length >= MAX_PINNED_ANIME)
        throw Error("Pin up to 20 anime.");
      if (!s.pinnedAnime.includes(b.series)) s.pinnedAnime.push(b.series);
    } else s.pinnedAnime = s.pinnedAnime.filter((k) => k !== b.series);
    return { message: b.pinned ? "Anime pinned." : "Anime unpinned." };
  }
  if (path === "pinned-anime-order") {
    if (!Array.isArray(b.order)) throw Error("Invalid order.");
    s.pinnedAnime = [...b.order];
    const groups = animeGroups();
    return {
      message: "Pinned anime order saved.",
      pinned: (s.pinnedAnime || [])
        .map((key) => groups.find((g) => g.series_key === key))
        .filter(Boolean),
    };
  }
  if (path.startsWith("anime-progress-details?")) {
    const params=new URLSearchParams(path.split("?")[1]), owner=params.get("player")||me.id;
    const key=params.get("series"), summary=animeGroups(owner).find(row=>row.series_key===key);
    if(!summary || (owner!==me.id && (s.players||[]).find(p=>p.id===owner)?.private_collection))throw Error("Collection unavailable.");
    const holdings=owner===me.id?[...s.inventory,...demoHeldCards(s)]:[{card:d.cards[2].id,level:1}];
    const levels=new Map();
    for(const item of holdings)levels.set(item.card,Math.max(levels.get(item.card)||1,item.level||1));
    const characters=d.cards.filter(c=>c.kind==='character' && (c.series_romaji||c.series).trim().toLowerCase()===key && levels.has(c.id))
      .map(c=>({name:c.name,level:levels.get(c.id)}));
    return {characters,characterTotal:summary.total,songs:[],songTotal:0};
  }
  if (path.startsWith("anime-search?")) {
    const matches = searchMatcher(
      new URLSearchParams(path.split("?")[1]).get("q"),
    );
    return {
      series: animeGroups().filter((g) =>
        matches([g.series_romaji, g.series_english]),
      ),
    };
  }
  if (path.startsWith("anime-collection?")) {
    const groups = animeGroups();
    return {
      series: groups
        .filter((g) => g.owned)
        .sort(
          (a, b) =>
            Number(s.pinnedAnime.includes(b.series_key)) -
              Number(s.pinnedAnime.includes(a.series_key)) ||
            animeProgressComparator(a, b),
        ),
      pinned: (s.pinnedAnime || [])
        .map((key) => groups.find((g) => g.series_key === key))
        .filter(Boolean),
      page: 1,
      hasMore: false,
      indexing: false,
    };
  }

  s.settings.premium_seiyuu_price ??= 1000;
  s.activePickem =
    s.pickems
      .filter((p) => !p.settled && p.ends > now)
      .sort((a, b) => b.id - a.id)[0] || null;
  function add(card, level = 1) {
    const current = s.inventory.find(item=>item.card===card);
    if (current && level>1 && current.level>=level) {
      (current.enhancedCopies ||= []).push({id:'copy:'+crypto.randomUUID(),level});
      return;
    }
    d.add(card);
    const i = s.inventory.find((i) => i.card === card);
    i.level = Math.max(i.level, level);
  }
  function take(id, variant) {
    const i = s.inventory.find((i) => i.card === id);
    if (!i) throw Error("You do not own that card.");
    if (i.protected) throw Error("This card is protected. Unprotect it first.");
    if (variant === 'card' && b?.expectedCompanion && !i.enhancedCopies?.some(copy=>copy.id===b.expectedCompanion))
      throw Error("This copy is no longer in your collection. Refresh and choose again.");
    if (variant?.startsWith('copy:')) {
      const index = i.enhancedCopies?.findIndex(copy=>copy.id===variant) ?? -1;
      if(index<0) throw Error('That copy is unavailable.');
      return i.enhancedCopies.splice(index,1)[0].level;
    }
    if (variant === 'card' && i.enhancedCopies?.length) {
      const removed = i.level;
      i.level = i.enhancedCopies.shift().level;
      return removed;
    }
    if (variant === "extra" && i.copies < 2)
      throw Error("No extra copy is available.");
    const level = variant === "extra" ? 1 : i.level;
    i.copies--;
    if (variant === "card") i.level = 1;
    if (!i.copies) {
      s.inventory = s.inventory.filter((x) => x !== i);
      s.showcase = s.showcase.filter((c) => c !== id);
      if (me.avatar_card === id) me.avatar_card = null;
    }
    return level;
  }
  const alchemy = demoAlchemy(d, path, b, { take, add });
  if (alchemy !== undefined) return alchemy;
  function completion(inv, owner) {
    const ids = new Set(inv.map((i) => i.card));
    if (owner === me.id) {
      for (const l of s.market.filter(
        (l) => l.status === "open" && l.seller === owner,
      ))
        ids.add(l.card);
      for (const a of s.auctions.filter(
        (a) => a.seller === owner && a.ends > now && !a.closed,
      ))
        ids.add(a.card);
    }
    for (const l of s.trades || [])
      if (l.seller === owner && l.status === "open") ids.add(l.card);
    for (const o of s.tradeOffers || [])
      if (o.proposer === owner && o.status === "open")
        for (const c of o.cards || [o]) ids.add(c.card);
    return Object.fromEntries(
      ["character", "seiyuu"].map((kind) => {
        const total = d.cards.filter((c) => c.kind === kind).length,
          owned = [...ids].filter(
            (id) => d.cards.find((c) => c.id === id)?.kind === kind,
          ).length;
        return [kind, { owned, total, percent: (owned * 100) / total }];
      }),
    );
  }
  s.trades ||= [];
  s.tradeOffers ||= [];
  if (path.startsWith("trades?")) {
    const q = new URLSearchParams(path.split("?")[1]),
      view = q.get("view") || "browse",
      query = (q.get("q") || "").trim().slice(0, 100),
      matches = cardMatcher(query, q.get("strict") === "1"),
      hideCompleted = q.get("hide_completed") === "1",
      favorites = q.get("favorites") === "1" ? new Set(s.cardFavorites || []) : null,
      page = Math.max(1, Number(q.get("page") || 1));
    const all = s.trades
      .filter(l=>q.get("friends")!=="1"||s.friends.includes(l.seller))
      .filter((l) => q.get("wishlist") !== "1" || s.wishlist.includes(l.card))
      .filter(l => !favorites || favorites.has(l.card))
      .filter((l) =>
        view === "listings"
          ? l.seller === me.id && (!hideCompleted || l.status === "open")
          : view === "offers"
            ? s.tradeOffers.some(
                (o) =>
                  o.listing === l.id &&
                  o.proposer === me.id &&
                  (!hideCompleted ||
                    (o.status === "open" && l.status === "open")),
              )
            : l.status === "open",
      )
      .filter((l) =>
        matches(
          d.cards.find((c) => c.id === l.card),
          l.seller_name || l.seller,
        ),
      )
      ;
    const sorted=sortMarketItems(all,new Map(d.cards.map(c=>[c.id,c])),q.get("sort")||"newest");
    return {
      items: sorted.slice((page - 1) * 12, page * 12).map((l) => ({
        ...l,
        offer_count: s.tradeOffers.filter(
          (o) => o.listing === l.id && o.status === "open",
        ).length,
        offers: s.tradeOffers.filter(
          (o) =>
            o.listing === l.id &&
            (l.seller === me.id
              ? ["open", "accepted"].includes(o.status)
              : o.proposer === me.id),
        ),
      })),
      cards: d.cards,
      query,
      page,
      hasMore: all.length > page * 12,
    };
  }
  if (path === "trade-list" || path === "trade-offer") {
    const l =
      path === "trade-offer"
        ? s.trades.find((l) => l.id === b.listing && l.status === "open")
        : null;
    if (path === "trade-offer" && (!l || l.seller === me.id))
      throw Error("Trade unavailable.");
    if (
      l &&
      s.tradeOffers.some(
        (o) =>
          o.listing === l.id && o.proposer === me.id && o.status === "open",
      )
    )
      throw Error("Withdraw your current offer first.");
    const rows = l ? (b.cards === undefined ? [b] : b.cards) : [b];
    if (!Array.isArray(rows) || !rows.length || rows.length > 10)
      throw Error("Offer between 1 and 10 card copies.");
    for (const c of rows) {
      const i = s.inventory.find((i) => i.card === c.card),
        same = rows.filter((x) => x.card === c.card);
      const listedCopy = !l && i?.enhancedCopies?.find(copy=>copy.id === c.variant);
      if (
        !i ||
        i.protected ||
        (!listedCopy && !["extra", "card"].includes(c.variant)) ||
        same.length > i.copies ||
        same.filter((x) => x.variant === "card").length > 1 ||
        same.filter((x) => x.variant === "extra").length > i.copies - 1
      )
        throw Error("Not enough unprotected copies.");
      if (c.expectedLevel !== (c.variant === "extra" ? 1 : listedCopy?.level ?? i.level))
        throw Error("The selected card changed.");
    }
    const credits =
      l && b.credits !== undefined && b.credits !== null && b.credits !== ""
        ? Math.max(0, Math.floor(Number(b.credits)))
        : 0;
    if (credits > 0) {
      if ((s.balance || 0) < credits) throw Error("Not enough available credits.");
      s.balance -= credits;
    }
    const held = new Array(rows.length);
    for (const variant of (l ? ["extra", "card"] : [b.variant]))
      rows.forEach((c, index) => {
        if (c.variant === variant)
          held[index] = { card: c.card, level: take(c.card, c.variant) };
      });
    const row = {
      id: Date.now(),
      ...held[0],
      ...(l ? { cards: held } : {}),
      status: "open",
    };
    if (l)
      s.tradeOffers.push({
        ...row,
        listing: l.id,
        proposer: me.id,
        proposer_name: me.name,
        credits,
      });
    else s.trades.push({ ...row, seller: me.id, seller_name: me.name });
    return { message: l ? "Demo offer sent." : "Demo card listed for trade." };
  }
  if (path.startsWith("trade-") && path !== "trade-card") {
    const o = s.tradeOffers.find(
        (o) => o.id === b.offer && o.status === "open",
      ),
      l = s.trades.find(
        (l) => l.id === (o?.listing || b.listing) && l.status === "open",
      );
    if (!l) throw Error("Trade unavailable.");
    if (path === "trade-withdraw" && o?.proposer === me.id) {
      for (const c of o.cards || [o]) add(c.card, c.level);
      if (o.credits) s.balance = (s.balance || 0) + o.credits;
      o.status = "withdrawn";
    } else if (l.seller === me.id && path === "trade-cancel") {
      add(l.card, l.level);
      l.status = "cancelled";
      for (const other of s.tradeOffers.filter(
        (o) => o.listing === l.id && o.status === "open",
      )) {
        if (other.proposer === me.id) {
          for (const c of other.cards || [other]) add(c.card, c.level);
          if (other.credits) s.balance = (s.balance || 0) + other.credits;
        }
        other.status = "returned";
      }
    } else if (l.seller === me.id && o && path === "trade-accept") {
      for (const c of o.cards || [o]) add(c.card, c.level);
      if (o.credits && l.seller === me.id) s.balance = (s.balance || 0) + o.credits;
      o.status = "accepted";
      l.status = "completed";
      l.accepted_offer = o.id;
      for (const other of s.tradeOffers.filter(
        (o) => o.listing === l.id && o.status === "open",
      )) {
        if (other.proposer === me.id) {
          for (const c of other.cards || [other]) add(c.card, c.level);
          if (other.credits) s.balance = (s.balance || 0) + other.credits;
        }
        other.status = "returned";
      }
    } else if (l.seller === me.id && o && path === "trade-decline") {
      if (o.credits && o.proposer === me.id) s.balance = (s.balance || 0) + o.credits;
      o.status = "declined";
    } else throw Error("Trade unavailable.");
    return { message: "Demo trade updated." };
  }
  if (path.startsWith("rankings?")) {
    const p = new URLSearchParams(path.split("?")[1]),
      metric = p.get("metric") || "earned";
    const net = s.gambling.reduce((n, g) => n + g.payout - g.stake, 0),
      gambling = metric.startsWith("gambling_");
    const rows = s.ranks
      .filter(row=>p.get("friends")!=="1"||row.id===me.id||s.friends.includes(row.id))
      .map((p) => {
        const own = p.id === me.id;
        return {
          ...p,
          value:
            metric === "earned"
              ? own
                ? me.earned
                : p.earned
              : metric === "balance"
                ? own
                  ? me.balance
                  : Math.floor(p.earned / 3)
                : own
                  ? net
                  : 0,
        };
      })
      .filter((p) =>
        gambling
          ? p.id === me.id && s.gambling.some((r) => r.stake > 0)
          : p.value > 0,
      )
      .sort((a, b) =>
        metric === "gambling_lost" ? a.value - b.value : b.value - a.value,
      );
    return {
      rows: rows.map((p) => ({
        ...p,
        rank: rows.findIndex((x) => x.value === p.value) + 1,
      })),
      page: 1,
      hasMore: false,
    };
  }
  if (path.startsWith("pickem-tours?"))
    return {
      tours: tourSummaries(s.pickems, Date.now()).map((t) => {
        const p = s.pickems.find((p) => (p.event_id || -p.id) === t.key);
        return {
          ...t,
          ...(t.format === "winner" ? { voters: p?.prediction ? 1 : 0 } : {}),
        };
      }),
      page: 1,
      hasMore: false,
    };
  if (path.startsWith("pickem-tour?")) {
    const params = new URLSearchParams(path.split("?")[1]);
    const key = Number(params.get("key"));
    const matches = s.pickems
      .filter((p) => params.has("id") ? p.id === Number(params.get("id")) : (p.event_id || -p.id) === key)
      .sort((a, b) => (a.round || 1) - (b.round || 1) || a.id - b.id);
    if (!matches.length) throw Object.assign(Error("Pick’em not found."), { status: 404 });
    return {
      key: matches[0].event_id || -matches[0].id,
      name: matches[0].tour,
      matches: matches.map((p) => ({
        ...p,
        voteSummary: pickemVoteSummary(
          p,
          p.prediction ? [{ winner: p.prediction, votes: 1 }] : [],
        ),
      })),
      byes: [],
    };
  }
  if (path.startsWith("pickems?"))
    return {
      pickems: [...s.pickems].sort((a, b) => b.id - a.id),
      page: 1,
      hasMore: false,
    };
  if (path.startsWith("market?")) {
    const p = new URLSearchParams(path.split("?")[1]),
      kind = p.get("kind"),
      auction = p.get("venue") === "auction",
      favorites = p.get("favorites") === "1" ? new Set(s.cardFavorites || []) : null;
    const rows = (
      auction
        ? s.auctions.filter((a) => a.seller && !a.closed && a.ends > now)
        : s.market.filter((l) => l.status === "open")
    )
      .filter((x) => kind === "both" || x.kind === kind)
      .filter(x=>!p.get("rarity") || (d.cards.find(c=>c.id===x.card)?.rarity || "Pending")===p.get("rarity"))
      .filter(x=>p.get("friends")!=="1"||s.friends.includes(x.seller))
      .map((x) => ({
        ...x,
        is_wishlisted: (s.wishlist || []).includes(x.card),
      }))
      .filter((x) => p.get("wishlist") !== "1" || x.is_wishlisted)
      .filter((x) => !favorites || favorites.has(x.card))
      .filter((x) =>
        cardMatcher(p.get("q"), p.get("strict") === "1")(
          d.cards.find((c) => c.id === x.card),
          x.seller_name || s.ranks.find((p) => p.id === x.seller)?.name,
        ),
      );
    const sorted = sortMarketItems(
        rows,
        new Map(d.cards.map((c) => [c.id, c])),
        p.get("sort") || "newest",
      ),
      page = Number(p.get("page") || 1);
    return {
      items: sorted.slice((page - 1) * 40, page * 40),
      cards: d.cards,
      page,
      hasMore: sorted.length > page * 40,
    };
  }
  if (path.startsWith("fusion-outcomes?")) {
    const p = new URLSearchParams(path.split("?")[1]);
    return fusionOutcomesPage(d.cards, {
      rarity: p.get("rarity"),
      kind: p.get("kind") || "mixed",
      query: p.get("q") || "",
      page: Number(p.get("page") || 1),
    });
  }
  if (path.startsWith("catalog?")) {
    const p = new URLSearchParams(path.split("?")[1]),
      matches = cardMatcher(p.get("q"), p.get("strict") === "1"),
      kind = p.get("kind"),
      role = p.get("role"),
      grade = p.get("rarity"),
      favorites = p.get("favorites") === "1" ? new Set(s.cardFavorites || []) : null;
    const all = d.cards.filter(
        (c) =>
          (!favorites || favorites.has(c.id)) &&
          (kind === "both" || c.kind === kind) &&
          (!role || c.role === role) &&
          (!grade || (c.rarity || "Pending") === grade) &&
          matches(c),
      ),
      page = Number(p.get("page") || 1);
    all.sort(cardComparator(p.get("sort") || "name"));
    return {
      cards: all.slice((page - 1) * 40, page * 40).map((c) => ({
        ...c,
        collectors: {
          wanted: s.wishlist.includes(c.id) ? 1 : 0,
          owned: s.inventory.some((i) => i.card === c.id) ? 1 : 0,
        },
      })),
      page,
      total: all.length,
      hasMore: all.length > page * 40,
    };
  }
  if (path.startsWith("player?")) {
    const id = new URLSearchParams(path.split("?")[1]).get("id"),
      p = id === me.id ? me : s.ranks.find((p) => p.id === id);
    if (!p) throw Error("Player not found.");
    const mine = id === me.id,
      inventory = mine
        ? s.inventory
        : [
            { card: d.cards[2].id, copies: 1, level: 6 },
            { card: d.cards[11].id, copies: 1, level: 10 },
          ];
    return {
      ...p,
      friendship: friendship(id),
      balance: mine ? me.balance : 7400,
      ...s.history[id],
      avatar_card: mine ? me.avatar_card : d.cards[2].id,
      avatar_crop: mine ? me.avatar_crop : null,
      stats: {
        participation: 24,
        counting: 7,
        reporting: 12,
        pickems: { total: 20, correct: 14 },
      },
      inventory,
      wishlist: mine ? s.wishlist : [],
      cards: d.cards,
      showcase: mine
        ? s.showcase
            .map((card) => inventory.find((i) => i.card === card))
            .filter(Boolean)
        : inventory,
      completion: completion(inventory, id),
      pinnedAnime: animeGroups(id).filter((g) =>
        mine ? s.pinnedAnime.includes(g.series_key) : false,
      ),
    };
  }
  if (path === "fusion")
    throw Error("Card Fusion has been replaced by Card Alchemy.");
  if (path === "protect-card") {
    const item = s.inventory.find((i) => i.card === b.card);
    if (!item || typeof b.protected !== "boolean")
      throw Error("Choose an owned card.");
    item.protected = b.protected ? 1 : 0;
    return {
      message: item.protected ? "Card protected." : "Card unprotected.",
    };
  }
  if (path === "trade-card") {
    const item = s.inventory.find((i) => i.card === b.card);
    const forTrade = typeof b.forTrade === "boolean" ? b.forTrade : b.for_trade;
    if (!item || typeof forTrade !== "boolean")
      throw Error("Choose an owned card.");
    item.for_trade = forTrade ? 1 : 0;
    return {
      message: item.for_trade
        ? "Card marked for trade. Other players can see you are willing to trade or sell this card."
        : "Card trade marker removed.",
    };
  }
  if (path === "sell-batch") {
    const quote = batchSaleQuote(
      s.inventory,
      (id) => d.cards.find((c) => c.id === id),
      b.filters,
    );
    if (
      !quote.items.length ||
      JSON.stringify(quote.items) !== JSON.stringify(b.expectedItems)
    )
      throw Error(
        "The matching cards or sale values changed. Review the batch again.",
      );
    for (const sold of quote.items) {
      const item = s.inventory.find((i) => i.card === sold.card);
      if (b.filters.mode === "extras") item.copies = 1;
      else {
        s.inventory = s.inventory.filter((i) => i !== item);
        s.showcase = (s.showcase || []).filter((c) => c !== sold.card);
        if (me.avatar_card === sold.card) me.avatar_card = null;
      }
    }
    d.wallet(quote.total, "Batch card sale");
    return {
      message:
        "Sold " + quote.count + " copies for " + quote.total + " credits.",
      price: quote.total,
      count: quote.count,
    };
  }
  if (path === "sell-instant") {
    const c = d.cards.find((c) => c.id === b.card),
      item = s.inventory.find((i) => i.card === b.card);
    if (!c || !item) throw Error("You do not own that card.");
    const level = b.variant === "extra" ? 1 : b.variant === "card" ? item.level : item.enhancedCopies?.find(copy=>copy.id===b.variant)?.level,
      price = instantSalePrice(c, level);
    if (
      price !== b.expectedPrice ||
      level !== b.expectedLevel ||
      (c.rarity || "Pending") !== b.expectedRarity
    )
      throw Error("Sale quote changed. Review the price again.");
    take(b.card, b.variant);
    d.wallet(price, "Instant card sale: " + c.name);
    return { message: "Card sold for " + price + " credits.", price };
  }
  if (path === "showcase") {
    if (
      b.expectedCards !== undefined &&
      JSON.stringify(s.showcase || []) !== JSON.stringify(b.expectedCards)
    )
      throw Error(
        "Your showcase changed. Close this window and refresh your profile before arranging it again.",
      );
    if (
      b.cards.length > Math.min(MAX_SPOTLIGHTS, me.showcase_slots) ||
      b.cards.some((id) => !s.inventory.some((i) => i.card === id))
    )
      throw Error("Choose up to 20 owned cards.");
    s.showcase = [...b.cards];
    return { message: "Demo showcase updated." };
  }
  if (path === "list-card") {
    if (!Number.isSafeInteger(b.price) || b.price < 1)
      throw Error("Choose a positive price.");
    const c = d.cards.find((c) => c.id === b.card),
      level = take(b.card, b.variant);
    const row = {
      id: Date.now(),
      card: b.card,
      kind: c.kind,
      level,
      seller: me.id,
      seller_name: me.name,
      price: b.price,
      reserve: b.price,
      bid: 0,
      winner: null,
      ends: now + (b.hours || b.days * 24 || 72) * 3600000,
      buyout: b.buyout || null,
      status: "open",
      claimed: 0,
    };
    if (b.venue === "shop") s.market.push(row);
    else s.auctions.push(row);
    return { message: "Demo card listed." };
  }
  if (path === "cancel-listing") {
    const l = (b.venue === "shop" ? s.market : s.auctions).find(
      (l) => l.id === b.listing && l.seller === me.id,
    );
    if (!l || l.winner || l.closed || l.status === "cancelled")
      throw Error("Listing cannot be withdrawn.");
    add(l.card, l.level);
    l.closed = 1;
    l.status = "cancelled";
    return { message: "Demo card returned." };
  }
  if (path === "buyout" || path === "bid") {
    const a = s.auctions.find((a) => a.id === b.auction);
    if (!a || a.closed || a.ends <= now || a.seller === me.id)
      throw Error("Auction unavailable.");
    if (path === "buyout" || (a.buyout && b.amount >= a.buyout)) {
      if (!a.buyout) throw Error("No buyout price.");
      d.wallet(
        -(a.buyout - (a.winner === me.id ? a.bid : 0)),
        "Demo auction buyout",
      );
      add(a.card, a.level || 1);
      Object.assign(a, {
        bid: a.buyout,
        winner: me.id,
        winner_name: me.name,
        closed: 1,
        claimed: 1,
        paid: 1,
        ends: now,
      });
      return { message: "Demo auction bought out." };
    }
    if (b.amount < (a.bid ? a.bid + 1 : a.reserve || 1))
      throw Error("Bid is below the minimum.");
  }
  if (path === "buy-listing" || path === "shop-buy") {
    const l = (path === "shop-buy" ? s.shop : s.market).find(
      (x) => x.id === (b.slot || b.listing),
    );
    if (!l || l.buyer || l.status === "sold" || l.seller === me.id)
      throw Error("This card cannot be purchased.");
    d.wallet(-l.price, "Demo shop purchase");
    add(l.card, l.level || 1);
    l.buyer = me.id;
    l.status = "sold";
    if (path === "shop-buy") {
      const nextId = Math.max(0, ...s.shop.map((x) => x.id)) + 1;
      const occupied = new Set(
        s.shop.filter((x) => !x.buyer).map((x) => x.card),
      );
      const choices = d.cards.filter(
        (c) => !occupied.has(c.id) && c.id !== l.card,
      );
      const c = choices[Math.floor(Math.random() * choices.length)];
      s.shop = s.shop.filter((x) => x !== l);
      if (c)
        s.shop.push({
          id: nextId,
          card: c.id,
          kind: c.kind,
          price: SHOP_PRICES[c.rarity || "Pending"],
          ends: l.ends,
          buyer: null,
        });
    }
    return {
      message: "Demo card added to your collection.",
      cards: [d.cards.find((c) => c.id === l.card)],
      level: l.level || 1,
    };
  }
  if (path === "gamble")
    throw Error("Coin Flip has been replaced by Roulette.");
  return undefined;
}
