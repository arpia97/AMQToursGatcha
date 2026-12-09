import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Engine} from '../src/engine.js';
import {changeMine,mineView,mineCondition,cardWear,installMine,receiveMineCard} from '../src/credit-mine.js';
import {ENHANCEMENT_REVISION,instantSalePrice} from '../public/card-values.js';
import {batchSaleQuote} from '../public/card-management.js';
import {saveEnhancedCopy} from '../src/enhanced-copies.js';

const hour=3600000;
function fixture(startTime=Date.now()){
  const db=new DatabaseSync(':memory:');let now=startTime,roll=0;
  // Repeatable candidate every 300 seconds; the acceptance draw is independent.
  const gapDraw=Math.floor(-Math.expm1(299.5*Math.log1p(-.025))*10000000);
  const e=new Engine((sql,...args)=>db.prepare(sql).all(...args),fn=>{
    db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(err){db.exec('ROLLBACK');throw err;}
  },()=>now,range=>range===10000000?gapDraw:roll);
  e.host('players',{players:[{id:'a',name:'Alice'},{id:'b',name:'Bee'}]});
  const cards=Array.from({length:6},(_,i)=>({id:'community-mine'+i,name:'Miner '+i,kind:'character',fixedRarity:'AG'}));
  e.host('catalog',{cards});
  for(const c of cards)e.addCard('a',c.id);
  const act=(op,i,extra={},key=crypto.randomUUID())=>{
    const b={op,card:cards[i].id,...extra};return e.mutate('a:mine',key,b,()=>changeMine(e,'a',b));
  };
  return {act,e,advance:ms=>now+=ms,view:()=>mineView(e,'a'),setRoll:n=>roll=n};
}
test('only owned cards fill slots; active Donators have two more slots',()=>{
  const {e,act,view,advance}=fixture();
  for(let i=0;i<3;i++)act('assign',i);
  assert.throws(()=>act('assign',3),/full/);
  assert.throws(()=>act('assign',0),/assigned/);
  assert.throws(()=>changeMine(e,'b',{op:'assign',card:'community-mine0'}),/owned/);
  e.run("UPDATE players SET donator_until=? WHERE id='a'",e.now()+hour);
  assert.equal(view().slots,5);
  act('assign',3);act('assign',4);assert.throws(()=>act('assign',5),/full/);
  advance(hour);assert.equal(view().slots,3);assert.throws(()=>act('assign',5),/full/);
});
test('working fatigue increases continuously, resting takes five times as long as working and claim frequency does not affect finds',()=>{
  const {e,act,advance,view}=fixture();act('assign',0);
  const read=()=>view().shifts[0],start=read().start;
  assert.equal(read().efficiency,100);
  advance(hour/2);assert.equal(read().efficiency,99);
  assert.equal(act('collect',0,{start},'first').credits,6);
  assert.equal(act('collect',0,{start},'first').credits,6);
  assert.equal(act('collect',0,{start}).credits,0);
  advance(23.5*hour);assert.equal(read().efficiency,50);
  advance(24*hour);assert.equal(read().status,'Suicidal');assert.equal(read().efficiency,0);
  advance(2*hour);assert.equal(read().working,true);
  assert.equal(act('recall',0,{start}).credits,48*12-6);
  advance(40*hour);assert.equal(view().resting[0].debt,20);
  assert.equal(view().resting[0].readyAt,e.now()+200*hour);
  act('assign',0);assert.equal(read().debt,20);
  assert.throws(()=>act('collect',0,{start}),/changed/);
  act('recall',0,{start:read().start});advance(200*hour);assert.equal(view().resting.length,0);
  act('assign',0);assert.equal(read().efficiency,100);
});
test('a 27-minute unattended shift keeps its original rolls and fatigue across a worker restart',()=>{
  const {e,act,advance,view,setRoll}=fixture();
  setRoll(0);act('assign',0);view();
  const original=e.rand;
  e.rand=n=>n-1;act('assign',1);view();e.rand=original;
  advance(27*60000);
  const before=view().shifts;
  assert.deepEqual(before.map(s=>s.available),[5,0]);
  assert.ok(before.every(s=>s.efficiency<100));
  installMine(e);
  assert.deepEqual(view().shifts,before);
  act('collect',0,{start:before[0].start});
  assert.equal(view().shifts[0].available,0);
  assert.equal(view().shifts[0].efficiency,before[0].efficiency);
});
test('each card shows its next second’s odds and the actual payout for its level',()=>{
  const {e,act,advance,view}=fixture();
  act('assign',0);
  assert.ok(Math.abs(view().shifts[0].nextRollChance-2.5)<1e-12);
  advance(24*hour);act('assign',1);
  const [worn,fresh]=view().shifts;
  assert.ok(worn.nextRollChance<fresh.nextRollChance);
  assert.equal(worn.prize,1);
  advance(24*hour);
  assert.ok(Math.abs(view().shifts[0].nextRollChance-.025)<1e-12);
  e.action('a','list-card',{card:worn.card,variant:'card',venue:'shop',price:1});
  assert.deepEqual(view().shifts.map(s=>s.card),[fresh.card]);
});
test('Ubers crew display uses the one-credit payout and fatigue-adjusted odds after migration',()=>{
  const {e,view}=fixture();
  const card='community-ubers';
  e.host('catalog',{cards:[{id:card,name:'Miner',kind:'character',fixedRarity:'Ubers'}]});
  e.addCard('a',card);
  changeMine(e,'a',{op:'assign',card});
  // Recreate a shift written by the previous per-second rules.
  e.run("UPDATE mine_shifts SET rested_chance=NULL,prize=79,debt=?,bank=79 WHERE card=?",24*.154,card);
  const {rules,shifts:[shift]}=view();
  assert.equal(rules.creditsPerFind,1);
  assert.equal(shift.prize,rules.creditsPerFind);
  assert.equal(shift.available,79);
  assert.equal(shift.efficiency,84.6);
  assert.equal(shift.restedChancePercent,1.975);
  assert.equal(shift.nextRollChance.toFixed(4),'1.6739');
  assert.equal(rules.agRestedPercent,2.5);
  assert.equal(rules.residualPercent,1);
});

