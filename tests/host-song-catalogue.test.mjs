import test from 'node:test';
import assert from 'node:assert/strict';
import {HostSongCatalogue} from '../src/host-song-catalogue.js';

test('host song searches respect each anime appearance and keep audio and accepted-answer sources distinct',()=>{
  const data={preferred:[{quiz:{title:'First',artist:'Voice',answers:['First Show'],answerSource:'amq-export'},
    hasAmqPlus:true,multipleAnime:true,titles:['First Show','Second Show'],artistNames:['Soloist'],recordingSource:'AMQ+',amqId:9}],
    ngmcRows:[{annId:800001,annSongId:101,type:'Opening 1'},{annId:800002,annSongId:102,type:'Ending 2'}],
    groups:[[101,102]],sources:['https://naedist.animemusicquiz.com/local.mp3'],extras:new Map(),occurrenceAnime:new Map(),
    linkedAnime:new Map([[800001,{myanimelist:44}]]),animeLabels:new Map([[800001,'First Show'],[800002,'Second Show']]),
    catalogueOnly:[{info:{titles:['Missing'],amqTitle:'Audio missing',hasAmqPlus:true},ids:[],placements:[]}]};
  const meta={anime:{800001:['TV',2011*4,7,42,['Music'],['Band']],800002:['Movie',2021*4+1,8,3,[],[]]},
    songs:{101:['OP','Character',false,false,0],102:['ED','Standard',true,false,85]}};
  const cat=new HostSongCatalogue(data,meta,{songs:{9:[1,2]},names:['','Writer','Arranger']});
  assert.equal(cat.search({anime:'First Show',type:'ED'}).total,0);
  const result=cat.search({artist:'soloist',composer:'writer',arranger:'arranger',genre:'Music',tag:'Band',low:'0',high:'0',from:'2011',to:'2011',
    q:'44',format:'TV',season:'Winter',answer:'AMQ JSON',recording:'AMQ+',rebroadcast:'no',sort:'hardest',facets:'1'});
  assert.equal(result.total,1);
  assert.deepEqual(result.items[0].answers,['AMQ JSON']);
  assert.equal(result.items[0].recording,'AMQ+');
  assert.equal(result.items[0].placement,'Opening 1');
  assert.ok(result.facets.category.includes('Character'));
  assert.equal(cat.search({q:'F',song:'Fir'}).total,2);
  assert.equal(cat.search({song:'Fir',exact:'1'}).total,0);
  assert.equal(cat.search({song:'First',exact:'1',type:'ED',rebroadcast:'yes'}).total,1);
  assert.equal(cat.search({recording:'No audio'}).total,1);
  assert.equal(cat.search({recording:'No audio',low:0}).total,0);
  assert.equal(cat.search({page:999}).page,1);
  assert.equal(cat.search({sort:'easiest'}).items[0].songId,102);
});
