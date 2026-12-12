const key = 'amq-color-vision';
function apply(value) {
  if (['blue-orange','violet-gold'].includes(value)) document.documentElement.dataset.vision = value;
  else delete document.documentElement.dataset.vision;
}
export function setVision(value) {
  apply(value);
  try { localStorage.setItem(key,value); } catch {}
}
function load() {
  try { apply(localStorage.getItem(key)); } catch {}
}
load();
window.addEventListener('storage',event => { if(event.key === key) load(); });
window.addEventListener('pageshow',load);
