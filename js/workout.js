// Workout tab: pick A, B or Freestyle, then log each slot from a list of sets that is
// already filled in from last time, with add-weight advice, PRs and supersets. Also links to
// cardio logging, the exercise library and the template editor.

import { all, save, saveMany, getMeta, setMeta } from './db.js';
import {
  h, add, clear, toast, openSheet, confirmSheet, segmented, field, nowISO, fmtDay, fmtTime,
  fmtLb, sortBy, ts, emptyNote, plural, pageHead, icon, recordBanner, fmtDuration,
} from './util.js';
import { installHint } from './install-hint.js';
import { weightOn, sessionHours, liftKcal, fmtKcal, localDay } from './calories.js';
import { oneBodyweightPerDay } from './body.js';
import {
  loadLifting, exercisesFor, suggestedTemplateId, templateLabel,
  lastExerciseForSlot, loadLabel, sessionsWithSets, sessionPlan, planJson,
} from './lifting-data.js';
import { detectPRs, prSetIds } from './prs.js';
import { advise, history, isSided, sidesOf, trailingSide, weakerSide } from './progression.js';
import { renderLibrary, openExerciseEditor, openExercisePicker } from './library.js';
import { renderTemplates } from './templates.js';
import { renderCardio, walkCard } from './cardio.js';
import { runUpdates } from './updates.js';
import { overdueUnsaved, syncNow, getState } from './sync.js';
import { plainError } from './unsaved.js';

const PLATES = [45, 35, 25, 10, 5, 2.5];
const CURSOR_KEY = 'session_cursor';

let view = 'home'; // home | library | templates | run | walking_pad
let override = null; // template id, or 'free'
let rootEl = null;
let cursor = null; // { sessionId, block, drafts: {slot|exercise: {set number: numbers}}, focusKey }

export async function render(root) {
  rootEl = root;
  const back = () => {
    view = 'home';
    render(root);
  };
  if (view === 'library') return renderLibrary(root, back);
  if (view === 'templates') return renderTemplates(root, back);
  if (view === 'run' || view === 'walking_pad') return renderCardio(root, view, back);
  const d = await loadLifting();
  const active = sortBy(d.sessions.filter((s) => !s.ended_at), (s) => ts(s.started_at), true)[0];
  if (active) return renderSession(root, d, active);
  return renderHome(root, d, await all('runs'), await overdueUnsaved());
}

const rerender = () => rootEl && render(rootEl);

/* ---------------- home ---------------- */

function blocksForTemplate(d, templateId) {
  return groupSlots(templateId ? d.slotsByTpl.get(templateId) || [] : []);
}

function groupSlots(slots) {
  const blocks = [];
  for (const s of slots) {
    const last = blocks[blocks.length - 1];
    if (s.superset_group != null && last && last.group === s.superset_group) last.slots.push(s);
    else blocks.push({ group: s.superset_group ?? null, slots: [s] });
  }
  return blocks;
}

/** Shown when something has waited a day or more to be saved online. */
function unsavedBanner({ count, since }) {
  const why = h('p', { class: 'small', role: 'status' });
  const btn = h('button', {
    type: 'button',
    class: 'btn btn-secondary block',
    onclick: async () => {
      btn.disabled = true;
      btn.textContent = 'Saving…';
      if (navigator.onLine) await syncNow();
      if (!(await overdueUnsaved())) {
        toast('Everything is saved');
        return rerender();
      }
      const st = getState();
      why.textContent = navigator.onLine ? plainError(st.error) || 'Still saving. Try again in a minute.' : 'This phone is offline. Connect, then try again.';
      btn.disabled = false;
      btn.textContent = 'Try again';
      return null;
    },
  }, 'Save now');
  return h('div', { class: 'card stack unsaved-card', role: 'alert' },
    h('div', { class: 'card-title' }, 'Not saved online yet'),
    h('p', { class: 'small' }, `${plural(count, 'change')} ${count === 1 ? 'has' : 'have'} been waiting since ${fmtDay(since)}. ${count === 1 ? 'It is' : 'They are'} only on this phone for now.`),
    why, btn);
}

