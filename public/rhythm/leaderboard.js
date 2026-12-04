const titleCase=s=>s.charAt(0).toUpperCase()+s.slice(1);

export function showLeaderboard(root,{song,difficulty,api,escape,playerId}){
  const dialog=document.createElement('dialog');
  dialog.setAttribute('closedby','any');
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();
  });
  dialog.className='rhythm-leaderboard';
  dialog.setAttribute('aria-labelledby','rhythm-board-title');
  dialog.innerHTML='<header><div><small>Winter Jam leaderboard</small><h2 id="rhythm-board-title">'+escape(song.title)+'</h2></div><form method="dialog"><button class="button secondary">Close</button></form></header><div class="rhythm-difficulties"></div><div data-board aria-live="polite"></div>';
  root.append(dialog);
  const tabs=dialog.querySelector('.rhythm-difficulties'),panel=dialog.querySelector('[data-board]');
  let revision=0;
  async function show(selected){
    const request=++revision;
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.value===selected));
    panel.textContent='Loading scores…';
    try{
      const {rows,mine}=await api('host/rhythm-leaderboard?'+new URLSearchParams({song:song.id,difficulty:selected}));
      if(request!==revision||!dialog.isConnected)return;
      if(!rows.length){panel.textContent='No scores yet for '+titleCase(selected)+'.';return;}
      const entries=rows.map(row=>'<tr'+(row.player===playerId?' class="is-you"':'')+'><td>'+row.rank+'</td><th scope="row">'+escape(row.name)+(row.player===playerId?' · You':'')+'</th><td>'+row.score.toLocaleString()+'</td><td>'+row.combo+'</td></tr>').join('');
      panel.innerHTML='<table><caption>Top 20 · '+escape(titleCase(selected))+'</caption><thead><tr><th>#</th><th>Player</th><th>Score</th><th>Max combo</th></tr></thead><tbody>'+entries+'</tbody></table>';
      if(mine && !rows.some(row=>row.player===playerId)){
        const personal=document.createElement('p');personal.textContent='Your best · #'+mine.rank+' · '+mine.score.toLocaleString()+' points · '+mine.combo+' max combo';panel.append(personal);
      }
    }catch{
      if(request!==revision||!dialog.isConnected)return;
      panel.textContent='Scores could not load. ';
      const retry=document.createElement('button');retry.className='text-button';retry.textContent='Retry';retry.onclick=()=>show(selected);panel.append(retry);
    }
  }
  for(const chart of song.charts){
    const button=document.createElement('button');button.className='tab';button.value=chart.difficulty;
    button.textContent=titleCase(chart.difficulty);button.onclick=()=>show(chart.difficulty);tabs.append(button);
  }
  dialog.addEventListener('close',()=>{revision++;dialog.remove();},{once:true});
  dialog.showModal();void show(difficulty);
}
