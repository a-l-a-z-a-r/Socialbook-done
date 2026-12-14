/** Monday 00:00 UTC of the week containing `date`, as YYYY-MM-DD. */
export function weekStartOf(date: Date) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** The Monday of the week before. */
export function previousWeekStart(now: Date) {
  const monday = new Date(weekStartOf(now) + 'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate() - 7);
  return monday.toISOString().slice(0, 10);
}

/** Next Monday at `hourUtc`:00 UTC strictly after `now`. */
export function nextMondayAt(now: Date, hourUtc = 8) {
  const next = new Date(weekStartOf(now) + 'T00:00:00Z');
  next.setUTCHours(hourUtc);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 7);
  return next;
}
