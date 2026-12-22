// Run with: node tests/trends.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { focusWeeks, liftTrends } from '../js/trends.js';

const DAY = 864e5;
const now = Date.parse('2026-03-01T12:00:00Z');
const at = (d) => new Date(now - d * DAY).toISOString();
const set = (g, d, more = {}) => ({ g, logged_at: at(d), ...more });
const f = focusWeeks([set('Chest', 1), set('Upper chest', 2), set('Lats', 3), set('Quads', 1), set('Chest', 10), set('Chest', 20), set('Chest', 60)], (s) => s.g, now);
assert.deepEqual(f.map((x) => x.name), ['Chest', 'Triceps', 'Biceps', 'Rear delts', 'Upper back']);
assert.deepEqual(f[0], { name: 'Chest', week: 2, usual: 0.5 });
assert.equal(f[4].week, 1);
assert.equal(focusWeeks([set('Chest', 1)], (s) => s.g, now)[0].usual, null);

const ex = new Map([['a', { id: 'a', name: 'Row' }], ['b', { id: 'b', name: 'Assisted Pull-Up' }], ['c', { id: 'c', name: 'Once' }]]);
const s = (exercise_id, session_id, d, weight_lb, reps) => ({ exercise_id, session_id, logged_at: at(d), weight_lb, reps });
const t = liftTrends([s('a', 1, 20, 100, 10), s('a', 2, 5, 60, 10), s('a', 2, 5, 110, 10), s('b', 1, 9, 50, 5), s('b', 2, 5, 40, 5), s('c', 1, 5, 50, 5), s('a', 0, 90, 10, 1)], ex, now - 30 * DAY, now);
assert.equal(t.length, 1);
assert.equal(t[0].change, 13);
assert.deepEqual([t[0].last.w, t[0].last.r, t[0].sessions], [110, 10, 2]);
console.log('trends checks passed');
