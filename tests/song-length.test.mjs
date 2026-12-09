import {test} from "node:test";
import assert from "node:assert/strict";
import {mp3HeaderLength, songLength, songLengthText} from "../public/song-length.js";

test("reads MPEG duration frames and declines incomplete or missing metadata", () => {
  const bytes = new Uint8Array(128), head = 10;
  bytes.set([73, 68, 51, 4, 0, 0, 0, 0, 0, 0]);
  bytes.set([255, 251, 144, 0], head);
  bytes.set([88, 105, 110, 103], head + 36);
  const view = new DataView(bytes.buffer);
  view.setUint32(head + 40, 1);
  view.setUint32(head + 44, 4000);
  assert.equal(songLengthText(mp3HeaderLength(bytes)), "1:44");
  assert.equal(mp3HeaderLength(bytes.subarray(0, head + 44)), null);
  view.setUint32(head + 40, 0);
  assert.equal(mp3HeaderLength(bytes), null);
});

test("renders known durations and never queues arbitrary sources for a probe", () => {
  const song = {title:"Theme",artist:"Singer",mal:10};
  assert.match(songLength({...song,duration:96.7},String),/>1:36<\/song-length>/);
  assert.match(songLength(song,String),/>—<\/song-length>/);
  assert.equal(songLength(song,String,{showUnknown:false}), "");
  assert.doesNotMatch(songLength({...song,audio:"https://example.invalid/track.mp3"},String), /data-length-source/);
  assert.match(songLength({...song,audio:"https://eudist.animemusicquiz.com/clip.mp3"},String), /data-length-source/);
});
