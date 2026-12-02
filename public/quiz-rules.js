import {recordingTitles} from './music-titles.js';
import { mergeQuizAnswerFields, quizAnswerIndex } from "./quiz-answer-index.js";
export const QUIZ_SONG_MS = 20000;
export const QUIZ_LEAD_IN_MS = 2000;
export const QUIZ_ANSWER_GRACE_MS = 1000;
export const QUIZ_LENGTH = 20;
export const SONG_TYPE_LENGTH = 100;
export const SONG_TYPE_QUIZZES = ['OP','ED','IN'].flatMap(type =>
  ['all','easy','hard'].map(difficulty => ({
    id:'song-type-'+type.toLowerCase()+'-'+difficulty, type, difficulty,
    name:type+' · '+({all:'All songs',easy:'Easy',hard:'Hard'})[difficulty], category:'song-type', published:1,
  }))
).concat({id:'song-type-in-chanting',type:'IN',difficulty:'chanting',name:'Chanting only',category:'song-type',published:1});
export const songTypeQuiz = id => SONG_TYPE_QUIZZES.find(q=>q.id===id);
export const YEAR_QUIZ_LENGTH = 30;
export const YEAR_QUIZ_CREDITS_PER_POINT = 30;
export const YEAR_QUIZ_PERFECT_BONUS = 100;
export const QUIZ_CATEGORIES = Object.freeze(["singers", "composers", "franchise"]);
export const quizCategoryLabel = (category) =>
  ({ singers: "Singers", composers: "Composers", franchise: "Franchise" })[category] || "Singers";
export const QUIZ_MILESTONES = Object.freeze([
  { score: 5, credits: 100 },
  { score: 10, credits: 300 },
  { score: 15, credits: 500 },
  { score: 20, credits: 1000 },
]);
export const quizAnswerKey = (s) =>
  String(s || "")
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/\s+/g, " ");
// AMQ and AMQ+ spellings sharing an anime ID. Keep edition punctuation and
// ambiguous pairs such as Candy Boy / Candy☆Boy distinct.
const starAliases = new Map([
  // Both star spellings have exactly the same owners (ANN 327, 492, 7163).
  ["kimagure orange★road", "kimagure orange☆road"],
  ["kaminari boy pikkari★bee", "kaminari boy pikkaribee"],
  ["mad★bull 34", "mad bull 34"],
  ["magical☆shopping arcade abenobashi", "magical shopping arcade abenobashi"],
  ["magical★taruruuto-kun", "magical taruruuto-kun"],
  ["transformers: the☆headmasters", "transformers: the headmasters"],
  ["the☆ultraman", "the ultraman"],
  ["kirameki☆project", "kirameki project"],
  ["lucky☆star", "lucky star"],
  ["shakotan★boogie", "shakotan boogie"],
  ["lovely★complex", "lovely complex"],
  ["lucky☆star ova", "lucky star ova"],
  ["miracle☆train: oedo-sen e youkoso", "miracle train: oedo-sen e youkoso"],
  ["kaitou tenshi twin angel: kyun kyun☆tokimeki paradise!!", "kaitou tenshi twin angel: kyun kyun tokimeki paradise!!"],
  ["chibi☆devi!", "chibi devi!"],
  ["musekinin galaxy☆tylor", "musekinin galaxy tylor"],
  ["the irresponsible galaxy☆tylor", "the irresponsible galaxy tylor"],
  ["hatena☆illusion", "hatena illusion"],
  ["skate-leading☆stars", "skate-leading stars"],
  ["hetalia world★stars", "hetalia world stars"],
]);
const compactStarAliases = new Map([...starAliases].map(([a,b])=>[a.replace(/\s/g,''), b.replace(/\s/g,'')]));
export function animeAnswerKey(value, compact = false) {
  return normalizedAnimeAnswerKey(quizAnswerKey(value),compact);
}
export function normalizedAnimeAnswerKey(key,compact=false) {
  if (compact) {
    const joined = key.replace(/\s/g,'');
    return compactStarAliases.get(joined) ?? joined;
  }
  return starAliases.get(key) ?? key;
}
export function quizReward(previous, score, category = "singers") {
  const year = category === "year";
  const maxScore = year ? YEAR_QUIZ_LENGTH : category === "song-type" ? SONG_TYPE_LENGTH : QUIZ_LENGTH;
  if (
    !Number.isInteger(score) ||
    score < 0 ||
    score > maxScore ||
    !Number.isInteger(previous) ||
    previous < 0 ||
    previous > maxScore
  )
    throw Error("Invalid quiz score.");
  const best = Math.max(previous, score);
  if (category === "song-type") return {best, improvement:(best-previous)*50, milestones:0};
  if (year)
    return {
      best,
      improvement: (best - previous) * YEAR_QUIZ_CREDITS_PER_POINT,
      milestones: best === maxScore && previous < maxScore ? YEAR_QUIZ_PERFECT_BONUS : 0,
    };
  return {
    best,
    improvement: category === "franchise" ? 0 : (best - previous) * 50,
    milestones: category === "franchise" ? 0 : QUIZ_MILESTONES.filter(
      (m) => m.score > previous && m.score <= best,
    ).reduce((s, m) => s + m.credits, 0),
  };
}
export function quizRarity(score = 0) {
  return (
    [
      [20, "AG"],
      [18, "Ubers"],
      [15, "SSS"],
      [13, "SS"],
      [10, "S"],
      [8, "A"],
      [5, "B"],
      [3, "C"],
    ].find(([n]) => score >= n)?.[1] || "D"
  );
}
export function songIsDub(song) {
  return [song, song?.songInfo].some(meta => meta &&
    ([meta.isDub, meta.dub].some(flag => flag === true || flag === 1) ||
      /^dub(?:bed)?$/i.test(String(meta.songCategory ?? '').trim())));
}

