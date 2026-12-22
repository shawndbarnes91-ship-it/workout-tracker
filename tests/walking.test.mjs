// Run with: node tests/walking.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { walkStats } from '../js/walking.js';

const now = new Date(2026, 2, 10, 18);
const w = (date, distance_mi, type = 'walking_pad') => ({ type, date, distance_mi });
assert.deepEqual(walkStats([], now), { today: 0, perDay: null, before: null });
assert.deepEqual(walkStats([w('2026-03-10', 0.5), w('2026-03-10', 1), w('2026-03-10', 3, 'run')], now), { today: 1.5, perDay: 1.5, before: null });
// a missed day inside the week counts as zero (this range crosses the clock change)
assert.deepEqual(walkStats([w('2026-03-04', 7), w('2026-03-10', 7), w('2026-02-25', 7)], now), { today: 7, perDay: 2, before: 1 });
assert.equal(walkStats([{ ...w('2026-03-10', 2), deleted: true }], now).today, 0);
console.log('walking checks passed');