function renderHome(root, d, cardio, unsaved) {
  const suggested = suggestedTemplateId(d);
  const choice = override || suggested;
  const lastAB = sortBy(d.sessions.filter((s) => s.template_id), (s) => ts(s.started_at), true)[0];
  clear(root);

  const options = d.templates.map((t) => ({ value: t.id, label: t.name }));
  options.push({ value: 'free', label: 'Freestyle' });

  const preview = h('div', { class: 'list' });
  if (choice === 'free') {
    preview.append(h('p', { class: 'muted small' }, 'No template. Add any exercises as you go.'));
  } else {
    blocksForTemplate(d, choice).forEach((b, i) => {
      const names = b.slots.map((s) => {
        const ex = d.exById.get(plannedExercise(d, { slot: s, catId: s.category_id }, { id: null }));
        return ex ? ex.name : (d.catById.get(s.category_id) || {}).name || 'Slot';
      }).join(' + ');
      const s0 = b.slots[0];
      const n = Math.max(1, parseInt(s0.sets, 10) || 1);
      const detail = b.slots.length > 1 ? plural(n, 'round') : `${plural(n, 'set')}${s0.target_reps ? ` × ${s0.target_reps}` : ''}`;
      preview.append(h('div', { class: 'preview-row' }, h('span', { class: 'slot-num' }, String(i + 1)), h('span', { class: 'grow' }, names), h('span', { class: 'muted small' }, detail)));
    });
  }

  const recent = sortBy(sessionsWithSets(d), (s) => ts(s.started_at), true).slice(0, 8);

  root.append(
    pageHead({ title: 'Workout' }),
    ...[unsaved ? unsavedBanner(unsaved) : null, installHint()].filter(Boolean),
    h('div', { class: 'card' },
      h('div', { class: 'section-label' }, 'Next up'),
      segmented(options, choice, (v) => {
        override = v === suggested ? null : v;
        rerender();
      }, 'seg-big'),
      h('p', { class: 'next-meta' },
        lastAB ? `Last: ${templateLabel(d, lastAB.template_id)} on ${fmtDay(lastAB.started_at)}. Tap to change.` : 'No workouts yet. Starting with A.'),
      preview,
      h('button', {
        type: 'button',
        class: 'btn btn-primary block',
        onclick: () => startSession(choice === 'free' ? null : choice),
      }, `Start ${choice === 'free' ? 'Freestyle' : templateLabel(d, choice)}`)
    ),
    walkCard(cardio, { onDone: rerender, onHistory: () => { view = 'walking_pad'; rerender(); } }),
    h('div', { class: 'list card' },
      h('button', { type: 'button', class: 'list-row nav', onclick: () => { view = 'run'; rerender(); } }, icon('run', 'lead'), h('span', { class: 'grow' }, 'Log a run'))),
    h('div', { class: 'section-label' }, 'Recent workouts'),
    recent.length
      ? h('div', { class: 'list card' }, recent.map((s) => {
        const n = d.sets.filter((x) => x.session_id === s.id).length;
        return h('button', { type: 'button', class: 'list-row nav', onclick: () => openSessionDetail(d, s) },
          h('span', { class: 'grow' }, h('span', { class: 'row-title' }, fmtDay(s.started_at)), h('span', { class: 'row-sub' }, templateLabel(d, s.template_id))),
          h('span', { class: 'trail' }, plural(n, 'set')));
      }))
      : h('div', { class: 'card' }, emptyNote('No workouts logged yet. Finished workouts show up here.')),
    h('div', { class: 'section-label' }, 'Library'),
    h('div', { class: 'list card' },
      h('button', { type: 'button', class: 'list-row nav', onclick: () => { view = 'library'; rerender(); } }, icon('dumbbell', 'lead'), h('span', { class: 'grow' }, 'Exercises')),
      h('button', { type: 'button', class: 'list-row nav', onclick: () => { view = 'templates'; rerender(); } }, icon('list', 'lead'), h('span', { class: 'grow' }, 'Templates')))
  );
}

async function startSession(templateId) {
  const s = await save('sessions', { template_id: templateId, started_at: nowISO(), ended_at: null, extras_json: [] });
  cursor = { sessionId: s.id, block: 0, drafts: {} };
  await setMeta(CURSOR_KEY, cursor);
  override = null;
  rerender();
}

function setText(s) {
  const sides = sidesOf(s);
  const one = (x) => `${fmtLb(x.w)} × ${x.r}`;
  return sides ? `L ${one(sides.left)}, R ${one(sides.right)}` : `${fmtLb(s.weight_lb)} × ${s.reps}`;
}

function openSessionDetail(d, session) {
  const prIds = prSetIds(d.sets);
  const sets = sortBy(d.sets.filter((x) => x.session_id === session.id), (x) => ts(x.logged_at));
  const byEx = [];
  for (const s of sets) {
    let g = byEx.find((x) => x.exId === s.exercise_id && x.slotId === s.slot_id);
    if (!g) byEx.push((g = { exId: s.exercise_id, slotId: s.slot_id, sets: [] }));
    g.sets.push(s);
  }
  const when = `${fmtDay(session.started_at)} · ${fmtTime(session.started_at)}${session.ended_at ? ` to ${fmtTime(session.ended_at)}` : ''}`;
  openSheet(templateLabel(d, session.template_id), (body, api) => {
    body.append(
      ...byEx.map((g) => h('div', { class: 'detail-block' },
        h('div', { class: 'strong' }, (d.exById.get(g.exId) || {}).name || 'Exercise'),
        h('div', { class: 'chips' }, g.sets.map((s) => h('span', { class: 'chip' + (prIds.has(s.id) ? ' chip-pr' : '') }, setText(s))))
      )),
      h('button', {
        type: 'button',
        class: 'btn btn-danger block',
        onclick: async () => {
          if (!(await confirmSheet('Delete this workout and all its sets?'))) return;
          await saveMany('sets', sets.map((s) => ({ ...s, deleted: true })));
          await save('sessions', { ...session, deleted: true });
          api.close();
          toast('Workout deleted');
          rerender();
        },
      }, 'Delete workout')
    );
  }, { subtitle: when });
}

/* ---------------- active session ---------------- */

let plan = null; // sessionPlan() of the active session; changed in place, then saved

async function loadCursor(sessionId) {
  if (cursor && cursor.sessionId === sessionId) return cursor;
  const saved = await getMeta(CURSOR_KEY);
  cursor = saved && saved.sessionId === sessionId ? saved : { sessionId, block: 0, drafts: {} };
  return cursor;
}

const persistCursor = () => setMeta(CURSOR_KEY, cursor);

/** Saves today-only changes (swap, skip, set count) on the session row, so they sync. */
async function savePlan(session) {
  await save('sessions', { ...session, extras_json: planJson(plan) });
}

function tweak(key, patch) {
  const t = { ...(plan.tweaks.get(key) || {}), ...patch };
  for (const k of Object.keys(t)) if (t[k] == null || t[k] === false) delete t[k];
  plan.tweaks.set(key, t);
}

function buildBlocks(d, session) {
  const tw = (key) => plan.tweaks.get(key) || {};
  const blocks = groupSlots(session.template_id ? d.slotsByTpl.get(session.template_id) || [] : []).map((b) => ({
    members: b.slots.map((slot) => {
      const t = tw(slot.id);
      const base = Math.max(1, parseInt(slot.sets, 10) || 1);
      return {
        key: slot.id, kind: 'slot', slot, catId: slot.category_id, base, target: t.sets || base,
        targetReps: slot.target_reps || null, swap: t.swap && d.exById.has(t.swap) ? t.swap : null, skipped: !!t.skip,
      };
    }),
  }));
  for (const exId of plan.extras) {
    if (!d.exById.has(exId)) continue;
    const key = `x:${exId}`;
    const t = tw(key);
    blocks.push({
      members: [{ key, kind: 'extra', exerciseId: exId, catId: (d.catsByEx.get(exId) || [])[0], base: 3, target: t.sets || 3, targetReps: null, swap: null, skipped: false }],
    });
  }
  return blocks;
}