test('Collect All pays once, preserves active shifts and recall pays only the remainder',()=>{
  const {e,act,advance,view}=fixture();
  act('assign',0);act('assign',1);act('assign',2);
  e.addCard('b','community-mine0');changeMine(e,'b',{op:'assign',card:'community-mine0'});
  const [first,second]=view().shifts;
  advance(hour);
  act('collect',0,{start:first.start});
  const beforeListing=e.player('a').balance;
  e.action('a','list-card',{card:second.card,variant:'card',venue:'shop',price:1});
  assert.equal(e.player('a').balance-beforeListing,12);
  advance(300000);
  const before=e.player('a').balance;
  const bulk=key=>e.mutate('a:mine',key,{op:'collect-all'},()=>changeMine(e,'a',{op:'collect-all'}));
  assert.equal(bulk('bulk-1').credits,14);
  assert.equal(bulk('bulk-1').credits,14);
  assert.equal(bulk('bulk-2').credits,0);
  assert.equal(e.player('a').balance-before,14);
  assert.deepEqual(view().shifts.map(s=>[s.working,s.available]),[[true,0],[true,0]]);
  assert.equal(mineView(e,'b').shifts[0].available,13);
  advance(300000);
  act('recall',0,{start:first.start},'recall-1');
  act('recall',0,{start:first.start},'recall-1');
  assert.equal(e.player('a').balance-before,15);
  assert.equal(view().shifts.length,1);
  assert.equal(bulk('bulk-3').credits,1);
});
test('legacy shifts retire their Tired badge while working and resting, retaining fatigue',()=>{
  const {act,advance,view}=fixture(Date.parse('2026-11-28T18:00:00Z'));
  act('assign',0);advance(3*hour);
  const shift=view().shifts[0];
  assert.equal(shift.status,'');assert.ok(shift.efficiency<100);
  act('recall',0,{start:shift.start});
  assert.equal(view().resting[0].status,'');
  act('assign',0);assert.equal(view().shifts[0].status,'Tired');
});
test('second rolls have the rested, halfway and exhausted odds and skip losing seconds',()=>{
  const {act,view,advance,e}=fixture();
  let calls=0;
  e.rand=n=>{calls++;return n===10000000?5000000:0;}; // median waiting time: 28 seconds
  act('assign',0);
  assert.equal(calls,0); // assignment stores no future rolls
  const read=()=>view().shifts[0];
  const reward=read().prize;
  assert.equal(reward*86400*read().nextRollChance/100,2160);
  advance(27999);assert.equal(read().available,0);
  advance(1);assert.equal(read().available,1);
  advance(24*hour-28000);assert.ok(Math.abs(read().nextRollChance-1.2625)<1e-12);
  advance(24*hour);assert.equal(read().efficiency,0);
  assert.ok(Math.abs(reward*86400*read().nextRollChance/100-21.6)<1e-8);
  assert.equal(read().rolls,172800);
  const bank=act('collect',0,{start:read().start}).credits;
  assert.ok(bank>0);
  advance(2773*1000);assert.equal(read().available,1);
  assert.deepEqual([0,1,5,10,15,20,24].map(f=>mineCondition(f,1).status),
    ['','Tired','Sad','Miserable','Despaired','Agonized','Suicidal']);
  assert.equal(mineCondition(1,2).status,'');
  assert.equal(mineCondition(1.25,2).status,'Tired');
});
test('enhancing an assigned base keeps debt, original tick cadence and credits already earned',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0';
  e.addCard('a',card);act('assign',0);const {start}=view().shifts[0];advance(6*hour+120000);
  const prior=view().shifts[0];
  e.action('a','enhance',{card,expectedLevel:1,enhancementRevision:3});
  const next=view().shifts[0];assert.equal(next.level,2);assert.equal(next.debt,prior.debt);assert.equal(next.capacity,30);
  assert.ok(next.efficiency>prior.efficiency);assert.equal(next.available,prior.available);assert.equal(next.start,start);
  assert.ok(Math.abs(next.nextRollChance-2.8*(1-.99*next.debt/next.capacity))<1e-10);
  advance(300000);assert.equal(act('collect',0,{start}).credits,prior.available+1);
});
test('a marketplace sale transfers a worn base, its fresh spare stays behind, and escrow recovers slowly',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0';
  e.addCard('a',card);act('assign',0);advance(12*hour);const {start}=view().shifts[0];
  const before=e.player('a').balance,body={card,variant:'card',venue:'shop',price:1};
  const list=()=>e.mutate('a:list-card','list-once',body,()=>e.action('a','list-card',body));
  assert.deepEqual(list(),list());
  assert.equal(e.player('a').balance-before,144);
  assert.deepEqual(view().shifts,[]);
  advance(4*hour);
  e.wallet('b',5,'Fixture');e.action('b','buy-listing',{listing:e.one('SELECT id FROM market_listings').id});
  assert.equal(cardWear(e,'b',card,'card',1),5.6);assert.equal(cardWear(e,'a',card,'card',1),0);
  assert.throws(()=>act('collect',0,{start}),/changed/);
  assert.equal(e.player('a').balance-before,145);
  assert.equal(cardWear(e,'a',card,'card',1),0);
  changeMine(e,'b',{card,op:'assign'});assert.equal(mineView(e,'b').shifts[0].debt,5.6);
});
test('Shop shows the fatigue of the listed copy and reflects recovery before purchase',()=>{
  const {e,act,advance}=fixture(),card='community-mine0';
  e.addCard('a',card);
  act('assign',0);
  advance(12*hour);
  for(const variant of ['extra','card'])e.action('a','list-card',{card,variant,venue:'shop',price:1});
  const statuses=()=>e.economy.market('shop','both',1,{sort:'oldest'},'b').items.map(l=>l.mineStatus);
  assert.deepEqual(statuses(),[undefined,'Sad']);
  advance(20*hour);
  assert.deepEqual(statuses(),[undefined,'Tired']);
  advance(40*hour);
  assert.deepEqual(statuses(),[undefined,undefined]);
});
test('auction cancellation and trade settlement keep wear on the exact spare consumed in an upgrade',()=>{
  const {e,act,advance}=fixture(),card='community-mine0',other='community-mine1';
  e.addCard('b',card);act('assign',0);advance(8*hour);act('recall',0,{start:mineView(e,'a').shifts[0].start});
  e.action('a','list-card',{card,variant:'card',venue:'auction',price:10});
  advance(4*hour);e.action('a','cancel-listing',{listing:e.one('SELECT id FROM auctions WHERE seller=?','a').id,venue:'auction'});
  assert.equal(cardWear(e,'a',card,'card',1),3.6);
  const {listing}=e.action('a','trade-list',{card,variant:'card',expectedLevel:1});
  e.addCard('b',other);e.action('b','trade-offer',{listing,card:other,variant:'card',expectedLevel:1});
  e.action('a','trade-accept',{offer:e.one('SELECT id FROM trade_offers WHERE listing=?',listing).id});
  assert.equal(cardWear(e,'b',card,'card',2),0);assert.equal(cardWear(e,'b',card,'extra',2),3.6);
  e.action('b','enhance',{card,expectedLevel:1,enhancementRevision:3});
  assert.equal(cardWear(e,'b',card,'card',1),3.6);
});
test('listing an auction pays mine earnings once and transfers fatigue to the bidder',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0';
  act('assign',0);advance(4*hour);const {start}=view().shifts[0];
  const before=e.player('a').balance;
  e.action('a','list-card',{card,variant:'card',venue:'auction',price:1,hours:1});
  assert.equal(e.player('a').balance-before,48);
  assert.deepEqual(view().shifts,[]);
  const auction=e.one('SELECT id FROM auctions WHERE seller=?','a').id;
  e.wallet('b',20,'Fixture');e.action('b','bid',{auction,amount:10});advance(4*hour);
  e.economy.tick();e.action('b','claim',{auction});
  assert.equal(cardWear(e,'b',card,'card',1),1.6);
  assert.throws(()=>act('collect',0,{start}),/changed/);
  assert.equal(e.one("SELECT count(*) AS n FROM ledger WHERE player='a' AND reason='Credit Mine'").n,1);
});
test('instant sale, batch sale and Alchemy collect assigned copies and leave spare-only actions mining',()=>{
  const card='community-mine0';
  for(const action of ['sell-instant','sell-batch','alchemy-feed']){
    const {e,act,advance,view}=fixture();
    const catalogCard=e.catalogStore.card(card);
    const expectedLevel=1,expectedRarity=catalogCard.rarity;
    e.addCard('a',card);
    const body=variant=>{
      if(action==='sell-instant')return {card,variant,expectedLevel,expectedRarity,expectedPrice:instantSalePrice(catalogCard)};
      if(action==='alchemy-feed')return {card,variant,expectedLevel,expectedRarity,confirmed:true,
        enhancementRevision:ENHANCEMENT_REVISION,expectedVersion:e.economy.alchemy.read('a').version};
      const filters={mode:variant==='card'?'all':'extras',kind:'both',query:catalogCard.name,upgradable:false,role:'',rarity:''};
      const inventory=e.all("SELECT * FROM inventory WHERE player='a'");
      return {filters,expectedItems:batchSaleQuote(inventory,id=>e.catalogStore.card(id),filters).items};
    };
    const perform=b=>e.mutate('a:'+action,b.variant||b.filters.mode,b,()=>e.action('a',action,b));
    act('assign',0);advance(2*hour);
    perform(body('extra'));
    assert.ok(view().shifts[0].working);
    assert.equal(e.one("SELECT count(*) AS n FROM ledger WHERE reason='Credit Mine'").n,0);
    const earned=view().shifts[0].available;
    assert.equal(earned,24);
    const removal=body('card');
    assert.deepEqual(perform(removal),perform(removal));
    assert.deepEqual(view().shifts,[]);
    assert.equal(e.one("SELECT sum(delta) AS total FROM ledger WHERE player='a' AND reason='Credit Mine' AND reward=1").total,earned);
    act('assign',1);
    assert.equal(view().shifts.length,1);
  }
});
test('a failed Alchemy batch rolls back the mining payout and slot release',()=>{
  const {e,act,advance,view}=fixture();
  act('assign',0);advance(hour);
  const original=view().shifts[0],before=e.player('a').balance;
  const material=(card,expectedRarity)=>({card,variant:'card',expectedLevel:1,expectedRarity});
  const b={expectedVersion:0,enhancementRevision:ENHANCEMENT_REVISION,confirmed:true,
    materials:[material(original.card,'AG'),material('community-mine1','D')]};
  assert.throws(()=>e.mutate('a:alchemy-feed','invalid-batch',b,()=>e.action('a','alchemy-feed',b)),/rarity/);
  assert.equal(e.player('a').balance,before);
  assert.deepEqual(view().shifts,[original]);
});
test('a higher-level acquisition preserves the former working base as worn spares and keeps fresh copies separate',()=>{
  const {act,e,advance}=fixture(),card='community-mine0';
  e.run("UPDATE inventory SET level=2 WHERE player='a' AND card=?",card);
  act('assign',0);advance(12*hour);e.economy.acquire('a',card,3);
  assert.equal(cardWear(e,'a',card,'card',3),0);
  assert.equal(cardWear(e,'a',card,'extra',3),3);
  e.economy.take('a',card,'extra');assert.equal(cardWear(e,'a',card,'extra',2),3);
  e.economy.take('a',card,'card');assert.equal(cardWear(e,'a',card,'card',1),3);
});

