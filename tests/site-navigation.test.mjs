import test from "node:test";
import assert from "node:assert/strict";
import {
  resolvePage,
  isPlayerRoute,
  routeHref,
  playerLinkTarget,
  navigationSection,
  SITE_ROUTES,
} from "../public/site-navigation.js";
test("profile subpages and public routes resolve correctly; collection stays nested and Catalogue stays last", () => {
  for (const id of ["catalog", "profile", "collection", "titles"])
    assert.equal(resolvePage("#" + id), id);
  assert.equal(resolvePage("#player/368"), "player");
  assert.equal(resolvePage("#invalid"), "home");
  assert.equal(resolvePage("pickems/114"), "pickems");
  assert.equal(routeHref("pickems/114"), "/pickems/114");
  assert.equal(routeHref("collection", "?kind=both"), "/collection?kind=both");
  assert.equal(isPlayerRoute("host"), false);
  assert.equal(isPlayerRoute("api/state"), false);
  assert.equal(isPlayerRoute("pickems/114/extra"), false);
  for (const id of ["collection", "titles"])
    assert.equal(navigationSection(id, "368"), "profile");
  assert.equal(navigationSection("player", "368", "368"), "profile");
  assert.equal(navigationSection("player", "368", "357"), "players");
  assert.deepEqual(SITE_ROUTES.at(-2), ["ranks", "Rankings"]);
  assert.deepEqual(SITE_ROUTES.at(-1), ["catalog", "Catalogue"]);
  assert.equal(resolvePage("notifications"), "notifications");
  assert.ok(!SITE_ROUTES.some(([id]) => ["collection", "titles", "notifications"].includes(id)));
});

test("notification links preserve local routes and destination queries", () => {
  const from = "https://amqtours.app/notifications";
  for (const [route, search] of [
    ["shop", "?section=trades&view=listings&kind=seiyuu&q=An+Actor"],
    ["auctions", "?section=user&kind=song"],
    ["music", "?tab=jam"],
    ["catalog", "?section=songs&choose=1"],
    ["pickems/18", ""],
    ["collection", "?kind=both"],
    ["player/368", ""],
  ]) assert.deepEqual(playerLinkTarget("/" + route + search, from), {route, search});
  for (const href of ["/play/quiz?quiz=op", "/quiz", "/api/state", "/shop?demo=1", "/shop#section", "https://other.example/shop"]) {
    assert.equal(playerLinkTarget(href, from), null);
  }
});
