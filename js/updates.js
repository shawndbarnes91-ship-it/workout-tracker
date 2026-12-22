// One-time data updates, run on the device. Rows get a FIXED updated_at, so two devices
// that run the same update produce identical rows and any later edit by hand always wins.
// Nothing is deleted: exercises are archived, and old template slots move to a retired
// template id, so past sessions still find the slot (and muscle group) they were logged in.

import { all, getMeta, setMeta, putStamped } from './db.js';
import { fid, TEMPLATE_A, TEMPLATE_B } from './seed.js';

export const V2_TS = '2026-12-22T04:20:00.000Z';
const V2_KEY = 'update_v2_routine';

/** Retired slots live here. No template row has these ids, so they never show up. */
export const RETIRED_A = fid('a', 91);
export const RETIRED_B = fid('a', 92);
const OLD_SLOT_IDS = new Set(Array.from({ length: 20 }, (_, i) => fid('b', i + 1)));

const DUAL_STACK = fid('e', 92);
// Exercises added by hand in the app, so their ids are random.
const MACHINE_LEG_PRESS = '1a9aee99-dfef-4f4b-a4e3-c6077e835363';
const SINGLE_LEG_CURL = '46a53de3-9af1-4715-a97f-2a699ad34bf4';

const RENAME = { from: 'Cheat Supported Dumbell Row', to: 'Chest Supported Dumbbell Row' };

const ARCHIVE = new Set([
  // Built-in exercises by seed number (see seed.js).
  ...[
    2, 4, 5, 6, 7, 8, 9, 10, // squat or leg press
    14, 15, 16, 17, // hip hinge
    18, 21, 22, // hamstring curl
    24, 25, 26, // back extension
    27, 30, // horizontal press
    36, 38, // incline press
    44, 45, 47, 48, 49, // horizontal row
    51, 53, 54, 55, // vertical press
    57, 58, 60, // vertical pull
    64, 65, // lateral raise
    68, // rear delt
    72, 76, 77, // biceps
    81, 84, // triceps pressdown
    86, 87, 88, 89, 90, 91, // abs
  ].map((n) => fid('e', n)),
  '27195bb7-ba86-4a4c-9b5f-e36c30f2258c', // Techno gym Chest Press
  '9962c87c-f380-4caf-bbb2-b4f287bf9c5a', // Cable Machine Rows
]);
export const ARCHIVE_COUNT = ARCHIVE.size;

const e = (n) => fid('e', n);
// [slot number, template, position, category, sets, target reps, superset group, exercise, note]
const SLOTS = [
  [21, TEMPLATE_A, 1, 6, 3, 10, null, e(40), ''],
  [22, TEMPLATE_A, 2, 1, 3, 10, null, MACHINE_LEG_PRESS, ''],
  [23, TEMPLATE_A, 3, 7, 3, 10, null, e(42), ''],
  [24, TEMPLATE_A, 4, 6, 2, 12, null, e(41), 'One arm at a time'],
  [25, TEMPLATE_A, 5, 4, 2, 12, null, e(23), ''],
  [26, TEMPLATE_A, 6, 11, 3, 15, null, e(69), ''],
  [27, TEMPLATE_A, 7, 13, 3, 12, 1, e(80), ''],
  [28, TEMPLATE_A, 8, 12, 3, 12, 1, e(75), ''],
  [29, TEMPLATE_A, 9, 13, 2, 12, 2, e(79), ''],
  [30, TEMPLATE_A, 10, 12, 2, 12, 2, e(74), ''],
  [31, TEMPLATE_A, 11, 14, 2, 12, null, e(85), ''],

  [32, TEMPLATE_B, 1, 6, 3, 10, null, e(37), ''],
  [33, TEMPLATE_B, 2, 2, 3, 8, null, e(11), ''],
  [34, TEMPLATE_B, 3, 3, 3, 12, null, SINGLE_LEG_CURL, ''],
  [35, TEMPLATE_B, 4, 9, 3, 10, null, DUAL_STACK, 'Backup: Plate-Loaded Pulldown'],
  [36, TEMPLATE_B, 5, 10, 3, 15, 1, e(63), ''],
  [37, TEMPLATE_B, 6, 11, 3, 15, 1, e(69), ''],
  [38, TEMPLATE_B, 7, 13, 3, 12, 2, e(80), ''],
  [39, TEMPLATE_B, 8, 12, 3, 12, 2, e(71), ''],
  [40, TEMPLATE_B, 9, 13, 2, 12, 3, e(79), ''],
  [41, TEMPLATE_B, 10, 12, 2, 12, 3, e(74), ''],
];

