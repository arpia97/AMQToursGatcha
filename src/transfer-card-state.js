import {findEnhancedCopy} from './enhanced-copies.js';
import {cardArtwork} from './card-gallery.js';
import {cardWear} from './credit-mine.js';

// A single escrow snapshot travels through listing, settlement and cancellation.
export function transferCardState(e,player,card,variant,copies){
  if (typeof variant === 'string' && variant.startsWith('copy:')) {
    const copy = findEnhancedCopy(e,player,card,variant);
    const debt=cardWear(e,player,card,variant);
    return JSON.stringify({...JSON.parse(copy.artwork || '{"images":[]}'),
      wear:debt?{debt,at:e.now()}:undefined,separate:true,upgrader:player,spent:copy.spent});
  }
  let art=cardArtwork(e,player,card,variant);
  if(variant==='card' && e.one('SELECT 1 FROM enhanced_copies WHERE player=? AND card=? LIMIT 1',player,card))
    art=JSON.stringify({...JSON.parse(art || '{"images":[]}'),separate:true,upgrader:player,spent:e.cardTitles.upgradeSpent(player,card)});
  if(copies==null)copies=e.one('SELECT copies FROM inventory WHERE player=? AND card=?',player,card)?.copies;
  if(!copies)return art;
  const debt=cardWear(e,player,card,variant,copies);
  if(!debt)return art;
  return JSON.stringify({...(art?JSON.parse(art):{images:[]}),wear:{debt,at:e.now()}});
}
