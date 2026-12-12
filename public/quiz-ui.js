import {openPracticeSetup} from './quiz-practice-setup.js?v=center-close';
import {createPracticePlayer} from './quiz-practice-player.js?v=punctuation';
import {practiceType} from './quiz-practice-rules.js';
import {setSongVolume} from './song-normalization.js';
import {gameplayVolume,musicVolume,setMusicVolume} from './music-volume.js';
import {songTypeDirectory,songTypeSleeve,songTypeProgress,songTypeDifficulty,openSongTypeBoard} from './quiz-song-type-ui.js?v=board-dismiss';
import {yearDirectory,yearProgress} from './quiz-year-ui.js?v=playable-years';
import {songLength} from './song-length.js';
import {imageControl, tableImageData, copySongImage} from './song-list-image.js';
import {createEventQuiz} from './quiz-event-ui.js?v=practice-1';
import {amqAnimeOptions,autolockAnswer,answerSearchControls,answerAutolock,saveAnswerAutolock,fuzzyAnimeSearch,saveFuzzyAnimeSearch} from './amq-anime-search.js?v=punctuation';
import {songLoadingBar,updateSongLoadingBar} from './song-loading.js';
import {songProgressTrigger} from './detail-popover.js';
import { routeHref } from "./site-navigation.js";
import {
  QUIZ_SERVERS,
  quizAudioUrl,
  quizAudioMirrors,
  createQuizAudioCache,
  createRollingQuizAudio,
} from "./quiz-audio-cache.js?v=quiz-pool-ids";
import { quizAchievementTime, quizDuration } from "./quiz-time.js?v=achievement-date";
import { YEAR_QUIZ_LENGTH, quizRarity, QUIZ_SONG_MS, QUIZ_CATEGORIES, SONG_TYPE_QUIZZES, quizCategoryLabel } from "./quiz-rules.js";
import { quizAnswerOptions } from "./quiz-autocomplete.js?v=punctuation";
import { rarityClass } from "./card-display.js";
import {
  DEFAULT_QUIZ_HOTKEYS,
  normalizeQuizHotkeys,
  hotkeyActionForEvent,
} from "./quiz-hotkeys.js";