/** Rows to write for the v2 library and routine, from the rows on this device (pure). */
export function planV2({ exercises, exercise_categories, template_slots }) {
  const base = { updated_at: V2_TS, deleted: false };
  const older = (r) => Date.parse(r.updated_at) < Date.parse(V2_TS);
  const have = (rows) => new Set(rows.map((r) => r.id));
  const exIds = have(exercises);
  const linkIds = have(exercise_categories);
  const slotIds = have(template_slots);

  const ex = [];
  for (const r of exercises) {
    if (r.deleted || !older(r)) continue;
    if (ARCHIVE.has(r.id) && !r.archived) ex.push({ ...r, archived: true, updated_at: V2_TS });
    else if (r.name.trim() === RENAME.from) ex.push({ ...r, name: RENAME.to, updated_at: V2_TS });
  }
  if (!exIds.has(DUAL_STACK)) {
    ex.push({ ...base, id: DUAL_STACK, name: 'Dual-Stack Pulldown', load_type: 'machine', default_rest_sec: 120, setup_note: '', bar_lb: null, archived: false });
  }
  const links = linkIds.has(fid('d', 92)) ? [] : [{ ...base, id: fid('d', 92), exercise_id: DUAL_STACK, category_id: fid('c', 9) }];

  // Every slot still in A or B goes to the retired id, including any added by hand.
  const slots = template_slots
    .filter((s) => !s.deleted && (s.template_id === TEMPLATE_A || s.template_id === TEMPLATE_B) && (OLD_SLOT_IDS.has(s.id) || older(s)))
    .map((s) => ({
      ...s,
      template_id: s.template_id === TEMPLATE_A ? RETIRED_A : RETIRED_B,
      updated_at: older(s) ? V2_TS : new Date(Date.parse(s.updated_at) + 1).toISOString(),
    }));
  for (const [n, tpl, pos, cat, sets, reps, group, def, note] of SLOTS) {
    if (slotIds.has(fid('b', n))) continue;
    slots.push({
      ...base, id: fid('b', n), template_id: tpl, position: pos, category_id: fid('c', cat), sets,
      target_reps: reps, superset_group: group, default_exercise_id: def, note,
    });
  }
  return { exercises: ex, exercise_categories: links, template_slots: slots };
}

export const INCLINE_TS = '2026-12-22T05:06:00.000Z';

/** His gym has no Plate-Loaded Incline Press: archive it, and start Workout A with Incline Dumbbell Press (pure). */
export function planIncline({ exercises, template_slots }) {
  const older = (r) => !r.deleted && Date.parse(r.updated_at) < Date.parse(INCLINE_TS);
  return {
    exercises: exercises.filter((r) => r.id === e(40) && !r.archived && older(r))
      .map((r) => ({ ...r, archived: true, updated_at: INCLINE_TS })),
    template_slots: template_slots.filter((s) => s.id === fid('b', 21) && s.default_exercise_id === e(40) && older(s))
      .map((s) => ({ ...s, default_exercise_id: e(37), updated_at: INCLINE_TS })),
  };
}

export const SPLIT_TS = '2026-12-22T05:12:00.000Z';

/** He wants no supersets: every exercise in A and B is its own slot. Never group slots by default (pure). */
export function planNoSupersets({ template_slots }) {
  return {
    template_slots: template_slots
      .filter((s) => !s.deleted && s.superset_group != null && (s.template_id === TEMPLATE_A || s.template_id === TEMPLATE_B) && Date.parse(s.updated_at) < Date.parse(SPLIT_TS))
      .map((s) => ({ ...s, superset_group: null, updated_at: SPLIT_TS })),
  };
}

// In order; each runs once per device.
export const UPDATES = [[V2_KEY, planV2], ['update_incline', planIncline], ['update_no_supersets', planNoSupersets]];

/** Runs what this device has not run yet. Waits while a workout is open, so its slots never change midway. */
export async function runUpdates() {
  const due = [];
  for (const u of UPDATES) if (!(await getMeta(u[0]))) due.push(u);
  if (!due.length || (await all('sessions')).some((s) => !s.ended_at)) return false;
  const opt = { includeDeleted: true };
  for (const [key, planOf] of due) {
    const [exercises, exercise_categories, template_slots] = await Promise.all([
      all('exercises', opt), all('exercise_categories', opt), all('template_slots', opt),
    ]);
    for (const [table, rows] of Object.entries(planOf({ exercises, exercise_categories, template_slots }))) await putStamped(table, rows);
    await setMeta(key, new Date().toISOString());
  }
  return true;
}
