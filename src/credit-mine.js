import {fail,text,randomInt} from './engine.js';
import {cardInvestment} from '../public/card-values.js';
import {mineCopyAt,mineCopyConditions,mineCopyGroups,spareMineCopy,spareMineSlot} from '../public/mine-copies.js';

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
const active=(e,player,card,copy='card')=>e.one('SELECT * FROM mine_shifts WHERE player=? AND card=? AND copy=? AND ends=? AND retired=0',player,card,copy,OPEN);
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
      e.run('UPDATE mine_shifts SET tail=? WHERE player=? AND card=? AND copy=?',JSON.stringify(tail),row.player,row.card,row.copy);
    }
    hits+=tail.hits;
  }
  return {hits,available:row.bank+(hits-row.claimed)*row.prize};
}
function startLegacySegment(e,row,at,level,debt,bank,prize){
  Object.assign(row,{level,debt,segment:at,bank,prize,roll_ms:STEP,tail:null,claimed:0});
  row.hits=row.ends<=at?'[]':legacyDrawRamp(e,row);
  e.run('UPDATE mine_shifts SET segment=?,level=?,debt=?,bank=?,prize=?,hits=?,roll_ms=?,tail=NULL,claimed=0 WHERE player=? AND card=? AND copy=?',
    at,level,debt,bank,prize,row.hits,STEP,row.player,row.card,row.copy);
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
    e.run('UPDATE mine_shifts SET tail=? WHERE player=? AND card=? AND copy=?',row.tail,row.player,row.card,row.copy);
  }
  return {hits:cursor.hits,available:row.bank+(cursor.hits-row.claimed)*CREDITS_PER_FIND};
}
function startCreditSegment(e,row,at,level,debt,bank,chance){
  Object.assign(row,{level,debt,segment:at,bank,prize:CREDITS_PER_FIND,rested_chance:chance,hits:'[]',tail:null,claimed:0});
  e.run("UPDATE mine_shifts SET segment=?,level=?,debt=?,bank=?,prize=?,rested_chance=?,hits='[]',tail=NULL,claimed=0 WHERE player=? AND card=? AND copy=?",
    at,level,debt,bank,CREDITS_PER_FIND,chance,row.player,row.card,row.copy);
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
    player TEXT NOT NULL,card TEXT NOT NULL,copy TEXT NOT NULL DEFAULT 'card',start INTEGER NOT NULL,ends INTEGER NOT NULL,
    level INTEGER NOT NULL,prize INTEGER NOT NULL,hits TEXT NOT NULL,claimed INTEGER NOT NULL DEFAULT 0,
    retired INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player,card,copy))`);
  e.run('CREATE TABLE IF NOT EXISTS mine_wear(player TEXT NOT NULL,card TEXT NOT NULL,slot INTEGER NOT NULL,debt REAL NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(player,card,slot))');
  const schema=e.all('PRAGMA table_info(mine_shifts)');
  const cols=new Set(schema.map(c=>c.name));
  if(!cols.has('copy'))e.run("ALTER TABLE mine_shifts ADD COLUMN copy TEXT NOT NULL DEFAULT 'card'");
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
  if(!schema.some(column=>column.name==='copy' && column.pk))e.tx(()=>{
    e.run('DROP TRIGGER IF EXISTS mine_base_removed');
    e.run('DROP TRIGGER IF EXISTS mine_base_replaced');
    e.run('DROP TRIGGER IF EXISTS mine_spares_stopped');
    e.run('DROP TRIGGER IF EXISTS mine_enhanced_removed');
    e.run(`CREATE TABLE mine_shifts_by_copy (
      player TEXT NOT NULL, card TEXT NOT NULL, copy TEXT NOT NULL DEFAULT 'card', start INTEGER NOT NULL,
      ends INTEGER NOT NULL, level INTEGER NOT NULL, prize INTEGER NOT NULL, hits TEXT NOT NULL,
      claimed INTEGER NOT NULL DEFAULT 0, retired INTEGER NOT NULL DEFAULT 0, tail TEXT, rested_chance REAL,
      roll_ms INTEGER NOT NULL DEFAULT 300000, segment INTEGER NOT NULL DEFAULT 0,
      debt REAL NOT NULL DEFAULT 0, bank INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(player,card,copy))`);
    const columns='player,card,copy,start,ends,level,prize,hits,claimed,retired,tail,rested_chance,roll_ms,segment,debt,bank';
    e.run(`INSERT INTO mine_shifts_by_copy (${columns}) SELECT ${columns} FROM mine_shifts`);
    e.run('DROP TABLE mine_shifts');
    e.run('ALTER TABLE mine_shifts_by_copy RENAME TO mine_shifts');
  });
  e.run('CREATE INDEX IF NOT EXISTS mine_current_shifts ON mine_shifts(player,card,copy) WHERE retired=0');
  const stop=`UPDATE mine_shifts SET ends=max(start,CAST(unixepoch('subsec')*1000 AS INTEGER))
    WHERE player=OLD.player AND card=OLD.card AND retired=0 AND ends=${OPEN}`;
  e.run(`CREATE TRIGGER IF NOT EXISTS mine_base_removed AFTER DELETE ON inventory BEGIN ${stop}; END`);
  e.run(`CREATE TRIGGER IF NOT EXISTS mine_base_replaced AFTER UPDATE OF level ON inventory
    WHEN NEW.level<OLD.level BEGIN ${stop} AND copy='card' AND level=OLD.level; END`);
  e.run(`CREATE TRIGGER IF NOT EXISTS mine_spares_stopped AFTER UPDATE OF copies ON inventory
    WHEN NEW.copies<OLD.copies BEGIN ${stop} AND copy GLOB 'extra:*' AND CAST(substr(copy,7) AS INTEGER)>=NEW.copies; END`);
  e.run(`CREATE TRIGGER IF NOT EXISTS mine_enhanced_removed AFTER DELETE ON enhanced_copies BEGIN ${stop} AND copy=OLD.id; END`);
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
  const shifts=rows.map(row=>({card:row.card,copy:row.copy,start:row.start,level:row.level,working:row.ends===OPEN,prize:CREDITS_PER_FIND,restedChancePercent:100*row.rested_chance,
    rolls:rollsWorked(row,now,e.mineSecondsSince),
    nextRollChance:row.ends===OPEN?nextRollChance(row,now):null,
    available:earned(e,row,now).available,...shiftCondition(debtAt(row,now),row.level,row.start)}));
  const resting=restingMineRows(e,player,now,true).map(r=>{
      const debt=recover(e,r.debt,r.at,now);
      return {card:r.card,copy:r.copy,...shiftCondition(debt,r.level,r.start),readyAt:now+debt*REST_PER_FATIGUE};
    }).filter(r=>r.debt>0);
  return {now,slots:slotsFor(e,player),shifts,resting,rules:{
    perCopy:true,creditsPerFind:CREDITS_PER_FIND,agRestedPercent:100*AG_CHANCE,residualPercent:100*RESIDUAL_SHARE
  }};
}
function restingMineRows(e,player,now,perCopy){
  const copy = "CASE WHEN w.slot=0 THEN 'card' ELSE 'extra:'||w.slot END";
  const rows=e.all(`SELECT w.card,${copy} AS copy,w.debt,w.at,CASE WHEN w.slot=0 THEN i.level ELSE 1 END AS level,coalesce(s.start,w.at) AS start
    FROM mine_wear w JOIN inventory i ON i.player=w.player AND i.card=w.card
    LEFT JOIN mine_shifts s ON s.player=w.player AND s.card=w.card AND s.copy=${copy} AND s.ends=w.at
    WHERE w.player=? AND w.slot<i.copies AND w.at+w.debt*?>?`+(perCopy?'':' AND w.slot=0'),player,REST_PER_FATIGUE,now);
  if(!perCopy)return rows;
  return rows.concat(e.all(`SELECT c.card,c.id AS copy,c.level, c.artwork->>'$.wear.debt' AS debt,
    c.artwork->>'$.wear.at' AS at, coalesce(s.start,c.artwork->>'$.wear.at') AS start
    FROM enhanced_copies c LEFT JOIN mine_shifts s ON s.player=c.player AND s.card=c.card AND s.copy=c.id AND s.ends=c.artwork->>'$.wear.at'
    WHERE c.player=? AND (c.artwork->>'$.wear.at')+(c.artwork->>'$.wear.debt')*?>?`,player,REST_PER_FATIGUE,now));
}
export function addCollectionMineStatus(e,player,items,perCopy=false){
  if(!items.length)return;
  const now=e.now(), visible=new Map(items.map(item=>[item.card,item]));
  const rows=restingMineRows(e,player,now,perCopy).concat(e.all(
    'SELECT card,copy,debt,segment,ends,level,NULL AS at,start FROM mine_shifts WHERE player=? AND retired=0 AND ends=?'+(perCopy?'':" AND copy='card'"),player,OPEN));
  for(const row of rows){
    const item=visible.get(row.card);
    if(!item)continue;
    const working=row.at===null;
    const debt=working?debtAt(row,now):recover(e,row.debt,row.at,now);
    const status=shiftCondition(debt,row.level,row.start).status;
    if(row.copy==='card') { if(status)item.mineStatus=status; }
    else if(row.copy.startsWith('copy:')) {
      const copy=item.enhancedCopies?.find(copy=>copy.id===row.copy);
      if(copy)copy.mineStatus=status || undefined;
    } else if(status)(item.spareMineStatus ||= {})[row.copy]=status;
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
  if(recall&&restoreWear&&row.ends===OPEN)storeCopyWear(e,row.player,row.card,row.copy,debtAt(row,now),now);
  if(available||recall){
    e.run('UPDATE mine_shifts SET ends=?,claimed=?,bank=0,retired=? WHERE player=? AND card=? AND copy=?',
      recall?Math.min(row.ends,Math.max(row.start,now)):OPEN,hits,Number(recall),row.player,row.card,row.copy);
  }
  return available;
}
function storeCopyWear(e,player,card,copy,debt,at=e.now()){
  if(copy.startsWith('copy:')){
    e.run(`UPDATE enhanced_copies SET artwork=json_patch(coalesce(artwork,'{"images":[]}'),?) WHERE player=? AND card=? AND id=?`,
      JSON.stringify({wear:debt>0?{debt,at}:null}),player,card,copy);
  }else store(e,player,card,spareMineSlot(copy),debt,at);
}
export function changeMine(e,player,b){
  e.assertAccountUnlocked(player);
  const now=e.now();
  if (b.op === 'auto-assign') {
    const crew = mineView(e, player);
    const free = crew.slots - crew.shifts.length;
    if (free <= 0) fail('Your mining slots are full.', 409);
    const conditions = mineCopyConditions(crew);
    const stock = e.all('SELECT card,level,copies FROM inventory WHERE player=? AND copies>0', player);
    const byCard = new Map(stock.map(item=>[item.card,item]));
    for(const {card,id,level} of e.all('SELECT card,id,level FROM enhanced_copies WHERE player=? ORDER BY rowid',player)){
      const item=byCard.get(card);
      if(item)(item.enhancedCopies ||= []).push({id,level});
    }
    const cards = new Map(e.catalogStore.cards(stock.map(i => i.card)).map(c => [c.id, c]));
    const ranked = stock.flatMap(item => {
      const rarity = cards.get(item.card)?.rarity;
      if (!Object.hasOwn(finds, rarity)) return [];
      return mineCopyGroups(item,conditions.get(item.card)).map(group=>({
        ...group,yield:expectedYield(rarity,group.level,group.debt),
      }));
    }).sort((a,b) => b.yield - a.yield || a.card.localeCompare(b.card) || a.position-b.position);
    if (!ranked.length) fail('No available cards to assign.');
    let filled=0;
    for (const group of ranked) {
      for(let offset=0;offset<group.count && filled<free;offset++,filled++) {
        const {card,copy}=mineCopyAt(group,offset);
        changeMine(e,player,{op:'assign',card,copy});
      }
      if(filled===free)break;
    }
    return {message: filled + ' mining slots filled.'};
  }
  if(b.op==='collect-all'||b.op==='recall-all'){
    const shifts=e.all('SELECT * FROM mine_shifts WHERE player=? AND retired=0',player);
    let credits=0;
    for(const shift of shifts)credits+=settleShift(e,shift,now,b.op==='recall-all'||shift.ends!==OPEN);
    if(credits)e.wallet(player,credits,'Credit Mine',true);
    return {credits,message:credits.toLocaleString()+' credits collected.'};
  }
  const card=text(b.card,100),copy=b.copy===undefined?'card':text(b.copy,100);
  const row=e.one('SELECT * FROM mine_shifts WHERE player=? AND card=? AND copy=?',player,card,copy);
  if(b.op==='assign'){
    if(row&&!row.retired)fail('This card is already assigned or has a completed shift to collect.',409);
    if(e.one('SELECT count(*) AS n FROM mine_shifts WHERE player=? AND retired=0',player).n>=slotsFor(e,player))fail('Your mining slots are full.',409);
    const stock=e.one('SELECT level,copies FROM inventory WHERE player=? AND card=? AND copies>0',player,card);
    const rarity=e.catalogStore.card(card)?.rarity;
    if(!stock||!Object.hasOwn(finds,rarity))fail('Choose an owned card from your collection.');
    const enhanced=copy.startsWith('copy:')?e.one('SELECT level,artwork FROM enhanced_copies WHERE player=? AND card=? AND id=?',player,card,copy):null;
    const slot=spareMineSlot(copy);
    if(copy!=='card' && !(slot && slot<stock.copies) && !enhanced)fail('Choose an owned copy from your collection.',409);
    const level=enhanced?.level ?? (slot?1:stock.level);
    const debt=Math.min(fatigueCapacity(level),copyRestingWear(e,player,card,copy,enhanced));
    const chance=restedChance(rateWeight(rarity,level));
    // Start also guards stale collect/recall requests when a copy becomes the base.
    const latest=e.one('SELECT max(start) AS start FROM mine_shifts WHERE player=? AND card=?',player,card).start;
    const start=Math.max(now,(latest??-1)+1);
    e.run("INSERT OR REPLACE INTO mine_shifts(player,card,copy,start,ends,level,prize,hits,segment,debt,roll_ms,rested_chance) VALUES(?,?,?,?,?,?,?,'[]',?,?,?,?)",player,card,copy,start,OPEN,level,CREDITS_PER_FIND,start,debt,STEP,chance);
    if(debt)storeCopyWear(e,player,card,copy,0,now);
    return {message:'Card assigned to the mine.'};
  }
  if(!['collect','recall'].includes(b.op))fail('Unknown mining action.');
  if(!row||row.retired||b.start!==row.start)fail('This shift has already changed.',409);
  const recall=b.op==='recall'||row.ends!==OPEN;
  const available=settleShift(e,row,now,recall);
  if(available)e.wallet(player,available,'Credit Mine',true);
  return {credits:available,message:recall?'Shift ended · '+available+' credits collected.':available+' credits collected.'};
}
function expectedYield(rarity,level,debt){
  // Sum each second's chance, including the residual chance at full fatigue.
  const ticks=12*HOUR/STEP,capacity=fatigueCapacity(level),wearPerRoll=STEP/WORK_PER_FATIGUE;
  const declining=Math.max(0,Math.min(ticks,Math.ceil((capacity-debt)/wearPerRoll)));
  const meanDebt=debt+(declining-1)*wearPerRoll/2;
  const effectiveRolls=declining*(1-(1-RESIDUAL_SHARE)*meanDebt/capacity)+(ticks-declining)*RESIDUAL_SHARE;
  return restedChance(rateWeight(rarity,level))*effectiveRolls;
}
function copyRestingWear(e,player,card,copy,enhanced){
  if(copy.startsWith('copy:')){
    enhanced??=e.one('SELECT artwork FROM enhanced_copies WHERE player=? AND card=? AND id=?',player,card,copy);
    return restingWear(e,JSON.parse(enhanced?.artwork||'{}').wear);
  }
  return stored(e,player,card,spareMineSlot(copy));
}
export function cardWear(e,player,card,variant,copies){
  const copy=variant==='extra'?spareMineCopy(copies-1):variant;
  const row=active(e,player,card,copy);
  return row?debtAt(row,e.now()):copyRestingWear(e,player,card,copy);
}
function stopBase(e,player,card){
  e.run("UPDATE mine_shifts SET ends=max(start,?) WHERE player=? AND card=? AND copy='card' AND ends=? AND retired=0",e.now(),player,card,OPEN);
}
function settleRemoved(e,player,rows){
  if(!rows.length)return;
  const now=e.now();
  // The outgoing card's wear is already in escrow or is discarded with the card.
  const credits=rows.reduce((total,row)=>total+settleShift(e,row,Math.max(now,row.start),true,{restoreWear:false}),0);
  if(credits)e.wallet(player,credits,'Credit Mine',true);
}
export function settleRemovedMineCards(e,player,cards,sparesOnly=false){
  settleRemoved(e,player,e.all(`SELECT * FROM mine_shifts WHERE player=? AND retired=0
    AND card IN (SELECT value FROM json_each(?))`+(sparesOnly?" AND copy GLOB 'extra:*'":''),player,JSON.stringify(cards)));
}
export function settleRemovedMineCopy(e,player,card,copy){
  settleRemoved(e,player,e.all('SELECT * FROM mine_shifts WHERE player=? AND card=? AND copy=? AND retired=0',player,card,copy));
}
export function settleRemovedMineSpares(e,player,card,first){
  settleRemoved(e,player,e.all(`SELECT * FROM mine_shifts WHERE player=? AND card=? AND retired=0
    AND copy GLOB 'extra:*' AND CAST(substr(copy,7) AS INTEGER)>=?`,player,card,first));
}
export function promoteMineCopy(e,player,card,copy,debt){
  if(active(e,player,card,copy)){
    // The outgoing base has settled. Keep the promoted copy's original shift and rolls.
    e.run("DELETE FROM mine_shifts WHERE player=? AND card=? AND copy='card' AND retired=1",player,card);
    e.run("UPDATE mine_shifts SET copy='card' WHERE player=? AND card=? AND copy=?",player,card,copy);
    debt=0;
  }
  store(e,player,card,0,debt);
}
export function takeMineBase(e,player,card,copies){
  settleRemovedMineCopy(e,player,card,'card');
  if(copies>1)promoteMineCopy(e,player,card,spareMineCopy(copies-1),stored(e,player,card,copies-1));
  else store(e,player,card,0,0);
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
  if(first>=end)return 0;
  const resting=e.all('SELECT debt,at FROM mine_wear WHERE player=? AND card=? AND slot>=? AND slot<?',player,card,first,end)
    .reduce((sum,row)=>sum+restingWear(e,row),0);
  const working=e.all(`SELECT * FROM mine_shifts WHERE player=? AND card=? AND retired=0 AND ends=?
    AND copy GLOB 'extra:*' AND CAST(substr(copy,7) AS INTEGER)>=? AND CAST(substr(copy,7) AS INTEGER)<?`,player,card,OPEN,first,end);
  return working.reduce((sum,row)=>sum+debtAt(row,e.now()),resting);
}
export function returnMergeWear(e,player,card,copies,count,debt){
  for(let i=0;i<count;i++)store(e,player,card,copies+i,debt/count);
}
export function upgradeMineShift(e,player,card,copy,nextCopy,level,debt){
  const row=active(e,player,card,copy);
  if(!row)return false;
  const now=Math.max(e.now(),row.start);
  prepareShift(e,row,now);
  const chance=restedChance(rateWeight(e.catalogStore.card(card).rarity,level));
  startCreditSegment(e,row,now,level,debt,earned(e,row,now).available,chance);
  if(copy!==nextCopy)e.run('UPDATE mine_shifts SET copy=? WHERE player=? AND card=? AND copy=?',nextCopy,player,card,copy);
  return true;
}
export function enhanceMineCard(e,player,card,item,cost,materialWear=0){
  const next=item.level+1,first=item.copies-cost;
  const debt=Math.min(fatigueCapacity(next),cardWear(e,player,card,'card',item.copies)+spareWear(e,player,card,first,item.copies)+materialWear);
  if(cost)settleRemovedMineSpares(e,player,card,first);
  if(!upgradeMineShift(e,player,card,'card','card',next,debt) && debt)store(e,player,card,0,debt);
}
