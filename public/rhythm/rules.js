const windows = [30, 60, 95, 130, 175];
export const grades = ['Perfect', 'Great', 'Good', 'OK', 'Meh', 'Miss'];
const points = [300, 250, 200, 100, 50, 0];
export const hitWindow = windows.at(-1);
export function judge(offset) {
  const grade = windows.findIndex(limit => Math.abs(offset) <= limit);
  return grade < 0 ? grades.length - 1 : grade;
}

// Each hold keeps its head grade when completed. Cap the grace period for short holds.
export function createRun(chart) {
  const lanes = Array.from({length:4}, () => []);
  const notes = chart.notes.map(([lane, start, end = start]) => {
    const note = {lane,start,end,done:false,head:null};
    lanes[lane].push(note);
    return note;
  });
  const cursor = [0,0,0,0];
  const run = {notes, combo:0, best:0, earned:0, score:0, completed:0, counts:grades.map(()=>0), last:null};
  const current = lane => lanes[lane][cursor[lane]];
  function finish(note, grade, time) {
    note.done = true;
    cursor[note.lane]++;
    run.counts[grade]++;
    run.completed++;
    run.completedAt=time;
    run.combo = points[grade] ? run.combo+1 : 0;
    run.best = Math.max(run.best,run.combo);
    run.earned += points[grade];
    run.score = Math.round(1_000_000 * run.earned / (notes.length*300));
    if (note.head===null || grade===5) run.last = {grade,time};
  }
  function advance(time) {
    // Resolve simultaneous lane activity in chart order, independent of frame rate or replay speed.
    for (;;) {
      let next, earliest=Infinity;
      for(let lane=0;lane<4;lane++){
        const note=current(lane);
        if(!note)continue;
        const due=note.head===null ? note.start+hitWindow+1 : note.end;
        if(due<=time && due<earliest){next=note;earliest=due;}
      }
      if(!next)return;
      finish(next,next.head??5,time);
    }
  }
  run.advance = advance;
  run.press = (lane,time) => {
    advance(time);
    const note = current(lane);
    if (!note || note.head!==null) return;
    const grade = judge(time-note.start);
    if (grade===5) return;
    if (note.end===note.start) finish(note,grade,time);
    else { note.head=grade; run.last={grade,time}; }
  };
  run.release = (lane,time) => {
    advance(time);
    const note=current(lane);
    if (note?.head!=null) {
      const graceMs=Math.min(150,(note.end-note.start)/4);
      finish(note,time<note.end-graceMs ? 5 : note.head,time);
    }
  };
  return run;
}
