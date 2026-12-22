// Walking totals for the Workout page card (pure, no DOM; tested in tests/walking.test.mjs).

import { addDays, dateStr, round2 } from './util.js';

export const WALK_GOAL_MI = 4; // a day

/**
 * today: miles so far today. perDay: average a day over the last 7 days, today included.
 * before: the same for the 7 days before that, or null when nothing was logged by then.
 * Days before the first walk ever logged are not counted, so a new log is not dragged down.
 */
export function walkStats(entries, now = new Date()) {
  const walks = entries.filter((r) => r.type === 'walking_pad' && !r.deleted);
  const day = (n) => dateStr(addDays(now, -n));
  const milesOn = (d) => walks.filter((r) => r.date === d).reduce((a, r) => a + (Number(r.distance_mi) || 0), 0);
  const first = walks.reduce((a, r) => (!a || r.date < a ? r.date : a), null);
  const avg = (from) => {
    const days = [];
    for (let n = from; n < from + 7; n++) if (first && day(n) >= first) days.push(milesOn(day(n)));
    return days.length ? round2(days.reduce((a, b) => a + b, 0) / days.length) : null;
  };
  return { today: round2(milesOn(day(0))), perDay: avg(0), before: avg(7) };
}
