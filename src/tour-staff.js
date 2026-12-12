// The receipt key uses the original identity so relinking cannot repay a role.
export function settleTourStaff(e,plan){
  if(!/^[0-9a-f-]{36}$/i.test(plan.id)||!plan.host)throw Error('Invalid tour');
  const event='Tour '+plan.id;
  return e.tx(()=>e.creditAudit.asHost(plan.host,()=>{
    e.run('CREATE TABLE IF NOT EXISTS staff_receipts(event TEXT,role TEXT,source TEXT,player TEXT,PRIMARY KEY(event,role,source))');
    const result={counting:0,reporting:0,unresolved:[]};
    for(const role of ['counting','reporting']){
      const amount=plan.rates[role];
      if(!Number.isSafeInteger(amount)||amount<0||amount>1000000)throw Error('Invalid staff amount');
      if(!amount)continue;
      const paid=new Set();
      for(const source of new Set(plan[role])){
        const prior=e.one('SELECT player FROM staff_receipts WHERE event=? AND role=? AND source=?',event,role,source);
        if(prior){paid.add(prior.player);continue;}
        const id=e.one('SELECT player FROM tour_account_links WHERE tour_id=?',source)?.player??source;
        const player=e.one('SELECT account_locked FROM players WHERE id=?',id);
        if(!player||player.account_locked||e.resolvePlayer(id)!==id){
          result.unresolved.push({role,source});continue;
        }
        if(!e.one('SELECT 1 FROM tour_events WHERE player IN (?,?) AND category=? AND event=?',id,source,role,event)){
          e.host('grant',{player:id,reason:role,amount,event,note:String(plan.name).slice(0,180)+' · '+role});
        }
        e.run('INSERT INTO staff_receipts VALUES(?,?,?,?)',event,role,source,id);
        paid.add(id);
      }
      result[role]=paid.size;
    }
    return result;
  }));
}

// Only the Tour service can supply a registered Tour ID. Bind both identities
// so resubmission and a later account link cannot grant a second reward.
export function rewardListRegistration(e,source){
  if(typeof source!=="string"||!/^\d{1,20}$/.test(source))throw Error("Invalid tour ID");
  return e.tx(()=>{
    const id=e.one("SELECT player FROM tour_account_links WHERE tour_id=?",source)?.player??source;
    if(e.one("SELECT 1 FROM list_registration_rewards WHERE source=? OR player=?",source,id))return "paid";
    const account=e.one("SELECT account_locked FROM players WHERE id=?",id);
    if(!account||account.account_locked)return "pending";
    e.run("INSERT INTO list_registration_rewards VALUES(?,?,?)",source,id,e.now());
    e.wallet(id,500,"Tour anime list registration",true);
    return "paid";
  });
}
