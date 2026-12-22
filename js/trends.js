// Numbers behind the top of the Stats page (pure, no DOM; tested in tests/trends.test.mjs).

import { DAY_MS, e1rm, round1, ts } from './util.js';
import { isAssisted } from './progression.js';

/** The areas he is working on, in his order, and the muscle groups that count toward each. */
export const FOCUS_AREAS = [
  { name: 'Chest', groups: ['Chest', 'Upper chest'] },
  { name: 'Triceps', groups: ['Triceps'] },
  { name: 'Biceps', groups: ['Biceps'] },
  { name: 'Rear delts', groups: ['Rear delts'] },
  { name: 'Upper back', groups: ['Upper back', 'Lats'] },
];

/**
 * Per area: sets in the last 7 days, and the average week over up to 4 weeks before that
 * (null when there is nothing earlier). groupOf(set) gives its muscle group.
 */
export function focusWeeks(sets, groupOf, now = Date.now()) {
  const first = sets.reduce((a, s) => Math.min(a, ts(s.logged_at)), Infinity);
  const weekStart = now - 7 * DAY_MS;
  const weeksBefore = Math.min(4, Math.max(0, (weekStart - first) / (7 * DAY_MS)));
  return FOCUS_AREAS.map(({ name, groups }) => {
    let week = 0;
    let before = 0;
    for (const s of sets) {
      if (!groups.includes(groupOf(s))) continue;
      const t = ts(s.logged_at);
      if (t > weekStart && t <= now) week += 1;
      else if (t <= weekStart && t > weekStart - 28 * DAY_MS) before += 1;
    }
    return { name, week, usual: weeksBefore > 0 ? round1(before / Math.max(1, weeksBefore)) : null };
  });
}

/**
 * Lifts (not archived) done in 2 or more sessions of the range, most recent first: the best set of the
 * latest session and how far the estimated one-rep max moved since the first one.
 */
export function liftTrends(sets, exById, start, end) {
  const byEx = new Map();
  for (const s of sets) {
    const t = ts(s.logged_at);
    const ex = exById.get(s.exercise_id);
    const e = e1rm(s.weight_lb, s.reps);
    if (t < start || t > end || !ex || ex.archived || isAssisted(ex) || !e) continue;
    if (!byEx.has(ex.id)) byEx.set(ex.id, new Map());
    const cur = byEx.get(ex.id).get(s.session_id);
    if (!cur || e > cur.e) byEx.get(ex.id).set(s.session_id, { e, t, w: Number(s.weight_lb), r: Number(s.reps) });
  }
  return [...byEx].map(([id, m]) => {
    const days = [...m.values()].sort((a, b) => a.t - b.t);
    const last = days[days.length - 1];
    return { id, name: exById.get(id).name, sessions: days.length, since: days[0].t, last, change: Math.round(last.e - days[0].e) };
  }).filter((x) => x.sessions > 1).sort((a, b) => b.last.t - a.last.t);
}
