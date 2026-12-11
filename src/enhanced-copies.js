import { fail } from './engine.js';
import { cardInvestment, enhancementMaterial, MAX_CARD_LEVEL, MIN_TITLE_UPGRADE_CARDS } from '../public/card-values.js';
import { cardWear, spareWear, restingWear, fatigueCapacity, mineCondition, returnMergeWear, settleRemovedMineCopy, settleRemovedMineSpares, upgradeMineShift } from './credit-mine.js';
import { spareMineCopy } from '../public/mine-copies.js';

export function installEnhancedCopies(e) {
  e.run('CREATE TABLE IF NOT EXISTS enhanced_copies(player TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, level INTEGER NOT NULL, spent INTEGER NOT NULL, artwork TEXT, showcase_position INTEGER, PRIMARY KEY(player,card,id))');
  if (!e.all('PRAGMA table_info(enhanced_copies)').some(c => c.name === 'showcase_position'))
    e.run('ALTER TABLE enhanced_copies ADD COLUMN showcase_position INTEGER');
  e.run('CREATE TRIGGER IF NOT EXISTS enhanced_copies_removed AFTER DELETE ON inventory BEGIN DELETE FROM enhanced_copies WHERE player=OLD.player AND card=OLD.card; END');
  e.run('CREATE TRIGGER IF NOT EXISTS enhanced_copies_renamed AFTER UPDATE OF player,card ON inventory BEGIN UPDATE enhanced_copies SET player=NEW.player,card=NEW.card WHERE player=OLD.player AND card=OLD.card; END');
}

export function showcaseRows(e, player) {
  return e.all(`SELECT s.card,NULL AS copy,s.position AS position,v.image AS portrait,i.level,i.copies,i.protected,COALESCE(i.for_trade,0) AS for_trade
    FROM profile_showcase s JOIN inventory i ON i.player=s.player AND i.card=s.card
    LEFT JOIN portrait_choice v ON v.player=s.player AND v.card=s.card
    WHERE s.player=? AND i.copies>0
    UNION ALL
    SELECT c.card,c.id,c.showcase_position,json_extract(c.artwork,'$.selected'),c.level,i.copies,i.protected,COALESCE(i.for_trade,0)
    FROM enhanced_copies c JOIN inventory i ON i.player=c.player AND i.card=c.card
    WHERE c.player=? AND c.showcase_position IS NOT NULL AND i.copies>0
    ORDER BY position`, player, player).map(({ position, copy, ...row }) => copy ? { ...row, copy } : row);
}

export function withEnhancedCopies(e, player, items) {
  if (!items.length) return items;
  const byCard = new Map(items.map(i => [i.card, i]));
  for (const {card,id,level,artwork} of e.all('SELECT card,id,level,artwork FROM enhanced_copies WHERE player=? ORDER BY rowid', player)) {
    const item = byCard.get(card);
    if (!item) continue;
    const data = JSON.parse(artwork || '{}');
    const copy = {id, level};
    if (data.images?.length) copy.unlockedImages = data.images.length;
    if (data.selected) copy.portrait = data.selected;
    const status = mineCondition(restingWear(e, data.wear), level).status;
    if (status) copy.mineStatus = status;
    (item.enhancedCopies ||= []).push(copy);
  }
  return items;
}

export function findEnhancedCopy(e, player, card, id) {
  const copy = e.one('SELECT * FROM enhanced_copies WHERE player=? AND card=? AND id=?', player,card,id);
  if (!copy) fail('This copy is no longer in your collection. Refresh and choose again.', 409);
  return copy;
}

export function saveEnhancedCopy(e, player, card, level, artwork, spent = 0) {
  const id = 'copy:' + crypto.randomUUID();
  e.run('INSERT INTO enhanced_copies(player,card,id,level,spent,artwork) VALUES(?,?,?,?,?,?)',player,card,id,level,spent,artwork);
  return id;
}

export function takeEnhancementMaterial(e,player,item,b,level,baseCost=0) {
  const card=item.card;
  let donor=null;
  if(b.material!==undefined){
    if(item.protected)fail('Unprotect this card before merging enhanced copies.',409);
    if(b.material?.id===b.copy)fail('Choose a separate material copy.');
    donor=findEnhancedCopy(e,player,card,b.material?.id ?? '');
    if(donor.level!==b.material.level)fail('The material copy changed. Refresh and review again.',409);
  }
  const {cost,loose,surplus}=enhancementMaterial(level,donor?.level);
  const used=loose+baseCost;
  if(item.copies-1<used)fail(b.copy?`You need ${used} spare copies for this upgrade.`:
    `You need ${used} extra copies to reach level ${level+1}.`,409);
  const debt=donor?cardWear(e,player,card,donor.id):0;
  const surplusWear=surplus?debt*surplus/cardInvestment(donor.level):0;
  if(donor){
    settleRemovedMineCopy(e,player,card,donor.id);
    e.run('DELETE FROM enhanced_copies WHERE player=? AND card=? AND id=?',player,card,donor.id);
  }
  return {cost,used,surplus,surplusWear,materialWear:debt-surplusWear};
}

export function enhanceSpare(e, player, item, b) {
  const card = item.card;
  const fresh = b.copy === 'new';
  const copy = fresh ? null : findEnhancedCopy(e,player,card,b.copy);
  const level = copy?.level ?? 1;
  if (fresh && (item.level !== MAX_CARD_LEVEL || e.one('SELECT 1 FROM enhanced_copies WHERE player=? AND card=? AND level<?',player,card,MAX_CARD_LEVEL)))
    fail('Finish enhancing your current copy first.',409);
  if (level !== b.expectedLevel || level >= MAX_CARD_LEVEL) fail('This copy changed. Refresh and review again.',409);
  const {cost,used,surplus,surplusWear,materialWear}=takeEnhancementMaterial(e,player,item,b,level,Number(fresh));
  const next = level + 1;
  const data = JSON.parse(copy?.artwork || '{}');
  const source=fresh?spareMineCopy(item.copies-1):copy.id;
  const debt = Math.min(fatigueCapacity(next),cardWear(e,player,card,source)+
    spareWear(e,player,card,item.copies-used,item.copies-Number(fresh))+materialWear);
  data.wear = debt ? {debt,at:e.now()} : undefined;
  data.images ||= [];
  const spent = (copy?.spent || 0) + cost;
  const id = fresh ? saveEnhancedCopy(e,player,card,next,null,spent) : copy.id;
  if(upgradeMineShift(e,player,card,source,id,next,debt))delete data.wear;
  if(used)settleRemovedMineSpares(e,player,card,item.copies-used);
  const artwork = JSON.stringify(data);
  e.run('UPDATE enhanced_copies SET level=?,spent=?,artwork=? WHERE player=? AND card=? AND id=?',next,spent,artwork,player,card,id);
  e.run('UPDATE inventory SET copies=copies-? WHERE player=? AND card=?',used-surplus,player,card);
  returnMergeWear(e,player,card,item.copies-used,surplus,surplusWear);
  const title = next === MAX_CARD_LEVEL && spent >= MIN_TITLE_UPGRADE_CARDS && e.cardTitles.award(player,card);
  return {copy:id,level:next,message:next === MAX_CARD_LEVEL ? 'Copy enhanced to MAX.' + (title ? ' Title Unlocked: ' + title + '.' : '') : 'Copy enhanced to level ' + next + '.'};
}
