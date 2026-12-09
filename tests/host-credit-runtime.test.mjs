import {TOUR_REWARD_VERSION} from "../public/tour-rewards.js";
import { registerWithHostCode } from "./host-registered-account.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { SPECIALPACK_ROLLBACK_ID } from "../src/specialpack-rollback.js";
import { TARGETED_RECOVERY_ID } from "../src/targeted-recovery.js";
import { FUNDING_RECOVERY_ID } from "../src/funding-upgrade-recovery.js";
const require = createRequire(import.meta.url),
  { Miniflare, Response: RuntimeResponse } = createRequire(
    require.resolve("wrangler/package.json"),
  )("miniflare");
test("live Worker routes protect credit previews/deductions, preserve earned credits and replay deductions once", async (t) => {
  const bundle = await build({
    stdin: {
      resolveDir:fileURLToPath(new URL("../src/",import.meta.url)),
      contents:`export {default,Game} from './worker.js';
        export class CatalogueLibrary {
          async fetch(req) {
            if (req.method !== 'POST' || new URL(req.url).pathname !== '/host-song-catalogue') return new Response(null,{status:405});
            const query=await req.json();
            return query.q==='old-library' ? new Response('Not Found',{status:404}) : Response.json({items:[],query});
          }
        }`,
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    external: ["cloudflare:workers"],
  });
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "host-credit-test",
          compatibilityDate: "2026-10-01",
          manifest: {
            mainModule: "worker.js",
            modules: {
              "worker.js": {
                type: "esm",
                contents: bundle.outputFiles[0].text,
              },
            },
          },
          exports: {
            CatalogueLibrary: {type:'durable-object',storage:'sqlite',state:'created'},
            Game: {
              type: "durable-object",
              storage: "sqlite",
              state: "created",
            },
          },
          env: {
            QUIZ_LIBRARY: {type:'durable-object',worker:'host-credit-test',exportName:'CatalogueLibrary'},
            GAME: {
              type: "durable-object",
              worker: "host-credit-test",
              exportName: "Game",
            },
            HOST_TOKEN: {
              type: "json",
              value: "isolated-host-token-only-for-tests-12345678",
            },
          },
        },
        dev: {
          outboundService: {
            type: "fetcher",
            handler: () =>
              new RuntimeResponse("Isolated test: outbound disabled", {
                status: 503,
              }),
          },
        },
      },
    ],
  });
  t.after(() => mf.dispose());
  const post = (path, body, headers = {}) =>
      mf.dispatchFetch("http://game/api/" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    host = {
      Authorization: "Bearer isolated-host-token-only-for-tests-12345678",
    };
  let response = await post(
    "host/players",
    { players: [{ id: "1", name: "Local User" }] },
    host,
  );
  assert.equal(response.status, 200, await response.clone().text());
  const missingCode = await post("register",{player:"1",password:"local-only-password"});
  assert.equal(missingCode.status,401);
  response = await registerWithHostCode(post, host, {
    player: "1",
    password: "local-only-password",
  });
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = response.headers.get("set-cookie").split(";")[0];
  for (const path of ["host/deduction-preview", "host/deduct"]) {
    response = await post(path, { player: "1", amount: 100, note: "Reason" });
    assert.equal(response.status, 401);
    response = await post(
      path,
      { player: "1", amount: 100, note: "Reason" },
      { Cookie: cookie },
    );
    assert.equal(response.status, 401);
  }
  response = await post(
    "host/deduction-preview",
    { player: "1", amount: 100, note: "Correction" },
    host,
  );
  assert.equal(response.status, 200, await response.clone().text());
  const quote = await response.json();
  const read = async () => {
    const r = await mf.dispatchFetch("http://game/api/player?id=1");
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const before = await read();
  assert.equal(before.balance, quote.expectedBalance);
  const headers = { ...host, "Idempotency-Key": "deduct-once" };
  response = await post("host/deduct", quote, headers);
  assert.equal(response.status, 200, await response.clone().text());
  response = await post("host/deduct", quote, headers);
  assert.equal(response.status, 200);
  const after = await read();
  assert.equal(after.balance, before.balance - 100);
  assert.equal(after.earned, before.earned);
  response = await post("host/deduct", quote, {
    ...host,
    "Idempotency-Key": "stale-review",
  });
  assert.equal(response.status, 409);
  assert.equal((await read()).balance, after.balance);
  // Delegated hosts share read-only credit audits, without owner-only access.
  await post(
    "host/players",
    { players: [{ id: "2", name: "Delegated Host" }] },
    host,
  );
  const registeredHost = await registerWithHostCode(post, host, {
    player: "2",
    password: "local-host-password",
  });
  assert.equal(registeredHost.status, 200);
  const hostCookie = registeredHost.headers.get("set-cookie").split(";")[0];
  const entryUrl = "http://game/api/host/state?section=rewards";
  assert.equal((await mf.dispatchFetch(entryUrl)).status, 401);
  assert.equal((await mf.dispatchFetch(entryUrl, { headers: { Cookie: cookie } })).status, 401);
  response = await post(
    "host/permissions",
    { player: "2", enabled: true },
    host,
  );
  assert.equal(response.status, 200);
  const entry = await mf.dispatchFetch(entryUrl, { headers: { Cookie: hostCookie } });
  assert.equal(entry.status, 200);
  const rewardState = await entry.json();
  assert.deepEqual(Object.keys(rewardState).sort(), ["aliases", "currentHost", "players", "usernames"]);
  const charts = await mf.dispatchFetch("http://game/api/host/rhythm",{headers:{Cookie:hostCookie}});
  assert.equal(charts.status,200);
  const song = (await charts.json()).songs[0];
  const chart = await mf.dispatchFetch("http://game/api/host/rhythm?song="+song.id+"&difficulty="+song.charts[0].difficulty,{headers:{Cookie:hostCookie}});
  assert.equal(chart.status,200);
  assert.equal((await chart.json()).notes.length,song.charts[0].count);
  assert.deepEqual(rewardState.currentHost,{id:"2",name:"Delegated Host"});
  const grantQuizMaker = enabled => post("host/quiz-maker-access", {player:"1", enabled}, {Cookie:hostCookie});
  const makerRead = path => mf.dispatchFetch("http://game/api/host/" + path, {headers:{Cookie:cookie}});
  assert.equal((await grantQuizMaker(true)).status, 200);
  assert.deepEqual(await (await makerRead("console-access")).json(), {role:"Quiz Maker"});
  assert.equal((await read()).role, "Quiz Maker");
  assert.equal((await makerRead("rhythm")).status,403);
  const catalogueUrl='http://game/api/host/play-song-catalogue';
  assert.equal((await mf.dispatchFetch(catalogueUrl)).status,401);
  assert.equal((await makerRead('play-song-catalogue')).status,403);
  assert.equal((await mf.dispatchFetch(catalogueUrl,{headers:host})).status,403);
  // The account actor does not implement a catalogue route. Proxy the search directly after checking its host session.
  const catalogue=await mf.dispatchFetch(catalogueUrl+'?artist=LiSA&type=OP&page=2',{headers:{Cookie:hostCookie}});
  assert.equal(catalogue.status,200);
  assert.equal(catalogue.headers.get('Cache-Control'),'no-store');
  assert.deepEqual((await catalogue.json()).query,{artist:'LiSA',type:'OP',page:'2'});
  assert.equal((await mf.dispatchFetch(catalogueUrl+'?q=old-library',{headers:{Cookie:hostCookie}})).status,503);
  const boardPath='rhythm-leaderboard?song='+song.id+'&difficulty='+song.charts[0].difficulty;
  assert.equal((await makerRead(boardPath)).status,403);
  const boardRead=await mf.dispatchFetch('http://game/api/host/'+boardPath,{headers:{Cookie:hostCookie}});
  assert.deepEqual(await boardRead.json(),{rows:[],mine:null});
  const start=await post('host/rhythm-leaderboard',{action:'start',song:song.id,difficulty:song.charts[0].difficulty},{Cookie:hostCookie});
  assert.equal(start.status,200);assert.ok((await start.json()).id);
  const ticketPath='host/rhythm-start?song='+song.id+'&difficulty='+song.charts[0].difficulty;
  const authorized=await post(ticketPath,{}, {Cookie:hostCookie,Origin:'http://game'});
  assert.equal(authorized.status,200,await authorized.clone().text());
  const ticket=await authorized.json();
  assert.ok(ticket.id && ticket.proof);
  assert.equal((await post(ticketPath,{},host)).status,401);
  assert.equal((await post(ticketPath,{}, {Cookie:cookie})).status,403);
  assert.equal((await post(ticketPath,{}, {Cookie:hostCookie,Origin:'https://elsewhere.test'})).status,403);
  const submitTicket=(t)=>post('host/rhythm-leaderboard',{action:'finish',id:ticket.id,ticket:t,endTime:0,events:[]},{Cookie:hostCookie});
  assert.equal((await submitTicket({...ticket,started:ticket.started-1000})).status,403);
  const premature=await submitTicket(ticket);
  assert.equal(premature.status,400);
  assert.match((await premature.json()).error,/Finish the chart/);
  assert.equal((await makerRead("quizzes")).status, 200);
  const quizId = "attribution-test";
  const creatorHeaders = { Cookie: hostCookie, "Idempotency-Key": "quiz-attribution-create" };
  const quizCreate = { id: quizId, name: "Attribution Draft", uploadedBy: "Forged" };
  assert.equal((await post("host/quiz-save", quizCreate, creatorHeaders)).status, 200);
  const readQuizPool = async () => {
    const response = await makerRead("quiz-songs?id=" + quizId);
    assert.equal(response.status, 200);
    return response.json();
  };
  const originalPool = await readQuizPool();
  assert.equal(originalPool.uploadedBy, "Delegated Host");
  assert.equal(originalPool.updatedBy, "Delegated Host");
  assert.ok(originalPool.uploadedAt > 0);
  assert.equal(originalPool.updated, originalPool.uploadedAt);
  assert.equal((await post("host/quiz-save", {
    id: quizId, name: "Revised Draft", expectedUpdated: originalPool.updated, updatedBy: "Forged",
  }, { Cookie: cookie })).status, 200);
  const updatedPool = await readQuizPool();
  assert.equal(updatedPool.uploadedBy, originalPool.uploadedBy);
  assert.equal(updatedPool.uploadedAt, originalPool.uploadedAt);
  assert.equal(updatedPool.updatedBy, "Local User");
  assert.ok(updatedPool.updated > originalPool.updated);
  assert.equal((await post("host/quiz-save", quizCreate, creatorHeaders)).status, 200);
  assert.deepEqual(await readQuizPool(), updatedPool);
  for (const path of ["state", "state?section=players", "activity-csv", "play-review", "quiz-answer-repair"]) {
    assert.equal((await makerRead(path)).status, 403);
  }
  assert.equal((await post("host/quiz-maker-access", {player:"1", enabled:true}, {Cookie:cookie})).status,403);
  assert.equal((await post("host/permissions", {player:"1", enabled:true}, {Cookie:cookie})).status,403);
  assert.equal((await grantQuizMaker(false)).status, 200);
  assert.equal((await makerRead("quizzes")).status, 401);
  assert.equal((await read()).role, null);
  const rewardBody={text:'Local User (1)',event:'hosting-runtime',rewardVersion:TOUR_REWARD_VERSION,tourSize:16,maxRounds:6,multiplier:2,expectedPlayers:['1'],participants:[{player:'1',rounds:1,count:false,report:false}],receiveHostCredits:true,host:'1'};
  const awardHeaders={Cookie:hostCookie,'Idempotency-Key':'host-reward-runtime'};
  const hostingResponse=await post('host/participation-batch',rewardBody,awardHeaders);
  assert.equal(hostingResponse.status,200);
  const hostingResult=await hostingResponse.json();assert.equal(hostingResult.hosting,2000);assert.equal(hostingResult.hostingPlayer,'2');assert.equal(hostingResult.total,2400);
  assert.equal((await post('host/participation-batch',rewardBody,awardHeaders)).status,200);
  assert.equal((await post('host/participation-batch',rewardBody,{Cookie:hostCookie})).status,409);
  assert.equal((await post('host/participation-batch',{...rewardBody,event:'forged-host'},host)).status,403);

  for (const path of ["host/account-rollback-preview", "host/account-rollback"]) {
    assert.equal((await post(path, {})).status, 401);
    assert.equal((await post(path, {}, { Cookie: cookie })).status, 401);
    assert.equal((await post(path, {}, { Cookie: hostCookie })).status, 403);
    const invalid = await post(path, { digest:"changed" }, host);
    assert.equal(invalid.status, 409);
    const unreviewed = { repairId:SPECIALPACK_ROLLBACK_ID, scope:{targets:["1"]} };
    const bodyDigest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(unreviewed)))),b=>b.toString(16).padStart(2,"0")).join("");
    const rejectedScope = await post(path,{...unreviewed,digest:bodyDigest},host);
    assert.equal(rejectedScope.status,409);
    assert.match((await rejectedScope.json()).error,/scope/);
    for (const repairId of [TARGETED_RECOVERY_ID,FUNDING_RECOVERY_ID]) {
    const changedRecovery={repairId,player:"unreviewed"};
    const changedDigest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(changedRecovery)))),b=>b.toString(16).padStart(2,"0")).join("");
    const rejectedRecovery=await post(path,{...changedRecovery,digest:changedDigest},host);
    assert.equal(rejectedRecovery.status,409);
    assert.match((await rejectedRecovery.json()).error,/manifest/);
    }

  }
  assert.equal((await mf.dispatchFetch("http://game/api/host/account-rollback-receipt?id=test", {
    headers:{Cookie:hostCookie},
  })).status,403);
  const missingRollback = await mf.dispatchFetch("http://game/api/host/account-rollback-receipt?id=test", {headers:host});
  assert.equal(missingRollback.status,200);
  assert.deepEqual(await missingRollback.json(),{result:null});
  for (const path of ["host/credit-audit", "host/activity-csv"]) {
    assert.equal(
      (await mf.dispatchFetch("http://game/api/" + path)).status,
      401,
    );
    assert.equal(
      (
        await mf.dispatchFetch("http://game/api/" + path, {
          headers: { Cookie: cookie },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await mf.dispatchFetch("http://game/api/" + path, {
          headers: { Cookie: hostCookie },
        })
      ).status,
      200,
    );
  }
  response = await post(
    "host/grant",
    {
      player: "1",
      amount: 200,
      reason: "reporting",
      note: "Delegated audit award",
      event: "Runtime tour",
    },
    { Cookie: hostCookie },
  );
  assert.equal(response.status, 200, await response.clone().text());
  const audit = await (
    await mf.dispatchFetch("http://game/api/host/credit-audit?kind=host", {
      headers: { Cookie: hostCookie },
    })
  ).json();
  const award = audit.rows.find((r) =>
    r.reason.includes("Delegated audit award"),
  );
  assert.equal(award.actor, "2");
  assert.equal(award.category, "reporting");
  const getInbox = headers => mf.dispatchFetch("http://game/api/inbox",{headers});
  assert.equal((await getInbox({})).status,401);
  const feed=await (await getInbox({Cookie:cookie})).json();
  const reward=feed.items.find(row=>row.kind==="credit-reward" && row.credits===200);
  assert.match(reward.metadata.reason,/Delegated audit award/);
  assert.equal((await post("inbox-read",{id:reward.id},{Cookie:cookie})).status,200);
  assert.equal((await (await getInbox({Cookie:cookie})).json()).items.find(row=>row.id===reward.id).inbox_read,1);
  assert.equal((await post("inbox-delete",{id:reward.id},{})).status,401);
  assert.equal((await post("inbox-delete",{id:reward.id},{Cookie:cookie})).status,200);
  assert.equal((await (await getInbox({Cookie:cookie})).json()).items.some(row=>row.id===reward.id),false);
  response = await mf.dispatchFetch("http://game/api/host/activity-csv", {
    headers: { Cookie: hostCookie },
  });
  assert.match(response.headers.get("content-type"), /text\/csv/);
  assert.match(await response.text(), /Delegated audit award/);
  assert.equal(
    (
      await post(
        "host/permissions",
        { player: "1", enabled: true },
        { Cookie: hostCookie },
      )
    ).status,
    403,
  );
  response = await post(
    "host/catalog",
    {
      cards: Array.from({ length: 5 }, (_, i) => ({
        id: "community-runtime-search-" + i,
        kind: "character",
        name: "Iwami, Manaka",
        series: "Runtime Search",
        fixedRarity: "A",
      })),
    },
    host,
  );
  assert.equal(response.status, 200, await response.clone().text());
  response = await post(
    "pack",
    { kind: "character", premium: false, count: 1 },
    { Cookie: cookie },
  );
  assert.equal(response.status, 200, await response.clone().text());
  const pulled = (await response.json()).cards[0].id;
  response = await post(
    "list-card",
    { card: pulled, variant: "card", venue: "shop", price: 100 },
    { Cookie: cookie },
  );
  assert.equal(response.status, 200, await response.clone().text());
  const matched = await mf.dispatchFetch(
    "http://game/api/market?venue=shop&kind=character&q=Manaka%20Iwami&sort=rarity",
  );
  assert.equal(matched.status, 200);
  const found = await matched.json();
  assert.equal(found.query, "Manaka Iwami");
  assert.equal(found.items.length, 1);
  const noMatch = await mf.dispatchFetch(
    "http://game/api/market?venue=shop&kind=character&q=DefinitelyMissing",
  );
  assert.equal(noMatch.status, 200);
  assert.deepEqual((await noMatch.json()).items, []);
  const searched = await mf.dispatchFetch(
    "http://game/api/market?venue=auction&q=Missing%20Card&sort=rarity",
  );
  assert.equal(searched.status, 200);
  assert.deepEqual((await searched.json()).items, []);
  // Personal listing filters derive identity from the session, never query input.
  assert.equal(
    (await mf.dispatchFetch("http://game/api/market?sort=wishlist&player=1"))
      .status,
    401,
  );
  assert.equal(
    (
      await mf.dispatchFetch("http://game/api/market?sort=wishlist", {
        headers: { Cookie: cookie },
      })
    ).status,
    200,
  );
  assert.equal(
    (await post("profile", { crop: { x: 0.5, y: 0.5, zoom: 2 } })).status,
    401,
  );

  const checklistPath =
    "http://game/api/anime-checklist?series=runtime%20search";
  assert.equal((await mf.dispatchFetch(checklistPath)).status, 401);
  const checklistResponse = await mf.dispatchFetch(checklistPath, {
    headers: { Cookie: cookie },
  });
  assert.equal(checklistResponse.status, 200);
  const checklist = await checklistResponse.json();
  assert.equal(checklist.total, 5);
  assert.equal(checklist.cards.length, 5);
  assert.ok(checklist.owned > 0);
  assert.equal(checklist.cards.filter((c) => c.owned).length, checklist.owned);
  const otherChecklist = await (
    await mf.dispatchFetch(checklistPath + "&player=1", {
      headers: { Cookie: hostCookie },
    })
  ).json();
  assert.equal(otherChecklist.owned, 0);
  assert.equal(
    (
      await mf.dispatchFetch(checklistPath + "&page=0", {
        headers: { Cookie: cookie },
      })
    ).status,
    400,
  );
  const publicState = await (
    await mf.dispatchFetch("http://game/api/state")
  ).json();
  assert.equal(
    publicState.catalogSummary.importProgress === null ||
      typeof publicState.catalogSummary.importProgress === "object",
    true,
  );
  const compactState = await (await mf.dispatchFetch("http://game/api/state?view=compact")).json();
  assert.ok(Array.isArray(publicState.ranks));
  assert.equal(Object.hasOwn(compactState, "ranks"), false);
  assert.deepEqual(compactState.counts, publicState.counts);
  await post("host/players",{players:[{id:"3",name:"Code Test"},{id:"4",name:"Other Identity"}]},host);
  assert.equal((await post("host/invite",{player:"4",code:"local-code"},{Cookie:hostCookie})).status,403);
  assert.equal((await post("host/invite",{player:"4",code:"abc"},host)).status,400);
  const custom=await post("host/invite",{player:"4",code:"local-code"},host);
  assert.equal(custom.status,200);
  const customBody=await custom.json();assert.equal(customBody.code,"local-code");
  const retry=await post("host/invite",{player:"4",code:"local-code"},host);
  assert.equal((await retry.json()).expiresAt,customBody.expiresAt);
  assert.equal((await post("register",{player:"3",password:"local-test-password",code:customBody.code})).status,401);
  assert.equal((await post("register",{player:"4",password:"local-test-password",code:customBody.code})).status,200);
  assert.equal((await post("host/invite",{player:"4",code:"local-code"},host)).status,400);
  const issued=await post("host/invite",{player:"3"},host),oneUse=(await issued.json()).code;
  assert.equal((await post("register",{player:"3",password:"local-test-password",code:"wrong-code"})).status,401);
  const joined=await post("register",{player:"3",password:"local-test-password",code:oneUse});
  assert.equal(joined.status,200);
  assert.equal((await post("register",{player:"3",password:"new-local-password",code:oneUse})).status,401);
  assert.equal((await post("register",{player:"4",password:"local-test-password",code:oneUse})).status,401);
  assert.equal((await post("host/account-lock",{player:"3",locked:true},{Cookie:hostCookie})).status,403);
  const locked=await post("host/account-lock",{player:"3",locked:true},host);
  assert.equal(locked.status,200,await locked.clone().text());
  assert.equal((await post("login",{player:"3",password:"local-test-password"})).status,403);
  assert.equal((await post("daily",{},{Cookie:joined.headers.get("set-cookie").split(";")[0]})).status,401);
  assert.equal((await post("host/grant",{player:"3",amount:100,reason:"other"},host)).status,403);
  assert.equal((await post("host/account-lock",{player:"3",locked:false},{Cookie:hostCookie})).status,403);
  const unlocked=await post("host/account-lock",{player:"3",locked:false},host);
  assert.equal(unlocked.status,200,await unlocked.clone().text());
  assert.equal((await unlocked.json()).locked,false);
  assert.equal((await post("daily",{},{Cookie:joined.headers.get("set-cookie").split(";")[0]})).status,401);
  assert.equal((await post("login",{player:"3",password:"local-test-password"})).status,200);
  await t.test("self-created account can play, but only a host can unlock exchanges", async () => {
    const credentials={player:"New Collector",password:"local-self-signup",signupType:"self"};
    const signup=await post("register",credentials);
    assert.equal(signup.status,200,await signup.clone().text());
    assert.equal((await post("register",{...credentials,player:"new collector"})).status,409);
    assert.equal((await post("register",{...credentials,player:"Local User"})).status,409);
    const login=await post("login",{player:"NEW COLLECTOR",password:credentials.password});
    assert.equal(login.status,200,await login.clone().text());
    const imported=await post("host/players",{players:[{id:"1008",name:"New Collector",aliases:["Tour Sibling"]}]},host);
    assert.equal(imported.status,200,await imported.clone().text());
    assert.equal((await post("login",{player:"New Collector",password:credentials.password})).status,200);
    assert.equal((await post("login",{player:"alias:New Collector",password:credentials.password})).status,401);
    const headers={Cookie:login.headers.get("set-cookie").split(";")[0]};
    const account=async()=>(await (await mf.dispatchFetch("http://game/api/account",{headers})).json()).account;
    const member=await account();
    assert.equal(member.unverified,true);
    const pending=await (await mf.dispatchFetch("http://game/api/host/state?section=players",{headers:host})).json();
    assert.ok(pending.players.some(p=>p.id===member.id&&p.unverified===1));
    assert.equal((await post("unprotect-all",{},headers)).status,200);
    for(const [path,body] of [["list-card",{venue:"auction"}],["list-card",{song:1,venue:"shop"}],
      ["bid",{}],["buyout",{}],["buy-listing",{}],["trade-offer",{credits:1}],["trade-list",{}]]){
      assert.equal((await post(path,body,headers)).status,403,path);
    }
    assert.equal((await post("host/verify-account",{player:member.id},headers)).status,401);
    const link = {player:member.id, alias:"Tournament Nick"};
    const approvedHost = {Cookie:hostCookie};
    assert.equal((await post("host/link-alias",link,approvedHost)).status,409);
    assert.equal((await post("host/verify-account",{player:member.id},{Cookie:hostCookie})).status,200);
    assert.equal((await account()).unverified,undefined);
    assert.equal((await post("host/link-alias",link,headers)).status,401);
    assert.equal((await post("host/link-alias",{...link,alias:"LOCAL USER"},approvedHost)).status,409);
    assert.equal((await post("host/link-alias",link,approvedHost)).status,200);
    assert.equal((await post("host/link-alias",{...link,alias:"tournament nick"},approvedHost)).status,200);
    assert.deepEqual((await account()).aliases.filter(a => a==="tournament nick"),["tournament nick"]);
    const aliasLogin=await post("login",{player:link.alias,password:credentials.password});
    assert.equal(aliasLogin.status,200);
    const aliasAccount=await mf.dispatchFetch("http://game/api/account",{headers:{Cookie:aliasLogin.headers.get("set-cookie").split(";")[0]}});
    assert.equal((await aliasAccount.json()).account.id,member.id);
    const tourState=async()=>(await (await mf.dispatchFetch("http://game/api/host/state?section=players",{headers:approvedHost})).json());
    assert.ok((await tourState()).availableTours.some(t=>t.id==="1008"));
    assert.equal((await post("host/link-alias",{player:member.id,alias:"Tour Sibling"},approvedHost)).status,200);
    assert.equal((await post("host/link-alias",{player:member.id,tourId:"1008"},approvedHost)).status,200);
    assert.ok(!(await tourState()).availableTours.some(t=>t.id==="1008"));
    assert.equal((await account()).tourId,"1008");
    assert.ok((await account()).aliases.includes("tour sibling"));
    for(const name of ["id:1008","alias:New Collector","Tour Sibling"]){
      assert.equal((await post("login",{player:name,password:credentials.password})).status,200,name);
    }
    const tourBridge=async(path)=>(await (await mf.dispatchFetch("https://accounts.amqtours.app/api/"+path,{headers})).json());
    assert.equal((await tourBridge("account")).account.id,"1008");
    assert.equal((await tourBridge("game-state")).me.id,"1008");
    assert.equal((await tourBridge("player?id=1008")).id,"1008");
    const after=await post("trade-list",{song:999},headers);
    assert.notEqual(after.status,403);
    assert.ok(after.status>=400&&after.status<500);
  });
});