test('an old assignment keeps its earned credits and carries hours already worked into the new curve',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0',start=e.now();
  e.run('DROP TABLE mine_shifts');
  e.run('CREATE TABLE mine_shifts(player TEXT,card TEXT,start INTEGER,ends INTEGER,level INTEGER,prize INTEGER,hits TEXT,claimed INTEGER,retired INTEGER,tail TEXT,PRIMARY KEY(player,card))');
  e.run('INSERT INTO mine_shifts VALUES(?,?,?,?,?,?,?,?,?,?)','a',card,start,Number.MAX_SAFE_INTEGER,1,152,'[1,2,3,4,5,100]',2,0,null);
  advance(4*hour);installMine(e);
  const mine=view().shifts[0];assert.equal(mine.debt,4);assert.equal(mine.available,456);assert.equal(mine.prize,1);
  assert.equal(act('collect',0,{start}).credits,456);installMine(e);assert.equal(act('collect',0,{start}).credits,0);
});

test('rebalance banks old finds once and honors pre-change rest in inventory and escrow',()=>{
  const {e,act,view,advance}=fixture(),start=e.now(),card='community-mine0';
  act('assign',0);act('assign',1);advance(8*hour);
  act('recall',1,{start});
  e.run("UPDATE mine_wear SET debt=8 WHERE card='community-mine1'");
  e.run("UPDATE mine_shifts SET hits='[1,2,3]',claimed=1,bank=25,prize=100,rested_chance=NULL,tail=NULL WHERE card=?",card);
  advance(4*hour);
  e.run("DELETE FROM settings WHERE key='mine-balance-v2'");installMine(e);
  assert.equal(view().shifts[0].debt,12);assert.equal(view().shifts[0].available,225);
  assert.equal(view().resting[0].debt,7);
  advance(10*hour);installMine(e);
  assert.equal(view().shifts[0].debt,17);assert.equal(view().resting[0].debt,6);
  assert.equal(act('collect',0,{start}).credits,225+120);
  assert.equal(act('collect',0,{start}).credits,0);
  receiveMineCard(e,'b',card,null,1,{debt:8,at:start+8*hour});
  assert.equal(cardWear(e,'b',card,'card',1),6);
});

