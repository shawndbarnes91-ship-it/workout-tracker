// Diet tab. Deliberately minimal: one tap logs On plan or Off plan, a photo can be added
// after. Shows his own plan and meal ideas next to the buttons. No calories, no macros.

import { all, save } from './db.js';
import { h, clear, toast, openSheet, confirmSheet, pickImage, uuid, nowISO, dateStr, fmtDay, fmtTime, sortBy, ts, emptyNote, plural, pageHead, icon } from './util.js';
import { loadNote, saveNote, toLines } from './notes.js';
import { compressImage, storePhoto, mealPhotoPath, photoImg, deletePhoto } from './photos.js';

let rootEl = null;
let justLogged = null; // id of the meal logged a moment ago: offers a photo and Undo

export async function render(root) {
  rootEl = root;
  const [rows, plan, ideas] = await Promise.all([all('meals'), loadNote('plan'), loadNote('ideas')]);
  const meals = sortBy(rows, (m) => ts(m.logged_at), true);
  clear(root);

  const today = dateStr();
  const todays = meals.filter((m) => dateStr(new Date(m.logged_at)) === today);
  const onToday = todays.filter((m) => m.on_plan).length;
  const pct = todays.length ? Math.round((onToday / todays.length) * 100) : null;
  let streak = 0;
  for (const m of meals) {
    if (m.on_plan) streak += 1;
    else break;
  }

  root.append(
    pageHead({ title: 'Diet' }),
    h('div', { class: 'card two-col' },
      h('div', null,
        h('div', { class: 'stat-label' }, 'Today on plan'),
        h('div', { class: 'big-stat' }, pct == null ? '-' : `${pct}%`),
        h('div', { class: 'muted small' }, todays.length ? `${onToday} of ${plural(todays.length, 'meal')}` : 'No meals yet today')),
      h('div', null,
        h('div', { class: 'stat-label' }, 'On-plan streak'),
        h('div', { class: 'big-stat' }, String(streak)),
        h('div', { class: 'muted small' }, streak === 1 ? 'meal in a row' : 'meals in a row'))
    )
  );

  const last = justLogged && meals.find((m) => m.id === justLogged);
  root.append(
    h('div', { class: 'card stack' },
      h('div', { class: 'section-label' }, 'Log a meal'),
      h('div', { class: 'row gap' },
        h('button', { type: 'button', class: 'btn btn-primary grow btn-tall', onclick: (e) => logMeal(true, e.currentTarget) }, 'On plan'),
        h('button', { type: 'button', class: 'btn btn-secondary grow btn-tall', onclick: (e) => logMeal(false, e.currentTarget) }, 'Off plan')),
      last ? h('div', { class: 'stack just-logged' },
        h('div', { class: 'row gap' },
          h('span', { class: 'grow small' }, `Logged ${last.on_plan ? 'on plan' : 'off plan'} at ${fmtTime(last.logged_at)}.`),
          h('button', { type: 'button', class: 'btn-text', onclick: () => undoLog(last) }, 'Undo')),
        last.photo_path ? null : photoButtons(last)) : null),
    noteCard('plan', 'My plan', plan, 'Write your plan in a few short lines. It stays here next to the buttons.'),
    noteCard('ideas', 'Ideas', ideas, 'Save your go-to meals here for when you are not sure what to eat.')
  );

  root.append(h('div', { class: 'section-label' }, 'Recent meals'));
  if (!meals.length) {
    root.append(h('div', { class: 'card' }, emptyNote('No meals logged yet. Tap On plan or Off plan after you eat.')));
    return;
  }
  const byDay = new Map();
  for (const m of meals.slice(0, 60)) {
    const k = dateStr(new Date(m.logged_at));
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(m);
  }
  for (const [day, list] of byDay) {
    const on = list.filter((m) => m.on_plan).length;
    root.append(
      h('div', { class: 'day-head' }, h('span', { class: 'grow' }, fmtDay(day)), h('span', { class: 'muted small num' }, `${Math.round((on / list.length) * 100)}% on plan`)),
      h('div', { class: 'meal-grid' }, list.map((m) => mealTile(m)))
    );
  }
}

function mealTile(m) {
  const hasPhoto = m.photo_path && !m.photo_deleted_at;
  return h('button', { type: 'button', class: 'meal-tile', 'aria-label': `Meal at ${fmtTime(m.logged_at)}, ${m.on_plan ? 'on plan' : 'off plan'}`, onclick: () => openMeal(m) },
    hasPhoto ? photoImg(m.photo_path, 'meal-thumb', 'Meal photo') : h('div', { class: 'meal-thumb photo-missing' }, m.photo_deleted_at ? 'Photo removed' : 'No photo'),
    h('div', { class: 'meal-meta' }, h('span', null, fmtTime(m.logged_at)), h('span', { class: m.on_plan ? 'tag tag-on' : 'tag tag-off' }, m.on_plan ? 'On plan' : 'Off plan'))
  );
}

