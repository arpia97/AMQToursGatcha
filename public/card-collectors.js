import { rarityClass } from "./card-display.js";
export const collectionLabel = counts => counts ? `Collection (${counts.owned}/${counts.wanted})` : "Collection";

export function collectorsButton(card, e) {
  const counts = card.collectors;
  return `<button type="button" class="text-button collector-button" data-collector-card="${e(card.id)}" data-action="card-collectors" data-id="${e(card.id)}" ${counts ? `title="Owned by ${counts.owned} · Wishlisted by ${counts.wanted}" aria-label="Collection: ${counts.owned} owned, ${counts.wanted} wishlisted"` : ""}>${collectionLabel(counts)}</button>`;
}
export function collectorsPanel(data,options) {
  const {escape:e,cardBy}=options;
  const card=cardBy(data.card),rarity=data.rarity||card.rarity||"Pending";
  const heading=`${e(card.name)} <span class="grade-badge grade-${rarityClass(rarity)} collector-rarity">${e(rarity)}</span>`;
  return collectionPeoplePanel(data,{...options,kind:'card',heading,identity:`data-id="${e(data.card)}"`,action:'card-collectors'});
}

export function collectionPeoplePanel(data,{escape:e,number:n,avatarHTML,profileURL,signedIn=false,kind,heading,identity,action}){
  const attrs=`${identity} data-friends="${data.friendsOnly?'1':'0'}"`;
  const tabs=['owned','wanted'].map(view=>
    `<button type="button" class="tab ${view===data.view?'active':''}" data-action="${action}" ${attrs} data-view="${view}" aria-pressed="${view===data.view}">${view==='owned'?'Owned By':'Wanted By'} · ${n(data.counts[view])}</button>`).join('');
  const people=data.rows.map(p=>
    `<a href="${profileURL(p.id)}" data-close-dialog>${avatarHTML(p)}<span>${e(p.name)}</span></a>`).join('');
  const empty=data.view==='owned'?`No collectors own this ${kind} yet.`:`No one has wishlisted this ${kind} yet.`;
  const page=(number,label,disabled)=>`<button type="button" class="button secondary" data-action="${action}" ${attrs} data-view="${data.view}" data-page="${number}" ${disabled?'disabled':''}>${label}</button>`;
  return `<section class="card-collectors"><h2>${heading}</h2>
    <nav class="tabs" aria-label="${kind==='song'?'Song':'Card'} Collectors">${tabs}</nav>
    <label class="check-label"><input id="collector-friends-only" type="checkbox" ${identity} data-filter-action="${action}" data-view="${data.view}" ${data.friendsOnly?'checked':''} ${signedIn?'':'disabled'}> Friends Only</label>
    <div class="collector-people">${people||`<p class="notice">${empty}</p>`}</div>
    <div class="toolbar">${page(data.page-1,'← Previous',data.page<=1)}<span>Page ${data.page}</span>${page(data.page+1,'Next →',!data.hasMore)}</div></section>`;
}
