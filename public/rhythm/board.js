const names = [
  ...['1','2'].flatMap(n=>['','H','L','T'].map(part=>'mania-note'+n+part)),
  ...['1','2','1D','2D'].map(n=>'mania-key'+n),
  ...['300g-2','300','200','100','50','0'].map(n=>'mania-hit'+n),
  ...Array.from({length:10},(_,i)=>'combo-'+i)
];
let cached;
export function loadSkin() {
  cached ??= Promise.all(names.map(async name=>{
    const image=new Image();
    image.src=new URL('./beach/'+name+'.png',import.meta.url);
    await image.decode();
    return [name,image];
  })).then(Object.fromEntries).catch(error=>{cached=null;throw error;});
  return cached;
}
const sprites = ['300g-2','300','200','100','50','0'];
export function drawBoard(canvas,skin,run,time,pressed,scrollSpeed,laneLabels='DFJK') {
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if (!w || !h) return;
  const dpr=Math.min(window.devicePixelRatio || 1,2);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  const ctx=canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  const width=w/4, line=h-44, speed=line*scrollSpeed/1100, noteHeight=Math.min(width*.48,32);
  ctx.fillStyle='#0e1117';ctx.fillRect(0,0,w,h);
  for(let lane=0;lane<4;lane++){
    ctx.fillStyle=pressed[lane].size?'#20333e':lane%2?'#13171f':'#10131a';
    ctx.fillRect(lane*width+1,0,width-2,h);
    const style=lane===0||lane===3?'1':'2';
    const down=pressed[lane].size>0;
    ctx.drawImage(skin['mania-key'+style+(down?'D':'')],0,down?60:56,64,24,lane*width,line-3,width,Math.min(20,width*.25));
    ctx.fillStyle='#adb4bf';ctx.textAlign='center';ctx.font='600 12px system-ui';
    ctx.fillText(laneLabels[lane],(lane+.5)*width,h-8,width-4);
  }
  for(const note of run.notes){
    if(note.done)continue;
    const y=line-(note.start-time)*speed;
    if(y < -noteHeight)break;
    const head=note.head===null?y:line;
    const x=note.lane*width,style=note.lane===0||note.lane===3?'1':'2';
    const image='mania-note'+style;
    if(note.end>note.start){
      const tail=line-(note.end-time)*speed;
      const top=Math.max(-noteHeight,tail);
      ctx.drawImage(skin[image+'L'],x,top,width,Math.max(1,head-top));
      if(tail>=-noteHeight){
        // Both cap sprites point down in this skin. Mirror the tail around its join with the body.
        ctx.save();
        ctx.translate(x,tail);
        ctx.scale(1,-1);
        ctx.drawImage(skin[image+'T'],0,-noteHeight/2,width,noteHeight);
        ctx.restore();
      }
      ctx.drawImage(skin[image+'H'],x,head-noteHeight/2,width,noteHeight);
    }else ctx.drawImage(skin[image],x,head-noteHeight/2,width,noteHeight);
  }
  function digits(value,y,size) {
    const str=String(value), dw=size*40/62;
    [...str].forEach((n,i)=>ctx.drawImage(skin['combo-'+n],(w-dw*str.length)/2+i*dw,y,dw,size));
  }
  digits(run.score,12,22);
  if(run.combo)digits(run.combo,h*.29,28);
  if(run.last && time-run.last.time<460){
    const size=Math.min(w*.72,200);
    ctx.drawImage(skin['mania-hit'+sprites[run.last.grade]],(w-size)/2,h*.39-size*.20,size,size*200/360);
  }
}
