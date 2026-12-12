import {mountShell, shellParent} from './shell-session.js?v=tour-header';

const entry = document.querySelector('[data-amq-shell]').dataset;
const mode = entry.amqShell;
const standalone = new URLSearchParams(location.search).has('demo') || location.hostname.endsWith('.github.io') || location.protocol === 'file:';
const host = shellParent();

// One shared cutoff for the outer tab, both player frames and the standalone demo.
function applyChristmasTheme() {
  const end = Date.parse('2027-01-12T23:46:00+09:00');
  if (Date.now() >= end) return;
  const meta = document.querySelector('meta[name="theme-color"]');
  const originalColor = meta.content;
  const theme = document.createElement('link');
  theme.rel = 'stylesheet';
  theme.href = new URL('christmas.css?v=2026', import.meta.url).href;
  document.head.append(theme);
  meta.content = '#0b1210';

  let timer;
  function checkExpiry() {
    clearTimeout(timer);
    const remaining = end - Date.now();
    if (remaining > 0) {
      // A month exceeds the browser's maximum single timeout.
      timer = setTimeout(checkExpiry, Math.min(remaining, 86_400_000));
      return;
    }
    theme.remove();
    meta.content = originalColor;
    document.removeEventListener('visibilitychange', checkExpiry);
    window.removeEventListener('pageshow', checkExpiry);
  }
  document.addEventListener('visibilitychange', checkExpiry);
  window.addEventListener('pageshow', checkExpiry);
  checkExpiry();
}

applyChristmasTheme();
if (window === window.top && !standalone) {
  mountShell(mode);
} else {
  const controls = host && window.frameElement?.hasAttribute('data-tour-controls');
  if(controls) document.body.classList.add('tour-controls');
  host?.connect(controls?'controls':mode, window);
  await Promise.all([
    import(new URL(entry.amqEntry+'?v=tour-header',import.meta.url)),
    import('./shell-theme.js'),
  ]);
}
