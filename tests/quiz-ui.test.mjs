import test from "node:test";
import assert from "node:assert/strict";
import { createQuizUI } from "../public/quiz-ui.js";
import { quizAnswerOptions } from "../public/quiz-autocomplete.js";
import { createQuizTitleDisplay } from "../public/quiz-title-display.js";
const escape = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
function fixture(
  t,
  {
    blocked = false,
    firstAudio = "https://example.com/a.mp3",
    roundAudio = {},
    readyFailures = 0,
    requireReady = false,
    saved = null,
    published = 0,
    gachaLayout = false,
    leaderboardRows = [],
    leaderboardMe = null,
    audioCache,
    transitions = false,
    prefetch = false,
    fastSession = false,
    lastSong = false,
    yearTab = false,
    history = [],
    hotkeys = {},
    responseLag = {},
    animeTitle,
    prepareTitles,
  } = {},
) {
  const old = globalThis.document,
    nodes = new Map(), preferences = new Map();
  const node = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        id,
        value: "",
        disabled: false,
        hidden: false,
        innerHTML: "",
        textContent: "",
        attrs: {},
        style: {
          setProperty(key, value) {
            this[key] = value;
          },
        },
        classList: { toggle() {} },
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        removeAttribute(k) {
          delete this.attrs[k];
        },
        scrollIntoView() {},
        focused: 0,
        focus() {
          this.focused++;
          if (!this.rejectFocus) document.activeElement = this;
        },
      });
    return nodes.get(id);
  };
  globalThis.document = {
    getElementById: node,
    querySelector: (selector) =>
      selector.startsWith("[data-quiz-board-") ? null : transitions
        ? selector === ".quiz-play-main > .quiz-question"
          ? node("question")
          : selector === '[data-quiz-action="quiz-next"]'
            ? node("next")
            : selector === '[data-quiz-action="quiz-stop"]'
              ? node("stop")
              : selector === "[data-quiz-skip]"
                ? node("skip")
                : node("play")
        : node("play"),
  };
  t.after(() => (globalThis.document = old));
  let now = 10000,
    interval = null,
    run = null,
    loseAnswerResponse = false,
    finishOnNext = false,
    ui;
  let wallSkew = 0;
  const calls = [],
    audios = [],
    writes = [],
    renders = [],
    gates = new Map();
  const quiz = {
    id: "q",
    name: "Draft Quiz",
    published,
    updated: 1,
    best: 0,
    songs: 20,
  };
  const api = async (path, b, key) => {
    calls.push({ path, b, key });
    if (path === "quiz-ready" && readyFailures > 0) {
      readyFailures--;
      throw Object.assign(Error("Quiz server unavailable"), {status:503});
    }
    if (gates.has(path+'-first')) {
      const first = gates.get(path+'-first');
      gates.delete(path+'-first');
      await first;
    }
    if (gates.has(path)) await gates.get(path);
    if (path.startsWith("quiz-session?")) path = b?.action || "quiz-run";
    if (path === 'quiz-years') return {years:[2025],bests:{}};
    if (path === 'quiz-song-types') return {counts:{'song-type-in-chanting':100},bests:{}};
    if (path === 'play-catalog') return {anime:['Bocchi the Rock!']};
    if (path === "quizzes") return { quizzes: [quiz] };
    if (path.startsWith("quiz-leaderboard"))
      return {
        rows: leaderboardRows,
        me: leaderboardMe,
        page: 1,
        total: leaderboardRows.length,
        hasMore: leaderboardRows.length > 20,
      };
    if (path.startsWith("quiz-answers"))
      return {
        answers: [
          "Bocchi the Rock!",
          "Boku no Hero Academia",
          "ぼっち・ざ・ろっく！",
        ],
        version: 1,
        hasMore: false,
      };
    if (path.startsWith("quiz-audio?"))
      return { version: 1, draw:"prepared", audio: ["run-track"], pool: ["pool-track","unused-track"] };
    if (path.startsWith("quiz-songs?"))
      return {
        id: "q",
        name: "Draft Quiz",
        updated: 1,
        songs: [
          {
            id: 0,
            title: "Seishun <Complex>",
            artist: "Kessoku Band",
            anime: "Bocchi the Rock!",
            answers: ["Bocchi the Rock!"],
          },
          {
            id: 1,
            title: "Guitar, Loneliness and Blue Planet",
            artist: "",
            anime: "Bocchi the Rock!",
            answers: ["Bocchi the Rock!"],
          },
        ],
      };
    if (path.startsWith("quiz-run")) return { now, run };
    if (path === "quiz-start")
      run = {
        id: "run",
        ...(fastSession ? {transport:"session"} : {}),
        startedAt: now,
        index: lastSong ? 19 : 0,
        score: 0,
        preview: !published,
        playbackLeadMs: 2000,
        startsAt: null,
        endsAt: null,
        audio: firstAudio,
        ...roundAudio,
        ...(b?.competitive ? {poolAudio:"pool-track"} : {}),
        sample: 0.5,
      };
    if (path === "quiz-stop") run = null;
    if (path === "quiz-next")
      run = {
        ...run,
        index: run.index + 1,
        answered: false,
        playbackLeadMs: 0,
        startsAt: b.ready ? now : null,
        endsAt: b.ready ? now + 20000 : null,
        audio: prefetch
          ? "https://example.com/song-" + (run.index + 1) + ".mp3"
          : run.audio,
        sample: prefetch ? 0.25 : run.sample,
        nextAudio: undefined,
        nextSample: undefined,
        ...(finishOnNext
          ? {
              finished: true,
              history,
              reward: {
                best: 1,
                improvement: 50,
                milestones: 0,
                total: 50,
                title: "",
              },
            }
          : {}),
      };
    if (path === "quiz-restart")
      run = {
        ...run,
        id: "restarted",
        startedAt: now,
        index: 0,
        score: 0,
        answered: false,
        startsAt: null,
        endsAt: null,
      };
    if (path === "quiz-ready")
      run = {
        ...run,
        startsAt: now,
        endsAt: now + 20000,
      };
    if (path === "quiz-answer" && requireReady && run.startsAt==null)
      throw Object.assign(Error("Wait for the audio to load."),{status:409});
    if (path === "quiz-answer")
      run = {
        ...run,
        answered: true,
        answer: "Bocchi the Rock!",
        submittedAnswer: b.skip ? "" : b.answer || "",
        correct: b.answer === "Bocchi the Rock!",
        score: b.answer === "Bocchi the Rock!" ? 1 : 0,
        ...(prefetch && run.index < 19
          ? {
              nextAudio: "https://example.com/song-" + (run.index + 1) + ".mp3",
              nextSample: 0.25,
            }
          : {}),
      };
    if (path === "quiz-answer" && loseAnswerResponse) {
      loseAnswerResponse = false;
      throw Object.assign(Error("The response was lost"), { retryable: true });
    }
    const response = { now, run };
    if (gates.has(path+'-reply')) await gates.get(path+'-reply');
    now += responseLag[path] || 0;
    return response;
  };
  ui = createQuizUI({
    api,
    gachaLayout,
    animeTitle,
    prepareTitles,
    yearTab,
    audioCache,
    escape,
    getState: () => ({ me: { id: "host", quiz_hotkeys: hotkeys } }),
    onRender: (options) => {
      renders.push(options?.questionOnly ? "question" : "page");
      if (transitions && options?.questionOnly && ui.updateQuestion()) return;
      ui.render();
      ui.mount();
    },
    onWallet: () => {},
    storage: {
      getItem: key => preferences.get(key) ?? saved,
      setItem: (key,value) => { preferences.set(key,value);writes.push([key,value]); },
    },
    clock: {
      now: () => now + wallSkew,
      monotonicNow: () => now,
      every: (fn) => ((interval = fn), 1),
      cancel: () => {
        interval = null;
      },
    },
    audioFactory: (src) => {
      const listeners = {};
      const audio = {
        src,
        volume: 0,
        duration: 120,
        currentTime: 0,
        seeking: false,
        readyState: 0,
        plays: 0,
        paused: 0,
        addEventListener(event, fn) { (listeners[event] ||= new Set()).add(fn); },
        removeEventListener(event, fn) { listeners[event]?.delete(fn); },
        removeAttribute(name) { if (name === "src") this.src = ""; },
        loads: 0,
        load() { this.loads++; },
        pause() {
          this.paused++;
        },
        play() {
          this.plays++;
          if (this.playError) return Promise.reject(this.playError);
          return blocked ? Promise.reject(Object.assign(Error("gesture"), {name:"NotAllowedError"})) : Promise.resolve();
        },
        emit: async (event) => {
          if (event === "loadedmetadata") audio.readyState = Math.max(audio.readyState, 1);
          if (event === "canplay" || event === "canplaythrough") audio.readyState = 4;
          for (const fn of [...(listeners[event] || [])]) await fn();
        },
      };
      audios.push(audio);
      return audio;
    },
  });
  t.after(() => ui.stop());
  const button = (name, value = "") => ({
    hasAttribute: (k) => k === name,
    dataset: {
      quizCategory: value,
      quizOpen: value,
      quizAction: value,
      quizAnswerOption: value,
      quizLeaderboard: value,
      quizSongs: value,
      quizSongSort: value,
      quizRankPage: value,
    },
  });
  return {
    ui,
    calls,
    renders,
    loseAnswerResponse() {
      loseAnswerResponse = true;
    },
    finishNext() {
      finishOnNext = true;
    },
    hold(path) {
      let release, reject;
      gates.set(
        path,
        new Promise((resolve, fail) => {
          release = resolve;
          reject = fail;
        }),
      );
      return {
        release: () => {
          gates.delete(path);
          release();
        },
        reject: (error) => {
          gates.delete(path);
          reject(error);
        },
      };
    },
    audios,
    writes,
    node,
    replaceNode(id) {
      if (document.activeElement === nodes.get(id)) document.activeElement = null;
      nodes.delete(id);
      return node(id);
    },
    button,
    skewClock: (ms) => { wallSkew += ms; },
    advance: async (ms) => {
      do {
        const step=Math.min(ms,200);
        now+=step;
        ms-=step;
        interval?.();
        await flush();
      }while(ms>0);
    },
    start: async () => {
      await ui.load();
      if(!published)assert.match(ui.render(), /Draft · Hosts Only/);
      await ui.click(button("data-quiz-open", "q"));
      await ui.click(button("data-quiz-action", "quiz-start"));
      await audios.at(-1).emit("loadedmetadata");
      await audios.at(-1).emit("canplay");
      await flush();
    },
  };
}
test("title suggestions put shorter matching titles first and normalize accents without dropping native titles", () => {
  assert.deepEqual(
    quizAnswerOptions(
      ["My Hero Academia", "Boku no Hero Academia", "Bocchi the Rock!"],
      "bo",
    ),
    ["Bocchi the Rock!", "Boku no Hero Academia"],
  );
  assert.deepEqual(
    quizAnswerOptions(["Pokémon", "ぼっち・ざ・ろっく！"], "pokemon"),
    ["Pokémon"],
  );
  assert.deepEqual(quizAnswerOptions(["ぼっち・ざ・ろっく！"], "ぼっち"), [
    "ぼっち・ざ・ろっく！",
  ]);
  const shana=["Shakugan no Shana","Burning-Eyed Shana","Shakugan no Shana S"];
  assert.deepEqual(quizAnswerOptions(shana,"shana s"),["Shakugan no Shana S","Shakugan no Shana"]);
  assert.deepEqual(quizAnswerOptions(shana,"s shana",1),["Shakugan no Shana"]);
  assert.deepEqual(quizAnswerOptions(["Shana Special","Shakugan no Shana S"],"shana s"),["Shana Special","Shakugan no Shana S"]);
  assert.deepEqual(quizAnswerOptions(["Shana S","Shakugan no Shana S"],"shana s"),["Shana S","Shakugan no Shana S"]);
  assert.deepEqual(quizAnswerOptions(["Manaka Iwami","Iwami Manaka Longer"],"iwami manaka"),["Iwami Manaka Longer","Manaka Iwami"]);
  const revenge=["Masamune-kun's Revenge","Masamune-kun no Revenge","Masamune-kun's Revenge R","Masamune-kun no Revenge R"];
  assert.deepEqual(quizAnswerOptions(revenge,"ge r"),["Masamune-kun's Revenge R","Masamune-kun no Revenge R"]);
  assert.deepEqual(quizAnswerOptions(revenge,"enge r",1),["Masamune-kun's Revenge R"]);
  assert.deepEqual(quizAnswerOptions(revenge,"revenge",1),["Masamune-kun's Revenge"]);
  assert.deepEqual(quizAnswerOptions(["Kokoro","Oh My Kokoro","Kokoro!!"],"kororo"),["Kokoro","Kokoro!!","Oh My Kokoro"]);
  assert.deepEqual(quizAnswerOptions(["One Piece!","One Piece!!"],"!!one"),["One Piece!!","One Piece!"]);
  assert.deepEqual(quizAnswerOptions(["Kiss×sis","Kiss"],"kissx"),["Kiss×sis"]);
  const bank=["Iwami, Manaka Long Alias","Manaka Iwami"];
  assert.deepEqual(quizAnswerOptions(bank,"iwami manaka"),["Iwami, Manaka Long Alias","Manaka Iwami"]);
  bank.push("Iwami");assert.deepEqual(quizAnswerOptions(bank,"iwami",1),["Iwami"]);
  assert.deepEqual(quizAnswerOptions(bank,"no match"),[]);
  assert.deepEqual(quizAnswerOptions(bank,"iwami",0),[]);
});
test("quiz starts at 30% volume, waits two seconds, autoplays, and submits the typed answer once after20 seconds", async (t) => {
  const f = fixture(t);
  await f.start();
  assert.equal(f.calls.find(c=>c.path==="quiz-start").b.fastSession,true,"normal quizzes request isolated sessions");
  assert.equal(f.calls.find(c=>c.path==="quiz-start").b.competitive,undefined,"normal playback does not download the full pool");
  assert.equal(f.audios[0].volume, 0.3);
  assert.equal(f.audios[0].plays, 0);
  assert.match(f.node("quiz-time-left").textContent, /Starts in 2s/);
  assert.equal(f.node("quiz-answer").disabled, true);
  assert.equal((f.ui.render().match(/class="quiz-progress-square /g) || []).length, 20);
  assert.match(f.ui.render(), /is-current" aria-label="Song 1: Current Song/);
  assert.doesNotMatch(f.ui.render(), /Song Progress<|8 \/ 20<\/strong>/);
  await f.advance(2000);
  assert.equal(f.audios[0].plays, 1);
  assert.equal(f.node("quiz-answer").disabled, false);
  f.node("quiz-answer").value = "Bocchi the Rock!";
  await f.advance(20000);
  await f.advance(1000);
  const answers = f.calls.filter((c) => c.path === "quiz-answer");
  assert.equal(answers.length, 1);
  assert.equal(answers[0].b.answer, "Bocchi the Rock!");
  assert.match(f.ui.render(), /Score<\/span><strong>1 \/ 20/);
  assert.match(f.ui.render(), /is-correct"><button[^>]+aria-label="Song 1, Correct, show details"/);
  assert.doesNotMatch(f.ui.render(), /is-current/);
});
test("dropdown filters without per-keystroke requests, Enter locks the selected title, and volume persists including mute", async (t) => {
  const f = fixture(t, { saved: "0" });
  await f.start();
  assert.equal(f.audios[0].volume, 0);
  await f.advance(2000);
  const input = f.node("quiz-answer");
  input.value = "bo";
  const before = f.calls.length;
  await f.ui.input(input);
  assert.equal(f.calls.length, before);
  assert.equal(f.node("quiz-suggestions").hidden, false);
  assert.match(f.node("quiz-suggestions").innerHTML, /role="option"/);
  assert.match(f.node("quiz-suggestions").innerHTML, /Bocchi/);
  f.ui.setVolume(65);
  assert.equal(f.audios[0].volume, 0.65);
  assert.deepEqual(f.writes.at(-1), ["amqtours-quiz-volume", "65"]);
  f.ui.key({ key: "F2", target: { closest: () => null } });
  await flush();
  assert.equal(f.calls.filter(c => c.path === "quiz-next").length, 0);
  let prevented = 0;
  f.ui.key({
    target: input,
    key: "ArrowDown",
    preventDefault() {
      prevented++;
    },
  });
  f.ui.key({
    target: input,
    key: "Enter",
    preventDefault() {
      prevented++;
    },
  });
  await flush();
  assert.equal(input.value, "Bocchi the Rock!");
  assert.equal(prevented, 2);
  assert.equal(f.calls.filter((c) => c.path === "quiz-answer").length, 1);
});
test("blocked autoplay exposes an explicit audio control and readiness does not repeatedly hit the server", async (t) => {
  const f = fixture(t, { blocked: true });
  await f.start();
  await f.audios[0].emit("canplay");
  await f.audios[0].emit("seeked");
  assert.equal(f.calls.filter((c) => c.path === "quiz-ready").length, 0);
  await f.advance(2000);
  assert.equal(f.node("play").hidden, false);
  assert.equal(f.node("play").textContent, "Enable Audio");
  assert.equal(f.calls.filter(c=>c.path==="quiz-ready").length,0);
  assert.equal(f.audios[0].plays, 1);
  await f.advance(200);
  assert.equal(f.audios[0].plays, 1);
});

test("a shallow sample buffer and a pending play promise leave the guessing clock unarmed",async t=>{
  const f=fixture(t);
  await f.ui.load();await f.ui.click(f.button("data-quiz-open","q"));
  await f.ui.click(f.button("data-quiz-action","quiz-start"));
  const player=f.audios.at(-1);
  await player.emit("loadedmetadata");
  let ahead=0.1;
  player.buffered={length:1,start:()=>player.currentTime,end:()=>player.currentTime+ahead};
  await player.emit("canplay");await f.advance(3000);
  assert.equal(player.plays,0);
  const playing=Promise.withResolvers();
  player.play=()=>playing.promise;
  ahead=4;
  await player.emit("progress");await f.advance(5000);
  assert.equal(f.calls.some(c=>c.path==="quiz-ready"),false);
  playing.resolve();await flush();
  assert.equal(f.calls.filter(c=>c.path==="quiz-ready").length,1);
  assert.equal(f.node("quiz-time-left").textContent,"20s");
});

test("an answer locked during a slow readiness acknowledgment is delivered once",async t=>{
  const f=fixture(t);
  const gate=f.hold("quiz-ready-reply");
  try{
    await f.start();await f.advance(2000);
    assert.equal(f.node("quiz-answer").disabled,false);
    await f.ui.submit({elements:{answer:{value:"Original"}}});
    assert.match(f.ui.render(),/Incorrect.*Original/s,"grade appears before the readiness reply");
    await f.ui.submit({elements:{answer:{value:"Changed"}}});
    gate.release();await flush();
    assert.deepEqual(f.calls.filter(c=>c.path==="quiz-answer").map(c=>c.b.answer),["Original"]);
  }finally{gate.release();}
});

test("a lock that reaches the server before readiness retries the same guess and key after readiness",async t=>{
  const f=fixture(t,{requireReady:true});
  const ready=f.hold("quiz-ready");
  try{
    await f.start();await f.advance(2000);
    const saving=f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
    await flush();
    assert.equal(f.calls.filter(c=>c.path==="quiz-answer").length,1);
    assert.equal(f.node("quiz-pending-guess").textContent,"Bocchi the Rock!");
    assert.equal(f.node("quiz-pending-reveal").hidden,false);
    ready.release();
    await saving;
    const locks=f.calls.filter(c=>c.path==="quiz-answer");
    assert.equal(locks.length,2);
    assert.equal(locks[0].key,locks[1].key);
    assert.deepEqual(locks[0].b,locks[1].b);
    assert.match(f.ui.render(),/Correct!.*Next Song/s);
  }finally{ready.release();}
});

test("the countdown panel drains with the clock, contains its numeric time, and hides routine playback text", async (t) => {
  const f = fixture(t);
  await f.start();
  await f.advance(12000);
  assert.equal(f.node("quiz-time-left").textContent, "10s");
  assert.equal(f.node("quiz-time-progress").style["--quiz-progress"], "0.5");
  assert.equal(f.node("quiz-time-progress").attrs["aria-valuenow"], "10.0");
  assert.equal(f.node("quiz-audio-status").hidden, true);
  const html = f.ui.render();
  assert.match(html, /quiz-countdown-meter/);
  assert.doesNotMatch(html, /quiz-sound-symbol|100% Title:|20 Songs ·/);
  assert.equal((html.match(/id="quiz-volume"/g) || []).length, 1);
});

test("new songs autofocus once, Enter advances the revealed answer once, and Restart is available before and after answering", async (t) => {
  const f = fixture(t, { hotkeys: { next: "F2" } });
  await f.start();
  assert.equal(f.node("quiz-answer").focused, 0);
  await f.advance(2000);
  assert.equal(f.node("quiz-answer").focused, 1);
  await f.advance(400);
  assert.equal(f.node("quiz-answer").focused, 1);
  const replacement = f.replaceNode("quiz-answer");
  replacement.rejectFocus = true;
  f.ui.mount();
  assert.equal(document.activeElement, null);
  replacement.rejectFocus = false;
  await f.advance(200);
  assert.equal(document.activeElement, replacement, "a replaced answer field must regain focus even after a rejected attempt");
  const focused = replacement.focused;
  document.activeElement = f.node("other-control");
  await f.advance(200);
  assert.equal(replacement.focused, focused, "do not steal focus repeatedly from other controls");
  document.body = f.node("body");
  document.activeElement = document.body;
  await f.advance(200);
  assert.equal(document.activeElement, replacement, "recover when the same field loses focus to the page");
  f.ui.key({key:"Tab",target:replacement});
  document.activeElement = document.body;
  await f.advance(200);
  assert.equal(document.activeElement, document.body, "explicit keyboard navigation must not be trapped");
  f.ui.focus(replacement);
  document.visibilityState = "hidden";
  document.activeElement = document.body;
  await f.advance(200);
  assert.equal(document.activeElement, document.body, "do not focus a background tab");
  document.visibilityState = "visible";
  document.hasFocus = () => false;
  await f.advance(200);
  assert.equal(document.activeElement, document.body, "do not focus an inactive browser window");
  document.hasFocus = () => true;
  f.node("modal").open = true;
  await f.advance(200);
  assert.equal(document.activeElement, document.body, "do not steal focus from an open modal");
  f.node("modal").open = false;
  await f.advance(200);
  assert.equal(document.activeElement, replacement, "recover on return from the background or dialog");
  assert.match(f.ui.render(), /Restart Quiz/);
  await f.ui.submit({ elements: { answer: { value: "Bocchi the Rock!" } } });
  assert.match(f.ui.render(), /Next Song \(Enter\)/);
  assert.match(f.ui.render(), /Restart Quiz/);
  let prevented = 0;
  f.ui.key({
    key: "Enter",
    target: { closest: () => null },
    preventDefault() {
      prevented++;
    },
  });
  await flush();
  assert.equal(prevented, 1);
  assert.equal(f.calls.filter((c) => c.path === "quiz-next").length, 1);
  assert.match(f.ui.render(), /Song 2 of 20/);
  assert.match(f.ui.render(), /is-correct"><button[^>]+aria-label="Song 1, Correct, show details"/);
  assert.match(f.ui.render(), /is-current" aria-label="Song 2: Current Song/);
  await f.ui.click(f.button("data-quiz-action", "quiz-restart"));
  assert.match(f.ui.render(), /Song 1 of 20/);
  assert.match(f.ui.render(), /is-current" aria-label="Song 1: Current Song/);
  assert.doesNotMatch(f.ui.render(), /quiz-progress-square is-correct|quiz-progress-square is-incorrect/);
});
test("leaderboard-only navigation never starts or resumes audio or a quiz run", async (t) => {
  const f = fixture(t);
  await f.ui.load();
  await f.ui.click(f.button("data-quiz-leaderboard", "q"));
  assert.match(f.ui.render(), /Leaderboard/);
  assert.equal(f.audios.length, 0);
  assert.equal(
    f.calls.filter(
      (c) => c.path.startsWith("quiz-run") || c.path === "quiz-start",
    ).length,
    0,
  );
});

test("standard search Enter submits the first suggestion or the arrow-highlighted title", async (t) => {
  const f = fixture(t);
  await f.start();
  await f.advance(2000);
  const input = f.node("quiz-answer");
  input.value = "bo";
  await f.ui.input(input);
  const press = (key) => f.ui.key({ key, target: input, preventDefault() {} });
  press("Enter");
  await flush();
  assert.equal(
    f.calls.filter((c) => c.path === "quiz-answer").at(-1).b.answer,
    "Bocchi the Rock!",
  );
  await f.ui.click(f.button("data-quiz-action", "quiz-restart"));
  await f.audios.at(-1).emit("loadedmetadata");
  await f.audios.at(-1).emit("canplay");
  await flush();
  await f.advance(2000);
  input.value = "bo";
  await f.ui.input(input);
  const beforeArrows = f.calls.length;
  press("ArrowDown");
  assert.equal(input.value, "Bocchi the Rock!");
  press("ArrowDown");
  assert.equal(input.value, "Boku no Hero Academia");
  press("ArrowUp");
  assert.equal(input.value, "Bocchi the Rock!");
  assert.equal(f.calls.length, beforeArrows);
  assert.match(f.node("quiz-suggestions").innerHTML, /Boku no Hero Academia/);
  press("ArrowDown");
  press("Enter");
  await flush();
  const answers = f.calls.filter((c) => c.path === "quiz-answer");
  assert.equal(answers.length, 2);
  assert.equal(answers.at(-1).b.answer, "Boku no Hero Academia");
});

for (const fuzzy of [false,true]) {
  test("Ctrl+Enter submits typed text with Autolock enabled and fuzzy search "+fuzzy,async t=>{
    const f=fixture(t);
    await f.start();
    await f.advance(2000);
    f.ui.setFuzzyAnime(fuzzy);
    const input=f.node("quiz-answer");
    input.value="bo";
    await f.ui.input(input);
    assert.match(f.node("quiz-suggestions").innerHTML,/Bocchi the Rock!/);
    let handled=false;
    f.ui.key({key:"Enter",ctrlKey:true,target:input,preventDefault(){handled=true;}});
    await flush();
    assert.equal(handled,true);
    assert.deepEqual(f.calls.filter(c=>c.path==="quiz-answer").map(c=>c.b.answer),["bo"]);
  });

  test("Autolock off preserves typed text and explicit selections with fuzzy search "+fuzzy,async t=>{
    const f=fixture(t);
    await f.start();
    await f.advance(2000);
    assert.match(f.ui.render(),/data-answer-autolock checked/);
    f.ui.setAutolock(false);
    f.ui.setFuzzyAnime(fuzzy);
    assert.doesNotMatch(f.ui.render(),/data-answer-autolock checked/);
    const input=f.node("quiz-answer");
    const press=key=>f.ui.key({key,target:input,preventDefault(){}});
    input.value="bo";
    await f.ui.input(input);
    press("Enter");
    await flush();
    assert.equal(f.calls.filter(c=>c.path==="quiz-answer").at(-1).b.answer,"bo");
    await f.ui.click(f.button("data-quiz-action","quiz-restart"));
    await f.audios.at(-1).emit("loadedmetadata");
    await f.audios.at(-1).emit("canplay");
    await f.advance(2000);
    input.value="bo";
    await f.ui.input(input);
    press("ArrowDown");press("ArrowDown");press("Enter");
    await flush();
    assert.equal(f.calls.filter(c=>c.path==="quiz-answer").at(-1).b.answer,"Boku no Hero Academia");
  });
}

test("fuzzy anime suggestions recheck the visible titles as the player types", () => {
  const titles = ["Forest of Piano", "Piano", "Piano no Mori", "Piano: The Melody of a Young Girl's Heart"];
  const session = {};
  const search = query => quizAnswerOptions(titles, query, undefined, session);
  for (const query of ["p", "pi", "pia", "pian"]) search(query);
  assert.deepEqual(search("piano"), ["Piano", "Piano no Mori", "Forest of Piano", titles[3]]);
  assert.deepEqual(search(""), []);
  assert.deepEqual(search("piano"), ["Piano", "Piano no Mori", titles[3], "Forest of Piano"]);
  assert.equal(quizAnswerOptions(Array.from({length: 30}, (_, i) => "Anime " + i), "anime").length, 25);
});

for (const fuzzy of [false, true]) {
  for (const choice of ["first", "highlighted", "typed"]) {
    test(`quiz timeout uses the ${choice} answer with fuzzy search ${fuzzy}`, async t => {
      const f = fixture(t);
      await f.start();
      await f.advance(2000);
      f.ui.setFuzzyAnime(fuzzy);
      f.ui.setAutolock(choice !== "typed");
      const input = f.node("quiz-answer");
      input.value = "bo";
      await f.ui.input(input);
      if (choice === "highlighted") {
        for (let i = 0; i < 2; i++) f.ui.key({key:"ArrowDown", target:input, preventDefault(){}});
      }
      await f.advance(20000);
      await f.advance(1000);
      const expected = {first:"Bocchi the Rock!", highlighted:"Boku no Hero Academia", typed:"bo"};
      assert.deepEqual(f.calls.filter(c => c.path === "quiz-answer").map(c => c.b.answer), [expected[choice]]);
    });
  }
}

test("Fuzzy Search and Autolock submit the first suggestion on Enter",async t=>{
  const f=fixture(t);
  await f.start();
  await f.advance(2000);
  assert.match(f.ui.render(),/data-fuzzy-anime>/);
  f.ui.setFuzzyAnime(true);
  assert.match(f.ui.render(),/data-fuzzy-anime checked>/);
  const input=f.node("quiz-answer");
  input.value="bo";
  await f.ui.input(input);
  f.ui.key({key:"Enter",target:input,preventDefault(){}});
  await flush();
  assert.equal(f.calls.filter(c=>c.path==="quiz-answer").at(-1).b.answer,"Bocchi the Rock!");
});

test("answer reveals distinguish correct and incorrect glow states and escape the submitted text", async (t) => {
  const f = fixture(t);
  await f.start();
  await f.advance(2000);
  await f.ui.submit({ elements: { answer: { value: "Bocchi the Rock!" } } });
  let html = f.ui.render();
  assert.match(html, /quiz-question is-correct/);
  assert.match(html, /Your Answer/);
  assert.match(html, /Correct Answer/);
  assert.match(html, /Bocchi the Rock!/);
  await f.ui.click(f.button("data-quiz-action", "quiz-restart"));
  await f.audios.at(-1).emit("loadedmetadata");
  await f.audios.at(-1).emit("canplay");
  await flush();
  await f.advance(2000);
  await f.ui.submit({ elements: { answer: { value: "<My & Guess>" } } });
  html = f.ui.render();
  assert.match(html, /quiz-question is-incorrect/);
  assert.ok(html.includes("&lt;My &amp; Guess>"));
  assert.ok(!html.includes("<My & Guess>"));
});

test("quiz sorting covers performance, names, unplayed runs and pool size without mutating source order", async () => {
  const quizzes = [
    {
      id: "mid",
      name: "Middle Quiz",
      best: 10,
      songs: 20,
      played: true,
      published: true,
    },
    {
      id: "low",
      name: "Low Quiz",
      best: 0,
      songs: 50,
      played: true,
      published: true,
    },
    {
      id: "high",
      name: "High Quiz",
      best: 20,
      songs: 30,
      played: true,
      published: true,
    },
    {
      id: "tie",
      name: "Tied Quiz",
      best: 10,
      songs: 20,
      played: false,
      published: false,
    },
  ];
  let requests = 0,
    renders = 0;
  const ui = createQuizUI({
    api: async () => {
      requests++;
      return { quizzes };
    },
    escape,
    getState: () => ({ me: { id: "player" } }),
    onRender: () => renders++,
    storage: { getItem: () => null },
  });
  await ui.load();
  const order = () =>
    [...ui.render().matchAll(/data-quiz-open="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order(), ["mid", "low", "high", "tie"]);
  assert.match(ui.render(), /Sort By<select id="quiz-sort">/);
  Object.assign(quizzes[0], { averageScore: 12, completedRuns: 4 });
  Object.assign(quizzes[1], { averageScore: 4, completedRuns: 8 });
  Object.assign(quizzes[2], { averageScore: 18, completedRuns: 3 });
  ui.setSort("average-desc");
  assert.deepEqual(order(), ["high", "mid", "low", "tie"]);
  assert.match(ui.render(), /Average 18.0\/20 · 3 Scores/);
  ui.setSort("average-asc");
  assert.deepEqual(order(), ["low", "mid", "high", "tie"]);
  ui.setSort("best-desc");
  assert.deepEqual(order(), ["high", "mid", "tie", "low"]);
  assert.match(ui.render(), /value="best-desc" selected/);
  quizzes[3].bestDurationMs = 54000;
  assert.deepEqual(order(), ["high", "tie", "mid", "low"]);
  quizzes[0].bestDurationMs = 59000;
  assert.deepEqual(order(), ["high", "tie", "mid", "low"]);
  quizzes[0].bestDurationMs = 53000;
  assert.deepEqual(order(), ["high", "mid", "tie", "low"]);
  ui.setSort("best-asc");
  assert.deepEqual(order(), ["low", "mid", "tie", "high"]);
  ui.setSort("name");
  assert.deepEqual(order(), ["high", "low", "mid", "tie"]);
  ui.setSort("unplayed");
  assert.deepEqual(order(), ["tie", "mid", "low", "high"]);
  ui.setSort("pool-desc");
  assert.deepEqual(order(), ["low", "high", "mid", "tie"]);
  ui.setSort("pool-asc");
  assert.deepEqual(order(), ["mid", "tie", "high", "low"]);
  ui.setSort("best-asc");
  ui.setSort("invalid");
  assert.deepEqual(order(), ["low", "mid", "tie", "high"]);
  ui.setSort("recent");
  assert.deepEqual(order(), ["mid", "low", "high", "tie"]);
  assert.equal(requests, 1);
  assert.equal(renders, 10);
  assert.deepEqual(
    quizzes.map((q) => q.id),
    ["mid", "low", "high", "tie"],
  );
});

test("quiz search filters tiles by name case- and accent-insensitively within the active category", async () => {
  const list = [
    { id: "a", name: "Aimer Classics", songs: 20, best: 4, published: 1 },
    { id: "b", name: "Rōmaji Hits", songs: 20, best: 4, published: 1 },
    { id: "c", name: "LiSA", songs: 20, best: 4, published: 1 },
    {
      id: "k",
      name: "Kajiura Aimer Works",
      category: "composers",
      songs: 20,
      best: 1,
      published: 1,
    },
  ];
  let calls = 0,
    renders = 0;
  const ui = createQuizUI({
    api: async () => {
      calls++;
      return { quizzes: list };
    },
    escape,
    getState: () => ({ me: { id: "player" } }),
    onRender: () => renders++,
    storage: { getItem: () => null },
  });
  await ui.load();
  const ids = () =>
    [...ui.render().matchAll(/data-quiz-open="([^"]+)"/g)].map((m) => m[1]);
  assert.match(ui.render(), /<input type="search" id="quiz-search" class="quiz-search-input"/);
  assert.deepEqual(ids(), ["a", "b", "c"]);
  ui.setSearch("AIMER");
  assert.deepEqual(ids(), ["a"]);
  assert.match(ui.render(), /class="quiz-search-input is-match"/);
  assert.match(ui.render(), /id="quiz-search"[^>]*value="AIMER"/);
  ui.setSearch("romaji");
  assert.deepEqual(ids(), ["b"]);
  ui.setSearch("nothing here");
  assert.deepEqual(ids(), []);
  assert.match(ui.render(), /class="quiz-search-input is-no-match"/);
  assert.match(ui.render(), /No Quizzes Match “nothing here”\./);
  ui.setSearch('<x>"');
  assert.ok(!ui.render().includes('<x>"'));
  ui.setSearch("aimer");
  await ui.click({
    hasAttribute: (name) => name === "data-quiz-category",
    dataset: { quizCategory: "composers" },
  });
  assert.deepEqual(ids(), ["k"]);
  const before = renders;
  ui.setSearch("aimer");
  assert.equal(renders, before);
  ui.setSearch("");
  assert.deepEqual(ids(), ["k"]);
  assert.equal(calls, 1);
});

test("quiz category tabs filter identical-format tiles including credit-free Franchise without extra requests", async () => {
  const list = [
    { id: "s", name: "Singer Tile", songs: 20, best: 4, published: 1 },
    { id: "f", name: "Franchise Tile", category: "franchise", songs: 20, best: 0, published: 1 },
    {
      id: "c",
      name: "Composer Tile",
      category: "composers",
      songs: 20,
      best: 9,
      published: 1,
    },
  ];
  let calls = 0;
  const ui = createQuizUI({
    api: async () => {
      calls++;
      return { quizzes: list };
    },
    escape,
    getState: () => ({ me: { id: "p" } }),
    onRender: () => {},
    onWallet: () => {},
  });
  await ui.load();
  assert.match(ui.render(), /Singer Tile/);
  assert.doesNotMatch(ui.render(), /Composer Tile/);
  await ui.click({
    hasAttribute: (k) => k === "data-quiz-category",
    dataset: { quizCategory: "composers" },
  });
  assert.match(ui.render(), /Composer Tile/);
  assert.doesNotMatch(ui.render(), /Singer Tile/);
  await ui.click({
    hasAttribute: (k) => k === "data-quiz-category",
    dataset: { quizCategory: "franchise" },
  });
  assert.match(ui.render(), /Franchise Tile/);
  assert.doesNotMatch(ui.render(), /Personal-Best Payouts|One-Time Milestones/);
  assert.doesNotMatch(ui.render(), /Singer Tile|Composer Tile/);
  assert.equal(calls, 1);
  ui.stop();
});

test("leaderboards show precise completion times and local achievement dates, including missing legacy values", async (t) => {
  const bestAt = Date.UTC(2026, 11, 8, 15);
  const f = fixture(t, {
    leaderboardRows: [
      { id: "p", name: "Fast <Player>", best: 20, bestAt, durationMs: 1250 },
      { id: "q", name: "Legacy", best: 20, bestAt: null, durationMs: null },
    ],
  });
  await f.ui.load();
  await f.ui.click(f.button("data-quiz-leaderboard", "q"));
  const html = f.ui.render();
  assert.match(html, /<th class="quiz-duration">Time Taken<\/th>/);
  assert.match(html, /<th class="quiz-achieved" title="Local time">Date Achieved<\/th>/);
  const localDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(bestAt);
  assert.ok(html.includes(`<time datetime="2026-12-08T15:00:00.000Z" title="Local time">${localDate}</time>`));
  assert.match(html, /<td class="quiz-achieved">—<\/td>/);
  assert.match(html, /0:01.250/);
  assert.match(html, /Not Recorded/);
  assert.match(html, /Fast &lt;Player>/);
  assert.doesNotMatch(html, /Fast <Player>/);
});

test("choosing a quiz suggestion submits that title exactly once", async (t) => {
  const f = fixture(t);
  await f.start();
  await f.advance(2000);
  const input = f.node("quiz-answer");
  input.value = "bo";
  await f.ui.input(input);
  const option = f.button("data-quiz-answer-option", "1");
  await f.ui.click(option);
  await f.ui.click(option);
  assert.equal(input.value, "Boku no Hero Academia");
  assert.equal(f.node("quiz-suggestions").hidden, true);
  const answers = f.calls.filter(({ path }) => path === "quiz-answer");
  assert.equal(answers.length, 1);
  assert.equal(answers[0].b.answer, "Boku no Hero Academia");
});

test("elapsed quiz clock advances through guesses and answer review, survives reload, and resets on restart", async (t) => {
  const f = fixture(t);
  await f.start();
  assert.match(f.ui.render(), /Elapsed Quiz Time/);
  await f.advance(5000);
  assert.equal(f.node("quiz-elapsed").textContent, "0:05");
  await f.advance(3000);
  assert.equal(f.node("quiz-elapsed").textContent, "0:08");
  await f.ui.load();
  f.ui.mount();
  await f.advance(2000);
  assert.equal(f.node("quiz-elapsed").textContent, "0:10");
  await f.ui.click(f.button("data-quiz-action", "quiz-restart"));
  assert.equal(f.node("quiz-elapsed").textContent, "0:00");
});

test("Competitive loading completes before starting the scored clock and cancellation never starts a run", async (t) => {
  let done, signal;
  const cached = {
    url: source => source==="pool-track" ? "blob:cached" : null,
    prepare: async (sources, server, options) => {
      assert.deepEqual(sources,["pool-track","unused-track"]);
      signal = options.signal;
      options.onProgress({ loaded: 0, total: 1, bytes: 0 });
      await new Promise((resolve) => (done = resolve));
      signal.throwIfAborted();
    },
  };
  const f = fixture(t, { audioCache: cached });
  await f.ui.load();
  await f.ui.click(f.button("data-quiz-open", "q"));
  f.ui.setServer("NAW");
  assert.ok(
    f.writes.some(
      ([key, value]) => key === "amqtours-quiz-server" && value === "NAW",
    ),
  );
  await f.ui.click({...f.button("data-quiz-mode"),dataset:{quizMode:"competitive"},setAttribute(){}});
  const start = f.ui.click(f.button("data-quiz-action", "quiz-start"));
  await flush();
  assert.match(f.ui.render(), /Loading Quiz Audio/);
  assert.equal(f.calls.filter((c) => c.path === "quiz-start").length, 0);
  done();
  await start;
  assert.equal(f.calls.filter((c) => c.path === "quiz-start").length, 1);
  assert.equal(f.audios.at(-1).src, "blob:cached");
  const restart = f.ui.click(f.button("data-quiz-action", "quiz-restart"));
  await flush();
  await f.ui.click(f.button("data-quiz-download-cancel"));
  done();
  await restart;
  assert.equal(signal.aborted, true);
  assert.equal(f.calls.filter((c) => c.path === "quiz-restart").length, 0);
});

test("Chanting opens while its leaderboard is pending and stays playable if it fails", {timeout:5000}, async t=>{
  const f=fixture(t,{yearTab:true});
  await f.ui.click(f.button('data-quiz-category','song-type'));
  await f.ui.click(f.button('data-st-agony'));
  const id='song-type-in-chanting';
  const endpoint='quiz-leaderboard?quiz='+id+'&page=1';
  await f.ui.click(f.button('data-quiz-open',id));
  assert.match(f.ui.render(),/Start Quiz/);
  assert.equal(f.calls.some(c=>c.path===endpoint),false);
  assert.match(f.ui.render(),/Start Quiz/);
});

test("a lock stalled before delivery is resent with its original text and receipt", {timeout:5000}, async t=>{
  const f=fixture(t,{transitions:true});
  await f.start(); await f.advance(2000);
  const gate=f.hold("quiz-answer-first");
  try {
    await f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
    const locks=f.calls.filter(c=>c.path==="quiz-answer");
    assert.equal(locks.length,2);
    assert.equal(locks[0].key,locks[1].key);
    assert.deepEqual(locks[0].b,locks[1].b);
    assert.match(f.node("question").outerHTML,/Correct!/);
  } finally {gate.release();}
});

test("a stalled save and a stalled progress check still deliver the original lock", {timeout:5000}, async t=>{
  const f=fixture(t,{transitions:true});
  await f.start();await f.advance(2000);
  const save=f.hold("quiz-answer-first"),read=f.hold("quiz-run?quiz=q");
  try{
    await f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
    const locks=f.calls.filter(c=>c.path==="quiz-answer");
    assert.equal(locks.length,2);
    assert.equal(locks[0].key,locks[1].key);
    assert.deepEqual(locks[0].b,locks[1].b);
    assert.match(f.node("question").outerHTML,/Correct!/);
  }finally{save.release();read.release();}
});

test("a delayed answer acknowledgement reveals the saved grade with one submission", {timeout:5000}, async t=>{
  const f=fixture(t,{transitions:true});
  await f.start();
  await f.advance(2000);
  const gate=f.hold("quiz-answer-reply");
  try{
    const confirming=f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
    assert.equal(f.node("quiz-pending-reveal").hidden,false);
    assert.equal(f.node("quiz-guess-controls").hidden,true);
    assert.equal(f.node("quiz-pending-guess").textContent,"Bocchi the Rock!");
    f.ui.key({key:"Enter",preventDefault(){}});
    await confirming;
    assert.match(f.node("question").outerHTML,/Correct!/);
    assert.equal(f.calls.filter(c=>c.path==="quiz-answer").length,1);
    assert.equal(f.calls.filter(c=>c.path==="quiz-next").length,0);
  }finally{gate.release();}
});

test("Quiz transitions patch only the question; readiness keeps the existing form and pending/failing actions unlock safely", async (t) => {
  const f = fixture(t, { transitions: true });
  await f.start();
  const pages = f.renders.filter((x) => x === "page").length;
  assert.equal(
    pages,
    2,
    "open and start only; audio readiness must not rebuild the page",
  );
  await f.advance(2000);
  const focuses = f.node("quiz-answer").focused;
  await f.audios[0].emit("canplay");
  assert.equal(f.node("quiz-answer").focused, focuses);
  const gate = f.hold("quiz-answer");
  const answer = f.ui.submit({
    elements: { answer: { value: "Bocchi the Rock!" } },
  });
  assert.equal(f.node("quiz-lock-answer").textContent, "Locking Answer…");
  assert.equal(f.node("quiz-lock-answer").disabled, true);
  await f.audios[0].emit("error");
  assert.equal(f.audios.length,1,"an answer-lock pause/error cannot restart sound while saving");
  await f.ui.submit({ elements: { answer: { value: "duplicate" } } });
  gate.release();
  await answer;
  assert.match(f.node("question").outerHTML, /Correct!/);
  assert.equal(f.node("next").disabled, false);
  await f.ui.click(f.button("data-quiz-action", "quiz-next"));
  assert.match(f.node("question").outerHTML, /Song 2 of 20/);
  await f.audios.at(-1).emit("loadedmetadata");
  await f.audios.at(-1).emit("canplay");
  await flush();
  assert.equal(f.renders.filter((x) => x === "page").length, pages);
  assert.equal(f.renders.filter((x) => x === "question").length, 2);
  assert.equal(f.calls.filter((c) => c.path === "quiz-answer").length, 1);
  assert.equal(f.calls.filter((c) => c.path === "quiz-ready").length, 2);
  await f.ui.submit({ elements: { answer: { value: "wrong" } } });
  const failing = f.hold("quiz-next");
  const pending = f.ui.click(f.button("data-quiz-action", "quiz-next"));
  assert.equal(f.node("next").disabled, true);
  assert.equal(f.node("next").textContent, "Loading Next Song…");
  failing.reject(Error("Temporarily unavailable"));
  await assert.rejects(pending, /Temporarily unavailable/);
  assert.equal(f.node("next").disabled, false);
  assert.equal(f.node("next").textContent, "Next Song (Enter)");
  assert.match(f.node("question").outerHTML, /Incorrect/);
});

test("answer response loss recovers the saved reveal and unsaved retries retain the request key", async (t) => {
  const f = fixture(t, { transitions: true });
  await f.start();
  await f.advance(2000);
  f.loseAnswerResponse();
  const answer = { elements: { answer: { value: "Bocchi the Rock!" } } };
  await f.ui.submit(answer);
  assert.match(f.node("question").outerHTML, /Correct!/);
  assert.equal(f.calls.filter((c) => c.path === "quiz-answer").length, 1);
  assert.equal(f.node("next").disabled, false);
  await f.ui.click(f.button("data-quiz-action", "quiz-next"));
  await f.audios.at(-1).emit("loadedmetadata");
  await f.audios.at(-1).emit("canplay");
  await f.advance(2000);
  const audio = f.audios.at(-1),
    plays = audio.plays;
  const gate = f.hold("quiz-answer");
  const pending = f.ui.submit(answer);
  assert.ok(audio.paused > 0, "audio stops when the player locks an answer");
  gate.reject(Error("Network unavailable"));
  await assert.rejects(pending, /Network unavailable/);
  assert.equal(f.node("quiz-lock-answer").disabled, false);
  assert.equal(f.node("quiz-lock-answer").textContent, "Lock Answer →");
  assert.ok(audio.plays > plays, "an unsaved answer resumes guessing audio");
  await f.ui.submit(answer);
  const attempts = f.calls.filter((c) => c.path === "quiz-answer");
  assert.equal(attempts.length, 3);
  assert.equal(attempts[1].key, attempts[2].key);
  assert.notEqual(attempts[0].key, attempts[1].key);
  assert.match(f.node("question").outerHTML, /Correct!/);
  f.finishNext();
  const list = f.hold("quizzes");
  await f.ui.click(f.button("data-quiz-action", "quiz-next"));
  assert.match(f.ui.render(), /<h1>Quiz Results<\/h1>/);
  list.reject(Error("List temporarily unavailable"));
  await flush();
  assert.match(f.ui.render(), /<h1>Quiz Results<\/h1>/);
});

test("Stop Quiz pauses audio immediately, never submits an answer, stays stopped through failure, and retries back to the list", async (t) => {
  const f = fixture(t, { transitions: true });
  await f.start();
  await f.advance(2000);
  assert.match(f.ui.render(), />Stop Quiz<\/button>/);
  const audio = f.audios.at(-1),
    answers = f.calls.filter((c) => c.path === "quiz-answer").length;
  const gate = f.hold("quiz-stop");
  const stopping = f.ui.click(f.button("data-quiz-action", "quiz-stop"));
  assert.ok(audio.paused > 0);
  await f.advance(30000);
  assert.equal(f.calls.filter((c) => c.path === "quiz-answer").length, answers);
  gate.reject(Error("temporarily unavailable"));
  await assert.rejects(stopping, /Audio stopped.*temporarily unavailable/);
  assert.equal(f.node("stop").textContent, "Retry Stop Quiz");
  assert.equal(f.node("quiz-answer").disabled, true);
  const count = f.audios.length;
  f.ui.mount();
  await f.advance(30000);
  assert.equal(f.audios.length, count);
  await f.ui.click(f.button("data-quiz-action", "quiz-stop"));
  assert.match(f.ui.render(), /quiz-list-header/);
  assert.equal(f.ui.active(), false);
  assert.equal(f.calls.filter((c) => c.path === "quiz-answer").length, answers);
  await f.ui.click(f.button("data-quiz-open", "q"));
  assert.match(f.ui.render(), /Start Preview/);
});

test("Song List button next to Play Quiz opens a cached song-list popup and closes via button or Escape", async (t) => {
  let mode = "romaji";
  const display = createQuizTitleDisplay([["Bocchi English", "Bocchi Romaji", ["Bocchi the Rock!"]]]);
  let prepared = false;
  const f = fixture(t, {
    animeTitle: (song) => display(song, mode),
    prepareTitles: async () => { prepared = true; },
  });
  await f.ui.load();
  assert.equal(prepared, false, "browsing the quiz list needs no anime-title table");
  const grid = f.ui.render();
  assert.match(
    grid,
    /<div class="quiz-tile-actions"><button class="button mint" data-quiz-open="q">Preview Quiz →<\/button><button type="button" class="button secondary" data-quiz-songs="q">Song List<\/button><\/div>/,
  );
  await f.ui.click(f.button("data-quiz-songs", "q"));
  assert.equal(prepared, true);
  const popup = f.ui.render();
  assert.match(popup, /Draft Quiz · Song List/);
  assert.match(popup, /<button type="button" class="quiz-working-titles" data-detail-popup="All Working Titles/);
  assert.doesNotMatch(popup, /title="All Working Titles/);
  assert.match(popup, /Seishun &lt;Complex>/);
  assert.doesNotMatch(popup, /Seishun <Complex>/);
  assert.match(popup, /Kessoku Band/);
  assert.match(popup, /Bocchi Romaji/);
  assert.doesNotMatch(popup, /Bocchi English/);
  mode = "english";
  assert.match(f.ui.render(), /Bocchi English/);
  assert.doesNotMatch(f.ui.render(), /Bocchi Romaji/);
  await f.ui.click(f.button("data-quiz-song-sort", "title"));
  let sorted = f.ui.render();
  assert.ok(sorted.indexOf('Guitar, Loneliness') < sorted.indexOf('Seishun &lt;Complex>'));
  assert.match(sorted, /<tr><td>2<\/td><td>Guitar/);
  assert.match(sorted, /aria-sort="ascending"><button[^>]+data-quiz-song-sort="title"/);
  await f.ui.click(f.button("data-quiz-song-sort", "title"));
  sorted = f.ui.render();
  assert.ok(sorted.indexOf('Seishun &lt;Complex>') < sorted.indexOf('Guitar, Loneliness'));
  assert.match(sorted, /aria-sort="descending"><button[^>]+data-quiz-song-sort="title"/);
  for (const key of ["artist", "anime", "index"]) {
    await f.ui.click(f.button("data-quiz-song-sort", key));
    assert.match(f.ui.render(), new RegExp('aria-sort="ascending"><button[^>]+data-quiz-song-sort="' + key + '"'));
  }
  assert.ok(f.ui.render().indexOf('Seishun &lt;Complex>') < f.ui.render().indexOf('Guitar, Loneliness'));
  assert.equal(
    f.calls.filter((c) => c.path === "quiz-songs?quiz=q").length,
    1,
  );
  await f.ui.click(f.button("data-quiz-songs-close"));
  assert.doesNotMatch(f.ui.render(), /quiz-songs-dialog/);
  await f.ui.click(f.button("data-quiz-leaderboard", "q"));
  assert.match(f.ui.render(), /data-quiz-songs="q">Song List<\/button>/);
  await f.ui.click(f.button("data-quiz-board-close"));
  await f.ui.click(f.button("data-quiz-songs", "q"));
  assert.match(f.ui.render(), /quiz-songs-dialog/);
  assert.match(f.ui.render(), /aria-sort="ascending"><button[^>]+data-quiz-song-sort="index"/);
  assert.equal(
    f.calls.filter((c) => c.path === "quiz-songs?quiz=q").length,
    1,
    "reuses cached song list for unchanged quiz version",
  );
  let prevented = 0;
  f.ui.key({
    key: "Escape",
    preventDefault() {
      prevented++;
    },
  });
  assert.equal(prevented, 1);
  assert.doesNotMatch(f.ui.render(), /quiz-songs-dialog/);
});

test("finished quiz recap shows escaped songs, right/wrong results and recorded times without another request", async (t) => {
  let mode = "romaji";
  const display = createQuizTitleDisplay([
    ["Bocchi English", "Bocchi Romaji", ["Bocchi the Rock!"]],
    ["Anime English", "Anime Romaji", ["Anime"]],
  ]);
  const f = fixture(t, { animeTitle: (song) => display(song, mode), history: [
    {title:"Song <One>",artist:"Artist",anime:"Anime",submittedAnswer:"Anime",correct:true,elapsedMs:4500,responseMs:2500},
    {title:"Song Two",anime:"Anime 2",submittedAnswer:"<Wrong>",correct:false,elapsedMs:null,responseMs:null},
  ] });
  await f.ui.load();
  await f.ui.click(f.button("data-quiz-open", "q"));
  await f.ui.click(f.button("data-quiz-recap"));
  assert.doesNotMatch(f.ui.render(), /quiz-recap-dialog/);
  await f.ui.click(f.button("data-quiz-action", "quiz-start"));
  await f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
  assert.match(f.ui.render(), /Correct Answer<\/span><p>Bocchi Romaji/);
  assert.match(f.ui.render(), /Your Answer<\/span><p>Bocchi the Rock!/);
  mode = "english";
  assert.match(f.ui.render(), /Correct Answer<\/span><p>Bocchi English/);
  f.finishNext();
  await f.ui.click(f.button("data-quiz-action", "quiz-next"));
  assert.match(f.ui.render(), /data-quiz-recap>Songs Played/);
  const count = f.calls.length;
  await f.ui.click(f.button("data-quiz-recap"));
  const html = f.ui.render();
  assert.match(html, /quiz-recap-dialog/);
  assert.match(html, /quiz-recap-correct/);
  assert.match(html, /quiz-recap-incorrect/);
  assert.match(html, /Song &lt;One>/);
  assert.match(html, /&lt;Wrong>/);
  assert.match(html, /0:04.500/);
  assert.match(html, /0:02.500/);
  assert.match(html, /Not Recorded/);
  assert.match(html, /Anime English/);
  mode = "romaji";
  assert.match(f.ui.render(), /Anime Romaji/);
  await f.ui.click(f.button("data-quiz-song-sort", "result"));
  await f.ui.click(f.button("data-quiz-song-sort", "result"));
  const recapHTML=()=>f.ui.render().split(' quiz-recap-dialog')[1];
  assert.ok(recapHTML().indexOf('Song Two') < recapHTML().indexOf('Song &lt;One>'));
  for (const key of ["elapsed", "response"]) {
    await f.ui.click(f.button("data-quiz-song-sort", key));
    await f.ui.click(f.button("data-quiz-song-sort", key));
    assert.ok(recapHTML().indexOf('Song &lt;One>') < recapHTML().indexOf('Song Two'), 'missing times stay last in descending order');
  }
  assert.equal(f.calls.length, count);
  await f.ui.click(f.button("data-quiz-songs-close"));
  assert.doesNotMatch(f.ui.render(), /quiz-recap-dialog/);
});

test("quiz leaderboard highlights the viewer when in Top 20 and appends a highlighted 21st row with placement, score and time when outside Top 20", async (t) => {
  const top20WithMe = fixture(t, {
    leaderboardRows: [
      { id: "p1", name: "Leader", best: 20, bestAt: 1000, durationMs: 35000 },
      { id: "host", name: "Me", best: 18, bestAt: 2000, durationMs: 42500 },
    ],
  });
  await top20WithMe.ui.click(top20WithMe.button("data-quiz-leaderboard", "q"));
  const inTopHtml = top20WithMe.ui.render();
  assert.match(
    inTopHtml,
    /<tr class="is-me" aria-current="true"><td>2<\/td><td><a href="\/player\/host">Me<\/a><\/td><td title="Time Set: [^"]+"><strong>18 \/ 20<\/strong><\/td><td class="quiz-duration">0:42\.500<\/td><td class="quiz-achieved"><time datetime="1970-01-01T00:00:02\.000Z"[^>]*>[^<]+<\/time><\/td><\/tr>/,
  );
  assert.doesNotMatch(inTopHtml, /is-outside-top/);

  const topRows = Array.from({ length: 20 }, (_, i) => ({
    id: "p" + (i + 1),
    name: "Player " + (i + 1),
    best: 20 - Math.floor(i / 5),
    bestAt: (i + 1) * 1000,
    durationMs: 30000 + i * 1000,
  }));
  const outsideTop20 = fixture(t, {
    leaderboardRows: topRows,
    leaderboardMe: {
      id: "host",
      name: "Me <Outside>",
      best: 14,
      bestAt: 50000,
      durationMs: 61250,
      rank: 24,
    },
  });
  await outsideTop20.ui.click(
    outsideTop20.button("data-quiz-leaderboard", "q"),
  );
  const outsideHtml = outsideTop20.ui.render();
  assert.equal((outsideHtml.match(/<tr/g) || []).length, 22);
  assert.match(
    outsideHtml,
    /<tr class="is-me is-outside-top" aria-current="true"><td>24<\/td><td><a href="\/player\/host">Me &lt;Outside><\/a><\/td><td title="Time Set: [^"]+"><strong>14 \/ 20<\/strong><\/td><td class="quiz-duration">1:01\.250<\/td><td class="quiz-achieved"><time datetime="1970-01-01T00:00:50\.000Z"[^>]*>[^<]+<\/time><\/td><\/tr>/,
  );
});

test("non-session transitions reuse buffered and in-flight audio and arm each song after the next-song reply", async (t) => {
  const f = fixture(t, { transitions: true, prefetch: true });
  await f.start();
  await f.advance(2000);
  assert.equal(f.audios.length, 1);

  await f.ui.submit({
    elements: { answer: { value: "Bocchi the Rock!" } },
  });
  assert.equal(
    f.audios.length,
    2,
    "reveal screen immediately creates the next song audio element",
  );
  const prefetched = f.audios[1];
  assert.equal(prefetched.src, "https://example.com/song-1.mp3");
  f.ui.setVolume(65);
  assert.equal(prefetched.volume, 0.65);

  await prefetched.emit("loadedmetadata");
  assert.equal(prefetched.currentTime, 25);
  await prefetched.emit("canplay");

  const readyCallsBefore = f.calls.filter((c) => c.path === "quiz-ready").length;
  await f.ui.click(f.button("data-quiz-action", "quiz-next"));
  await flush();
  const nextCall = f.calls.filter((c) => c.path === "quiz-next").at(-1);
  assert.equal(nextCall.b.ready, undefined);
  assert.equal(
    f.calls.filter((c) => c.path === "quiz-ready").length,
    readyCallsBefore + 1,
    "arms the server clock after the next-song reply when the client cannot play optimistically",
  );
  assert.equal(
    f.audios.length,
    2,
    "reuses the prefetched audio element instead of creating a duplicate",
  );
  assert.equal(prefetched.plays, 1);

  // Now answer song 2 and click Next BEFORE the prefetched song 3 finishes buffering.
  await f.ui.submit({
    elements: { answer: { value: "Bocchi the Rock!" } },
  });
  assert.equal(f.audios.length, 3);
  const inFlight = f.audios[2];
  assert.equal(inFlight.src, "https://example.com/song-2.mp3");

  await f.ui.click(f.button("data-quiz-action", "quiz-next"));
  const secondNextCall = f.calls.filter((c) => c.path === "quiz-next").at(-1);
  assert.equal(secondNextCall.b.ready, undefined);
  assert.equal(
    f.audios.length,
    3,
    "still reuses the in-flight audio element rather than restarting download",
  );
  await inFlight.emit("loadedmetadata");
  await inFlight.emit("canplay");
  await flush();
  assert.equal(
    f.calls.filter((c) => c.path === "quiz-ready").length,
    readyCallsBefore + 2,
  );
  assert.equal(inFlight.plays, 1);
});


test("a quiz readiness outage can be retried without replacing loaded audio or changing the request key", async t => {
  const f = fixture(t,{readyFailures:2});
  await f.start();await f.advance(2000);
  assert.equal(f.node("quiz-time-left").textContent,"Waiting for quiz server");
  assert.equal(f.node("play").textContent,"Reconnect");
  await f.ui.click(f.button("data-quiz-play"));
  await flush();
  const attempts = f.calls.filter(c=>c.path === "quiz-ready");
  assert.equal(attempts.length,3);
  assert.equal(new Set(attempts.map(c=>c.key)).size,1);
  assert.equal(f.audios.length,1);
  assert.notEqual(f.node("quiz-time-left").textContent,"Waiting for quiz server");
});

test("a silent quiz audio stall and a failed mirror recover on the same unanswered song", async t => {
  const f = fixture(t, {firstAudio:"https://naedist.animemusicquiz.com/song.mp3"});
  await f.ui.load();
  await f.ui.click(f.button("data-quiz-open","q"));
  await f.ui.click(f.button("data-quiz-action","quiz-start"));
  const first = f.audios.at(-1);
  await f.advance(6000);
  const second = f.audios.at(-1);
  assert.equal(first.src, "");
  assert.match(second.src, /naedist/);
  await second.emit("error");
  const third = f.audios.at(-1);
  assert.match(third.src, /nawdist/);
  assert.equal(f.calls.filter(c=>c.path === "quiz-ready" || c.path === "quiz-answer").length,0);
  await third.emit("loadedmetadata");
  await third.emit("canplay");
  await f.advance(2000);
  assert.equal(f.calls.filter(c=>c.path === "quiz-ready").length,1);
  assert.equal(f.audios.length,3);
});

test("drawn quizzes play a fallback before asking the server to start the guess timer", async t=>{
  const primary='https://naedist.animemusicquiz.com/retired.mp3',alt='https://naedist.animemusicquiz.com/backup.mp3';
  const relay='api/quiz-media/drawn-0.mp3?quiz=year-2025&run=run&region=NAE';
  const f=fixture(t,{yearTab:true,firstAudio:primary,roundAudio:{audioAlternates:[alt],audioRelay:relay,types:Array(30).fill('OP')}});
  await f.ui.click(f.button('data-quiz-category','year'));
  await f.ui.click(f.button('data-quiz-open','year-2025'));
  await f.ui.click(f.button('data-quiz-action','quiz-start'));
  const expected=['https://eudist.animemusicquiz.com/retired.mp3',primary,'https://nawdist.animemusicquiz.com/retired.mp3'];
  for(const [i,src] of expected.entries()){
    assert.equal(f.audios[i].src,src);
    await f.audios[i].emit('error');
    assert.equal(f.calls.filter(c=>c.path==='quiz-ready').length,0);
  }
  assert.ok(f.audios[3].src.endsWith(relay));
  await f.audios[3].emit('error');
  assert.equal(f.audios[4].src,'https://eudist.animemusicquiz.com/backup.mp3');
  await f.audios[4].emit('loadedmetadata');
  await f.audios[4].emit('canplay');
  await f.advance(2000);
  assert.equal(f.audios[4].plays,1);
  assert.equal(f.calls.filter(c=>c.path==='quiz-ready').length,1);
  assert.equal(f.node('quiz-answer').disabled,false);
});

test("a slow source keeps loading while its sample buffer grows", async t => {
  const f = fixture(t);
  await f.ui.load();
  await f.ui.click(f.button("data-quiz-open", "q"));
  await f.ui.click(f.button("data-quiz-action", "quiz-start"));
  const player = f.audios[0];
  await player.emit("loadedmetadata");
  let ahead = 0.2;
  player.buffered = { length: 1, start: () => player.currentTime, end: () => player.currentTime + ahead };
  await player.emit("canplay");
  await f.advance(4000);
  ahead = 1;
  await f.advance(4000);
  assert.equal(f.audios.length, 1);
  assert.equal(player.plays, 0);
  ahead = 3;
  await f.advance(2200);
  assert.equal(f.audios.length, 1);
  assert.equal(player.plays, 1);
  assert.equal(f.calls.filter(c => c.path === "quiz-ready").length, 1);
});

test("failed prebuffered/blob playback releases decoders, recovers once using the direct URL and keeps the original deadline; explicit retry replaces the failed player", async t => {
 const f=fixture(t,{transitions:true,prefetch:true,audioCache:{url:()=>"blob:cached-mp3"}});
 await f.start();await f.advance(2000);
 await f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
 assert.equal(f.audios[0].src, "", "finished song releases its source");
 const buffered=f.audios[1];await buffered.emit("loadedmetadata");await buffered.emit("canplay");
 const before=f.calls.filter(c=>c.path==="quiz-ready").length;
 buffered.playError=Object.assign(Error("Decoder failed"),{name:"NotSupportedError"});
 await f.ui.click(f.button("data-quiz-action","quiz-next"));await flush();
 assert.equal(buffered.plays,1);await f.advance(4000);
 const replacement=f.audios[2];
 assert.equal(buffered.src,"");assert.equal(replacement.src,"https://example.com/song-1.mp3");
 await replacement.emit("loadedmetadata");assert.equal(replacement.currentTime,25,"decoder failure before playback preserves the full sample");
 await replacement.emit("canplay");await flush();assert.equal(replacement.plays,1);
 assert.equal(f.calls.filter(c=>c.path==="quiz-ready").length,before+1,"one readiness write for song two and no reset on decoder replacement");
 await buffered.emit("error");assert.equal(f.audios.length,3,"retired listeners cannot affect the new player");
 await replacement.emit("error");assert.equal(f.audios.length,3,"automatic recovery is bounded");assert.equal(f.node("quiz-audio-status").textContent,"Audio Could Not Load");
 await f.ui.click(f.button("data-quiz-play"));assert.equal(f.audios.length,4);assert.equal(replacement.src,"");
 await f.audios[3].emit("loadedmetadata");await f.audios[3].emit("canplay");await flush();assert.equal(f.audios[3].plays,1);
 f.ui.leave();assert.ok(f.audios.every(a=>a.src===""));
});

test("stale prebuffer readiness never arms the next deadline while Firefox is seeking or has discarded decoded data", async t => {
 const f=fixture(t,{transitions:true,prefetch:true});await f.start();await f.advance(2000);
 await f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});const buffered=f.audios[1];
 await buffered.emit("loadedmetadata");await buffered.emit("canplay");buffered.readyState=1;buffered.seeking=true;
 await f.ui.click(f.button("data-quiz-action","quiz-next"));
 assert.equal(f.calls.filter(c=>c.path==="quiz-next").at(-1).b.ready,undefined);
 assert.equal(buffered.plays,0);buffered.seeking=false;buffered.readyState=4;await buffered.emit("seeked");await flush();assert.equal(buffered.plays,1);
});

test("the next song recovers when metadata and buffered data arrive without another media event", async t => {
  const f = fixture(t, { transitions: true, prefetch: true });
  await f.start();
  await f.advance(2000);
  await f.ui.submit({ elements: { answer: { value: "Bocchi the Rock!" } } });
  const player = f.audios.at(-1);
  player.readyState = 1;
  await f.ui.click(f.button("data-quiz-action", "quiz-next"));
  const readyCount = () => f.calls.filter(c => c.path === "quiz-ready").length;
  await f.advance(400);
  assert.equal(player.currentTime, 25, "seek to this question's chosen sample");
  assert.equal(readyCount(), 1);
  let end = 25.3;
  player.readyState = 3;
  player.buffered = { length: 1, start: () => 25, end: () => end };
  await f.advance(1000);
  assert.equal(player.plays, 0);
  end = 32;
  await f.advance(400);
  assert.equal(f.audios.length, 2);
  assert.equal(player.plays, 1);
  assert.equal(readyCount(), 2);
  assert.equal(f.calls.filter(c => c.path === "quiz-answer").length, 1);
});

test("delayed quiz responses and device clock changes do not make the countdown disagree with the server", async t => {
  const f = fixture(t, { responseLag: { "quiz-ready": 6000 } });
  await f.start();
  await f.advance(2000);
  assert.equal(f.node("quiz-time-left").textContent, "14s");
  f.skewClock(90000);
  await f.advance(0);
  assert.equal(f.node("quiz-time-left").textContent, "14s");
  assert.equal(f.calls.filter(c => c.path === "quiz-answer").length, 0);
  await f.advance(16000);
  assert.equal(f.calls.filter(c => c.path === "quiz-answer").length, 1);
});


test("the final lock freezes the clock and waits on the result until Finish Quiz is pressed",async t=>{
  const f=fixture(t,{transitions:true,lastSong:true});
  await f.start();
  await f.advance(2000);
  f.finishNext();
  const gate=f.hold("quiz-answer-reply");
  const saving=f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
  const atLock=f.node("quiz-elapsed").textContent;
  await f.advance(4000);
  assert.equal(f.node("quiz-elapsed").textContent,atLock);
  gate.release();
  await saving;
  assert.match(f.ui.render(),/Correct!.*Finish Quiz/s);
  assert.equal(f.calls.some(c=>c.path==="quiz-next"),false);
  await f.ui.click(f.button("data-quiz-action","quiz-next"));
  assert.equal(f.calls.filter(c=>c.path==="quiz-next").length,1);
});

test("fast session starts buffered next audio before acknowledgment without replacing the input on confirmation", async t => {
  const f=fixture(t,{transitions:true,prefetch:true,fastSession:true});
  await f.start();
  await f.advance(2000);
  f.node("quiz-answer").value="Bocchi the Rock!";
  await f.ui.submit({elements:{answer:f.node("quiz-answer")}});
  const nextAudio=f.audios.at(-1);
  await nextAudio.emit("loadedmetadata");
  await nextAudio.emit("canplay");
  const gate=f.hold("quiz-session?run=run");
  const transition=f.ui.click(f.button("data-quiz-action","quiz-next"));
  await flush();
  assert.equal(nextAudio.plays,1,"playback starts while the Next acknowledgment is still delayed");
  assert.match(f.ui.render(), /is-correct"><button[^>]+aria-label="Song 1, Correct, show details"/);
  assert.match(f.ui.render(), /is-current" aria-label="Song 2: Current Song/);
  assert.equal(f.node("quiz-answer").disabled,false,"typing is available immediately");
  assert.equal(f.node("quiz-lock-answer").disabled,false,"submission is available before Next acknowledgment");
  f.node("quiz-answer").value="Boku";
  await f.ui.input(f.node("quiz-answer"));
  const renderCount=f.renders.length;
  await f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
  await f.ui.submit({elements:{answer:{value:"Changed"}}});
  assert.ok(nextAudio.paused>0,"queued lock pauses playback immediately");
  assert.equal(f.node("quiz-lock-answer").disabled,true,"one queued submission is immutable");
  gate.release();
  await transition;
  await flush();
  assert.equal(f.renders.length,renderCount+1,"only the queued answer reveal replaces the textbox");
  assert.equal(f.calls.filter(c=>c.b?.action==="quiz-answer"&&c.b.index===1).length,1);
  assert.equal(f.calls.find(c=>c.b?.action==="quiz-answer"&&c.b.index===1).b.answer,"Bocchi the Rock!");
  assert.match(f.ui.render(), /is-correct"><button[^>]+aria-label="Song 1, Correct, show details"/);
  assert.ok(f.calls.some(c=>c.path==="quiz-session?run=run" && c.b.action==="quiz-answer"));
  assert.equal(f.calls.filter(c=>c.path==="quiz-answer").length,0);
  const prefetched2=f.audios.at(-1);await prefetched2.emit("loadedmetadata");await prefetched2.emit("canplay");
  await f.ui.click(f.button("data-quiz-action","quiz-next"));
  f.loseAnswerResponse();
  await f.ui.submit({elements:{answer:{value:"Bocchi the Rock!"}}});
  assert.ok(f.calls.some(c=>c.path==="quiz-session?run=run" && !c.b),"lost acknowledgment uses the isolated saved reveal");
  assert.equal(f.calls.filter(c=>c.path.startsWith("quiz-run?")).length,1,"only initial loading used the economy run endpoint");
  const nextAudio2=f.audios.at(-1);
  await nextAudio2.emit("loadedmetadata");
  await nextAudio2.emit("canplay");
  const failure=f.hold("quiz-session?run=run");
  const failedNext=f.ui.click(f.button("data-quiz-action","quiz-next"));
  await flush();
  const first=f.calls.at(-1);
  failure.reject(Object.assign(Error("Offline"),{retryable:true}));
  await assert.rejects(failedNext,/next song could not be confirmed/i);
  await f.ui.click(f.button("data-quiz-action","quiz-next"));
  const retry=f.calls.filter(c=>c.b?.action==="quiz-next").at(-1);
  assert.equal(retry.key,first.key,"uncertain Next retries retain their key and body");
  assert.deepEqual(retry.b,first.b);
});


test("favorite priority composes with quiz sorting/search/category and saves account preferences", async (t) => {
  const oldDocument = globalThis.document;
  globalThis.document = {querySelector:()=>null};
  t.after(()=>globalThis.document=oldDocument);
  const quizzes = [
    {id:"a",name:"Alpha",songs:20,best:0},
    {id:"b",name:"Beta",songs:40,best:10,favorited:1},
    {id:"c",name:"Gamma",songs:30,best:20,favorited:1},
    {id:"d",name:"Composer",songs:80,best:0,category:"composers",favorited:1},
  ];
  let saves=0, fail=false, resolve;
  const storage = new Map(), pending = () => new Promise(r=>resolve=r);
  let gate;
  const ui=createQuizUI({escape,getState:()=>({me:{id:"p"}}),onRender:()=>{},
    storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    api:async(path,b)=>{
      if(path==="quizzes")return {quizzes:structuredClone(quizzes)};
      assert.equal(path,"quiz-favorite");saves++;
      if(gate)await gate;
      if(fail)throw Error("Not saved");
      quizzes.find(q=>q.id===b.quiz).favorited=b.favorited;
      return b;
    }});
  const button=(attr,value)=>({dataset:{quizFavorite:value,quizCategory:value},hasAttribute:k=>k===attr});
  const order=()=>[...ui.render().matchAll(/data-quiz-open="([^"]+)"/g)].map(m=>m[1]);
  await ui.load();ui.setSort("pool-desc");ui.setFavoritesFirst(true);
  assert.deepEqual(order(),["b","c","a"]);
  ui.setSort("name");assert.deepEqual(order(),["b","c","a"]);
  ui.setHidePerfect(true);assert.deepEqual(order(),['b','a']);
  assert.match(ui.render(),/id="quiz-hide-perfect" checked/);
  ui.setSearch('Gamma');assert.match(ui.render(),/No Quizzes Match/);assert.deepEqual(order(),[]);
  ui.setSearch('');ui.setHidePerfect(false);assert.deepEqual(order(),['b','c','a']);
  ui.setSearch("Alpha");assert.deepEqual(order(),["a"]);
  ui.setSearch("");ui.setFavoritesFirst(false);assert.deepEqual(order(),["a","b","c"]);
  ui.setFavoritesFirst(true);gate=pending();
  const saving=ui.click(button("data-quiz-favorite","a"));
  await ui.click(button("data-quiz-favorite","a"));assert.equal(saves,1);
  resolve();await saving;gate=null;
  assert.deepEqual(order(),["a","b","c"]);
  assert.match(ui.render(),/class="quiz-favorite is-selected"[^>]*data-quiz-favorite="a"[^>]*aria-pressed="true"/);
  fail=true;await assert.rejects(ui.click(button("data-quiz-favorite","a")),/Not saved/);
  assert.deepEqual(order(),["a","b","c"]);fail=false;
  await ui.load();assert.deepEqual(order(),["a","b","c"]);
  await ui.click(button("data-quiz-category","composers"));assert.deepEqual(order(),["d"]);
  assert.equal(storage.get("amqtours-quiz-favorites-first"),"1");
  ui.setHidePerfect(true);assert.deepEqual(order(),['d']);
  assert.equal(storage.get('amqtours-quiz-hide-perfect'),'1');
  const restored=createQuizUI({escape,getState:()=>({me:{id:'p'}}),onRender:()=>{},storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},api:async()=>({quizzes:structuredClone(quizzes)})});
  await restored.load();assert.doesNotMatch(restored.render(),/data-quiz-open="c"/);
  assert.match(restored.render(),/id="quiz-hide-perfect" checked/);
});

test('published quiz gameplay shows an inline leaderboard and reuses it between renders',async t=>{
  const f=fixture(t,{published:1});
  await f.start();
  f.ui.mount();f.ui.mount();
  assert.match(f.ui.render(),/data-side-board/);
  assert.equal(f.calls.filter(c=>c.path.startsWith('quiz-leaderboard?')).length,1);
});

test('finishing a published quiz refreshes the results sidebar once with the saved score',async t=>{
  const rows=[];
  const f=fixture(t,{published:1,leaderboardRows:rows});
  await f.start();
  f.ui.mount();
  await flush();
  const boardRequests=()=>f.calls.filter(c=>c.path.startsWith('quiz-leaderboard?')).length;
  const before=boardRequests();
  await f.ui.submit({elements:{answer:{value:'Bocchi the Rock!'}}});
  rows.push({id:'p',name:'Updated finisher',best:1,rank:1,durationMs:30000});
  f.finishNext();
  await f.ui.click(f.button('data-quiz-action','quiz-next'));
  f.ui.mount();
  await flush();
  f.ui.mount();
  assert.match(f.ui.render(),/Quiz Results[\s\S]*quiz-with-sidebar quiz-results-layout[\s\S]*data-side-board[\s\S]*Updated finisher/);
  assert.equal(boardRequests(),before+1);
});

test('published quiz lobby loads the sidebar before starting and keeps the mobile leaderboard button',async t=>{
  const f=fixture(t,{published:1,gachaLayout:true,leaderboardRows:[{id:'player',name:'Ranked Player',best:17,durationMs:35000}]});
  await f.ui.load();
  await f.ui.click(f.button('data-quiz-open','q'));
  f.ui.mount();
  await flush();
  const html=f.ui.render();
  assert.match(html,/Quiz Lobby/);
  assert.match(html,/quiz-with-sidebar/);
  assert.match(html,/data-side-board[\s\S]*Ranked Player/);
  assert.match(html,/data-quiz-leaderboard="q"/);
  assert.equal(f.calls.filter(c=>c.path.startsWith('quiz-leaderboard?')).length,1);
  assert.equal(f.audios.length,0);
});

test('Year directory opens annual and decade boards with the right score scale and columns',async t=>{
  const f=fixture(t,{yearTab:true,leaderboardRows:[{id:'p',name:'Player',rank:1,best:28,yearsPlayed:1}]});
  await f.ui.click(f.button('data-quiz-category','year'));
  const directory=f.ui.render();
  for(const [id,title,score] of [['year-2025','2025','30'],['decade-2020','2020s','30']]){
    assert.ok(directory.includes('data-quiz-leaderboard="'+id+'"'));
    await f.ui.click(f.button('data-quiz-leaderboard',id));
    const dialog=f.ui.render().split('data-quiz-board-dialog').pop();
    assert.ok(dialog.includes(title+' leaderboard'));
    assert.ok(dialog.includes('28 / '+score+'</strong>'));
    assert.equal(dialog.includes('Years Played'),id.startsWith('decade'));
    if(id.startsWith('decade'))assert.ok(dialog.includes('<td>1 / 1</td>'));
    assert.ok(!dialog.includes('Time Taken'));
    assert.ok(!dialog.includes('Date Achieved'));
    await f.ui.click(f.button('data-quiz-board-close'));
  }
  assert.equal(f.audios.length,0);
});