test('five-minute shifts bank past finds at one cutover even when an offline player returns later',()=>{
  const {act,e,advance,view}=fixture();
  const start=e.now();
  act('assign',0);act('assign',1);
  // Recreate two stored five-minute plans with a claimed hit and a pending bank.
  e.run("UPDATE mine_shifts SET rested_chance=NULL,prize=100,roll_ms=300000,hits='[1,2,4,5,6]',claimed=1,bank=11,tail=NULL");
  e.run("UPDATE mine_shifts SET ends=? WHERE card='community-mine1'",start+10*60000);
  advance(20*60000+500);
  e.run("DELETE FROM settings WHERE key='mine-second-rolls'");installMine(e);
  const cutover=e.now();
  advance(5*60000);
  const [active,stopped]=view().shifts;
  assert.equal(e.mineSecondsSince,cutover);
  assert.equal(active.available,212); // 211 banked + first successful second-plan draw
  assert.equal(active.rolls,304);
  assert.equal(active.debt,(e.now()-start)/(2*hour));
  assert.equal(stopped.available,111);
  assert.equal(stopped.rolls,2);
  installMine(e);assert.deepEqual(view().shifts,[active,stopped]);
  assert.equal(act('collect-all',0).credits,323);
  assert.equal(act('collect-all',0).credits,0);
});
test('one-credit cutover preserves old per-second prizes, stops sold cards, and settles offline time once',()=>{
  const {act,e,advance,view}=fixture();
  const start=e.now();
  for(let i=0;i<3;i++)act('assign',i);
  e.run("UPDATE mine_shifts SET prize=100,rested_chance=NULL,hits='[2,4,6,9]',tail=NULL,claimed=1,bank=7");
  e.run("UPDATE mine_shifts SET ends=? WHERE card='community-mine1'",start+4000);
  // The third shift had already entered the old residual tail.
  e.run("UPDATE mine_shifts SET debt=24,hits='[]',tail=?,claimed=2 WHERE card='community-mine2'",
    JSON.stringify({hits:3,next:5}));
  advance(6500);e.run("DELETE FROM settings WHERE key='mine-single-credit'");installMine(e);
  advance(300000);
  const shifts=view().shifts;
  assert.deepEqual(shifts.map(s=>[s.available,s.prize]),[[208,1],[107,1],[207,1]]);
  assert.equal(shifts[0].start,start);
  assert.equal(shifts[0].debt,306500/(2*hour));
  assert.ok(shifts[2].efficiency===0 && Math.abs(shifts[2].nextRollChance-.025)<1e-10);
  assert.equal(act('collect-all',0,{},'credit-cutover').credits,522);
  installMine(e);
  assert.equal(act('collect-all',0,{},'credit-cutover').credits,522);
  assert.equal(act('collect-all',0).credits,0);
});
test('rested chance scales by rarity and level while every find is one credit',()=>{
  const {e,act,view}=fixture();
  e.host('catalog',{cards:[{id:'community-d',name:'Miner D',kind:'character',fixedRarity:'D'}]});
  e.addCard('a','community-d');
  e.run("UPDATE inventory SET level=6 WHERE card='community-mine0'");
  changeMine(e,'a',{op:'assign',card:'community-d'});act('assign',0);
  const shifts=view().shifts;
  assert.deepEqual(shifts.map(s=>[s.card,Number(s.nextRollChance.toFixed(4)),s.prize]),[
    ['community-d',.2,1],['community-mine0',4,1],
  ]);
});
test('collection badges follow the working base, its recovery, and the new owner after a sale',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0';
  const status=player=>{
    const own=e.state(player,{includeRanks:false}).inventory.find(row=>row.card===card)?.mineStatus;
    const profile=e.economy.wishlist.page(player,'collection',1,{viewer:player}).rows.find(row=>row.card===card);
    assert.equal(profile?.mineStatus,own);
    return own;
  };
  assert.equal(status('a'),undefined);
  act('assign',0);
  assert.equal(status('a'),undefined);
  assert.equal(view().shifts[0].status,'');
  advance(2*hour-1);
  assert.equal(status('a'),undefined);
  advance(1);
  assert.equal(status('a'),'Tired');
  advance(28*hour);
  assert.equal(status('a'),view().shifts[0].status);
  act('recall',0,{start:view().shifts[0].start});
  assert.equal(status('a'),'Despaired');
  advance(40*hour);
  assert.equal(status('a'),'Miserable');
  e.addCard('a',card);
  e.action('a','list-card',{card,variant:'card',venue:'shop',price:1});
  e.wallet('b',5,'Fixture');
  e.action('b','buy-listing',{listing:e.one('SELECT id FROM market_listings').id});
  assert.equal(status('a'),undefined);
  assert.equal(status('b'),'Miserable');
  advance(105*hour);
  assert.equal(status('b'),undefined);
  assert.ok(cardWear(e,'b',card,'card',1)>0);
  advance(5*hour);
  assert.equal(status('b'),undefined);
});

