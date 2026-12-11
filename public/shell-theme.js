const key = 'amqtours-sidebar-collapsed';
const sidebar = document.querySelector('.sidebar, .play-sidebar');
const logo = sidebar.querySelector('.amq-wordmark');
const toggle = sidebar.querySelector('.shell-collapse');
const desktop = matchMedia('(min-width:851px)');
const homeLabel = logo.getAttribute('aria-label');
let minimized = false;
try { minimized = localStorage.getItem(key) === '1'; } catch {}

function sync() {
  const collapsed = minimized && desktop.matches;
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  logo.title = collapsed ? 'Expand sidebar' : homeLabel;
  logo.setAttribute('aria-label', logo.title);
}
function change(value) {
  minimized = value;
  try { localStorage.setItem(key, value ? '1' : '0'); } catch {}
  sync();
}
toggle.addEventListener('click', () => { change(true); logo.focus(); });
logo.addEventListener('click', event => {
  if (!minimized || !desktop.matches) return;
  event.preventDefault();
  event.stopPropagation();
  change(false);
  toggle.focus();
});
desktop.addEventListener('change', sync);
window.addEventListener('storage', event => {
  if (event.key === key || event.key === null) { minimized = event.newValue === '1'; sync(); }
});
const play = sidebar.querySelector('.shell-switch [data-mobile-key=play]');
if (play && location.hostname.endsWith('.github.io')) play.href = 'https://amqtours.app/play/';
sync();