function memberSets(m, sSets) {
  const list = m.kind === 'slot'
    ? sSets.filter((x) => x.slot_id === m.slot.id)
    : sSets.filter((x) => !x.slot_id && x.exercise_id === m.exerciseId);
  return list.sort((a, b) => ((a.set_number || 0) - (b.set_number || 0)) || (ts(a.logged_at) - ts(b.logged_at)));
}

/** The exercise a slot starts with: the last one logged there, else the template default. */
function plannedExercise(d, m, session) {
  const last = lastExerciseForSlot(d, m.slot.id, session.id);
  if (last) return last;
  const def = m.slot.default_exercise_id && d.exById.get(m.slot.default_exercise_id);
  if (def && !def.archived) return def.id;
  const list = exercisesFor(d, m.catId);
  return list[0] ? list[0].id : null;
}

function chosenExercise(d, m, session) {
  if (m.kind === 'extra') return m.exerciseId;
  return m.swap || plannedExercise(d, m, session);
}

const blockSkipped = (block) => block.members.every((m) => m.skipped);

function blockDone(block, sSets) {
  return !blockSkipped(block) && block.members.every((m) => m.skipped || memberSets(m, sSets).length >= m.target);
}

/** Done or skipped: nothing left to do in this slot today. */
const blockSettled = (block, sSets) => blockSkipped(block) || blockDone(block, sSets);

/** Next slot that still has work, after bIdx first, then from the top. -1 when none. */
function nextOpenBlock(blocks, bIdx, sSets) {
  let next = blocks.findIndex((b, i) => i > bIdx && !blockSettled(b, sSets));
  if (next < 0) next = blocks.findIndex((b, i) => i !== bIdx && !blockSettled(b, sSets));
  return next;
}

let clockTimer = null;

function clockText(session, sSets) {
  const min = Math.max(0, Math.floor((Date.now() - ts(session.started_at)) / 60000));
  const time = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
  return `${time} · ${plural(sSets.length, 'set')}`;
}

async function renderSession(root, d, session) {
  await loadCursor(session.id);
  plan = sessionPlan(session);
  const blocks = buildBlocks(d, session);
  const sSets = d.sets.filter((x) => x.session_id === session.id);
  if (cursor.focusKey) {
    const idx = blocks.findIndex((b) => b.members.some((m) => m.key === cursor.focusKey));
    if (idx >= 0) cursor.block = idx;
    delete cursor.focusKey;
    persistCursor();
  }
  if (cursor.block >= blocks.length) cursor.block = Math.max(0, blocks.length - 1);
  if (cursor.block < 0) cursor.block = 0;
  const allDone = blocks.length > 0 && blocks.every((b) => blockSettled(b, sSets));
  clear(root);

  root.append(
    pageHead({
      title: templateLabel(d, session.template_id),
      sub: h('span', { id: 'session-clock' }, clockText(session, sSets)),
      actions: [
        h('button', { type: 'button', class: 'btn btn-secondary btn-head icon-only', 'aria-label': 'Add exercise', title: 'Add exercise', onclick: () => addExercise(session) }, icon('plus')),
        h('button', { type: 'button', class: (allDone ? 'btn btn-primary' : 'btn btn-secondary') + ' btn-head', onclick: () => finishSession(d, session, sSets, blocks) }, icon('check'), 'Finish'),
      ],
    })
  );

  // Total workout time, kept current while this screen is open.
  clearInterval(clockTimer);
  clockTimer = setInterval(() => {
    const el = document.getElementById('session-clock');
    if (el) el.textContent = clockText(session, sSets);
    else clearInterval(clockTimer);
  }, 15000);

  if (!blocks.length) {
    root.append(
      h('div', { class: 'card' },
        h('div', { class: 'section-label' }, session.template_id ? 'Empty template' : 'Freestyle'),
        h('p', { class: 'muted' }, session.template_id ? 'This template has no slots. Add exercises here, or edit the template.' : 'Pick your first exercise. Add more any time with Add at the top.'),
        h('button', { type: 'button', class: 'btn btn-primary block', onclick: () => addExercise(session) }, icon('plus'), 'Add exercise')
      ),
      discardButton(session, sSets)
    );
    return;
  }

  // Slot navigation: one tile per slot, all on one line; more than fit scroll sideways.
  const strip = h('div', { class: 'slot-strip', role: 'tablist', 'aria-label': 'Slots' }, blocks.map((b, i) => {
    const skipped = blockSkipped(b);
    const done = !skipped && blockDone(b, sSets);
    const extra = b.members[0].kind === 'extra';
    return h('button', {
      type: 'button',
      role: 'tab',
      class: 'slot-dot' + (i === cursor.block ? ' current' : '') + (done ? ' done' : '') + (skipped ? ' skipped' : '') + (extra ? ' extra' : ''),
      'aria-selected': i === cursor.block ? 'true' : 'false',
      'aria-label': `Slot ${i + 1}${extra ? ', added exercise' : ''}${done ? ', done' : ''}${skipped ? ', skipped today' : ''}`,
      onclick: () => { cursor.block = i; persistCursor(); rerender(); },
    }, done ? icon('check') : String(i + 1));
  }));
  root.append(strip);
  requestAnimationFrame(() => {
    // Scroll only the strip so the current tile is in view; the page itself stays put.
    const cur = strip.querySelector('.current');
    if (!cur || strip.scrollWidth <= strip.clientWidth) return;
    const sr = strip.getBoundingClientRect();
    const cr = cur.getBoundingClientRect();
    strip.scrollLeft += (cr.left + cr.width / 2) - (sr.left + sr.width / 2);
  });

  if (allDone) {
    root.append(h('div', { class: 'card done-card' },
      h('div', { class: 'big-stat' }, 'All slots done'),
      h('p', { class: 'muted small' }, 'Add an exercise, log extra sets, or tap Finish at the top.')
    ));
  }

  const bIdx = cursor.block;
  const block = blocks[bIdx];

  if (blockSkipped(block)) {
    const names = block.members.map((m) => {
      const ex = d.exById.get(chosenExercise(d, m, session));
      return ex ? ex.name : (d.catById.get(m.catId) || {}).name || 'Exercise';
    }).join(' + ');
    root.append(h('div', { class: 'card block-card' },
      h('div', { class: 'eyebrow' }, h('span', null, `Slot ${bIdx + 1} of ${blocks.length} · skipped today`)),
      h('div', { class: 'ex-title' }, names),
      h('p', { class: 'muted small' }, 'Skipped slots do not count as unfinished. Next session it is back as usual.'),
      h('button', { type: 'button', class: 'btn btn-primary block', onclick: () => setSkip(session, block, false) }, 'Unskip')
    ), discardButton(session, sSets));
    return;
  }

  const rounds = Math.max(...block.members.map((m) => m.target));
  const doneRounds = Math.min(...block.members.map((m) => memberSets(m, sSets).length));
  const first = block.members[0];
  const cat = d.catById.get(first.catId);
  const what = block.members.length > 1
    ? `Superset · round ${Math.min(doneRounds + 1, rounds)} of ${rounds}`
    : `${first.kind === 'extra' ? 'Added · ' : ''}${cat ? cat.name : 'Exercise'}`;
  const states = block.members.map((m) => memberState(d, session, sSets, m));
  const prIds = prSetIds(d.sets);
  root.append(
    h('div', { class: 'card block-card' },
      h('div', { class: 'eyebrow' }, h('span', null, `Slot ${bIdx + 1} of ${blocks.length} · ${what}`)),
      states.map((st) => memberPanel(d, session, sSets, blocks, bIdx, st, prIds)),
      slotFooter(session, block)),
    discardButton(session, sSets));
  const action = slotAction(d, session, sSets, blocks, bIdx, states);
  if (action) root.append(h('div', { class: 'action-bar' }, action));
}

