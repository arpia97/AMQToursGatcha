import { marketNoticeHref } from "./market-notice-link.js";
import { routeHref } from "./site-navigation.js";
import { cardFrameClass, cardAura, enhancementBadge } from "./card-frames.js";
import { quizDuration } from "./quiz-time.js";
import { quizRarity } from "./quiz-rules.js";
import { playQuizHref } from "./play-navigation.js";
import { songPoster } from "./song-posters.js";

const isSongNotice = notice => !!notice.metadata?.songName || notice.card?.startsWith("song-listing:");
function offerItems(notice) {
  const total = Number(notice.metadata?.count) || 1;
  const songs = Math.min(total, Number(notice.metadata?.songCount) || 0);
  return [[total - songs,"card"],[songs,"song"]].filter(([count]) => count > 0)
    .map(([count,type]) => count + " " + type + (count === 1 ? "" : "s")).join(" and ");
}
function formatQuizAttempt(score, durationMs) {
  if (!Number.isInteger(score)) return "";
  const time =
    Number.isSafeInteger(durationMs) && durationMs >= 0
      ? ` (${quizDuration(durationMs)})`
      : "";
  return `${score} / 20${time}`;
}
export function noticeCopy(notice) {
  switch (notice.kind) {
    case "quiz-personal-beaten":
    case "quiz-friend-beaten":
    case "quiz-leader-beaten": {
      const byName = notice.metadata?.byName || "Another player",
        nextAttempt = formatQuizAttempt(
          notice.metadata?.score ?? 0,
          notice.metadata?.durationMs,
        ),
        previousAttempt = formatQuizAttempt(
          notice.metadata?.previousScore,
          notice.metadata?.previousDurationMs,
        );
      return {
        title: notice.kind === "quiz-friend-beaten" ? "A Friend Beat Your Quiz Score" : notice.kind === "quiz-personal-beaten" ? "Your Quiz Score Was Beaten" : "Your #1 Quiz Score Was Beaten",
        detail:
          `${byName} ${notice.kind !== "quiz-leader-beaten" ? "moved ahead with" : "took #1 with"} ${nextAttempt}` +
          (previousAttempt
            ? `, beating your ${notice.kind !== "quiz-leader-beaten" ? "personal best" : "#1 score"} of ${previousAttempt}.`
            : "."),
        credit: "",
        sign: "",
      };
    }
    case "trade-request":
      return {
        title: "New Trade Offer",
        detail:
          (notice.metadata?.name || "A collector") +
          " offered " +
          offerItems(notice) +
          (Number(notice.credits) > 0
            ? " and " + Number(notice.credits).toLocaleString("en-US") + " credits"
            : "") +
          " for your listing.",
        credit: Number(notice.credits) > 0 ? "Offered" : "",
        sign: Number(notice.credits) > 0 ? "+" : "",
      };
    case "market-sale":
      return {
        title: notice.metadata?.buyerName ? `${notice.metadata.buyerName} bought your ${isSongNotice(notice)?"song":"card"}` : isSongNotice(notice) ? "Your Marketplace Song Sold" : "Your Marketplace Card Sold",
        detail: "Credits have been added to your wallet.",
        credit: "Received",
        sign: "+",
      };
    case "auction-sale":
      return {
        title: notice.metadata?.buyerName
          ? `${notice.metadata.buyerName} ${notice.metadata.buyout ? "bought out" : "won"} your auction`
          : "Your Auction Sold",
        detail: "The winning bid has been paid to your wallet.",
        credit: "Received",
        sign: "+",
      };
    case "outbid":
      return {
        title: "You Were Outbid",
        detail: "Your held bid has been returned to your wallet.",
        credit: "Refunded",
        sign: "+",
      };
    case "auction-buyout":
      return {
        title: "You Won the Auction",
        detail: "The " + (isSongNotice(notice) ? "song" : "card") + " was added to your collection by buyout.",
        credit: "Paid",
        sign: "−",
      };
    default:
      return {
        title: "Collection Update",
        detail: "",
        credit: "Credits",
        sign: "",
      };
  }
}
const venueLabels = {
  "trade-request": "Trade offer",
  "market-sale": "Marketplace",
  "auction-sale": "Auction sale",
  "outbid": "Auction",
  "auction-buyout": "Auction buyout",
};
function isQuizNotice(notice) {
  return ["quiz-leader-beaten","quiz-friend-beaten","quiz-personal-beaten"].includes(notice.kind);
}
export function noticePanel(
  notices,
  { escape: e, number: n, cardBy, image, rarityClass },
) {
  if (!notices.length) return "";
  const heading = notices.every(isQuizNotice)
    ? "Your Quiz Updates"
    : "Your Collection Updates";
  return `<section class="trade-notices"><span class="eyebrow">SINCE YOUR LAST VISIT</span><h2>${heading}</h2><div class="trade-notice-list">${notices
    .map((notice) => {
      const copy = noticeCopy(notice);
      if (isQuizNotice(notice)) {
        const tier = rarityClass(quizRarity(notice.metadata?.score ?? 0)),
          quizName = notice.metadata?.quizName || "Music Quiz",
          cover = notice.metadata?.cover
            ? `<img src="${e(notice.metadata.cover)}" alt="${e(quizName)}" loading="lazy">`
            : `<div class="fallback-img" aria-label="Quiz">♪</div>`;
        return `<article class="trade-notice tier-${tier}"><div class="trade-notice-portrait tier-${tier}">${cover}</div><div><h3>${e(copy.title)}</h3><strong>${e(quizName)}</strong><p>${e(copy.detail)}</p><a class="button secondary" href="${e(playQuizHref(notice.metadata?.quiz))}">View Quiz Leaderboard →</a></div></article>`;
      }
      const meta = notice.metadata || {};
      const song = isSongNotice(notice);
      const card = song ? {name:meta.songName || "Song",kind:"song"} : cardBy(notice.card);
      const tier = song ? "" : "tier-" + rarityClass(card.rarity);
      const kind = song ? "Song" : card.kind === "seiyuu" ? "Seiyuu" : card.kind === "character" ? "Character" : "Card";
      const portrait = song
        ? `<div class="update-song-cover" aria-hidden="true"><span>♫</span>${songPoster({posterIds:[meta.songMal]})}</div>`
        : `<div class="trade-notice-portrait ${tier} ${cardFrameClass(notice.level)}">${cardAura(notice.level)}${image(card)}</div>`;
      const href = marketNoticeHref(notice, card, routeHref);
      const linkText = notice.kind === "trade-request" ? "Review Trade Offers" : notice.kind === "market-sale" ? "View Your Listings" : "View Auctions";
      const link = href ? `<a class="update-link" data-inbox-link href="${e(href)}">${linkText} →</a>` : "";
      const amount = Number(notice.credits) > 0 ? `<span class="update-amount" data-flow="${copy.credit.toLowerCase()}">${notice.kind === "trade-request" ? "" : copy.sign}✦ ${n(notice.credits)} <small>${e(copy.credit)}</small></span>` : "";
      const event = notice.kind === "trade-request" ? (meta.name || "A collector") + " offered " + offerItems(notice) : copy.title;
      return `<article class="collection-update ${tier}"><div class="update-track">${portrait}<div class="update-info">
        <small>${e(venueLabels[notice.kind] || "Collection")} · ${kind}</small>
        <h3>${e(card.name)} ${song ? "" : enhancementBadge(notice.level)}</h3>
        ${song && meta.songArtist ? `<span class="update-artist">${e(meta.songArtist)}</span>` : ""}
        <p>${e(event)}</p></div></div>
        <footer>${amount}${link}</footer></article>`;
    })
    .join(
      "",
    )}</div><button type="button" class="button mint" data-close-dialog>Got it</button></section>`;
}
