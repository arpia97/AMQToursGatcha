const encoder=new TextEncoder();
const lifetime=86400000;

async function signingKey(secret){
  if(!secret||secret.length<32)throw Error('Rhythm authorization is unavailable.');
  return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
function message(sessionHash,{id,song,difficulty,started}){
  return encoder.encode(JSON.stringify(['winter-jam-run:v1',sessionHash,id,song,difficulty,started]));
}
export async function issueRhythmTicket(secret,sessionHash,song,difficulty){
  const ticket={id:crypto.randomUUID(),song,difficulty,started:Date.now()};
  const signature=await crypto.subtle.sign('HMAC',await signingKey(secret),message(sessionHash,ticket));
  ticket.proof=Array.from(new Uint8Array(signature),byte=>byte.toString(16).padStart(2,'0')).join('');
  return ticket;
}
export async function validRhythmTicket(secret,sessionHash,id,ticket){
  if(!sessionHash||!ticket||typeof id!=='string'||id!==ticket.id||!Number.isSafeInteger(ticket.started)||
     ticket.started>Date.now()||ticket.started<Date.now()-lifetime||typeof ticket.proof!=='string'||!/^[0-9a-f]{64}$/.test(ticket.proof))return false;
  const signature=Uint8Array.from(ticket.proof.match(/../g),part=>parseInt(part,16));
  return crypto.subtle.verify('HMAC',await signingKey(secret),signature,message(sessionHash,ticket));
}
