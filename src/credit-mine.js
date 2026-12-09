import {fail,text,randomInt} from './engine.js';
import {cardInvestment} from '../public/card-values.js';

const HOUR=3600000, STEP=1000, LEGACY_STEP=300000, OPEN=Number.MAX_SAFE_INTEGER;
const WORK_PER_FATIGUE=2*HOUR, REST_PER_FATIGUE=10*HOUR;
const OLD_SECOND_CHANCE=.0002, RESIDUAL_SHARE=.01;
const AG_CHANCE=.025, CREDITS_PER_FIND=1;
const LEGACY_FLOOR_CHANCE=62500/720000*.05;
const finds={Pending:8,D:8,C:12,B:17,A:25,S:36,SS:47,SSS:63,Ubers:79,AG:100};
const stages=['Tired','Sad','Miserable','Despaired','Agonized','Suicidal'];
const rateWeight=(rarity,level)=>Math.round(finds[rarity]*(1+.12*(level-1)));
const restedChance=weight=>AG_CHANCE*weight/finds.AG;
export const fatigueCapacity=level=>24+6*(level-1);
function recover(e,debt,at,now=e.now()){
  // Escrow snapshots can predate the rebalance. Credit rest at each period's rate.
  const cutoff=Math.min(e.mineBalanceSince,now);
  return Math.max(0,debt-Math.max(0,cutoff-at)/(4*HOUR)-Math.max(0,now-Math.max(at,cutoff))/REST_PER_FATIGUE);
}
export function mineCondition(debt,level){
  const max=fatigueCapacity(level), fraction=Math.min(1,Math.max(0,debt/max));
  // A rested level-one card works two hours before showing its first fatigue badge.
  const status=fraction<1/24?'':stages[Math.min(5,Math.floor(fraction*5))];
  return {debt,capacity:max,status,efficiency:Math.round((100*(1-fraction))*10)/10};
}
// The original release displayed Tired immediately. Retire that badge for those
// shifts while keeping earned credits, underlying wear and the later stages intact.
const restedBadgeRelease=Date.parse('2026-11-28T18:10:55.940Z');
function shiftCondition(debt,level,start){
  const condition=mineCondition(debt,level);
  if(start<restedBadgeRelease && condition.status==='Tired')condition.status='';
  return condition;
}
function stored(e,player,card,slot){
  const row=e.one('SELECT debt,at FROM mine_wear WHERE player=? AND card=? AND slot=?',player,card,slot);
  return row?recover(e,row.debt,row.at):0;
}
function store(e,player,card,slot,debt,at=e.now()){
  if(debt>0)e.run('INSERT OR REPLACE INTO mine_wear(player,card,slot,debt,at) VALUES(?,?,?,?,?)',player,card,slot,debt,at);
  else e.run('DELETE FROM mine_wear WHERE player=? AND card=? AND slot=?',player,card,slot);
}
const active=(e,player,card)=>e.one('SELECT * FROM mine_shifts WHERE player=? AND card=? AND ends=? AND retired=0',player,card,OPEN);
const debtAt=(row,now,workPerFatigue=WORK_PER_FATIGUE)=>Math.min(fatigueCapacity(row.level),row.debt+Math.max(0,Math.min(row.ends,now)-row.segment)/workPerFatigue);
// Tick cadence remains tied to the original assignment across enhancements.
function schedule(row,step=STEP,workPerFatigue=WORK_PER_FATIGUE){
  const anchor=row.start+Math.floor((row.segment-row.start)/step)*step;
  const ramp=Math.ceil((row.segment-anchor+(fatigueCapacity(row.level)-row.debt)*workPerFatigue)/step);
  return {anchor,ramp,step};
}
function chanceShare(row,at){
  return 1-(1-RESIDUAL_SHARE)*debtAt(row,at)/fatigueCapacity(row.level);
}
function nextRollChance(row,now){
  const {anchor}=schedule(row);
  const next=Math.floor((now-anchor)/STEP)+1;
  return 100*row.rested_chance*chanceShare(row,anchor+(next-1)*STEP);
}
function legacyDrawRamp(e,row){
  const {anchor,ramp}=schedule(row), hits=[];
  // Geometric gaps generate the successful rested rolls directly. Thinning those
  // candidates by the fatigue at that second gives the same independent odds.
  for(let n=gap(e,OLD_SECOND_CHANCE);n<=ramp;n+=gap(e,OLD_SECOND_CHANCE)){
    if((e.rand(1000000)+.5)/1000000<chanceShare(row,anchor+(n-1)*STEP))hits.push(n);
  }
  return JSON.stringify(hits);
}
function gap(e,probability){
  return 1+Math.floor(Math.log1p(-(e.rand(10000000)+.5)/10000000)/Math.log1p(-probability));
}
function legacyEarned(e,row,now,{anchor,ramp,step}=schedule(row),floorChance=OLD_SECOND_CHANCE*RESIDUAL_SHARE){
  const tick=Math.floor((Math.min(now,row.ends)-anchor)/step);
  let hits=JSON.parse(row.hits).filter(n=>n<=tick).length;
  if(tick>ramp){
    const tail=row.tail?JSON.parse(row.tail):{next:ramp+gap(e,floorChance),hits:0};
    if(!row.tail||tail.next<=tick){
      while(tail.next<=tick){tail.hits++;tail.next+=gap(e,floorChance);}
      e.run('UPDATE mine_shifts SET tail=? WHERE player=? AND card=?',JSON.stringify(tail),row.player,row.card);
    }
    hits+=tail.hits;
  }
  return {hits,available:row.bank+(hits-row.claimed)*row.prize};
}
function startLegacySegment(e,row,at,level,debt,bank,prize){
  Object.assign(row,{level,debt,segment:at,bank,prize,roll_ms:STEP,tail:null,claimed:0});
  row.hits=row.ends<=at?'[]':legacyDrawRamp(e,row);
  e.run('UPDATE mine_shifts SET segment=?,level=?,debt=?,bank=?,prize=?,hits=?,roll_ms=?,tail=NULL,claimed=0 WHERE player=? AND card=?',
    at,level,debt,bank,prize,row.hits,STEP,row.player,row.card);
}
// Draw random values in batches for long offline shifts. Only the hit count and
// the next successful second are stored, regardless of the length of the shift.
function mineRandom(e){
  if(e.rand!==randomInt)return range=>(e.rand(range)+.5)/range;
  const buffer=new Uint32Array(256);
  let pos=buffer.length;
  return ()=>{
    if(pos===buffer.length){crypto.getRandomValues(buffer);pos=0;}
    return (buffer[pos++]+.5)/4294967296;
  };
}
function earned(e,row,now){
  const {anchor,ramp}=schedule(row);
  const tick=Math.floor((Math.min(now,row.ends)-anchor)/STEP);
  let cursor=row.tail?JSON.parse(row.tail):null;
  if(!cursor || cursor.next<=tick){
    const uniform=mineRandom(e);
    const rampLog=Math.log1p(-row.rested_chance);
    const floorLog=Math.log1p(-row.rested_chance*RESIDUAL_SHARE);
    const skip=log=>1+Math.floor(Math.log1p(-uniform(10000000))/log);
    function nextFind(after){
      if(after<ramp){
        for(let n=after+skip(rampLog);n<=ramp;n+=skip(rampLog)){
          if(uniform(1000000)<chanceShare(row,anchor+(n-1)*STEP))return n;
        }
        after=ramp;
      }
      return after+skip(floorLog);
    }
    cursor??={hits:0,next:nextFind(0)};
    while(cursor.next<=tick){cursor.hits++;cursor.next=nextFind(cursor.next);}
    row.tail=JSON.stringify(cursor);
    e.run('UPDATE mine_shifts SET tail=? WHERE player=? AND card=?',row.tail,row.player,row.card);
  }
  return {hits:cursor.hits,available:row.bank+(cursor.hits-row.claimed)*CREDITS_PER_FIND};
}
function startCreditSegment(e,row,at,level,debt,bank,chance){
  Object.assign(row,{level,debt,segment:at,bank,prize:CREDITS_PER_FIND,rested_chance:chance,hits:'[]',tail:null,claimed:0});
  e.run("UPDATE mine_shifts SET segment=?,level=?,debt=?,bank=?,prize=?,rested_chance=?,hits='[]',tail=NULL,claimed=0 WHERE player=? AND card=?",
    at,level,debt,bank,CREDITS_PER_FIND,chance,row.player,row.card);
}
function prepareShift(e,row,now){
  if(row.rested_chance)return;
  if(row.roll_ms!==STEP){
    const at=Math.min(now,row.ends,Math.max(row.segment,e.mineSecondsSince));
    const bank=legacyEarned(e,row,at,schedule(row,LEGACY_STEP),LEGACY_FLOOR_CHANCE).available;
    startLegacySegment(e,row,at,row.level,debtAt(row,at),bank,row.prize);
  }
  const at=Math.min(now,row.ends,Math.max(row.segment,e.mineSingleCreditSince));
  const bank=legacyEarned(e,row,at).available;
  startCreditSegment(e,row,at,row.level,debtAt(row,at),bank,restedChance(row.prize));
}
export function installMine(e){
  e.run(`CREATE TABLE IF NOT EXISTS mine_shifts(
    player TEXT NOT NULL,card TEXT NOT NULL,start INTEGER NOT NULL,ends INTEGER NOT NULL,
    level INTEGER NOT NULL,prize INTEGER NOT NULL,hits TEXT NOT NULL,claimed INTEGER NOT NULL DEFAULT 0,
    retired INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player,card))`);
  e.run('CREATE TABLE IF NOT EXISTS mine_wear(player TEXT NOT NULL,card TEXT NOT NULL,slot INTEGER NOT NULL,debt REAL NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(player,card,slot))');
  const cols=new Set(e.all('PRAGMA table_info(mine_shifts)').map(c=>c.name));
  if(!cols.has('rested_chance'))e.run('ALTER TABLE mine_shifts ADD COLUMN rested_chance REAL');
  if(!cols.has('roll_ms'))e.run('ALTER TABLE mine_shifts ADD COLUMN roll_ms INTEGER NOT NULL DEFAULT 300000');
  if(!cols.has('segment'))e.tx(()=>{
    if(!cols.has('tail')){
      e.run('ALTER TABLE mine_shifts ADD COLUMN tail TEXT');
      e.run('UPDATE mine_shifts SET ends=? WHERE retired=0 AND ends=start+? AND EXISTS(SELECT 1 FROM inventory i WHERE i.player=mine_shifts.player AND i.card=mine_shifts.card)',OPEN,24*HOUR);
    }
    // Replace older second-resolution stop triggers; explicit transfers already timestamp the cutoff.
    e.run('DROP TRIGGER IF EXISTS mine_base_removed');
    e.run('DROP TRIGGER IF EXISTS mine_base_replaced');
    for(const col of ['segment INTEGER NOT NULL DEFAULT 0','debt REAL NOT NULL DEFAULT 0','bank INTEGER NOT NULL DEFAULT 0'])
      e.run('ALTER TABLE mine_shifts ADD COLUMN '+col);
    for(const row of e.all('SELECT * FROM mine_shifts')){
      const end=Math.min(row.ends,e.now()),debt=Math.min(fatigueCapacity(row.level),Math.max(0,end-row.start)/HOUR);
      if(row.retired){
        if(e.one('SELECT 1 FROM inventory WHERE player=? AND card=? AND acquired_at<=?',row.player,row.card,end))store(e,row.player,row.card,0,debt,end);
        continue;
      }
      const {available}=legacyEarned(e,row,end,{anchor:row.start,ramp:288,step:LEGACY_STEP},.005),rarity=e.catalogStore.card(row.card)?.rarity;
      startLegacySegment(e,row,end,row.level,debt,available,rateWeight(rarity||'D',row.level));
    }
    e.run("INSERT OR IGNORE INTO settings(key,value) VALUES('mine-balance-v2',?)",e.now());
  });
  const balance=e.one("SELECT value FROM settings WHERE key='mine-balance-v2'");
  if(balance)e.mineBalanceSince=balance.value;
  else e.tx(()=>{
    const now=e.now();
    // Settle existing rolls at the previous rate, preserving unpaid credits and wear.
    for(const row of e.all('SELECT * FROM mine_shifts WHERE retired=0')){
      const at=Math.min(now,row.ends);
      const bank=legacyEarned(e,row,at,schedule(row,LEGACY_STEP,HOUR),1/288).available;
      startLegacySegment(e,row,at,row.level,debtAt(row,at,HOUR),bank,row.prize);
    }
    e.run("INSERT INTO settings(key,value) VALUES('mine-balance-v2',?)",now);
    e.mineBalanceSince=now;
  });
  // Use one cutover for all players. Convert each old shift on first access so
  // deployment cost does not grow with the number of active or offline miners.
  const seconds=e.one("SELECT value FROM settings WHERE key='mine-second-rolls'");
  e.mineSecondsSince=seconds?Number(seconds.value):e.now();
  if(!seconds)e.run("INSERT INTO settings(key,value) VALUES('mine-second-rolls',?)",e.mineSecondsSince);
  const singleCredit=e.one("SELECT value FROM settings WHERE key='mine-single-credit'");
  e.mineSingleCreditSince=singleCredit?Number(singleCredit.value):e.now();
  if(!singleCredit)e.run("INSERT INTO settings(key,value) VALUES('mine-single-credit',?)",e.mineSingleCreditSince);
  const stop="UPDATE mine_shifts SET ends=min(ends,max(start,CAST(unixepoch('subsec')*1000 AS INTEGER))) WHERE player=OLD.player AND card=OLD.card AND retired=0 AND ends="+OPEN+";";
  e.run('CREATE TRIGGER IF NOT EXISTS mine_base_removed AFTER DELETE ON inventory BEGIN '+stop+' END');
  e.run('CREATE TRIGGER IF NOT EXISTS mine_base_replaced AFTER UPDATE OF level ON inventory WHEN NEW.level<OLD.level BEGIN '+stop+' END');
  e.run('CREATE TRIGGER IF NOT EXISTS mine_inventory_removed AFTER DELETE ON inventory BEGIN DELETE FROM mine_wear WHERE player=OLD.player AND card=OLD.card; END');
  e.run('CREATE TRIGGER IF NOT EXISTS mine_spares_removed AFTER UPDATE OF copies ON inventory WHEN NEW.copies<OLD.copies BEGIN DELETE FROM mine_wear WHERE player=OLD.player AND card=OLD.card AND slot>=NEW.copies; END');
}
function slotsFor(e,player){return e.player(player).donator?5:3;}
function rollsWorked(row,now,cutover){
  const elapsed=Math.max(0,Math.min(now,row.ends)-row.start);
  const legacyTime=Math.max(0,Math.min(elapsed,cutover-row.start));
  return Math.floor(legacyTime/LEGACY_STEP)+Math.floor(elapsed/STEP)-Math.floor(legacyTime/STEP);
}
export function mineView(e,player){
  e.assertAccountUnlocked(player);
  const now=e.now(),rows=e.all('SELECT * FROM mine_shifts WHERE player=? AND retired=0 ORDER BY start,card',player);
  for(const row of rows)prepareShift(e,row,now);
  const shifts=rows.map(row=>({card:row.card,start:row.start,level:row.level,working:row.ends===OPEN,prize:CREDITS_PER_FIND,restedChancePercent:100*row.rested_chance,
    rolls:rollsWorked(row,now,e.mineSecondsSince),
    nextRollChance:row.ends===OPEN?nextRollChance(row,now):null,
    available:earned(e,row,now).available,...shiftCondition(debtAt(row,now),row.level,row.start)}));
  const resting=e.all('SELECT w.card,w.debt,w.at,i.level,coalesce(s.start,w.at) AS start FROM mine_wear w JOIN inventory i ON i.player=w.player AND i.card=w.card LEFT JOIN mine_shifts s ON s.player=w.player AND s.card=w.card AND s.ends=w.at WHERE w.player=? AND w.slot=0 AND w.at+w.debt*?>?',player,REST_PER_FATIGUE,now)
    .map(r=>{
      const debt=recover(e,r.debt,r.at,now);
      return {card:r.card,...shiftCondition(debt,r.level,r.start),readyAt:now+debt*REST_PER_FATIGUE};
    }).filter(r=>r.debt>0);
  return {now,slots:slotsFor(e,player),shifts,resting,rules:{
    creditsPerFind:CREDITS_PER_FIND,agRestedPercent:100*AG_CHANCE,residualPercent:100*RESIDUAL_SHARE
  }};
}
// Collection tiles represent the enhanced base, not interchangeable spare copies.
export function addCollectionMineStatus(e,player,items){
  if(!items.length)return;
  const now=e.now(), visible=new Map(items.map(item=>[item.card,item]));
  const rows=e.all(`SELECT card,debt,segment,ends,level,NULL AS at,start FROM mine_shifts
    WHERE player=? AND retired=0 AND ends=?
    UNION ALL SELECT w.card,w.debt,NULL,NULL,NULL,w.at,coalesce(s.start,w.at) FROM mine_wear w
    LEFT JOIN mine_shifts s ON s.player=w.player AND s.card=w.card AND s.ends=w.at
    WHERE w.player=? AND w.slot=0 AND w.at+w.debt*?>?`,player,OPEN,player,REST_PER_FATIGUE,now);
  for(const row of rows){
    const item=visible.get(row.card);
    if(!item)continue;
    const working=row.at===null;
    const debt=working?debtAt(row,now):recover(e,row.debt,row.at,now);
    const status=shiftCondition(debt,item.level,row.start).status;
    if(status)item.mineStatus=status;
  }
}
// A listed copy rests from the moment its wear was captured in escrow.
export function addListingMineStatus(e, listings) {
  const now = e.now();
  for (const listing of listings) {
    const wear = listing.artwork && JSON.parse(listing.artwork).wear;
    if (!wear) continue;
    const debt = recover(e, wear.debt, wear.at, now);
    const {status} = mineCondition(debt, listing.level);
    if (status) listing.mineStatus = status;
  }
}
function settleShift(e,row,now,recall,{restoreWear=true}={}){
  prepareShift(e,row,now);
  const {available,hits}=earned(e,row,now);
  if(recall&&restoreWear&&row.ends===OPEN)store(e,row.player,row.card,0,debtAt(row,now));
  if(available||recall){
    e.run('UPDATE mine_shifts SET ends=?,claimed=?,bank=0,retired=? WHERE player=? AND card=?',
      recall?Math.min(row.ends,now):OPEN,hits,Number(recall),row.player,row.card);
  }
  return available;
}
export function changeMine(e,player,b){
  e.assertAccountUnlocked(player);
  const now=e.now();
  if (b.op === 'auto-assign') {
    const crew = mineView(e, player);
    const free = crew.slots - crew.shifts.length;
    if (free <= 0) fail('Your mining slots are full.', 409);
    const occupied = new Set(crew.shifts.map(s => s.card));
    const resting = new Map(crew.resting.map(s => [s.card, s]));
    const stock = e.all('SELECT card,level FROM inventory WHERE player=? AND copies>0', player)
      .filter(item => !occupied.has(item.card));
    const cards = new Map(e.catalogStore.cards(stock.map(i => i.card)).map(c => [c.id, c]));
    const ranked = stock.flatMap(({card, level}) => {
      const rarity = cards.get(card)?.rarity;
      if (!Object.hasOwn(finds, rarity)) return [];
      const debt = resting.get(card)?.debt || 0;
      // Sum the chance at the start of each second, including the residual chance at full fatigue.
      const ticks = 12 * HOUR / STEP;
      const capacity = fatigueCapacity(level);
      const wearPerRoll = STEP / WORK_PER_FATIGUE;
      const declining = Math.max(0, Math.min(ticks, Math.ceil((capacity - debt) / wearPerRoll)));
      const meanDebt = debt + (declining - 1) * wearPerRoll / 2;
      const effectiveRolls = declining * (1 - (1 - RESIDUAL_SHARE) * meanDebt / capacity) + (ticks - declining) * RESIDUAL_SHARE;
      return [{card, yield: restedChance(rateWeight(rarity,level)) * effectiveRolls}];
    }).sort((a,b) => b.yield - a.yield || a.card.localeCompare(b.card));
    const picks = ranked.slice(0, free);
    if (!picks.length) fail('No available cards to assign.');
    for (const {card} of picks) changeMine(e, player, {op:'assign',card});
    return {message: picks.length + ' mining slots filled.'};
  }
  if(b.op==='collect-all'||b.op==='recall-all'){
    const shifts=e.all('SELECT * FROM mine_shifts WHERE player=? AND retired=0',player);
    let credits=0;
    for(const shift of shifts)credits+=settleShift(e,shift,now,b.op==='recall-all'||shift.ends!==OPEN);
    if(credits)e.wallet(player,credits,'Credit Mine',true);
    return {credits,message:credits.toLocaleString()+' credits collected.'};
  }
  const card=text(b.card,100);
  const row=e.one('SELECT * FROM mine_shifts WHERE player=? AND card=?',player,card);
  if(b.op==='assign'){
    if(row&&!row.retired)fail('This card is already assigned or has a completed shift to collect.',409);
    if(e.one('SELECT count(*) AS n FROM mine_shifts WHERE player=? AND retired=0',player).n>=slotsFor(e,player))fail('Your mining slots are full.',409);
    const stock=e.one('SELECT level FROM inventory WHERE player=? AND card=? AND copies>0',player,card);
    const rarity=e.catalogStore.card(card)?.rarity;
    if(!stock||!Object.hasOwn(finds,rarity))fail('Choose an owned card from your collection.');
    const debt=stored(e,player,card,0),level=stock.level,chance=restedChance(rateWeight(rarity,level)),start=Math.max(now,(row?.start||0)+1);
    e.run("INSERT OR REPLACE INTO mine_shifts(player,card,start,ends,level,prize,hits,segment,debt,roll_ms,rested_chance) VALUES(?,?,?,?,?,?,'[]',?,?,?,?)",player,card,start,OPEN,level,CREDITS_PER_FIND,start,debt,STEP,chance);
    store(e,player,card,0,0);
    return {message:'Card assigned to the mine.'};
  }
  if(!['collect','recall'].includes(b.op))fail('Unknown mining action.');
  if(!row||row.retired||b.start!==row.start)fail('This shift has already changed.',409);
  const recall=b.op==='recall'||row.ends!==OPEN;
  const available=settleShift(e,row,now,recall);
  if(available)e.wallet(player,available,'Credit Mine',true);
  return {credits:available,message:recall?'Shift ended · '+available+' credits collected.':available+' credits collected.'};
}
// Inventory stacks consist of one enhanced base (slot zero) and ordinary spares.
// Sparse wear rows let fresh cards remain free of per-copy storage.
export function cardWear(e,player,card,variant,copies){
  if(variant==='extra')return stored(e,player,card,copies-1);
  const row=active(e,player,card);
  return row?debtAt(row,e.now()):stored(e,player,card,0);
}
function stopBase(e,player,card){
  e.run('UPDATE mine_shifts SET ends=max(start,?) WHERE player=? AND card=? AND ends=? AND retired=0',e.now(),player,card,OPEN);
}
export function settleRemovedMineCards(e,player,cards){
  const rows=e.all(`SELECT * FROM mine_shifts WHERE player=? AND retired=0 AND ends=?
    AND card IN (SELECT value FROM json_each(?))`,player,OPEN,JSON.stringify(cards));
  if(!rows.length)return;
  const now=e.now();
  // The outgoing card's wear is already in escrow or is discarded with the card.
  const credits=rows.reduce((total,row)=>total+settleShift(e,row,Math.max(now,row.start),true,{restoreWear:false}),0);
  if(credits)e.wallet(player,credits,'Credit Mine',true);
}
export function takeMineBase(e,player,card,copies){
  settleRemovedMineCards(e,player,[card]);
  store(e,player,card,0,copies>1?stored(e,player,card,copies-1):0);
}
export function receiveMineCard(e,player,card,existing,level,wear){
  const incoming=wear?recover(e,wear.debt,wear.at):0;
  if(!existing){if(incoming)store(e,player,card,0,incoming);return;}
  // The lower-level base becomes its invested number of plain spare copies.
  const replaces=level>existing.level;
  const displaced=replaces?cardWear(e,player,card,'card',existing.copies):incoming;
  if(replaces){
    stopBase(e,player,card);
    store(e,player,card,0,incoming);
  }
  if(displaced){
    const count=cardInvestment(replaces?existing.level:level);
    for(let i=0;i<count;i++)store(e,player,card,existing.copies+i,displaced/count);
  }
}
export function restingWear(e,wear) {
  return wear ? recover(e,wear.debt,wear.at) : 0;
}
export function spareWear(e,player,card,first,end) {
  return e.all('SELECT debt,at FROM mine_wear WHERE player=? AND card=? AND slot>=? AND slot<?',player,card,first,end)
    .reduce((sum,row)=>sum+restingWear(e,row),0);
}
export function returnMergeWear(e,player,card,copies,count,debt){
  for(let i=0;i<count;i++)store(e,player,card,copies+i,debt/count);
}
export function enhanceMineCard(e,player,card,item,cost,materialWear=0){
  const row=active(e,player,card);
  const debt=Math.min(fatigueCapacity(item.level+1),cardWear(e,player,card,'card',item.copies)+spareWear(e,player,card,item.copies-cost,item.copies)+materialWear);
  if(row){
    prepareShift(e,row,e.now());
    const level=item.level+1,chance=restedChance(rateWeight(e.catalogStore.card(card).rarity,level));
    startCreditSegment(e,row,e.now(),level,debt,earned(e,row,e.now()).available,chance);
  }else if(debt)store(e,player,card,0,debt);
}