test('auto-assign ranks available cards by earning rate and recall-all pays only once',()=>{
  const {e,act,advance,view}=fixture();
  act('assign',0);advance(48*hour);act('recall',0,{start:view().shifts[0].start});
  e.run("UPDATE inventory SET level=3 WHERE player='a' AND card='community-mine5'");
  act('assign',4);
  act('auto-assign',0);
  assert.deepEqual(view().shifts.map(s=>s.card).sort(),['community-mine1','community-mine4','community-mine5']);
  advance(hour);
  const amount=view().shifts.reduce((n,s)=>n+s.available,0),before=e.player('a').balance;
  assert.ok(amount>0);
  assert.equal(act('recall-all',0,{},'all').credits,amount);
  assert.equal(act('recall-all',0,{},'all').credits,amount);
  assert.equal(act('recall-all',0).credits,0);
  assert.equal(e.player('a').balance,before+amount);
  assert.equal(view().shifts.length,0);
});

test('auto-assign prefers a fresh SSS when an AG wins the next roll but earns less over twelve hours',()=>{
  const {e,act,view}=fixture();
  act('assign',1);act('assign',2);
  e.run("DELETE FROM inventory WHERE player='a' AND card IN ('community-mine3','community-mine4','community-mine5')");
  e.run('INSERT INTO mine_wear VALUES(?,?,?,?,?)','a','community-mine0',0,8.5,e.now());
  e.host('catalog',{cards:[{id:'community-rested',name:'Rested',kind:'character',fixedRarity:'SSS'}]});
  e.addCard('a','community-rested');
  act('auto-assign',0);
  assert.deepEqual(view().shifts.map(s=>s.card).sort(),['community-mine1','community-mine2','community-rested']);
});