/** Skip (or unskip) every exercise in a slot for this session only. */
async function setSkip(session, block, on) {
  for (const m of block.members) tweak(m.key, { skip: on || null });
  await savePlan(session);
  if (on) {
    const d = await loadLifting();
    const sSets = d.sets.filter((x) => x.session_id === session.id);
    const blocks = buildBlocks(d, session);
    const next = nextOpenBlock(blocks, cursor.block, sSets);
    if (next >= 0) {
      cursor.block = next;
      toast(`Skipped for today. Next: slot ${next + 1}`);
    } else toast('Skipped for today. Every slot is done or skipped.');
  } else toast('Slot is back on for today');
  await persistCursor();
  rerender();
}

/** Use another exercise in this slot. Once a set is logged with it, it comes up first next time. */
async function swapExercise(d, session, m, exId) {
  tweak(m.key, { swap: exId && exId !== plannedExercise(d, m, session) ? exId : null });
  await savePlan(session);
  rerender();
}

async function undoSwap(session, m) {
  tweak(m.key, { swap: null });
  await savePlan(session);
  rerender();
}

/** Today's set (or round) count for these exercises; the template stays as it is. */
async function setTarget(session, members, n) {
  for (const m of members) tweak(m.key, { sets: n === m.base ? null : n });
  await savePlan(session);
  rerender();
}

function discardButton(session, sSets) {
  return h('button', {
    type: 'button',
    class: 'btn-text danger-text block',
    onclick: async () => {
      if (!(await confirmSheet('Discard this workout and every set logged in it?', 'Discard'))) return;
      await discardSession(session, sSets);
    },
  }, 'Discard workout');
}

async function discardSession(session, sSets) {
  await saveMany('sets', sSets.map((s) => ({ ...s, deleted: true })));
  await save('sessions', { ...session, deleted: true });
  await runUpdates();
  cursor = null;
  await setMeta(CURSOR_KEY, null);
  toast('Workout discarded');
  rerender();
}

/** Gold banner for a new record. Bodyweight sets with no added load read as reps. */
function celebrate(prs, w, r, ex) {
  const text = w > 0 ? `New record: ${fmtLb(w)} lb × ${r}` : `New record: ${r} reps`;
  recordBanner(text, ex.name);
}

async function finishSession(d, session, sSets, blocks) {
  if (!sSets.length) {
    if (await confirmSheet('No sets were logged. Discard this workout?', 'Discard')) await discardSession(session, sSets);
    return;
  }
  const ended = { ...session, ended_at: nowISO() };
  await save('sessions', ended);
  await runUpdates(); // held back while this workout was open
  cursor = null;
  await setMeta(CURSOR_KEY, null);
  rerender();
  const bodyweight = oneBodyweightPerDay(await all('bodyweight'));
  openSummary(d, ended, sSets, blocks || [], bodyweight);
}

