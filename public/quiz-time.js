const achievedDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' });

export function quizAchievementTime(at) {
  if (!Number.isSafeInteger(at) || at < 0) return '—';
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return '—';
  return `<time datetime="${date.toISOString()}" title="Local time">${achievedDate.format(date)}</time>`;
}

export function quizElapsed(startedAt, endAt) {
  return Number.isSafeInteger(startedAt) &&
    Number.isSafeInteger(endAt) &&
    endAt >= startedAt
    ? endAt - startedAt
    : null;
}
export function quizDuration(ms, precise = true) {
  if (!Number.isSafeInteger(ms) || ms < 0) return "Not Recorded";
  const hours = Math.floor(ms / 3600000),
    minutes = Math.floor(ms / 60000) % 60,
    seconds = Math.floor(ms / 1000) % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return (
    (hours ? hours + ":" + pad(minutes) : String(Math.floor(ms / 60000))) +
    ":" +
    pad(seconds) +
    (precise ? "." + String(ms % 1000).padStart(3, "0") : "")
  );
}
