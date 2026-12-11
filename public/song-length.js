import {mp3HeaderLength} from './mp3-duration.js';
import {hasMultipleSongTypes, songPlaybackSource} from './song-playback-source.js';
export {mp3HeaderLength};

const storageKey = "amqtours-song-lengths";
const limit = 600;
const saved = new Map();
const observing = new Set();
const visible = new Set();
let active = 0;
let saveTimer;
try {
  for (const [key, seconds] of JSON.parse(localStorage.getItem(storageKey) || "[]")) {
    if (validLength(seconds) && typeof key === "string") saved.set(key, seconds);
  }
} catch {}

function validLength(seconds) {
  return Number.isFinite(seconds) && seconds >= 1 && seconds < 86400;
}

export function songLengthText(seconds) {
  if (!validLength(seconds)) return "—";
  const rounded = Math.floor(seconds);
  return Math.floor(rounded / 60) + ":" + String(rounded % 60).padStart(2, "0");
}

export function songLengthKey(song) {
  const title = song?.title || song?.song;
  if (!title || !song.artist) return "";
  const fold = value => String(value).normalize("NFKC").trim().toLowerCase();
  const identity = [fold(title), fold(song.artist), Number(song.anime?.[0]?.mal || song.posterIds?.[0] || song.mal) || 0];
  if (hasMultipleSongTypes(song)) identity.push("merged");
  return JSON.stringify(identity);
}

function durationSource(value) {
  return typeof value === "string" && /^https:\/\/(?:eu|nae|naw)dist\.animemusicquiz\.com\/[\w-]+\.mp3$/i.test(value) ? value : "";
}

export function songLength(song, escape, { showUnknown = true } = {}) {
  const key = songLengthKey(song);
  const seconds = !hasMultipleSongTypes(song) && validLength(song?.duration) ? song.duration : saved.get(key);
  if (!key || (!showUnknown && !validLength(seconds))) return "";
  const source = durationSource(song.audio) ? songPlaybackSource(song) : "";
  const label = songLengthText(seconds);
  return '<song-length data-length-key="'+escape(key)+'"'+
    (source && !validLength(seconds) ? ' data-length-source="'+escape(source)+'"' : "")+
    ' title="'+(label==="—"?"Recording length unavailable":"Recording length")+'">'+label+'</song-length>';
}

export function rememberSongLength(song, seconds) {
  remember(songLengthKey(song), seconds);
}

function remember(key, seconds) {
  if (!key || !validLength(seconds)) return;
  seconds = Math.floor(seconds);
  if (saved.get(key) === seconds) return;
  saved.delete(key);
  saved.set(key, seconds);
  if (saved.size > limit) saved.delete(saved.keys().next().value);
  for (const element of observing) if (element.dataset.lengthKey === key) paint(element);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(storageKey, JSON.stringify([...saved])); } catch {}
  }, 350);
}

function paint(element) {
  const seconds = saved.get(element.dataset.lengthKey);
  if (!validLength(seconds)) return;
  element.textContent = songLengthText(seconds);
  element.title = "Recording length";
}

async function readLength(source) {
  const response = await fetch(source, {
    headers: { Range: "bytes=0-4095" }, credentials: "omit", cache: "force-cache",
    signal: AbortSignal.timeout(3500),
  });
  const size = Number(response.headers.get("content-length"));
  if (response.status !== 206 || !size || size > 4096) {
    await response.body?.cancel();
    return null;
  }
  return mp3HeaderLength(new Uint8Array(await response.arrayBuffer()));
}

const samples = new Map();
function loadVisible() {
  for (const element of visible) {
    if (active >= 2) return;
    visible.delete(element);
    const key = element.dataset.lengthKey;
    const source = element.dataset.lengthSource;
    if (!source || saved.has(key)) continue;
    if (samples.has(source)) {
      remember(key, samples.get(source));
      continue;
    }
    active++;
    samples.set(source, null);
    if (samples.size > limit) samples.delete(samples.keys().next().value);
    void readLength(source).then(seconds => {
      samples.set(source, seconds);
      if (!seconds) return;
      remember(key, seconds);
      for (const node of observing) {
        if (node.dataset.lengthSource === source) remember(node.dataset.lengthKey, seconds);
      }
    }).catch(() => {}).finally(() => {
      active--;
      loadVisible();
    });
  }
}

if (globalThis.customElements && !customElements.get("song-length")) {
  const observer = globalThis.IntersectionObserver && new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting) visible.add(target);
      else visible.delete(target);
    }
    loadVisible();
  });
  customElements.define("song-length", class extends HTMLElement {
    connectedCallback() {
      observing.add(this);
      if (this.textContent === "—") {
        paint(this);
        if (this.dataset.lengthSource) observer?.observe(this);
      }
    }
    recordLength(seconds) { remember(this.dataset.lengthKey, seconds); }
    disconnectedCallback() {
      observing.delete(this);
      visible.delete(this);
      observer?.unobserve(this);
    }
  });
}
