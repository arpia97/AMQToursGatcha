import {imageControl, tableImageData, copySongImage} from './song-list-image.js';
import {sharedSongFormat,teamSongResult,studioTeamResults} from './play-team-song.js';
import {matchGuessFields,studioTeamsMatch} from './play-mode-rules.js';
import {animeTitlesHTML} from './play-round-ui.js';

export function createSongListDialog(esc,animeTitle){
  let dialog=null,opener=null,rendered='';
  function update(match){
    if(!dialog?.open)return;
    const songs=match.songList||match.history;
    const ngmc=match.mode==='ngmc-ranked',studioTeams=studioTeamsMatch(match),
      cooperative=sharedSongFormat(match.format)||studioTeams&&(match.me!=null||match.teams.length===1);
    const rounds=new Map(match.history.map(row=>[row.index,row.results]));
    const spectator=!match.me;
    const shared=cooperative?'<th>Team Result</th>':ngmc?'<th>Lobby Score</th>':'';
    const scoreHeaders=shared+(spectator||cooperative?'':ngmc?'<th>Your Result</th>':'<th>Your Score</th>');
    const html=songs.length?'<table><thead><tr><th>#</th><th>Anime</th><th>Song</th><th>Artist</th>'+scoreHeaders+'</tr></thead><tbody>'+songs.map(song=>{
      const results=rounds.get(song.index);
      const own=results?.find(player=>player.id===match.me);
      let score;
      if(cooperative){
        const team=results && teamSongResult(studioTeams?studioTeamResults(match,results):results);
        const total=team && Object.keys(team.correct).length;
        const label=!total?'—':total>1?team.earned+' / '+total:team.earned?'✓ Hit':'× Missed';
        score='<td class="sa-lobby-score">'+label+'</td>';
      }else if(ngmc){
        const lobbyScore=results?results.filter(player=>player.correct?.anime).length+'/'+match.players.length:'—';
        const result=own
          ? own.correct?.anime
            ? '<span class="sa-song-result is-correct"><span aria-hidden="true">✓</span> Correct</span>'
            : '<span class="sa-song-result is-incorrect"><span aria-hidden="true">×</span> Incorrect</span>'
          : '—';
        score='<td class="sa-lobby-score">'+lobbyScore+'</td>'+(spectator?'':'<td>'+result+'</td>');
      }else{
        score=spectator?'':'<td>'+(own?own.earned+' / '+(match.teamFields?1:matchGuessFields(match).length):'—')+'</td>';
      }
      return '<tr><td>'+(song.index+1)+'</td><td>'+animeTitlesHTML(song,esc,animeTitle)+'</td><td>'+esc(song.song)+'</td><td>'+esc(song.artist)+'</td>'+score+'</tr>';
    }).join('')+'</tbody></table>':'<p>Songs will appear here after they are revealed.</p>';
    dialog.querySelector('[data-copy-song-image]').disabled = !songs.length || dialog.dataset.copying === 'true';
    if(html!==rendered){dialog.querySelector('.sa-song-list-body').innerHTML=html;rendered=html;}
  }
  function close(){dialog?.close();dialog?.remove();dialog=null;rendered='';opener?.focus({preventScroll:true});}
  return {update,close,open(match){close();opener=document.activeElement;dialog=document.createElement('dialog');dialog.className='sa-song-dialog';dialog.setAttribute('aria-labelledby','sa-song-list-title');dialog.innerHTML='<header><h2 id="sa-song-list-title">Song List</h2><div>'+imageControl+' <button type="button" class="button secondary" data-close>Close</button></div></header><div class="sa-song-list-body"></div>';document.body.append(dialog);dialog.querySelector('[data-close]').onclick=close;
    const current = dialog;
    current.querySelector('[data-copy-song-image]').onclick = async ({currentTarget: button}) => {
      current.dataset.copying = 'true';
      try { await copySongImage(button, tableImageData(current.querySelector('table'), 'Match Song List')); }
      finally { delete current.dataset.copying; }
    };
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();}});dialog.showModal();update(match);}};
}
