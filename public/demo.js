import { cardComparator } from "./card-display.js";
import { readApiResponse } from "./api-response.js";
import { validateAvatarCrop } from "./avatar-crop.js";
import { searchMatcher, cardMatcher } from "./search.js";
import { enhancementTarget } from "./card-management.js";
import { enhancementCost, shouldAutosellRarity, instantSalePrice } from "./card-values.js";
import { DAILY_CREDITS } from "./site-defaults.js";
import { pickemOutcome } from "./pickem-formats.js";
import { drawFeatured } from "./auction-odds.js";
import { premiumPool, drawPremium, specialPool, drawSpecialPack } from "./pack-odds.js";
// Explicit browser-only sandbox. The production API never reads this state.
import { demoFeatures } from "./demo-features.js?v=batch-selection";
import { demoFavorites, demoHeldCards } from "./demo-ownership.js";
import { blackjackView } from "./blackjack-rules.js";
const KEY = "amqtours-demo-v2";
export class Demo {
  static async create() {
    const cards = await readApiResponse(await fetch("sample-catalog.json"));
    return new Demo(cards);
  }
  constructor(cards) {
    const grades = {
        character: [
          "D",
          "C",
          "B",
          "D",
          "S",
          "SS",
          "SSS",
          "Ubers",
          "AG",
          "D",
          "D",
          "D",
        ],
        seiyuu: ["D", "D", "D", "D", "S", "SS", "SSS", "Ubers", "AG", "D"],
      },
      counts = { character: 0, seiyuu: 0 };
    cards = cards.map((c) => ({
      ...c,
      rarity: grades[c.kind][counts[c.kind]++] || "D",
      demoRarity: true,
    }));
    this.cards = cards;
    try {
      this.s = JSON.parse(localStorage.getItem(KEY));
    } catch {}
    if (!this.s) this.reset();
    if (this.s.me) this.s.me.login_days ??= 1;
    this.s.cardFavorites = demoFavorites(this.s);
    if((this.s.automaticTradeDefaultsRevision||0)<2){
      if(this.s.automaticTradeDefaultsRevision===1)for(const item of this.s.inventory)item.for_trade=0;
      this.s.automaticTradeDefaultsRevision=2;
      this.save();
    }
    this.s.catalog = cards;
  }
  reset() {
    const now = Date.now();
    const me = {
      id: "demo-001",
      name: "Collector",
      balance: 2800,
      earned: 12500,
      daily: null,
      login_days: 1,
    };
    me.avatar_card = this.cards[1].id;
    this.s = {
      now,
      me,
      catalog: this.cards,
      settings: { character_price: 500, seiyuu_price: 500, main_weight: 80 },
      inventory: [
        { player: me.id, card: this.cards[0].id, copies: 3, level: 1, for_trade:0 },
        { player: me.id, card: this.cards[1].id, copies: 1, level: 2, for_trade:0 },
      ],
      ledger: [
        {
          delta: 800,
          reason: "participation: Friday Usual Tour",
          at: now - 86400000,
        },
      ],
      ranks: [
        { id: "demo-002", name: "Lunar", earned: 28400 },
        { id: "demo-003", name: "Haruki", earned: 21850 },
        { id: "demo-004", name: "Mochi", earned: 16700 },
        me,
        { id: "demo-005", name: "Kaze", earned: 9800 },
      ],
      auctions: [],
      pickems: [
        {
          id: 1,
          title: "Friday finals · who takes the tour?",
          tour: "USUAL TOUR",
          team_a: "Opening Theory",
          team_b: "Ending Credits",
          ends: now + 86400000,
          winner_reward: 300,
          score_reward: 100,
          settled: 0,
        },
      ],
      counts: { players: 48, cards: this.cards.length },
      history: {
        "demo-001": {
          aliases: ["collector", "amqcollector"],
          usernames: ["Collector"],
        },
        "demo-002": {
          aliases: ["lunaramq", "moonquizz"],
          usernames: ["Lunar", "Moonlight"],
        },
        "demo-003": { aliases: ["harukiamq"], usernames: ["Haruki"] },
        "demo-004": { aliases: ["mochiamq"], usernames: ["Mochi"] },
        "demo-005": { aliases: ["kazeamq"], usernames: ["Kaze"] },
      },
    };
    for (const kind of ["character", "seiyuu"])
      for (const [i, c] of this.cards
        .filter((c) => c.kind === kind)
        .slice(0, 5)
        .entries())
        this.s.auctions.push({
          id: this.s.auctions.length + 1,
          card: c.id,
          kind,
          starts: now - 86400000,
          ends: now + 3 * 86400000,
          bid: [250, 450, 320, 180, 600][i],
          winner: "demo-002",
          winner_name: "Lunar",
          claimed: 0,
        });
    this.save();
  }
  save() {
    localStorage.setItem(KEY, JSON.stringify(this.s));
  }
  wallet(delta, reason, earned = false) {
    if (this.s.me.balance + delta < 0)
      throw new Error("Not enough available credits.");
    this.s.me.balance += delta;
    if (earned) this.s.me.earned += delta;
    this.s.ledger.unshift({ delta, reason, at: Date.now() });
  }
  add(card) {
    const item = this.s.inventory.find((i) => i.card === card);
    if (item) item.copies++;
    else
      this.s.inventory.push({
        player: this.s.me.id,
        card,
        copies: 1,
        level: 1,
        acquired_at: Date.now(),
        for_trade:0,
      });
  }
  grantPackPulls(cards, source = "Pack") {
    const sales = this.s.packAutoSales ||= {};
    const opening = crypto.randomUUID();
    const baseline = Object.fromEntries(this.s.inventory.map(i => [i.card,i.copies]));
    let autoSoldCount = 0, autoSoldCredits = 0;
    cards = cards.map((card) => {
      if (!shouldAutosellRarity(card.rarity, this.s.me.autosell_below)) {
        this.add(card.id);
        return { ...card, autoSold: false };
      }
      const id = crypto.randomUUID(), price = instantSalePrice(card, 1);
      sales[id] = { card: card.id, price, cancelled: false };
      autoSoldCount++;
      autoSoldCredits += price;
      return { ...card, autoSold: true, autoSoldPrice: price, autoSoldId: id };
    });
    if (autoSoldCredits) this.wallet(autoSoldCredits, `${source} auto-sell (${autoSoldCount} cards)`);
    this.s.packResult = {opening, cards, baseline, sold:{}};
    return { opening, cards, autoSoldCount, autoSoldCredits, balance: this.s.me.balance };
  }
  async request(path, b) {
    const s = this.s;
    s.now = Date.now();
    // Preview the calendar without issuing rewards in the browser sandbox.
    if (path === "login-check-in") return { ...s.me, streakPacks: s.streakPacks || [] };
    if (path === "play-state") return {me:structuredClone(s.me),animeList:s.animeList || null};
    if (path === "play-anime-list") {
      if(b.remove) s.animeList=null;
      else {
        if(b.provider!=="anilist-export") throw Error("Use an AniList JSON export in the local demo.");
        const file=b.file || s.animeList;
        if(!file?.groups) throw Error("Choose an AniList JSON export.");
        const count=new Set(b.statuses.flatMap(key=>file.groups[key])).size;
        s.animeList={provider:"anilist",source:"export",name:file.name,groups:file.groups,statuses:b.statuses,count,updated:s.now};
      }
      this.save();
      return {animeList:s.animeList};
    }
    if (path === "my-titles") return { role: s.me?.role || null, titles: [] };
    if (path === "featured")
      return {
        cards: drawFeatured(this.cards, (n) => Math.floor(Math.random() * n)),
      };
    const extra = demoFeatures(this, path, b);
    if (extra !== undefined) {
      this.s.cardFavorites = demoFavorites(this.s);
      this.save();
      return structuredClone(extra);
    }
    if (path.startsWith("catalog?")) {
      const p = new URLSearchParams(path.split("?")[1]),
        kind = p.get("kind") || "character",
        matches = cardMatcher(p.get("q"), p.get("strict") === "1"),
        page = Number(p.get("page") || 1);
      const cards = s.catalog.filter(
        (c) =>
          (kind === "both" || c.kind === kind) && matches(c) && (!p.get("rarity") || (c.rarity||"Pending")===p.get("rarity")) && (kind!=="character" || !p.get("role") || c.role===p.get("role")),
      ).sort(cardComparator(p.get("sort")||"name"));
      return {
        cards: cards.slice((page - 1) * 40, page * 40),
        page,
        total: cards.length,
        hasMore: cards.length > page * 40,
      };
    }
    if (path === "state")
      return { ...structuredClone(s), heldCardIds:demoHeldCards(s).map(row=>row.card), blackjack: blackjackView(s.blackjack) };
    if (path.startsWith("profiles?")) {
      const params = new URLSearchParams(path.split("?")[1]),
        matches = searchMatcher(params.get("q")),
        page = Number(params.get("page") || 1);
      const rows = s.ranks
        .filter((p) =>
          [
            p.id,
            p.name,
            ...s.history[p.id].aliases,
            ...s.history[p.id].usernames,
          ].some(matches),
        )
        .map((p) => ({
          ...p,
          friendship: {added:(s.friends||[]).includes(p.id),mutual:false,followers:(s.friends||[]).includes(p.id)?1:0},
          avatar_card: p.id === s.me.id ? s.me.avatar_card : this.cards[2].id,
          avatar_crop: p.id === s.me.id ? s.me.avatar_crop : null,
          avatar_level:
            p.id === s.me.id
              ? s.inventory.find((i) => i.card === s.me.avatar_card)?.level
              : 6,
        }));
      return {
        profiles: rows.slice((page - 1) * 50, page * 50),
        total: rows.length,
        page,
        limit: 50,
        hasMore: rows.length > page * 50,
      };
    }
    if (path.startsWith("player?")) {
      const id = new URLSearchParams(path.split("?")[1]).get("id"),
        p = s.ranks.find((p) => p.id === id);
      if (!p) throw new Error("Player not found.");
      const mine = id === s.me.id;
      return {
        ...p,
        balance: mine ? s.me.balance : 7400,
        avatar_card: mine ? s.me.avatar_card : this.cards[2].id,
        avatar_crop: mine ? s.me.avatar_crop : null,
        ...s.history[id],
        stats: {
          participation: 24,
          counting: 7,
          reporting: 12,
          pickems: { total: 20, correct: 14 },
        },
        inventory: mine
          ? s.inventory
          : [
              { card: this.cards[2].id, copies: 1, level: 6 },
              { card: this.cards[11].id, copies: 1, level: 10 },
            ],
      };
    }
    if (path === "logout")
      throw new Error(
        "This is a demo account. Live sign-in is available on the deployed backend.",
      );
    if (path === "daily") {
      const day = new Date(s.now + 9 * 3600000).toISOString().slice(0, 10);
      if (s.me.daily === day) throw new Error("Already claimed today.");
      this.wallet(DAILY_CREDITS, "Daily login", true);
      s.me.daily = day;
    } else if (path === "pack") {
      const count = b.count ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > 100)
        throw Error("Choose 1 to 100 packs.");
      if(!['character','seiyuu'].includes(b.kind)||b.premium!==undefined&&typeof b.premium!=='boolean'||b.special!==undefined&&typeof b.special!=='boolean'||b.special&&b.premium)throw Error('Invalid pack type.');
      const pool = s.catalog.filter((c) => c.kind === b.kind);
      const special=b.special===true,enhanced=special?specialPool(pool):b.premium?premiumPool(pool):null;
      this.wallet(
        -s.settings[(special ? "special_" : b.premium ? "premium_" : "") + b.kind + "_price"] * count,
        `${special ? "Special " : b.premium ? "Premium " : ""}${b.kind} pack`,
      );
      const rand = (n) => Math.floor(Math.random() * n);
      const cards = special?Array.from({length:count},()=>drawSpecialPack(enhanced,rand)).flat():Array.from({ length: 5 * count }, () =>
        enhanced ? drawPremium(enhanced, rand) : pool[rand(pool.length)],
      );
      const outcome = this.grantPackPulls(cards);
      this.save();
      return {
        message: cards.length + " new demo cards.",
        ...outcome,
        packCount: count,
        packType:special?'special':b.premium?'premium':'normal',cardsPerPack:special?10:5,
      };
    } else if (path === "profile") {
      if (b.quizHotkeys !== undefined) s.me.quiz_hotkeys=b.quizHotkeys;
      if (b.noticePreferences !== undefined) s.me.notice_preferences=b.noticePreferences;
      if (b.autosellBelow !== undefined) {
        if (b.autosellBelow && !["D", "C", "B", "A", "S", "SS", "SSS", "Ubers", "AG"].includes(b.autosellBelow))
          throw Error("Choose a valid auto-sell rarity.");
        s.me.autosell_below = b.autosellBelow || null;
      }
      if(b.notifyFriendsQuiz!==undefined)s.me.notify_friends_quiz=!!b.notifyFriendsQuiz;
      if (b.username !== undefined) {
        const name = b.username.trim();
        if (!name || name.length > 32 || !/^[\p{L}\p{N}_ .-]+$/u.test(name))
          throw new Error(
            "Choose a username with 1–32 letters, numbers, spaces, dots, hyphens, or underscores.",
          );
        if (
          s.ranks.some(
            (p) =>
              p.id !== s.me.id &&
              [
                p.name,
                ...s.history[p.id].aliases,
                ...s.history[p.id].usernames,
              ].some((n) => n.toLowerCase() === name.toLowerCase()),
          )
        )
          throw new Error(
            "That name is reserved by an AMQ alias or another player.",
          );
        if (!s.history[s.me.id].usernames.includes(name))
          s.history[s.me.id].usernames.push(name);
        s.me.name = name;
      }
      if (b.avatar !== undefined) {
        if (b.avatar !== null && !s.inventory.some((i) => i.card === b.avatar))
          throw new Error("Choose a card from your inventory.");
        if (b.avatar !== s.me.avatar_card) s.me.avatar_crop = null;
        s.me.avatar_card = b.avatar;
      }
      if (b.crop !== undefined) {
        if (!s.me.avatar_card) throw Error("Choose a card first.");
        s.me.avatar_crop = validateAvatarCrop(b.crop);
      }
    } else if (path === "bid") {
      const a = s.auctions.find((a) => a.id === b.auction);
      if (
        a.ends <= s.now ||
        !Number.isSafeInteger(b.amount) ||
        b.amount <= a.bid
      )
        throw new Error(
          "Enter a higher whole-number bid before the auction ends.",
        );
      this.wallet(
        -(b.amount - (a.winner === s.me.id ? a.bid : 0)),
        "Auction bid held",
      );
      a.bid = b.amount;
      a.winner = s.me.id;
      a.winner_name = s.me.name;
    } else if (path === "enhance") {
      const item = s.inventory.find(i => i.card === b.card);
      const target = item && enhancementTarget(item);
      if (!target || target.copy !== b.copy || target.available < enhancementCost(target.level))
        throw new Error("Not enough duplicate cards.");
      item.copies -= enhancementCost(target.level);
      if (target.copy === 'new') {
        item.copies--;
        (item.enhancedCopies ||= []).push({id:'copy:' + crypto.randomUUID(),level:2});
      } else if (target.copy) {
        item.enhancedCopies.find(copy=>copy.id===target.copy).level++;
      } else item.level++;
    } else if (path === "predict") {
      const p = s.pickems.find((p) => p.id === b.pickem);
      if (s.now >= p.ends) throw new Error("Predictions closed.");
      if (
        !Number.isSafeInteger(b.scoreA) ||
        !Number.isSafeInteger(b.scoreB) ||
        b.scoreA < 0 ||
        b.scoreB < 0 ||
        b.scoreA > 1000 ||
        b.scoreB > 1000 ||
        b.winner !== pickemOutcome(b.scoreA, b.scoreB, p.mode)
      )
        throw new Error("Scores must agree with the selected winner.");
      p.prediction = b.winner;
      p.prediction_a = b.scoreA;
      p.prediction_b = b.scoreB;
    } else if (path === "claim") {
      const a = s.auctions.find((a) => a.id === b.auction);
      if (!a || a.ends > s.now || a.winner !== s.me.id || a.claimed)
        throw new Error("This auction cannot be claimed.");
      this.add(a.card);
      a.claimed = 1;
      s.auctions = s.auctions.filter((x) => x.id !== a.id);
      this.save();
      return {
        message: "Demo auction card added to your collection.",
        cards: [this.cards.find((c) => c.id === a.card)],
        level: a.level || 1,
      };
    } else throw new Error("This action is available on the live backend.");
    const rank = s.ranks.find((x) => x.id === s.me.id);
    rank.earned = s.me.earned;
    rank.name = s.me.name;
    s.ranks.sort((a, b) => b.earned - a.earned);
    this.save();
    return {
      message:
        path === "daily"
          ? "100 demo credits claimed."
          : path === "bid"
            ? "Your demo bid is in the lead."
            : path === "predict"
              ? "Demo prediction saved."
              : path === "profile"
                ? "Demo profile updated."
                : "Updated your demo collection.",
    };
  }
}