// Case-, accent- and punctuation-insensitive key for quiz name search.
function searchKey(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function createQuizUI({
  api,
  escape: e,
  getState,
  onRender,
  onWallet,
  storage,
  audioFactory,
  clock,
  audioCache,
  getHotkeys,
  gachaLayout = false,
  yearTab = false,
  prepareTitles = async () => {},
  animeTitle = (song) => song.anime || song.answer || song.answers?.[0] || "",
}) {
  const browseCategories = [...QUIZ_CATEGORIES,...(yearTab?["year","song-type"]:[]),"event"];
  let practiceDialog=null,practicePlayer=null;
  const sharedEvents=new Map();
  const practiceButton=()=>getState().me?'<button type="button" class="button secondary quiz-practice-button" data-quiz-practice>Practice</button>':'';
  const categoryTabs = () => `<div class="tabs quiz-categories" role="group" aria-label="Quiz Categories">${browseCategories.map(c => `<button type="button" class="tab ${category === c ? "active" : ""}" data-quiz-category="${c}" aria-pressed="${category === c}">${c === "year" ? "Year" : c === "song-type" ? "Song Type" : c === "event" ? "Event" : quizCategoryLabel(c)}</button>`).join("")}</div>`;
  let fuzzySession = {};
  const hotkeys = () =>
    normalizeQuizHotkeys(
      getHotkeys
        ? getHotkeys()
        : getState()?.me?.quiz_hotkeys || DEFAULT_QUIZ_HOTKEYS,
    );
  const time = clock || {
    now: () => Date.now(),
    monotonicNow: () => performance.now(),
    every: (fn, ms) => setInterval(fn, ms),
    cancel: (id) => clearInterval(id),
  };
  const makeAudio = audioFactory || ((src) => new Audio(src));
  const banks = new Map();
  const songLists = new Map();
  const songCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const cache = audioCache || createQuizAudioCache();
  const rolling = createRollingQuizAudio();
  const cachedAudio = source => rolling.url(source,server) || cache.url(source,server);
  let server = "EU",
    competitive = false,
    suddenDeath = false,
    restartedAfter = null,
    preparing = null,
    download = null;
  let quizzes = [],
    selected = null,
    run = null,
    working = false,
    pendingAction = "",
    pendingMove = null,
    queuedAnswer = null,
    readiness = null,
    finishClock = null,
    locallyStopped = false,
    audio = null,
    audioKey = "",
    audioLoadDeadline = 0,
    recoverAudio = null,
    retryReady = null,
    localLeadUntil = null,
    playbackAt = null,
    generation = 0,
    boardQuiz = null,
    leaderboardData = null,
    sideBoard = null,
    friendsOnly = false,
    leaderboardFilterVersion = 0,
    songListQuiz = null,
    songListData = null,
    songListLoading = false,
    songListError = "",
    songListIsRecap = false,
    songListSort = "index",
    songListSortAscending = true,
    quizSort = "recent",
    quizSearch = "",
    favoritesFirst = false,
    hidePerfect = false,
    category = "singers";
  let yearQuizzes=[],yearDecade=null,yearsLoaded=false;
  const isYear=()=>yearTab&&selected?.startsWith('year-');
  let typeQuizzes=[],typeBoard=null,chanting=false;
  const isType=()=>yearTab&&selected?.startsWith('song-type-');
  const drawnQuiz=()=>isYear()||isType();
  const roundCount=()=>isYear()?30:isType()?(run?.songCount??activeQuiz()?.songs??100):20;
  async function loadSongTypes(){
    const {counts,bests}=await call('quiz-song-types');
    typeQuizzes=SONG_TYPE_QUIZZES.map(q=>({...q,songs:counts[q.id]??0,played:Object.hasOwn(bests,q.id),best:bests[q.id]??0}));
  }
  const activeQuiz=()=>(isYear()?yearQuizzes:isType()?typeQuizzes:quizzes).find(q=>q.id===selected);
  async function loadYears(){
    const {years,bests}=await call('quiz-years');
    yearQuizzes=years.map(year=>({year,id:'year-'+year,name:String(year),category:'year',published:1,songs:30,
      played:Object.hasOwn(bests,year),best:bests[year]||0}));
    yearsLoaded=true;
  }
  const favoritePending = new Set();
  let sampleStart = 0,
    audioState = "loading",
    playAttempted = false,
    arming = false,
    timer = null,
    serverAnchor = null,
    bestRoundTrip = Infinity,
    answerFocusedInput = null,
    answerFocusPaused = false;
  let draft = "",
    draftKey = "",
    options = [],
    highlight = -1,
    suggestionsOpen = false,
    bank = null,
    timeoutAttempted = false,
    errorMessage = "";
  try {
    storage = storage || globalThis.localStorage;
    favoritesFirst = storage?.getItem("amqtours-quiz-favorites-first") === "1";
    hidePerfect = storage?.getItem("amqtours-quiz-hide-perfect") === "1";
    const savedServer = storage?.getItem("amqtours-quiz-server");
    if (QUIZ_SERVERS.includes(savedServer)) server = savedServer;
  } catch {}
  let volume = Math.round(gameplayVolume(storage)*100);
  const monotonicNow = () => (time.monotonicNow || time.now)();
  const serverNow = () => serverAnchor
    ? serverAnchor.server + monotonicNow() - serverAnchor.local
    : time.now();
  const elapsed = () => {
    if (run?.index === roundCount()-1 && run?.answered) return run.elapsedMs;
    if (finishClock && run?.id===finishClock.run && run.index===finishClock.index) return finishClock.elapsed;
    if (Number.isSafeInteger(run?.startedAt))
      return Math.max(0, Math.round(serverNow()) - run.startedAt);
    return run?.transport === "session" || run?.timingPending ? 0 : null;
  };
  const elapsedControl = () =>
    run && !run.finished && (Number.isSafeInteger(run.startedAt) || run.transport === "session" || run.timingPending)
      ? '<span class="quiz-elapsed">Elapsed <strong id="quiz-elapsed" role="timer" aria-label="Elapsed Quiz Time">' +
        quizDuration(elapsed(), false) +
        "</strong></span>"
      : "";
  async function call(path, body, key, timeoutMs) {
    const priority = ["quiz-answer","quiz-ready"].includes(path) ? "high" : "auto";
    if(path==="quiz-answer")timeoutMs??=8000;
    if (run?.transport === "session" && ["quiz-ready", "quiz-answer", "quiz-next"].includes(path)
        && !(path === "quiz-next" && body.index === roundCount()-1)) {
      body = { ...body, action: path };
      path = "quiz-session?run=" + encodeURIComponent(body.run);
      key ||= crypto.randomUUID();
    }
    const sent = monotonicNow(),
      controller = new AbortController(),
      deadline = setTimeout(() => controller.abort(), timeoutMs ?? (["quiz-years","quiz-song-types"].includes(path)||drawnQuiz()&&["play-catalog","quiz-start","quiz-restart"].includes(path)?60000:12000));
    try {
      const result = await api(path, body, key, {
        signal: controller.signal, priority,
        ...(path.startsWith("quiz-session?") && run?.sessionTicket
          ? { headers: { "X-Quiz-Session": run.sessionTicket } } : {}),
      }),
        received = monotonicNow();
      if (Number.isFinite(result.now)) {
        const roundTrip = Math.max(0, received - sent);
        const estimate = serverNow();
        // Slow/out-of-order responses have wider uncertainty. Keep the best
        // sample instead of letting them pull a running timer backwards.
        // Resync after a suspended clock falls outside the server's bounds.
        const drifted = serverAnchor &&
          (estimate < result.now - 1000 || estimate > result.now + roundTrip + 1000);
        if (!serverAnchor || roundTrip <= bestRoundTrip || drifted) {
          bestRoundTrip = roundTrip;
          serverAnchor = { server: result.now + roundTrip / 2, local: received };
        }
      }
      return result;
    } catch (error) {
      if (controller.signal.aborted)
        throw Object.assign(
          new Error(
            "The quiz server took too long to respond. Retry to check your saved progress.",
          ),
          { retryable: true },
        );
      throw error;
    } finally {
      clearTimeout(deadline);
    }
  }
  function useRun(value) {
    if (finishClock && (finishClock.run!==value?.id || value.index<finishClock.index)) finishClock=null;
    // Older responses during rollout still retain outcomes seen this visit.
    if (value && !Array.isArray(value.results)) {
      const results = value.finished && value.history
        ? value.history.map((song) => !!song.correct)
        : value.id === run?.id ? (run.results || []).slice(0, value.index) : [];
      if (!value.finished && value.answered) results[value.index] = !!value.correct;
      value = { ...value, results };
    }
    if (value?.transport === "session" && value.id === run?.id && !value.sessionTicket)
      value = { ...value, sessionTicket: run.sessionTicket };
    if (value && !value.finished) {
      const progressDetails = value.progressDetails || (value.id === run?.id ? run.progressDetails : []) || [];
      if (value.answered) {
        progressDetails[value.index] = {
          anime: value.answer,
          title: value.songTitle,
          artist: value.artist,
          submittedAnswer: value.submittedAnswer,
          correct: value.correct,
          timedOut: value.timedOut,
          skipped: value.skipped,
        };
      }
      value = { ...value, progressDetails };
    }
    if(!value || value.finished || run?.id!==value.id)rolling.clear();
    if(value && !value.finished && !value.audioWindow && value.id===run?.id && value.index===run.index && run.audioWindow)
      value={...value,audioWindow:run.audioWindow,bufferSample:run.bufferSample};
    run = value;
    const key = run ? run.id + ":" + run.index : "";
    if (key !== draftKey) {
      draftKey = key;
      fuzzySession = {};
      draft = "";
      options = [];
      highlight = -1;
      suggestionsOpen = false;
      errorMessage = "";
      answerFocusedInput = null;
      answerFocusPaused = false;
      locallyStopped = false;
      queuedAnswer=null;
    }
  }
  // The next song is buffered (and seeked to its sample) while the reveal is
  // shown, so pressing Next reuses a ready element instead of downloading.
  let upcoming = null;
  const audioListeners = new WeakMap();
  function listen(element, event, listener) {
    element.addEventListener(event, listener);
    const listeners = audioListeners.get(element) || [];
    listeners.push([event, listener]);
    audioListeners.set(element, listeners);
  }
  function detachAudio(element) {
    for (const [event, listener] of audioListeners.get(element) || [])
      element.removeEventListener?.(event, listener);
    audioListeners.delete(element);
  }
  function releaseAudio(element) {
    if (!element) return;
    detachAudio(element);
    element.pause?.();
    // pause() alone keeps the source/decoder alive on mobile browsers.
    element.removeAttribute?.("src");
    element.load?.();
  }
  function sampleBuffered(element){
    if(element.seeking || element.error || element.readyState < 3)return false;
    if(!element.buffered)return true;
    const start=element.currentTime, end=Math.min(start+2,Number.isFinite(element.duration)?element.duration:Infinity);
    for(let i=0;i<element.buffered.length;i++){
      if(element.buffered.start(i)<=start+0.05 && element.buffered.end(i)>=end-0.05)return true;
    }
    return false;
  }
  const prefetchReady = () => !!(
    upcoming?.ready && !upcoming.failed &&
    !upcoming.element.error && !upcoming.element.seeking &&
    sampleBuffered(upcoming.element)
  );

  function dropPrefetch() {
    if (upcoming && !upcoming.claimed) releaseAudio(upcoming.element);
    upcoming = null;
  }
  function stop({ keepPrefetch = false } = {}) {
    generation++;
    releaseAudio(audio);
    audio = null;
    recoverAudio = null;
    retryReady = null;
    localLeadUntil = null;
    playbackAt = null;
    audioKey = "";
    arming = false;
    answerFocusedInput = null;
    answerFocusPaused = false;
    if (!keepPrefetch) dropPrefetch();
    if (timer !== null) time.cancel(timer);
    timer = null;
  }
  function prefetchNext(track=run?.nextAudio, sample=run?.nextSample) {
    if (!run || run.finished || !track || run.index >= roundCount()-1)
      return;
    const key = run.id + ":" + (run.index + 1);
    if (upcoming?.key === key) return;
    dropPrefetch();
    let src;
    try {
      src =
        (run.nextPoolAudio && cachedAudio(run.nextPoolAudio)) || cachedAudio(track) ||
        quizAudioUrl(track, server);
    } catch {
      return;
    }
    const element = makeAudio(src),
      entry = {
        key,
        element,
        sample,
        sampleStart: 0,
        positioned: false,
        ready: false,
        failed: false,
        claimed: false,
      };
    upcoming = entry;
    element.preload = "auto";
    setSongVolume(element,volume / 100);
    const settle = () => {
      if (
        entry.claimed ||
        entry.failed ||
        !entry.positioned ||
        element.seeking ||
        (element.readyState !== undefined && element.readyState < 3)
      )
        return;
      entry.ready = sampleBuffered(element);
    };
    listen(element, "loadedmetadata", () => {
      if (entry.claimed) return;
      entry.sampleStart = Number.isFinite(element.duration)
        ? Math.max(
            0,
            (element.duration - QUIZ_SONG_MS / 1000) * (entry.sample || 0),
          )
        : 0;
      try { element.currentTime = entry.sampleStart; entry.positioned=true; }
      catch {
        entry.failed = true;
        entry.ready = false;
        releaseAudio(element);
      }
    });
    listen(element, "canplay", settle);
    listen(element, "canplaythrough", settle);
    listen(element, "progress", settle);
    listen(element, "seeked", settle);
    for (const event of ["seeking", "waiting", "stalled"])
      listen(element, event, () => { entry.ready = false; });
    listen(element, "error", () => {
      if (entry.claimed) return;
      entry.failed = true;
      entry.ready = false;
      releaseAudio(element);
    });
    element.load?.();
  }
  function prepareWindowSample() {
    const track=run?.audioWindow?.[1], sample=run?.bufferSample;
    if (!track || !Number.isFinite(sample) || run.suddenDeath) return;
    const token=generation;
    const prepare=()=>{
      if (token===generation && !run?.answered && !run?.finished) prefetchNext(track,sample);
    };
    const pending=rolling.pending(track);
    if (pending) pending.then(prepare,()=>{});
    else prepare();
  }
  async function practiceDirectory(){
    const [standard,years,types]=await Promise.allSettled([call('quizzes'),call('quiz-years'),call('quiz-song-types')]);
    const missing=[];
    if(!standard.value)missing.push('Singers, Composers and Franchise');
    if(!years.value)missing.push('Year');
    if(!types.value)missing.push('Song Type');
    const available=[...(standard.value?.quizzes||[]).filter(q=>q.songs>0).map(q=>({...q,category:q.category||'singers'})),
      ...(years.value?.years||[]).map(y=>({id:'year-'+y,name:String(y),category:'year'})),
      ...SONG_TYPE_QUIZZES.filter(q=>types.value?.counts[q.id]>0),...sharedEvents.values()];
    return {available,missing};
  }
  async function practiceSongs(q,signal){
    if(q.category==='event'){
      const data=await api('quiz-event',{id:q.event,action:'practice'},undefined,{signal});
      return data.songs.map(s=>({...s,event:q.event,revision:data.revision,media:'api/quiz-event-audio?'+new URLSearchParams({event:q.event,v:data.revision,song:s.index})}));
    }
    const songs=[];
    let offset=0,version='';
    do{
      const query=new URLSearchParams({quiz:q.id,offset,v:version});
      const data=await api('quiz-practice-pool?'+query,undefined,undefined,{signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
      version=data.version;
      for(const song of data.songs){
        songs.push({...song,type:practiceType(song.type),media:'api/quiz-practice-audio?'+new URLSearchParams({quiz:q.id,v:version,offset:song.index,region:server})});
      }
      offset=data.next;
    }while(offset!=null);
    return songs;
  }
  function closePractice(){
    practiceDialog?.close();
    practicePlayer?.close();practicePlayer=null;
  }
  function openPractice(){
    if(practiceDialog?.open||preparing||working||!getState().me)return;
    const initial=selected||(category==='event'&&eventQuiz.current()?'event:'+eventQuiz.current():null);
    practiceDialog=openPracticeSetup({user:getState().me.id,escape:e,directory:practiceDirectory,fetchPool:practiceSongs,initial,
      defaults:{competitive,suddenDeath},onClose:()=>{practiceDialog=null;},
      start:(songs,settings)=>{
        stop();
        if(category==='event')eventQuiz.leave();
        practicePlayer=createPracticePlayer({songs,settings,escape:e,volume:()=>volume,setVolume,storage,
          exit:()=>{closePractice();onRender();}});
        onRender();void practicePlayer.start();
      }});
  }
  async function loadBank(q) {
    const key = ["year","song-type"].includes(q.category)?"play-anime-titles":q.id + ":" + q.updated;
    if (banks.has(key)) {
      bank = banks.get(key);
      return;
    }
    const entry = { answers: [], complete: false, error: "" };
    banks.set(key, entry);
    bank = entry;
    try {
      if(["year","song-type"].includes(q.category)){entry.answers=(await call("play-catalog")).anime;entry.complete=true;return;}
      let page = 1,
        version = null;
      for (;;) {
        const data = await call(
          "quiz-answers?bank=1&quiz=" +
            encodeURIComponent(q.id) +
            "&page=" +
            page,
        );
        if (version !== null && data.version !== version)
          throw Error("The quiz pool changed. Reopen it to refresh titles.");
        version = data.version;
        entry.answers.push(...data.answers);
        if (!data.hasMore) break;
        page++;
      }
      entry.answers = [...new Set(entry.answers)];
      entry.complete = true;
    } catch (err) {
      entry.error = err.message;
      banks.delete(key);
    }
  }
  async function load() {
    if(practicePlayer||practiceDialog?.open)return;
    if(yearTab&&["year","song-type"].includes(category)){
      if(category==='year')await loadYears();else await loadSongTypes();
      if(drawnQuiz()&&getState().me){
        const id=selected;
        const [saved]=await Promise.all([call('quiz-run?quiz='+id),loadBank(activeQuiz()),prepareTitles()]);
        if(id===selected){useRun(saved.run);if(missedSuddenDeath())await mutate('quiz-restart');}
      }
      return;
    }
    const data = await call("quizzes");
    quizzes = data.quizzes;
    if (!getState().me) friendsOnly = false;
    if (selected && !quizzes.some((q) => q.id === selected)) {
      selected = null;
      useRun(null);
      stop();
    }
    if (selected) {
      if (getState().me) {
        const [saved] = await Promise.all([call("quiz-run?quiz=" + encodeURIComponent(selected)), prepareTitles()]);
        useRun(saved.run);
        if (missedSuddenDeath()) await start("quiz-restart");
      } else useRun(null);
      await loadBank(activeQuiz());
    }
  }

  const serverControl = () =>
    '<label class="quiz-server-control">Server<select id="quiz-server" aria-label="Quiz Audio Server" ' +
    (working || preparing || (run && !run.finished) ? "disabled" : "") +
    ">" +
    QUIZ_SERVERS.map(
      (s) =>
        "<option " + (s === server ? "selected" : "") + ">" + s + "</option>",
    ).join("") +
    "</select></label>";
  const trophyIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4m-4 2v4m-4 2h8"/></svg>';
  const skullIcon = '<img class="quiz-skull" src="'+new URL('./community-cards/skull-emoji.webp',import.meta.url).href+'" width="20" height="20" alt="">';
  const missedSuddenDeath = () => run?.suddenDeath && run.answered && run.correct === false;
  const modeButton = (mode, label, icon, pressed, hint) =>
    '<button type="button" id="quiz-'+mode+'" class="quiz-mode-toggle" data-quiz-mode="'+mode+'" aria-pressed="'+pressed+
    '" data-detail-popup="'+e(hint)+'"'+(working || preparing ? ' disabled' : '')+'>'+icon+label+'</button>';
  const modeControls = () => '<div class="quiz-mode-toggles" role="group" aria-label="Quiz modes">'+
    modeButton('competitive','Competitive',trophyIcon,competitive,'Competitive downloads the whole quiz pool and reuses it for restarts in this tab.')+
    modeButton('sudden-death','Sudden Death',skullIcon,suddenDeath,'Restart at Song 1 whenever you miss a song.')+'</div>';
  function downloadHTML() {
    return preparing
      ? '<section class="quiz-download" role="status"><strong>Loading Quiz Audio…</strong>' +
          songLoadingBar({id:'quiz-download-progress',label:'Quiz Audio Download',loaded:download?.loaded,total:download?.total}) +
          '<span id="quiz-download-label">' +
          downloadLabel() +
          '</span><button type="button" class="button secondary" data-quiz-download-cancel>Cancel Loading</button></section>'
      : "";
  }
  const downloadLabel = () =>
    download
      ? download.loaded +
        " / " +
        download.total +
        " Songs · " +
        (download.bytes / 1048576).toFixed(1) +
        " MB"
      : "Preparing Download…";
  const startControls = (label, secondary = "") =>
    '<div class="quiz-start-controls"><button class="button mint" data-quiz-action="quiz-start" ' +
    (preparing ? "disabled" : "") +
    ">" +
    label +
    "</button>" + practiceButton() + secondary +
    (drawnQuiz()?modeButton("sudden-death","Sudden Death",skullIcon,suddenDeath,"Restart at Song 1 whenever you miss a song."):modeControls()) +
    '</div>' +
    downloadHTML() +
    '<p class="form-error" id="quiz-inline-error" role="alert">' +
    e(errorMessage) +
    "</p>";
  async function start(action) {
    if (preparing || working) return;
    const q = activeQuiz();
    let preparedDraw;
    if (competitive && !drawnQuiz()) {
      const controller = new AbortController();
      preparing = controller;
      download = null;
      errorMessage = "";
      onRender();
      try {
        const manifest = await call(
          "quiz-audio?quiz=" + encodeURIComponent(selected) + "&pool=2" + (action==="quiz-restart" && run ? "&restart="+encodeURIComponent(run.id) : ""),
        );
        if (manifest.version !== q.updated)
          throw Error(
            "The quiz pool changed. Reopen the quiz to load the latest songs.",
          );
        preparedDraw = manifest.draw;
        await cache.prepare(manifest.pool || manifest.audio, server, {
          quiz:selected,
          tags:manifest.tags,
          signal: controller.signal,
          onProgress: (p) => {
            download = p;
            const label = document.getElementById("quiz-download-label"),
              bar = document.getElementById("quiz-download-progress");
            if (label) label.textContent = downloadLabel();
            updateSongLoadingBar(bar,p.loaded,p.total);
          },
        });
      } catch (error) {
        if (error.name !== "AbortError")
          errorMessage =
            "Competitive loading failed: " +
            error.message +
            " Try again or turn Competitive off.";
        return;
      } finally {
        if (preparing === controller) {
          preparing = null;
          onRender();
        }
      }
      if (controller.signal.aborted) return;
    }
    await mutate(action,undefined,false,preparedDraw);
  }
  const volumeControl = () =>
    '<label class="quiz-volume-control">Volume<input id="quiz-volume" type="range" min="0" max="100" step="1" value="' +
    volume +
    '" aria-label="Quiz Volume"><output id="quiz-volume-value">' +
    volume +
    "%</output></label>";
  const eventQuiz = createEventQuiz({api,escape:e,sleeve:quizSleeve,volumeControl,getVolume:()=>volume});
  const audioFooter = () => '<div class="quiz-audio-footer">' + serverControl() + volumeControl() + "</div>";
  const guide =
    '<details class="rarity-guide"><summary>Quiz Rewards</summary><h3>Personal-Best Payouts</h3><ul><li><strong>Per-Point Bonus:</strong> Earn 50 credits for every new personal-best point scored (capped at 1,000 credits per quiz).</li><li><strong>No Repeats:</strong> Reaching or repeating an existing high score awards 0 credits.</li></ul><h3>One-Time Milestones</h3><ul><li><strong>5 / 20:</strong> 100 credits</li><li><strong>10 / 20:</strong> 300 credits</li><li><strong>15 / 20:</strong> 500 credits</li><li><strong>20 / 20:</strong> 1,000 credits</li></ul><h3>Game Setup</h3><ul><li><strong>Format:</strong> Each quiz run consists of 20 random songs drawn from the pool, with 20 seconds per song.</li></ul></details>';
  function leaderboardRowHTML(
    p,
    rank,
    { isMe = false, outsideTop = false, count=roundCount(), boardKind } = {},
  ) {
    const achieved = p.bestAt == null ? "" : new Date(p.bestAt).toLocaleString("en-GB");
    const classes = [isMe ? "is-me" : "", outsideTop ? "is-outside-top" : ""]
      .filter(Boolean)
      .join(" ");
    return (
      "<tr" +
      (classes ? ' class="' + classes + '"' : "") +
      (isMe ? ' aria-current="true"' : "") +
      "><td>" +
      rank +
      '</td><td><a href="' +
      routeHref("player/" + encodeURIComponent(p.id)) +
      '">' +
      e(p.name) +
      '</a></td><td' + (achieved ? ' title="Time Set: '+e(achieved)+'"' : '') + '><strong' + ((gachaLayout || run?.finished) ? ' class="quiz-rarity-ink tier-' + rarityClass(quizRarity(Math.floor(p.best*20/count))) + '"' : '') + '>' +
      p.best +
      ' / '+count+'</strong></td>' +
      (boardKind==='decade' ? '<td>'+p.yearsPlayed+' / '+count/YEAR_QUIZ_LENGTH+'</td>' : boardKind==='year' ? '' :
        '<td class="quiz-duration">'+e(quizDuration(p.durationMs))+'</td><td class="quiz-achieved">'+quizAchievementTime(p.bestAt)+'</td>') +
      "</tr>"
    );
  }
  function leaderboardHTML(data=leaderboardData,count=roundCount(),popup=false,sidebar=false,boardKind=null) {
    const allRows = data?.rows || [],
      topRows = allRows.slice(0, 20),
      meId = getState()?.me?.id || data?.me?.id || null;
    let extraMe = null;
    if (meId && !topRows.some((p) => p.id === meId)) {
      if (data?.me && data.me.id === meId) {
        extraMe = {
          ...data.me,
          rank: data.me.rank ?? 21,
        };
      } else {
        const idx = allRows.findIndex((p) => p.id === meId);
        if (idx >= 20) extraMe = { ...allRows[idx], rank: idx + 1 };
      }
    }
    const rows =
      topRows
        .map((p, i) =>
          leaderboardRowHTML(p, p.rank ?? i + 1, { count, boardKind, isMe: !!meId && p.id === meId }),
        )
        .join("") +
      (extraMe
        ? leaderboardRowHTML(extraMe, extraMe.rank, {
            isMe: true,
            outsideTop: true,count,boardKind,
          })
        : "");
    return (
      '<aside class="quiz-leaderboard' + (gachaLayout || run?.finished ? ' quiz-scroll-leaderboard' : '') + '" aria-label="Quiz Leaderboard"><div class="section-head">' + (sidebar || (!popup && !boardQuiz)?'<h2>Leaderboard</h2>':'') + '<span class="subtext">Top 20</span></div>' +
      (popup?'':'<label class="check-label quiz-friends-filter"><input type="checkbox" id="'+(sidebar?'quiz-sidebar-friends':'quiz-friends-only')+'" ' + (friendsOnly ? 'checked' : '') + ' ' + (!getState().me ? 'disabled' : '') + '> Friends Only</label>') +
      (rows
        ? '<div class="table-wrap"' + ((gachaLayout || run?.finished) ? ' tabindex="0" role="region" aria-label="Scroll leaderboard scores"' : '') + '><table><thead><tr><th>#</th><th>Player</th><th>'+ (boardKind==='decade'?'Decade Score':'Best Score') +'</th>'+ (boardKind==='decade'?'<th>Years Played</th>':boardKind==='year'?'':'<th class="quiz-duration">Time Taken</th><th class="quiz-achieved" title="Local time">Date Achieved</th>') +'</tr></thead><tbody>' +
          rows +
          "</tbody></table></div>"
        : data?.loading ? '<p class="notice">Loading scores…</p>'
          : data?.unavailable ? '<p class="notice">Leaderboard temporarily unavailable.</p>' : '<p class="notice">No completed scores yet.</p>') +
      "</aside>"
    );
  }
  function closeSongList() {
    songListQuiz = null;
    songListData = null;
    songListLoading = false;
    songListError = "";
    songListIsRecap = false;
    songListSort = "index";
    songListSortAscending = true;
  }
  const songResult = s => s.correct ? "Correct" : s.timedOut ? "Timed Out" : s.skipped ? "Skipped" : "Incorrect";
  function songListColumns() {
    return [["index", "#"], ...(songListIsRecap
      ? [["result", "Result"], ["title", "Song / Artist"], ["anime", "Anime"], ["answer", "Your Answer"], ["elapsed", "Elapsed"], ["response", "Answer Time"]]
      : [["title", "Song"], ["artist", "Artist"], ["anime", "Anime"]])];
  }
  function sortedSongEntries(songs) {
    const value = ({ song, index }) => ({ index, title: song.title || "Unknown Song", artist: song.artist || "",
      anime: animeTitle(song) || "", result: songResult(song), answer: song.submittedAnswer || "",
      elapsed: song.elapsedMs, response: song.responseMs })[songListSort];
    return songs.map((song, index) => ({ song, index, sortValue: value({ song, index }) })).sort((a, b) => {
      const av = a.sortValue, bv = b.sortValue, missingA = av == null || av === "", missingB = bv == null || bv === "";
      // Missing metadata stays last in either direction; ties keep original song order.
      if (missingA !== missingB) return missingA ? 1 : -1;
      const compared = missingA ? 0 : typeof av === "number" && typeof bv === "number" ? av - bv : songCollator.compare(String(av), String(bv));
      return (songListSortAscending ? compared : -compared) || a.index - b.index;
    });
  }
  function songListHeaders() {
    return songListColumns().map(([key, label]) => {
      const active = songListSort === key;
      return '<th scope="col" aria-sort="' + (active ? songListSortAscending ? "ascending" : "descending" : "none") +
        '"><button type="button" class="quiz-song-sort" data-quiz-song-sort="' + key + '" aria-label="' +
        e('Sort by ' + (key === "index" ? "Song Number" : label) + ', ' + (active && songListSortAscending ? "Descending" : "Ascending")) +
        '">' + e(label) + '<span aria-hidden="true">' + (active ? songListSortAscending ? "↑" : "↓" : "↕") + '</span></button></th>';
    }).join("");
  }
  function songAnimeLabel(song) {
    const titles = [...new Set([...(song.answers || []), ...(song.workingTitles || [])])].filter(Boolean);
    return '<button type="button" class="quiz-working-titles" data-detail-popup="' +
      e("All Working Titles\n" + (titles.length ? titles.join("\n") : animeTitle(song))) +
      '" aria-expanded="false">' + e(animeTitle(song) || "—") + '</button>';
  }
  function recapRows(entries) {
    return entries.map(({ song: s, index: i }) => {
      const result = songResult(s);
      const length = songLength(s, e, {showUnknown:false});
      return '<tr class="quiz-recap-' + (s.correct ? "correct" : "incorrect") + '"><td>' +
        (i + 1) + '</td><td><span class="quiz-recap-result">' +
        (s.correct ? "✓ " : "✕ ") + result + '</span></td><td><strong>' +
        e(s.title || "Unknown Song") + '</strong><small>' + e(s.artist || "—") + (length ? ' · ' + length : '') +
        '</small></td><td>' + songAnimeLabel(s) + '</td><td>' +
        e(s.submittedAnswer || "—") + '</td><td class="quiz-recap-time">' +
        e(quizDuration(s.elapsedMs)) + '</td><td class="quiz-recap-time">' +
        e(quizDuration(s.responseMs)) + '</td></tr>';
    }).join("");
  }
  function songListModalHTML() {
    if (!songListQuiz) return "";
    const q = quizzes.find((x) => x.id === songListQuiz);
    const name = songListData?.name || q?.name || "Quiz";
    const songs = songListData?.songs || [];
    const count = songs.length || q?.songs || 0;
    const entries = sortedSongEntries(songs);
    const rows = songListIsRecap ? recapRows(entries) : entries
      .map(
        ({ song: s, index: i }) =>
          "<tr><td>" +
          (i + 1) +
          "</td><td>" +
          e(s.title || "Unknown Song") +
          "</td><td>" +
          e(s.artist || "—") +
          "</td><td>" +
          songAnimeLabel(s) +
          "</td></tr>",
      )
      .join("");
    return (
      '<div class="fusion-picker-backdrop quiz-songs-backdrop" data-quiz-songs-close>' +
      '<section class="fusion-picker-dialog quiz-songs-dialog' + (songListIsRecap ? ' quiz-recap-dialog' : '') + '" role="dialog" aria-modal="true" aria-labelledby="quiz-songs-title">' +
      '<div class="section-head"><div><h2 id="quiz-songs-title">' +
      e(name) +
      (songListIsRecap ? ' · Songs Played' : ' · Song List') + '</h2><p class="subtext">' +
      count +
      " " +
      (count === 1 ? "Song" : "Songs") +
      (songListIsRecap ? ' · Elapsed from Quiz Start</p></div>' : " in Pool</p></div>") +
      '<div class="quiz-lobby-actions">' + (rows && !songListLoading && !songListError ? imageControl : '') +
      '<button type="button" class="button secondary" data-quiz-songs-close>Close</button></div></div>' +
      (songListLoading
        ? '<p class="notice" role="status">Loading Song List…</p>'
        : songListError
          ? '<p class="notice warm" role="alert">' + e(songListError) + "</p>"
          : rows
            ? '<div class="table-wrap quiz-song-list"><table><thead><tr>' + songListHeaders() + '</tr></thead><tbody>' +
              rows +
              "</tbody></table></div>"
            : (songListIsRecap ? '<p class="notice">No songs were played.</p>' : '<p class="notice">No songs in this quiz pool yet.</p>')) +
      "</section></div>"
    );
  }
  function quizSleeve(q, status = "") {
    if(q.category==='song-type')return songTypeSleeve(q,status);
    const category = { singers: "Artist", composers: "Composer", franchise: "Franchise", event: "Event", year: "Year", "song-type":"Song Type" }[q.category] || "Artist";
    return '<header class="quiz-sleeve"><span>' + category + ' Quiz' + status + '</span><h2>' +
      e(q.name) + '</h2><div class="quiz-disc" aria-hidden="true"></div>' +
      (q.cover ? '<img class="quiz-artist-cover" alt="" src="' + e(q.cover) + '">' : '') + '</header>';
  }
  const hasSideBoard=()=>(gachaLayout || !!run) && !run?.preview && !!activeQuiz()?.published;
  const sideKey=()=>JSON.stringify([selected,run?.id,!!run?.finished,getState().me?.id,friendsOnly]);
  function sideHTML(){
    return leaderboardHTML(sideBoard?.key===sideKey()?sideBoard.data:{loading:true},roundCount(),false,true,isYear()?'year':null);
  }
  async function loadSideBoard(){
    if(!hasSideBoard() || sideBoard?.key===sideKey())return;
    const entry=sideBoard={key:sideKey(),data:{loading:true}};
    try{entry.data=await call('quiz-leaderboard?quiz='+encodeURIComponent(selected)+'&page=1'+(friendsOnly?'&friends=1':''));}
    catch{entry.data={unavailable:true};}
    if(entry===sideBoard && entry.key===sideKey() && hasSideBoard()){
      const panel=document.querySelector('[data-side-board]');
      if(panel)panel.innerHTML=sideHTML();
    }
  }
  function boardDetails(id){
    const year=/^(year|decade)-(\d{4})$/.exec(id);
    if(year){
      const decade=year[1]==='decade';
      const available=yearQuizzes.filter(q=>q.year>=Number(year[2]) && q.year<Number(year[2])+10).length;
      const count=decade?(leaderboardData?.maxScore ?? available*YEAR_QUIZ_LENGTH):YEAR_QUIZ_LENGTH;
      return {name:year[2]+(decade?'s':''),count,kind:year[1]};
    }
    const q=quizzes.find(q=>q.id===id)||typeQuizzes.find(q=>q.id===id);
    return {name:q?.name||'Quiz',count:id.startsWith('song-type-')?(q?.songs||100):20};
  }
  function boardHTML(){
    if(!boardQuiz)return '';
    const board=boardDetails(boardQuiz);
    return '<dialog closedby="any" class="st-board-dialog" data-quiz-board-dialog aria-labelledby="quiz-board-heading"><header><h2 id="quiz-board-heading">'+e(board.name)+' leaderboard</h2><button type="button" data-close data-quiz-board-close aria-label="Close leaderboard" data-button-icon="close"></button></header><div data-quiz-board-content>'+leaderboardHTML(leaderboardData,board.count,false,false,board.kind)+'</div></dialog>';
  }
  function mountBoard(){
    const dialog=document.querySelector('[data-quiz-board-dialog]');
    if(!dialog||dialog.open)return;
    dialog.addEventListener('close',()=>{if(dialog.isConnected)closeBoard();},{once:true});
    dialog.querySelector('[data-quiz-board-close]').onclick=()=>dialog.close();
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return;
      const rect=dialog.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
    });
    dialog.showModal();
  }
  function closeBoard(){
    boardQuiz=null;
    ++leaderboardFilterVersion;
    document.querySelector('[data-quiz-board-dialog]')?.remove();
  }
  async function showBoard(id){
    boardQuiz=id;
    const request=++leaderboardFilterVersion;
    leaderboardData={loading:true};
    const existing=document.querySelector('[data-quiz-board-dialog]');
    if(existing)existing.remove();
    // Attach independently so opening a leaderboard never remounts the active audio.
    document.body?.insertAdjacentHTML('beforeend',boardHTML());
    mountBoard();
    try{
      const data=await call('quiz-leaderboard?quiz='+encodeURIComponent(id)+'&page=1'+(friendsOnly?'&friends=1':''));
      if(request===leaderboardFilterVersion)leaderboardData=data;
    }catch{
      if(request===leaderboardFilterVersion)leaderboardData={unavailable:true};
    }
    if(request===leaderboardFilterVersion){
      const panel=document.querySelector('[data-quiz-board-content]');
      const board=boardDetails(id);
      if(panel)panel.innerHTML=leaderboardHTML(leaderboardData,board.count,false,false,board.kind);
    }
  }
  function render() {
    if(practicePlayer)return '<div data-practice-player></div>';
    return renderPage()+(boardQuiz&&!document.querySelector('[data-quiz-board-dialog]')?boardHTML():'');
  }
  function renderPage() {
    if (!selected) {
      stop();
      if(category==='song-type')return '<div class="page-intro quiz-list-header"><h1>Quiz</h1><div class="quiz-list-controls">'+practiceButton()+serverControl()+'</div></div><div class="quiz-toolbar">'+categoryTabs()+'</div>'+
        songTypeDirectory(typeQuizzes,chanting);
      if(category==='year')return '<div class="page-intro quiz-list-header"><h1>Quiz</h1><div class="quiz-list-controls">'+practiceButton()+serverControl()+'</div></div><div class="quiz-toolbar">'+categoryTabs()+'</div>'+
        (yearsLoaded?yearDirectory(yearQuizzes,yearDecade):'<p class="notice" role="status">Loading years…</p>');
      if(category === "event")return '<div class="page-intro quiz-list-header"><h1>Quiz</h1>'+practiceButton()+'</div><div class="quiz-toolbar">'+categoryTabs()+'</div>'+
        (eventQuiz.current()?'<div data-event-holder></div>':'<p class="notice">Open a shared event link to play an event quiz.</p>');
      const visibleQuizzes = quizzes.filter(
        (q) => (q.category || "singers") === category,
      );
      const progressPool = visibleQuizzes.filter((q) => q.published);
      const played = progressPool.filter((q) => q.played).length;
      const completion = `<span class="quiz-completion-status">${played}/${progressPool.length} Played · ${progressPool.length ? ((played * 100) / progressPool.length).toFixed(1) : "0.0"}%</span>`;
      const sortControl = quizzes.length
        ? '<label class="quiz-sort-control">Sort By<select id="quiz-sort">' +
          [
            ["recent", "Recently Updated"],
            ["recent-oldest", "Oldest Updated"],
            ["name", "Alphabetical · A–Z"],
            ["name-desc", "Alphabetical · Z–A"],
            ["unplayed", "Unplayed First"],
            ["played", "Played First"],
            ["pool-desc", "Song Pool · Largest First"],
            ["pool-asc", "Song Pool · Smallest First"],
            ["best-desc", "Performance · Highest First"],
            ["best-asc", "Performance · Lowest First"],
            ["average-desc", "Difficulty · Highest Average First"],
            ["average-asc", "Difficulty · Lowest Average First"],
          ]
            .map(
              ([value, label]) =>
                '<option value="' +
                value +
                '"' +
                (quizSort === value ? " selected" : "") +
                ">" +
                label +
                "</option>",
            )
            .join("") +
          "</select></label>"
        : "";
      const needle = searchKey(quizSearch);
      const matchingQuizzes = visibleQuizzes.filter(q =>
        (!hidePerfect || q.best !== 20) && (!needle || searchKey(q.name).includes(needle)));
      const searchState = !needle
        ? ""
        : matchingQuizzes.length
          ? " is-match"
          : " is-no-match";
      const searchControl = quizzes.length
        ? '<label class="quiz-search-control"><input type="search" id="quiz-search" class="quiz-search-input' +
          searchState +
          '" aria-label="Search Quizzes" placeholder="Search Quizzes…" autocomplete="off" spellcheck="false" maxlength="100" value="' +
          e(quizSearch) +
          '"></label>'
        : "";
      return (
        '<div class="page-intro quiz-list-header"><div class="quiz-list-title"><h1>Quiz</h1>' +
        completion +
        "</div>" +
        '<div class="quiz-list-controls">' +
        practiceButton()+serverControl() +
        "</div>" +
        "</div>" +
        '<div class="quiz-toolbar">' +
        categoryTabs() +
        '<div class="quiz-toolbar-filters">' +
        searchControl +
        '<div class="quiz-browse-toggles"><label class="check-label quiz-favorites-filter"><input type="checkbox" id="quiz-favorites-first" ' + (favoritesFirst ? 'checked' : '') + '> Favorites First</label>' +
        '<label class="check-label quiz-hide-perfect"><input type="checkbox" id="quiz-hide-perfect" ' + (hidePerfect ? 'checked' : '') + '> Hide 20/20</label></div>' +
        sortControl +
        "</div>" +
        "</div>" +
        (visibleQuizzes.length && !matchingQuizzes.length
          ? !needle ? '<p class="notice quiz-search-empty" role="status">No Quizzes Match These Filters.</p>' : '<p class="notice quiz-search-empty" role="status">No Quizzes Match “' +
            e(quizSearch.trim()) +
            "”.</p>"
          : matchingQuizzes.length
          ? '<div class="quiz-grid">' +
            [...matchingQuizzes]
              .sort((a, b) => {
                if (favoritesFirst && !!a.favorited !== !!b.favorited)
                  return Number(!!b.favorited) - Number(!!a.favorited);
                switch (quizSort) {
                  case "recent-oldest": return (a.updated||0)-(b.updated||0);
                  case "name-desc":
                  case "name":
                    return (quizSort === "name-desc" ? -1 : 1) * a.name.localeCompare(b.name, "en", {
                      sensitivity: "base",
                      numeric: true,
                    });
                  case "played":
                  case "unplayed":
                    return (Number(!!a.played) - Number(!!b.played)) * (quizSort === "played" ? -1 : 1);
                  case "pool-desc":
                    return b.songs - a.songs;
                  case "pool-asc":
                    return a.songs - b.songs;
                  case "best-desc":
                    return b.best - a.best ||
                      (a.bestDurationMs ?? Number.MAX_SAFE_INTEGER) - (b.bestDurationMs ?? Number.MAX_SAFE_INTEGER);
                  case "best-asc":
                    return a.best - b.best;
                  case "average-desc":
                  case "average-asc": {
                    const aHas = Number.isFinite(a.averageScore),
                      bHas = Number.isFinite(b.averageScore);
                    if (aHas !== bHas) return aHas ? -1 : 1;
                    if (!aHas) return 0;
                    return quizSort === "average-desc"
                      ? b.averageScore - a.averageScore
                      : a.averageScore - b.averageScore;
                  }
                  default:
                    return 0;
                }
              })
              .map(
                (q) =>
                  '<article class="collect-card quiz-tile tier-' +
                  rarityClass(quizRarity(q.best)) +
                  '">' +
                  '<button type="button" class="quiz-favorite' + (q.favorited ? ' is-selected' : '') + '" ' +
                  (getState().me ? 'data-quiz-favorite="' + e(q.id) + '"' : 'data-action="account"') +
                  ' aria-pressed="' + !!q.favorited + '" aria-label="' + e((q.favorited ? 'Unfavorite ' : 'Favorite ') + q.name) +
                  '" title="' + (q.favorited ? 'Remove From Favorites' : 'Add to Favorites') + '" ' +
                  (favoritePending.has(q.id) ? 'disabled' : '') + '><svg viewBox="0 0 40 40" aria-hidden="true"><path class="quiz-favorite-heart" d="m20 28-8.4-7.9a5 5 0 0 1 7-7.1l1.4 1.4 1.4-1.4a5 5 0 0 1 7 7.1Z"/></svg></button>' +
                  (q.cover
                    ? '<img src="' +
                      e(q.cover) +
                      '" loading="lazy" decoding="async" alt="' +
                      e(q.name) +
                      ' Cover">'
                    : '<div class="quiz-cover-placeholder" aria-hidden="true">♫</div>') +
                  '<div class="card-body">' +
                  (!q.published
                    ? '<span class="quiz-draft-badge">Draft · Hosts Only</span>'
                    : "") +
                  "<h2>" +
                  e(q.name) +
                  "</h2><p>Personal Best " +
                  q.best +
                  "/20</p><p>" +
                  q.songs +
                  " Songs in Pool</p>" +
                  (Number.isFinite(q.averageScore) ? '<p class="quiz-average">Average ' + q.averageScore.toFixed(1) + '/20 · ' + q.completedRuns + (q.completedRuns === 1 ? ' Score</p>' : ' Scores</p>') : '') +
                  '<div class="quiz-tile-actions"><button class="button mint" data-quiz-open="' +
                  e(q.id) +
                  '">' +
                  (!getState().me
                    ? "Sign In to Play"
                    : q.published
                      ? "Play Quiz →"
                      : "Preview Quiz →") +
                  '</button><button type="button" class="button secondary" data-quiz-songs="' +
                  e(q.id) +
                  '">Song List</button></div><button class="text-button quiz-leaderboard-link" data-quiz-leaderboard="' +
                  e(q.id) +
                  '">Leaderboard ↗</button></div></article>',
              )
              .join("") +
            "</div>"
          : '<section class="quiz-coming-soon"><span aria-hidden="true">♫</span><h2>Coming Soon</h2><p>Anime music quizzes are on the way.</p></section>') +
        (category === "franchise" ? "" : guide) +
        songListModalHTML()
      );
    }
    const q = activeQuiz();
    if (!q) return "";
    const preview = !q.published || run?.preview;
    const lobby = gachaLayout && !run;
    const finished = run?.finished;
    let top =
      '<div class="section-head"><div><h1>' +
      (finished ? "Quiz Results" : lobby ? "Quiz Lobby" : e(q.name)) +
      "</h1>" +
      (preview
        ? '<p class="quiz-preview-note">Host Preview · No Rewards or Personal-Best Changes</p>'
        : "") +
      '</div><div class="quiz-top-controls">' +
      (!finished
        ? (gachaLayout && (lobby || (run && !run.finished)) ? (lobby ? "" : elapsedControl()) : elapsedControl() + serverControl() + volumeControl())
        : "") +
      (run && !run.finished
        ? '<button type="button" class="button secondary" data-quiz-action="quiz-restart" title="Restart this quiz from Song 1">Restart Quiz ↻</button><button type="button" class="button secondary" data-quiz-action="quiz-stop" title="' + (drawnQuiz() ? "Finish with your current score" : "End this attempt and return to all quizzes") + '">Stop Quiz</button>'
        : "") +
      (q.published!==false ? '<button class="button secondary" data-quiz-leaderboard="'+e(q.id)+'">Leaderboard</button>' : '') +
      '<button class="button secondary" data-quiz-back>All Quizzes ←</button></div></div>';
    if (preparing && run && !run.finished) top += downloadHTML();
    const withLeaderboard = (content) =>
      top +
      '<div class="quiz-play-layout' + ((hasSideBoard()?' quiz-with-sidebar':' quiz-board-layout')+(finished?' quiz-results-layout':'')) + '"><div class="quiz-play-main">' +
      content +
      (gachaLayout && run && !run.finished ? audioFooter() : "") +
      "</div>" +
      (hasSideBoard()?'<div data-side-board>'+sideHTML()+'</div>':'') + "</div>" + songListModalHTML();
    if(drawnQuiz()&&!run)return withLeaderboard('<section class="quiz-lobby '+(isType()?'st-lobby st-'+q.type:'year-lobby')+'">'+quizSleeve(q)+'<dl class="quiz-lobby-stats"><div><dt>Songs</dt><dd>'+roundCount()+'</dd></div><div><dt>Guess time</dt><dd>20s</dd></div><div><dt>Personal best</dt><dd>'+ (q.played?q.best+' / '+roundCount():'—')+'</dd></div></dl><div class="quiz-lobby-actions">'+
      (getState().me?startControls('Start Quiz →'):'<button class="button mint" data-action="account">Sign In to Play</button>')+'</div>'+audioFooter()+'</section>');
    if (lobby) {
      stop();
      const songList = '<button type="button" class="button secondary" data-quiz-songs="' + e(q.id) + '">Song List</button>';
      const signedIn = !!getState().me;
      const actions = !signedIn
        ? '<div class="quiz-start-controls"><button class="button mint" data-action="account">Sign In to Play</button>' + songList + '</div>'
        : q.songs < 20 ? '<p class="notice">At least 20 songs are required to start.</p>' + practiceButton() + songList
        : startControls(preview ? "Start Preview →" : "Start Quiz →", songList);
      const tier = rarityClass(quizRarity(q.best));
      return withLeaderboard(
        '<section class="quiz-lobby tier-' + tier + '">' + quizSleeve(q) +
        '<dl class="quiz-lobby-stats"><div><dt>Songs</dt><dd>20</dd></div><div><dt>Guess time</dt><dd>20 <small>sec / song</small></dd></div>' +
        '<div><dt>Personal best</dt><dd><b class="quiz-rarity-ink">' + (signedIn ? q.best ?? 0 : "—") +
        '</b>' + (signedIn ? ' <small>/ 20</small>' : '') + '</dd></div></dl><div class="quiz-lobby-actions">' +
        actions + '</div>' + audioFooter() + '</section>');
    }
    if (!getState().me)
      return withLeaderboard(
        '<p>Sign in to play quizzes and keep your progress.</p><button class="button" data-action="account">Sign In →</button>',
      );
    if (!run) {
      stop();
      return withLeaderboard(
        "<p>20 Seconds Per Song · Two-Second Starting Countdown</p>" +
          (q.category === "franchise" ? '<p class="form-hint">Franchise Quiz · No Credit Rewards</p>' : "") +
          (q.songs < 20
            ? '<p class="notice space-top">Add at least 20 songs before previewing this quiz.</p>'
            : startControls(preview ? "Start Preview →" : "Start Quiz →")),
      );
    }
    if (run.finished) {
      stop();
      const reward = run.reward || {};
      const best = reward.best ?? q.best;
      const hasRecap = drawnQuiz() ? Array.isArray(run.history) : run.history?.length;
      const recap = hasRecap
        ? '<button class="button secondary" type="button" data-quiz-recap>Songs Played ↗</button>' : "";
      const gains = !preview && q.category !== "franchise" && Number.isInteger(reward.total)
        ? '<div class="finish-reward"><strong>✦ +' + reward.total + ' credits</strong>' +
          (Number.isInteger(reward.improvement) && Number.isInteger(reward.milestones)
            ? '<span>New best +' + reward.improvement +
              (drawnQuiz() ? (reward.milestones ? ' · Perfect score +' + reward.milestones : '') : ' · Milestones +' + reward.milestones) +
              '</span>' : '') +
          '</div>' : "";
      return withLeaderboard(
        '<section class="quiz-finish tier-' + rarityClass(quizRarity(Math.floor(run.score*20/roundCount()))) + '">' +
        quizSleeve(q, run.stoppedEarly ? " · Stopped early" : preview ? " · Preview complete" : " · Quiz complete") +
        '<div class="finish-line"><div><span class="finish-label">Final score</span>' +
        '<div class="finish-score"><b class="quiz-rarity-ink">' + e(run.score) + '</b><small>/ '+roundCount()+'</small></div></div>' +
        '<dl><div><dt>Time taken</dt><dd>' + e(quizDuration(run.durationMs)) + '</dd></div>' +
        (preview ? '' : '<div><dt>Personal best</dt><dd>' +
          (Number.isInteger(best) ? best + '<small> / '+roundCount()+'</small>' : '—') + '</dd></div>') + '</dl></div>' +
        '<div class="finish-track">' + songProgressHTML() + '</div>' + gains +
        (reward.title && !preview ? '<p class="finish-title">Title unlocked · ' + e(reward.title) + '</p>' : '') +
        '<div class="quiz-lobby-actions">' + startControls("Play Again →", recap) + '</div></section>',
      );
    }
    return withLeaderboard(questionHTML(q));
  }
  function songProgressHTML() {
    const cells=Array.from({ length: roundCount() }, (_, index) => {
        const result = run.results?.[index];
        const state = typeof result === "boolean" ? result ? "correct" : "incorrect"
          : !run.finished && index === run.index ? "current" : "upcoming";
        const label = "Song " + (index + 1) + ": " +
          ({ correct: "Correct", incorrect: "Incorrect", current: "Current Song", upcoming: run.finished || index < run.index ? "Result Not Recorded" : "Upcoming" })[state];
        const track = (run.finished ? run.history : run.progressDetails)?.[index];
        const details = typeof result === "boolean" && track
          ? songProgressTrigger(run.id, index, {
              title: track.title,
              artist: track.artist,
              anime: animeTitle(track) || track.anime,
              answer: track.submittedAnswer,
              result: songResult(track),
              correct: result,
            }, e)
          : "";
        const attributes = details ? "" : ' aria-label="' + label + '" title="' + label + '"';
        return '<li class="quiz-progress-square is-' + state + '"' + attributes +
          (state === "current" ? ' aria-current="step"' : '') + '>' + details + '</li>';
      });
    if(isYear())return yearProgress(run.types,cells);
    if(isType())return songTypeProgress(cells,run.results);
    return '<section class="quiz-song-progress" aria-label="Song Progress"><ol class="quiz-song-progress-track">'+cells.join('')+'</ol></section>';
  }
  function questionHTML(q) {
    const preview = !q.published || run?.preview;
    const answerForm =
      '<form id="quiz-answer-form" class="stack"><div class="quiz-answer-field"><label for="quiz-answer">Anime Title</label><input id="quiz-answer" class="search" name="answer" value="' +
      e(draft) +
      '" role="combobox" aria-autocomplete="list" aria-controls="quiz-suggestions" aria-expanded="false" autocomplete="off" maxlength="300" placeholder="Start typing an anime title…" disabled><ul id="quiz-suggestions" class="quiz-suggestions" role="listbox" aria-label="Anime Titles" hidden></ul></div><button id="quiz-lock-answer" class="button mint" type="submit" disabled>Lock Answer →</button><button type="button" class="text-button" data-quiz-skip title="Skip the current song">Skip Song</button></form>';
    const result =
      '<div class="notice quiz-answer-result" role="status"><strong>' +
      (run.correct ? "Correct!" : run.timedOut ? "Time’s Up" : "Incorrect") +
      '</strong><div class="quiz-answer-comparison"><div><span>Your Answer</span><p>' +
      e(run.submittedAnswer?.trim() ? run.submittedAnswer : "No Answer") +
      "</p></div><div><span>Correct Answer</span><p>" +
      e(animeTitle(run)) +
      "</p></div></div><small>" +
      e(run.songTitle || "") +
      " · " +
      e(run.artist || "") +
      '</small></div><button class="button mint space-top" data-quiz-action="quiz-next">' +
      (missedSuddenDeath() ? "Restart Quiz" : run.index === roundCount()-1 ? "Finish Quiz" : "Next Song") +
      " (Enter)" +
      "</button>";
    return (
      '<section class="quiz-question' + (isType()?' st-question st-'+q.type:'') +
      (run.answered ? (run.correct ? " is-correct" : " is-incorrect") : "") +
      '"><div class="quiz-question-heading' + (gachaLayout ? ' tier-' + rarityClass(quizRarity(Math.floor(run.score*20/roundCount()))) : '') + '"><div><h2>Song ' +
      (run.index + 1) +
      (gachaLayout ? ' <small>/ '+roundCount()+'</small>' : ' of '+roundCount()) + '</h2>' +
      (isType()?songTypeDifficulty(q):'') +
      (isYear()?'<small class="year-song-type">'+run.types[run.index]+'</small>':'') +
      (run.suddenDeath ? '<small class="quiz-sudden-status">'+skullIcon+'Sudden Death'+(run.index===0 && restartedAfter?.id===run.id?' · Restarted after Song '+restartedAfter.song:'')+'</small>' : '') +
      '</div><div class="quiz-score tier-' +
      rarityClass(quizRarity(Math.floor(run.score*20/roundCount()))) +
      '"><span>Score</span><strong>' +
      run.score +
      (gachaLayout ? " <small>/ "+roundCount()+"</small>" : " / "+roundCount()) + "</strong></div></div>" +
      (!preview && !gachaLayout
        ? '<p class="form-hint">Personal Best: ' + q.best + ' / '+roundCount()+'</p>'
        : "") +
      (!Number.isSafeInteger(run.startedAt) && !run.timingPending && run.transport !== "session"
        ? '<p class="form-hint">This run predates completion timing. Restart Quiz to record a time.</p>'
        : "") +
      (!run.answered
        ? '<div class="quiz-countdown-meter" id="quiz-time-progress" role="progressbar" aria-label="Seconds Remaining" aria-valuemin="0" aria-valuemax="20" aria-valuenow="20"><div class="quiz-countdown-fill" aria-hidden="true"></div><span id="quiz-time-left" role="timer">Loading Audio…</span></div>'
        : "") +
      (run.answered ? result : '<div id="quiz-guess-controls">'+answerForm+answerSearchControls(storage,{showShortcuts:false})+'</div>'+
        '<div id="quiz-pending-reveal" class="notice quiz-answer-result" hidden role="status"><strong>Checking answer…</strong>'+
        '<div class="quiz-answer-comparison"><div><span>Your Answer</span><p id="quiz-pending-guess"></p></div></div></div>') +
      songProgressHTML() +
      (!run.answered ? '<div id="quiz-audio-loading" class="quiz-audio-loading"'+(run.endsAt?' hidden':'')+'>'+songLoadingBar({label:'Preparing Quiz Audio'})+'</div>' : '') +
      '<div class="quiz-audio-line">' +
      (!run.answered
        ? '<span class="form-hint" id="quiz-audio-status" hidden>Preparing Audio…</span><button type="button" class="button secondary" data-quiz-play hidden>Enable Audio</button>'
        : "") +
      "</div>" +
      '<p id="quiz-inline-error" class="form-error" role="alert">' +
      e(errorMessage) +
      "</p></section>"
    );
  }
  function updateQuestion() {
    const section = document.querySelector(".quiz-play-main > .quiz-question");
    const q = activeQuiz();
    if (!section || !q || !run || run.finished) return false;
    section.outerHTML = questionHTML(q);
    mount();
    return true;
  }
  function closeSuggestions() {
    suggestionsOpen = false;
    fuzzySession = {};
    highlight = -1;
    const list = document.getElementById("quiz-suggestions"),
      input = document.getElementById("quiz-answer");
    if (list) list.hidden = true;
    input?.setAttribute("aria-expanded", "false");
    input?.removeAttribute("aria-activedescendant");
  }
  function drawSuggestions(input) {
    const list = document.getElementById("quiz-suggestions");
    if (!list) return;
    const show = suggestionsOpen && !!input.value.trim();
    list.hidden = !show;
    input.setAttribute("aria-expanded", String(show));
    list.innerHTML = options.length
      ? options
          .map(
            (o, i) =>
              '<li role="option" id="quiz-option-' +
              i +
              '" aria-selected="' +
              (highlight === i) +
              '" data-quiz-answer-option="' +
              i +
              '" title="' +
              e(o) +
              '">' +
              e(o) +
              "</li>",
          )
          .join("")
      : '<li role="option" aria-disabled="true">' +
        (bank?.error
          ? "Titles Unavailable · Type Your Answer"
          : bank?.complete
            ? "No Matching Titles"
            : "Loading Titles…") +
        "</li>";
    if (highlight >= 0) {
      input.setAttribute("aria-activedescendant", "quiz-option-" + highlight);
      document
        .getElementById("quiz-option-" + highlight)
        ?.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }
  function updateInput(input) {
    draft = input.value;
    suggestionsOpen = true;
    const titles=bank?.answers||[];
    options = fuzzyAnimeSearch(storage)?quizAnswerOptions(titles,draft,undefined,fuzzySession):amqAnimeOptions(titles,draft);
    highlight = -1;
    drawSuggestions(input);
  }
  function applyVolume(value) {
    volume = Math.min(100, Math.max(0, Math.round(Number(value) || 0)));
    eventQuiz.setVolume(volume);
    if (audio) setSongVolume(audio,volume / 100);
    if (upcoming?.element) setSongVolume(upcoming.element,volume / 100);
    const label = document.getElementById("quiz-volume-value");
    if (label) label.textContent = volume + "%";
    const slider = document.getElementById("quiz-volume");
    if (slider) slider.value = volume;
  }
  globalThis.window?.addEventListener?.('music-volume-change',()=>applyVolume(Math.round(musicVolume()*100)));
  function setVolume(value) {
    const percent=Math.min(100,Math.max(0,Math.round(Number(value)||0)));
    setMusicVolume(percent/100,storage);
    if(volume!==percent)applyVolume(percent);
  }
  function showError(error) {
    errorMessage = error.message || String(error);
    const el = document.getElementById("quiz-inline-error");
    if (el) el.textContent = errorMessage;
  }
  const nextPending = () => working && pendingAction === "quiz-next" && run?.transport === "session" && !run.answered && !run.finished;
  const answerPending = () => !!queuedAnswer || (working && !nextPending());
  async function mutate(action, answer, skip = false, preparedDraw) {
    if(action==="quiz-answer" && (!run || run.answered || run.finished))return;
    if(action==="quiz-answer" && run.index===roundCount()-1 && finishClock?.run!==run.id)
      finishClock={run:run.id,index:run.index,elapsed:elapsed()};
    const pendingReady=action==="quiz-answer" && !skip && !run.startsAt &&
      readiness?.run===run.id && readiness.index===run.index ? readiness : null;
    if (action === "quiz-next" && missedSuddenDeath()) return start("quiz-restart");
    if (working) {
      if (action === "quiz-answer" && nextPending() && !queuedAnswer) {
        queuedAnswer = { answer, skip };
        audio?.pause();
        closeSuggestions();
        tick();
      }
      return;
    }
    working = true;
    pendingAction = action;
    errorMessage = "";
    if(action==="quiz-answer" && pendingMove?.uncertain && pendingMove.body.run===run?.id && pendingMove.body.index===run.index){
      answer=pendingMove.body.answer;
      skip=!!pendingMove.body.skip;
    }
    const body = {
      quiz: selected,
      ...(preparedDraw ? { preparedDraw } : {}),
      ...(action === "quiz-start" ? {suddenDeath} : action === "quiz-restart" ? {suddenDeath: !!run?.suddenDeath} : {}),
      ...(["quiz-start", "quiz-restart"].includes(action) && competitive && !drawnQuiz() ? { competitive: true } : {}),
      ...(run ? { run: run.id, index: run.index } : {}),
      ...(["quiz-start", "quiz-restart"].includes(action) || run?.transport === "session" ? { fastSession: true } : {}),
      ...(answer !== undefined ? { answer } : {}),
      ...(skip ? { skip: true } : {}),
    };
    // The fast handoff can arm Next in one request only after the next
    // decoder actually starts. Fall back to a normal, unarmed Next otherwise.
    if(action === "quiz-next" &&
      run?.transport === "session" && run.index < roundCount()-1 &&
      upcoming?.key === run.id + ":" + (run.index + 1) &&
      prefetchReady()){
      const entry=upcoming;
      let timeout;
      try{
        const played=await Promise.race([entry.element.play().then(()=>true),
          new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),500);})]);
        if(entry===upcoming && played){entry.started=true;body.ready=true;}
        else if(entry===upcoming)dropPrefetch();
      }catch{if(entry===upcoming)dropPrefetch();}
      finally{clearTimeout(timeout);}
    }
    if (action === "quiz-next" && pendingMove?.body?.run === body.run &&
        pendingMove.body.index === body.index && pendingMove.action === action)
      body.ready = pendingMove.body.ready;
    const signature = JSON.stringify([action, body]);
    if (pendingMove?.signature !== signature)
      pendingMove = { signature, key: crypto.randomUUID(), body, action };
    const move = pendingMove;
    const previousRun = run;
    let restartMissedRun = null;
    const instantNext = action === "quiz-next" && run?.transport === "session" && run.index < roundCount()-1 && body.ready && upcoming?.started;
    if (action === "quiz-answer") audio?.pause();
    if (action === "quiz-stop") {
      locallyStopped = true;
      stop();
      dropPrefetch();
    }
    closeSuggestions();
    if (instantNext) {
      const startsAt = Math.round(serverNow());
      useRun({ ...run, index: run.index + 1, answered: false,
        audio: run.nextAudio, poolAudio: run.nextPoolAudio, sample: run.nextSample, startsAt, endsAt: startsAt + QUIZ_SONG_MS,
        nextAudio: undefined, nextPoolAudio: undefined, nextSample: undefined,
        answer: undefined, correct: undefined, submittedAnswer: undefined,
      });
      onRender({ questionOnly: true });
    }
    tick();
    try {
      let result, checkTimer, resendTimer, retry;
      let checking = true;
      const sameQuestion = saved => saved?.run?.id === body.run && saved.run.index === body.index && !saved.run.finished;
      const resend = () => retry ||= call(action, body, move.key);
      const readSaved = () => call(previousRun?.transport === "session"
        ? "quiz-session?run=" + encodeURIComponent(body.run)
        : "quiz-run?quiz=" + encodeURIComponent(body.quiz),undefined,undefined,4000).catch(() => null);
      try {
        const submitted = call(action, body, move.key).catch(async error=>{
          // Audio can be playing while the readiness acknowledgement is in flight.
          // Only retry a reordered lock after the server has armed this exact round.
          if(error.status===409 && pendingReady && await pendingReady.saved &&
              selected===body.quiz && pendingMove===move) return resend();
          throw error;
        });
        if (action === "quiz-answer" || instantNext) {
          const confirmed = new Promise(resolve => {
            checkTimer = setTimeout(async () => {
              if(action==="quiz-answer" && !pendingReady){
                // A stalled status read must not hold up delivery of the original answer.
                resendTimer=setTimeout(()=>{
                  if(checking && pendingMove===move && selected===body.quiz)resend().then(resolve,()=>{});
                },400);
              }
              const saved = await readSaved();
              if (!checking || selected !== body.quiz || pendingMove !== move) return;
              if (instantNext) {
                if (saved?.run?.id === body.run && saved.run.index === body.index + 1) resolve(saved);
              } else if (sameQuestion(saved)) {
                if (saved.run.answered) resolve(saved);
                // The POST may be stalled before ingress. Retry the exact lock once;
                // either delivery uses the same durable receipt and the server's clock.
                else if(!pendingReady || saved.run.startsAt) resend().then(resolve, () => {});
              }
            }, action === "quiz-answer" ? (previousRun.endsAt && previousRun.endsAt-serverNow()<3000 ? 150 : 300) : 650);
          });
          result = await Promise.race([submitted, confirmed]);
        } else result = await submitted;
      } catch (error) {
        // A lost response does not mean the answer failed to save. Read the
        // authoritative reveal instead of posting another answer or guessing.
        if (
          (!["quiz-answer", "quiz-next"].includes(action) || (action === "quiz-next" && !instantNext)) ||
          (error.status && error.status<500 && !error.retryable && error.status !== 409)
        )
          throw error;
        checking = false;
        clearTimeout(checkTimer);
        const saved = await readSaved();
        if (action === "quiz-answer" && (!saved || sameQuestion(saved) && !saved.run.answered) &&
            (retry || error.retryable || error instanceof TypeError || error.status>=500) && selected === body.quiz && pendingMove === move) {
          result = await resend();
        } else if (
          !saved?.run ||
          saved.run.id !== body.run ||
          (instantNext ? saved.run.index !== body.index + 1
            : !saved.run.answered || saved.run.index !== body.index)
        )
          throw error;
        else result = saved;
      } finally {
        checking = false;
        clearTimeout(checkTimer);
        clearTimeout(resendTimer);
      }
      if (pendingMove === move) pendingMove = null;
      if (selected !== body.quiz) return;
      const missedSong = action === "quiz-restart" && missedSuddenDeath() ? run.index + 1 : null;
      useRun(result.run);
      if (missedSong && run) restartedAfter = {id:run.id, song:missedSong};
      if (action === "quiz-stop" && !result.run?.finished) {
        selected = null;
        closeBoard();
      }
      if (result.me) onWallet(result.me);
      if(run?.finished&&drawnQuiz()){
        const q=activeQuiz();q.played=true;q.best=run.reward.best;
      }
      if (run?.finished&&!isYear()) {
        const quiz = selected,
          completed = run.id;
        if (!run.preview)
          quizzes = quizzes.map(q => {
            if (q.id !== quiz) return q;
            let bestDurationMs = q.bestDurationMs;
            if (run.score > q.best) bestDurationMs = run.durationMs;
            else if (run.score === q.best && run.durationMs != null)
              bestDurationMs = Math.min(run.durationMs, bestDurationMs ?? Infinity);
            return { ...q, best: run.reward.best, bestDurationMs, played: true };
          });
        // The scored result is already durable. Optional list/ranking refreshes
        // must not keep the result screen locked or hide it on a read failure.
        if(!isType())call("quizzes").then(list=>{
          if(selected===quiz&&run?.id===completed&&run.finished){quizzes=list.quizzes;onRender();}
        })
          .catch(() => {});
      }
      if (action === "quiz-answer" && missedSuddenDeath()) restartMissedRun = run.id;
      if (!instantNext || run?.answered || run?.finished || run?.index !== body.index + 1) onRender({
        questionOnly: action === "quiz-answer" || action === "quiz-next",
      });
    } catch (error) {
      if (instantNext) {
        queuedAnswer = null;
        useRun(previousRun);
        stop();
        onRender({ questionOnly: true });
        error.message = "The next song could not be confirmed. Retry Next Song. " + error.message;
      }
      if (action === "quiz-answer" && !run?.answered){
        if(error.retryable || error instanceof TypeError || error.status>=500){
          move.uncertain=true;
          timeoutAttempted=true;
          showError(Error("Answer confirmation unavailable. Retry to check the same answer."));
        }else {playAttempted=false;finishClock=null;}
      }
      if (action === "quiz-stop") {
        error.message =
          "Audio stopped, but the attempt could not be ended: " +
          error.message +
          " Retry Stop Quiz.";
        showError(error);
      }
      throw error;
    } finally {
      working = false;
      pendingAction = "";
      tick();
      const queued = queuedAnswer;
      queuedAnswer = null;
      if (queued && !restartMissedRun) mutate("quiz-answer", queued.answer, queued.skip).catch(showError);
    }
    if (restartMissedRun && run?.id === restartMissedRun && selected === body.quiz) await start("quiz-restart");
  }
  function retryPlayback() {
    if(!run || run.answered || answerPending() && audioState!=="sync-error")return;
    if (["sync-error","blocked"].includes(audioState) && !run?.startsAt && audio && sampleBuffered(audio)) {
      audioState="loading";
      audioLoadDeadline=monotonicNow()+15000;
      void retryReady?.();
    } else if (audioState === "error" || audioState === "sync-error" || audioState === "blocked" && !run.startsAt) {
      audioKey = "";
      mount({direct:true});
    } else if(run.startsAt && serverNow()>=run.startsAt) {
      playAttempted = false;
      attemptPlay();
    }
  }
  function attemptPlay() {
    if (!audio || playAttempted) return;
    const current = audio,
      token = generation;
    playAttempted = true;
    current
      .play()
      .then(() => {
        if (token === generation) {
          audioState = "playing";
          tick();
        }
      })
      .catch((error) => {
        if (token !== generation || pendingAction === "quiz-answer" || run?.answered || locallyStopped) return;
        if (error?.name === "NotAllowedError") {
          audioState = "blocked";
          tick();
        } else recoverAudio?.();
      });
  }
  function text(node, value) {
    if (node && node.textContent !== value) node.textContent = value;
  }
  function tick() {
    const stopButton = document.querySelector('[data-quiz-action="quiz-stop"]');
    if (stopButton) {
      stopButton.disabled =
        working || !!preparing || (run?.index === roundCount()-1 && run.answered);
      text(
        stopButton,
        pendingAction === "quiz-stop"
          ? "Stopping…"
          : locallyStopped
            ? "Retry Stop Quiz"
            : "Stop Quiz",
      );
    }
    const next = document.querySelector('[data-quiz-action="quiz-next"]');
    if (next) {
      next.disabled = working || locallyStopped;
      text(
        next,
        working && pendingAction === "quiz-next"
          ? run?.index === roundCount()-1
            ? "Finishing Quiz…"
            : "Loading Next Song…"
          : (run?.index === roundCount()-1 ? "Finish Quiz" : "Next Song") +
              " (Enter)",
      );
    }
    const clock = document.getElementById("quiz-elapsed");
    if (clock && run && !run.finished)
      text(clock, quizDuration(elapsed(), false));
    if (locallyStopped) {
      for (const id of ["quiz-answer", "quiz-lock-answer"]) {
        const control = document.getElementById(id);
        if (control) control.disabled = true;
      }
      const skip = document.querySelector("[data-quiz-skip]");
      if (skip) skip.disabled = true;
      return;
    }
    if (!run || run.finished || run.answered) return;
    const now = serverNow(),
      started = run.startsAt!=null ? now>=run.startsAt : audioState==="syncing" && playbackAt!==null;
    const remaining = run.endsAt ? Math.max(0, (run.endsAt - now) / 1000)
      : playbackAt!==null ? Math.max(0,(QUIZ_SONG_MS-monotonicNow()+playbackAt)/1000) : 20;
    const lead = run.startsAt
      ? Math.max(0, Math.ceil((run.startsAt - now) / 1000))
      : 0;
    const input = document.getElementById("quiz-answer"),
      lock = document.getElementById("quiz-lock-answer");
    const retryLock=pendingMove?.uncertain && pendingMove.body.run===run.id && pendingMove.body.index===run.index;
    const submission=queuedAnswer || (pendingAction==="quiz-answer" && pendingMove?.action==="quiz-answer" &&
      pendingMove.body.run===run.id && pendingMove.body.index===run.index ? pendingMove.body : null);
    const showingPending=!!submission && !retryLock;
    const controls=document.getElementById("quiz-guess-controls"), pending=document.getElementById("quiz-pending-reveal");
    if(controls)controls.hidden=showingPending;
    if(pending)pending.hidden=!showingPending;
    if(showingPending)text(document.getElementById("quiz-pending-guess"),submission.answer?.trim() || "No Answer");
    if (input) input.disabled = !started || answerPending() || !!retryLock;
    if (lock) {
      lock.disabled = !started || answerPending();
      text(
        lock,
        pendingAction === "quiz-answer" || queuedAnswer ? "Locking Answer…" : retryLock ? "Retry answer" : "Lock Answer →",
      );
    }
    const skip = document.querySelector("[data-quiz-skip]");
    if (skip) skip.disabled = answerPending() || !!retryLock;
    const active = document.activeElement;
    const focusFellToPage = !active || active === document.body ||
      active === document.documentElement || active.isConnected === false;
    if (started && remaining > 0 && input && !input.disabled && !answerFocusPaused &&
        document.visibilityState !== "hidden" && (!document.hasFocus || document.hasFocus()) &&
        !songListQuiz && !document.getElementById("modal")?.open &&
        (input !== answerFocusedInput || focusFellToPage)) {
      // Disabling a focused input or a late browser blur can lose focus without
      // replacing the node. Recover on the existing clock tick, unless the
      // player deliberately tabbed away or is using another control/dialog.
      input.focus({ preventScroll: true });
      if (document.activeElement === input) answerFocusedInput = input;
    }
    const audioLoading=document.getElementById('quiz-audio-loading');
    if(audioLoading)audioLoading.hidden=started||!!run.endsAt||audioState==='error'||audioState==='sync-error';
    const left = document.getElementById("quiz-time-left"),
      bar = document.getElementById("quiz-time-progress");
    text(
      left,
      pendingAction === "quiz-answer" || queuedAnswer ? "Confirming…" : audioState==="countdown" ? "Starts in "+Math.max(1,Math.ceil((localLeadUntil-monotonicNow())/1000))+"s" : lead
        ? "Starts in " + lead + "s"
        : run.endsAt || started
          ? Math.ceil(remaining) + "s"
          : audioState === "error" ? "Audio unavailable" : audioState === "sync-error" ? "Waiting for quiz server" : "Loading Audio…",
    );
    if (bar) {
      bar.hidden=showingPending;
      bar.style.setProperty("--quiz-progress", String(remaining / 20));
      bar.setAttribute("aria-valuenow", remaining.toFixed(1));
      bar.classList.toggle("is-urgent", !!run.endsAt && remaining <= 5);
    }
    const status = document.getElementById("quiz-audio-status"),
      play = document.querySelector("[data-quiz-play]");
    if (status)
      status.textContent =
        audioState === "error"
          ? "Audio Could Not Load"
          : audioState === "sync-error" ? "Audio is ready. Reconnect to start the timer."
          : audioState === "blocked"
            ? "Click Enable Audio to Start Sound"
            : lead
              ? "Get Ready…"
              : started
                ? ""
                : "Preparing Audio…";
    if (status) status.hidden = !["error", "blocked", "sync-error"].includes(audioState);
    if (play) {
      play.hidden = !["blocked", "error", "sync-error"].includes(audioState);
      play.textContent =
        audioState === "error" ? "Retry Audio" : audioState === "sync-error" ? "Reconnect" : "Enable Audio";
    }
    if (run.endsAt && remaining <= 0) {
      audio?.pause();
      if (!answerPending() && !timeoutAttempted) {
        timeoutAttempted = true;
        const typed = input?.value ?? draft;
        const answer = typed === draft && suggestionsOpen
          ? autolockAnswer(typed, options, highlight, answerAutolock(storage))
          : typed;
        mutate("quiz-answer", answer).catch(showError);
      }
      return;
    }
    if ((audioState === "starting" || audioState==="countdown" || (audioState === "loading" && !arming)) && monotonicNow() >= audioLoadDeadline) {
      recoverAudio?.();
      return;
    }
    if(localLeadUntil!==null && monotonicNow()>=localLeadUntil && audioState==="countdown")retryReady?.();
    if (started && !retryLock && !answerPending() && audio && ["ready","playing"].includes(audioState))
      attemptPlay();
  }
  function mount({ direct = false, sources } = {}) {
    if(practicePlayer){
      const holder=document.querySelector('[data-practice-player]');
      if(holder&&!holder.contains(practicePlayer.root))holder.replaceChildren(practicePlayer.root);
      return;
    }
    mountBoard();
    void loadSideBoard();
    if (category === "event" && !selected) {eventQuiz.mount(document.querySelector("[data-event-holder]"));return;}
    const cover = (gachaLayout || run?.finished) && document.querySelector(".quiz-artist-cover");
    if (cover) {
      cover.onerror = () => { cover.hidden = true; };
      if (cover.complete && !cover.naturalWidth) cover.hidden = true;
    }
    if (!selected || !run || run.finished) {
      stop();
      return;
    }
    if (locallyStopped) {
      stop();
      tick();
      return;
    }
    if (run.answered) {
      stop({ keepPrefetch: true });
      const revealGeneration=generation;
      const pending=rolling.pending(run.nextAudio);
      if(pending){
        const prepare=()=>{
          if(generation===revealGeneration && run?.answered && !run.finished)prefetchNext();
        };
        const delay=setTimeout(prepare,400);
        pending.then(()=>{clearTimeout(delay);prepare();});
      }else prefetchNext();
      tick();
      if (run.index < roundCount()-1) timer = time.every(tick, 200);
      return;
    }
    const key = run.id + ":" + run.index;
    if (key === audioKey) {
      tick();
      return;
    }
    const prefetched =
      !direct && upcoming?.key === key && !upcoming.failed ? upcoming : null;
    if (prefetched) {
      prefetched.claimed = true;
      detachAudio(prefetched.element);
      upcoming = null;
    }
    stop();
    audioKey = key;
    audioState = "loading";
    playAttempted = false;
    timeoutAttempted = false;
    const token = generation;
    let checkBuffer;
    timer = time.every(() => {
      checkBuffer?.();
      tick();
    }, 200);
    if (run.endsAt && serverNow() >= run.endsAt) {
      tick();
      return;
    }
    if(run.audioWindow)rolling.update(run.id,server,run.audioWindow);
    const primary = quizAudioMirrors(run.audio,server);
    const mirrors = sources || [...new Set([
      primary[0],
      ...(run.audioRelay ? [run.audio] : []),
      ...primary.slice(1),
      ...(run.audioRelay ? [new URL(run.audioRelay,document.baseURI||import.meta.url).href] : []),
      ...(run.audioAlternates||[]).flatMap(track=>quizAudioMirrors(track,server)),
    ])];
    const first = prefetched?.element.src || (!direct && ((run.poolAudio && cachedAudio(run.poolAudio)) || cachedAudio(run.audio))) || mirrors[0];
    const remaining = mirrors.filter(url => url !== first);
    // A recording on a single host still gets one fresh decoder after a transient error.
    if (!sources && !remaining.length) remaining.push(first);
    const idleTimeout = 6000;
    const loadLimit = monotonicNow() + 15000;
    audioLoadDeadline = monotonicNow() + idleTimeout;
    if (prefetched) {
      audio = prefetched.element;
      sampleStart = prefetched.sampleStart;
    } else {
      audio = makeAudio(first);
      audio.preload = "auto";
    }
    setSongVolume(audio,volume / 100);
    const current = audio;
    recoverAudio = () => {
      if (token !== generation || pendingAction === "quiz-answer" || run?.answered || locallyStopped) return;
      if (audioState === "error") return;
      if (remaining.length) {
        audioKey = "";
        mount({ direct: true, sources: remaining });
      } else {
        current.pause();
        audioState = "error";
        tick();
      }
    };
    const readyKey = crypto.randomUUID();
    let positioned=!!prefetched?.positioned, playbackConfirmed=!!prefetched?.started;
    if(playbackConfirmed)playAttempted=true;
    const ready = async () => {
      if (token !== generation || arming || locallyStopped || run.answered || !positioned || !sampleBuffered(current)) return;
      if (audioState==="blocked" || audioState==="error" || audioState==="sync-error")return;
      if (run.startsAt) {
        audioState = "ready";
        tick();
        return;
      }
      if(run.playbackLeadMs && !playbackConfirmed){
        localLeadUntil ??= monotonicNow()+run.playbackLeadMs;
        if(monotonicNow()<localLeadUntil){audioState="countdown";audioLoadDeadline=localLeadUntil+idleTimeout;tick();return;}
      }
      arming = true;
      try {
        if(!playbackConfirmed){
          audioState="starting";
          audioLoadDeadline=monotonicNow()+8000;
          try{await current.play();}
          catch(error){
            if(token!==generation)return;
            if(error?.name==="NotAllowedError"){audioState="blocked";tick();}
            else recoverAudio?.();
            return;
          }
          if(token!==generation || audioState==="error" || run.answered || pendingAction==="quiz-answer" || locallyStopped)return;
          playbackConfirmed=true;
          playbackAt=monotonicNow();
          playAttempted=true;
        }
        audioState="syncing";
        tick();
        const body = {quiz: selected, run: run.id, index: run.index, playbackStarted:true};
        const saving=call("quiz-ready", body, readyKey,5000).catch(err=>{
          if(token!==generation || (err.status && err.status<500 && !err.retryable))throw err;
          return call("quiz-ready", body, readyKey);
        });
        readiness={run:body.run,index:body.index,saved:saving.then(
          result=>result.run?.id===body.run && result.run.index===body.index && result.run.startsAt!=null,()=>false)};
        const result=await saving;
        if (token !== generation) return;
        if(run.answered || locallyStopped)return;
        useRun(result.run);
        prepareWindowSample();
        if(errorMessage)showError("");
        audioState = "ready";
        const queued=queuedAnswer;
        queuedAnswer=null;
        if(queued)mutate("quiz-answer",queued.answer,queued.skip).catch(showError);
        tick();
      } catch (err) {
        if (token === generation) {
          current.pause();
          playbackConfirmed=false;
          playbackAt=null;
          playAttempted=false;
          try{current.currentTime=sampleStart;}catch{}
          audioState = "sync-error";
          showError(err);
          tick();
        }
      } finally {
        if (token === generation) arming = false;
      }
    };
    retryReady = ready;
    const positionSample = () => {
      if (token !== generation || positioned || current.readyState < 1) return;
      sampleStart = Number.isFinite(current.duration)
        ? Math.max(0, (current.duration - QUIZ_SONG_MS / 1000) * run.sample)
        : 0;
      const elapsed = run.startsAt
        ? Math.max(0, Math.min(20, (serverNow() - run.startsAt) / 1000))
        : 0;
      try {
        if (Math.abs(current.currentTime - sampleStart - elapsed) > 0.05)
          current.currentTime = sampleStart + elapsed;
        positioned=true;
      } catch { recoverAudio?.(); }
    };
    let bufferedEnd = -1, lastState = 0;
    checkBuffer = () => {
      if (token !== generation || audioState !== "loading" || arming) return;
      positionSample();
      if (token !== generation) return;
      const ranges = current.buffered;
      const end = ranges?.length ? ranges.end(ranges.length - 1) : 0;
      if (current.readyState > lastState || end > bufferedEnd + 0.05) {
        audioLoadDeadline = Math.min(loadLimit, monotonicNow() + idleTimeout);
        lastState = Math.max(lastState, current.readyState);
        bufferedEnd = Math.max(bufferedEnd, end);
      }
      void ready();
    };
    listen(current, "loadedmetadata", positionSample);
    listen(current, "canplay", ready);
    listen(current, "seeked", ready);
    listen(current, "canplaythrough", ready);
    listen(current, "progress", ready);
    listen(current, "timeupdate", () => {
      if (token === generation && current.currentTime >= sampleStart + 20)
        current.pause();
    });
    listen(current, "error", () => {
      if (token === generation) recoverAudio?.();
    });
    checkBuffer();
    if (run.startsAt) prepareWindowSample();
    tick();
  }
  async function openSongListModal(id) {
    if (!id || working) return true;
    songListIsRecap = false;
    songListSort = "index";
    songListSortAscending = true;
    const q = quizzes.find((x) => x.id === id);
    const cacheKey = q ? q.id + ":" + q.updated : null;
    songListQuiz = id;
    songListError = "";
    if (cacheKey && songLists.has(cacheKey)) {
      songListData = songLists.get(cacheKey);
      songListLoading = false;
      onRender();
      return true;
    }
    songListData = null;
    songListLoading = true;
    onRender();
    try {
      const [data] = await Promise.all([
        call("quiz-songs?quiz=" + encodeURIComponent(id)), prepareTitles(),
      ]);
      if (songListQuiz !== id) return true;
      songLists.set(data.id + ":" + data.updated, data);
      songListData = data;
    } catch (err) {
      if (songListQuiz === id)
        songListError = err.message || String(err);
      throw err;
    } finally {
      if (songListQuiz === id) {
        songListLoading = false;
        onRender();
      }
    }
    return true;
  }
  return {
    load,
    render,
    mount,
    updateQuestion,
    stop() {rolling.clear();stop();},
    async openEvent(key) {
      selected=null;closeSongList();useRun(null);stop();category="event";
      if(eventQuiz.current()!==key)await eventQuiz.open(key);
      if(eventQuiz.name())sharedEvents.set('event:'+key,{id:'event:'+key,event:key,name:eventQuiz.name(),category:'event'});
    },
    leave() {
      closePractice();
      rolling.clear();
      closeBoard();
      typeBoard?.close();
      eventQuiz.leave();
      preparing?.abort();
      closeSongList();
      stop();
    },
    setVolume,
    setAutolock(value){saveAnswerAutolock(value,storage);},
    setFuzzyAnime(value){
      fuzzySession = {};
      saveFuzzyAnimeSearch(value,storage);
      const answer=document.getElementById('quiz-answer');
      if(answer?.value){answer.focus({preventScroll:true});updateInput(answer);}
    },
    active: () => !!practicePlayer?.active() || eventQuiz.active() || !!preparing || !!(selected && run && !run.finished),
    openLeaderboard(id) {
      if (!id || working || preparing) return;
      void showBoard(id);
    },
    setServer(value) {
      if (!QUIZ_SERVERS.includes(value) || working || preparing) return;
      rolling.clear();
      server = value;
      try {
        storage?.setItem("amqtours-quiz-server", value);
      } catch {}
      stop();
      onRender();
    },
    async setFriendsOnly(value) {
      if(!getState().me)return;
      friendsOnly=!!value;
      if(hasSideBoard())void loadSideBoard();
      if(!boardQuiz)return;
      await showBoard(boardQuiz);
      document.getElementById('quiz-friends-only')?.focus({preventScroll:true});
    },
    setFavoritesFirst(value) {
      favoritesFirst = !!value;
      try { storage?.setItem("amqtours-quiz-favorites-first", favoritesFirst ? "1" : "0"); } catch {}
      onRender();
    },
    setHidePerfect(value) {
      hidePerfect = !!value;
      try { storage?.setItem("amqtours-quiz-hide-perfect", hidePerfect ? "1" : "0"); } catch {}
      onRender();
    },
    setSort(value) {
      if (
        ![
          "recent", "recent-oldest",
          "name", "name-desc",
          "unplayed", "played",
          "pool-desc",
          "pool-asc",
          "best-desc",
          "best-asc",
          "average-desc",
          "average-asc",
        ].includes(value)
      )
        return;
      quizSort = value;
      onRender();
    },
    setSearch(value) {
      const next = String(value ?? "").slice(0, 100);
      if (next === quizSearch) return;
      quizSearch = next;
      onRender();
    },
    closeSuggestions,
    async click(button) {
      if(button.hasAttribute('data-quiz-practice')){openPractice();return true;}
      if(practicePlayer||practiceDialog?.open)return true;
      if (button.hasAttribute('data-copy-song-image') && button.closest('.quiz-songs-dialog')) {
        const dialog = button.closest('.quiz-songs-dialog');
        await copySongImage(button, tableImageData(dialog.querySelector('table'), dialog.querySelector('h2').textContent));
        return true;
      }
      if(button.hasAttribute('data-st-agony')){
        chanting=!chanting;
        onRender();
        document.querySelector('[data-st-agony]')?.focus({preventScroll:true});
        return true;
      }
      if(button.hasAttribute('data-st-board')){
        const type=button.dataset.stBoard;
        if(typeBoard?.open||!typeQuizzes.some(q=>q.type===type))return true;
        typeBoard=openSongTypeBoard(type,typeQuizzes,{
          fetchRanks:(id,friends)=>call('quiz-leaderboard?quiz='+encodeURIComponent(id)+'&page=1'+(friends?'&friends=1':'')),
          renderRanks:(data,count)=>leaderboardHTML(data,count,true),
          signedIn:!!getState().me,chanting,onClose:dialog=>{if(dialog===typeBoard)typeBoard=null;}
        });
        return true;
      }
      if (button.hasAttribute("data-quiz-download-cancel")) {
        preparing?.abort();
        return true;
      }
      if (preparing) return true;
      if (button.hasAttribute("data-quiz-mode")) {
        if (working) return true;
        const isCompetitive = button.dataset.quizMode === "competitive";
        if (isCompetitive) competitive = !competitive;
        else suddenDeath = !suddenDeath;
        button.setAttribute("aria-pressed", String(isCompetitive ? competitive : suddenDeath));
        return true;
      }
      if (button.hasAttribute("data-quiz-favorite")) {
        const id = button.dataset.quizFavorite, player = getState().me?.id;
        const quiz = quizzes.find((q) => q.id === id);
        if (!player || !quiz || favoritePending.has(id)) return true;
        favoritePending.add(id);
        onRender();
        try {
          const result = await call("quiz-favorite", { quiz: id, favorited: !quiz.favorited }, crypto.randomUUID());
          if (getState().me?.id === player) {
            const current = quizzes.find((q) => q.id === id);
            if (current) current.favorited = result.favorited;
          }
        } finally {
          favoritePending.delete(id);
          onRender();
          if (globalThis.CSS?.escape)
            document.querySelector('[data-quiz-favorite="' + CSS.escape(id) + '"]')?.focus({ preventScroll: true });
        }
        return true;
      }
      if(button.hasAttribute('data-year-decade')){yearDecade=Number(button.dataset.yearDecade);onRender();return true;}
      if (button.hasAttribute("data-quiz-category")) {
        const next = button.dataset.quizCategory;
        if (!browseCategories.includes(next)) return true;
        if(next!=="event" && eventQuiz.current()){
          eventQuiz.leave();
          const url=new URL(location.href);url.hash="";history.replaceState(history.state,"",url);
        }
        category = next;
        if(next==='song-type'){onRender();await loadSongTypes();onRender();return true;}
        if(next==='year'){
          onRender();
          try{await loadYears();}catch(error){yearsLoaded=false;throw error;}
          onRender();return true;
        }
        if(next !== "event" && !quizzes.length)await load();
        onRender();
        return true;
      }
      if (button.hasAttribute("data-quiz-songs-close")) {
        closeSongList();
        onRender();
        return true;
      }
      if (button.hasAttribute("data-quiz-song-sort")) {
        const key = button.dataset.quizSongSort;
        if (!songListQuiz || !songListColumns().some(([column]) => column === key)) return true;
        songListSortAscending = key === songListSort ? !songListSortAscending : true;
        songListSort = key;
        onRender();
        document.querySelector('[data-quiz-song-sort="' + key + '"]')?.focus({ preventScroll: true });
        return true;
      }
      if (button.hasAttribute("data-quiz-recap")) {
        if (!run?.finished || !Array.isArray(run.history)) return true;
        closeSongList();
        songListQuiz = selected;
        songListIsRecap = true;
        songListData = {
          name: activeQuiz()?.name,
          songs: run.history,
        };
        onRender();
        return true;
      }
      if (button.hasAttribute("data-quiz-songs")) {
        return openSongListModal(button.dataset.quizSongs);
      }
      if (button.hasAttribute("data-quiz-board-close")) {closeBoard();return true;}
      if (button.hasAttribute("data-quiz-leaderboard")) {
        await showBoard(button.dataset.quizLeaderboard);
        return true;
      }
      if (button.hasAttribute("data-quiz-enter")) {
        closeSongList();
        closeBoard();
        await load();
        onRender();
        return true;
      }
      if (
        working &&
        (button.hasAttribute("data-quiz-open") ||
          button.hasAttribute("data-quiz-back"))
      )
        throw Error("Wait for the current answer to finish saving.");
      if (button.hasAttribute("data-quiz-open")) {
        closeSongList();
        selected = button.dataset.quizOpen;
        closeBoard();
        useRun(null);
        await load();
        onRender();
        return true;
      }
      if (button.hasAttribute("data-quiz-back")) {
        closeSongList();
        selected = null;
        useRun(null);
        stop();
        onRender();
        return true;
      }
      if (button.hasAttribute("data-quiz-action")) {
        const action = button.dataset.quizAction;
        if (action === "quiz-start" || action === "quiz-restart")
          await start(action);
        else await mutate(action);
        return true;
      }
      if (button.hasAttribute("data-quiz-skip")) {
        await mutate("quiz-answer", "", true);
        return true;
      }
      if (button.hasAttribute("data-quiz-play")) {
        answerFocusedInput = null;
        answerFocusPaused = false;
        retryPlayback();
        return true;
      }
      if (button.hasAttribute("data-quiz-answer-option")) {
        const input = document.getElementById("quiz-answer");
        const answer = options[Number(button.dataset.quizAnswerOption)];
        if (!input || input.disabled || !suggestionsOpen || !answer || answerPending()) return true;
        draft = answer;
        input.value = draft;
        closeSuggestions();
        await mutate("quiz-answer", draft);
        return true;
      }
      return false;
    },
    async input(input) {
      updateInput(input);
    },
    focus(input) {
      answerFocusPaused = false;
      if (document.activeElement === input) answerFocusedInput = input;
      if (!input.disabled) updateInput(input);
    },
    key(event) {
      if(practicePlayer||practiceDialog?.open)return;
      if(typeBoard?.open||boardQuiz)return;
      if(category==="event" && eventQuiz.current()){eventQuiz.key(event);return;}
      if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey)
        answerFocusPaused = true;
      if (songListQuiz && event.key === "Escape") {
        event.preventDefault?.();
        closeSongList();
        onRender();
        return;
      }
      if (locallyStopped || (songListQuiz && event.key === "Enter")) return;
      if (event.key === "Enter" && (event.repeat || event.isComposing)) {
        event.preventDefault?.();
        return;
      }
      const isEditable = Boolean(
        event.target?.closest?.(
          "input,select,textarea,[contenteditable=true]",
        ) || event.target?.id === "quiz-answer",
      );
      const isInteractiveControl = Boolean(
        event.target?.closest?.(
          "button,a,input,select,textarea,[contenteditable=true]",
        ),
      );
      const submitTyped = event.target?.id === "quiz-answer" && event.key === "Enter" &&
        event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
      const hotkeyAction = !event.repeat && !submitTyped
        ? hotkeyActionForEvent(event, hotkeys(), { isEditable })
        : null;
      if (
        event.key === "Enter" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        run?.answered && !run.finished && !working && !isInteractiveControl
      ) {
        event.preventDefault?.();
        mutate("quiz-next").catch(showError);
        return;
      }
      if (hotkeyAction) {
        if (
          hotkeyAction === "skip" &&
          selected &&
          run &&
          !run.finished &&
          !run.answered &&
          !answerPending()
        ) {
          event.preventDefault?.();
          mutate("quiz-answer", "", true).catch(showError);
          return;
        }
        if (
          hotkeyAction === "restart" &&
          selected &&
          run &&
          !run.finished &&
          !working
        ) {
          event.preventDefault?.();
          start("quiz-restart").catch(showError);
          return;
        }
        if (
          hotkeyAction === "stop" &&
          selected &&
          run &&
          !run.finished &&
          !working
        ) {
          event.preventDefault?.();
          mutate("quiz-stop").catch(showError);
          return;
        }
        if (
          hotkeyAction === "play" &&
          selected &&
          run &&
          !run.finished &&
          !run.answered
        ) {
          event.preventDefault?.();
          retryPlayback();
          return;
        }
        if (
          hotkeyAction === "focus" &&
          selected &&
          run &&
          !run.finished &&
          !run.answered
        ) {
          const input = document.getElementById("quiz-answer");
          if (input && !input.disabled) {
            event.preventDefault?.();
            input.focus();
          }
          return;
        }
        if (
          hotkeyAction === "songs" &&
          selected &&
          (!run || run.finished) && (!drawnQuiz()||run?.finished)
        ) {
          event.preventDefault?.();
          if (songListQuiz === selected) {
            closeSongList();
            onRender();
          } else {
            if(drawnQuiz())document.querySelector("[data-quiz-recap]")?.click();
            else openSongListModal(selected).catch(showError);
          }
          return;
        }
      }
      if (event.target?.id !== "quiz-answer") return;
      if (
        !run ||
        run.finished ||
        run.answered ||
        answerPending() ||
        event.target.disabled
      )
        return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        suggestionsOpen = true;
        if (options.length) {
          highlight =
            highlight < 0
              ? event.key === "ArrowDown"
                ? 0
                : options.length - 1
              : (highlight +
                  (event.key === "ArrowDown" ? 1 : -1) +
                  options.length) %
                options.length;
          draft = options[highlight];
          event.target.value = draft;
        }
        drawSuggestions(event.target);
      }
      if (event.key === "Escape") closeSuggestions();
      if (submitTyped || (event.key === "Enter" && suggestionsOpen && options.length)) {
        event.preventDefault();
        draft = submitTyped
          ? event.target.value
          : autolockAnswer(event.target.value, options, highlight, answerAutolock(storage));
        event.target.value = draft;
        closeSuggestions();
        if(draft.trim())mutate("quiz-answer", draft).catch(showError);
      }
    },
    submit: (form) => {
      const answer=form.elements.answer.value;
      if(answer.trim() || (pendingMove?.uncertain && pendingMove.body.run===run?.id && pendingMove.body.index===run.index))
        return mutate("quiz-answer",answer);
    },
  };
}
