// Run with: node tests/unsaved.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { nextUnsavedSince, shouldWarn, plainError } from '../js/unsaved.js';

const t0 = '2026-01-01T10:00:00.000Z';
const at = (h) => Date.parse(t0) + h * 3600e3;
assert.equal(nextUnsavedSince(2, null, t0), t0);
assert.equal(nextUnsavedSince(3, t0, '2026-01-01T15:00:00.000Z'), t0, 'later edits do not restart the clock');
assert.equal(nextUnsavedSince(0, t0, t0), null);
assert.ok(!shouldWarn(1, t0, at(23)));
assert.ok(shouldWarn(1, t0, at(24)));
assert.ok(!shouldWarn(0, t0, at(48)));
assert.ok(!shouldWarn(1, null, at(48)));
assert.match(plainError("exercises: Could not find the table 'public.exercises' in the schema cache"), /still starting/);
assert.match(plainError('Could not query the database for the schema cache. Retrying.'), /still starting/);
assert.match(plainError('TypeError: Load failed'), /Check your connection/);
assert.equal(plainError(''), '');
console.log('unsaved checks passed');
