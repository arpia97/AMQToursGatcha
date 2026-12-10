import {expectedYield} from './mine-yield.js';
import { pagination } from './pagination.js';
import {MAX_CARD_LEVEL} from './card-values.js';
import {cardComparator,rarityOrder} from './card-display.js';
import {cardMatcher} from './search.js';
import {mineCopyAt,mineCopyConditions,mineCopyDisplay,mineCopyGroups} from './mine-copies.js';
if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)document.querySelector('[data-mine-root]')?.dispatchEvent(new Event('mine-resume'));
});
const percent=new Intl.NumberFormat('en-US',{maximumFractionDigits:4,style:'unit',unit:'percent'});
function duration(ms){
  const minutes=Math.floor(Math.max(0,ms)/60000);
  return minutes>=60?Math.floor(minutes/60)+'h '+minutes%60+'m':minutes+'m';
}

export async function mountCreditMine({root,state,demo,api,execute,escape:e,cardBy,image,cardHTML,modal}){
  root.className='credit-mine';
  root.innerHTML=`<header class="mine-hero"><div><h1>Credit Mine</h1>
    <p>Purge your capitalist enemies and sentence them to revolutionary labor in the coal mines as a sign of absolute devotion to the Supreme Leader.</p></div><img class="mine-aoji" src="aoji-miner.webp" width="420" height="404" alt=""></header><section class="mine-crew"></section>`;
  const body=root.querySelector('.mine-crew');
  if(demo||!state.me){
    body.innerHTML=demo?'Open the Gacha site to work a shift.':'<button class="button" data-action="account">Sign in</button>';
    return;
  }
  let timer,sequence=0;
  root.addEventListener('mine-resume',load);
  async function load(){
    clearTimeout(timer);
    const request=++sequence;
    try{
      const data=await api('credit-mine?rates=single-credit');
      if(!root.isConnected||request!==sequence)return;
      const rules=data.rules;
      if(!rules)throw new Error('Mining rates are updating. Retry to see your current odds.');
      const workers=data.shifts.length;
      const available=data.shifts.reduce((total,shift)=>total+shift.available,0);
      const conditions=mineCopyConditions(data);
      function worker(s){
        const c=cardBy(s.card),stock=state.inventory.find(i=>i.card===s.card);
        const copy=s.copy??'card',display=mineCopyDisplay(stock,copy);
        const label=display.owned>1?` · Copy ${display.position} of ${display.owned}`:'';
        const badge=s.working?s.status:'Shift complete';
        return `<article class="mine-worker" data-mood="${s.working?e(s.status):'Off duty'}"><div class="mine-portrait">${image({...c,image:display.portrait||c.image})}
          ${badge?`<strong class="mine-status">${e(badge)}</strong>`:''}</div>
          <div class="mine-worker-info"><h3>${e(c.name)}</h3><small>${e(c.rarity||'')} · Lv. ${s.level>=MAX_CARD_LEVEL?'Max':s.level}${label}</small>
          ${s.working?`<div class="mine-eff"><span>Efficiency</span><b>${s.efficiency}%</b></div><progress class="mine-meter" aria-label="Mining efficiency" max="100" value="${s.efficiency}"></progress><div class="mine-rates"><span>Chance / sec <b>${percent.format(s.nextRollChance)}</b></span><span>Credits per find <b>${rules.creditsPerFind}</b></span></div><small>${duration(data.now-s.start)} worked · ${Number(s.rolls || 0).toLocaleString()} rolls</small>`:'<p>Ready to collect</p>'}
          <strong>✦ ${s.available.toLocaleString()} credits</strong></div>
          <div class="mine-actions"><button class="button" data-op="collect" data-card="${e(s.card)}" data-copy="${e(copy)}" ${s.working&&!s.available?'disabled':''}>Collect</button>
          ${s.working?`<button class="text-button" data-card="${e(s.card)}" data-copy="${e(copy)}" data-op="recall" title="Collect this card’s credits and return it to your inventory">Recall</button>`:''}</div></article>`;
      }
      body.innerHTML=`<header class="mine-roster"><h2>Mining crew <small>${workers} / ${data.slots}</small></h2>
        <div class="mine-roster-actions"><button class="button secondary" data-op="collect-all" ${available?'':'disabled'}>Collect All${available?' · ✦ '+available.toLocaleString():''}</button>
        <button class="button secondary" data-op="recall-all" ${workers?'':'disabled'}>Recall All</button>
        <button class="button secondary" data-op="auto-assign" title="Fill empty slots by expected credits over the next 12 hours" ${workers>=data.slots?'disabled':''}>Auto-assign</button>
        <button class="button" data-op="pick" ${workers>=data.slots?'disabled':''}>Assign card</button></div></header>
        ${data.shifts.length?`<div class="mine-grid" data-slots="${data.slots}">${data.shifts.map(worker).join('')}</div>`:'<p class="subtext">Your crew is off duty.</p>'}
        <details class="mine-guide"${body.querySelector('.mine-guide')?.open?' open':''}><summary>Shift details</summary>
        <dl class="mine-shift-rules">
          <div><dt>Earnings</dt><dd>Each working card rolls once per second, even while you’re offline. Each find pays ${rules.creditsPerFind} credit.</dd></div>
          <div><dt>Scaling</dt><dd>Higher rarity and level increase the chance of finding a credit. A fully rested level 1 AG starts at ${percent.format(rules.agRestedPercent)} per second, or one find every ${Math.round(100/rules.agRestedPercent)} seconds on average while fully rested.</dd></div>
          <div><dt>Collection</dt><dd>Collect All pays out your crew and keeps cards mining. Recall collects a card’s earnings and returns it to inventory. Selling, listing or refining an assigned copy collects its earnings and frees the slot.</dd></div>
          <div><dt>Fatigue</dt><dd>Each card shows its current chance per second, including fatigue. A level 1 card reaches 0% efficiency after 48 hours of work and still rolls at ${percent.format(rules.residualPercent)} of its rested chance (${percent.format(rules.agRestedPercent*rules.residualPercent/100)} per second for a level 1 AG).</dd></div>
          <div><dt>Leveling</dt><dd>Each extra level adds 12 more working hours before hitting the efficiency floor.</dd></div>
          <div><dt>Recovery</dt><dd>5 hours of rest undoes 1 hour of work.</dd></div>
          <div><dt>Copies</dt><dd>${rules.perCopy?'Separate copies of the same card can mine together. Each copy has its own level and fatigue.':'Fatigue stays tied to the individual card.'}</dd></div>
        </dl></details>`;
      body.onclick=async event=>{
        const button=event.target.closest('[data-op]');
        if(!button)return;
        if(['collect-all','recall-all','auto-assign'].includes(button.dataset.op)){
          await execute('credit-mine',{op:button.dataset.op});
          return;
        }
        if(button.dataset.op==='pick'){
          const inventory=state.inventory.map(item=>({item,card:cardBy(item.card)}))
            .filter(({item,card})=>item.copies>0&&card?.rarity);
          modal(`<h2>Assign a card</h2><div class="fusion-filters" data-filter-scope="mine-picker" data-mine-filters>
            <input type="search" class="search" placeholder="Search cards or anime…" aria-label="Search cards or anime">
            <label>Type<select name="kind"><option value="">Characters + Seiyuus</option><option value="character">Characters</option><option value="seiyuu">Seiyuus</option></select></label>
            <label>Rarity<select name="rarity"><option value="">All rarities</option>${rarityOrder.map(r=>`<option>${e(r)}</option>`).join('')}</select></label>
            <label>Sort by<select name="sort"><option value="rarity">Highest rarity</option><option value="rarity-low">Lowest rarity</option><option value="yield">Projected credits · next 12 hours</option><option value="fatigue">Lowest current fatigue</option><option value="mood">Mood · highest to lowest</option><option value="level">Highest level</option><option value="name">Name</option></select></label>
            <label><input type="checkbox" name="favorite"> Favorites only</label></div><div data-mine-results></div>`,true);
          const dialog=document.querySelector('#modal'),filters=dialog.querySelector('[data-mine-filters]'),results=dialog.querySelector('[data-mine-results]');
          const sortSelect=filters.querySelector('[name="sort"]'),sortKey='amqtours-mine-sort:'+state.me.id;
          try{
            const saved=localStorage.getItem(sortKey);
            if([...sortSelect.options].some(option=>option.value===saved))sortSelect.value=saved;
          }catch{}
          sortSelect.onchange=()=>{try{localStorage.setItem(sortKey,sortSelect.value);}catch{}};
          let page=1;
          function show(){
            const value=name=>filters.querySelector('[name="'+name+'"]').value;
            const matches=cardMatcher(filters.querySelector('input.search').value),sort=value('sort');
            const favorites=filters.querySelector('[name="favorite"]').checked?new Set(state.cardFavorites):null;
            const compare=cardComparator(['level','mood','yield','fatigue'].includes(sort)?'rarity':sort);
            const rows=inventory.filter(({item,card})=>(!value('kind')||card.kind===value('kind'))&&
              (!value('rarity')||card.rarity===value('rarity'))&&(!favorites||favorites.has(item.card))&&matches(card))
              .flatMap(({item,card})=>mineCopyGroups(item,conditions.get(item.card),!!rules.perCopy).map(group=>({group,card,credits:expectedYield(card.rarity,group.level,group.debt)})))
              .sort((a,b)=>(sort==='mood'?b.group.efficiency-a.group.efficiency:sort==='level'?b.group.level-a.group.level:sort==='yield'?b.credits-a.credits:sort==='fatigue'?a.group.debt-b.group.debt:0)||compare(a.card,b.card)||a.group.position-b.group.position);
            const total=rows.reduce((sum,row)=>sum+row.group.count,0);
            const pages=Math.max(1,Math.ceil(total/24));
            page=Math.min(pages,Math.max(1,page));
            const tiles=[];
            let offset=0;
            for(const {group,card,credits} of rows){
              for(let i=Math.max(0,(page-1)*24-offset);i<Math.min(group.count,page*24-offset);i++){
                const copy=mineCopyAt(group,i),label=copy.owned>1?`Copy ${copy.position} of ${copy.owned}`:'';
                tiles.push(`<article class="alchemy-material-choice"><button type="button" class="alchemy-material-toggle" data-assign="${e(copy.card)}" data-copy="${e(copy.copy)}" aria-label="Assign ${e(card.name)}${label?' · '+label:''}">
                  ${cardHTML(card,null,{preview:true,level:copy.level,portrait:copy.portrait,mineStatus:copy.status})}<span class="alchemy-selection-mark">Assign</span></button>
                  <small>${label?label+' · ':''}${sort==='yield'?'≈ '+Math.round(credits).toLocaleString()+' credits / 12h':sort==='fatigue'?Number(copy.debt.toFixed(2))+' fatigue · '+copy.efficiency+'% efficiency':copy.efficiency+'% efficiency'}</small></article>`);
              }
              offset+=group.count;
              if(offset>=page*24)break;
            }
            results.innerHTML=`<p class="form-hint">${total} matching cards</p><div class="card-grid alchemy-material-grid">${tiles.join('')||'<p>No eligible cards found.</p>'}</div>`+
              (pages>1?pagination(page,{pages,field:'data-step',relative:true}):'');
          }
          show();
          filters.oninput=()=>{page=1;show();};
          results.onclick=ev=>{
            const target=ev.target.closest('button');
            if(target?.dataset.assign)void execute('credit-mine',{op:'assign',card:target.dataset.assign,copy:target.dataset.copy});
            if(target?.dataset.step){page+=Number(target.dataset.step);show();filters.scrollIntoView({block:'nearest'});}
          };
          return;
        }
        const shift=data.shifts.find(s=>s.card===button.dataset.card&&(s.copy??'card')===button.dataset.copy);
        if(shift)await execute('credit-mine',{op:button.dataset.op,card:shift.card,copy:shift.copy??'card',start:shift.start});
      };
      // Mining runs offline. Batch display refreshes and reload when a hidden tab resumes.
      const next=data.resting.reduce((time,s)=>Math.min(time,60000,s.readyAt-data.now),data.shifts.some(s=>s.working)?60000:Infinity);
      if(Number.isFinite(next))timer=setTimeout(()=>{if(root.isConnected&&!document.hidden)void load();},Math.max(1000,next+150));
    }catch(err){
      if(root.isConnected&&request===sequence){
        body.innerHTML=`<p role="alert">${e(err.message)} <button class="text-button">Retry</button></p>`;
        body.querySelector('button').onclick=load;
      }
    }
  }
  await load();
}
