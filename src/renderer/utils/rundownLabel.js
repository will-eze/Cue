// Rundown picker option text (operator audit W3): the date and the title, with today's
// rundown marked, so the bare list of titles is scannable on a Sunday morning. Pure (no
// window / React) so it's unit-testable in node (rundownLabel.test.mjs).
//
// `svc.date` is the rundown's YYYY-MM-DD day as stored by services.create (the same
// toISOString day `todayIso` uses). The list itself already comes newest-first from
// db/services.js list() (ORDER BY date DESC, id DESC).
//   "Today · Sunday service", "Sun 7 Dec · Sunday service", "Fri 13 Dec 2024 · Carols"
// An auto-named rundown ("Wednesday 10 December", the default title) isn't prefixed
// with its own date twice.
export function rundownOptionLabel(svc, todayIso) {
  const title = (svc && svc.title) || 'Untitled rundown';
  const day = svc && typeof svc.date === 'string' ? svc.date.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return title;
  const d = new Date(`${day}T12:00:00`);
  if (Number.isNaN(d.getTime())) return title;
  const isToday = day === todayIso;
  const autoTitle = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  if (title === autoTitle) return isToday ? `Today · ${title}` : title;
  const sameYear = todayIso && day.slice(0, 4) === String(todayIso).slice(0, 4);
  // Built from parts so it's "Fri 13 Dec 2024" (en-GB inserts a comma once a year is in).
  const wk = d.toLocaleDateString('en-GB', { weekday: 'short' });
  const mon = d.toLocaleDateString('en-GB', { month: 'short' });
  const short = `${wk} ${d.getDate()} ${mon}${sameYear ? '' : ` ${d.getFullYear()}`}`;
  return `${isToday ? 'Today' : short} · ${title}`;
}

// Today's YYYY-MM-DD in the same form services.create stores.
export function todayIso(now = new Date()) {
  return now.toISOString().split('T')[0];
}

// Short display name of a rundown item (slide-list headers, the Space hint). One place,
// so the preview/live headers and the "Space → …" hint never name an item differently.
export function itemDisplayName(item) {
  if (!item) return '';
  return item.song?.title || item.scripture?.reference || item.presentation?.title || item.asset?.filename
    || item.youtube?.title || item.liveInput?.name || item.title || (item.content?.split('\n')[0]?.trim()) || '';
}
