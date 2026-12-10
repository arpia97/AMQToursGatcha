import {quizRecordingKey, unavailableQuizAudio, songTypeQuiz} from '../public/quiz-rules.js';
import {practiceAnimeAnswers} from './anime-grading.js';
import {quizCacheTags, streamPoolRecording} from './quiz-integrity.js';
import {quizLibraryRequest} from './quiz-library-actor.js';
import {practicePageSize as size} from './quiz-practice-page.js';
function fail(message,status=400){throw Object.assign(Error(message),{status});}

export async function practiceResponse(game,session,url,request){
  if(!session) fail('Sign in to practice.',401);
  game.engine.assertAccountUnlocked(session.player);
  const p=url.searchParams, id=p.get('quiz')||'', single=url.pathname.endsWith('-audio');
  const raw=p.get('offset')||'0', offset=Number(raw), region=p.get('region')||'EU';
  if(!id || id.length>100 || !/^\d{1,7}$/.test(raw) || !['EU','NAE','NAW'].includes(region)) fail('Invalid practice selection.');
  let data;
  if(songTypeQuiz(id) || /^year-\d{4}$/.test(id)){
    const type=songTypeQuiz(id);
    data=await quizLibraryRequest(game.env,type?'/song-type-quiz':'/year-quiz',{
      ...(type?{id}:{year:Number(id.slice(5))}),practice:{offset,single}
    });
    if(!data?.rows) fail('The quiz library is warming up. Try again.',503);
  }else{
    const quiz=game.engine.quiz.definition(id,session.player);
    const limit=single?1:size+1;
    const records=game.engine.all('SELECT data FROM quiz_songs WHERE quiz=? ORDER BY id LIMIT ? OFFSET ?',id,limit,offset);
    data={version:String(quiz.updated),more:records.length>size,rows:records.slice(0,single?1:size).map(r=>JSON.parse(r.data))};
  }
  if((single||offset>0) && p.get('v')!==data.version) fail('This pool changed. Reopen Practice to refresh it.',409);
  if(single){
    const source=data.rows[0]?.audio;
    if(!source||unavailableQuizAudio(source))fail('Recording unavailable.',404);
    return streamPoolRecording(source,region,request);
  }
  const valid=data.rows.map((song,i)=>({song,index:offset+i})).filter(({song})=>song.audio&&!unavailableQuizAudio(song.audio));
  if(!game.env.HOST_TOKEN)fail('Practice audio is temporarily unavailable.',503);
  const ids=await quizCacheTags(game.env.HOST_TOKEN,valid.map(({song})=>['practice-recording',quizRecordingKey(song.audio)]));
  return Response.json({version:data.version,next:data.more?offset+size:null,songs:valid.map(({song,index},i)=>({
    id:ids[i],index,title:song.title,artist:song.artist,type:song.type||'',answers:practiceAnimeAnswers(song.answers||[])
  }))},{headers:{'Cache-Control':'private, no-store'}});
}