test('unmerged copies work, rest and collect independently while sharing the crew limit',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0';
  e.addCard('a',card,2);
  e.run('UPDATE inventory SET level=6 WHERE player=? AND card=?','a',card);
  const enhanced=saveEnhancedCopy(e,'a',card,3,null);
  assert.throws(()=>act('assign',0,{copy:'extra:3'}),/owned copy/);
  act('assign',0);
  advance(8*hour);
  act('assign',0,{copy:enhanced});
  act('assign',0,{copy:'extra:1'});
  assert.throws(()=>act('assign',0,{copy:'extra:2'}),/full/);
  advance(4*hour+1);
  const shifts=new Map(view().shifts.map(row=>[row.copy,row]));
  assert.deepEqual([...shifts.values()].map(({level})=>level),[6,3,1]);
  assert.ok(shifts.get('card').debt>shifts.get(enhanced).debt);
  assert.ok(shifts.get('card').nextRollChance>shifts.get('extra:1').nextRollChance);
  const spare=shifts.get('extra:1');
  assert.throws(()=>act('recall',0,{copy:'card',start:spare.start}),/changed/);
  assert.equal(act('recall',0,{copy:spare.copy,start:spare.start},'recall-spare').credits,spare.available);
  assert.equal(act('recall',0,{copy:spare.copy,start:spare.start},'recall-spare').credits,spare.available);
  installMine(e);
  let mine=view();
  assert.deepEqual(mine.shifts.map(row=>row.copy),['card',enhanced]);
  assert.equal(mine.resting.find(row=>row.copy===spare.copy).debt,spare.debt);
  const item=e.state('a',{includeRanks:false}).inventory.find(row=>row.card===card);
  assert.equal(item.spareMineStatus[spare.copy],'Tired');
  assert.equal(item.enhancedCopies[0].mineStatus,'Tired');
  advance(10*hour);
  act('assign',0,{copy:spare.copy});
  mine=view();
  assert.ok(Math.abs(mine.shifts.find(row=>row.copy===spare.copy).debt-(spare.debt-1))<1e-8);
});

