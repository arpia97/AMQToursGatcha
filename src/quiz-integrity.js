import { animeGradingKey } from './anime-grading.js';
import { quizRecordingKey } from '../public/quiz-rules.js';

const amqTrack = /^https:\/\/(?:eu|nae|naw)dist\.animemusicquiz\.com\/([a-z0-9_-]+\.mp3)$/i;
const filename = url => amqTrack.exec(url)?.[1];

export function chooseQuizDecoy(songs, pool, rand) {
  const played = new Set(songs.map(s => quizRecordingKey(s.audio)));
  const accepted = new Set(songs.flatMap(s => [...s.answers, ...(s.workingTitles || [])]).map(animeGradingKey));
  const candidates = pool.filter(s => filename(s.audio) && !played.has(quizRecordingKey(s.audio)) &&
    s.answers?.length && s.answers.every(a => animeGradingKey(a) && !accepted.has(animeGradingKey(a))));
  const slots = songs.flatMap((s,i) => filename(s.audio) ? [i] : []);
  if (!candidates.length || !slots.length) return null;
  const song = candidates[rand(candidates.length)];
  return { index: slots[rand(slots.length)], audio: song.audio, title: song.title, answers: song.answers };
}

export function quizTrack(run, i) {
  const song = run.songs[i], mask = run.integrity;
  if (!mask || !filename(song.audio)) return song.audio;
  const file = filename(i === mask.index ? mask.audio : song.audio);
  return 'api/quiz-media/' + file + '?quiz=' + encodeURIComponent(run.quiz) + '&run=' + encodeURIComponent(run.id);
}

export function quizMediaSource(run, path) {
  if (!run?.integrity) return null;
  const index = run.songs.findIndex((_,i) => quizTrack(run,i) === path);
  return index < 0 || !filename(run.songs[index].audio) ? null : run.songs[index].audio;
}

// Reuse a previously downloaded blob only when both the actual and advertised
// recordings match. The browser never receives the inputs to this tag.
export async function quizCacheTags(secret, pairs) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Promise.all(pairs.map(async pair => {
    const bytes = await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify(['quiz-cache-v1',...pair])));
    return Array.from(new Uint8Array(bytes,0,16),v=>v.toString(16).padStart(2,'0')).join('');
  }));
}

// Pool addresses are scoped to the account and contain no AMQ filename or song-list index.
export async function buildQuizAudioPool(secret, player, quiz, version, sources) {
  const amq = sources.filter(source => filename(source));
  const tags = await quizCacheTags(secret, amq.map(source => ['pool',player,quiz,source]));
  const byTag = new Map(), bySource = new Map();
  amq.forEach((source,i) => {
    byTag.set(tags[i],source);
    bySource.set(source,'api/quiz-media/'+tags[i]+'.mp3?quiz='+encodeURIComponent(quiz)+'&pool=1');
  });
  // Sorting opaque IDs prevents the preload order from mirroring the public song list.
  const urls = sources.map(source => bySource.get(source) || source).sort();
  return { version, urls, bySource, byTag };
}

export async function streamQuizTrack(source, region, request, fetcher = fetch) {
  const file = filename(source);
  if (!file || !['EU','NAE','NAW'].includes(region)) return new Response(null,{status:404});
  const headers = new Headers();
  const range = request.headers.get('Range');
  if (range) headers.set('Range',range);
  const upstream = await fetcher('https://' + region.toLowerCase() + 'dist.animemusicquiz.com/' + file, {
    headers, redirect:'manual', method:request.method, signal:request.signal
  });
  if (![200,206,416].includes(upstream.status)) {
    await upstream.body?.cancel();
    return new Response(null,{status:502});
  }
  const out = new Headers({'Cache-Control':'private, no-store','Content-Type':'audio/mpeg','X-Content-Type-Options':'nosniff'});
  for (const key of ['Content-Range','Content-Length','Accept-Ranges']) {
    if (upstream.headers.has(key)) out.set(key,upstream.headers.get(key));
  }
  return new Response(upstream.body,{status:upstream.status,headers:out});
}

export function quizDecoyHit(player, quiz, run) {
  const mask = run.integrity;
  if (!mask || run.preview) return null;
  const answer = run.answers[mask.index];
  if (!answer || answer.correct || answer.skipped || answer.timedOut) return null;
  const guess = animeGradingKey(answer.submittedAnswer);
  if (!guess || !mask.answers.some(a => animeGradingKey(a) === guess)) return null;
  return { player, quiz, run:run.id, round:mask.index+1, at:answer.receivedAt,
    answer:answer.submittedAnswer, decoy:mask.title || mask.answers[0], played:run.songs[mask.index].title };
}
