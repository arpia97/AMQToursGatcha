import { installEnhancedCopies, withEnhancedCopies, enhanceSpare, takeEnhancementMaterial, showcaseRows } from './enhanced-copies.js';
import { randomIndex } from "../public/random.js";
import {galleryCounts,installCardGallery,refundPortraitOverpayments} from './card-gallery.js';
import { importedPortrait } from "./community-cards.js";
import { installInbox, inboxSummary, saveNoticePreferences } from "./inbox.js";
import { installFavoriteOwnership, ownedCardCopies, pruneFavorite } from "./card-ownership.js";
import { validateAvatarCrop } from "../public/avatar-crop.js";
import { CreditAudit } from "./credit-audit.js";
import { setAccountLock } from "./account-lock.js";
import { migrateTradeDefaults } from "./trade-defaults.js";
import { profileSearchSql } from "./search.js";
import { migrateEnhancements } from "./enhancement-migration.js";
import {
  AUTOSELL_TIERS,
  MAX_CARD_LEVEL,
  MIN_TITLE_UPGRADE_CARDS,
  ENHANCEMENT_REVISION,
  instantSalePrice,
  shouldAutosellRarity,
} from "../public/card-values.js";
import { validFavorites } from "./popularity.js";
import { CardTitles } from "./card-titles.js";
import { restoreTitleVisibilityDefaults } from "./title-visibility.js";
import { Quiz } from "./quiz.js";
import { installAnimeCompletion,noteCharacter } from './anime-completion.js';
import { featuredSong,installSongbook } from "./songbook.js";
import { FlashSongs } from "./flash-songs.js";
import {addCollectionMineStatus,addListingMineStatus,enhanceMineCard,installMine,returnMergeWear} from './credit-mine.js';
import {checkSongBuyer,listedSongNotice} from './song-market.js';
import {installMusic,clearPlayerMusic,featuredPlaylist} from './music.js';
import { Friends } from "./friends.js";
import {
  PICKEM_PARTICIPATION_REWARD,
  PICKEM_WINNER_REWARD,
  PICKEM_WINDOW,
  defaultReward,
} from "../public/site-defaults.js";
import { Catalog } from "./catalog.js";
import { Economy, PREMIUM_RULE } from "./economy.js";
import {installPackResultSales, rememberPackResult, sellPackResult} from "./pack-result-sale.js";
import {SPECIAL_PACK_RULE} from "../public/pack-odds.js";
import { drawAuction, drawFeatured } from "../public/auction-odds.js";
import { PickemEvents } from "./pickem-events.js";
import { pickemOutcome } from "../public/pickem-formats.js";
import { Participation } from "./participation.js";
import { RARITIES } from "../public/card-values.js";
import {
  minimumBid,
  COMMUNITY_AUCTION_MS,
  USER_AUCTION_SNIPE_WINDOW_MS,
} from "../public/community-market-rules.js";
import {
  normalizeQuizHotkeys,
  parseQuizHotkeysJSON,
} from "../public/quiz-hotkeys.js";
// All economic operations run inside one synchronous SQLite transaction.
// The same engine is exercised against real SQLite in tests and Durable Objects in production.
export const WEEK = 7 * 86400000;
const MONDAY = Date.UTC(2026, 0, 5);
export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
export function integer(n, min = 0, max = 100000000) {
  if (!Number.isSafeInteger(n) || n < min || n > max)
    fail(`Enter a whole number from ${min} to ${max}.`);
  return n;
}
export function text(s, max = 160) {
  if (typeof s !== "string" || !s.trim() || s.length > max)
    fail("A valid text value is required.");
  return s.trim();
}
export function randomInt(n) {
  integer(n, 1, 100000000);
  return randomIndex(n);
}
export class Engine {
  constructor(db, transaction, now = () => Date.now(), rand = randomInt) {
    this.db = db;
    this.transaction = transaction;
    this.now = now;
    this.rand = rand;
    for (const statement of SCHEMA.split(";").filter((s) => s.trim()))
      this.run(statement);
    const schemaColumns = new Map();
    for (const [table, column, definition] of [
      ["players", "display_name", "TEXT"],
      ["players", "avatar_card", "TEXT"],
      ["players", "avatar_crop", "TEXT"],
      ["players", "donator_until", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "is_quiz_maker", "INTEGER NOT NULL DEFAULT 0"],
      ["host_access_log", "role", "TEXT NOT NULL DEFAULT 'Host'"],
      ["host_delegations", "hide_title", "INTEGER NOT NULL DEFAULT 0"],
      ["host_delegations", "quiz_alerts", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "is_admin", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "access_reset", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "unverified", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "account_locked", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "autosell_below", "TEXT"],
      ["players", "private_balance", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "private_collection", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "quiz_hotkeys", "TEXT"],
      ["ledger", "reward", "INTEGER NOT NULL DEFAULT 0"],
      ["players", "play_anime_list", "TEXT"],
      ["players", "notice_preferences", "TEXT NOT NULL DEFAULT '{}'"],
      ["players", "notify_friends_quiz", "INTEGER NOT NULL DEFAULT 0"],
      ["inventory", "acquired_at", "INTEGER NOT NULL DEFAULT 0"],
      ["inventory", "protected", "INTEGER NOT NULL DEFAULT 0"],
      ["inventory", "for_trade", "INTEGER NOT NULL DEFAULT 0"],
      ["inventory", "position", "INTEGER"],
      ["catalog", "role", "TEXT NOT NULL DEFAULT 'supporting'"],
      ["catalog", "bulk_role", "TEXT"],
      ["catalog", "series_romaji", "TEXT NOT NULL DEFAULT ''"],
      ["catalog", "searchText", "TEXT NOT NULL DEFAULT ''"],
      ["catalog", "series_english", "TEXT NOT NULL DEFAULT ''"],
      ["catalog", "fixed_rarity", "TEXT"],
    ]) {
      if (!schemaColumns.has(table)) {
        schemaColumns.set(table, new Set(this.all(`PRAGMA table_info(${table})`).map(row => row.name)));
      }
      const columns = schemaColumns.get(table);
      if (!columns.has(column)) {
        this.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
        columns.add(column);
      }
    }
    this.run(
      "INSERT OR IGNORE INTO settings VALUES ('character_price',500),('seiyuu_price',500)",
    );
    this.run("INSERT OR IGNORE INTO settings VALUES ('main_weight',100)");
    this.run(
      "INSERT OR IGNORE INTO settings VALUES ('beta_registration_enabled',1)",
    );
    this.run(
      "UPDATE settings SET value=100 WHERE key='main_weight' AND value!=100",
    );
    for (const sql of [
      "CREATE INDEX IF NOT EXISTS catalog_kind_name ON catalog(kind,active,name COLLATE NOCASE,id)",
      "CREATE INDEX IF NOT EXISTS catalog_kind_id ON catalog(kind,active,id)",
      "CREATE INDEX IF NOT EXISTS catalog_bulk_overrides ON catalog(bulk_role) WHERE bulk_role IS NOT NULL",
      "CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires)",
      "CREATE INDEX IF NOT EXISTS throttle_expiry ON throttle(expires)",
      "CREATE INDEX IF NOT EXISTS players_invite_expiry ON players(invite_expires)",
      "CREATE INDEX IF NOT EXISTS player_earned ON players(earned DESC,id)",
      "CREATE INDEX IF NOT EXISTS inventory_order ON inventory(player,position IS NULL,position,acquired_at DESC,card)",
    ])
      this.run(sql);
    installEnhancedCopies(this);
    this.catalogStore = new Catalog(this);
    this.economy = new Economy(this);
    this.pickemEvents = new PickemEvents(this);
    this.participation = new Participation(this);
    this.friends = new Friends(this);
    this.quiz = new Quiz(this);
    this.creditAudit = new CreditAudit(this);
    this.cardTitles = new CardTitles(this);
    migrateEnhancements(this);
    installFavoriteOwnership(this);
    installPackResultSales(this);
    installSongbook(this);
    this.flashSongs = new FlashSongs(this);
    installCardGallery(this);
    refundPortraitOverpayments(this);
    installAnimeCompletion(this);
    installMusic(this);
    installMine(this);
    this.cardTitles.backfill();
    restoreTitleVisibilityDefaults(this);
    migrateTradeDefaults(this);
    installInbox(this);
    this.run(
      "CREATE INDEX IF NOT EXISTS players_quiz_makers ON players(id) WHERE is_quiz_maker=1",
    );
    this.run(
      "CREATE INDEX IF NOT EXISTS players_admin ON players(is_admin,id)",
    );
    this.run(
      "UPDATE players SET is_admin=0 WHERE is_admin!=0 AND id!='368' AND id NOT IN (SELECT player FROM host_delegations)",
    );
    if (!this.one("SELECT 1 FROM settings WHERE key='quiz_maker_roles_v1'")) {
      this.tx(() => {
        // The two verified canonical accounts previously held delegated Host access.
        for (const id of ["14", "51"]) {
          if (!this.one("SELECT 1 FROM players JOIN host_delegations ON player=id WHERE id=? AND is_admin=1", id)) continue;
          this.setHostAccess("368", {player:id, enabled:false});
          this.run("UPDATE players SET is_quiz_maker=1 WHERE id=?", id);
          this.run("INSERT INTO host_access_log(actor,player,enabled,at,role) VALUES('368',?,1,?,'Quiz Maker')", id, this.now());
        }
        this.run("INSERT INTO settings VALUES ('quiz_maker_roles_v1',1)");
      });
    }
    if (!this.one("SELECT 1 FROM settings WHERE key='zippy_host_grant_v1'")) {
      this.tx(()=>{
        const target=this.one("SELECT id FROM players WHERE id='32' AND lower(COALESCE(display_name,name))='zippy' AND password IS NOT NULL AND account_locked=0 AND unverified=0");
        if (target) {
          this.setHostAccess("368",{player:target.id,enabled:true});
          this.run("UPDATE host_delegations SET hide_title=1,quiz_alerts=1 WHERE player=?",target.id);
        }
        this.run("INSERT INTO settings VALUES ('zippy_host_grant_v1',1)");
      });
    }
  }
  all(sql, ...args) {
    return this.db(sql, ...args);
  }
  one(sql, ...args) {
    return this.all(sql, ...args)[0];
  }
  run(sql, ...args) {
    this.db(sql, ...args);
    if (this.economy?.anime.seriesTotals.size && /\b(character_series|character_appearances)\b/i.test(sql))
      this.economy.anime.seriesTotals.clear();
    const metaOnly =
      /\bcatalog_meta\b/i.test(sql) &&
      !/\b(catalog|catalog_popularity|tenrai_characters|catalog_bulk)\b/i.test(
        sql,
      );
    const housekeeping =
      metaOnly &&
      ["jikan-import", "alias-sync", "series-backfill", "sql-budget"].some(
        (key) => args[0] === key || sql.includes("'" + key + "'"),
      );
    if (
      /\b(catalog|catalog_meta|catalog_popularity|tenrai_characters|catalog_bulk)\b/i.test(
        sql,
      ) &&
      this.catalogStore &&
      !housekeeping
    )
      this.catalogStore.invalidate();
  }
  tx(fn) {
    const catalogRevision = this.catalogStore?.revision || 0;
    try {
      return this.transaction(fn);
    } catch (err) {
      this.economy?.anime.seriesTotals.clear();
      if ((this.catalogStore?.revision || 0) !== catalogRevision)
        this.catalogStore?.invalidate();
      throw err;
    }
  }
  track(source, fn) {
    // The scope is synchronous. Never hold it across an upstream await: another
    // player's request can run while an importer fetch is in flight.
    const previous = this.usageSource;
    this.usageSource = source;
    try {
      return fn();
    } finally {
      this.usageSource = previous;
    }
  }
  player(id) {
    const p = this.one(
      "SELECT id,(SELECT tour_id FROM tour_account_links WHERE player=players.id) AS tourId,COALESCE(display_name,name) AS name,balance,earned,COALESCE((SELECT id FROM ledger WHERE player=players.id ORDER BY id DESC LIMIT 1),0) AS wallet_revision,daily,daily_pack,login_days,login_bonus_mask,max(donator_until,COALESCE((SELECT valid_until FROM patreon_links WHERE player=players.id),0),COALESCE((SELECT max(s.expires) FROM paypal_donator_links l JOIN paypal_donator_sales s ON s.link=l.ref WHERE l.player=players.id AND s.revoked=0),0)) AS donator_until,avatar_card,avatar_crop,account_locked,unverified,autosell_below,COALESCE(private_balance,0) AS private_balance,COALESCE(private_collection,0) AS private_collection,quiz_hotkeys,notice_preferences,notify_friends_quiz,COALESCE((SELECT slots FROM showcase_capacity WHERE player=players.id),30) AS showcase_slots,is_quiz_maker,CASE WHEN id='368' OR id IN (SELECT player FROM host_delegations) THEN is_admin ELSE 0 END AS is_admin FROM players WHERE id=?",
      id,
    );
    if (!p) fail("Unknown AMQ player ID.", 404);
    const paidDonator = p.donator_until > this.now();
    const perksOnly = p.id === "368"; // Ongoing courtesy membership for the owner's account.
    return {
      ...p,
      donator: perksOnly || paidDonator,
      donatorTitle: !perksOnly && paidDonator,
      autosell_below: p.autosell_below || null,
      private_balance: !!p.private_balance,
      private_collection: !!p.private_collection,
      quiz_hotkeys: parseQuizHotkeysJSON(p.quiz_hotkeys),
      notice_preferences: JSON.parse(p.notice_preferences),
      notify_friends_quiz: !!p.notify_friends_quiz,
      role: p.is_admin && !this.one("SELECT 1 FROM host_delegations WHERE player=? AND hide_title=1",id) ? "Host" : p.is_quiz_maker ? "Quiz Maker" : null,
    };
  }
  grantDrawnPack(player, selected, sourceLabel = "Pack") {
    // Selection pools may omit the artwork and series needed for the opening receipt.
    const cards = this.catalogStore.cards(selected.map(card => card.id));
    if (cards.length !== selected.length) fail("A selected card is unavailable. Please retry the pack.", 503);
    return this.grantPackPulls(player, cards, sourceLabel);
  }
  grantPackPulls(player, cards, sourceLabel = "Pack") {
    const threshold = this.player(player).autosell_below;
    let autoSoldCount = 0,
      autoSoldCredits = 0;
    const resultCards = cards.map((card) => {
      if (shouldAutosellRarity(card.rarity, threshold)) {
        const price = instantSalePrice(card, 1);
        const sale = crypto.randomUUID();
        this.run(
          "INSERT INTO pack_auto_sales(id,player,card,price,created) VALUES(?,?,?,?,?)",
          sale, player, card.id, price, this.now(),
        );
        autoSoldCount++;
        autoSoldCredits += price;
        return { ...card, autoSold: true, autoSoldPrice: price, autoSoldId: sale };
      }
      this.addCard(player, card.id);
      return { ...card, autoSold: false };
    });
    if (autoSoldCredits > 0)
      this.wallet(
        player,
        autoSoldCredits,
        `${sourceLabel} auto-sell (${autoSoldCount} card${autoSoldCount === 1 ? "" : "s"})`,
      );
    return {
      opening: rememberPackResult(this, player, resultCards),
      cards: resultCards,
      autoSoldCount,
      autoSoldCredits,
      balance: this.player(player).balance,
    };
  }
  cancelPackAutoSale(player, b) {
    const id = text(b.sale, 100);
    // Called inside the action receipt transaction, like pack grants.
    const sale = this.one("SELECT * FROM pack_auto_sales WHERE id=? AND player=?", id, player);
    if (!sale) fail("This pack auto-sale is unavailable.", 404);
    if (!sale.cancelled) {
      // The server's original credited price and card identify this one pull.
      // A new request key must never restore the same copy a second time.
      if (!this.catalogStore.card(sale.card)) fail("This card is unavailable.", 404);
      this.wallet(player, -sale.price, `Cancel pack auto-sell: ${sale.card}`);
      this.addCard(player, sale.card);
      this.run(`UPDATE pack_result_items SET remaining=remaining+1 WHERE player=? AND card=?
        AND EXISTS (SELECT 1 FROM json_each(restores) WHERE value=?)`, player, sale.card, id);
      this.run("UPDATE pack_auto_sales SET cancelled=1 WHERE id=?", id);
    }
    return {
      message: "Auto-sell cancelled. Card added to your collection.",
      sale: id, card: sale.card, price: sale.price,
      balance: this.player(player).balance,
    };
  }
  formatLedgerReason(reason) {
    const m = /^([^:]+):\s*(\S+)$/.exec(String(reason || ""));
    if (!m) return reason;
    const card = this.catalogStore.card(m[2]);
    return card ? `${m[1]}: ${card.name}` : reason;
  }
  createSelfAccount(rawName, passwordHash) {
    const name = text(rawName, 32);
    const key = name.toLowerCase();
    if (!/^[\p{L}\p{N}_ .-]+$/u.test(name) || /^\d+$/.test(name))
      fail("Choose a username using letters, spaces, numbers, dots, hyphens or underscores. Numeric IDs are reserved.");
    const reserved = this.one(`SELECT 1 FROM aliases WHERE alias=?
      UNION ALL SELECT 1 FROM usernames WHERE username=?
      UNION ALL SELECT 1 FROM players WHERE id=? OR lower(name)=? OR lower(display_name)=?
      LIMIT 1`, key,key,key,key,key);
    if (reserved) fail("That username is already reserved. Sign in or choose another name.",409);
    const id = "self-" + crypto.randomUUID();
    this.run("INSERT INTO players(id,name,password,unverified) VALUES(?,?,?,1)", id,name,passwordHash);
    this.run("INSERT INTO usernames(username,player,label,at) VALUES(?,?,?,?)", key,id,name,this.now());
    return {id};
  }
  assertAccountUnlocked(id) {
    const p=this.one("SELECT account_locked,unverified FROM players WHERE id=?",id);
    if(!p) fail("Unknown AMQ player ID.",404);
    if(p.account_locked) fail("This account is locked. Contact the host.",403);
    return p;
  }
  account(id) {
    if (!id) return null;
    const player = this.player(id);
    return {
      id: player.id,
      ...(player.tourId ? {tourId:player.tourId} : {}),
      name: player.name,
      host: !!player.is_admin,
      owner: player.id === "368",
      locked: !!player.account_locked,
      ...(player.unverified ? {unverified:true} : {}),
      aliases: this.all(
        "SELECT alias FROM account_aliases WHERE player=? ORDER BY alias",
        id,
      ).map((row) => row.alias),
    };
  }
  hostIdentity(hash) {
    return (
      this.one(
        "SELECT p.id FROM sessions s JOIN players p ON p.id=s.player WHERE s.token=? AND s.expires>? AND p.account_locked=0 AND p.is_admin=1 AND (p.id='368' OR p.id IN (SELECT player FROM host_delegations))",
        hash,
        this.now(),
      )?.id || null
    );
  }
  adminSession(hash) {
    return !!this.hostIdentity(hash);
  }
  quizMakerSession(hash) {
    return !!hash && !!this.one(
      "SELECT 1 FROM sessions s JOIN players p ON p.id=s.player WHERE s.token=? AND s.expires>? AND p.is_quiz_maker=1 AND p.account_locked=0",
      hash, this.now(),
    );
  }
  setQuizMakerAccess(actor, b) {
    const id = text(b.player, 100);
    if (typeof b.enabled !== "boolean") fail("Choose grant or revoke.");
    const player = this.one("SELECT password,is_admin,is_quiz_maker FROM players WHERE id=?", id);
    if (!player) fail("Unknown AMQ player ID.", 404);
    if (id === "368" || player.is_admin) fail("This player already has Host access.", 409);
    if (b.enabled && !player.password) fail("The player must register before receiving Quiz Maker access.");
    if (!!player.is_quiz_maker !== b.enabled) {
      this.run("UPDATE players SET is_quiz_maker=? WHERE id=?", Number(b.enabled), id);
      this.run("INSERT INTO host_access_log(actor,player,enabled,at,role) VALUES(?,?,?,?,'Quiz Maker')", actor, id, Number(b.enabled), this.now());
    }
    return {message:b.enabled ? "Quiz Maker granted." : "Quiz Maker revoked."};
  }
  setHostAccess(actor, b) {
    if (actor !== "368") fail("Only arpia97 can manage host permissions.", 403);
    const id = text(b.player, 100);
    if (typeof b.enabled !== "boolean") fail("Choose grant or revoke.");
    if (id === "368") fail("The owner’s host access cannot be changed.", 403);
    const p = this.one("SELECT password FROM players WHERE id=?", id);
    if (!p) fail("Unknown AMQ player ID.", 404);
    if (b.enabled && !p.password)
      fail("The player must register before receiving host access.");
    if (b.enabled && this.player(id).is_quiz_maker) this.setQuizMakerAccess(actor, {player:id, enabled:false});
    this.run("UPDATE players SET is_admin=? WHERE id=?", b.enabled ? 1 : 0, id);
    if (b.enabled)
      this.run(
        "INSERT OR IGNORE INTO host_delegations(player,granted_by) VALUES(?,'368')",
        id,
      );
    else this.run("DELETE FROM host_delegations WHERE player=?", id);
    this.run(
      "INSERT INTO host_access_log(actor,player,enabled,at) VALUES(?,?,?,?)",
      actor,
      id,
      b.enabled ? 1 : 0,
      this.now(),
    );
    return {
      message: b.enabled
        ? "Host access granted."
        : "Host access revoked immediately.",
    };
  }
  deductionQuote(b) {
    const player = text(b.player, 100),
      p = this.player(player),
      amount = integer(b.amount, 1, 1000000),
      note = text(b.note?.trim() || "Host credit deduction", 240);
    if (amount > p.balance)
      fail("This player does not have enough available credits.");
    return {
      player,
      name: p.name,
      amount,
      note,
      expectedBalance: p.balance,
      remaining: p.balance - amount,
    };
  }
  wallet(id, delta, reason, earned = false) {
    const p = this.player(id);
    // Bulk settlements must continue paying other players when one is locked.
    if(p.account_locked && earned && delta>0) return false;
    const balance = p.balance + delta;
    if (delta < 0 && balance < 0) fail("Not enough available credits.");
    if (!Number.isSafeInteger(balance) || balance > 1000000000000)
      fail("Wallet limit exceeded.");
    this.run(
      "UPDATE players SET balance=?,earned=earned+? WHERE id=?",
      balance,
      earned ? delta : 0,
      id,
    );
    this.run(
      "INSERT INTO ledger(player,delta,reason,at,reward) VALUES(?,?,?,?,?)",
      id,
      delta,
      reason,
      this.now(),
      Number(earned && delta > 0),
    );
  }
  addCard(player, card, count = 1) {
    const item=this.one(
      "INSERT INTO inventory(player,card,copies,level,acquired_at) VALUES(?,?,?,1,?) ON CONFLICT(player,card) DO UPDATE SET copies=copies+excluded.copies RETURNING copies",
      player,
      card,
      count,
      this.now(),
    );
    if(item.copies===count)noteCharacter(this,player,card);
  }
  mutate(scope, key, body, fn) {
    text(key, 100);
    const fingerprint = JSON.stringify(body);
    return this.tx(() => {
      const old = this.one(
        "SELECT * FROM receipts WHERE scope=? AND key=?",
        scope,
        key,
      );
      if (old) {
        if (old.input !== fingerprint)
          fail("This request ID was used for a different action.", 409);
        return JSON.parse(old.result);
      }
      const result = fn();
      this.run(
        "INSERT INTO receipts VALUES(?,?,?,?,?)",
        scope,
        key,
        fingerprint,
        JSON.stringify(result),
        this.now(),
      );
      return result;
    });
  }
  seedCommunityAuctions(start, onlyKind) {
    for (const kind of onlyKind ? [onlyKind] : ["character", "seiyuu"]) {
      const selected = new Set();
      const pool = this.catalogStore.pool(kind).cards;
      for (let i = 0; i < 5; i++) {
        const card = drawAuction(pool, this.rand, selected);
        selected.add(card.id);
        this.run(
          "INSERT INTO auctions(card,kind,starts,ends) VALUES(?,?,?,?)",
          card.id,
          kind,
          start,
          start + WEEK,
        );
      }
    }
  }
  ensureAuctions() {
    return this.tx(() => {
      const now = this.now();
      this.run("UPDATE auctions SET closed=1 WHERE ends<=? AND closed=0", now);
      const start = MONDAY + Math.floor((now - MONDAY) / WEEK) * WEEK;
      if (this.economy.community.active()) return this.economy.tick(start);
      for (const kind of ["character", "seiyuu"]) {
        if (
          this.one(
            "SELECT id FROM auctions WHERE starts=? AND kind=? AND seller IS NULL",
            start,
            kind,
          )
        )
          continue;
        if (this.catalogStore.summary()[kind] < 5) continue;
        this.seedCommunityAuctions(start, kind);
      }
      return Math.min(start + WEEK, this.economy.tick(start));
    });
  }
  action(player, action, b, context = {}) {
    const now = this.now();
    const account = this.assertAccountUnlocked(player);
    if (account.unverified && (action.startsWith("trade-") || ["list-card","buy-listing","reprice-listing","cancel-listing","bid","claim","buyout"].includes(action)))
      fail("Host verification is required for auctions, player listings and trades.",403);
    if (
      ["quiz-ready", "quiz-answer", "quiz-next"].includes(action)
    )
      return this.quiz.action(player, action, b, context);
    this.player(player);
    if (action === "equip-titles") return this.quiz.equipTitles(player, b);
    if (action === "friend-set") return this.friends.set(player, b);
    if (action === "quiz-favorite") return this.quiz.favorite(player, b);
    if (action === "pack-result-sell") return sellPackResult(this, player, b);
    if (action === "pack-autosell-cancel") return this.cancelPackAutoSale(player, b);
    if (["quiz-start", "quiz-restart", "quiz-stop"].includes(action))
      return this.quiz.action(player, action, b);
    const additional = this.economy.action(player, action, b);
    if (additional) return additional;
    if (action === "daily") {
      return this.economy.daily(player);
    }
    if (action === "pack") {
      if (!["character", "seiyuu"].includes(b.kind))
        fail("Choose a pack type.");
      if (this.catalogStore.summary()[b.kind] < 5)
        fail("The host needs to add at least five cards to this catalog.");
      if (b.premium !== undefined && typeof b.premium !== "boolean")
        fail("Invalid pack type.");
      if(b.special!==undefined&&typeof b.special!=='boolean'||b.special===true&&b.premium===true)fail('Invalid pack type.');
      const premium = b.premium === true,special=b.special===true;
      const count = integer(b.count ?? 1, 1, 100);
      const price = this.one(
        "SELECT value FROM settings WHERE key=?",
        (special ? "special_" : premium ? "premium_" : "") + b.kind + "_price",
      ).value;
      this.wallet(
        player,
        -price * count,
        `${special ? "Special " : premium ? "Premium " : ""}${b.kind} pack${count > 1 ? " × " + count : ""}`,
      );
      const weight = 100;
      const drawContext = {};
      const selected = special?Array.from({length:count},()=>this.economy.specialDraw(b.kind,drawContext)).flat():Array.from({ length: 5 * count }, () =>
        premium
          ? this.economy.premiumDraw(b.kind, drawContext)
          : this.catalogStore.draw(
              b.kind,
              this.rand,
              weight,
              new Set(),
              drawContext,
            ),
      );
      const outcome = this.grantDrawnPack(player, selected);
      const pulls = outcome.cards;
      const kept = pulls.length - outcome.autoSoldCount;
      const message =
        outcome.autoSoldCount === 0
          ? `${pulls.length} new cards for your collection.`
          : kept === 0
            ? `All ${pulls.length} cards auto-sold for ✦ ${outcome.autoSoldCredits.toLocaleString("en-US")}.`
            : `${kept} card${kept === 1 ? "" : "s"} added · ${outcome.autoSoldCount} auto-sold for ✦ ${outcome.autoSoldCredits.toLocaleString("en-US")}.`;
      return {
        message,
        cards: outcome.cards,
        opening: outcome.opening,
        packCount: count,
        packType:special?'special':premium?'premium':'normal',
        ...(special ? { specialPackRevision: SPECIAL_PACK_RULE.revision } : {}),
        cardsPerPack:special?SPECIAL_PACK_RULE.cards:5,
        cost: price * count,
        autoSoldCount: outcome.autoSoldCount,
        autoSoldCredits: outcome.autoSoldCredits,
        balance: outcome.balance,
      };
    }
    if (action === "enhance") {
      const item = this.one(
        "SELECT * FROM inventory WHERE player=? AND card=?",
        player,
        text(b.card),
      );
      if (!item) fail("You do not own this card.");
      if (b.enhancementRevision === ENHANCEMENT_REVISION && b.copy !== undefined) return enhanceSpare(this,player,item,b);
      if (b.enhancementRevision !== ENHANCEMENT_REVISION || b.expectedLevel !== item.level)
        fail(
          "Enhancement rules or card level changed. Refresh and review again.",
          409,
        );
      if (item.level >= MAX_CARD_LEVEL) fail("Maximum level reached.");
      const {cost,used,surplus,surplusWear,materialWear}=takeEnhancementMaterial(this,player,item,b,item.level);
      enhanceMineCard(this,player,b.card,item,used,materialWear);
      this.run(
        "UPDATE inventory SET copies=copies-?,level=level+1 WHERE player=? AND card=?",
        used-surplus,
        player,
        b.card,
      );
      returnMergeWear(this,player,b.card,item.copies-used,surplus,surplusWear);
      const nextLevel = item.level + 1,
        { title, spent } = this.cardTitles.completeEnhance(
          player,
          b.card,
          cost,
          nextLevel,
        );
      return {
        message:
          nextLevel === MAX_CARD_LEVEL
            ? title
              ? "Enhanced to MAX. Title Unlocked: " + title + "."
              : spent >= MIN_TITLE_UPGRADE_CARDS ? "Enhanced to MAX." : `Enhanced to MAX. Use at least ${MIN_TITLE_UPGRADE_CARDS} cards upgrading a card to unlock its title (${spent}/${MIN_TITLE_UPGRADE_CARDS} used).`
            : `Enhanced to level ${nextLevel}.`,
      };
    }
    if (action === "bid") {
      const a = this.one(
        "SELECT * FROM auctions WHERE id=?",
        integer(b.auction, 1),
      );
      if (!a || a.closed || now >= a.ends) fail("This auction has ended.", 409);
      if (a.seller === player) fail("You cannot bid on your own auction.");
      if(a.seller) this.assertAccountUnlocked(a.seller);
      if(a.kind==="song")checkSongBuyer(this,player,a.card);
      const amount = integer(b.amount, 1);
      if (a.buyout && amount >= a.buyout)
        return this.economy.buyout(player, a.id);
      if (amount < minimumBid(a))
        fail(`The minimum bid is ${minimumBid(a)} credits.`);
      if (a.winner === player)
        this.wallet(player, -(amount - a.bid), "Auction bid increase");
      else {
        this.wallet(player, -amount, "Auction bid held");
        if (a.winner) {
          this.wallet(a.winner, a.bid, "Outbid refund");
          this.economy.notices.add(
            a.winner,
            `outbid:${a.id}:${a.bid}`,
            "outbid",
            a.card,
            a.level,
            a.bid,
            {auctionSection: a.seller ? "user" : "community"},
          );
        }
      }
      const nextEnds = a.rolling
        ? now + COMMUNITY_AUCTION_MS
        : a.seller && a.ends - now < USER_AUCTION_SNIPE_WINDOW_MS
          ? now + USER_AUCTION_SNIPE_WINDOW_MS
          : a.ends;
      this.run(
        "UPDATE auctions SET bid=?,winner=?,ends=? WHERE id=?",
        amount,
        player,
        nextEnds,
        a.id,
      );
      return {
        message:
          "You’re the highest bidder. Credits are held until you win or are outbid.",
      };
    }
    if (action === "claim") {
      const a = this.one(
        "SELECT * FROM auctions WHERE id=?",
        integer(b.auction, 1),
      );
      if (!a || now < a.ends || a.winner !== player || a.claimed)
        fail("This auction cannot be claimed.", 409);
      const song=a.kind==='song'?listedSongNotice(this,a.card):null;
      this.economy.acquire(player, a.card, a.level, a.extra_copies,a.artwork);
      if (a.seller && !a.paid) {
        const cardName = song?.songName || this.catalogStore.card(a.card)?.name || a.card;
        const winnerName = this.player(player).name;
        this.wallet(
          a.seller,
          a.bid,
          `Player auction sale: ${cardName} to ${winnerName}`,
        );
        this.economy.notices.add(
          a.seller,
          `auction-sale:${a.id}`,
          "auction-sale",
          a.card,
          a.level,
          a.bid,
          {...song,buyerName: winnerName},
        );
        this.run("UPDATE auctions SET paid=1 WHERE id=?", a.id);
        pruneFavorite(this,a.seller,a.card);
      }
      this.run("UPDATE auctions SET claimed=1,closed=1 WHERE id=?", a.id);
      return {
        message: a.kind==="song"?"Song auction claimed.":"Auction card added to your collection.",
        cards: a.kind==="song"?[]:[this.catalogStore.card(a.card)],
        level: a.level,
      };
    }
    if (action === "predict") {
      const p = this.one(
        "SELECT * FROM pickems WHERE id=?",
        integer(b.pickem, 1),
      );
      if (!p || now >= p.ends || p.settled)
        fail("Predictions are closed.", 409);
      if (p.mode === "tour")
        return this.pickemEvents.predictWinner(player, p, b);
      const a = integer(b.scoreA, 0, 1000),
        c = integer(b.scoreB, 0, 1000);
      if (b.winner !== pickemOutcome(a, c, p.mode))
        fail("Scores must agree with the selected outcome.");
      this.run(
        "INSERT INTO predictions VALUES(?,?,?,?,?) ON CONFLICT(pickem,player) DO UPDATE SET winner=excluded.winner,score_a=excluded.score_a,score_b=excluded.score_b",
        p.id,
        player,
        b.winner,
        a,
        c,
      );
      return {
        message: "Prediction saved. You can edit it until the deadline.",
      };
    }
    if (action === "profile") {
      if (b.username !== undefined) {
        const name = text(b.username, 32),
          normalized = name.toLowerCase();
        if (!/^[\p{L}\p{N}_ .-]+$/u.test(name))
          fail("Use letters, numbers, spaces, underscores, dots, or hyphens.");
        for (const row of [
          this.one("SELECT player FROM account_aliases WHERE alias=?", normalized),
          this.one("SELECT player FROM usernames WHERE username=?", normalized),
        ])
          if (row && row.player !== player)
            fail(
              "That name is reserved by an AMQ Tours alias or another player.",
              409,
            );
        this.run(
          "INSERT OR IGNORE INTO usernames VALUES(?,?,?,?)",
          normalized,
          player,
          name,
          now,
        );
        this.run("UPDATE players SET display_name=? WHERE id=?", name, player);
      }
      if (b.avatar !== undefined || b.crop !== undefined) {
        const previous = this.player(player),
          avatar = b.avatar === undefined ? previous.avatar_card : b.avatar;
        if (
          avatar !== null &&
          !this.one(
            "SELECT card FROM inventory WHERE player=? AND card=?",
            player,
            text(avatar, 100),
          )
        )
          fail("Choose a card from your inventory.");
        let crop =
          avatar === previous.avatar_card ? previous.avatar_crop : null;
        if (b.crop !== undefined) {
          if (!avatar) fail("Choose a card before cropping a profile picture.");
          try {
            const next = validateAvatarCrop(b.crop);
            if (b.crop.image != null) {
              if (typeof b.crop.image !== 'string' || !this.one(
                'SELECT 1 FROM player_portraits WHERE player=? AND card=? AND image=?', player, avatar, b.crop.image,
              )) fail('Choose artwork you have unlocked on this card.');
              next.image = b.crop.image;
            }
            crop = JSON.stringify(next);
          } catch (error) {
            fail(error.message);
          }
        }
        this.run(
          "UPDATE players SET avatar_card=?,avatar_crop=? WHERE id=?",
          avatar,
          avatar ? crop : null,
          player,
        );
      }
      if (b.autosellBelow !== undefined) {
        const tier =
          b.autosellBelow === null || b.autosellBelow === ""
            ? null
            : String(b.autosellBelow).trim();
        if (tier !== null && !AUTOSELL_TIERS.includes(tier))
          fail("Choose a valid auto-sell rarity tier.");
        this.run("UPDATE players SET autosell_below=? WHERE id=?", tier, player);
      }
      if (b.privateBalance !== undefined)
        this.run(
          "UPDATE players SET private_balance=? WHERE id=?",
          b.privateBalance ? 1 : 0,
          player,
        );
      if (b.privateCollection !== undefined)
        this.run(
          "UPDATE players SET private_collection=? WHERE id=?",
          b.privateCollection ? 1 : 0,
          player,
        );
      if (b.noticePreferences !== undefined) saveNoticePreferences(this,player,b.noticePreferences);
      if (b.notifyFriendsQuiz !== undefined) {
        if (typeof b.notifyFriendsQuiz !== "boolean") fail("Choose your quiz notification preference.");
        this.run("UPDATE players SET notify_friends_quiz=? WHERE id=?", b.notifyFriendsQuiz ? 1 : 0, player);
        if (!b.notifyFriendsQuiz) this.run("UPDATE player_notices SET seen=1 WHERE player=? AND kind='quiz-friend-beaten' AND seen=0",player);
      }
      if (b.quizHotkeys !== undefined) {
        const normalizedHotkeys = normalizeQuizHotkeys(b.quizHotkeys);
        this.run(
          "UPDATE players SET quiz_hotkeys=? WHERE id=?",
          JSON.stringify(normalizedHotkeys),
          player,
        );
      }
      return {
        message: "Settings saved. Your previous usernames remain searchable.",
      };
    }
    fail("Unknown action.", 404);
  }
  importPlayers({ players, reserveIds }, source = "manual") {
    if (!Array.isArray(players) || players.length > 5000)
      fail("Import up to 5,000 player rows.");
    for (const p of players) {
      const id = text(p.id, 100),
        name = text(p.name, 100);
      const existing = this.one("SELECT id,name FROM players WHERE id=?", id);
      if (!existing)
        this.run("INSERT INTO players(id,name) VALUES(?,?)", id, name);
      else if (existing.name !== name)
        this.run("UPDATE players SET name=? WHERE id=?", name, id);
      if (p.aliases !== undefined && !Array.isArray(p.aliases))
        fail("Aliases must be a list.");
      const aliases = [
        ...(reserveIds === false ? [] : [id]),
        name,
        ...(p.aliases || []),
      ].map((a) => text(a, 100).toLowerCase());
      for (const alias of new Set(aliases)) {
        const owner = this.one(
          "SELECT a.player,p.source FROM aliases a LEFT JOIN alias_provenance p ON p.alias=a.alias AND p.player=a.player WHERE a.alias=?",
          alias,
        );
        if (owner && owner.player !== id && this.one("SELECT 1 FROM tour_account_links WHERE tour_id=? AND player=?",id,owner.player)) continue;
        if (owner && owner.player !== id)
          fail(
            `Alias “${alias}” belongs to another player. Import rolled back.`,
          );
        const username = this.one(
          "SELECT player FROM usernames WHERE username=?",
          alias,
        );
        // Public usernames are independent of subsequently imported Tours identities.
        // Both accounts retain their own ID, password, inventory and approval state.
        if (username && username.player !== id && !username.player.startsWith("self-"))
          fail(
            `Alias “${alias}” conflicts with another player’s username history. Resolve this identity conflict before importing.`,
          );
        if (!owner) this.run("INSERT INTO aliases VALUES(?,?)", alias, id);
        if (!owner?.source || source === "manual" && owner.source === "sheet")
          this.run("INSERT OR REPLACE INTO alias_provenance VALUES(?,?,?)", alias, id, source);
      }
    }
    return { message: `Imported ${players.length} players.` };
  }
  availableTours(id = null) {
    const where = id === null ? "" : " AND p.id=?";
    return this.all(`SELECT p.id,p.name FROM players p WHERE p.id<>'' AND p.id NOT GLOB '*[^0-9]*'
      AND p.id<>'368' AND p.password IS NULL AND p.access_reset=0 AND p.account_locked=0
      AND p.is_admin=0 AND p.is_quiz_maker=0 AND p.unverified=0
      AND NOT EXISTS(SELECT 1 FROM tour_account_links l WHERE l.tour_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM host_delegations h WHERE h.player=p.id)
      ${where} ORDER BY p.name`, ...(id === null ? [] : [id]));
  }
  linkTour(id,tourId) {
    const account=this.one("SELECT name,password IS NOT NULL AS registered,unverified,account_locked FROM players WHERE id=?",id);
    if (!account?.registered || account.unverified || account.account_locked) fail("Choose a verified, unlocked account.",409);
    const existing=this.one("SELECT tour_id FROM tour_account_links WHERE player=?",id);
    if(existing?.tour_id===tourId) return {message:`Tours ID ${tourId} is already linked to ${account.name}.`};
    if(existing || /^\d+$/.test(id)) fail("This account already has a Tours ID.",409);
    if(!this.availableTours(tourId).length) fail("This Tours ID is already claimed or unavailable. Refresh the player list.",409);
    this.run("INSERT INTO tour_account_links(tour_id,player) VALUES(?,?)",tourId,id);
    this.run("UPDATE players SET invite=NULL,invite_expires=NULL WHERE id=?",tourId);
    return {message:`Linked Tours ID ${tourId} and its aliases to ${account.name}.`};
  }
  host(action, b) {
    if (action === "link-alias") {
      if (b.tourId !== undefined) return this.linkTour(text(b.player,100),text(b.tourId,100));
      const id = text(b.player, 100), label = text(b.alias, 100), alias = label.toLowerCase();
      const p = this.one("SELECT name, password IS NOT NULL AS registered, unverified, account_locked FROM players WHERE id=?", id);
      if (!p?.registered || p.unverified || p.account_locked) fail("Choose a verified, unlocked account.", 409);
      const registryId=this.one("SELECT id FROM players WHERE id=?",alias)?.id ??
        this.one("SELECT player FROM aliases WHERE alias=?",alias)?.player;
      if (registryId && /^\d+$/.test(registryId) && registryId!==id) return this.linkTour(id,registryId);
      if (/^(alias|id):/i.test(label) || /[\x00-\x1f\x7f]/.test(label)) fail("Enter the alias without a sign-in prefix or control characters.");
      const conflict = this.one(`SELECT 1 FROM aliases WHERE alias=? AND player<>?
        UNION ALL SELECT 1 FROM usernames WHERE username=? AND player<>?
        UNION ALL SELECT 1 FROM players WHERE id<>? AND (lower(id)=? OR lower(name)=? OR lower(display_name)=?)
        LIMIT 1`, alias,id,alias,id,id,alias,alias,alias);
      if (conflict) fail("That name or ID already belongs to another player.", 409);
      if (this.one("SELECT 1 FROM aliases WHERE alias=? AND player=?", alias,id))
        return {message:`“${label}” is already linked to ${p.name}.`};
      this.run("INSERT INTO aliases(alias,player) VALUES(?,?)", alias,id);
      this.run("INSERT INTO alias_provenance(alias,player,source) VALUES(?,?,'manual')", alias,id);
      return {message:`Linked “${label}” to ${p.name} (${id}).`};
    }
    if (action === "verify-account") {
      const id = text(b.player,100);
      if (!this.one("SELECT 1 FROM players WHERE id=? AND unverified=1",id)) fail("No pending review for this account.",409);
      this.run("UPDATE players SET unverified=0 WHERE id=?",id);
      return {message:"Account verified."};
    }
    if(action === "account-lock") return setAccountLock(this,b);
    if (action === "participation-batch") return this.participation.grant(b);
    const pickemEvent = this.pickemEvents.action(action, b);
    if (pickemEvent) return pickemEvent;
    if (action === "refresh-auctions") {
      if (b.confirmation !== "REFRESH COMMUNITY AUCTIONS")
        fail("Type REFRESH COMMUNITY AUCTIONS to confirm.");
      return this.economy.refreshAuctions();
    }
    if (action === "refresh-weekly") {
      if (b.confirmation !== "REFRESH WEEKLY SELECTIONS")
        fail("Type REFRESH WEEKLY SELECTIONS to confirm.");
      return this.economy.refreshWeekly();
    }
    if (action === "mahjong-revert") return this.economy.mahjong.reverse(b);
    if (action === "players") return this.importPlayers(b);
    if (action === "deduct") {
      const quote = this.deductionQuote(b);
      if (b.expectedBalance !== quote.expectedBalance)
        fail(
          "The player balance changed. Review this deduction again before confirming.",
          409,
        );
      this.wallet(quote.player, -quote.amount, "Host deduction: " + quote.note);
      this.creditAudit.record("deduction");
      return {
        message:
          "Deducted " + quote.amount + " credits from " + quote.name + ".",
        player: quote.player,
        balance: quote.remaining,
      };
    }
    if (action === "grant") {
      if (
        !["reporting", "counting", "participation", "other"].includes(b.reason)
      )
        fail("Choose a grant category.");
      const id = this.resolvePlayer(text(b.player, 100)),
        amount = integer(
          b.amount ??
            defaultReward(
              b.reason,
              b.reason === "participation" ? integer(b.games ?? 1, 1, 2000) : 1,
              b.tourSize === undefined ? 16 : integer(b.tourSize, 1, 500),
            ),
          1,
          1000000,
        ),
        note = text(
          b.note?.trim() ||
            {
              reporting: "Tour reporting",
              counting: "Tour counting",
              participation: "Tour participation",
              other: "Host credit reward",
            }[b.reason],
          240,
        );
      this.assertAccountUnlocked(id);
      this.wallet(id, amount, `${b.reason}: ${note}`, true);
      this.creditAudit.record(b.reason, b.event || note);
      if (["participation", "reporting", "counting"].includes(b.reason))
        this.run(
          "INSERT OR IGNORE INTO tour_events VALUES(?,?,?)",
          id,
          b.reason,
          text(b.event || note, 240),
        );
      return {
        message: `Granted ${amount} credits to ${this.player(id).name}.`,
      };
    }
    if (action === "pickem") {
      const end = integer(
        b.ends ?? this.now() + PICKEM_WINDOW,
        this.now() + 60000,
        this.now() + 90 * 86400000,
      );
      const rewards = [
        integer(b.winnerReward ?? PICKEM_WINNER_REWARD, 0, 100000),
        integer(b.scoreReward ?? 500, 0, 100000),
      ];
      this.run(
        "INSERT INTO pickems(title,tour,team_a,team_b,ends,winner_reward,score_reward,hide_votes) VALUES(?,?,?,?,?,?,?,?)",
        text(b.title),
        text(b.tour),
        text(b.teamA, 100),
        text(b.teamB, 100),
        end,
        ...rewards,
        Number(b.hideVotes === true),
      );
      return { message: "Pick’em published." };
    }
    if (action === "settle") {
      const p = this.one(
        "SELECT * FROM pickems WHERE id=?",
        integer(b.pickem, 1),
      );
      if (!p || p.settled)
        fail("This pick’em is unavailable or already settled.", 409);
      if (this.now() < p.ends)
        fail("Wait until predictions close before settling.");
      if (p.mode === "tour") return this.pickemEvents.settleWinner(p, b);
      const a = integer(b.scoreA, 0, 1000),
        c = integer(b.scoreB, 0, 1000);
      const winner = pickemOutcome(a, c, p.mode);
      for (const v of this.all(
        "SELECT * FROM predictions WHERE pickem=?",
        p.id,
      )) {
        const pickedWinner = v.winner === winner;
        const scoreBonus =
          (v.score_a === a ? p.score_reward : 0) +
          (v.score_b === c ? p.score_reward : 0);
        const reward =
          (pickedWinner ? p.winner_reward : PICKEM_PARTICIPATION_REWARD) +
          scoreBonus;
        if (reward > 0)
          this.pickemEvents.payReward(p, v.player, reward, !pickedWinner && !scoreBonus);
      }
      this.run(
        "UPDATE pickems SET settled=1,result_a=?,result_b=? WHERE id=?",
        a,
        c,
        p.id,
      );
      return { message: "Results published and rewards distributed." };
    }
    if (action === "beta-registration")
      fail(
        "Registration codes are no longer required. Refresh the host console.",
      );
    if (action === "settings") {
      for (const kind of ["character", "seiyuu"])
        if (b["premium_" + kind] !== undefined)
          this.run(
            "UPDATE settings SET value=? WHERE key=?",
            integer(b["premium_" + kind], 1, 1000000),
            "premium_" + kind + "_price",
          );
      for (const kind of ["character", "seiyuu"])
        this.run(
          "UPDATE settings SET value=? WHERE key=?",
          integer(b[kind], 1, 1000000),
          kind + "_price",
        );
      // Legacy clients may still send mainWeight; current packs stay uniform.
      if (b.mainWeight !== undefined) {
        integer(b.mainWeight, 1, 100);
        this.run("UPDATE settings SET value=100 WHERE key='main_weight'");
      }
      return { message: "Pack prices updated." };
    }
    if (action === "catalog") {
      if (!Array.isArray(b.cards) || b.cards.length > 500)
        fail("Import up to 500 cards per request.");
      for (const c of b.cards) {
        if (
          c.id?.startsWith("acdb-character-") &&
          this.one("SELECT key FROM catalog_meta WHERE key='acdb-retired'")
        )
          fail("ACDB was retired. Use MAL character IDs.", 409);
        if (!["character", "seiyuu"].includes(c.kind))
          fail("Invalid catalog type.");
        const old = this.catalogStore.rawCard(text(c.id, 100));
        const image = importedPortrait(c, old),
          source = c.source || "";
        for (const u of [image, source])
          if (u && !/^https:\/\//.test(u))
            fail("Image and source URLs must use HTTPS.");
        const role =
          c.kind === "seiyuu" ? "supporting" : c.role || "supporting";
        if (!["main", "supporting", "unknown"].includes(role))
          fail("Character role must be main, supporting, or unknown.");
        const fixedRarity =
          c.fixedRarity === undefined
            ? (old?.fixed_rarity ?? null)
            : c.fixedRarity;
        if (
          fixedRarity !== null &&
          (!c.id.startsWith("community-") || !RARITIES.includes(fixedRarity))
        )
          fail(
            "Fixed rarity requires a community- card ID and a valid rarity from D to AG.",
          );
        if (
          (c.id.startsWith("mal-person-") && c.kind !== "seiyuu") ||
          (c.id.startsWith("mal-character-") && c.kind !== "character")
        )
          fail("MAL IDs must retain their character or person card type.");
        if (old && old.kind !== c.kind)
          fail("A catalog ID cannot change card type.");
        this.run(
          "INSERT INTO catalog(id,kind,name,series,image,source,role,bulk_role,series_romaji,series_english,fixed_rarity,searchText) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,series=excluded.series,image=excluded.image,source=excluded.source,role=excluded.role,bulk_role=excluded.bulk_role,series_romaji=excluded.series_romaji,series_english=excluded.series_english,fixed_rarity=excluded.fixed_rarity,searchText=excluded.searchText",
          c.id,
          c.kind,
          text(c.name),
          String(c.series || "").slice(0, 180),
          image.slice(0, 1000),
          source.slice(0, 1000),
          role,
          this.catalogStore.bulkCard(c.id)?.role || null,
          String(c.series_romaji || c.series || "").slice(0, 500),
          String(c.series_english || "").slice(0, 500),
          fixedRarity,
          this.catalogStore.bulkCard(c.id)?.searchText || "",
        );
      }
      for (const kind of ["character", "seiyuu"]) {
        const entries = b.cards.filter(
          (c) =>
            c.kind === kind &&
            /^mal-(character|person)-[0-9]+$/.test(c.id) &&
            c.favorites != null,
        );
        for (const card of entries)
          if (!validFavorites(card.favorites))
            fail("MAL favorites must be a non-negative whole number.");
        if (entries.length)
          this.catalogStore.popularity.sync(
            kind,
            entries.map((c) => [c.id, c.favorites]),
          );
      }
      this.economy.anime.index(
        b.cards.map((c) => this.one("SELECT * FROM catalog WHERE id=?", c.id)),
      );
      return { message: `Imported ${b.cards.length} catalog cards.` };
    }
    if (action === "beta-reset") {
      if (b.confirmation !== "START CLEAN BETA")
        fail("Type START CLEAN BETA to confirm.");
      this.host("reset-all", {
        deleteRegistry: false,
        confirmation: "RESET ALL GAME DATA",
      });
      this.run("DELETE FROM receipts WHERE scope NOT LIKE 'host:%'");
      this.run(
        "UPDATE players SET balance=5000,earned=5000,starter_granted=1,starter_amount=5000",
      );
      const now = this.now();
      for (const p of this.all("SELECT id FROM players"))
        this.run(
          "INSERT INTO ledger(player,delta,reason,at) VALUES(?,5000,'Beta starting credits',?)",
          p.id,
          now,
        );
      return {
        message:
          "Clean beta started. Gameplay cleared, everyone starts with5000credits, and weekly auctions/shop refreshed. Accounts and catalogue retained.",
        players: this.one("SELECT count(*) AS n FROM players").n,
      };
    }
    if (action === "reset-player") {
      const id = text(b.player, 100);
      this.player(id);
      if (b.confirmation !== `RESET PLAYER ${id}`)
        fail(`Type RESET PLAYER ${id} to confirm.`);
      this.economy.resetPlayer(id);
      clearPlayerMusic(this,id);
      this.run("DELETE FROM quiz_runs WHERE player=?", id);
      this.run("DELETE FROM quiz_progress WHERE player=?", id);
      this.run("DELETE FROM quiz_favorites WHERE player=?", id);
      this.run("DELETE FROM quiz_reward_history WHERE player=?", id);
      this.run("DELETE FROM profile_title_preferences WHERE player=?", id);
      this.run("DELETE FROM profile_title_order WHERE player=?", id);
      this.run("DELETE FROM card_titles WHERE player=?", id);
      this.run("DELETE FROM card_title_awards WHERE player=?", id);
      this.run("DELETE FROM card_upgrade_progress WHERE player=?", id);
      this.run(
        "DELETE FROM host_credit_issues WHERE ledger IN (SELECT id FROM ledger WHERE player=?)",
        id,
      );
      for (const table of [
        "login_packs",
        "inventory",
        "mine_shifts", "mine_wear", "songbook_alias", "songbook_owned", "songbook_notes",
        "songbook_wishlist", "songbook_flags", "songbook_featured", "portrait_choice", "player_portraits",
        "ledger",
        "predictions",
        "tour_events",
        "sessions",
        "special_packs",
        "pack_result_items",
        "pack_auto_sales",
      ])
        this.run(`DELETE FROM ${table} WHERE player=?`, id);
      this.run(
        "UPDATE players SET balance=5000,earned=5000,starter_granted=1,starter_amount=5000,daily=NULL,login_days=0,login_bonus_mask=NULL,daily_pack=NULL,avatar_card=NULL,avatar_crop=NULL WHERE id=?",
        id,
      );
      this.run(
        "INSERT INTO ledger(player,delta,reason,at) VALUES(?,5000,'Starting credits after player reset',?)",
        id,
        this.now(),
      );
      this.run("UPDATE auctions SET winner=NULL,bid=0 WHERE winner=?", id);
      return {
        message: `Reset gameplay for ${id} to 5,000 starting credits. Identity and username history retained; sessions revoked.`,
      };
    }
    if (action === "reset-all") {
      const full = b.deleteRegistry === true;
      if (
        b.confirmation !== (full ? "DELETE EVERYTHING" : "RESET ALL GAME DATA")
      )
        fail("The confirmation phrase does not match the selected reset.");
      for (const table of [
        "inventory",
        "mine_shifts", "mine_wear", "songbook_alias", "songbook_owned", "songbook_notes",
        "songbook_wishlist", "songbook_flags", "songbook_featured", "portrait_choice", "player_portraits",
        "host_credit_issues",
        "music_lists","music_featured","music_automatic_order","music_rooms","music_guests","music_chat","song_listed",
        "pack_result_items",
        "pack_auto_sales",
        "ledger",
        "predictions",
        "tour_events",
        "sessions",
        "pickems",
        "pickem_events",
        "pickem_byes",
        "auctions",
        "weekly_shop",
        "flash_song_stock",
        "market_listings",
        "login_packs",
        "trade_offer_cards",
        "trade_offers",
        "trade_listings",
        "gambling_rounds",
        "mahjong_games",
        "gem_games",
        "horse_games",
        "pachinko_games",
        "player_notices",
        "profile_showcase",
        "showcase_slots",
        "showcase_capacity",
        "profile_anime",
        "quiz_runs",
        "quiz_progress",
        "quiz_favorites",
        "quiz_reward_history",
        "profile_title_preferences",
        "profile_title_order",
        "card_titles",
        "card_title_awards",
        "card_upgrade_progress",
        "card_alchemy",
        "alchemy_bop_xp",
        "alchemy_targets",
        "card_wishlist",
        "card_favorites",
        "special_packs",
      ])
        this.run(`DELETE FROM ${table}`);
      this.run(
        "UPDATE players SET balance=5000,earned=5000,starter_granted=1,starter_amount=5000,daily=NULL,login_days=0,login_bonus_mask=NULL,daily_pack=NULL,avatar_card=NULL,avatar_crop=NULL",
      );
      if (!full)
        this.run(
          "INSERT INTO ledger(player,delta,reason,at) SELECT id,5000,'Starting credits after gameplay reset',? FROM players",
          this.now(),
        );
      if (full) {
        this.run("DELETE FROM player_friends");
        for (const table of [
          "players",
          "aliases",
          "alias_provenance",
          "tour_account_links",
          "usernames",
          "receipts",
          "throttle",
          "host_delegations",
        ])
          this.run(`DELETE FROM ${table}`);
        this.run(
          "UPDATE settings SET value=CASE WHEN key='main_weight' THEN 100 WHEN key LIKE 'premium_%' THEN 2000 ELSE 500 END WHERE key!='beta_registration_enabled'",
        );
        const registry = this.one(
          "SELECT value FROM catalog_meta WHERE key='alias-sync'",
        );
        if (registry) {
          const sync = JSON.parse(registry.value);
          Object.assign(sync, {
            status: "pending",
            nextAt: this.now() + 1000,
            lease: 0,
            players: 0,
            aliases: 0,
          });
          this.run(
            "UPDATE catalog_meta SET value=? WHERE key='alias-sync'",
            JSON.stringify(sync),
          );
        }
      }
      return {
        message: full
          ? "All players, aliases, usernames, passwords, and gameplay data deleted. Character and seiyuu catalogues, import progress, and rarity data retained. Host token remains configured."
          : "All gameplay reset. AMQ identities, usernames, account passwords, catalog, and prices retained. Everyone must sign in again.",
      };
    }
    fail("Unknown host action.", 404);
  }
  gameState(id) {
    const now = this.now();
    const notices = this.economy.notices.pending(id);
    const auctionWins = this.all(
      "SELECT a.*,COALESCE(p.display_name,p.name) AS winner_name FROM auctions a LEFT JOIN players p ON p.id=a.winner WHERE a.winner=? AND a.ends<=? AND a.claimed=0 AND a.notified=0 ORDER BY a.ends,a.id",
      id,
      now,
    );
    return {
      now,
      me: this.player(id),
      mahjong: this.economy.mahjong.state(id),
      gem: this.economy.gem.read(id),
      horseRace: this.economy.horse.view(id),
      ...this.economy.pachinko.view(id),
      notices,
      ledger: this.all(
        "SELECT * FROM ledger WHERE player=? ORDER BY id DESC LIMIT 50",
        id,
      ),
      auctionWins,
      cards: this.catalogStore.cards([
        ...new Set([
          ...auctionWins.map((a) => a.card),
          ...notices.map((n) => n.card),
        ]),
      ]),
    };
  }
  state(id, { includeRanks = true } = {}) {
    const now = this.now(),
      me = id ? this.player(id) : null;
    const summary = this.catalogStore.summary();
    // Probe each index separately. IN deduplicates community lots the player leads.
    const auctions = this.all(
      `SELECT a.*,COALESCE(s.display_name,s.name) AS seller_name,COALESCE(p.display_name,p.name) AS winner_name
       FROM auctions a LEFT JOIN players s ON s.id=a.seller LEFT JOIN players p ON p.id=a.winner
       WHERE a.id IN (SELECT id FROM auctions WHERE seller IS NULL AND ends>?
                      UNION ALL SELECT id FROM auctions WHERE winner=? AND claimed=0)
       ORDER BY a.ends,a.id`,
      now,
      id || "",
    );
    const pickems = this.all(
      "SELECT p.*,v.winner AS prediction,v.score_a AS prediction_a,v.score_b AS prediction_b FROM pickems p LEFT JOIN predictions v ON v.pickem=p.id AND v.player=? ORDER BY p.id DESC LIMIT 100",
      id || "",
    );
    const specialPack = id ? this.economy.specialPack.pendingPopup(id) : null;
    const inventory = id
      ? this.all(
          "SELECT i.*,v.image AS portrait,(SELECT count(*) FROM player_portraits pp WHERE pp.player=i.player AND pp.card=i.card) AS unlockedImages FROM inventory i LEFT JOIN portrait_choice v ON v.player=i.player AND v.card=i.card WHERE i.player=? ORDER BY position IS NULL,position",
          id,
        )
      : [];
    withEnhancedCopies(this,id,inventory);
    addCollectionMineStatus(this,id,inventory,true);
    const ranks = includeRanks ? this.all(
      "SELECT id,COALESCE(display_name,name) AS name,earned,avatar_card,avatar_crop FROM players WHERE earned>0 AND COALESCE(private_balance,0)=0 ORDER BY earned DESC,name COLLATE NOCASE,id LIMIT 100",
    ) : [];
    const references = new Set([
      ...auctions.map((a) => a.card),
      ...inventory.map((i) => i.card),
      ...ranks.map((p) => p.avatar_card),
      me?.avatar_card,
    ]);
    const notices = this.economy.notices.pending(id);
    for (const notice of notices) if (notice.card) references.add(notice.card);
    const myListings = id
      ? [
          ...this.all(
            "SELECT l.*,COALESCE(p.display_name,p.name) AS seller_name,'shop' AS venue FROM market_listings l LEFT JOIN players p ON p.id=l.seller WHERE l.seller=? AND l.status='open' ORDER BY l.id DESC",
            id,
          ),
          ...this.all(
            "SELECT a.*,COALESCE(s.display_name,s.name) AS seller_name,COALESCE(w.display_name,w.name) AS winner_name,'auction' AS venue FROM auctions a INDEXED BY auction_seller_open_cards LEFT JOIN players s ON s.id=a.seller LEFT JOIN players w ON w.id=a.winner WHERE a.seller=? AND a.paid=0 AND a.closed=0 ORDER BY a.id DESC",
            id,
          ),
        ]
      : [];
    addListingMineStatus(this, myListings);
    for (const listing of myListings) references.add(listing.card);
    const shop = this.all(
      "SELECT * FROM weekly_shop INDEXED BY shop_open WHERE starts<=? AND ends>? AND buyer IS NULL ORDER BY id",
      now,
      now,
    );
    const shownCards = id ? showcaseRows(this, id) : [];
    const showcase = shownCards.map((row) => row.copy || row.card);
    for (const s of shop) references.add(s.card);
    for (const { card } of shownCards) references.add(card);
    if (specialPack) {
      for (const c of specialPack.cards) references.add(c.id);
    }
    if (summary.source?.provider === "ACDB")
      for (const id of [
        "acdb-character-76951",
        "acdb-character-130626",
        "acdb-character-7841",
      ])
        references.add(id);
    else
      for (const c of this.catalogStore.page("character", "", 1, 12).cards)
        references.add(c.id);
    const catalog = galleryCounts(this,this.catalogStore.cards([...references]));
    return {
      now,
      me,
      mahjong: this.economy.mahjong.state(id),
      gem: id ? this.economy.gem.read(id) : null,
      horseRace: id ? this.economy.horse.view(id) : null,
      ...this.economy.pachinko.view(id),
      notices,
      ...inboxSummary(this,id),
      catalog,
      streakPacks:id?this.all("SELECT tier,quantity FROM login_packs WHERE player=? AND quantity>0",id):[],
      specialPack,
      auctions,
      auctionWins: auctions.filter(
        (a) => a.winner === id && a.ends <= now && !a.claimed && !a.notified,
      ),
      pickems,
      settings: Object.fromEntries(
        this.all("SELECT * FROM settings").map((s) => [s.key, s.value]),
      ),
      inventory,
      cardFavorites: id ? this.economy.wishlist.favorites(id) : [],
      heldCardIds: id ? this.all(`SELECT DISTINCT card FROM ${ownedCardCopies} WHERE player=? AND in_inventory=0 AND available_at<=?`,id,now).map(row=>row.card) : [],
      wishlist: id ? this.economy.wishlist.read(id) : [],
      roles: this.publicRoles(),
      myListings,
      ledger: id
        ? this.all(
            "SELECT * FROM ledger WHERE player=? ORDER BY id DESC LIMIT 50",
            id,
          ).map((entry) => ({
            ...entry,
            reason: this.formatLedgerReason(entry.reason),
          }))
        : [],
      recentTrades: id ? this.economy.trades.recent(id) : [],
      ...(includeRanks ? { ranks } : {}),
      shop,
      communityMarket: this.economy.community.info(),
      showcase,
      activePickem:
        this.one(
          "SELECT * FROM pickems WHERE settled=0 AND ends>? ORDER BY id DESC LIMIT 1",
          now,
        ) || null,
      premiumRule: PREMIUM_RULE,
      catalogSummary: summary,
      counts: {
        players: this.one("SELECT count(*) AS n FROM players").n,
        cards: summary.total,
      },
    };
  }
  featuredCards() {
    return this.catalogStore.cards(
      drawFeatured(
        ["character", "seiyuu"].flatMap(
          (kind) => this.catalogStore.pool(kind).cards,
        ),
        this.rand,
      ).map((c) => c.id),
    );
  }
  publicRoles() {
    // Start from sparse role indexes and active subscriptions. Starting from
    // is_admin=0 instead would visit almost every player on every refresh.
    return Object.fromEntries(
      this.all(
        "WITH hidden_hosts AS (SELECT player FROM host_delegations WHERE hide_title=1) SELECT id,'Host' AS role FROM players WHERE is_admin=1 AND (id='368' OR id IN (SELECT player FROM host_delegations)) AND id NOT IN (SELECT player FROM hidden_hosts) UNION ALL SELECT id,'Quiz Maker' FROM players INDEXED BY players_quiz_makers WHERE is_quiz_maker=1 AND is_admin=0 UNION ALL SELECT id,'Donator' FROM players INDEXED BY active_donators WHERE donator_until>0 AND donator_until>? AND (is_admin=0 OR id IN (SELECT player FROM hidden_hosts)) AND is_quiz_maker=0 UNION SELECT p.id,'Donator' FROM paypal_donator_sales s JOIN paypal_donator_links l ON l.ref=s.link CROSS JOIN players p ON p.id=l.player WHERE s.revoked=0 AND s.expires>? AND (p.is_admin=0 OR p.id IN (SELECT player FROM hidden_hosts)) AND p.is_quiz_maker=0 UNION SELECT p.id,'Donator' FROM patreon_links t CROSS JOIN players p ON p.id=t.player WHERE t.valid_until>? AND (p.is_admin=0 OR p.id IN (SELECT player FROM hidden_hosts)) AND p.is_quiz_maker=0",
        this.now(),this.now(),this.now(),
      ).map((p) => [p.id, p.role]),
    );
  }
  searchProfiles(query, page = 1, limit = 50) {
    integer(page, 1, 10000);
    integer(limit, 1, 100);
    const search = profileSearchSql(typeof query === "string" ? query : "");
    return this.all(
      `SELECT p.id,COALESCE(p.display_name,p.name) AS name,p.avatar_card,p.avatar_crop,CASE WHEN COALESCE(p.private_balance,0)=1 THEN NULL ELSE p.earned END AS earned,COALESCE(p.private_balance,0) AS private_balance,(SELECT level FROM inventory i WHERE i.player=p.id AND i.card=p.avatar_card) AS avatar_level FROM players p WHERE ${search.where} ORDER BY CASE WHEN COALESCE(p.private_balance,0)=1 THEN 1 ELSE 0 END,p.earned DESC,p.id LIMIT ? OFFSET ?`,
      ...search.args,
      limit,
      (page - 1) * 50,
    ).map((row) => ({
      ...row,
      private_balance: !!row.private_balance,
    }));
  }
  profilesPage(query, page = 1, viewer = null) {
    const rows = this.searchProfiles(query, page, 51);
    let total = (page - 1) * 50 + rows.length;
    if (rows.length > 50 || (page > 1 && !rows.length)) {
      const search = profileSearchSql(query);
      total = this.one(`SELECT count(*) AS n FROM players p WHERE ${search.where}`, ...search.args).n;
    }
    return {
      profiles: this.friends.decorate(this.friends.withLastOnline(rows.slice(0, 50)), viewer),
      page,
      total,
      limit: 50,
      hasMore: rows.length > 50,
    };
  }
  profile(id, viewerId = null, { preview = false } = {}) {
    id = this.resolvePlayer(id);
    const p = this.player(id);
    const isSelf = viewerId === id;
    const hideBalance = !!p.private_balance && !isSelf;
    const hideCollection = !!p.private_collection && !isSelf;
    const stats = Object.fromEntries(
      this.all(
        "SELECT category,count(*) AS n FROM tour_events WHERE player=? GROUP BY category",
        id,
      ).map((r) => [r.category, r.n]),
    );
    const picks = this.one(
      "SELECT count(*) AS total,COALESCE(sum(CASE WHEN (p.mode='tour' AND v.winner=p.result_winner) OR (p.mode!='tour' AND ((v.winner='a' AND p.result_a>p.result_b) OR (v.winner='b' AND p.result_b>p.result_a) OR (v.winner='draw' AND p.mode='pair' AND p.result_a=p.result_b))) THEN 1 ELSE 0 END),0) AS correct FROM predictions v JOIN pickems p ON p.id=v.pickem WHERE v.player=? AND p.settled=1",
      id,
    );
    const showcase = showcaseRows(this, id);
    const inventory = hideCollection
      ? []
      : this.all(
          "SELECT i.*,v.image AS portrait,(SELECT count(*) FROM player_portraits pp WHERE pp.player=i.player AND pp.card=i.card) AS unlockedImages FROM inventory i LEFT JOIN portrait_choice v ON v.player=i.player AND v.card=i.card WHERE i.player=? ORDER BY position IS NULL,position" + (preview ? " LIMIT 20" : ""),
          id,
        );
    if (!preview) withEnhancedCopies(this,id,inventory);
    const collectionCount = hideCollection
      ? 0
      : this.one(
          "SELECT count(*) AS n FROM inventory WHERE player=?",
          id,
        ).n;
    return {
      ...this.friends.decorate([p],viewerId)[0],
      donator_until: isSelf ? p.donator_until : undefined,
      login_days: isSelf ? p.login_days : undefined,
      notice_preferences: isSelf ? p.notice_preferences : undefined,
      notify_friends_quiz: isSelf ? p.notify_friends_quiz : undefined,
      balance: hideBalance ? null : p.balance,
      earned: hideBalance ? null : p.earned,
      balanceHidden: hideBalance,
      collectionHidden: hideCollection,
      collectionCount,
      ...(preview ? {
        avatar_level: !hideCollection && p.avatar_card ? this.one("SELECT level FROM inventory WHERE player=? AND card=?",id,p.avatar_card)?.level : undefined,
        pinsPending: !!this.one("SELECT 1 FROM profile_anime WHERE player=? LIMIT 1",id),
      } : {}),
      titles: this.quiz.titles(id),
      aliases: this.all(
        "SELECT alias FROM account_aliases WHERE player=? ORDER BY alias",
        id,
      ).map((a) => a.alias),
      usernames: this.all(
        "SELECT label FROM usernames WHERE player=? ORDER BY at",
        id,
      ).map((a) => a.label),
      stats: {
        participation: stats.participation || 0,
        counting: stats.counting || 0,
        reporting: stats.reporting || 0,
        pickems: picks,
      },
      showcase,
      wishlist: this.economy.wishlist.read(id),
      featuredSong:featuredSong(this,id),
      featuredPlaylist:featuredPlaylist(this,id),
      pinnedAnime: preview ? [] : this.economy.anime.pinned(id, { hideOwnership: hideCollection }),
      completion: hideCollection ? null : this.economy.completion(id),
      inventory,
      cards: this.catalogStore.cards([
        ...new Set([
          ...inventory.slice(0, 20).map((i) => i.card),
          p.avatar_card,
          ...showcase.map((c) => c.card),
        ]),
      ]),
    };
  }
  resolvePlayer(value) {
    return (
      this.one("SELECT player FROM tour_account_links WHERE tour_id=?",value)?.player ||
      this.one("SELECT id FROM players WHERE id=?", value)?.id ||
      this.one(
        "SELECT player FROM account_aliases WHERE alias=?",
        String(value).trim().toLowerCase(),
      )?.player ||
      value
    );
  }
  pickemPage(player, page = 1) {
    integer(page, 1, 10000);
    const rows = this.all(
      "SELECT p.*,v.winner AS prediction,v.score_a AS prediction_a,v.score_b AS prediction_b FROM pickems p LEFT JOIN predictions v ON v.pickem=p.id AND v.player=? ORDER BY p.id DESC LIMIT 81 OFFSET ?",
      player || "",
      (page - 1) * 20,
    );
    return { pickems: rows.slice(0, 20), page, through: page - 1 + Math.ceil(rows.length / 20), hasMore: rows.length > 20 };
  }
}
const SCHEMA = `
CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY,name TEXT NOT NULL,balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0),earned INTEGER NOT NULL DEFAULT 0,daily TEXT,password TEXT,invite TEXT,invite_expires INTEGER);
CREATE TABLE IF NOT EXISTS account_lock_log(id INTEGER PRIMARY KEY AUTOINCREMENT,player TEXT NOT NULL,locked INTEGER NOT NULL,at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS aliases(alias TEXT PRIMARY KEY,player TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS aliases_player_alias ON aliases(player,alias);
CREATE TABLE IF NOT EXISTS list_registration_rewards(source TEXT PRIMARY KEY,player TEXT UNIQUE NOT NULL,paid_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tour_account_links(tour_id TEXT PRIMARY KEY,player TEXT NOT NULL UNIQUE);
CREATE VIEW IF NOT EXISTS account_aliases AS SELECT a.alias,a.player FROM aliases a WHERE NOT EXISTS(SELECT 1 FROM tour_account_links l WHERE l.tour_id=a.player)
UNION ALL SELECT a.alias,l.player FROM tour_account_links l JOIN aliases a ON a.player=l.tour_id;
CREATE TABLE IF NOT EXISTS alias_provenance(alias TEXT PRIMARY KEY,player TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('sheet','manual')));
CREATE TABLE IF NOT EXISTS usernames(username TEXT PRIMARY KEY,player TEXT NOT NULL,label TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS usernames_player ON usernames(player);
CREATE TABLE IF NOT EXISTS tour_events(player TEXT NOT NULL,category TEXT NOT NULL,event TEXT NOT NULL,PRIMARY KEY(player,category,event));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,player TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS host_access_log(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,player TEXT NOT NULL,enabled INTEGER NOT NULL,at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS host_delegations(player TEXT PRIMARY KEY,granted_by TEXT NOT NULL CHECK(granted_by='368'));
CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS catalog(id TEXT PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL,series TEXT NOT NULL DEFAULT '',image TEXT NOT NULL DEFAULT '',source TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS inventory(player TEXT NOT NULL,card TEXT NOT NULL,copies INTEGER NOT NULL CHECK(copies>=1),level INTEGER NOT NULL,PRIMARY KEY(player,card));
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY AUTOINCREMENT,player TEXT NOT NULL,delta INTEGER NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ledger_player ON ledger(player,id);
CREATE TABLE IF NOT EXISTS auctions(id INTEGER PRIMARY KEY AUTOINCREMENT,card TEXT NOT NULL,kind TEXT NOT NULL,starts INTEGER NOT NULL,ends INTEGER NOT NULL,bid INTEGER NOT NULL DEFAULT 0,winner TEXT,closed INTEGER NOT NULL DEFAULT 0,claimed INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS auction_week ON auctions(starts,kind);
CREATE INDEX IF NOT EXISTS auction_winner ON auctions(winner,ends);
CREATE TABLE IF NOT EXISTS pickems(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,tour TEXT NOT NULL,team_a TEXT NOT NULL,team_b TEXT NOT NULL,ends INTEGER NOT NULL,winner_reward INTEGER NOT NULL,score_reward INTEGER NOT NULL,settled INTEGER NOT NULL DEFAULT 0,result_a INTEGER,result_b INTEGER);
CREATE INDEX IF NOT EXISTS pickems_unsettled ON pickems(id DESC,ends) WHERE settled=0;
CREATE TABLE IF NOT EXISTS predictions(pickem INTEGER NOT NULL,player TEXT NOT NULL,winner TEXT NOT NULL,score_a INTEGER NOT NULL,score_b INTEGER NOT NULL,PRIMARY KEY(pickem,player));
CREATE INDEX IF NOT EXISTS predictions_player_pickem ON predictions(player,pickem);
CREATE TABLE IF NOT EXISTS receipts(scope TEXT NOT NULL,key TEXT NOT NULL,input TEXT NOT NULL,result TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(scope,key));
`;
