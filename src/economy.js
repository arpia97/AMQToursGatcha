import {eligibleBonusMask,loginDay,streakReward,weeklyRewards,weeklySignInStarts} from "../public/weekly-streak.js";
import {lockSongListing,releaseSongListing,listedSongNotice,checkSongBuyer} from './song-market.js';
import {findEnhancedCopy,saveEnhancedCopy,showcaseRows} from './enhanced-copies.js';
import {receiveArtwork} from './card-gallery.js';
import {transferCardState} from './transfer-card-state.js';
import {addListingMineStatus,cardWear,promoteMineCopy,receiveMineCard,settleRemovedMineCopy,takeMineBase} from './credit-mine.js';
import {spareMineCopy} from '../public/mine-copies.js';
import { cardMatcher } from "../public/search.js";
import { MARKET_SORTS, sortMarketItems } from "../public/market-sort.js";
import { cardInvestment, MAX_CARD_LEVEL } from "../public/card-values.js";
import { Wishlist } from "./wishlist.js";
import { pruneFavorite } from "./card-ownership.js";
import {
  DAILY_CREDITS,
  MAX_SPOTLIGHTS,
  FREE_SPOTLIGHTS,
} from "../public/site-defaults.js";
import { fail, integer, text, WEEK } from "./engine.js";
import { noteCharacter } from './anime-completion.js';
import { AnimeCollection } from "./collection.js";
import { premiumPool, drawPremium, specialPool, drawSpecialPack, SPECIAL_PACK_RULE } from "../public/pack-odds.js";
import {
  SHOP_PRICE_REVISION,
  SHOP_PRICES,
  instantSalePrice,
} from "../public/card-values.js";
import { Fusion } from "./fusion.js";
import { Alchemy } from "./alchemy.js";
import { Mahjong } from "./mahjong.js";
import { GemFaceting } from "./gem.js";
import { HorseRacing } from "./horse-racing.js";
import { CardManagement } from "./card-management.js";
import { PlayerNotices } from "./notices.js";
import { Trades } from "./trades.js";
import { Pachinko } from "./pachinko.js";
import { CommunityMarket } from "./community-market.js";
import { SpecialPack } from "./special-pack.js";
export { PREMIUM_RULE } from "../public/pack-odds.js";
export { SHOP_PRICES } from "../public/card-values.js";
const MONDAY = Date.UTC(2026, 0, 5);
// Keep the exact ranking aggregate in the same transaction as each round.
// Updates can move players, revert games, or turn a zero stake into a paid round.
function installRankingTotals(e) {
  if (e.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gambling_totals'")) return;
  e.tx(() => {
    e.run("CREATE TABLE gambling_totals(player TEXT PRIMARY KEY, net INTEGER NOT NULL, rounds INTEGER NOT NULL)");
    const eligible = prefix => `${prefix}stake>0 AND ${prefix}game NOT LIKE '%-reverted'`;
    e.run(`INSERT INTO gambling_totals SELECT player,sum(payout-stake),count(*) FROM gambling_rounds
           WHERE ${eligible("")} GROUP BY player`);
    const add = `INSERT INTO gambling_totals(player,net,rounds)
      SELECT NEW.player,NEW.payout-NEW.stake,1 WHERE ${eligible("NEW.")}
      ON CONFLICT(player) DO UPDATE SET net=net+excluded.net,rounds=rounds+1;`;
    const subtract = `UPDATE gambling_totals SET net=net-(OLD.payout-OLD.stake),rounds=rounds-1
      WHERE player=OLD.player AND ${eligible("OLD.")};`;
    e.run(`CREATE TRIGGER gambling_total_insert AFTER INSERT ON gambling_rounds BEGIN ${add} END`);
    e.run(`CREATE TRIGGER gambling_total_delete AFTER DELETE ON gambling_rounds BEGIN ${subtract} END`);
    e.run(`CREATE TRIGGER gambling_total_update AFTER UPDATE OF player,game,stake,payout ON gambling_rounds
           BEGIN ${subtract} ${add} END`);
  });
}
export class Economy {
  constructor(e) {
    this.e = e;
    this.wishlist = new Wishlist(e);
    for (const sql of SCHEMA.split(";").filter((s) => s.trim())) e.run(sql);
    installRankingTotals(e);
    const checkoutColumns=new Set(e.all("PRAGMA table_info(paypal_donator_links)").map(column=>column.name));
    if(!checkoutColumns.has("kind"))e.run("ALTER TABLE paypal_donator_links ADD COLUMN kind TEXT NOT NULL DEFAULT 'monthly'");
    if(!checkoutColumns.has("next_check"))e.run("ALTER TABLE paypal_donator_links ADD COLUMN next_check INTEGER NOT NULL DEFAULT 0");
    e.run("CREATE INDEX IF NOT EXISTS paypal_due_subscriptions ON paypal_donator_links(next_check) WHERE subscription IS NOT NULL AND closed=0");
    if(!checkoutColumns.has("order_id"))e.run("ALTER TABLE paypal_donator_links ADD COLUMN order_id TEXT");
    e.run("CREATE UNIQUE INDEX IF NOT EXISTS paypal_donator_order ON paypal_donator_links(order_id) WHERE order_id IS NOT NULL");
    if (!e.one("SELECT value FROM settings WHERE key='showcase_capacity_1000'"))
      e.tx(() => {
        // Widen the old CHECK constraint while preserving every purchased capacity.
        e.run("CREATE TABLE showcase_capacity_expanded(player TEXT PRIMARY KEY,slots INTEGER NOT NULL CHECK(slots BETWEEN 30 AND 1000))");
        e.run("INSERT INTO showcase_capacity_expanded SELECT player,slots FROM showcase_capacity");
        e.run("DROP TABLE showcase_capacity");
        e.run("ALTER TABLE showcase_capacity_expanded RENAME TO showcase_capacity");
        e.run("INSERT INTO settings VALUES('showcase_capacity_1000',1)");
      });
    this.applyShopPriceRevision();
    if (!e.one("SELECT value FROM settings WHERE key='showcase_slots_v1'"))
      e.tx(() => {
        e.run(
          "INSERT OR IGNORE INTO showcase_slots(player,slots) SELECT player,count(*) FROM profile_showcase GROUP BY player",
        );
        e.run("INSERT INTO settings VALUES('showcase_slots_v1',1)");
      });
    if (!e.one("SELECT value FROM settings WHERE key='showcase_capacity_v2'"))
      e.tx(() => {
        // The legacy total mixes free occupied slots and purchased slots. Only
        // recorded purchases carry forward as extras above the new free base.
        e.run(
          "INSERT OR IGNORE INTO showcase_capacity(player,slots) SELECT p.id,?+COALESCE(paid.slots,0) FROM players p LEFT JOIN (SELECT player,CAST(-SUM(delta)/100 AS INTEGER) AS slots FROM ledger WHERE delta<0 AND reason GLOB 'Showcase slots: [0-9]*' GROUP BY player) paid ON paid.player=p.id",
          FREE_SPOTLIGHTS,
        );
        e.run("INSERT INTO settings VALUES('showcase_capacity_v2',1)");
      });
    for (const [column, definition] of [
      ["seller", "TEXT"],
      ["level", "INTEGER NOT NULL DEFAULT 1"],
      ["reserve", "INTEGER NOT NULL DEFAULT 1"],
      ["paid", "INTEGER NOT NULL DEFAULT 0"],
      ["buyout", "INTEGER"],
      ["notified", "INTEGER NOT NULL DEFAULT 0"],
    ])
      if (!e.all("PRAGMA table_info(auctions)").some((c) => c.name === column))
        e.run(`ALTER TABLE auctions ADD COLUMN ${column} ${definition}`);
    e.run(
      "INSERT OR IGNORE INTO settings VALUES('premium_character_price',1000),('premium_seiyuu_price',1000),('premium_price_revision',0)",
    );
    if (
      e.one("SELECT value FROM settings WHERE key='premium_price_revision'")
        .value < 1
    )
      e.tx(() => {
        e.run(
          "UPDATE settings SET value=1000 WHERE key IN ('premium_character_price','premium_seiyuu_price')",
        );
        e.run("UPDATE settings SET value=1 WHERE key='premium_price_revision'");
      });
    for(const kind of ['character','seiyuu'])e.run('INSERT OR IGNORE INTO settings VALUES(?,?)','special_'+kind+'_price',SPECIAL_PACK_RULE.price);
    e.run("CREATE INDEX IF NOT EXISTS auctions_due ON auctions(closed,ends)");
    e.run(
      "CREATE INDEX IF NOT EXISTS user_auctions_due ON auctions(ends) WHERE seller IS NOT NULL AND paid=0",
    );
    for (const [name, definition] of [
      ["starter_granted", "INTEGER NOT NULL DEFAULT 0"],
      ["starter_amount", "INTEGER NOT NULL DEFAULT 0"],
      ["daily_pack", "TEXT"],
      ["login_days","INTEGER NOT NULL DEFAULT 0"],
      ["login_bonus_mask","INTEGER"],
      ["donator_until","INTEGER NOT NULL DEFAULT 0"],
    ])
      if (!e.all("PRAGMA table_info(players)").some((c) => c.name === name))
        e.run(`ALTER TABLE players ADD COLUMN ${name} ${definition}`);
    e.run(
      "CREATE INDEX IF NOT EXISTS starter_pending ON players(starter_granted)",
    );
    e.run(
      "CREATE INDEX IF NOT EXISTS starter_amount_pending ON players(starter_amount) WHERE starter_amount<5000",
    );
    e.run("CREATE INDEX IF NOT EXISTS active_donators ON players(donator_until) WHERE donator_until>0");
    this.anime = new AnimeCollection(e);
    this.fusion = new Fusion(e);
    this.alchemy = new Alchemy(e);
    this.mahjong = new Mahjong(e);
    this.gem = new GemFaceting(e);
    this.horse = new HorseRacing(e);
    this.cards = new CardManagement(e);
    this.notices = new PlayerNotices(e);
    this.trades = new Trades(e);
    for (const sql of [
      "CREATE INDEX IF NOT EXISTS open_song_dates ON market_listings(status,kind,created DESC,id DESC) WHERE kind='song' AND status='open'",
      "CREATE INDEX IF NOT EXISTS listings_card_open ON market_listings(card,seller) WHERE status='open'",
      "CREATE INDEX IF NOT EXISTS community_auction_ends ON auctions(ends) WHERE seller IS NULL",
      "CREATE INDEX IF NOT EXISTS auction_seller_open_cards ON auctions(seller,card) WHERE paid=0 AND seller IS NOT NULL",
      "CREATE INDEX IF NOT EXISTS auction_card_seller ON auctions(card,seller) WHERE seller IS NOT NULL AND paid=0",
      "CREATE INDEX IF NOT EXISTS auction_card_unclaimed ON auctions(card,winner) WHERE winner IS NOT NULL AND claimed=0",
      "CREATE INDEX IF NOT EXISTS trade_card_open ON trade_listings(card,seller) WHERE status='open'",
      "CREATE INDEX IF NOT EXISTS trade_bundle_card ON trade_offer_cards(card,offer)",
    ])
      e.run(sql);
    this.pachinko = new Pachinko(e);
    this.community = new CommunityMarket(e);
    this.specialPack = new SpecialPack(e);
  }
  applyShopPriceRevision() {
    const e = this.e;
    if (
      (e.one("SELECT value FROM settings WHERE key='shop_price_revision'")
        ?.value || 0) >= SHOP_PRICE_REVISION
    )
      return;
    e.tx(() => {
      if (
        (e.one("SELECT value FROM settings WHERE key='shop_price_revision'")
          ?.value || 0) >= SHOP_PRICE_REVISION
      )
        return;
      // Reprice only currently available community stock. Sold/expired rows and
      // player-set prices retain their original transaction history.
      e.run(
        "UPDATE weekly_shop SET price=MAX(1,price/2) WHERE buyer IS NULL AND ends>?",
        e.now(),
      );
      e.run(
        "INSERT INTO settings VALUES('shop_price_revision',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        SHOP_PRICE_REVISION,
      );
    });
  }
  fundStarters(player=null) {
    for (const p of this.e.all(
      "SELECT id,starter_granted,starter_amount FROM players WHERE starter_amount<5000 AND account_locked=0"+(player===null?"":" AND id=?"),
      ...(player===null?[]:[player]),
    )) {
      // Old funded identities received 1,000 before the amount marker existed.
      const received = p.starter_amount || (p.starter_granted ? 1000 : 0);
      this.e.wallet(
        p.id,
        5000 - received,
        p.starter_granted ? "Starting credits adjustment" : "Starting credits",
        true,
      );
      this.e.run(
        "UPDATE players SET starter_granted=1,starter_amount=5000 WHERE id=?",
        p.id,
      );
    }
  }
  recordDonatorMonth({player,receipt,cents}){
    const e=this.e;
    receipt=text(receipt,120); cents=integer(cents,100,100000000);
    e.player(player);
    const manual=e.one("SELECT donator_until FROM players WHERE id=?",player);
    const existing=e.one("SELECT player,cents,expires FROM donor_receipts WHERE receipt=?",receipt);
    if(existing){
      if(existing.player!==player||existing.cents!==cents)fail("This payment is already assigned.",409);
      return {expires:existing.expires,message:"This payment was already recorded."};
    }
    const now=e.now(), end=new Date(Math.max(manual.donator_until,now));
    const day=end.getUTCDate();
    end.setUTCMonth(end.getUTCMonth()+2,0);
    end.setUTCDate(Math.min(day,end.getUTCDate()));
    const expires=end.getTime();
    e.run("INSERT INTO donor_receipts VALUES(?,?,?,?,?)",receipt,player,cents,now,expires);
    e.run("UPDATE players SET donator_until=? WHERE id=?",expires,player);
    return {expires,message:"Donator membership extended by one month."};
  }
  checkIn(player) {
    if (this.e.now() < weeklySignInStarts) return null;
    return this.e.tx(() => this.streakLogin(player, true));
  }

  // Pre-upgrade logins already paid some Donator extras. Their original wallet
  // entries distinguish the regular and doubled payouts for each streak day.
  previousBonusMask(player, firstDate, days) {
    if (!days) return 0;
    const dayMs = 86400000;
    const start = Date.parse(firstDate + 'T00:00:00+09:00');
    const receipts = this.e.all("SELECT at,delta FROM ledger WHERE player=? AND reason='Daily login' AND at>=? AND at<?", player, start, start + days * dayMs);
    let mask = 0;
    for (const receipt of receipts) {
      const index = Math.floor((receipt.at - start) / dayMs);
      if (receipt.delta === 2 * weeklyRewards[index].credits) mask |= 1 << index;
    }
    return mask;
  }

  grantLoginReward(player, credits, packs, notes, reason) {
    const e = this.e;
    e.wallet(player, credits, reason, true);
    if (notes) e.run('INSERT INTO songbook_notes(player,balance) VALUES(?,?) ON CONFLICT(player) DO UPDATE SET balance=balance+excluded.balance', player, notes);
    for (const [tier, count] of Object.entries(packs)) {
      e.run('INSERT INTO login_packs(player,tier,quantity) VALUES(?,?,?) ON CONFLICT(player,tier) DO UPDATE SET quantity=quantity+excluded.quantity', player, tier, count);
    }
  }

  streakLogin(player, automatic = false) {
    const e = this.e, now = e.now(), today = loginDay(now), p = e.player(player);
    e.assertAccountUnlocked(player);
    const alreadySignedIn = p.daily === today;
    const consecutive = alreadySignedIn ? p.login_days : p.daily === loginDay(now - 86400000) ? p.login_days + 1 : 1;
    const reward = streakReward(consecutive, p.donator);
    const earlierDays = alreadySignedIn ? reward.day : reward.day - 1;
    const firstDate = loginDay(now - (reward.day - 1) * 86400000);
    let mask = earlierDays ? (p.login_bonus_mask ?? this.previousBonusMask(player, firstDate, earlierDays)) : 0;
    const catchUp = {days: [], credits: 0, packs: {}, notes: 0};
    if (p.donator) {
      const eligible = eligibleBonusMask(now, reward.day);
      for (let index = 0; index < earlierDays; index++) {
        const bit = 1 << index;
        if (!(eligible & bit) || (mask & bit)) continue;
        const {credits, pack} = weeklyRewards[index];
        catchUp.days.push(index + 1);
        catchUp.credits += credits;
        if (pack) catchUp.packs[pack] = (catchUp.packs[pack] || 0) + 1;
        catchUp.notes++;
        mask |= bit;
      }
      if (catchUp.days.length) this.grantLoginReward(player, catchUp.credits, catchUp.packs, catchUp.notes, 'Donator sign-in catch-up');
    }
    if (!alreadySignedIn) {
      this.grantLoginReward(player, reward.credits, reward.pack ? {[reward.pack]: reward.packs} : {}, reward.notes, 'Daily login');
      if (p.donator) mask |= 1 << (reward.day - 1);
    }
    if (!alreadySignedIn || p.login_bonus_mask !== mask) {
      e.run('UPDATE players SET daily=?,login_days=?,login_bonus_mask=? WHERE id=?', today, consecutive, mask, player);
    }
    if (alreadySignedIn && !catchUp.days.length) {
      if (automatic) return null;
      fail("You already claimed today’s credits. Come back after midnight KST.",409);
    }
    const message = alreadySignedIn ? catchUp.credits + ' Donator catch-up credits added.' : reward.credits + ' login credits added.';
    return {...reward, date: today, catchUp: catchUp.days.length ? catchUp : null, balance: e.player(player).balance, message, cards: []};
  }

  openStreakPack(player, kind, tier='normal') {
    if (!["character","seiyuu"].includes(kind)) fail("Choose a character or seiyuu daily pack.");
    const e=this.e;
    if(!["normal","premium","special"].includes(tier) ||
       !e.one("SELECT 1 FROM login_packs WHERE player=? AND tier=? AND quantity>0",player,tier))
      fail("You have no earned packs of this type.",409);
    const context={};
    if(!e.catalogStore.summary()[kind]) fail("This catalogue has no cards yet.",409);
    const cards=tier==='special'?this.specialDraw(kind,context):Array.from({length:5},()=>tier==='premium'
      ?this.premiumDraw(kind,context):e.catalogStore.draw(kind,e.rand,100,new Set(),context));
    const outcome=e.grantDrawnPack(player,cards,"Weekly streak "+tier+" pack");
    e.run("UPDATE login_packs SET quantity=quantity-1 WHERE player=? AND tier=?",player,tier);
    return {
      message: "Your "+tier+" streak pack is here!",
      credits: outcome.autoSoldCredits,
      autoSoldCount: outcome.autoSoldCount,
      autoSoldCredits: outcome.autoSoldCredits,
      balance: outcome.balance,
      kind,
      cards: outcome.cards,
      opening: outcome.opening,
    };
  }
  daily(player) {
    if(this.e.now()>=weeklySignInStarts)return this.streakLogin(player);
    const e = this.e,
      day = new Date(e.now() + 9 * 3600000).toISOString().slice(0, 10);
    const account=e.player(player);
    if (account.daily === day) {
      fail(
        "You already claimed today’s credits. Come back after midnight KST.",
        409,
      );
    }
    if(account.donator)e.run('INSERT INTO songbook_notes(player,balance) VALUES(?,1) ON CONFLICT(player) DO UPDATE SET balance=balance+1',player);
    e.wallet(player, DAILY_CREDITS, "Daily login", true);
    e.run("UPDATE players SET daily=? WHERE id=?", day, player);
    return {
      message: `${DAILY_CREDITS} daily credits${account.donator?" and 1 Note":""} added.`,
      notes: Number(account.donator),
      credits: DAILY_CREDITS,
      cards: [],
    };
  }
  dailyPack(player, kind, tier) {
    if(this.e.now()>=weeklySignInStarts)return this.openStreakPack(player,kind,tier);
    if (!["character", "seiyuu"].includes(kind))
      fail("Choose a character or seiyuu daily pack.");
    const e = this.e,
      day = new Date(e.now() + 9 * 3600000).toISOString().slice(0, 10);
    const p = e.one("SELECT daily_pack FROM players WHERE id=?", player);
    if (p.daily_pack === day)
      fail(
        "You already claimed today’s card pack. Come back after midnight KST.",
        409,
      );
    if (!e.catalogStore.summary()[kind])
      fail(
        "This daily pack will be available when its catalogue has cards.",
        409,
      );
    const cards = [];
    const context = {};
    for (let i = 0; i < 5; i++)
      cards.push(e.catalogStore.draw(kind, e.rand, 100, new Set(), context));
    const outcome = e.grantDrawnPack(player, cards, "Daily pack");
    e.run("UPDATE players SET daily_pack=? WHERE id=?", day, player);
    return {
      message: "Your daily pack is here!",
      credits: outcome.autoSoldCredits,
      autoSoldCount: outcome.autoSoldCount,
      autoSoldCredits: outcome.autoSoldCredits,
      balance: outcome.balance,
      kind,
      cards: outcome.cards,
      opening: outcome.opening,
    };
  }
  buyout(player, id) {
    const e = this.e,
      a = e.one("SELECT * FROM auctions WHERE id=?", integer(id, 1));
    if (!a?.seller || !a.buyout || a.closed || a.ends <= e.now() || a.paid)
      fail("This auction is not available for buyout.", 409);
    if (a.seller === player) fail("You cannot buy your own auction.");
    e.assertAccountUnlocked(a.seller);
    if(a.kind==='song')checkSongBuyer(e,player,a.card);
    const song = a.kind === 'song' ? listedSongNotice(e,a.card) : null;
    const cardName = song?.songName || e.catalogStore.card(a.card)?.name || a.card;
    const sellerName =
      e.one("SELECT COALESCE(display_name,name) AS name FROM players WHERE id=?", a.seller)
        ?.name || a.seller;
    const buyerName =
      e.one("SELECT COALESCE(display_name,name) AS name FROM players WHERE id=?", player)
        ?.name || player;
    e.wallet(
      player,
      -(a.buyout - (a.winner === player ? a.bid : 0)),
      `Auction buyout: ${cardName} from ${sellerName}`,
    );
    if (a.winner && a.winner !== player) {
      e.wallet(a.winner, a.bid, `Buyout: ${cardName} auction bid refund`);
      this.notices.add(
        a.winner,
        `buyout-refund:${a.id}`,
        "outbid",
        a.card,
        a.level,
        a.bid,
        {auctionSection: "user"},
      );
    }
    e.wallet(
      a.seller,
      a.buyout,
      `Player auction sale: ${cardName} to ${buyerName}`,
    );
    this.notices.add(
      a.seller,
      `auction-sale:${a.id}`,
      "auction-sale",
      a.card,
      a.level,
      a.buyout,
      {...song,buyerName,buyout:true},
    );
    this.acquire(player, a.card, a.level, a.extra_copies,a.artwork);
    e.run(
      "UPDATE auctions SET bid=?,winner=?,ends=?,closed=1,paid=1,claimed=1 WHERE id=?",
      a.buyout,
      player,
      e.now(),
      a.id,
    );
    if (a.seller) pruneFavorite(e,a.seller,a.card);
    const notice = this.notices.add(
      player,
      `auction-buyout:${a.id}`,
      "auction-buyout",
      a.card,
      a.level,
      a.buyout,
      song || {},
    );
    return {
      message: "Auction bought out. Card added to your collection.",
      noticeIds: [notice],
      cards: a.kind==="song"?[]:[e.catalogStore.card(a.card)],
      level: a.level,
    };
  }
  acquire(player, card, level = 1, extraCopies = 0, artwork = null) {
    if(card.startsWith('song-listing:'))return releaseSongListing(this.e,player,card);
    const current = this.e.one(
        "SELECT copies,level FROM inventory WHERE player=? AND card=?",
        player,
        card,
      ),
      highest = Math.max(current?.level || 1, level);
    const transferred = artwork && JSON.parse(artwork);
    if (current && level > 1 && (transferred?.separate || (level === MAX_CARD_LEVEL && current.level === MAX_CARD_LEVEL))) {
      saveEnhancedCopy(this.e,player,card,level,artwork,transferred?.upgrader===player ? transferred.spent || 0 : 0);
      if(extraCopies) this.e.addCard(player,card,extraCopies);
      return;
    }
    if (!current && transferred?.separate && transferred.upgrader===player && transferred.spent && level<MAX_CARD_LEVEL) {
      this.e.cardTitles.resetUpgrade(player,card);
      this.e.cardTitles.recordUpgrade(player,card,transferred.spent);
    }
    const total =
        (current ? cardInvestment(current.level) + current.copies - 1 : 0) +
        cardInvestment(level) +
        (extraCopies || 0),
      copies = total - cardInvestment(highest) + 1;
    this.e.run(
      "INSERT INTO inventory(player,card,copies,level,acquired_at) VALUES(?,?,?,?,?) ON CONFLICT(player,card) DO UPDATE SET copies=excluded.copies,level=excluded.level",
      player,
      card,
      copies,
      highest,
      this.e.now(),
    );
    receiveMineCard(this.e,player,card,current,level,artwork && JSON.parse(artwork).wear);
    receiveArtwork(this.e,player,card,artwork,current?.level>=MAX_CARD_LEVEL);
    if(!current)noteCharacter(this.e,player,card);
  }
  take(player, id, variant, { escrow = false, expectedCompanion } = {}) {
    const e = this.e,
      item = e.one(
        "SELECT * FROM inventory WHERE player=? AND card=?",
        player,
        id,
      );
    if (!item) fail("You do not own that card.");
    if (item.protected)
      fail(
        "This card is protected. Unprotect it before selling, listing or fusion.",
        409,
      );
    if (typeof variant === 'string' && variant.startsWith('copy:')) {
      const copy = findEnhancedCopy(e,player,id,variant);
      settleRemovedMineCopy(e,player,id,variant);
      e.run('DELETE FROM enhanced_copies WHERE player=? AND card=? AND id=?',player,id,variant);
      return copy.level;
    }
    if (!["extra", "card"].includes(variant))
      fail("Choose an extra copy or the enhanced card.");
    if (variant === "extra") {
      if (item.copies < 2) fail("No extra copy is available.");
      settleRemovedMineCopy(e,player,id,spareMineCopy(item.copies-1));
      e.run(
        "UPDATE inventory SET copies=copies-1 WHERE player=? AND card=?",
        player,
        id,
      );
      return 1;
    }
    // Listing the base promotes the highest-level spare. A stale picker must
    // never silently list the promoted card in place of the previous base.
    const replacement = e.one('SELECT * FROM enhanced_copies WHERE player=? AND card=? ORDER BY level DESC,rowid LIMIT 1',player,id);
    if (expectedCompanion && replacement?.id !== expectedCompanion)
      fail('This copy is no longer in the same collection slot. Refresh and choose again.',409);
    if (replacement) {
      if (item.level === 1) e.run('UPDATE pack_result_items SET remaining=remaining-1 WHERE player=? AND card=? AND remaining>0',player,id);
      takeMineBase(e,player,id,1);
      // Passing through level one clears artwork belonging to the outgoing base.
      e.run('UPDATE inventory SET level=1 WHERE player=? AND card=?',player,id);
      e.run('UPDATE inventory SET level=? WHERE player=? AND card=?',replacement.level,player,id);
      promoteMineCopy(e,player,id,replacement.id,cardWear(e,player,id,replacement.id,item.copies));
      e.run('DELETE FROM enhanced_copies WHERE player=? AND card=? AND id=?',player,id,replacement.id);
      e.run('DELETE FROM profile_showcase WHERE player=? AND card=?',player,id);
      if(replacement.showcase_position!=null)
        e.run('INSERT INTO profile_showcase VALUES(?,?,?)',player,id,replacement.showcase_position);
      e.cardTitles.resetUpgrade(player,id);
      if (replacement.level<MAX_CARD_LEVEL && replacement.spent) e.cardTitles.recordUpgrade(player,id,replacement.spent);
      receiveArtwork(e,player,id,replacement.artwork,false);
      return item.level;
    }
    takeMineBase(e,player,id,item.copies);
    if (item.copies > 1)
      e.run(
        "UPDATE inventory SET copies=copies-1,level=1 WHERE player=? AND card=?",
        player,
        id,
      );
    else {
      e.run("DELETE FROM inventory WHERE player=? AND card=?", player, id);
      if (!escrow) pruneFavorite(e,player,id);
      e.run(
        "UPDATE players SET avatar_card=NULL WHERE id=? AND avatar_card=?",
        player,
        id,
      );
      e.run(
        "DELETE FROM profile_showcase WHERE player=? AND card=?",
        player,
        id,
      );
    }
    return item.level;
  }
  tick(start = MONDAY + Math.floor((this.e.now() - MONDAY) / WEEK) * WEEK) {
    const e = this.e,
      now = e.now();
    for (const a of e.all(
      "SELECT * FROM auctions WHERE seller IS NOT NULL AND ends<=? AND paid=0",
      now,
    )) {
      if (a.winner) {
        const song = a.kind === 'song' ? listedSongNotice(e,a.card) : null;
        const cardName = song?.songName || e.catalogStore.card(a.card)?.name || a.card;
        const winnerName =
          e.one(
            "SELECT COALESCE(display_name,name) AS name FROM players WHERE id=?",
            a.winner,
          )?.name || a.winner;
        e.wallet(
          a.seller,
          a.bid,
          `Player auction sale: ${cardName} to ${winnerName}`,
        );
        this.notices.add(
          a.seller,
          `auction-sale:${a.id}`,
          "auction-sale",
          a.card,
          a.level,
          a.bid,
          {...song,buyerName: winnerName},
        );
        e.run("UPDATE auctions SET paid=1,closed=1 WHERE id=?", a.id);
        pruneFavorite(e,a.seller,a.card);
      } else {
        this.acquire(a.seller, a.card, a.level, a.extra_copies,a.artwork);
        e.run("UPDATE auctions SET paid=1,closed=1,claimed=1 WHERE id=?", a.id);
      }
    }
    if (this.community.active()) {
      return Math.min(
        this.community.tick(),
        e.one(
          "SELECT min(ends) AS ends FROM auctions WHERE seller IS NOT NULL AND ends>? AND paid=0",
          now,
        )?.ends || Infinity,
      );
    }
    if (!e.one("SELECT id FROM weekly_shop WHERE starts=? LIMIT 1", start))
      this.seedShop(start, start + WEEK);
    else this.refillShop(start, start + WEEK);
    return (
      e.one(
        "SELECT min(ends) AS ends FROM auctions WHERE seller IS NOT NULL AND ends>? AND paid=0",
        now,
      )?.ends || Infinity
    );
  }
  seedShop(start, ends) {
    const e = this.e,
      summary = e.catalogStore.summary(),
      total = summary.character + summary.seiyuu;
    if (total < 10) return;
    const chosen = { character: new Set(), seiyuu: new Set() },
      contexts = { character: {}, seiyuu: {} };
    for (let i = 0; i < 10; i++) {
      const availableCharacters = summary.character - chosen.character.size;
      const kind =
        e.rand(total - i) < availableCharacters ? "character" : "seiyuu";
      const c = e.catalogStore.draw(
        kind,
        e.rand,
        100,
        chosen[kind],
        contexts[kind],
      );
      chosen[kind].add(c.id);
      e.run(
        "INSERT INTO weekly_shop(card,kind,price,starts,ends) VALUES(?,?,?,?,?)",
        c.id,
        kind,
        SHOP_PRICES[c.rarity || "Pending"],
        start,
        ends,
      );
    }
  }
  refillShop(start, ends, avoid = null) {
    const e = this.e;
    const current = e.all(
      "SELECT card FROM weekly_shop WHERE ends>? AND buyer IS NULL ORDER BY id LIMIT 10",
      e.now(),
    );
    const summary = e.catalogStore.summary();
    if (current.length >= 10 || summary.total < 10) return;
    const excluded = new Set(current.map((s) => s.card));
    const chosen = { character: new Set(), seiyuu: new Set() },
      contexts = { character: {}, seiyuu: {} };
    const cards = e.catalogStore.cards([...excluded, avoid]);
    for (const c of cards)
      if (c.active !== 0 && excluded.has(c.id)) chosen[c.kind].add(c.id);
    const skipped = cards.find((c) => c.id === avoid && c.active !== 0);
    while (excluded.size < 10) {
      const blocked = {
        character: new Set(chosen.character),
        seiyuu: new Set(chosen.seiyuu),
      };
      const remaining =
        summary.total - blocked.character.size - blocked.seiyuu.size;
      if (skipped && remaining > 1) blocked[skipped.kind].add(avoid);
      const characters = summary.character - blocked.character.size,
        total = characters + summary.seiyuu - blocked.seiyuu.size;
      if (!total) break;
      const kind = e.rand(total) < characters ? "character" : "seiyuu";
      const c = e.catalogStore.draw(
        kind,
        e.rand,
        100,
        blocked[kind],
        contexts[kind],
      );
      e.run(
        "INSERT INTO weekly_shop(card,kind,price,starts,ends) VALUES(?,?,?,?,?)",
        c.id,
        c.kind,
        SHOP_PRICES[c.rarity || "Pending"],
        start,
        ends,
      );
      excluded.add(c.id);
      chosen[c.kind].add(c.id);
    }
  }
  refreshAuctions() {
    const e = this.e,
      now = e.now(),
      start = MONDAY + Math.floor((now - MONDAY) / WEEK) * WEEK;
    const before = e.catalogStore.summary();
    if (before.character < 5 || before.seiyuu < 5)
      fail(
        "At least five cards of each type are needed to refresh the selections.",
        409,
      );
    const lots = e.all(
      "SELECT * FROM auctions WHERE seller IS NULL AND ends>? AND closed=0",
      now,
    );
    let refunded = 0;
    for (const a of lots) {
      if (a.winner && a.bid) {
        e.wallet(a.winner, a.bid, "Weekly selection refresh: auction refund");
        refunded += a.bid;
      }
      e.run(
        "UPDATE auctions SET closed=1,claimed=1,ends=? WHERE id=?",
        now,
        a.id,
      );
    }
    if (this.community.active()) this.community.auctions();
    else e.seedCommunityAuctions(start);
    return {
      message:
        "Community auctions refreshed. Active community bids refunded; shop, player listings and owned cards preserved.",
      refunded,
      auctionIds: e
        .all(
          "SELECT id FROM auctions WHERE seller IS NULL AND closed=0 AND ends>? ORDER BY id",
          now,
        )
        .map((x) => x.id),
      shopIds: e
        .all("SELECT id FROM weekly_shop WHERE ends>? ORDER BY id", now)
        .map((x) => x.id),
    };
  }
  refreshWeekly() {
    const result = this.refreshAuctions(),
      e = this.e,
      now = e.now();
    const start = MONDAY + Math.floor((now - MONDAY) / WEEK) * WEEK;
    if (this.community.active()) this.community.refreshFlashStock(now);
    else {
      e.run("UPDATE weekly_shop SET ends=? WHERE ends>?", now, now);
      this.seedShop(start, start + WEEK);
    }
    return {
      ...result,
      message:
        "Weekly community auctions and shop refreshed. Active community bids refunded; player listings and owned cards preserved.",
      shopIds: e
        .all("SELECT id FROM weekly_shop WHERE ends>? ORDER BY id", now)
        .map((x) => x.id),
    };
  }
  premiumDraw(kind, context = {}) {
    context.pool ||= premiumPool(this.e.catalogStore.pool(kind).cards);
    return drawPremium(context.pool, this.e.rand);
  }
  specialDraw(kind,context={}){
    context.specialPool ||= specialPool(this.e.catalogStore.pool(kind).cards);
    return drawSpecialPack(context.specialPool,this.e.rand);
  }
  action(player, action, b) {
    const e = this.e,
      now = e.now();
    const trade = this.trades.action(player, action, b);
    if (trade) return trade;
    const managed = this.cards.action(player, action, b);
    if (managed) return managed;
    if (action === "notice-seen") return this.notices.seen(player, b.ids);
    if (action === "special-pack-seen") {
      this.specialPack.markSeen(player);
      return { ok: true, message: "Special pack marked seen." };
    }
    const pachinko = this.pachinko.action(player, action, b);
    if (pachinko) return pachinko;
    const gem = this.gem.action(player, action, b);
    if (gem) return gem;
    const horse = this.horse.action(player, action, b);
    if (horse) return horse;
    const mahjong = this.mahjong.action(player, action, b);
    if (mahjong) return mahjong;
    if (action === "auction-notice") {
      const a = e.one(
        "SELECT * FROM auctions WHERE id=?",
        integer(b.auction, 1),
      );
      if (!a || a.winner !== player || a.ends > now || a.claimed)
        fail("This auction win is not available.", 409);
      e.run("UPDATE auctions SET notified=1 WHERE id=?", a.id);
      return { message: "Auction win notification seen." };
    }
    if (action === "alchemy-target") return this.alchemy.target(player, b);
    if (action === "alchemy-feed")
      return b.materials !== undefined
        ? this.alchemy.refineBatch(player, b)
        : this.alchemy.refine(player, b);
    if (action === "card-favorite") return this.wishlist.setFavorite(player, b);
    if (action === "wishlist") return this.wishlist.change(player, b);
    if (action === "wishlist-order") return this.wishlist.reorder(player, b);
    if (action === "collection-order")
      return this.wishlist.reorderCollection(player, b);
    if (action === "alchemy-draw") return this.alchemy.draw(player, b);
    if (action === "sell-instant") {
      const id = text(b.card, 100),
        c = e.catalogStore.card(id);
      if (!c) fail("Unknown card.");
      const item = e.one(
        "SELECT * FROM inventory WHERE player=? AND card=?",
        player,
        id,
      );
      if (!item) fail("You do not own that card.");
      const variant = b.variant || "extra";
      const level = variant === "extra" ? 1 : variant === "card" ? item.level : findEnhancedCopy(e,player,id,text(variant)).level;
      const price = instantSalePrice(c, level);
      if (
        b.expectedPrice !== price ||
        b.expectedRarity !== (c.rarity || "Pending") ||
        b.expectedLevel !== level
      )
        fail(
          "This card’s rarity, level or sale value changed. Refresh and review the new price.",
          409,
        );
      this.take(player, id, variant, {expectedCompanion:b.expectedCompanion});
      e.wallet(
        player,
        price,
        "Instant card sale: " + c.name + " · Lv. " + level,
      );
      return {
        message: "Card sold for " + price.toLocaleString("en-US") + " credits.",
        price,
        card: id,
        level,
      };
    }
    if (action === "daily-pack") return this.dailyPack(player, b.kind, b.tier);
    if (action === "pin-anime") return this.anime.pin(player, b);
    if (action === "pinned-anime-order")
      return this.anime.reorderPinned(player, b);
    if (action === "buyout") return this.buyout(player, b.auction);
    if (action === "showcase-slots") {
      const slots = e.player(player).showcase_slots,
        quantity = integer(b.quantity, 1, MAX_SPOTLIGHTS);
      if (b.expectedSlots !== slots)
        fail("Your showcase slots changed. Review the purchase again.", 409);
      if (slots + quantity > MAX_SPOTLIGHTS)
        fail("Your showcase can hold up to " + MAX_SPOTLIGHTS + " slots.");
      e.wallet(player, -quantity * 100, "Showcase slots: " + quantity);
      e.run(
        "INSERT INTO showcase_capacity VALUES(?,?) ON CONFLICT(player) DO UPDATE SET slots=excluded.slots",
        player,
        slots + quantity,
      );
      return {
        message:
          quantity +
          " showcase slot" +
          (quantity === 1 ? "" : "s") +
          " unlocked.",
        slots: slots + quantity,
      };
    }
    if (action === "showcase") {
      if (b.expectedCards !== undefined) {
        if (
          !Array.isArray(b.expectedCards) ||
          b.expectedCards.length > MAX_SPOTLIGHTS ||
          b.expectedCards.some(
            (id) => typeof id !== "string" || id.length > 100,
          )
        )
          fail("Invalid saved showcase order.");
        const current = showcaseRows(e, player).map((row) => row.copy || row.card);
        if (JSON.stringify(current) !== JSON.stringify(b.expectedCards))
          fail(
            "Your showcase changed. Close this window and refresh your profile before arranging it again.",
            409,
          );
      }
      if (
        !Array.isArray(b.cards) ||
        b.cards.length > MAX_SPOTLIGHTS ||
        new Set(b.cards).size !== b.cards.length
      )
        fail("Choose up to " + MAX_SPOTLIGHTS + " different owned cards.");
      for (const key of b.cards) {
        const id = text(key, 100);
        const owned = id.startsWith("copy:")
          ? e.one("SELECT 1 FROM enhanced_copies WHERE player=? AND id=?", player, id)
          : e.one("SELECT 1 FROM inventory WHERE player=? AND card=? AND copies>0", player, id);
        if (!owned) fail("Showcase cards must be in your collection.");
      }
      if (b.cards.length > e.player(player).showcase_slots)
        fail(
          "Buy more showcase slots from My Profile before adding another card.",
          409,
        );
      e.run("DELETE FROM profile_showcase WHERE player=?", player);
      e.run("UPDATE enhanced_copies SET showcase_position=NULL WHERE player=? AND showcase_position IS NOT NULL", player);
      b.cards.forEach((id, i) => {
        if (id.startsWith("copy:"))
          e.run("UPDATE enhanced_copies SET showcase_position=? WHERE player=? AND id=?", i, player, id);
        else e.run("INSERT INTO profile_showcase VALUES(?,?,?)", player, id, i);
      });
      return { message: "Profile showcase updated." };
    }
    if (action === "reprice-listing") {
      const listing = e.one("SELECT * FROM market_listings WHERE id=? AND seller=? AND status='open'", integer(b.listing,1), player);
      if (!listing || listing.price !== b.expectedPrice) fail('The listing changed. Refresh and try again.',409);
      const price = integer(b.price,1,1000000);
      if (price === listing.price) fail('Choose a different price.');
      this.consumeRelist(player,this.listingKey(listing),false);
      // Rotate the listing ID so even an older client cannot buy at a stale quote.
      e.run("UPDATE market_listings SET status='cancelled' WHERE id=?",listing.id);
      e.run('INSERT INTO market_listings(seller,card,kind,level,price,created,extra_copies,artwork) VALUES(?,?,?,?,?,?,?,?)',
        player,listing.card,listing.kind,listing.level,price,now,listing.extra_copies,listing.artwork);
      return {message:'Listing price updated.'};
    }
    if (action === "list-card") {
      const venue = b.venue;
      if (!["auction", "shop"].includes(venue))
        fail("Choose Auction or Marketplace.");
      const active = e.one(
        "SELECT (SELECT count(*) FROM market_listings WHERE seller=? AND status='open')+(SELECT count(*) FROM auctions WHERE seller=? AND paid=0) AS n",
        player,
        player,
      ).n;
      if (active >= 20 && !e.player(player).donator) fail("You can have up to 20 open listings.");
      const song=b.song!==undefined;
      const id=song?lockSongListing(e,player,b.song,b.unprotect):text(b.card,100);
      const c=song?{kind:'song'}:e.catalogStore.card(id);
      if (!c) fail("Unknown card.");
      const price = integer(b.price, 1, 1000000);
      const hours = b.hours ?? (b.days ?? 3) * 24;
      if (venue === "auction") integer(hours, 1, 168);
      const buyout =
        venue !== "auction" || b.buyout == null || b.buyout === ""
          ? null
          : integer(song && typeof b.buyout==='string' && /^\d+$/.test(b.buyout) ? Number(b.buyout) : b.buyout, price, 1000000);
      const variant = b.variant || "extra";
      this.consumeRelist(player,this.listingKey({kind:c.kind,card:id}),true);
      const artwork = song?null:transferCardState(e,player,id,variant);
      const level = song?1:this.take(player,id,variant,{escrow:true,expectedCompanion:b.expectedCompanion});
      if (venue === "shop")
        e.run(
          "INSERT INTO market_listings(seller,card,kind,level,price,created,artwork) VALUES(?,?,?,?,?,?,?)",
          player,
          id,
          c.kind,
          level,
          price,
          now,
          artwork,
        );
      else
        e.run(
          "INSERT INTO auctions(card,kind,starts,ends,seller,level,reserve,buyout,artwork) VALUES(?,?,?,?,?,?,?,?,?)",
          id,
          c.kind,
          now,
          now + hours * 3600000,
          player,
          level,
          price,
          buyout,
          artwork,
        );
      return {
        message:
          song ? "Song listed." : venue === "shop"
            ? "Card listed in the User Marketplace."
            : "Card listed in User Auctions.",
      };
    }
    if (action === "cancel-listing") {
      const id = integer(b.listing, 1);
      if (b.venue === "shop") {
        const l = e.one(
          "SELECT * FROM market_listings WHERE id=? AND seller=? AND status='open'",
          id,
          player,
        );
        if (!l) fail("This listing cannot be withdrawn.", 409);
        this.noteWithdrawal(player,l);
        this.acquire(player, l.card, l.level, l.extra_copies,l.artwork);
        e.run("UPDATE market_listings SET status='cancelled' WHERE id=?", id);
      } else if (b.venue === "auction") {
        const a = e.one(
          "SELECT * FROM auctions WHERE id=? AND seller=? AND ends>? AND paid=0",
          id,
          player,
          now,
        );
        if (!a || a.winner)
          fail("An auction can only be withdrawn before its first bid.", 409);
        this.noteWithdrawal(player,a);
        this.acquire(player, a.card, a.level, a.extra_copies,a.artwork);
        e.run(
          "UPDATE auctions SET closed=1,claimed=1,paid=1,ends=? WHERE id=?",
          now,
          id,
        );
      } else fail("Unknown listing type.");
      return {
        message: "Listing withdrawn.",
      };
    }
    if (action === "buy-listing") {
      const l = e.one(
        "SELECT * FROM market_listings WHERE id=? AND status='open'",
        integer(b.listing, 1),
      );
      if (!l) fail("This card has already sold or been withdrawn.", 409);
      if (b.expectedPrice != null && b.expectedPrice !== l.price) fail("The price changed. Refresh the listing before buying.",409);
      if (l.seller === player) fail("You cannot buy your own listing.");
      e.assertAccountUnlocked(l.seller);
      if(l.kind==='song')checkSongBuyer(e,player,l.card);
      const song = l.kind === 'song' ? listedSongNotice(e,l.card) : null;
      const cardName = song?.songName || e.catalogStore.card(l.card)?.name || l.card;
      const sellerName =
        e.one("SELECT COALESCE(display_name,name) AS name FROM players WHERE id=?", l.seller)
          ?.name || l.seller;
      const buyerName =
        e.one("SELECT COALESCE(display_name,name) AS name FROM players WHERE id=?", player)
          ?.name || player;
      e.wallet(player, -l.price, `Marketplace purchase: ${cardName} from ${sellerName}`);
      e.wallet(l.seller, l.price, `Marketplace sale: ${cardName} to ${buyerName}`);
      this.notices.add(
        l.seller,
        `market-sale:${l.id}`,
        "market-sale",
        l.card,
        l.level,
        l.price,
        {...song,buyerName},
      );
      this.acquire(player, l.card, l.level, l.extra_copies,l.artwork);
      e.run(
        "UPDATE market_listings SET status='sold',buyer=?,sold_at=? WHERE id=?",
        player,
        now,
        l.id,
      );
      if (l.kind === "song") {
        const {id,balance,earned,wallet_revision} = e.player(player);
        return {message:"Song purchased.", cards:[], level:l.level,
          songPurchase:{id,balance,earned,wallet_revision}};
      }
      pruneFavorite(e,l.seller,l.card);
      return {
        message: "Card purchased and added to your collection.",
        cards: [e.catalogStore.card(l.card)],
        level: l.level,
      };
    }
    if (action === "shop-buy") {
      const s = e.one(
        "SELECT * FROM weekly_shop WHERE id=? AND ends>? AND buyer IS NULL",
        integer(b.slot, 1),
        now,
      );
      if (!s || s.starts > now)
        fail("This shop card is sold out or expired.", 409);
      e.wallet(
        player,
        -s.price,
        (this.community.active() ? "Flash shop: " : "Weekly shop: ") + s.card,
      );
      this.acquire(player, s.card);
      e.run("UPDATE weekly_shop SET buyer=? WHERE id=?", player, s.id);
      if (this.community.active())
        this.community.refill(s.starts, s.ends, s.card);
      else this.refillShop(s.starts, s.ends, s.card);
      return {
        message: "Shop card added to your collection.",
        cards: [e.catalogStore.card(s.card)],
        level: 1,
      };
    }
    if (action === "gamble")
      fail("Coin Flip has been replaced by Roulette.", 410);
    return null;
  }
  listingKey(listing) {
    if (listing.kind !== 'song') return listing.card;
    const row = this.e.one('SELECT min(a.alias) AS alias FROM song_listed l JOIN songbook_alias a ON a.player=l.seller AND a.owned=l.owned WHERE l.token=?', listing.card);
    if (!row?.alias) fail('This song listing has changed.', 409);
    return 'song:' + row.alias;
  }
  consumeRelist(seller, card, withdrawn) {
    const e = this.e, now = e.now();
    const row = e.one('SELECT pending,last FROM market_relist WHERE seller=? AND card=?', seller, card);
    if (withdrawn && !row?.pending) return;
    if (row?.last != null && now < row.last + 86400000)
      fail('You can relist this title again at ' + new Date(row.last + 86400000).toISOString() + '.', 409);
    e.run('INSERT INTO market_relist(seller,card,last) VALUES(?,?,?) ON CONFLICT(seller,card) DO UPDATE SET last=excluded.last,pending=pending-?', seller,card,now,Number(withdrawn));
  }
  noteWithdrawal(seller, listing) {
    this.e.run('INSERT INTO market_relist(seller,card,pending) VALUES(?,?,1) ON CONFLICT(seller,card) DO UPDATE SET pending=pending+1',seller,this.listingKey(listing));
  }
  market(
    venue = "shop",
    kind = "character",
    page = 1,
    options = {},
    player = null,
  ) {
    integer(page, 1, 10000);
    const sort = options.sort || "newest",
      wishlistOnly = options.wishlistOnly === true,
      favoritesOnly = options.favoritesOnly === true,
      friendsOnly = options.friendsOnly === true,
      queryText = String(options.query || "")
        .trim()
        .slice(0, 100);
    if (
      !["shop", "auction"].includes(venue) ||
      !["character", "seiyuu", "both"].includes(kind) ||
      !MARKET_SORTS.some(([v]) => v === sort) ||
      (venue === "shop" && sort.startsWith("ending"))
    )
      fail("Unknown marketplace filter.");
    if ((sort === "wishlist" || wishlistOnly) && !player)
      fail("Sign in to use your wishlist.", 401);
    if (favoritesOnly && !player) fail("Sign in to filter by favorites.", 401);
    const e = this.e,
      auction = venue === "auction",
      alias = auction ? "a" : "l";
    const friendScope = e.friends.filter(alias + ".seller", player, friendsOnly);
    const args = [
      player || "",
      ...(auction ? [e.now()] : []),
      ...(kind === "both" ? [] : [kind]),
      ...(favoritesOnly ? [JSON.stringify(this.wishlist.favorites(player))] : []),
      ...friendScope.args,
    ];
    const select = auction
      ? "SELECT a.*,COALESCE(p.display_name,p.name) AS seller_name,COALESCE(w.display_name,w.name) AS winner_name"
      : "SELECT l.*,COALESCE(p.display_name,p.name) AS seller_name";
    const query =
      select +
      ",EXISTS(SELECT 1 FROM card_wishlist wish WHERE wish.player=? AND wish.card=" +
      alias +
      ".card) AS is_wishlisted FROM " +
      (auction ? "auctions a" : "market_listings l") +
      " JOIN players p ON p.id=" +
      alias +
      ".seller" +
      (auction ? " LEFT JOIN players w ON w.id=a.winner" : "") +
      " WHERE " +
      (auction ? "a.closed=0 AND a.ends>?" : "l.status='open'") +
      (kind === "both" ? " AND "+alias+".kind IN ('character','seiyuu')" : " AND " + alias + ".kind=?") +
      (wishlistOnly ? " AND is_wishlisted=1" : "") +
      (favoritesOnly ? " AND " + alias + ".card IN (SELECT value FROM json_each(?))" : "") +
      friendScope.sql;
    const price = auction
      ? "CASE WHEN a.bid>0 THEN a.bid ELSE a.reserve END"
      : "l.price";
    const orders = {
      newest: alias + ".id DESC",
      oldest: alias + ".id ASC",
      wishlist: "is_wishlisted DESC," + alias + ".id DESC",
      "price-low": price + " ASC," + alias + ".id DESC",
      "price-high": price + " DESC," + alias + ".id DESC",
      level: alias + ".level DESC," + alias + ".id DESC",
      "level-low": alias + ".level ASC," + alias + ".id DESC",
      ending: "a.ends ASC,a.id DESC",
      "ending-last": "a.ends DESC,a.id DESC",
    };
    let rows, metadata;
    if (queryText || options.rarity || ["rarity", "rarity-low", "name", "name-desc"].includes(sort)) {
      // Resolve only listed card IDs, never the full catalogue, before paging.
      rows = e.all(query, ...args);
      metadata = new Map(
        e.catalogStore
          .cards([...new Set(rows.map((l) => l.card))])
          .map((c) => [c.id, c]),
      );
      if (options.rarity) rows = rows.filter(row => (metadata.get(row.card)?.rarity || "Pending") === options.rarity);
      if (queryText) {
        const matches = cardMatcher(queryText, options.strict);
        rows = rows.filter((l) =>
          matches(metadata.get(l.card), l.seller_name),
        );
      }
      rows = sortMarketItems(rows, metadata, sort).slice(
        (page - 1) * 40,
        page * 40 + 121,
      );
    } else
      rows = e.all(
        query + " ORDER BY " + orders[sort] + " LIMIT 161 OFFSET ?",
        ...args,
        (page - 1) * 40,
      );
    const items = rows.slice(0, 40);
    addListingMineStatus(e, items);
    return {
      items,
      page,
      sort,
      wishlistOnly,
      query: queryText,
      through: page - 1 + Math.ceil(rows.length / 40), hasMore: rows.length > 40,
      cards: metadata
        ? [...new Set(items.map((l) => l.card))]
            .map((id) => metadata.get(id))
            .filter(Boolean)
        : e.catalogStore.cards([...new Set(items.map((l) => l.card))]),
    };
  }
  rankings(metric = "earned", page = 1, viewer = null, friendsOnly = false) {
    integer(page, 1, 10000);
    if (
      !["earned", "balance", "gambling_won", "gambling_lost"].includes(metric)
    )
      fail("Unknown ranking.");
    const expression = {
      earned: "p.earned",
      balance: "p.balance",
      gambling_won: "COALESCE(g.net,0)",
      gambling_lost: "COALESCE(g.net,0)",
    }[metric];
    const gambling = metric.startsWith("gambling_");
    const direction = metric === "gambling_lost" ? "ASC" : "DESC";
    const scope = this.e.friends.filter("p.id", viewer, friendsOnly, true);
    const rows = this.e.all(
      `SELECT p.id,COALESCE(p.display_name,p.name) AS name,p.avatar_card,p.avatar_crop,(SELECT level FROM inventory i WHERE i.player=p.id AND i.card=p.avatar_card) AS avatar_level,CASE WHEN COALESCE(p.private_balance,0)=1 THEN NULL ELSE p.earned END AS earned,CASE WHEN COALESCE(p.private_balance,0)=1 THEN NULL ELSE p.balance END AS balance,${expression} AS value,RANK() OVER (ORDER BY ${expression} ${direction}) AS rank,COALESCE(g.net,0) AS gambling_net FROM players p LEFT JOIN gambling_totals g ON g.player=p.id WHERE ${gambling ? "g.rounds>0" : expression + ">0 AND COALESCE(p.private_balance,0)=0"}${scope.sql} ORDER BY value ${direction},p.id LIMIT 201 OFFSET ?`,
      ...scope.args,
      (page - 1) * 50,
    );
    return {
      metric,
      page,
      rows: rows.slice(0, 50),
      through: page - 1 + Math.ceil(rows.length / 50), hasMore: rows.length > 50,
      cards: this.e.catalogStore.cards(
        rows
          .slice(0, 50)
          .map((p) => p.avatar_card)
          .filter(Boolean),
      ),
    };
  }
  completion(player) {
    const e = this.e;
    const rows = e.all(`WITH holdings(card) AS (
      SELECT card FROM inventory WHERE player=?
      UNION SELECT card FROM market_listings WHERE seller=? AND status='open'
      UNION SELECT card FROM auctions WHERE seller=? AND paid=0
      UNION SELECT card FROM trade_listings WHERE seller=? AND status='open'
      UNION SELECT COALESCE(c.card,o.card) FROM trade_offers o LEFT JOIN trade_offer_cards c ON c.offer=o.id WHERE o.proposer=? AND o.status='open'
    )
    SELECT COALESCE(c.kind, CASE WHEN h.card GLOB 'mal-person-*' THEN 'seiyuu' ELSE 'character' END) AS item_kind, count(*) AS n
    FROM holdings h LEFT JOIN catalog c ON c.id=h.card
    WHERE h.card IS NOT NULL AND h.card NOT GLOB 'song-listing:*' GROUP BY item_kind`,
      player, player, player, player, player);
    const counts = { character: 0, seiyuu: 0 };
    for (const row of rows) counts[row.item_kind] = row.n;
    const summary = e.catalogStore.summary(),
      out = {};
    for (const kind of ["character", "seiyuu"])
      out[kind] = {
        owned: counts[kind],
        total: summary[kind],
        percent: summary[kind]
          ? Math.min(100, (counts[kind] * 100) / summary[kind])
          : 0,
      };
    return out;
  }
  resetPlayer(player) {
    const e = this.e;
    e.run("DELETE FROM card_alchemy WHERE player=?", player);
    e.run("DELETE FROM alchemy_bop_xp WHERE player=?", player);
    e.run("DELETE FROM alchemy_targets WHERE player=?", player);
    e.run("DELETE FROM card_favorites WHERE player=?", player);
    e.run("DELETE FROM card_wishlist WHERE player=?", player);
    this.trades.resetPlayer(player);
    // A paid auction prize belongs to its winner even if the seller resets before claim.
    for(const lot of e.all("SELECT id,winner,card FROM auctions WHERE seller=? AND kind='song' AND paid=1 AND claimed=0 AND winner IS NOT NULL",player)){
      releaseSongListing(e,lot.winner,lot.card);
      e.run('UPDATE auctions SET claimed=1 WHERE id=?',lot.id);
    }
    e.run('DELETE FROM song_listed WHERE seller=?',player);
    for (const a of e.all(
      "SELECT * FROM auctions WHERE seller=? AND paid=0",
      player,
    )) {
      if (a.winner && a.winner !== player)
        e.wallet(a.winner, a.bid, "Seller reset: auction refund");
      e.run("DELETE FROM auctions WHERE id=?", a.id);
    }
    e.run(
      "UPDATE market_listings SET status='cancelled' WHERE seller=? AND status='open'",
      player,
    );
    e.run("DELETE FROM gambling_rounds WHERE player=?", player);
    e.run("DELETE FROM mahjong_games WHERE player=?", player);
    e.run("DELETE FROM gem_games WHERE player=?", player);
    e.run("DELETE FROM horse_games WHERE player=?", player);
    e.run("DELETE FROM pachinko_games WHERE player=?", player);
    e.run("DELETE FROM player_notices WHERE player=?", player);
    e.run("DELETE FROM profile_showcase WHERE player=?", player);
    e.run("DELETE FROM showcase_slots WHERE player=?", player);
    e.run("DELETE FROM showcase_capacity WHERE player=?", player);
    e.run("DELETE FROM profile_anime WHERE player=?", player);
  }
}
const SCHEMA = `
CREATE TABLE IF NOT EXISTS pack_auto_sales(id TEXT PRIMARY KEY,player TEXT NOT NULL,card TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>=0),created INTEGER NOT NULL,cancelled INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS pack_auto_sales_player ON pack_auto_sales(player);
CREATE TABLE IF NOT EXISTS market_listings(id INTEGER PRIMARY KEY AUTOINCREMENT,seller TEXT NOT NULL,card TEXT NOT NULL,kind TEXT NOT NULL,level INTEGER NOT NULL,price INTEGER NOT NULL,created INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'open',buyer TEXT,sold_at INTEGER);
CREATE INDEX IF NOT EXISTS listings_open ON market_listings(status,kind,id);
CREATE TABLE IF NOT EXISTS market_relist(seller TEXT NOT NULL,card TEXT NOT NULL,pending INTEGER NOT NULL DEFAULT 0,last INTEGER,PRIMARY KEY(seller,card));
CREATE INDEX IF NOT EXISTS listings_seller ON market_listings(seller,status);
CREATE TABLE IF NOT EXISTS songbook_notes(player TEXT PRIMARY KEY,balance INTEGER NOT NULL CHECK(balance>=0));
CREATE TABLE IF NOT EXISTS weekly_shop(id INTEGER PRIMARY KEY AUTOINCREMENT,card TEXT NOT NULL,kind TEXT NOT NULL,price INTEGER NOT NULL,starts INTEGER NOT NULL,ends INTEGER NOT NULL,buyer TEXT,base_price INTEGER,discount_percent INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS shop_week ON weekly_shop(starts,kind);
CREATE INDEX IF NOT EXISTS shop_open ON weekly_shop(ends,id) WHERE buyer IS NULL;
CREATE TABLE IF NOT EXISTS gambling_rounds(id INTEGER PRIMARY KEY AUTOINCREMENT,player TEXT NOT NULL,game TEXT NOT NULL,stake INTEGER NOT NULL,payout INTEGER NOT NULL,net INTEGER NOT NULL,outcome TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS gambling_player ON gambling_rounds(player,id);
CREATE TABLE IF NOT EXISTS showcase_slots(player TEXT PRIMARY KEY,slots INTEGER NOT NULL CHECK(slots BETWEEN 0 AND 20));
CREATE TABLE IF NOT EXISTS patreon_oauth(player TEXT PRIMARY KEY,state TEXT UNIQUE NOT NULL,session TEXT NOT NULL,expires INTEGER NOT NULL,back TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS patreon_links(player TEXT PRIMARY KEY,uid TEXT UNIQUE NOT NULL,member_id TEXT UNIQUE,tokens TEXT,valid_until INTEGER NOT NULL,due INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS patreon_active ON patreon_links(valid_until) WHERE valid_until>0;
CREATE INDEX IF NOT EXISTS patreon_due ON patreon_links(due) WHERE tokens IS NOT NULL;
CREATE TABLE IF NOT EXISTS paypal_donator_links(
  ref TEXT PRIMARY KEY,player TEXT NOT NULL,cents INTEGER NOT NULL,created INTEGER NOT NULL,
  subscription TEXT UNIQUE,approval TEXT,closed INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'monthly',order_id TEXT
);
CREATE INDEX IF NOT EXISTS paypal_donator_player_links ON paypal_donator_links(player,created DESC);
CREATE TABLE IF NOT EXISTS paypal_donator_sales(
  sale TEXT PRIMARY KEY,link TEXT,expires INTEGER NOT NULL,revoked INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS paypal_donator_link_expiry ON paypal_donator_sales(link,expires DESC) WHERE revoked=0;
CREATE TABLE IF NOT EXISTS donor_receipts(receipt TEXT PRIMARY KEY,player TEXT NOT NULL,cents INTEGER NOT NULL,granted_at INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS donor_emojis(id TEXT PRIMARY KEY,player TEXT NOT NULL,name TEXT NOT NULL COLLATE NOCASE,image TEXT NOT NULL,UNIQUE(player,name));
CREATE TABLE IF NOT EXISTS login_packs(player TEXT NOT NULL,tier TEXT NOT NULL,quantity INTEGER NOT NULL,PRIMARY KEY(player,tier));
CREATE TABLE IF NOT EXISTS showcase_capacity(player TEXT PRIMARY KEY,slots INTEGER NOT NULL CHECK(slots BETWEEN 30 AND 1000));
CREATE TABLE IF NOT EXISTS profile_showcase(player TEXT NOT NULL,card TEXT NOT NULL,position INTEGER NOT NULL,PRIMARY KEY(player,card));
`;
