import {withEnhancedCopies} from './enhanced-copies.js';
import { fail, text } from "./engine.js";
import { batchSaleQuote, reviewedBatchSale } from "../public/card-management.js";
import { pruneFavorite } from "./card-ownership.js";
import { settleRemovedMineCards } from "./credit-mine.js";
export class CardManagement {
  constructor(e) {
    this.e = e;
  }
  action(player, action, b) {
    const e = this.e;
    if (action === "unwish-all" || action === "unprotect-all") {
      const unwish = action === "unwish-all";
      const sql = unwish
        ? "DELETE FROM card_wishlist WHERE player=? RETURNING card"
        : "UPDATE inventory SET protected=0 WHERE player=? AND protected<>0 RETURNING card";
      const count = e.all(sql, player).length;
      const noun = count === 1 ? "card" : "cards";
      return { count, message: unwish ? `Removed ${count} ${noun} from your wishlist.` : `Unprotected ${count} ${noun}.` };
    }
    if (action === "protect-card") {
      const card = text(b.card, 100);
      if (typeof b.protected !== "boolean")
        fail("Choose protect or unprotect.");
      if (
        !e.one(
          "SELECT card FROM inventory WHERE player=? AND card=?",
          player,
          card,
        )
      )
        fail("You do not own that card.", 409);
      e.run(
        "UPDATE inventory SET protected=? WHERE player=? AND card=?",
        b.protected ? 1 : 0,
        player,
        card,
      );
      return {
        message: b.protected
          ? "Card protected. All copies are kept safe from selling, listing and fusion."
          : "Card unprotected.",
      };
    }
    if (action === "trade-card") {
      const card = text(b.card, 100);
      if (typeof b.forTrade !== "boolean" && typeof b.for_trade !== "boolean")
        fail("Choose trade status.");
      const forTrade =
        typeof b.forTrade === "boolean" ? b.forTrade : b.for_trade;
      const item=e.one("SELECT protected FROM inventory WHERE player=? AND card=?",player,card);
      if(!item)fail("You do not own that card.",409);
      e.run(
        "UPDATE inventory SET for_trade=? WHERE player=? AND card=?",
        forTrade ? 1 : 0,
        player,
        card,
      );
      return {
        message: forTrade
          ? "Card marked for trade. Other players can see you are willing to trade or sell this card."
          : "Card trade marker removed.",
      };
    }
    if (action !== "sell-batch") return null;
    const f = b.filters;
    if (
      !f ||
      typeof f.query !== "string" ||
      f.query.length > 100 ||
      typeof f.upgradable !== "boolean" ||
      !["", "main", "supporting"].includes(f.role) ||
      ![
        "",
        "AG",
        "Ubers",
        "SSS",
        "SS",
        "S",
        "A",
        "B",
        "C",
        "D",
        "Pending",
      ].includes(f.rarity)
    )
      fail("Invalid sale filters.");
    const inventory = withEnhancedCopies(e,player,e.all("SELECT * FROM inventory WHERE player=?", player));
    const cards = new Map(
      e.catalogStore
        .cards(inventory.filter((i) => !i.protected).map((i) => i.card))
        .map((c) => [c.id, c]),
    );
    const quote = batchSaleQuote(inventory, (id) => cards.get(id), f);
    if (!quote.items.length) fail("No unprotected cards match this sale.", 409);
    const sale = reviewedBatchSale(quote, b.expectedItems);
    if (!sale)
      fail(
        "The matching cards, protection, rarity or sale values changed. Review the batch again.",
        409,
      );
    if (f.mode === "all") settleRemovedMineCards(e,player,sale.items.map(i=>i.card));
    for (const i of sale.items) {
      if (f.mode === "extras")
        e.run(
          "UPDATE inventory SET copies=1 WHERE player=? AND card=?",
          player,
          i.card,
        );
      else {
        e.run(
          "DELETE FROM inventory WHERE player=? AND card=?",
          player,
          i.card,
        );
        pruneFavorite(e,player,i.card);
        e.run(
          "DELETE FROM profile_showcase WHERE player=? AND card=?",
          player,
          i.card,
        );
        e.run(
          "UPDATE players SET avatar_card=NULL WHERE id=? AND avatar_card=?",
          player,
          i.card,
        );
      }
    }
    e.wallet(
      player,
      sale.total,
      "Batch card sale: " + sale.count + " copies",
    );
    return {
      message: `Sold ${sale.count} copies for ${sale.total.toLocaleString("en-US")} credits.`,
      price: sale.total,
      count: sale.count,
    };
  }
}
