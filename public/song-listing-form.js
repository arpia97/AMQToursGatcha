export function songListingRequest(song,venue,fields,unprotect=false){
  const body={song,...(unprotect?{unprotect:true}:{})};
  if(venue==='trade')return {action:'trade-list',body};
  Object.assign(body,{venue,price:Number(fields.get('price'))});
  if(venue==='auction'){
    const buyout=fields.get('buyout');
    Object.assign(body,{hours:Number(fields.get('hours')),buyout:buyout?Number(buyout):null});
  }
  return {action:'list-card',body};
}

export function songListingForm(song,venue,e,unprotect=false){
  const options=[['shop','Marketplace'],['trade','Trade'],['auction','Auction']];
  const tab=(id,label)=>`<button type="button" class="tab ${venue===id?'active':''}" data-action="songbook-list" ${unprotect?'data-unprotect="1"':''} data-venue="${id}" data-id="${song.id}" data-title="${e(song.title)}" data-artist="${e(song.artist)}" aria-pressed="${venue===id}">${label}</button>`;
  const auction=venue==='auction',trade=venue==='trade';
  const fields=trade?'<p class="form-hint">Review incoming offers of songs, cards and optional credits. You choose which offer to accept.</p>':
    `<label>${auction?'Opening bid':'Price in credits'}<input type="number" name="price" min="1" max="1000000" value="500" required></label>
    ${auction?'<div class="auction-fields"><label>Duration (hours)<input type="number" name="hours" min="1" max="168" value="72" required></label><label>Buyout (optional)<input type="number" name="buyout" min="1" max="1000000"></label></div>':''}`;
  return `<section class="listing-panel song-listing-panel"><header class="listing-heading"><h2>List song</h2><p><strong>${e(song.title)}</strong> · ${e(song.artist)}</p></header>
    <div class="tabs listing-venues" role="group" aria-label="Listing type">${options.map(([id,label])=>tab(id,label)).join('')}</div>
    <div class="listing-content"><form class="stack" data-song-listing-form>${fields}${unprotect?'<p class="form-hint">Confirming this listing will remove protection from this song.</p>':''}<div class="form-error" role="alert"></div>
    <button class="button mint" type="submit">${trade?'List for trade':auction?'Start auction':'List at fixed price'}</button></form></div></section>`;
}
