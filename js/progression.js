// When to add weight (pure, no DOM; tested in tests/progression.test.mjs).
// Only the sets at the day's top weight are judged: warm-up and ramp sets never count.

import { ts, fmtLb } from './util.js';

const num = (v) => Number(v) || 0;

/** On an assisted machine the number is help, so less is harder. */
export const isAssisted = (ex) => /assisted/i.test(ex.name);

/** Worked one side at a time (or on two stacks), so left and right can differ. */
export function isSided(ex, slot) {
  return /\b(single|one)[- ](arm|leg)\b|dual[- ]stack|cross-body/i.test(ex.name) || !!(slot && /one arm/i.test(slot.note || ''));
}

/** Left and right numbers of a set, or null when one number covers both. */
export function sidesOf(set) {
  const p = set && set.plates_json;
  return p && p.left && p.right ? { left: { ...p.left }, right: { ...p.right } } : null;
}

const load = (s) => num(s.w) * (1 + num(s.r) / 30) || num(s.r) / 1000;

/** The side that did less, or null when they are level. */
export function weakerSide(sides) {
  const l = load(sides.left);
  const r = load(sides.right);
  return Math.abs(l - r) < 1e-9 ? null : l < r ? 'left' : 'right';
}

/**
 * Smallest real jump for this equipment. Plates: 2.5 a side. Dumbbells: 5. Stacks: 5, or
 * 7 when every weight logged so far fits a stack marked in sevens (21, 42, 56).
 */
export function stepFor(ex, sets) {
  if (ex.load_type !== 'cable' && ex.load_type !== 'machine') return 5;
  const ws = sets.map((s) => num(s.weight_lb)).filter((w) => w > 0);
  return ws.length && ws.every((w) => w % 7 === 0) && ws.some((w) => w % 5 !== 0) ? 7 : 5;
}

/**
 * Earlier sessions with this exercise, newest first: [{ sets, when }]. A session that used
 * it in the same slot gives only that slot's sets, so two slots with one exercise stay apart.
 */
export function history(sets, exerciseId, currentSessionId, slotId) {
  const by = new Map();
  for (const s of sets) {
    if (s.exercise_id !== exerciseId || s.session_id === currentSessionId) continue;
    if (!by.has(s.session_id)) by.set(s.session_id, []);
    by.get(s.session_id).push(s);
  }
  return [...by.values()].map((all) => {
    const same = slotId ? all.filter((s) => s.slot_id === slotId) : [];
    const list = (same.length ? same : all).sort((a, b) => (num(a.set_number) - num(b.set_number)) || (ts(a.logged_at) - ts(b.logged_at)));
    return { sets: list, when: list[0].logged_at };
  }).sort((a, b) => ts(b.when) - ts(a.when));
}

/** The top weight of a session, and the fewest and most reps done at it. */
export function topOf(ex, sets) {
  const ws = sets.map((s) => num(s.weight_lb));
  const w = isAssisted(ex) ? Math.min(...ws) : Math.max(...ws);
  const reps = sets.filter((s) => num(s.weight_lb) === w).map((s) => num(s.reps));
  return { w, min: Math.min(...reps), max: Math.max(...reps) };
}

/**
 * What to do today. kind: 'first' | 'up' (new weight) | 'rep' (one more rep) | 'hold'.
 * from is the top weight last time; weight and reps are what to use instead.
 */
export function advise(ex, hist, target, allSets) {
  if (!hist.length) return { kind: 'first', text: 'First time logging this exercise. Start light and ramp up.' };
  const top = topOf(ex, hist[0].sets);
  if (ex.load_type === 'bodyweight' && top.w === 0) {
    return { kind: 'rep', from: 0, reps: top.min + 1, text: `Go for ${top.min + 1} reps today` };
  }
  if (target && top.min >= target) {
    const step = stepFor(ex, allSets);
    const weight = isAssisted(ex) ? Math.max(0, top.w - step) : top.w + step;
    if (weight !== top.w) return { kind: 'up', from: top.w, weight, text: `Go to ${fmtLb(weight)} today${isAssisted(ex) ? ' (less help)' : ''}` };
  }
  const last3 = hist.slice(0, 3).map((x) => topOf(ex, x.sets));
  if (last3.length === 3 && last3.every((x) => x.w === top.w && x.max === top.max)) {
    return { kind: 'rep', from: top.w, reps: top.max + 1, text: `Same 3 times running. Try ${fmtLb(top.w)} × ${top.max + 1} today` };
  }
  const best = `Last best: ${fmtLb(top.w)} × ${top.max}.`;
  return { kind: 'hold', from: top.w, text: target ? `${best} Get every set at that weight to ${target}, then go up.` : best };
}

/** 'left' or 'right' when that side did less in each of the last 3 sessions with two numbers. */
export function trailingSide(hist) {
  const days = [];
  for (const x of hist) {
    const sides = x.sets.map(sidesOf).filter(Boolean);
    if (!sides.length) continue;
    const sum = (k) => sides.reduce((a, s) => a + load(s[k]), 0);
    const l = sum('left');
    const r = sum('right');
    days.push(Math.abs(l - r) < 1e-9 ? null : l < r ? 'left' : 'right');
    if (days.length === 3) break;
  }
  return days.length === 3 && days[0] && days.every((x) => x === days[0]) ? days[0] : null;
}
