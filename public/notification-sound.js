const bellUrl = new URL("./notification-bell.mp3", import.meta.url);
const preferenceKey = "amqtours-notification-sound";
const volumeKey = "amqtours-notification-volume";
let localEnabled = true;
let localVolume = 100;
function soundVolume() {
  try {
    const saved = localStorage.getItem(volumeKey);
    if(saved!==null && Number.isFinite(Number(saved))) return Math.min(100,Math.max(0,Number(saved)));
  } catch {}
  return localVolume;
}

function soundEnabled() {
  try { return localStorage.getItem(preferenceKey) !== "off"; }
  catch { return localEnabled; }
}

export function notificationSoundControl() {
  return '<label class="inbox-pref">Notification Sound<input type="checkbox" role="switch" data-notification-sound'+
    (soundEnabled()?' checked':'')+'></label>' +
    '<label class="inbox-pref inbox-volume">Notification Volume <span><input type="range" min="0" max="100" data-notification-volume value="'+soundVolume()+'"><output>'+soundVolume()+'%</output></span></label>';
}

export function bindNotificationSoundControl(root) {
  const volume=root.querySelector("[data-notification-volume]");
  volume.addEventListener("input",()=>{
    localVolume=volume.valueAsNumber;
    volume.nextElementSibling.value=localVolume+"%";
    try{localStorage.setItem(volumeKey,String(localVolume));}catch{}
  });
  root.querySelector("[data-notification-sound]").addEventListener("change",event=>{
    localEnabled = event.target.checked;
    try { localStorage.setItem(preferenceKey,localEnabled?"on":"off"); }
    catch { /* The choice still applies for the current page. */ }
  });
}

export function installNotificationSound() {
  let player, latest;
  let context, sample;

  function unlock() {
    const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AudioContext) return;
    try {
      context ??= new AudioContext();
      if (context.state !== "running") void context.resume().catch(() => {});
      sample ??= fetch(bellUrl).then(async response => {
        if (!response.ok) throw Error("Notification sound unavailable.");
        return context.decodeAudioData(await response.arrayBuffer());
      }).catch(() => { sample = null; });
    } catch { /* Browsers can restrict audio until the user interacts. */ }
  }
  document.addEventListener("click", unlock, {capture: true});
  document.addEventListener("keydown", unlock, {capture: true});

  return function observe(owner, notificationId) {
    if (owner !== player) {
      player = owner;
      latest = undefined;
    }
    if (!owner || !Number.isSafeInteger(notificationId)) return;
    const isNew = latest !== undefined && notificationId > latest;
    latest = Math.max(latest ?? 0, notificationId);
    if (!isNew || !sample || !soundEnabled() || document.hidden || !document.hasFocus()) return;
    void sample.then(buffer => {
      if (!buffer || player !== owner || !soundEnabled() || context.state !== "running" || document.hidden || !document.hasFocus()) return;
      const volume=soundVolume();
      if(!volume)return;
      const gain=context.createGain();
      gain.gain.value=volume/100;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(gain).connect(context.destination);
      source.onended = () => {source.disconnect();gain.disconnect();};
      source.start();
    }).catch(() => {});
  };
}
