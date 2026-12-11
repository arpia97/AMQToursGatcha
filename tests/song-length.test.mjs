import {test} from "node:test";
import assert from "node:assert/strict";
import {songPlaybackSource} from "../public/song-playback-source.js";
import {mp3Duration} from "../src/play-mp3.js";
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

test("only merged song playback requests a length-based source", () => {
  const audio = "https://naedist.animemusicquiz.com/recording.mp3";
  const anime = [{mal: 1, types: ["OP"]}, {mal: 2, types: ["ED"]}];
  assert.equal(songPlaybackSource({audio, anime: anime.slice(0, 1)}), audio);
  assert.equal(songPlaybackSource({audio, anime: "Quiz song answer"}), audio);
  for (const song of [{audio, anime}, {audio, mergedAudio: true}]) {
    const url = new URL(songPlaybackSource(song));
    assert.ok(url.pathname.endsWith("/api/songbook-audio/recording.mp3"));
    assert.equal(url.searchParams.get("region"), "nae");
  }
});

test("constant bitrate audio duration accounts for bitrate as well as file size", () => {
  const audio = new Uint8Array(417 * 4);
  for (let start = 0; start < audio.length; start += 417) audio.set([255, 251, 144, 0], start);
  assert.equal(mp3Duration(audio, 1440000), 90);
  audio[417 + 2] = 160;
  assert.equal(mp3Duration(audio, 1440000), null);
});
