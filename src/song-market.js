import {matchingAnimeIds,equivalentAliases,sharedSongPlayback} from './songbook-identities.js';
import {titleSearchMatcher} from '../public/search.js';
import {songFilters,matchesSong} from '../public/song-filters.js';
import {fail,integer} from './engine.js';
import {noteSongs} from './anime-completion.js';
import {DUPLICATE_NOTES,SONG_SELL_PRICE} from '../public/song-pack-rules.js';

export const SONG_BATCH_LIMIT = 200;
const sellableSongs = `FROM songbook_owned s LEFT JOIN songbook_flags f ON f.player=s.player AND f.owned=s.id
  WHERE s.player=? AND coalesce(f.protected,0)=0 AND NOT EXISTS (SELECT 1 FROM song_listed l WHERE l.owned=s.id)`;

// Each listing locks one owned recording. The ordinary market holds the credits
// and determines when a withdrawal, purchase or auction claim can release it.
export function installSongMarket(e){
  e.run('CREATE TABLE IF NOT EXISTS song_listed(token TEXT PRIMARY KEY,owned INTEGER NOT NULL UNIQUE,seller TEXT NOT NULL)');
}
export function lockSongListing(e,player,value,unprotect=false){
  const id=integer(value,1);
  const row=e.one('SELECT s.id,f.protected FROM songbook_owned s LEFT JOIN songbook_flags f ON f.player=s.player AND f.owned=s.id WHERE s.id=? AND s.player=?',id,player);
  if(!row)fail('Choose a song you own.',404);
  if(row.protected && unprotect!==true)fail('Unprotect the song before listing it.');
  if(e.one('SELECT 1 FROM song_listed WHERE owned=?',id))fail('This song is already listed.',409);
  if(row.protected)e.run('UPDATE songbook_flags SET protected=0 WHERE player=? AND owned=?',player,id);
  const token='song-listing:'+crypto.randomUUID();
  e.run('INSERT INTO song_listed VALUES(?,?,?)',token,id,player);
  return token;
}
export function listedSongNotice(e,token){
  return e.one(`SELECT json_extract(s.recording,'$.title') AS songName,
    json_extract(s.recording,'$.artist') AS songArtist,
    json_extract(s.recording,'$.anime[0].mal') AS songMal
    FROM song_listed l JOIN songbook_owned s ON s.id=l.owned WHERE l.token=?`,token);
}
export function marketSongAliases(e,listing){
  const rows=e.all(`SELECT a.alias FROM market_listings m JOIN song_listed l ON l.token=m.card AND l.seller=m.seller
    JOIN songbook_alias a ON a.player=l.seller AND a.owned=l.owned WHERE m.id=? AND m.kind='song' AND m.status='open'`,integer(listing,1));
  if(!rows.length)fail('This song listing is no longer available.',404);
  return equivalentAliases(rows.map(row=>row.alias));
}
export function checkSongBuyer(e,player,token){
  const aliases=e.all('SELECT a.alias FROM song_listed l JOIN songbook_alias a ON a.player=l.seller AND a.owned=l.owned WHERE l.token=?',token).map(r=>r.alias);
  if(e.one('SELECT 1 FROM songbook_alias WHERE player=? AND alias IN (SELECT value FROM json_each(?)) LIMIT 1',player,JSON.stringify(equivalentAliases(aliases))))
    fail('You already own this song.',409);
}
function removeSongReferences(e,player,ids){
  const owned=new Set(ids),encoded=JSON.stringify(ids);
  const includesId='IN (SELECT value FROM json_each(?))';
  const lists=e.all(`SELECT id,tracks FROM music_lists WHERE player=? AND EXISTS (SELECT 1 FROM json_each(tracks) WHERE value ${includesId})`,player,encoded);
  for(const list of lists){
    const tracks=JSON.parse(list.tracks).filter(id=>!owned.has(id));
    e.run('UPDATE music_lists SET tracks=?,rev=rev+1 WHERE id=?',JSON.stringify(tracks),list.id);
  }
  for(const table of ['music_automatic_order','songbook_flags','songbook_featured','songbook_alias'])
    e.run(`DELETE FROM ${table} WHERE player=? AND owned ${includesId}`,player,encoded);
}

