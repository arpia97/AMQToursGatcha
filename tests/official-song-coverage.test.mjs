import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {OfficialReferenceStore} from '../src/official-reference-store.js';
import {QuizLibraryCore} from '../src/quiz-library.js';
import {compareSongCoverage,coverageSongPage,missingSongList,saveCoverage} from '../src/official-song-coverage.js';
import {indexQuizRecordings} from '../src/master-song-answers.js';
import {compactLibrarySong} from '../public/quiz-library-data.js';

test('report separates missing recordings, video-only and metadata-only entries, and dedupes Play-only sources',async()=>{
  const mp3=name=>'https://naedist.animemusicquiz.com/'+name+'.mp3';
  const ref={version:'example',ids:[1,2,-3,4,5,-6,7,-8],ann:{44:4},exact:{'30\ttrack\tsinger':[6,7]},
    loose:{'22\tending\tduo':2},notUploaded:[3,6],dubOnly:[8],
    labels:{6:['Old song','Singer','Chanting',[30]],7:['New song','Singer','Standard',[30,31]]},
    animeNames:{30:['Anime title','English title'],31:['Sequel']}};
  const plus=[[0,[{amqSongId:1,audio:mp3('one')},
    {amqSongId:99,annSongId:100,title:'Early release',audio:mp3('early'),titles:['Future anime']},
    {amqSongId:99,annSongId:101,title:'Early release',audio:mp3('early')},
    {amqSongId:98,annSongId:98,title:'AMQ+ exclusive',audio:mp3('exclusive')},
    compactLibrarySong({annSongId:44,songName:'Video song',HQ:'big.webm'}),
  ]]];
  const master={records:[[0,'Show'],[0,'Show'],[0,'Future anime']],recordings:[
    ['Ending!','Duo',22,'Ending 1','sheet.mp3'],['Other','Duo',23],['Early release','Artist',24,'Opening 1','early.mp3']
  ],keys:{'a:3':1,'a:99':2,'f:early.mp3':2}};
  const quizzes=indexQuizRecordings([
    {audio:mp3('quiz'),sourceIds:{amqSongIds:['5']}},
    {audio:mp3('early'),title:'Early release',sourceIds:{amqSongIds:[99]}},
    {audio:mp3('independent'),title:'Quiz exclusive',answers:['Outside']},
  ]);
  const {counts,songs,audio,extras}=await compareSongCoverage(ref,plus,master,quizzes,{44:['IN','Instrumental']});
  assert.deepEqual(songs.map(row=>[row.id,row.reason]),[[8,'dub-only'],[7,'not-imported'],[6,'no-upload']]);
  assert.equal(songs.find(row=>row.id===7).anime,'Anime title · Sequel');
  assert.ok(songs.find(row=>row.id===7).names.includes('English title'));
  assert.deepEqual(audio.map(row=>[row.id,row.reason,row.category]),[[3,'no-mp3',''],[4,'video-only','Instrumental']]);
  assert.deepEqual(extras.map(row=>[row.title,row.sources]),[
    ['Early release',['Published Quizzes','Google Sheets']],['Quiz exclusive',['Published Quizzes']]
  ]);
  assert.deepEqual(counts,{officialVersion:'example',missing:6,sheets:2,remaining:3,eligible:1,plusOnly:0,noPlayableAudio:2,playOnly:2});
});

