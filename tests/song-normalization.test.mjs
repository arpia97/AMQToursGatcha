import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordingGain, setNormalization, setSongVolume} from '../public/song-normalization.js';

function recording(amplitude, leadingSilence=0) {
  const samples=new Float32Array(12000+leadingSilence);
  for(let i=leadingSilence;i<samples.length;i++)samples[i]=amplitude*Math.sin(i*.17);
  return {sampleRate:12000,length:samples.length,numberOfChannels:1,getChannelData:()=>samples};
}
test('loudness matching preserves silence and brings quiet and loud recordings toward the same level',()=>{
  const loud=recordingGain(recording(.7)), quiet=recordingGain(recording(.08));
  assert.ok(loud<1 && quiet>1);
  assert.ok(Math.abs(.7*loud-.08*quiet)<.002);
  assert.ok(Math.abs(loud-recordingGain(recording(.7,6000)))<.002);
  assert.equal(recordingGain(recording(0)),1);
});
test('toggling or muting while a song is loading preserves the chosen volume',async t=>{
  const audio=Object.assign(new EventTarget(),{src:'https://test.invalid/test.mp3',paused:true});
  let finish,requests=0;
  t.mock.method(globalThis,'fetch',async()=>{requests++;return new Response(new Uint8Array(4));});
  const orig=globalThis.OfflineAudioContext;
  globalThis.OfflineAudioContext=class {decodeAudioData(){return new Promise(resolve=>{finish=resolve;});}};
  t.after(()=>{setNormalization(false);if(orig)globalThis.OfflineAudioContext=orig;else delete globalThis.OfflineAudioContext;});
  setSongVolume(audio,.5);
  audio.dispatchEvent(new Event('playing'));assert.equal(requests,0);
  setNormalization(true);await new Promise(r=>setImmediate(r));assert.equal(requests,1);
  setSongVolume(audio,0);finish(recording(.7));await new Promise(r=>setImmediate(r));assert.equal(audio.volume,0);
  setSongVolume(audio,.5);assert.ok(audio.volume<.4);
  setNormalization(false);assert.equal(audio.volume,.5);
  audio.dispatchEvent(new Event('pause'));
});