/** After Finish: what the workout added up to. */
function openSummary(d, session, sSets, blocks, bodyweight) {
  const durSec = Math.max(0, (ts(session.ended_at) - ts(session.started_at)) / 1000);
  const volume = sSets.reduce((a, s) => a + (Number(s.weight_lb) || 0) * (Number(s.reps) || 0), 0);
  const exDone = new Set(sSets.map((s) => s.exercise_id)).size;
  const skipped = blocks.reduce((a, b) => a + b.members.filter((m) => m.skipped).length, 0);
  const prIds = prSetIds(d.sets);
  const records = sortBy(sSets.filter((s) => prIds.has(s.id)), (s) => ts(s.logged_at));
  const weight = weightOn(bodyweight, localDay(session.started_at) || session.started_at.slice(0, 10));
  const kcal = weight != null ? liftKcal(weight, sessionHours(session, sSets.length)) : null;
  const tile = (label, value, cls = '') => h('div', { class: 'summary-tile ' + cls }, h('div', { class: 'stat-label' }, label), h('div', { class: 'big-stat' }, value));
  openSheet('Workout saved', (body, api) => {
    add(body,
      h('div', { class: 'summary-grid' },
        tile('Duration', fmtDuration(durSec)),
        tile('Sets', String(sSets.length)),
        tile('Volume', `${Math.round(volume).toLocaleString('en-US')} lb`),
        tile('Exercises', skipped ? `${exDone} done, ${skipped} skipped` : `${exDone} done`),
        tile('Records', String(records.length), records.length ? 'gold' : ''),
        tile('Calories (est.)', kcal != null ? `${fmtKcal(kcal)} kcal` : '-')),
      kcal == null ? h('p', { class: 'muted small' }, 'Log bodyweight on Stats to estimate calories.') : h('p', { class: 'muted small' }, 'Calories are an estimate from your bodyweight and the workout time.'),
      records.length ? h('div', { class: 'summary-records' },
        h('div', { class: 'section-label' }, 'New records'),
        records.map((s) => h('div', { class: 'pr-text' }, icon('trophy'), `${(d.exById.get(s.exercise_id) || {}).name || 'Exercise'}: ${fmtLb(s.weight_lb)} lb × ${s.reps}`))) : null,
      h('button', { type: 'button', class: 'btn btn-primary block', onclick: () => api.close() }, 'Done')
    );
  }, { subtitle: `${templateLabel(d, session.template_id)} · ${fmtDay(session.started_at)}` });
}

async function addExercise(session) {
  await openExercisePicker({
    title: 'Add Exercise',
    onPick: async (ex) => {
      if (!plan.extras.includes(ex.id)) {
        plan.extras.push(ex.id);
        await savePlan(session);
      }
      cursor.focusKey = `x:${ex.id}`;
          await persistCursor();
      toast(`${ex.name} added to this session`);
      rerender();
    },
  });
}

/* ---------------- set rows ---------------- */

const numOf = (v) => parseFloat(v) || 0;
const repsOf = (v) => parseInt(v, 10) || 0;
const draftKey = (m, exId) => `${m.key}|${exId}`;

/** Numbers changed but not checked off yet; kept with the cursor so nothing typed is lost. */
function setDraft(m, exId, n, v) {
  cursor.drafts = cursor.drafts || {};
  const k = draftKey(m, exId);
  cursor.drafts[k] = { ...(cursor.drafts[k] || {}), [n]: v };
}

const valuesOf = (s) => ({ w: s.weight_lb, r: s.reps, sides: sidesOf(s), plates: s.plates_json && s.plates_json.per_side ? s.plates_json : null });

/** One number stands for both sides: the side that did less, so advice never runs ahead of it. */
function weaker(sides) {
  return { ...sides[weakerSide(sides) || 'left'] };
}

/** Everything the screen needs for one exercise in a slot: its rows, pre-filled from last time. */
function memberState(d, session, sSets, m) {
  const exId = chosenExercise(d, m, session);
  const ex = exId ? d.exById.get(exId) : null;
  const mine = memberSets(m, sSets);
  if (!ex) return { m, ex, mine, rows: [] };
  const exSets = d.sets.filter((s) => s.exercise_id === ex.id);
  const hist = history(exSets, ex.id, session.id, m.kind === 'slot' ? m.slot.id : null);
  const last = hist.length ? hist[0].sets : [];
  const drafts = (cursor.drafts || {})[draftKey(m, ex.id)] || {};
  const byNum = new Map();
  for (const s of mine) {
    // Two sets with one number (from older builds): the later one takes the next free row.
    let n = Math.max(1, Number(s.set_number) || 1);
    while (byNum.has(n)) n += 1;
    byNum.set(n, s);
  }
  const count = Math.max(m.target, ...byNum.keys());
  const rows = [];
  for (let n = 1; n <= count; n++) {
    const set = byNum.get(n) || null;
    const prev = rows[rows.length - 1];
    let v;
    if (set) v = valuesOf(set);
    else if (drafts[n]) v = { ...drafts[n] };
    else if (last[n - 1]) v = valuesOf(last[n - 1]);
    else if (prev && prev.v.r) v = { ...prev.v };
    else v = { w: ex.load_type === 'bodyweight' ? 0 : '', r: '', sides: null, plates: null };
    if (v.sides) v.sides = { left: { ...v.sides.left }, right: { ...v.sides.right } };
    rows.push({ n, set, v });
  }
  return { m, ex, mine, rows, hist, exSets, advice: advise(ex, hist, m.targetReps, exSets) };
}

function rowProblem(row, ex) {
  const parts = row.v.sides ? [row.v.sides.left, row.v.sides.right] : [row.v];
  if (parts.some((p) => repsOf(p.r) <= 0)) return `Enter reps for set ${row.n} of ${ex.name}.`;
  if (parts.some((p) => numOf(p.w) < 0)) return 'Weight cannot be negative.';
  return null;
}

/** The set row to save for these numbers. */
function setFields(ex, v) {
  if (v.sides) {
    const clean = (p) => ({ w: numOf(p.w), r: repsOf(p.r) });
    const sides = { left: clean(v.sides.left), right: clean(v.sides.right) };
    const one = weaker(sides);
    return { weight_lb: one.w, reps: one.r, plates_json: sides };
  }
  return { weight_lb: numOf(v.w), reps: repsOf(v.r), plates_json: ex.load_type === 'plates' ? v.plates || null : null };
}

