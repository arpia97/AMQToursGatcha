import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {OfficialReferenceStore} from '../src/official-reference-store.js';
import {QuizLibraryCore} from '../src/quiz-library.js';
import {compareAmqPlus,compareLocalSources,missingSongList,saveCoverage} from '../src/official-song-coverage.js';

test('coverage counts unique recordings and separates quiz coverage and upload eligibility',async()=>{
  const ref={version:'example',ids:[1,2,-3,4,5,-6,7],ann:{44:4},exact:{'30\ttrack\tsinger':[6,7],'31\ttrack\tsinger':6},loose:{'22\tending\tduo':2}};
  const plus=[[0,[{amqSongId:1},{amqSongId:99,annSongId:100},{amqSongId:99,annSongId:101},
    {amqSongId:88,annSongId:0},{amqSongId:88,annSongId:44}]]];
  const master={recordings:[['Ending!','Duo',22],['Other','Duo',23]],keys:{'a:3':1}};
  const quiz={rows:[{sourceIds:{amqSongIds:['2','5'],annSongIds:[]}}, // Ambiguous; cannot credit both.
    {sourceIds:{amqSongIds:['2']}},{sourceIds:{amqSongIds:['5']}},{sourceIds:{amqSongIds:['5']}}]};
  const {counts,songs}=compareLocalSources(ref,await compareAmqPlus(ref,plus),master,quiz);
  assert.deepEqual(songs,[{id:6,title:'track',artist:'singer',eligible:false},{id:7,title:'track',artist:'singer',eligible:true}]);
  assert.deepEqual(counts,{officialVersion:'example',missing:5,sheets:2,remaining:2,eligible:1,plusOnly:1});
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
  saveCoverage(core,'new',{counts:{remaining:0},songs:[]});
  assert.deepEqual(missingSongList(core),{version:'new',songs:[]});
  assert.equal(db.one("SELECT COUNT(*) AS n FROM library_meta WHERE key LIKE 'host-missing-songs-%'").n,0);
  const store=new OfficialReferenceStore(core);
  const source={masterListId:'20990101000000-1',songMap:{1:{name:'Track',songArtistId:1}},artistMap:{1:{name:'Artist'}},groupMap:{},
    animeMap:{1:{annId:2,songLinks:{OP:[{songId:1,annSongId:10,uploaded:true}]}}}};
  let downloads=0;
  const get=async()=>{downloads++;return Response.json(source,{headers:{etag:'"export-1"'}});};
  const [first,second]=await Promise.all([store.refresh(get),store.refresh(get)]);
  assert.deepEqual(first,second);
  assert.equal(first.changed,true);
  assert.equal(downloads,1);
  const saved=store.status(),snapshot=store.snapshot(saved.revision);
  assert.deepEqual(JSON.parse(snapshot).ids,[1]);
  assert.deepEqual(JSON.parse(snapshot).labels[1],['Track','Artist']);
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