test('auto-assign ranks enhanced copies and fresh spares of the same card without expanding the stack',()=>{
  const {e,act,view}=fixture(),card='community-mine0';
  e.run('DELETE FROM inventory WHERE player=? AND card!=?','a',card);
  e.run('UPDATE inventory SET level=6,copies=1000000 WHERE player=? AND card=?','a',card);
  e.run('INSERT INTO mine_wear VALUES(?,?,?,?,?)','a',card,0,54,e.now());
  e.run('INSERT INTO mine_wear VALUES(?,?,?,?,?)','a',card,1,22,e.now());
  const enhanced=saveEnhancedCopy(e,'a',card,3,null);
  act('auto-assign',0);
  assert.deepEqual(view().shifts.map(row=>[row.copy,row.level]),[[enhanced,3],['extra:2',1],['extra:3',1]]);
});

test('listing a working enhanced or spare copy pays that shift and transfers its wear',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0';
  e.addCard('a',card,2);
  const enhanced=saveEnhancedCopy(e,'a',card,3,null);
  act('assign',0);
  act('assign',0,{copy:enhanced});
  act('assign',0,{copy:'extra:2'});
  advance(4*hour+2);
  const before=view().shifts;
  for(const [variant,copy] of [[enhanced,enhanced],['extra','extra:2']]){
    const balance=e.player('a').balance;
    const outgoing=before.find(row=>row.copy===copy);
    e.action('a','list-card',{card,variant,venue:'shop',price:1});
    assert.equal(e.player('a').balance-balance,outgoing.available);
    assert.ok(!view().shifts.some(row=>row.copy===copy));
    const {artwork}=e.one('SELECT artwork FROM market_listings WHERE card=? ORDER BY id DESC LIMIT 1',card);
    assert.equal(JSON.parse(artwork).wear.debt,outgoing.debt);
  }
  assert.deepEqual(view().shifts,[before[0]]);
});