/** A short list he writes himself, one line each. */
function noteCard(key, title, lines, empty) {
  return h('div', { class: 'card stack' },
    h('div', { class: 'row' },
      h('div', { class: 'section-label grow' }, title),
      h('button', { type: 'button', class: 'btn-text', 'aria-label': `${lines.length ? 'Edit' : 'Write'} ${title}`, onclick: () => editNote(key, title, lines) }, lines.length ? 'Edit' : 'Write')),
    lines.length ? h('ul', { class: 'note-lines' }, lines.map((x) => h('li', null, x))) : h('p', { class: 'muted small' }, empty));
}

function editNote(key, title, lines) {
  openSheet(title, (body, api) => {
    const text = h('textarea', { class: 'input', rows: '8', 'aria-label': title, value: lines.join('\n') });
    body.append(text, h('button', {
      type: 'button',
      class: 'btn btn-primary block',
      onclick: async () => {
        await saveNote(key, toLines(text.value));
        api.close();
        toast('Saved');
        render(rootEl);
      },
    }, 'Save'));
  }, { subtitle: 'One line each' });
}

function photoButtons(m, done) {
  const pick = (camera) => async () => { if (await addPhoto(m, camera) && done) done(); };
  return h('div', { class: 'row gap' },
    h('button', { type: 'button', class: 'btn btn-secondary grow', onclick: pick(true) }, icon('camera'), 'Take photo'),
    h('button', { type: 'button', class: 'btn btn-secondary grow', onclick: pick(false) }, icon('image'), 'Choose'));
}

/** Adds a photo to a meal that is already logged. */
async function addPhoto(m, camera) {
  const file = await pickImage({ camera });
  if (!file) return false;
  try {
    const path = mealPhotoPath(m.id);
    await storePhoto(path, await compressImage(file));
    await save('meals', { ...m, photo_path: path, photo_deleted_at: null });
  } catch (e) {
    toast(e.message || 'Could not use that photo.');
    return false;
  }
  toast('Photo added');
  render(rootEl);
  return true;
}

async function logMeal(onPlan, btn) {
  btn.disabled = true;
  const m = await save('meals', { id: uuid(), logged_at: nowISO(), on_plan: onPlan, photo_path: null, photo_deleted_at: null });
  justLogged = m.id;
  toast(onPlan ? 'Logged: on plan' : 'Logged: off plan');
  render(rootEl);
}

async function undoLog(m) {
  if (m.photo_path) await deletePhoto(m.photo_path);
  await save('meals', { ...m, deleted: true });
  justLogged = null;
  toast('Removed');
  render(rootEl);
}

function openMeal(m) {
  openSheet('Meal', (body, api) => {
    const hasPhoto = m.photo_path && !m.photo_deleted_at;
    body.append(
      hasPhoto ? photoImg(m.photo_path, 'photo photo-preview', 'Meal photo') : h('p', { class: 'muted' }, m.photo_deleted_at ? 'The photo was removed after 30 days. The record stays.' : 'No photo.'),
      ...(m.photo_path ? [] : [photoButtons(m, () => api.close())]),
      h('div', { class: 'row gap' },
        h('button', {
          type: 'button',
          class: m.on_plan ? 'btn btn-primary grow' : 'btn btn-secondary grow',
          onclick: async () => { await save('meals', { ...m, on_plan: true }); api.close(); render(rootEl); },
        }, 'On plan'),
        h('button', {
          type: 'button',
          class: !m.on_plan ? 'btn btn-primary grow' : 'btn btn-secondary grow',
          onclick: async () => { await save('meals', { ...m, on_plan: false }); api.close(); render(rootEl); },
        }, 'Off plan')
      ),
      h('button', {
        type: 'button',
        class: 'btn btn-danger block',
        onclick: async () => {
          if (!(await confirmSheet('Delete this meal?'))) return;
          if (hasPhoto) await deletePhoto(m.photo_path);
          await save('meals', { ...m, deleted: true });
          api.close();
          toast('Meal deleted');
          render(rootEl);
        },
      }, 'Delete meal')
    );
  }, { subtitle: `${fmtDay(m.logged_at)} · ${fmtTime(m.logged_at)}` });
}
