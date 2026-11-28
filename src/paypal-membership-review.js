// One-time merchant review. Read provider state only. Never approve or capture an order.
import {PayPalDonator} from './paypal-donator.js';
export async function reviewMemberships(e,env){
  const key='paypal-membership-review-20261129';
  if(e.one('SELECT 1 FROM catalog_meta WHERE key=?',key))return;
  const paypal=new PayPalDonator(e,env),summary={};
  const count=(s)=>summary[s]=(summary[s]||0)+1;
  for(const link of e.all('SELECT * FROM paypal_donator_links WHERE subscription IS NOT NULL OR order_id IS NOT NULL ORDER BY rowid')){
    try{
      if(link.kind==='pass'){
        const order=await paypal.readPassOrder(link);
        count('pass '+order.status);
        for(const capture of order.purchase_units[0].payments?.captures||[]){
          if(capture.status==='COMPLETED')check('capture:'+capture.id);
        }
      }else{
        const sub=await paypal.subscription(link);
        count('monthly '+sub.status);
        if(sub.status!=='APPROVAL_PENDING'){
          const end=new Date(),start=new Date(Math.max(link.created-60000,end.valueOf()-30*86400000));
          const params=new URLSearchParams({start_time:start.toISOString(),end_time:end.toISOString()});
          const {transactions}=await paypal.request('/v1/billing/subscriptions/'+link.subscription+'/transactions?'+params);
          for(const tx of transactions||[])if(tx.status==='COMPLETED')check(tx.id);
          if(sub.billing_info?.last_payment&&!transactions?.some(tx=>tx.status==='COMPLETED'))count('last payment without completed transaction');
        }
      }
      function check(sale){
        const receipt=e.one('SELECT link,revoked,expires FROM paypal_donator_sales WHERE sale=?',sale);
        if(!receipt||receipt.link!==link.ref){count(link.kind+' completed missing receipt');return;}
        count(link.kind+(receipt.revoked?' revoked':receipt.expires<=e.now()?' expired':e.player(link.player).donator?' verified active':' missing perks'));
      }
    }catch(error){count(link.kind+' lookup failed '+(error.paypalStatus||error.status||'unavailable'));}
  }
  e.run('INSERT OR REPLACE INTO catalog_meta(key,value) VALUES(?,?)',key,JSON.stringify(summary));
}
