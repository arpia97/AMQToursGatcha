export function applyChristmasTheme() {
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
