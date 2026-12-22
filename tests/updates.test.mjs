// Run with: node tests/updates.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { seedRows, fid, TEMPLATE_A, TEMPLATE_B } from '../js/seed.js';
import { UPDATES, planV2, planIncline, V2_TS, RETIRED_A, ARCHIVE_COUNT } from '../js/updates.js';

const t = (name, fn) => { fn(); console.log('ok', name); };
const later = '2027-01-01T00:00:00.000Z';
const old = '2026-12-01T00:00:00.000Z';
const start = () => {
  const s = seedRows();
  s.exercises.push({ ...s.exercises[0], id: 'x1', name: 'Cheat Supported Dumbell Row', updated_at: old });
  s.exercises.push({ ...s.exercises[0], id: '27195bb7-ba86-4a4c-9b5f-e36c30f2258c', name: 'Techno gym Chest Press', updated_at: old });
  s.exercises.push({ ...s.exercises[0], id: '9962c87c-f380-4caf-bbb2-b4f287bf9c5a', name: 'Cable Machine Rows', updated_at: old });
  return s;
};
const apply = (s, p) => {
  const o = { ...s };
  for (const k of Object.keys(p)) o[k] = [...new Map([...s[k], ...p[k]].map((r) => [r.id, r])).values()];
  return o;
};

t('50 exercises archived, none deleted, one renamed, one added', () => {
  const s = start();
  const a = apply(s, planV2(s));
  assert.equal(ARCHIVE_COUNT, 50);
  assert.equal(a.exercises.filter((x) => x.archived).length, 50);
  assert.equal(a.exercises.filter((x) => x.deleted).length, 0);
  assert.equal(a.exercises.length, s.exercises.length + 1);
  assert.equal(a.exercises.find((x) => x.id === 'x1').name, 'Chest Supported Dumbbell Row');
  assert.ok(a.exercises.some((x) => x.name === 'Dual-Stack Pulldown'));
});

t('A and B hold 28 sets each and no archived exercise', () => {
  const s = start();
  const a = apply(s, planV2(s));
  const archived = new Set(a.exercises.filter((x) => x.archived).map((x) => x.id));
  for (const [tpl, count] of [[TEMPLATE_A, 11], [TEMPLATE_B, 10]]) {
    const slots = a.template_slots.filter((x) => x.template_id === tpl);
    assert.equal(slots.length, count);
    assert.equal(slots.reduce((n, x) => n + x.sets, 0), 28);
    assert.deepEqual(slots.map((x) => x.position), slots.map((_, i) => i + 1));
    assert.ok(slots.every((x) => x.default_exercise_id && !archived.has(x.default_exercise_id)));
  }
});

t('old slots stay live under the retired template', () => {
  const s = start();
  const a = apply(s, planV2(s));
  const slot = a.template_slots.find((x) => x.id === fid('b', 1));
  assert.equal(slot.template_id, RETIRED_A);
  assert.equal(slot.deleted, false);
  assert.equal(slot.category_id, fid('c', 1));
});

t('a second run changes nothing, and a later edit by hand wins', () => {
  const s = start();
  const a = apply(s, planV2(s));
  for (const rows of Object.values(planV2(a))) assert.equal(rows.length, 0);
  a.exercises = a.exercises.map((x) => (x.id === fid('e', 2) ? { ...x, archived: false, updated_at: later } : x));
  assert.equal(planV2(a).exercises.length, 0);
  assert.ok(Date.parse(V2_TS) < Date.now() + 864e5);
});

t('Workout A starts with Incline Dumbbell Press; B and everything else stay', () => {
  const s = start();
  const v2 = apply(s, planV2(s));
  const p = planIncline(v2);
  assert.deepEqual(p.exercises.map((x) => [x.name, x.archived, x.deleted]), [['Plate-Loaded Incline Press', true, false]]);
  assert.deepEqual(p.template_slots.map((x) => [x.template_id, x.position, x.default_exercise_id, x.sets, x.target_reps]), [[TEMPLATE_A, 1, fid('e', 37), 3, 10]]);
  const a = apply(v2, p);
  assert.ok(Object.values(planIncline(a)).every((rows) => !rows.length));
  assert.ok(Object.values(planV2(a)).every((rows) => !rows.length));
  const byHand = { ...v2, template_slots: v2.template_slots.map((x) => (x.id === fid('b', 21) ? { ...x, default_exercise_id: fid('e', 41) } : x)) };
  assert.equal(planIncline(byHand).template_slots.length, 0);
});

t('after every update A and B have no supersets, same order, sets and targets, 28 sets each', () => {
  let a = start();
  const v2 = apply(a, planV2(a));
  for (const [, planOf] of UPDATES) a = apply(a, planOf(a));
  const shape = (s, tpl) => s.template_slots.filter((x) => x.template_id === tpl).sort((x, y) => x.position - y.position).map((x) => [x.id, x.position, x.sets, x.target_reps]);
  for (const tpl of [TEMPLATE_A, TEMPLATE_B]) {
    const slots = a.template_slots.filter((x) => x.template_id === tpl);
    assert.ok(slots.every((x) => x.superset_group === null));
    assert.equal(slots.reduce((n, x) => n + x.sets, 0), 28);
    assert.deepEqual(shape(a, tpl), shape(v2, tpl));
  }
  for (const [, planOf] of UPDATES) assert.ok(Object.values(planOf(a)).every((rows) => !rows.length));
});
