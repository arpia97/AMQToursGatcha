import {fail,integer} from './engine.js';
import {addSongToBook,ownership,publicSong} from './songbook.js';
import {equivalentAliases} from './songbook-identities.js';
import {noteSongs} from './anime-completion.js';
import {notifyFlashSong} from './inbox.js';
import {FLASH_SONG_COUNT,FLASH_SONG_PRICE} from '../public/community-market-rules.js';

export class FlashSongs {
  constructor(e){
    this.e=e;
    e.run(`CREATE TABLE IF NOT EXISTS flash_song_stock(
      id INTEGER PRIMARY KEY AUTOINCREMENT,starts INTEGER NOT NULL,ends INTEGER NOT NULL,
      price INTEGER NOT NULL,recording TEXT NOT NULL,buyer TEXT)`);
    e.run('CREATE INDEX IF NOT EXISTS flash_song_window ON flash_song_stock(starts,ends)');
  }
  window(){
    const e=this.e,market=e.economy.community;
    if(!market.active())return null;
    const current=market.flashWindow(e.now());
    if(current?.open)return current;
    return market.activeFlashStock(e.now())||null;
  }
  async prepare(library){
    if(this.e.now()<this.preparedUntil)return;
    const window=this.window();
    if(window && await this.stock(window,library))this.preparedUntil=window.ends;
  }
  async stock(window,library){
    const e=this.e;
    const stock=()=>e.all('SELECT * FROM flash_song_stock WHERE starts=? AND ends=? ORDER BY id',window.start,window.ends);
    let rows=stock();
    const windowKey=window.start+':'+window.ends;
    const missing=FLASH_SONG_COUNT-rows.length;
    if(missing>0&&this.shortWindow!==windowKey){
      const existing=new Set(rows.flatMap(row=>equivalentAliases(JSON.parse(row.recording).aliases)));
      if(this.loading?.windowKey!==windowKey){
        const pending=library({action:'flash',count:missing,excludedAliases:[...existing]});
        this.loading={windowKey,pending};
      }
      const loading=this.loading;
      try{
        const result=await loading.pending;
        const current=this.window();
        if(current?.start!==window.start||current.ends!==window.ends)return null;
        rows=e.tx(()=>{
          const currentStock=stock();
          if(currentStock.length!==rows.length)return currentStock;
          const songs=result?.songs;
          if(!Array.isArray(songs)||(!rows.length&&!songs.length)||songs.length>missing||
            songs.some(song=>!song?.audio||!song.anime?.length||!song.aliases?.length))
            fail('Song stock is unavailable. Retry shortly.',503);
          for(const song of songs){
            const aliases=equivalentAliases(song.aliases);
            if(aliases.some(alias=>existing.has(alias)))continue;
            const {id}=e.one('INSERT INTO flash_song_stock(starts,ends,price,recording) VALUES(?,?,?,?) RETURNING id',
              window.start,window.ends,FLASH_SONG_PRICE,JSON.stringify(song));
            notifyFlashSong(e,id,FLASH_SONG_PRICE,song,aliases);
            for(const alias of aliases)existing.add(alias);
          }
          e.run('DELETE FROM flash_song_stock WHERE starts<?',window.start);
          return stock();
        });
        // A new Game may briefly call a previous library version during rollout.
        if(result.exclusionsApplied&&rows.length<FLASH_SONG_COUNT)this.shortWindow=windowKey;
      }finally{if(this.loading===loading)this.loading=null;}
    }
    return rows;
  }
  async read(player,library){
    const e=this.e,window=this.window();
    const rows=window&&await this.stock(window,library);
    if(!rows)return {open:false,rows:[]};
    const recordings=rows.map(row=>JSON.parse(row.recording));
    const aliases=recordings.map(song=>equivalentAliases(song.aliases));
    const owned=player?ownership(e,player,[...new Set(aliases.flat())]):new Map();
    return {open:true,rows:rows.map(({id,price,buyer},i)=>({
      ...publicSong(recordings[i]),id,price,sold:!!buyer,owned:aliases[i].some(alias=>owned.has(alias)),
    }))};
  }
  buy(player,slot){
    const e=this.e;
    e.assertAccountUnlocked(player);
    const window=this.window();
    const row=window&&e.one('SELECT * FROM flash_song_stock WHERE id=? AND starts=? AND ends=? AND buyer IS NULL',
      integer(slot,1),window.start,window.ends);
    if(!row)fail('This song is sold out or the Flash Shop has closed.',409);
    const song=JSON.parse(row.recording);
    song.aliases=equivalentAliases(song.aliases);
    if(ownership(e,player,song.aliases).size)fail('You already own this song.',409);
    e.wallet(player,-row.price,'Flash shop song: '+song.title);
    addSongToBook(e,player,song);
    noteSongs(e,player,[song]);
    e.run('UPDATE flash_song_stock SET buyer=? WHERE id=?',player,row.id);
    return {message:'Song added to My Songs.'};
  }
}