test('host refresh publishes the new reference once and retains it after failed or conditional requests',async()=>{
  const sql=new DatabaseSync(':memory:');
  const db={
    run:(query,...args)=>sql.prepare(query).run(...args),
    all:(query,...args)=>sql.prepare(query).all(...args),
    one:(query,...args)=>sql.prepare(query).get(...args),
    tx:action=>{sql.exec('BEGIN');try{action();sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}},
  };
  const core=new QuizLibraryCore(db,null);
  const songs=Array.from({length:405},(_,i)=>({id:i+1,title:'Song '+i,artist:'Artist',eligible:i%2===0}));
  saveCoverage(core,'old',{counts:{remaining:songs.length},songs});
  assert.deepEqual(missingSongList(core),{version:'old',songs});
  const extras=[{title:'Éarly',anime:'Series',names:['Alternate Anime'],artist:'Duo',category:'Character',id:99,sources:['Google Sheets']}];
  saveCoverage(core,'new',{counts:{remaining:0},songs:[],audio:[{id:100,title:'Clip',reason:'video-only',category:'Chanting'}],extras});
  assert.deepEqual(missingSongList(core),{version:'new',songs:[]});
  assert.deepEqual(coverageSongPage(core,{list:'extras',anime:'alternate',category:'character',source:'Google Sheets',id:'99'}).songs,extras);
  assert.equal(coverageSongPage(core,{list:'extras',category:'standard'}).total,0);
  const gaps=coverageSongPage(core,{reason:'video-only',facets:true});
  assert.deepEqual(gaps.facets,{categories:['Chanting'],statuses:['video-only']});
  assert.equal(gaps.songs[0].id,100);
  assert.equal(db.one("SELECT COUNT(*) AS n FROM library_meta WHERE key LIKE 'host-missing-songs-%'").n,0);
  const store=new OfficialReferenceStore(core);
  const source={masterListId:'20990101000000-1',songMap:{1:{name:'Track',songArtistId:1}},artistMap:{1:{name:'Artist'}},groupMap:{},
    animeMap:{1:{annId:2,mainNames:{JA:'Original Anime',EN:'English Anime'},songLinks:{OP:[{songId:1,annSongId:10,uploaded:true}]}}}};
  let downloads=0;
  const get=async()=>{downloads++;return Response.json(source,{headers:{etag:'"export-1"'}});};
  const [first,second]=await Promise.all([store.refresh(get),store.refresh(get)]);
  assert.deepEqual(first,second);
  assert.equal(first.changed,true);
  assert.equal(downloads,1);
  const saved=store.status(),snapshot=store.snapshot(saved.revision);
  assert.deepEqual(JSON.parse(snapshot).ids,[1]);
  assert.deepEqual(JSON.parse(snapshot).labels[1],['Track','Artist','',[2]]);
  assert.deepEqual(JSON.parse(snapshot).animeNames[2],['Original Anime','English Anime']);
  const checked=await store.refresh(async(_,options)=>{
    assert.equal(options.headers['If-None-Match'],'"export-1"');
    return new Response(null,{status:304});
  });
  assert.equal(checked.changed,false);
  await assert.rejects(store.refresh(async()=>Response.json({...source,animeMap:{}})),/incomplete/);
  assert.equal(store.status().revision,saved.revision);
  assert.equal(store.snapshot(saved.revision),snapshot);
  const mirrored={...JSON.parse(snapshot),version:'20990102000000-2'};
  const revision=createHash('sha256').update(JSON.stringify(mirrored)).digest('hex');
  const manifest={version:mirrored.version,revision,sourceCheckedAt:1700000000000};
  let mirrorDownloads=0;
  const mirror=async url=>{
    if(url.includes('animemusicquiz.com'))return new Response('forbidden',{status:403});
    if(url.endsWith('manifest.json'))return Response.json(manifest);
    mirrorDownloads++;
    return Response.json(mirrored);
  };
  const recovered=await store.refresh(mirror);
  assert.equal(recovered.source,'mirror');
  assert.equal(recovered.sourceCheckedAt,manifest.sourceCheckedAt);
  assert.equal(recovered.changed,true);
  assert.deepEqual(JSON.parse(store.snapshot(revision)),mirrored);
  assert.equal((await store.refresh(mirror)).changed,false);
  assert.equal(mirrorDownloads,1);
  manifest.revision='a'.repeat(64);
  await assert.rejects(store.refresh(mirror),/checksum/);
  assert.equal(store.status().revision,revision);
  sql.close();
});