export function validQuizAudio(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.pathname.toLowerCase().endsWith(".mp3")
      ? u.href
      : null;
  } catch {
    return null;
  }
}
// AnisongDB exports AMQ mirror filenames, while saved pools keep full HTTPS URLs.
export function resolveQuizAudio(value) {
  if (typeof value !== "string") return null;
  const link = value.trim();
  return validQuizAudio(
    /^[a-z0-9_-]+\.mp3$/i.test(link)
      ? "https://naedist.animemusicquiz.com/" + link
      : link,
  );
}
// This file returns 404 on all three AMQ mirrors. Keep its metadata and allow
// a replacement upload with a different audio URL to become eligible immediately.
export function unavailableQuizAudio(audio) {
  return /^https:\/\/(?:eu|nae|naw)dist\.animemusicquiz\.com\/mdp2f8\.mp3(?:[?#].*)?$/i.test(audio);
}
// AMQ serves the same recording filename from several regional mirrors.
export function quizRecordingKey(audio) {
  const match = /^https:\/\/(?:eu|nae|naw)dist\.animemusicquiz\.com\/([a-z0-9_-]+\.mp3)(?:[?#].*)?$/i.exec(audio);
  return match ? "amq:" + match[1] : audio;
}
export function quizRowAudio(row) {
  return [row.audio,row.audioUrl,row.audio_url,row.mp3,row.songLink,row.videoUrl]
    .map(resolveQuizAudio).find(Boolean)||null;
}
export function quizImportRows(input) {
  const rows = Array.isArray(input) ? input : input?.songs;
  if (!Array.isArray(rows) || rows.length > 2000)
    throw Error("Upload AnisongDB or AMQ JSON with at most 2,000 songs.");
  return rows.map((row) => {
    const info = row?.songInfo;
    if (!info || typeof info !== "object" || Array.isArray(info)) return row;
    return {
      ...row,
      annId: row.annId ?? info.annId ?? info.siteIds?.annId,
      annSongId: row.annSongId ?? info.annSongId ?? info.siteIds?.annSongId,
      amqSongId: row.amqSongId ?? info.amqSongId,
      songName: row.songName ?? info.songName,
      artist: row.songArtist ?? row.artist ?? info.artist,
      audio: [
        row.audio,
        row.audioUrl,
        row.audio_url,
        row.mp3,
        row.songLink,
        row.songLinks?.primary,
        row.songLinks?.playedSrc,
        row.songLinks?.catboxAudio,
        info.audio,
        info.audioUrl,
        info.mp3,
        row.videoUrl,
        info.videoUrl,
      ]
        .map(resolveQuizAudio)
        .find(Boolean),
    };
  });
}
export function prepareQuizSongs(input, master, library = {}, sheetAnswers = new Map(), quizAnswers = new Map(), uploadedAnswers = new Map()) {
  const rows = quizImportRows(input);
  if (!master?.animeMap)
    throw Error("AMQ's answer database is unavailable. No pool was changed.");
  const indexer = quizAnswerIndex(master,library.songs||[]);
  const songs = [],
    rejected = [],
    seen = new Map();
  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      rejected.push({ row: index + 1, reason: "Invalid song record" });
      continue;
    }
    const audio = quizRowAudio(row);
    const resolved = indexer.resolve(row);
    const titles=sheetAnswers.get(audio)??quizAnswers.get(audio);
    if (resolved.answerSource !== "amq-export") {
      const uploaded = uploadedAnswers.get(audio);
      if (uploaded?.length) {
        Object.assign(resolved,{answers:uploaded,workingTitles:uploaded,verifiedTitles:[],answerSource:"saved-amq-export"});
      } else if (titles) {
        const accepted = [...new Set([...titles,...resolved.verifiedTitles])];
        Object.assign(resolved,{answers:accepted,workingTitles:accepted,answerSource:sheetAnswers.has(audio)?"amq-master-sheet":"published-quiz"});
      }
    }
    if (!audio || !resolved.answers.length) {
      rejected.push({
        row: index + 1,
        reason: !audio ? "No HTTPS MP3" : "Anime/song ID not found in AMQ",
      });
      continue;
    }
    const answers = resolved.answers;
    const recording = quizRecordingKey(audio);
    const previous = seen.get(recording);
    if (previous) {
      if (songIsDub(row)) previous.isDub = true;
      Object.assign(previous, mergeQuizAnswerFields(previous,resolved));
      for (const kind of Object.keys(previous.sourceIds))
        previous.sourceIds[kind] = [
          ...new Set([
            ...previous.sourceIds[kind],
            ...resolved.sourceIds[kind],
          ]),
        ];
      continue;
    }
    if (!answers.length) {
      rejected.push({ row: index + 1, reason: "No accepted AMQ titles" });
      continue;
    }
    songs.push({
      id: String(row.annSongId ?? row.amqSongId ?? row.songId ?? index),
      audio,
      ...(resolveQuizAudio(row.videoUrl) &&
      resolveQuizAudio(row.videoUrl) !== audio
        ? { alternatives: [resolveQuizAudio(row.videoUrl)] }
        : {}),
      answers,
      sourceIds: resolved.sourceIds,
      ...(resolved.verifiedTitles.length ? {verifiedTitles:resolved.verifiedTitles} : {}),
      workingTitles: resolved.workingTitles,
      answerSource:resolved.answerSource,
      ...recordingTitles(row),
      title: String(row.songName || row.songTitle || "Unknown Song").slice(
        0,
        200,
      ),
      artist: String(row.songArtist || row.artist || "").slice(0, 200),
      type: String(row.songType||row.songInfo?.type||'').slice(0,80),
      ...(songIsDub(row) ? {isDub:true} : {}),
    });
    seen.set(recording, songs.at(-1));
  }
  return { songs, rejected, masterListId: String(master.masterListId || "")+(library.version?' + '+library.version:'') };
}