/** Logs rows ([{ st, row }]) in order, then moves on when that finishes the slot. */
async function logRows(d, session, sSets, blocks, bIdx, items) {
  for (const { st, row } of items) {
    const problem = rowProblem(row, st.ex);
    if (problem) return toast(problem);
  }
  const block = blocks[bIdx];
  const wasDone = blockDone(block, sSets);
  const start = Date.now();
  const prior = [...d.sets];
  const fresh = [];
  let record = null;
  items.forEach(({ st, row }, i) => {
    const f = setFields(st.ex, row.v);
    const prs = detectPRs(prior.filter((s) => s.exercise_id === st.ex.id), f.weight_lb, f.reps);
    if (prs.length) record = { prs, f, ex: st.ex };
    const s = {
      session_id: session.id, slot_id: st.m.kind === 'slot' ? st.m.slot.id : null, exercise_id: st.ex.id,
      set_number: row.n, ...f, logged_at: new Date(start + i).toISOString(),
    };
    prior.push(s);
    fresh.push(s);
  });
  const saved = await saveMany('sets', fresh);
  if (record) celebrate(record.prs, record.f.weight_lb, record.f.reps, record.ex);
  const after = [...sSets, ...saved];
  if (!wasDone && blockDone(block, after)) {
    const next = nextOpenBlock(blocks, bIdx, after);
    if (next >= 0) {
      cursor.block = next;
      if (!record) toast(`Slot done. Next: slot ${next + 1}`);
      window.scrollTo(0, 0);
    } else if (!record) toast('Every slot is done. Tap Finish when ready.');
  }
  await persistCursor();
  rerender();
}

/** Take the check off a set. Its numbers stay in the row. */
async function uncheckRow(st, row) {
  setDraft(st.m, st.ex.id, row.n, row.v);
  await persistCursor();
  await save('sets', { ...row.set, deleted: true });
  rerender();
}

/** The set list for one exercise: tap a number to change it, tap the circle to log it. */
function setRows(d, st, prIds, onLog) {
  const { m, ex, rows } = st;
  const refs = [];
  const save1 = async (row) => {
    if (!row.set) {
      setDraft(m, ex.id, row.n, row.v);
      return persistCursor();
    }
    const problem = rowProblem(row, ex);
    if (problem) return toast(problem);
    row.set = await save('sets', { ...row.set, ...setFields(ex, row.v) });
    return toast(`Set ${row.n} updated`);
  };
  /** A new weight also fills the sets below that still showed the old one. */
  const cascade = (row, side, from) => {
    for (const r of rows) {
      if (r.n <= row.n || r.set || row.set) continue;
      const cell = side ? r.v.sides && r.v.sides[side] : r.v.sides ? null : r.v;
      if (!cell || String(cell.w) !== String(from)) continue;
      const src = side ? row.v.sides[side] : row.v;
      cell.w = src.w;
      if (!side) r.v.plates = row.v.plates;
      setDraft(m, ex.id, r.n, r.v);
      const input = refs.find((x) => x.n === r.n && x.side === side && x.key === 'w');
      if (input) input.el.value = String(src.w);
    }
  };
  const cell = (row, side, key) => {
    const at = () => (side ? row.v.sides[side] : row.v);
    const name = `${ex.name}, set ${row.n}${side ? ` ${side}` : ''}, ${key === 'w' ? 'weight' : 'reps'}`;
    const el = h('input', {
      type: 'number', step: 'any', min: '0', inputmode: key === 'w' ? 'decimal' : 'numeric', class: 'set-input',
      placeholder: key === 'w' ? 'lb' : 'reps', 'aria-label': name, value: at()[key] === '' ? '' : String(at()[key]),
    });
    el.addEventListener('focus', () => el.select());
    el.addEventListener('change', () => {
      const from = at()[key];
      const v = el.value === '' ? '' : key === 'w' ? numOf(el.value) : repsOf(el.value);
      if (String(v) === String(from)) return;
      at()[key] = v;
      if (key === 'w') {
        if (!side) row.v.plates = null; // a typed weight no longer matches the plates
        cascade(row, side, from);
      }
      save1(row);
    });
    refs.push({ n: row.n, side, key, el });
    return el;
  };
  const pair = (row, side) => [
    side ? h('span', { class: 'set-side' }, side === 'left' ? 'L' : 'R') : null,
    cell(row, side, 'w'), h('span', { class: 'set-x', 'aria-hidden': 'true' }, '×'), cell(row, side, 'r'),
  ];
  const list = h('div', { class: 'set-list' }, rows.map((row) => {
    const done = !!row.set;
    return h('div', { class: 'set-row' + (done ? ' done' : '') + (done && prIds.has(row.set.id) ? ' pr' : '') },
      h('span', { class: 'set-n' }, String(row.n)),
      h('div', { class: 'set-cells' },
        row.v.sides
          ? [h('div', { class: 'set-pair' }, pair(row, 'left')), h('div', { class: 'set-pair' }, pair(row, 'right'))]
          : h('div', { class: 'set-pair' }, pair(row, null))),
      h('button', {
        type: 'button',
        class: 'set-check',
        'aria-pressed': done ? 'true' : 'false',
        'aria-label': `${ex.name}, set ${row.n}: ${done ? 'logged. Tap to undo' : 'log it'}`,
        onclick: async (ev) => {
          const btn = ev.currentTarget;
          btn.disabled = true;
          if (row.set) await uncheckRow(st, row);
          else await onLog([{ st, row }]);
          btn.disabled = false;
        },
      }, h('span', { class: 'set-ring' }, icon('check'))));
  }));
  return { list, cascade, save1 };
}

/** Fills today's advice into the sets that are not logged yet. */
async function useAdvice(st) {
  const a = st.advice;
  for (const row of st.rows) {
    if (row.set) continue;
    for (const c of row.v.sides ? [row.v.sides.left, row.v.sides.right] : [row.v]) {
      if (numOf(c.w) !== a.from) continue;
      if (a.weight != null) {
        c.w = a.weight;
        row.v.plates = null;
      }
      if (a.reps != null) c.r = Math.max(repsOf(c.r), a.reps);
    }
    setDraft(st.m, st.ex.id, row.n, row.v);
  }
  await persistCursor();
  toast('Filled in for today');
  rerender();
}

