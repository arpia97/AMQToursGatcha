import {libraryShards} from './quiz-library.js';
import {officialAmqShards} from './official-song-coverage.js';
import {sheetRecording} from './master-song-answers.js';
import {playAudioSource,playableMirror} from './play-media.js';

const jobKey='play-link-scan', scanSchema=2;
const chunkSize=120, batchSize=6;
const chunkKey=index=>'play-link-batch-'+index;
const audioFile=audio=>audio.slice(audio.lastIndexOf('/')+1);

// Work from the registered sources, including uploads already excluded from draws.
export async function auditInventory(play) {
  const uploads=new Map();
  function add(row,source) {
    const audio=playAudioSource(row?.audio);
    if (!audio) return;
    const file=audioFile(audio);
    const entry=uploads.get(file) || {audio,title:'',artist:'',anime:'',sources:[],amqId:null};
    entry.title ||= row.title || '';
    entry.artist ||= row.artist || '';
    entry.anime ||= row.answers?.[0] || row.titles?.[0] || '';
    entry.amqId ||= row.amqSongId || row.sourceIds?.amqSongIds?.[0] || null;
    if (!entry.sources.includes(source)) entry.sources.push(source);
    uploads.set(file,entry);
  }
  const quizzes=await play.quizSource();
  for (const row of quizzes?.rows||[]) add(row,'Published Quizzes');
  const sheet=await play.sheetSource();
  for (let i=0;i<(sheet.recordings?.length||0);i++) add(sheetRecording(sheet,i),'Google Sheets');
  const manifest=await play.core.active();
  const official=await play.officialSource?.();
  const batches=officialAmqShards(libraryShards(play.core,manifest,manifest.shards),await official?.reference());
  for await (const [,rows] of batches)
    for (const row of rows) add(row,'AMQ+');
  return [...uploads.values()];
}

export class PlayLinkAudit {
  constructor(core,probe=playableMirror) {
    this.core=core;
    this.probe=probe;
    core.db.run('CREATE TABLE IF NOT EXISTS play_link_failures(file TEXT PRIMARY KEY, data TEXT NOT NULL, scan TEXT NOT NULL)');
  }
  needsScopeUpdate(version) {
    const job=this.core.get(jobKey);
    return job?.schema!==scanSchema || (version!==undefined && job.version!==version);
  }
  async start(inventory, version=this.core.get(jobKey)?.version, force=true) {
    if (this.starting) {
      await this.starting;
      return this.start(inventory,version,false);
    }
    if (!this.needsScopeUpdate(version) && (!force || this.core.get(jobKey)?.running)) return;
    this.starting=this.prepare(inventory,version).finally(()=>{this.starting=null;});
    await this.starting;
  }
  async prepare(inventory,version) {
    const songs=await inventory(), now=this.core.now();
    const byFile=new Map(songs.map(song=>[audioFile(song.audio),song]));
    this.core.db.tx(()=>{
      for (const row of this.core.db.all('SELECT file,data FROM play_link_failures')) {
        const current=byFile.get(row.file);
        if (!current) {
          this.core.db.run('DELETE FROM play_link_failures WHERE file=?',row.file);
          continue;
        }
        const updated=JSON.stringify({...JSON.parse(row.data),...current});
        if (updated!==row.data) this.core.db.run('UPDATE play_link_failures SET data=? WHERE file=?',updated,row.file);
      }
      this.core.db.run("DELETE FROM library_meta WHERE key GLOB 'play-link-batch-[0-9]*'");
      for (let i=0;i<songs.length;i+=chunkSize) this.core.set(chunkKey(i/chunkSize),songs.slice(i,i+chunkSize));
      this.core.set(jobKey,{id:crypto.randomUUID(),version,schema:scanSchema,total:songs.length,checked:0,started:now,
        running:!!songs.length,completed:songs.length?null:now,next:now});
    });
  }
  nextAlarm() {
    const job=this.core.get(jobKey);
    return job?.running ? job.next : null;
  }
  report(page=1,query='') {
    const term=String(query||'').toLowerCase().trim().slice(0,150);
    const where=term?' WHERE instr(lower(data),?)>0':'', args=term?[term]:[];
    const count=this.core.db.one('SELECT count(*) AS n FROM play_link_failures'+where,...args).n;
    const pages=Math.max(1,Math.ceil(count/40));
    page=Math.min(pages,Math.max(1,Number.isSafeInteger(page)?page:1));
    const songs=this.core.db.all('SELECT data FROM play_link_failures'+where+' ORDER BY file LIMIT 40 OFFSET ?',...args,(page-1)*40)
      .map(row=>JSON.parse(row.data));
    return {job:this.core.get(jobKey),count,page,pages,songs};
  }
  async inspect(entry) {
    const reasons=[];
    const ok=await this.probe(entry.audio,this.core.fetcher,(url,message)=>{
      reasons.push(new URL(url).hostname.split('dist.')[0].toUpperCase()+' '+message);
    });
    return ok ? null : {...entry,reason:reasons.join(' · '),checkedAt:this.core.now()};
  }
  async step() {
    const job=this.core.get(jobKey);
    if (!job?.running || job.schema!==scanSchema || job.next>this.core.now()) return;
    const chunk=Math.floor(job.checked/chunkSize), offset=job.checked%chunkSize;
    const songs=this.core.get(chunkKey(chunk)).slice(offset,offset+batchSize);
    const results=await Promise.all(songs.map(song=>this.inspect(song)));
    this.core.db.tx(()=>{
      const latest=this.core.get(jobKey);
      if (latest.id!==job.id || latest.checked!==job.checked) return;
      for (const [i,entry] of results.entries()) {
        const file=audioFile(songs[i].audio);
        if (entry) this.core.db.run('INSERT OR REPLACE INTO play_link_failures VALUES(?,?,?)',file,JSON.stringify(entry),job.id);
        else this.core.db.run('DELETE FROM play_link_failures WHERE file=?',file);
      }
      job.checked+=songs.length;
      job.running=job.checked<job.total;
      if (!job.running || job.checked%chunkSize===0) this.core.db.run('DELETE FROM library_meta WHERE key=?',chunkKey(chunk));
      if (!job.running) {
        job.completed=this.core.now();
        this.core.db.run('DELETE FROM play_link_failures WHERE scan<>?',job.id);
      }
      job.next=this.core.now()+2000;
      this.core.set(jobKey,job);
    });
  }
  async recheck(file) {
    const row=this.core.db.one('SELECT data FROM play_link_failures WHERE file=?',file);
    if (!row) return;
    const entry=await this.inspect(JSON.parse(row.data));
    if (entry) this.core.db.run('UPDATE play_link_failures SET data=? WHERE file=? AND data=?',JSON.stringify(entry),file,row.data);
    else this.core.db.run('DELETE FROM play_link_failures WHERE file=? AND data=?',file,row.data);
  }
}