export function sellSong(e,player,body){
  const id=integer(body.id,1);
  const song=e.one(`SELECT s.acquired,json_extract(s.recording,'$.title') AS title,f.protected,
    EXISTS(SELECT 1 FROM song_listed WHERE owned=s.id) AS listed
    FROM songbook_owned s LEFT JOIN songbook_flags f ON f.owned=s.id AND f.player=s.player
    WHERE s.player=? AND s.id=?`,player,id);
  if(!song||song.acquired!==body.acquired||song.title!==body.title)fail('This song has changed. Refresh your Songbook.',409);
  if(song.protected)fail('Unprotect this song before selling it.',409);
  if(song.listed)fail('Withdraw the listing before selling this song.',409);
  removeSongReferences(e,player,[id]);
  e.run('DELETE FROM songbook_owned WHERE player=? AND id=?',player,id);
  e.wallet(player,SONG_SELL_PRICE,'Song sell-back · '+song.title);
  return {credits:SONG_SELL_PRICE,message:'Song sold for '+SONG_SELL_PRICE+' credits.'};
}
export function songBatchCandidates(e,player,{ids,filters,oldest=false}){
  if(filters.protected||filters.ownership==='missing'||ids?.length===0)return [];
  const conditions=[];
  const args=[player];
  if(ids){
    conditions.push('s.id IN (SELECT value FROM json_each(?))');
    args.push(JSON.stringify(ids));
  }
  if(filters.favorite)conditions.push('f.favorite=1');
  if(filters.wishlist)conditions.push(`EXISTS(SELECT 1 FROM songbook_alias a
    JOIN songbook_wishlist w ON a.player=w.player AND a.alias=w.alias
    WHERE a.player=s.player AND a.owned=s.id)`);
  const clause=conditions.map(condition=>' AND '+condition).join('');
  const direction=oldest?'ASC':'DESC';
  const sql='SELECT s.id,s.acquired,s.recording '+sellableSongs+clause+' ORDER BY s.acquired '+direction+',s.id '+direction;
  return filters.q||filters.type||filters.order?e.all(sql,...args):e.all(sql+' LIMIT ?',...args,SONG_BATCH_LIMIT+1);
}
export function sellSongBatch(e,player,{items}){
  if(!Array.isArray(items)||items.length<1||items.length>SONG_BATCH_LIMIT)fail('Review a batch of up to '+SONG_BATCH_LIMIT+' songs.');
  const reviewed=new Map();
  for(const item of items){
    const id=integer(item?.id,1);
    if(reviewed.has(id)||!Number.isSafeInteger(item.acquired)||typeof item.title!=='string')fail('Review the songs before selling.');
    reviewed.set(id,item);
  }
  const ids=[...reviewed.keys()],encoded=JSON.stringify(ids);
  const songs=e.all(`SELECT s.id,s.acquired,json_extract(s.recording,'$.title') AS title
    ${sellableSongs} AND s.id IN (SELECT value FROM json_each(?))`,player,encoded);
  if(songs.length!==ids.length||songs.some(song=>{
    const item=reviewed.get(song.id);
    return song.acquired!==item.acquired||song.title!==item.title;
  }))fail('Some songs are no longer available for this sale. Close this review and start a new one.',409);
  removeSongReferences(e,player,ids);
  e.run('DELETE FROM songbook_owned WHERE player=? AND id IN (SELECT value FROM json_each(?))',player,encoded);
  const credits=ids.length*SONG_SELL_PRICE;
  e.wallet(player,credits,'Song batch sell-back · '+ids.length+' songs');
  return {credits,count:ids.length,sold:ids,message:ids.length.toLocaleString()+' '+(ids.length===1?'song':'songs')+' sold for '+credits.toLocaleString()+' credits.'};
}
export function releaseSongListing(e,player,token){
  const row=e.one('SELECT l.owned,l.seller,s.recording FROM song_listed l JOIN songbook_owned s ON s.id=l.owned AND s.player=l.seller WHERE l.token=?',token);
  if(!row)fail('This song listing has already been settled.',409);
  e.run('DELETE FROM song_listed WHERE token=?',token);
  if(player===row.seller)return;
  const args=[row.seller,row.owned];
  const aliases=e.all('SELECT alias FROM songbook_alias WHERE player=? AND owned=?',...args).map(r=>r.alias);
  const encoded=JSON.stringify(equivalentAliases(aliases));
  const duplicate=e.one('SELECT owned FROM songbook_alias WHERE player=? AND alias IN (SELECT value FROM json_each(?)) LIMIT 1',player,encoded);
  removeSongReferences(e,row.seller,[row.owned]);
  if(duplicate){
    e.run('DELETE FROM songbook_owned WHERE id=?',row.owned);
    e.run('INSERT INTO songbook_notes VALUES(?,?) ON CONFLICT(player) DO UPDATE SET balance=balance+excluded.balance',player,DUPLICATE_NOTES);
  }else e.run('UPDATE songbook_owned SET player=?,acquired=? WHERE id=?',player,e.now(),row.owned);
  e.run('INSERT OR IGNORE INTO songbook_alias SELECT ?,value,? FROM json_each(?)',player,duplicate?.owned??row.owned,encoded);
  noteSongs(e,player,[JSON.parse(row.recording)]);
}
function fixedPricePage(e,player,section,page,params){
  const filters=songFilters(params);
  const joins=`JOIN song_listed l ON l.token=m.card
    JOIN songbook_owned s ON s.id=l.owned JOIN players p ON p.id=m.seller`;
  const from='FROM market_listings m '+joins;
  const conditions=["m.kind='song'","m.status='open'"], args=[];
  if(section==='listings'){conditions.push('m.seller=?');args.push(player);}
  const listingConditions=conditions.length;
  const title="json_extract(s.recording,'$.title')",artist="json_extract(s.recording,'$.artist')";
  const seller="coalesce(p.display_name,p.name)";
  if(filters.type){
    conditions.push("EXISTS (SELECT 1 FROM json_each(s.recording,'$.anime') a JOIN json_each(a.value,'$.types') t WHERE t.value=?)");
    args.push(filters.type);
  }
  // Drive each lookup from the few aliases of the listed song. Starting with the
  // buyer instead can walk their entire collection for every candidate listing.
  const aliases="FROM songbook_alias a";
  const same="a.player=l.seller AND a.owned=l.owned";
  const owned=`EXISTS (SELECT 1 ${aliases} CROSS JOIN songbook_alias b ON b.player=? AND b.alias=a.alias WHERE ${same})`;
  if(filters.ownership){conditions.push((filters.ownership==='missing'?'NOT ':'')+owned);args.push(player);}
  const wished=`EXISTS (SELECT 1 ${aliases} CROSS JOIN songbook_wishlist w ON w.player=? AND w.alias=a.alias WHERE ${same})`;
  if(filters.wishlist){
    conditions.push(wished);
    args.push(player);
  }
  for(const [enabled,flag,negated] of [[filters.favorite,'favorite',false],[filters.protected,'protected',false],[filters.hideProtected,'protected',true]]){
    if(!enabled)continue;
    conditions.push(`${negated?'NOT ':''}EXISTS (SELECT 1 ${aliases} CROSS JOIN songbook_alias b ON b.player=? AND b.alias=a.alias
      JOIN songbook_flags f ON f.player=b.player AND f.owned=b.owned AND f.${flag}=1 WHERE ${same})`);
    args.push(player);
  }
  if(filters.q){
    const animeIds=new Set(matchingAnimeIds(filters.q,filters.exact));
    const matches=titleSearchMatcher(filters.q,filters.exact);
    const songFilters={q:filters.q,exact:filters.exact};
    const matching=e.all(`SELECT m.id,s.recording,${seller} AS sellerName ${from} WHERE ${conditions.join(' AND ')}`,...args)
      .filter(row=>{
        const song=JSON.parse(row.recording);
        return matches(row.sellerName)||matchesSong(song,songFilters)||song.anime?.some(a=>animeIds.has(a.mal));
      }).map(row=>row.id);
    conditions.push("m.id IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(matching));
  }
  const orderBy=params.get('order');
  const where=' WHERE '+conditions.join(' AND ');
  // Open listings and their locked songs are created and settled atomically.
  // Date and price pages need only the listing index until the 20 IDs are known.
  const simple=conditions.length===listingConditions;
  const source=simple?'FROM market_listings m':from;
  const total=e.one('SELECT count(*) AS n '+source+where,...args).n;
  const maxPage=Math.max(1,Math.ceil(total/20));
  page=Math.min(page,maxPage);
  const orders={title:title+' COLLATE NOCASE',artist:artist+' COLLATE NOCASE',anime:"json_extract(s.recording,'$.anime[0].name') COLLATE NOCASE",
    difficulty:"json_extract(s.recording,'$.difficulty') ASC NULLS LAST",popularity:"json_extract(s.recording,'$.popularity') ASC NULLS LAST",
    'oldest':'m.created ASC, m.id ASC','price-low':'m.price ASC','price-high':'m.price DESC'};
  const order=orderBy==='oldest'?orders.oldest:
    (Object.hasOwn(orders,orderBy)?orders[orderBy]+', ':'')+'m.created DESC,m.id DESC';
  const pageSource=filters.order?from:source;
  // Materialize the slice before evaluating viewer flags or loading song JSON.
  const rows=e.all(`WITH visible AS MATERIALIZED (
      SELECT m.id,m.created,m.price,m.seller,m.card ${pageSource}${where}
      ORDER BY ${order} LIMIT 20 OFFSET ?
    )
    SELECT m.id AS listing,m.created,m.price,m.seller,${seller} AS sellerName,s.recording,${wished} AS wishlist,
      (SELECT min(b.owned) ${aliases} CROSS JOIN songbook_alias b ON b.player=? AND b.alias=a.alias WHERE ${same}) AS id
    FROM visible m ${joins} ORDER BY ${order}`,...args,(page-1)*20,player,player);
  const ids=[...new Set(rows.map(row=>row.id).filter(Boolean))];
  const details=ids.length?e.all(`SELECT s.id,json_extract(s.recording,'$.audio') AS audio,f.favorite,f.protected,coalesce(f.for_trade,0) AS forTrade,
    EXISTS(SELECT 1 FROM songbook_featured sf WHERE sf.player=s.player AND sf.owned=s.id) AS showcased
    FROM songbook_owned s LEFT JOIN songbook_flags f ON f.player=s.player AND f.owned=s.id
    WHERE s.player=? AND s.id IN (SELECT value FROM json_each(?))`,player,JSON.stringify(ids)):[];
  const byId=new Map(details.map(row=>[row.id,row]));
  return {rows:rows.map(({recording,...listing})=>{
    const {title,artist,anime,duration}=JSON.parse(recording);
    const owned=byId.get(listing.id);
    return {...listing,...owned,...sharedSongPlayback(owned?.audio),title,artist,anime,duration,wishlist:!!listing.wishlist,owned:!!listing.id};
  }),total,page,maxPage,hasMore:page<maxPage};
}

export function songListingPage(e,player,section,page,params=new URLSearchParams()){
  integer(page,1,100000);
  const shop=['market','listings'].includes(section);
  if(shop)return fixedPricePage(e,player,section,page,params);
  if(!['auction','mine','claims','community'].includes(section))fail('Unknown song market.');
  if(section==='community')return {rows:[],page,hasMore:false};
  const table='auctions';
  const where=section==='claims'?'m.ends<=? AND m.claimed=0 AND m.winner=?':'m.ends>? AND m.closed=0';
  const args=section==='claims'?[e.now(),player]:[e.now()];
  const mine=section==='mine';
  if(mine)args.push(player);
  const columns='m.bid,m.reserve,m.buyout,m.winner,(SELECT COALESCE(w.display_name,w.name) FROM players w WHERE w.id=m.winner) AS winnerName,m.ends,m.starts AS created';
  const rows=e.all(`SELECT m.id AS listing,m.seller,${columns},coalesce(p.display_name,p.name) AS sellerName,s.recording
    FROM ${table} m JOIN song_listed l ON l.token=m.card JOIN songbook_owned s ON s.id=l.owned JOIN players p ON p.id=m.seller
    WHERE m.kind='song' AND ${where} ${mine?' AND m.seller=?':''} ORDER BY m.id DESC LIMIT 81 OFFSET ?`,
    ...args,(page-1)*20);
  return {rows:rows.slice(0,20).map(({recording,...item})=>{
    const {title,artist,anime,duration}=JSON.parse(recording);
    return {...item,title,artist,anime,duration};
  }),page,through: page - 1 + Math.ceil(rows.length / 20),hasMore:rows.length>20};
}