/** One number for both sides, or a left and a right number. */
async function toggleSides(st, on) {
  for (const row of st.rows) {
    if (row.set) continue;
    if (on && !row.v.sides) row.v.sides = { left: { w: row.v.w, r: row.v.r }, right: { w: row.v.w, r: row.v.r } };
    else if (!on && row.v.sides) row.v = { ...weaker(row.v.sides), sides: null, plates: null };
    setDraft(st.m, st.ex.id, row.n, row.v);
  }
  await persistCursor();
  rerender();
}

function memberPanel(d, session, sSets, blocks, bIdx, st, prIds) {
  const { m, ex, rows } = st;
  const cat = d.catById.get(m.catId);
  const panel = h('div', { class: 'stack-lg member' });
  const note = m.kind === 'slot' ? m.slot.note : '';

  if (!ex) {
    panel.append(
      emptyNote(`No exercises in ${cat ? cat.name : 'this group'} yet.`),
      h('button', {
        type: 'button',
        class: 'btn btn-primary block',
        onclick: () => openExerciseEditor({ presetCategoryId: m.catId, data: d, onSaved: (nex) => { if (nex) swapExercise(d, session, m, nex.id); else rerender(); } }),
      }, 'Add an exercise')
    );
    return panel;
  }

  // The exercise name is the control: tap it to pick another one.
  if (m.kind === 'slot') {
    const planned = d.exById.get(plannedExercise(d, m, session));
    panel.append(h('button', {
      type: 'button',
      class: 'ex-name-btn',
      'data-multiline': '',
      'aria-label': `${ex.name}. Change exercise`,
      onclick: () => openExercisePicker({
        title: 'Choose exercise',
        subtitle: 'The one you log here comes up first next time.',
        categoryId: m.catId,
        currentId: ex.id,
        onPick: (nex) => swapExercise(d, session, m, nex.id),
      }),
    }, h('span', { class: 'ex-name' }, ex.name), h('span', { class: 'ex-change' }, icon('swap'), 'Change')));
    if (m.swap && planned) {
      panel.append(h('div', { class: 'swap-note' },
        h('span', { class: 'grow' }, `Changed from ${planned.name}`),
        h('button', { type: 'button', class: 'btn-text', onclick: () => undoSwap(session, m) }, 'Undo')
      ));
    }
  } else {
    panel.append(h('div', { class: 'ex-title' }, ex.name));
  }
  if (note) panel.append(h('div', { class: 'slot-note' }, note));
  if (ex.setup_note) panel.append(h('div', { class: 'setup-note' }, h('b', null, 'Setup '), ex.setup_note));

  // Today's advice. When it names a new number, one tap fills it in.
  const a = st.advice;
  const open = rows.filter((r) => !r.set);
  const fits = (c) => numOf(c.w) === a.from && (a.weight != null || repsOf(c.r) < a.reps);
  const canFill = (a.kind === 'up' || a.kind === 'rep')
    && open.some((r) => (r.v.sides ? [r.v.sides.left, r.v.sides.right] : [r.v]).some(fits));
  const cls = 'cue' + (a.kind === 'up' ? ' cue-up' : a.kind === 'rep' ? ' cue-rep' : '');
  panel.append(canFill
    ? h('button', { type: 'button', class: cls + ' cue-btn', 'data-multiline': '', onclick: () => useAdvice(st) }, h('span', null, a.text), h('span', { class: 'cue-fill' }, 'Tap to fill in'))
    : h('div', { class: cls }, a.text));
  const trailing = trailingSide(st.hist);
  if (trailing) {
    const other = trailing === 'left' ? 'right' : 'left';
    panel.append(h('div', { class: 'slot-note side-note' }, `Your ${trailing} side has trailed 3 times running. Start with the ${trailing}, then match it on the ${other}.`));
  }

  const ui = setRows(d, st, prIds, (items) => logRows(d, session, sSets, blocks, bIdx, items));
  panel.append(h('div', null,
    h('div', { class: 'sub-label' }, [
      loadLabel(ex.load_type),
      m.targetReps ? `target ${m.targetReps} reps` : null,
      st.hist.length ? `filled from ${fmtDay(st.hist[0].when)}` : null,
    ].filter(Boolean).join(' · ')),
    ui.list));
  const others = [...new Set(st.mine.filter((s) => s.exercise_id !== ex.id).map((s) => (d.exById.get(s.exercise_id) || {}).name).filter(Boolean))];
  if (others.length) panel.append(h('div', { class: 'slot-note' }, `Checked sets were logged as ${others.join(', ')}.`));

  const sided = isSided(ex, m.slot);
  const usingSides = open.some((r) => r.v.sides);
  const tpl = session.template_id ? d.tplById.get(session.template_id) : null;
  panel.append(h('div', { class: 'pill-row' },
    ex.load_type === 'plates' && open.length ? h('button', {
      type: 'button', class: 'pill',
      onclick: () => openPlates(ex, open[0].v.plates, (total, plates) => {
        const row = open[0];
        const from = row.v.w;
        row.v.w = total;
        row.v.plates = plates;
        ui.cascade(row, null, from);
        ui.save1(row).then(rerender);
      }),
    }, 'Plates') : null,
    sided && open.length ? h('button', { type: 'button', class: 'pill', 'aria-pressed': usingSides ? 'true' : 'false', onclick: () => toggleSides(st, !usingSides) }, usingSides ? 'Same both sides' : 'Different sides') : null,
    h('button', { type: 'button', class: 'pill', onclick: () => editSetupNote(ex) }, icon('note'), ex.setup_note ? 'Edit note' : 'Add note'),
    m.kind === 'extra' && tpl ? h('button', { type: 'button', class: 'pill', onclick: () => addToTemplate(d, session, ex, sSets) }, 'Add to template') : null,
    m.kind === 'extra' && !st.mine.length ? h('button', {
      type: 'button',
      class: 'pill',
      onclick: async () => {
        plan.extras = plan.extras.filter((id) => id !== ex.id);
        plan.tweaks.delete(m.key);
        await savePlan(session);
        rerender();
      },
    }, 'Remove') : null
  ));
  return panel;
}

