import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {syncReference} from '../tools/sync-official-reference.mjs';

test('the reference publisher handles numeric releases, stale exports, repairs and no-op checks',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'amq-publisher-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const check=n=>syncReference(dir,async(url,options)=>{
    assert.ok(new URL(url).searchParams.has('amqtours'));
    assert.equal(options.cache,'no-store');
    return Response.json({masterListId:'20261219101543-'+n,songMap:{1:{name:'Song',songArtistId:1}},
      animeMap:{2:{annId:2,songLinks:{OP:[{songId:1,annSongId:3,uploaded:true}]}}},artistMap:{1:{name:'Artist'}},groupMap:{}});
  });
  assert.equal(await check(9),true);
  assert.equal(await check(10),true);
  const manifest=join(dir,'manifest.json'),coverage=join(dir,'coverage.json');
  const before=await readFile(manifest,'utf8'),expected=await readFile(coverage,'utf8');
  assert.equal(await check(9),false);
  assert.equal(await check(10),false);
  await assert.rejects(syncReference(dir,async()=>Response.json({})),/full official/);
  assert.equal(await readFile(manifest,'utf8'),before);
  assert.equal(await readFile(coverage,'utf8'),expected);
  await writeFile(coverage,'{}');
  assert.equal(await check(10),true);
  assert.equal(await readFile(coverage,'utf8'),expected);
});
