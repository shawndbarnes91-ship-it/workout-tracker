// Run with: node tests/progression.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { advise, history, stepFor, isSided, trailingSide, weakerSide } from '../js/progression.js';

const t = (name, fn) => { fn(); console.log('ok', name); };
const RDL = { id: 'r', name: 'Romanian Deadlift', load_type: 'plates' };
/** days oldest first; each a list of [weight, reps, plates_json] */
const mk = (ex, days, slot = null) => days.flatMap((d, i) => d.map(([w, r, p], j) => ({
  exercise_id: ex.id, session_id: `s${i}`, slot_id: slot, set_number: j + 1, weight_lb: w, reps: r, plates_json: p || null,
  logged_at: `2026-01-${String(i + 1).padStart(2, '0')}T10:0${j}:00Z`,
})));
const ask = (ex, days, target) => { const s = mk(ex, days); return advise(ex, history(s, ex.id, 'now', null), target, s); };

t('ramp sets are ignored; all top sets at the target name the next weight', () => {
  const a = ask(RDL, [[[100, 10], [200, 8], [200, 9]]], 8);
  assert.equal(a.kind, 'up');
  assert.equal(a.text, 'Go to 205 today');
});
t('one top set short of the target is not enough', () => {
  assert.equal(ask(RDL, [[[100, 12], [200, 8], [200, 7]]], 8).kind, 'hold');
});
t('a light warm-up over the target never triggers more weight', () => {
  assert.equal(ask(RDL, [[[100, 20], [200, 5]]], 8).kind, 'hold');
});
t('3 same sessions suggest one more rep, not more weight; 2 do not', () => {
  const day = [[100, 10], [200, 5], [200, 5]];
  const a = ask(RDL, [day, day, day], 8);
  assert.equal(a.kind, 'rep');
  assert.match(a.text, /200 × 6/);
  assert.equal(ask(RDL, [day, day], 8).kind, 'hold');
  assert.equal(ask(RDL, [day, [[200, 6]], day], 8).kind, 'hold');
});
t('bodyweight moves go up by reps', () => {
  const a = ask({ id: 'h', name: 'Hanging Leg Raise', load_type: 'bodyweight' }, [[[0, 12], [0, 12]]], 12);
  assert.equal(a.text, 'Go for 13 reps today');
});
t('steps: stack in sevens, stack in fives, dumbbells, assisted goes down', () => {
  const c = { id: 'c', name: 'Cable', load_type: 'cable' };
  assert.equal(stepFor(c, mk(c, [[[42, 1], [56, 1]]])), 7);
  assert.equal(stepFor(c, mk(c, [[[135, 1], [140, 1]]])), 5);
  assert.equal(stepFor(c, mk(c, [[[70, 1]]])), 5);
  assert.equal(ask({ id: 'd', name: 'Dumbbell Curl', load_type: 'dumbbell' }, [[[30, 12]]], 12).weight, 35);
  assert.match(ask({ id: 'a', name: 'Assisted Pull-Up Machine', load_type: 'machine' }, [[[50, 12], [45, 10]]], 10).text, /Go to 40 today/);
});
t('same slot first, else the whole session', () => {
  const s = [...mk(RDL, [[[100, 5]]], 'one'), { ...mk(RDL, [[[50, 5]]], 'two')[0] }];
  assert.equal(history(s, 'r', 'now', 'two')[0].sets.length, 1);
  assert.equal(history(s, 'r', 'now', 'new')[0].sets.length, 2);
  assert.equal(history(s, 'r', 's0', null).length, 0);
});
t('sided exercises, and a side that trails for 3 sessions', () => {
  for (const n of ['Single-Arm Cross-Body Cable Pressdown', 'Single Leg Curl Plate Loaded', 'Dual-Stack Pulldown', 'One-Arm Dumbbell Row']) assert.ok(isSided({ name: n }), n);
  assert.ok(!isSided({ name: 'Rope Pressdown' }));
  assert.ok(isSided({ name: 'Low-to-High Cable Fly' }, { note: 'One arm at a time' }));
  const p = (l, r) => [50, Math.min(l, r), { left: { w: 50, r: l }, right: { w: 50, r } }];
  const h = (days) => trailingSide(history(mk(RDL, days), 'r', 'now', null));
  assert.equal(h([[p(8, 10)], [p(9, 10)], [p(9, 10)]]), 'left');
  assert.equal(h([[p(8, 10)], [p(10, 10)], [p(9, 10)]]), null);
  assert.equal(h([[p(9, 10)], [p(9, 10)]]), null);
  assert.equal(weakerSide({ left: { w: 50, r: 10 }, right: { w: 45, r: 10 } }), 'right');
});