/** Sets (or rounds) for today only, and skip. The template stays as it is. */
function slotFooter(session, block) {
  const superset = block.members.length > 1;
  const shown = Math.max(...block.members.map((x) => x.target));
  const change = (dlt) => {
    const n = Math.min(20, Math.max(1, shown + dlt));
    if (n !== shown) setTarget(session, block.members, n);
  };
  return h('div', { class: 'target-row' },
    h('span', { class: 'label' }, superset ? 'Rounds today' : 'Sets today'),
    h('button', { type: 'button', class: 'step-btn step-btn-small', 'aria-label': 'One fewer today', disabled: shown <= 1, onclick: () => change(-1) }, '−'),
    h('span', { class: 'plate-count' }, String(shown)),
    h('button', { type: 'button', class: 'step-btn step-btn-small', 'aria-label': 'One more today', disabled: shown >= 20, onclick: () => change(1) }, '+'),
    block.members[0].kind === 'slot' ? h('button', { type: 'button', class: 'pill fit', onclick: () => setSkip(session, block, true) }, icon('skip'), 'Skip') : null);
}

/** Bottom button: check off what is left as shown, or go on to the next slot. */
function slotAction(d, session, sSets, blocks, bIdx, states) {
  const left = states.flatMap((st) => (st.ex && !st.m.skipped ? st.rows.filter((r) => !r.set).map((row) => ({ st, row })) : []))
    .sort((a, b) => a.row.n - b.row.n);
  if (!blockSettled(blocks[bIdx], sSets) && left.length) {
    return h('button', {
      type: 'button',
      class: 'btn btn-secondary block btn-log',
      onclick: async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        await logRows(d, session, sSets, blocks, bIdx, left);
        btn.disabled = false;
      },
    }, icon('check'), left.length === 1 ? 'Check the last set' : `Check all ${left.length} as shown`);
  }
  const next = nextOpenBlock(blocks, bIdx, sSets);
  if (next < 0) return null;
  return h('button', { type: 'button', class: 'btn btn-primary block btn-log', onclick: () => { cursor.block = next; persistCursor(); rerender(); window.scrollTo(0, 0); } }, `Next: slot ${next + 1}`);
}

async function addToTemplate(d, session, ex, sSets) {
  const slots = d.slotsByTpl.get(session.template_id) || [];
  const catId = (d.catsByEx.get(ex.id) || [])[0];
  if (!catId) return toast('Give this exercise a category first.');
  const slot = await save('template_slots', {
    template_id: session.template_id,
    position: slots.length ? Math.max(...slots.map((s) => s.position)) + 1 : 1,
    category_id: catId,
    default_exercise_id: ex.id,
    sets: 3,
    target_reps: 10,
    superset_group: null,
    note: '',
  });
  const moved = sSets.filter((s) => !s.slot_id && s.exercise_id === ex.id).map((s) => ({ ...s, slot_id: slot.id }));
  await saveMany('sets', moved);
  plan.extras = plan.extras.filter((id) => id !== ex.id);
  plan.tweaks.delete(`x:${ex.id}`);
  await savePlan(session);
  cursor.focusKey = slot.id;
  await persistCursor();
  toast(`Added to ${templateLabel(d, session.template_id)}. Edit sets and reps in Templates.`);
  rerender();
}

function editSetupNote(ex) {
  openSheet('Setup note', (body, api) => {
    const t = h('textarea', { class: 'input', rows: '3', placeholder: 'Seat height, pin position, grip' }, ex.setup_note || '');
    body.append(
      t,
      h('button', {
        type: 'button',
        class: 'btn btn-primary block',
        onclick: async () => {
          await save('exercises', { ...ex, setup_note: t.value.trim() });
          api.close();
          rerender();
        },
      }, 'Save')
    );
  });
}

/** Plates per side plus bar or sled weight, totalled in pounds. */
function openPlates(ex, initial, onUse) {
  const st = {
    bar: initial && initial.bar != null ? Number(initial.bar) : Number(ex.bar_lb ?? 45),
    per_side: {},
  };
  for (const p of PLATES) st.per_side[p] = initial && initial.per_side ? Number(initial.per_side[p] || 0) : 0;
  const total = () => st.bar + 2 * PLATES.reduce((a, p) => a + p * (st.per_side[p] || 0), 0);

  openSheet('Plates per side', (body, api) => {
    const totalEl = h('div', { class: 'big-stat center' });
    const showTotal = () => { totalEl.textContent = `${fmtLb(total())} lb total`; };
    const bar = h('input', { class: 'input', type: 'number', inputmode: 'decimal', value: st.bar });
    bar.addEventListener('input', () => { st.bar = parseFloat(bar.value) || 0; showTotal(); });
    body.append(field('Bar or sled weight (lb)', bar));
    for (const p of PLATES) {
      const count = h('span', { class: 'plate-count' }, String(st.per_side[p]));
      const minus = h('button', { type: 'button', class: 'step-btn', 'aria-label': `Remove a ${p} lb plate`, onclick: () => change(-1) }, '−');
      const change = (dlt) => {
        st.per_side[p] = Math.max(0, (st.per_side[p] || 0) + dlt);
        count.textContent = String(st.per_side[p]);
        minus.disabled = !st.per_side[p];
        showTotal();
      };
      minus.disabled = !st.per_side[p];
      body.append(h('div', { class: 'plate-row' },
        h('span', { class: 'grow strong' }, `${p} lb`),
        minus,
        count,
        h('button', { type: 'button', class: 'step-btn', 'aria-label': `Add a ${p} lb plate`, onclick: () => change(1) }, '+')
      ));
    }
    showTotal();
    body.append(totalEl, h('button', {
      type: 'button',
      class: 'btn btn-primary block',
      onclick: () => {
        const clean = { bar: st.bar, per_side: {} };
        for (const p of PLATES) if (st.per_side[p]) clean.per_side[p] = st.per_side[p];
        onUse(total(), clean);
        api.close();
      },
    }, 'Use this weight'));
  });
}
