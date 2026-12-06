export const QUIZ_SERVERS = ["EU", "NAE", "NAW"];
export function quizAudioUrl(value, server = "EU") {
  const url = new URL(value,import.meta.url);
  if (!QUIZ_SERVERS.includes(server)) throw Error("Choose a quiz server.");
  if (/^(eu|nae|naw)dist\.animemusicquiz\.com$/i.test(url.hostname))
    url.hostname = server.toLowerCase() + "dist.animemusicquiz.com";
  else if (isQuizTrack(url)) url.searchParams.set("region",server);
  return url.href;
}
function isQuizTrack(url) {
  const prefix = new URL("api/quiz-media/",import.meta.url);
  return url.origin === prefix.origin && url.pathname.startsWith(prefix.pathname);
}
export function quizAudioMirrors(source, server) {
  return [...new Set([server, ...QUIZ_SERVERS].map(region => quizAudioUrl(source, region)))];
}

const poolId = /^[a-f0-9]{32}$/;
async function downloadAudio(url, server, fetcher, signal, priority, quiz) {
  let failure;
  const privatePool = poolId.test(url);
  const mirrors = privatePool ? [...new Set([server,...QUIZ_SERVERS])] : quizAudioMirrors(url, server);
  for (const mirror of mirrors) {
    signal?.throwIfAborted();
    try {
      const timeout = AbortSignal.timeout(30000);
      const address = privatePool ? new URL("api/quiz-pool?quiz="+encodeURIComponent(quiz),import.meta.url).href : mirror;
      const response = await fetcher(address, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        priority, credentials: privatePool || isQuizTrack(new URL(address)) ? "same-origin" : "omit", referrerPolicy: "no-referrer", cache: "no-store",
        ...(privatePool ? {headers:{"X-Quiz-Recording":url,"X-Quiz-Region":mirror}} : {}),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw Error("Audio download failed (" + response.status + ").");
      }
      const blob = await response.blob();
      if (!blob.size || (blob.type && !blob.type.startsWith("audio/") &&
          !blob.type.startsWith("application/octet-stream")))
        throw Error("The server did not return a playable MP3.");
      return blob;
    } catch (error) {
      signal?.throwIfAborted();
      failure = error;
    }
  }
  throw failure;
}

// Blob URLs and downloaded bytes live only in this page, never Cache Storage,
// IndexedDB or a service worker. Closing/reloading the page releases the cache.
export function createQuizAudioCache({
  fetcher = globalThis.fetch,
  createUrl = (b) => URL.createObjectURL(b),
  revokeUrl = (u) => URL.revokeObjectURL(u),
} = {}) {
  const files = new Map();
  function cacheKey(source, server) {
    if (poolId.test(source)) return source;
    const url = new URL(quizAudioUrl(source, server));
    // Pool handles identify the same recording on every regional mirror.
    if (isQuizTrack(url) && url.searchParams.get("pool")==="1") url.searchParams.delete("region");
    return url.href;
  }
  return {
    url(source, server) {
      return files.get(cacheKey(source, server))?.url || null;
    },
    clear() {
      for (const f of files.values()) revokeUrl(f.url);
      files.clear();
    },
    async prepare(sources, server, { signal, priority, tags, quiz, onProgress = () => {} } = {}) {
      const urls = [...new Set(sources.map((s) => cacheKey(s, server)))];
      const keep = new Set(urls);
      const tagsByUrl = new Map();
      if (Array.isArray(tags) && tags.length===sources.length) {
        const previous = new Map([...files].filter(([,f])=>f.tag).map(([key,f])=>[f.tag,key]));
        sources.forEach((source,i)=>{
          const url=cacheKey(source,server), tag=tags[i];
          if (!tag) return;
          tagsByUrl.set(url,tag);
          const old=previous.get(tag);
          if (old && !keep.has(old) && files.has(old) && !files.has(url)) {
            files.set(url,files.get(old));
            files.delete(old);
          }
        });
      }
      for (const [key,file] of files) {
        if (!keep.has(key) && (poolId.test(key) || isQuizTrack(new URL(key)))) { revokeUrl(file.url); files.delete(key); }
      }
      let cursor = 0,
        loaded = urls.filter((u) => files.has(u)).length,
        bytes = urls.reduce((sum, u) => sum + (files.get(u)?.bytes || 0), 0),
        failed = null;
      const progress = () => onProgress({ loaded, total: urls.length, bytes });
      progress();
      const work = async () => {
        while (cursor < urls.length && !failed) {
          signal?.throwIfAborted();
          const url = urls[cursor++];
          if (files.has(url)) continue;
          try {
            const blob = await downloadAudio(url, server, fetcher, signal, priority, quiz);
            signal?.throwIfAborted();
            // These are validated MP3 sources. Generic/legacy MIME headers
            // must not become an unsupported blob source in Firefox.
            const mp3 = blob.type === "audio/mpeg" ? blob : new Blob([blob], { type: "audio/mpeg" });
            files.set(url, { url: createUrl(mp3), bytes: blob.size, tag:tagsByUrl.get(url) });
            loaded++;
            bytes += blob.size;
            progress();
          } catch (error) {
            failed = error;
          }
        }
      };
      await Promise.all([work(), work()]);
      if (failed) throw failed;
      signal?.throwIfAborted();
      return { loaded, total: urls.length, bytes };
    },
  };
}

// Keep only the sliding audio window for this quiz. Foreground playback streams
// independently, even if a mirror rejects cross-origin background downloads.
export function createRollingQuizAudio(makeCache=createQuizAudioCache) {
  const entries=new Map();
  let owner=null, active=0, queue=[];
  function discard(source,entry){
    entries.delete(source);
    entry.controller.abort();
    entry.cache.clear();
  }
  function pump(){
    while(active<2 && queue.length){
      const entry=queue.shift();
      if(entry.controller.signal.aborted)continue;
      active++;
      const timeout=setTimeout(()=>entry.controller.abort(),15000);
      entry.pending=entry.cache.prepare([entry.source],entry.server,{signal:entry.controller.signal,priority:'low'})
        .catch(()=>{}).finally(()=>{
          clearTimeout(timeout);
          active--;
          entry.pending=null;
          if(entry.controller.signal.aborted)entry.cache.clear();
          pump();
        });
    }
  }
  function clear(){
    queue=[];
    for(const [source,entry] of entries)discard(source,entry);
    owner=null;
  }
  return {
    clear,
    url(source,server){return entries.get(source)?.cache.url(source,server);},
    pending(source){return entries.get(source)?.pending;},
    update(runId,server,sources){
      const key=runId+' '+server;
      if(key!==owner){clear();owner=key;}
      const keep=new Set(sources);
      for(const [source,entry] of entries)if(!keep.has(source))discard(source,entry);
      for(const source of sources.slice(1)){
        if(!source||entries.has(source))continue;
        const entry={source,server,cache:makeCache(),controller:new AbortController()};
        entries.set(source,entry);
        queue.push(entry);
      }
      pump();
    },
  };
}
