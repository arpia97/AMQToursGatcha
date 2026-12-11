import {equivalentAliases,matchingAnimeIds} from './songbook-identities.js';
import {lockSongListing,checkSongBuyer} from './song-market.js';
import {findEnhancedCopy} from './enhanced-copies.js';
import {transferCardState} from './transfer-card-state.js';
import { pruneFavorite } from "./card-ownership.js";
import { fail, integer, text } from "./engine.js";
import {matchesSong} from "../public/song-filters.js";
import { cardMatcher, titleSearchMatcher } from "../public/search.js";
import { cardComparator } from "../public/card-display.js";
import { RARITIES } from "../public/card-values.js";

// Listings escrow one copy; offers escrow a bundle. All changes share one transaction.
export class Trades {
  sellerWishlist(player,id) {
    this.e.assertAccountUnlocked(player);
    const listing=this.e.one("SELECT seller FROM trade_listings WHERE id=? AND status='open'",id);
    if(!listing || listing.seller===player) fail("Choose another player's open listing.",404);
    return this.e.all(`SELECT w.card FROM card_wishlist w
      JOIN inventory i ON i.player=? AND i.card=w.card AND i.copies>0
      WHERE w.player=?`,player,listing.seller).map(row=>row.card);
  }
  constructor(e) {
    this.e = e;
    for (const sql of SCHEMA.split(";").filter((s) => s.trim())) e.run(sql);
    if(!e.all("PRAGMA table_info(trade_listings)").some(c=>c.name==='song_info'))
      e.run("ALTER TABLE trade_listings ADD COLUMN song_info TEXT");
    if (!e.all('PRAGMA table_info(trade_offer_cards)').some(c => c.name === 'song_info'))
      e.run('ALTER TABLE trade_offer_cards ADD COLUMN song_info TEXT');
    if (
      !e
        .all("PRAGMA table_info(trade_offers)")
        .some((c) => c.name === "credits")
    ) {
      e.run(
        "ALTER TABLE trade_offers ADD COLUMN credits INTEGER NOT NULL DEFAULT 0",
      );
    }
  }
  listing(id) {
    const row = this.e.one(
      "SELECT * FROM trade_listings WHERE id=?",
      integer(id, 1),
    );
    if (!row) fail("This trade listing does not exist.", 404);
    return row;
  }
  open(id) {
    const row = this.listing(id);
    if (row.status !== "open") fail("This trade listing has closed.", 409);
    return row;
  }
  offer(id) {
    const row = this.e.one(
      "SELECT * FROM trade_offers WHERE id=?",
      integer(id, 1),
    );
    if (!row || row.status !== "open")
      fail("This offer is no longer available.", 409);
    return row;
  }
  recent(player) {
    const fields = "l.id,l.seller,l.card,l.song_info,l.accepted_offer AS offer_id,o.proposer,o.card AS offered_card,o.credits,COALESCE(ps.display_name,ps.name,l.seller) AS seller_name,COALESCE(pp.display_name,pp.name,o.proposer) AS proposer_name";
    // Limit both participant lookups before merging, independent of global history.
    const sold = this.e.all(
      `SELECT ${fields},l.updated_at AS at FROM trade_listings l INDEXED BY trade_recent_seller JOIN trade_offers o ON o.id=l.accepted_offer LEFT JOIN players ps ON ps.id=l.seller LEFT JOIN players pp ON pp.id=o.proposer WHERE l.seller=? AND l.status='completed' ORDER BY l.updated_at DESC,l.id DESC LIMIT 25`,
      player,
    );
    const offered = this.e.all(
      `SELECT ${fields},o.updated_at AS at FROM trade_offers o INDEXED BY trade_recent_proposer JOIN trade_listings l ON l.id=o.listing LEFT JOIN players ps ON ps.id=l.seller LEFT JOIN players pp ON pp.id=o.proposer WHERE o.proposer=? AND o.status='accepted' AND l.status='completed' AND l.accepted_offer=o.id ORDER BY o.updated_at DESC,o.listing DESC LIMIT 25`,
      player,
    );
    const rows = [...new Map([...sold, ...offered].map(r => [r.id, r])).values()]
      .sort((a, b) => b.at - a.at || b.id - a.id).slice(0, 25);
    if (!rows.length) return [];
    const bundles = new Map();
    for (const c of this.e.all(
      `SELECT offer,card,song_info FROM trade_offer_cards WHERE offer IN (${rows.map(() => "?").join(",")}) ORDER BY offer,position`,
      ...rows.map(r => r.offer_id),
    )) {
      if (!bundles.has(c.offer)) bundles.set(c.offer, []);
      bundles.get(c.offer).push(c);
    }
    const ids = [...new Set(rows.flatMap(r => [r.card, ...(bundles.get(r.offer_id)?.filter(c => !c.song_info).map(c => c.card) || [r.offered_card])]))];
    const names = new Map(this.e.catalogStore.cards(ids).map(c => [c.id, c.name]));
    return rows.map(r => {
      const seller = r.seller === player;
      const listed = [r.song_info?JSON.parse(r.song_info).title:names.get(r.card) || r.card];
      const bundle = (bundles.get(r.offer_id) || [{card:r.offered_card}]).map(c => c.song_info ? JSON.parse(c.song_info).title : names.get(c.card) || c.card);
      return {
        id: r.id, at: r.at, role: seller ? "seller" : "proposer",
        partnerId: seller ? r.proposer : r.seller,
        partnerName: seller ? r.proposer_name : r.seller_name,
        credits: r.credits, givenCards: seller ? listed : bundle,
        receivedCards: seller ? bundle : listed,
      };
    });
  }
  take(player, b) {
    const card = text(b.card, 100),
      variant = b.variant;
    if (!this.e.catalogStore.card(card)) fail("Unknown card.");
    if (typeof variant !== "string" || !["extra","card"].includes(variant) && !variant.startsWith("copy:")) fail("Choose an owned copy.");
    const item = this.e.one(
      "SELECT * FROM inventory WHERE player=? AND card=?",
      player,
      card,
    );
    if (!item) fail("You do not own that card.");
    const level = variant === "extra" ? 1 : variant === "card" ? item.level : findEnhancedCopy(this.e,player,card,variant).level;
    if (b.expectedLevel !== level)
      fail("This card changed. Choose it again before trading.", 409);
    const artwork=transferCardState(this.e,player,card,variant,item.copies);
    return { card, artwork, level: this.e.economy.take(player, card, variant, {escrow:true,expectedCompanion:b.expectedCompanion}) };
  }
  takeSong(player, id, unprotect=false) {
    const card = lockSongListing(this.e, player, id, unprotect);
    const row = this.e.one('SELECT recording FROM songbook_owned WHERE id=? AND player=?', id, player);
    const {title, artist, anime} = JSON.parse(row.recording);
    return {card, level:1, artwork:null, song:{title, artist, anime}};
  }
  offerCards(o) {
    const rows = this.e.all(
      "SELECT card,level,extra_copies,artwork,song_info FROM trade_offer_cards WHERE offer=? ORDER BY position",
      o.id,
    );
    return rows.length
      ? rows.map((r) => ({
          card: r.card,
          level: r.level,
          ...(r.song_info ? {song:JSON.parse(r.song_info)} : {}),
          ...(r.artwork ? {artwork:r.artwork} : {}),
          ...(r.extra_copies ? { extra_copies: r.extra_copies } : {}),
        }))
      : [
          {
            card: o.card,
            level: o.level,
            ...(o.extra_copies ? { extra_copies: o.extra_copies } : {}),
          },
        ];
  }
  takeBundle(player, b, recipient) {
    const rows = b.cards === undefined ? [b] : b.cards;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 10)
      fail("Offer between 1 and 10 card copies or songs.");
    const groups = new Map();
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row))
        fail("Choose valid offer cards.");
      if (row.song !== undefined) {
        if (row.card !== undefined || row.variant !== undefined) fail('Choose a card or a song per item.');
        continue;
      }
      const id = text(row.card, 100);
      if (!["extra", "card"].includes(row.variant))
        fail("Choose a spare copy or your base card.");
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(row);
    }
    // Validate against the original inventory before consuming any copy. Extras
    // are consumed before the enhanced base so its level cannot be downgraded.
    for (const [id, copies] of groups) {
      const item = this.e.one(
        "SELECT * FROM inventory WHERE player=? AND card=?",
        player,
        id,
      );
      if (!item) fail("You do not own that card.");
      if (item.protected)
        fail("This card is protected. Unprotect it before trading.", 409);
      if (
        copies.length > item.copies ||
        copies.filter((c) => c.variant === "extra").length > item.copies - 1 ||
        copies.filter((c) => c.variant === "card").length > 1
      )
        fail("There are not enough available copies for this offer.", 409);
      if (
        copies.some(
          (c) => c.expectedLevel !== (c.variant === "extra" ? 1 : item.level),
        )
      )
        fail("This card changed. Choose it again before trading.", 409);
    }
    const result = new Array(rows.length);
    for (const variant of ["extra", "card"])
      rows.forEach((row, index) => {
        if (row.variant === variant) result[index] = this.take(player, row);
      });
    rows.forEach((row, index) => {
      if (row.song === undefined) return;
      const song = this.takeSong(player, row.song);
      checkSongBuyer(this.e, recipient, song.card);
      result[index] = song;
    });
    return result;
  }
  returnOffer(o, status = "returned") {
    for (const c of this.offerCards(o))
      this.e.economy.acquire(o.proposer, c.card, c.level, c.extra_copies,c.artwork);
    if (Number(o.credits) > 0) {
      const l = this.e.one(
        "SELECT l.card,l.song_info,COALESCE(p.display_name,p.name,l.seller) AS seller_name FROM trade_listings l LEFT JOIN players p ON p.id=l.seller WHERE l.id=?",
        o.listing,
      );
      const cardName = l?.song_info?JSON.parse(l.song_info).title:l ? this.e.catalogStore.card(l.card)?.name || l.card : "trade";
      const sellerName = l?.seller_name || "player";
      this.e.wallet(
        o.proposer,
        Number(o.credits),
        `Trade offer return: ${cardName} from ${sellerName}`,
      );
    }
    this.e.run(
      "UPDATE trade_offers SET status=?,updated_at=? WHERE id=?",
      status,
      this.e.now(),
      o.id,
    );
  }
  close(l, skipPlayer = null) {
    if (l.seller !== skipPlayer)
      this.e.economy.acquire(l.seller, l.card, l.level, l.extra_copies,l.artwork);
    else if(l.song_info)this.e.economy.acquire(l.seller,l.card,l.level);
    for (const o of this.e.all(
      "SELECT * FROM trade_offers WHERE listing=? AND status='open'",
      l.id,
    )) {
      if (o.proposer === skipPlayer)
        this.e.run(
          "UPDATE trade_offers SET status='cancelled',updated_at=? WHERE id=?",
          this.e.now(),
          o.id,
        );
      else this.returnOffer(o);
    }
    this.e.run(
      "UPDATE trade_listings SET status='cancelled',updated_at=? WHERE id=?",
      this.e.now(),
      l.id,
    );
  }
  resetPlayer(player) {
    for (const l of this.e.all(
      "SELECT * FROM trade_listings WHERE seller=? AND status='open'",
      player,
    ))
      this.close(l, player);
    for (const row of this.e.all(`SELECT c.card FROM trade_offers o JOIN trade_offer_cards c ON c.offer=o.id
      WHERE o.proposer=? AND o.status='open' AND c.song_info IS NOT NULL`, player))
      this.e.economy.acquire(player, row.card, 1);
    // A reset removes that player's offers while preserving everybody else's cards.
    this.e.run(
      "UPDATE trade_offers SET status='cancelled',updated_at=? WHERE proposer=? AND status='open'",
      this.e.now(),
      player,
    );
  }
  action(player, action, b) {
    if (!action.startsWith("trade-") || action === "trade-card") return null;
    const e = this.e;
    if (action === "trade-list") {
      if (
        e.one(
          "SELECT count(*) n FROM trade_listings WHERE seller=? AND status='open'",
          player,
        ).n >= 20 && !e.player(player).donator
      )
        fail("You can have up to 20 open trade listings.");
      const song=b.song!==undefined;
      const c = song ? this.takeSong(player, b.song, b.unprotect) : this.take(player, b);
      const info = song ? JSON.stringify(c.song) : null;
      e.run(
        "INSERT INTO trade_listings(seller,card,level,created_at,updated_at,artwork,song_info) VALUES(?,?,?,?,?,?,?)",
        player,
        c.card,
        c.level,
        e.now(),
        e.now(),
        c.artwork,
        info,
      );
      return {
        message: song?"Song listed for trade.":"Card listed for trade.",
        listing: e.one("SELECT last_insert_rowid() id").id,
      };
    }
    if (action === "trade-offer") {
      const l = this.open(b.listing);
      if (l.seller === player) fail("You cannot offer on your own trade.");
      e.assertAccountUnlocked(l.seller);
      if(l.song_info)checkSongBuyer(e,player,l.card);
      if (
        e.one(
          "SELECT id FROM trade_offers WHERE listing=? AND proposer=? AND status='open'",
          l.id,
          player,
        )
      )
        fail("Withdraw your current offer before offering another card.", 409);
      if (
        e.one(
          "SELECT count(*) n FROM trade_offers WHERE proposer=? AND status='open'",
          player,
        ).n >= 20 && !e.player(player).donator
      )
        fail("You can have up to 20 open offers.");
      if (
        e.one(
          "SELECT count(*) n FROM trade_offers WHERE listing=? AND status='open'",
          l.id,
        ).n >= 20 && !e.player(l.seller).donator
      )
        fail("This listing already has 20 offers.", 409);
      const credits =
        b.credits !== undefined && b.credits !== null && b.credits !== ""
          ? integer(b.credits, 0, 1000000000)
          : 0;
      if (credits > 0) {
        const cardName = l.song_info?JSON.parse(l.song_info).title:e.catalogStore.card(l.card)?.name || l.card;
        const sellerName =
          e.one("SELECT COALESCE(display_name,name) AS name FROM players WHERE id=?", l.seller)
            ?.name || l.seller;
        e.wallet(player, -credits, `Trade offer escrow: ${cardName} to ${sellerName}`);
      }
      const cards = this.takeBundle(player, b, l.seller),
        c = cards[0];
      e.run(
        "INSERT INTO trade_offers(listing,proposer,card,level,credits,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
        l.id,
        player,
        c.card,
        c.level,
        credits,
        e.now(),
        e.now(),
      );
      const offer = e.one("SELECT last_insert_rowid() id").id;
      cards.forEach((c, position) =>
        e.run(
          "INSERT INTO trade_offer_cards(offer,position,card,level,artwork,song_info) VALUES(?,?,?,?,?,?)",
          offer,
          position,
          c.card,
          c.level,
          c.artwork,
          c.song ? JSON.stringify(c.song) : null,
        ),
      );
      e.economy.notices.add(
        l.seller,
        "trade-offer:" + offer,
        "trade-request",
        l.card,
        l.level,
        credits,
        {
          listing: l.id,
          offer,
          proposer: player,
          name: e.player(player).name,
          count: cards.length,
          songCount: cards.filter(c => c.song).length,
          ...(l.song_info ? {songName:JSON.parse(l.song_info).title} : {}),
          credits,
        },
      );
      return {
        message:
          "Trade offer sent. Your items" +
          (credits > 0 ? " and credits are" : " are") +
          " held until accepted, declined or withdrawn.",
      };
    }
    if (action === "trade-cancel") {
      const l = this.open(b.listing);
      if (l.seller !== player)
        fail("Only the listing owner can cancel this trade.", 403);
      this.close(l);
      return { message: "Trade cancelled. All held items were returned." };
    }
    if (["trade-withdraw", "trade-decline", "trade-accept"].includes(action)) {
      const o = this.offer(b.offer),
        l = this.open(o.listing);
      if (action === "trade-withdraw") {
        if (o.proposer !== player)
          fail("You can only withdraw your own offer.", 403);
        this.returnOffer(o, "withdrawn");
        return { message: "Offer withdrawn. Your offered items and any credits were returned." };
      }
      if (l.seller !== player)
        fail("Only the listing owner can choose an offer.", 403);
      if (action === "trade-decline") {
        this.returnOffer(o, "declined");
        return { message: "Offer declined. The offered items were returned." };
      }
      // Acceptance must also respect a locked proposer, including old offers.
      e.assertAccountUnlocked(o.proposer);
      if(l.song_info)checkSongBuyer(e,o.proposer,l.card);
      const offered = this.offerCards(o);
      for (const c of offered) if (c.song) checkSongBuyer(e, l.seller, c.card);
      for (const c of offered)
        e.economy.acquire(l.seller, c.card, c.level, c.extra_copies,c.artwork);
      e.economy.acquire(o.proposer, l.card, l.level, l.extra_copies,l.artwork);
      if (Number(o.credits) > 0) {
        const cardName = l.song_info?JSON.parse(l.song_info).title:e.catalogStore.card(l.card)?.name || l.card;
        const proposerName =
          e.one("SELECT COALESCE(display_name,name) AS name FROM players WHERE id=?", o.proposer)
            ?.name || o.proposer;
        e.wallet(
          l.seller,
          Number(o.credits),
          `Trade accepted: ${cardName} with ${proposerName}`,
        );
      }
      e.run(
        "UPDATE trade_offers SET status='accepted',updated_at=? WHERE id=?",
        e.now(),
        o.id,
      );
      for (const other of e.all(
        "SELECT * FROM trade_offers WHERE listing=? AND status='open'",
        l.id,
      ))
        this.returnOffer(other);
      e.run(
        "UPDATE trade_listings SET status='completed',accepted_offer=?,updated_at=? WHERE id=?",
        o.id,
        e.now(),
        l.id,
      );
      pruneFavorite(e,l.seller,l.card);
      for (const card of new Set(offered.map(item=>item.card))) pruneFavorite(e,o.proposer,card);
      return {
        message: "Trade completed. All items are now in their new collections.",
      };
    }
    fail("Unknown trade action.", 404);
  }
  browseSongs(select,args,player,oldest,offset){
    const order=oldest?'ASC':'DESC';
    const owned=new Set(this.e.all('SELECT alias FROM songbook_alias WHERE player=?',player).map(row=>row.alias));
    if(!owned.size)return this.e.all(`${select} ORDER BY l.id ${order} LIMIT 49 OFFSET ?`,...args,offset);
    const visible=[];
    let cursor=oldest?0:Number.MAX_SAFE_INTEGER, skipped=0;
    while(visible.length<49){
      const batch=this.e.all(`${select} AND l.id${oldest?'>':'<'}? ORDER BY l.id ${order} LIMIT 100`,...args,cursor);
      if(!batch.length)break;
      const aliases=new Map(this.e.all(`SELECT s.token,json_group_array(a.alias) AS aliases FROM song_listed s
        JOIN songbook_alias a ON a.player=s.seller AND a.owned=s.owned
        WHERE s.token IN (SELECT value FROM json_each(?)) GROUP BY s.token`,JSON.stringify(batch.map(row=>row.card)))
        .map(row=>[row.token,equivalentAliases(JSON.parse(row.aliases))]));
      for(const row of batch){
        if(aliases.get(row.card)?.some(alias=>owned.has(alias)))continue;
        if(skipped<offset)skipped++;
        else visible.push(row);
        if(visible.length===49)break;
      }
      if(batch.length<100)break;
      cursor=batch.at(-1).id;
    }
    return visible;
  }
  page(
    player,
    {
      view = "browse",
      page = 1,
      query = "",
      kind = "both",
      rarity = "",
      role = "",
      strict = false,
      sort = "newest",
      wishlistOnly = false,
      favoritesOnly = false,
      friendsOnly = false,
      hideCompleted = false,
    } = {},
  ) {
    integer(page, 1, 10000);
    if (!["browse", "listings", "offers"].includes(view))
      fail("Unknown trade view.");
    if (view !== "browse" && !player) fail("Sign in to see your trades.", 401);
    if (wishlistOnly && !player) fail("Sign in to use your wishlist.", 401);
    if (favoritesOnly && !player) fail("Sign in to filter by favorites.", 401);
    const activeKind = ["character", "seiyuu","song"].includes(kind) ? kind : "both";
    const activeRarity = [...RARITIES, "Pending"].includes(rarity) ? rarity : "";
    const activeRole = activeKind === "character" && role ? String(role).slice(0, 60) : "";
    const activeSort = ["newest", "oldest", "rarity", "rarity-low", "level", "level-low", "name", "name-desc"].includes(sort)
      ? sort
      : "newest";
    let where =
      view === "listings"
        ? hideCompleted
          ? "l.seller=? AND l.status='open'"
          : "l.seller=?"
        : view === "offers"
          ? hideCompleted
            ? "l.status='open' AND EXISTS(SELECT 1 FROM trade_offers mine WHERE mine.listing=l.id AND mine.proposer=? AND mine.status='open')"
            : "EXISTS(SELECT 1 FROM trade_offers mine WHERE mine.listing=l.id AND mine.proposer=?)"
          : "l.status='open'";
    const args = view === "browse" ? [] : [player];
    const songs=activeKind==="song";
    where+=songs?" AND l.song_info IS NOT NULL":" AND l.song_info IS NULL";
    if (wishlistOnly && !songs) {
      where +=
        " AND EXISTS(SELECT 1 FROM card_wishlist w WHERE w.player=? AND w.card=l.card)";
      args.push(player);
    }
    if (favoritesOnly && !songs) {
      where += " AND l.card IN (SELECT value FROM json_each(?))";
      args.push(JSON.stringify(this.e.economy.wishlist.favorites(player)));
    }
    const friendScope = this.e.friends.filter("l.seller", player, friendsOnly);
    where += friendScope.sql;
    args.push(...friendScope.args);
    query = String(query || "")
      .trim()
      .slice(0, 100);
    if(songs&&query){
      const animeIds=new Set(matchingAnimeIds(query,strict)),matches=titleSearchMatcher(query,strict);
      const filters={q:query,exact:strict};
      const ids=this.e.all(`SELECT l.id,l.song_info,coalesce(p.display_name,p.name,l.seller) AS seller_name
        FROM trade_listings l LEFT JOIN players p ON p.id=l.seller WHERE ${where}`,...args).filter(row=>{
        const song=JSON.parse(row.song_info);
        return matches(row.seller_name)||matchesSong(song,filters)||song.anime?.some(a=>animeIds.has(a.mal));
      }).map(row=>row.id);
      where+=" AND l.id IN (SELECT value FROM json_each(?))";
      args.push(JSON.stringify(ids));
    }
    const select = `SELECT l.*,COALESCE(p.display_name,p.name,l.seller) seller_name,(SELECT count(*) FROM trade_offers o WHERE o.listing=l.id AND o.status='open') offer_count FROM trade_listings l LEFT JOIN players p ON p.id=l.seller WHERE ${where}`;
    const hasFilter =
      !!query || activeKind !== "both" || !!activeRarity || !!activeRole;
    let rows;
    if(songs&&view==="browse"&&player)rows=this.browseSongs(select,args,player,activeSort==="oldest",(page-1)*12);
    else if(songs)rows=this.e.all(`${select} ORDER BY ${activeSort==="oldest"?"l.id ASC":"l.id DESC"} LIMIT 49 OFFSET ?`,...args,(page-1)*12);
    else if (!hasFilter && activeSort === "newest")
      rows = this.e.all(
        `${select} ORDER BY l.id DESC LIMIT 49 OFFSET ?`,
        ...args,
        (page - 1) * 12,
      );
    else {
      // Filter/sort visible listings without scanning the full catalogue or exposing private offers.
      const matches = query ? cardMatcher(query, strict) : null,
        offset = (page - 1) * 12,
        needSorted = activeSort !== "newest",
        filtered = [];
      let cursor = Number.MAX_SAFE_INTEGER;
      while (needSorted || filtered.length < offset + 49) {
        const batch = this.e.all(
          `${select} AND l.id<? ORDER BY l.id DESC LIMIT 100`,
          ...args,
          cursor,
        );
        if (!batch.length) break;
        const cards = new Map(
          this.e.catalogStore
            .cards([...new Set(batch.map((l) => l.card))])
            .map((c) => [c.id, c]),
        );
        for (const l of batch) {
          const c = cards.get(l.card);
          if (activeKind !== "both" && c?.kind !== activeKind) continue;
          if (activeRarity && (c?.rarity || "Pending") !== activeRarity) continue;
          if (activeRole && c?.role !== activeRole) continue;
          if (matches && !matches(c, l.seller_name))
            continue;
          filtered.push({ l, c });
        }
        if (batch.length < 100) break;
        cursor = batch.at(-1).id;
      }
      if (needSorted) {
        const rarityCmp = cardComparator(activeSort.startsWith("rarity")?activeSort:"rarity"),
          nameCmp = cardComparator(activeSort);
        filtered.sort((a, b) => {
          if (activeSort === "oldest") return a.l.id-b.l.id;
          if (activeSort.startsWith("rarity"))
            return rarityCmp(a.c || {}, b.c || {}) || b.l.id - a.l.id;
          if (activeSort.startsWith("level"))
            return (
              (b.l.level - a.l.level) * (activeSort === "level-low" ? -1 : 1) ||
              rarityCmp(a.c || {}, b.c || {}) ||
              b.l.id - a.l.id
            );
          return nameCmp(a.c || {}, b.c || {}) || b.l.id - a.l.id;
        });
      }
      rows = filtered.slice(offset, offset + 49).map((x) => x.l);
    }
    const items = rows.slice(0, 12).map((l) => ({
      ...l,
      ...(l.song_info?{song:JSON.parse(l.song_info)}:{}),
      offers: player
        ? this.e
            .all(
              `SELECT o.*,COALESCE(p.display_name,p.name,o.proposer) proposer_name FROM trade_offers o LEFT JOIN players p ON p.id=o.proposer WHERE o.listing=? AND ${l.seller === player ? "o.status IN ('open','accepted')" : "o.proposer=?"} ORDER BY o.id DESC`,
              l.id,
              ...(l.seller === player ? [] : [player]),
            )
            .map((o) => ({ ...o, cards: this.offerCards(o) }))
        : [],
    }));
    return {
      items,
      page,
      query,
      kind: activeKind,
      rarity: activeRarity,
      role: activeRole,
      sort: activeSort,
      wishlistOnly,
      hideCompleted,
      through: page - 1 + Math.ceil(rows.length / 12), hasMore: rows.length > 12,
      cards: this.e.catalogStore.cards([
        ...new Set(
          items.flatMap((l) => [
            l.card,
            ...l.offers.flatMap((o) => o.cards.map((c) => c.card)),
          ]),
        ),
      ]),
    };
  }
}
const SCHEMA = `
CREATE TABLE IF NOT EXISTS trade_listings(id INTEGER PRIMARY KEY AUTOINCREMENT,seller TEXT NOT NULL,card TEXT NOT NULL,level INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'open',accepted_offer INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS trade_offers(id INTEGER PRIMARY KEY AUTOINCREMENT,listing INTEGER NOT NULL,proposer TEXT NOT NULL,card TEXT NOT NULL,level INTEGER NOT NULL,credits INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'open',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS trade_offer_cards(offer INTEGER NOT NULL,position INTEGER NOT NULL,card TEXT NOT NULL,level INTEGER NOT NULL,PRIMARY KEY(offer,position));
CREATE INDEX IF NOT EXISTS trade_recent_seller ON trade_listings(seller,updated_at DESC,id DESC) WHERE status='completed';
CREATE INDEX IF NOT EXISTS trade_recent_proposer ON trade_offers(proposer,updated_at DESC,listing DESC) WHERE status='accepted';
CREATE INDEX IF NOT EXISTS trade_browse ON trade_listings(status,id);
CREATE INDEX IF NOT EXISTS trade_seller ON trade_listings(seller,id);
CREATE INDEX IF NOT EXISTS trade_seller_open ON trade_listings(seller) WHERE status='open';
CREATE INDEX IF NOT EXISTS trade_proposer_open ON trade_offers(proposer) WHERE status='open';
CREATE INDEX IF NOT EXISTS trade_offer_listing ON trade_offers(listing,status,id);
CREATE INDEX IF NOT EXISTS trade_offer_player ON trade_offers(proposer,id);
CREATE UNIQUE INDEX IF NOT EXISTS trade_one_offer ON trade_offers(listing,proposer) WHERE status='open';
`;