test('promoting a working copy after a base listing keeps the promoted shift and prevents stale claims',()=>{
  for(const variant of ['spare','enhanced']){
    const {e,act,advance,view}=fixture(),card='community-mine0';
    e.run('UPDATE inventory SET level=6 WHERE player=? AND card=?','a',card);
    const copy=variant==='enhanced'?saveEnhancedCopy(e,'a',card,4,null):'extra:1';
    if(variant==='spare')e.addCard('a',card);
    act('assign',0);
    act('assign',0,{copy});
    advance(4*hour+1);
    const [base,promoted]=view().shifts;
    const balance=e.player('a').balance;
    e.action('a','list-card',{card,variant:'card',venue:'shop',price:1});
    assert.equal(e.player('a').balance-balance,base.available);
    assert.deepEqual(view().shifts,[{...promoted,copy:'card'}]);
    assert.throws(()=>act('collect',0,{start:base.start}),/changed/);
    assert.throws(()=>act('collect',0,{copy,start:promoted.start}),/changed/);
  }
});

test('enhancing a working spare preserves its shift and settles only the material shifts',()=>{
  const {e,act,advance,view}=fixture(),card='community-mine0';
  e.run('UPDATE inventory SET level=6,copies=3 WHERE player=? AND card=?','a',card);
  act('assign',0);
  act('assign',0,{copy:'extra:1'});
  act('assign',0,{copy:'extra:2'});
  advance(4*hour+2);
  const [base,material,target]=view().shifts;
  const balance=e.player('a').balance;
  const {copy}=e.action('a','enhance',{card,copy:'new',expectedLevel:1,enhancementRevision:ENHANCEMENT_REVISION});
  assert.equal(e.player('a').balance-balance,material.available);
  const [kept,upgraded]=view().shifts;
  assert.deepEqual(kept,base);
  assert.equal(upgraded.copy,copy);
  assert.equal(upgraded.level,2);
  assert.equal(upgraded.start,target.start);
  assert.equal(upgraded.debt,target.debt+material.debt);
  assert.equal(upgraded.available,target.available);
});
