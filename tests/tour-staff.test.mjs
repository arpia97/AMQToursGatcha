import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../src/engine.js";
import { settleTourStaff } from '../src/tour-staff.js';
test('staff grants resolve tour links, combine roles and survive retries',t=>{
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let now = Date.UTC(2026, 9, 28);
  const query = (s, ...a) => db.prepare(s).all(...a),
    tx = (fn) => {
      db.exec("BEGIN");
      try {
        const r = fn();
        db.exec("COMMIT");
        return r;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    };
  const e = new Engine(
    query,
    tx,
    () => now,
    () => 0,
  );
  e.host("players", {
    players: [
      { id: "p", name: "Seller" },
      { id: "q", name: "Bidder" },
      { id: "r", name: "Buyer" },
    ],
  });

  e.run("INSERT INTO tour_account_links(tour_id,player) VALUES('123','p')");
  const plan={id:crypto.randomUUID(),name:'test',host:'r',rates:{reporting:750,counting:750},reporting:['p','p'],counting:['123','123','q','unknown']};
  const before=e.player('p').balance;
  const result=settleTourStaff(e,plan);
  assert.deepEqual(result,{reporting:1,counting:2,unresolved:[{role:'counting',source:'unknown'}]});
  assert.deepEqual(settleTourStaff(e,plan),result);
  assert.equal(e.player('p').balance,before+1500);
  assert.equal(e.player('q').balance,before+750);
});
