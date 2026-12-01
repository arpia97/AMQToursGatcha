import {fail} from './engine.js';
import {rhythmChart} from './rhythm-charts.js';
import {createRun} from '../public/rhythm/rules.js';

const day=86400000;
const limit=20;

function gradeReplay(chart,events,endTime){
  if(!Array.isArray(events)||events.length>50000)fail('Invalid chart replay.');
  const run=createRun(chart),pressed=new Set();
  let previous=-500;
  for(const event of events){
    if(!Array.isArray(event)||event.length!==2)fail('Invalid chart input.');
    const [time,code]=event;
    if(!Number.isSafeInteger(time)||time<previous||time>endTime||!Number.isInteger(code)||code<0||code>7)fail('Invalid chart input.');
    previous=time;
    const lane=code%4;
    if(code<4){
      if(pressed.has(lane))fail('Duplicate lane press.');
      pressed.add(lane);run.press(lane,time);
    }else{
      if(!pressed.delete(lane))fail('Unexpected lane release.');
      run.release(lane,time);
    }
  }
  run.advance(endTime);
  if(run.completed!==run.notes.length)fail('Finish the chart before submitting.');
  return run;
}

export class RhythmLeaderboard {
  constructor(engine){
    this.e=engine;
    engine.run('CREATE TABLE IF NOT EXISTS rhythm_bests(song TEXT NOT NULL,difficulty TEXT NOT NULL,player TEXT NOT NULL,score INTEGER NOT NULL,combo INTEGER NOT NULL,PRIMARY KEY(song,difficulty,player))');
    engine.run('CREATE INDEX IF NOT EXISTS rhythm_ranking ON rhythm_bests(song,difficulty,score DESC,combo DESC,player)');
    engine.run('CREATE TABLE IF NOT EXISTS rhythm_attempts(id TEXT PRIMARY KEY,player TEXT NOT NULL,song TEXT NOT NULL,difficulty TEXT NOT NULL,started INTEGER NOT NULL,finished INTEGER NOT NULL DEFAULT 0)');
    engine.run('CREATE INDEX IF NOT EXISTS rhythm_expiry ON rhythm_attempts(started)');
  }
  begin(player,song,difficulty){
    if(!rhythmChart(song,difficulty))fail('Chart not found.',404);
    const e=this.e,id=crypto.randomUUID(),now=e.now();
    e.tx(()=>{
      e.run('DELETE FROM rhythm_attempts WHERE started<?',now-day);
      e.run('INSERT INTO rhythm_attempts(id,player,song,difficulty,started) VALUES(?,?,?,?,?)',id,player,song,difficulty,now);
    });
    return {id};
  }
  finish(player,{id,events,endTime},verifiedTicket){
    const e=this.e;
    if(typeof id!=='string')fail('Invalid chart run.');
    return e.tx(()=>{
      if(verifiedTicket){
        e.run('DELETE FROM rhythm_attempts WHERE started<?',e.now()-day);
        e.run('INSERT INTO rhythm_attempts(id,player,song,difficulty,started) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',id,player,verifiedTicket.song,verifiedTicket.difficulty,verifiedTicket.started);
      }
      const attempt=e.one('SELECT * FROM rhythm_attempts WHERE id=? AND player=?',id,player);
      if(!attempt||e.now()-attempt.started>day)fail('This chart run has expired.',410);
      const {song,difficulty}=attempt;
      if(!attempt.finished){
        if(!Number.isSafeInteger(endTime)||endTime<0||endTime>e.now()-attempt.started+250)fail('Invalid completion time.');
        const chart=rhythmChart(song,difficulty);
        if(!chart)fail('Chart not found.',404);
        const run=gradeReplay(chart,events,endTime);
        e.run('INSERT INTO rhythm_bests(song,difficulty,player,score,combo) VALUES(?,?,?,?,?) ON CONFLICT(song,difficulty,player) DO UPDATE SET score=excluded.score,combo=excluded.combo WHERE excluded.score>score OR (excluded.score=score AND excluded.combo>combo)',song,difficulty,player,run.score,run.best);
        e.run('UPDATE rhythm_attempts SET finished=1 WHERE id=?',id);
      }
      return this.read(player,song,difficulty);
    });
  }
  read(player,song,difficulty){
    if(!rhythmChart(song,difficulty))fail('Chart not found.',404);
    const e=this.e;
    const rows=e.all('SELECT b.player,b.score,b.combo,COALESCE(p.display_name,p.name) AS name FROM rhythm_bests b JOIN players p ON p.id=b.player WHERE b.song=? AND b.difficulty=? ORDER BY b.score DESC,b.combo DESC,b.player LIMIT ?',song,difficulty,limit);
    rows.forEach((row,i)=>{
      const prev=rows[i-1];
      row.rank=prev && row.score===prev.score && row.combo===prev.combo ? prev.rank : i+1;
    });
    let mine=rows.find(row=>row.player===player);
    if(!mine){
      mine=e.one('SELECT score,combo FROM rhythm_bests WHERE song=? AND difficulty=? AND player=?',song,difficulty,player);
      if(mine)mine.rank=e.one('SELECT COUNT(*)+1 AS rank FROM rhythm_bests WHERE song=? AND difficulty=? AND (score>? OR (score=? AND combo>?))',song,difficulty,mine.score,mine.score,mine.combo).rank;
    }
    return {rows,mine:mine||null};
  }
}
