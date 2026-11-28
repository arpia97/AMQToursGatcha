// Check the merchant's existing payments; only verified subscription receipts can be imported.
import {PayPalDonator} from './paypal-donator.js';
export async function reviewMemberships(e,env){
  const key='paypal-membership-reconciled-20261129';
  if(e.one('SELECT 1 FROM catalog_meta WHERE key=?',key))return;
  const paypal=new PayPalDonator(e,env),summary={};
  const count=(s)=>summary[s]=(summary[s]||0)+1;
  try{
    const hook=await paypal.request('/v1/notifications/webhooks/'+paypal.webhookId);
    summary.saleWebhook=Boolean(hook.event_types?.some(x=>x.name==='*'||x.name==='PAYMENT.SALE.COMPLETED'));
  }catch{summary.saleWebhook=null;}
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
          const transactions=await paypal.sync(link,'',sub);
          for(const tx of transactions||[])if(tx.status==='COMPLETED'){
            check(tx.id);
            if(!e.one('SELECT 1 FROM paypal_donator_sales WHERE sale=?',tx.id)){
              const amount=tx.amount_with_breakdown?.gross_amount;
              if(amount?.currency_code!=='USD')count('currency mismatch');
              if(Math.round(Number(amount?.value)*100)!==link.cents)count('amount mismatch');
              if(!Number.isFinite(Date.parse(tx.time))||Date.parse(tx.time)>e.now())count('timestamp mismatch');
            }
          }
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
