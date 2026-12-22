// Template editor: add, remove and reorder slots, change sets and target reps,
// set a default exercise, and group or ungroup supersets. Saved at once.

import { save, saveMany, getMeta, setMeta } from './db.js';
import { h, clear, openSheet, field, toast, confirmSheet, segmented, emptyNote, plural, pageHead, icon } from './util.js';
import { loadLifting, exercisesFor, SLOT_DEFAULTS_KEY } from './lifting-data.js';
import { TEMPLATE_A } from './seed.js';

let selectedTpl = TEMPLATE_A;

export async function renderTemplates(root, onBack) {
  const d = await loadLifting();
  if (!d.tplById.has(selectedTpl) && d.templates[0]) selectedTpl = d.templates[0].id;
  const rerender = () => renderTemplates(root, onBack);
  const slots = d.slotsByTpl.get(selectedTpl) || [];
  clear(root);

  root.append(
    pageHead({ title: 'Templates', back: onBack, backLabel: 'Workout' }),
    segmented(d.templates.map((t) => ({ value: t.id, label: `Workout ${t.name}` })), selectedTpl, (v) => { selectedTpl = v; rerender(); }),
    h('p', { class: 'muted small' }, 'Changes save immediately and apply to the next session.')
  );

  const list = h('div', { class: 'stack-lg' });
  if (!slots.length) list.append(h('div', { class: 'card' }, emptyNote('No slots yet. Add one below.')));
  slots.forEach((slot, i) => {
    const cat = d.catById.get(slot.category_id);
    const def = slot.default_exercise_id ? d.exById.get(slot.default_exercise_id) : null;
    const prev = slots[i - 1];
    const next = slots[i + 1];
    const inGroup = slot.superset_group != null && ((prev && prev.superset_group === slot.superset_group) || (next && next.superset_group === slot.superset_group));
    const groupedWithNext = next && slot.superset_group != null && next.superset_group === slot.superset_group;
    const name = cat ? cat.name : 'Missing category';
    list.append(
      h('div', { class: 'card slot-card' + (inGroup ? ' in-superset' : '') },
        h('div', { class: 'row' },
          h('div', { class: 'slot-num' }, String(i + 1)),
          h('div', { class: 'grow' },
            h('div', { class: 'strong' }, name),
            h('div', { class: 'muted small' },
              `${plural(slot.sets || 1, inGroup ? 'round' : 'set')}${slot.target_reps ? ` × ${slot.target_reps} reps` : ''}`,
              inGroup ? ' · superset' : ''),
            def ? h('div', { class: 'muted small' }, `Default: ${def.name}`) : null,
            slot.note ? h('div', { class: 'muted small' }, slot.note) : null
          ),
          h('div', { class: 'move-btns' },
            h('button', { type: 'button', class: 'icon-btn', disabled: i === 0, onclick: () => move(slots, i, -1).then(rerender), 'aria-label': `Move ${name} up` }, icon('up')),
            h('button', { type: 'button', class: 'icon-btn', disabled: i === slots.length - 1, onclick: () => move(slots, i, 1).then(rerender), 'aria-label': `Move ${name} down` }, icon('down')))
        ),
        h('div', { class: 'row gap' },
          h('button', { type: 'button', class: 'btn btn-secondary grow', onclick: () => openSlotEditor(d, slot, rerender) }, 'Edit'),
          h('button', {
            type: 'button',
            class: 'btn btn-danger grow',
            onclick: async () => {
              if (!(await confirmSheet(`Remove ${cat ? cat.name : 'this slot'} from the template? Logged history stays.`, 'Remove'))) return;
              await save('template_slots', { ...slot, deleted: true });
              await renumber(slots.filter((s) => s.id !== slot.id));
              toast('Slot removed');
              rerender();
            },
          }, 'Remove')
        )
      )
    );
    // Between two cards: link or split them as a superset.
    if (next) {
      list.append(h('button', {
        type: 'button',
        class: 'link-btn' + (groupedWithNext ? ' linked' : ''),
        onclick: () => (groupedWithNext ? ungroupFromNext(slots, i) : groupWithNext(slots, i)).then(rerender),
      }, icon(groupedWithNext ? 'unlink' : 'link'), groupedWithNext ? `Split superset after ${i + 1}` : `Superset ${i + 1} with ${i + 2}`));
    }
  });
  root.append(
    list,
    h('button', { type: 'button', class: 'btn btn-primary block', onclick: () => openSlotEditor(d, null, rerender) }, icon('plus'), 'Add slot')
  );
}

async function renumber(slots) {
  const changed = slots.map((s, i) => ({ ...s, position: i + 1 })).filter((s, i) => slots[i].position !== s.position);
  await saveMany('template_slots', changed);
}

async function move(slots, i, dir) {
  const arr = [...slots];
  const j = i + dir;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  await renumber(arr);
}

async function groupWithNext(slots, i) {
  const a = slots[i];
  const b = slots[i + 1];
  const used = slots.map((s) => s.superset_group).filter((g) => g != null);
  const g = a.superset_group != null ? a.superset_group : (used.length ? Math.max(...used) + 1 : 1);
  const updates = [];
  if (a.superset_group !== g) updates.push({ ...a, superset_group: g });
  // Pull in b and anything grouped with b that follows it.
  const oldB = b.superset_group;
  for (let k = i + 1; k < slots.length; k++) {
    const s = slots[k];
    if (k === i + 1 || (oldB != null && s.superset_group === oldB && slots[k - 1].superset_group === oldB)) {
      updates.push({ ...s, superset_group: g });
    } else break;
  }
  await saveMany('template_slots', updates);
  toast('Grouped as a superset');
}

async function ungroupFromNext(slots, i) {
  // Split the group between slot i and slot i + 1. A side left with one slot is ungrouped.
  const g = slots[i].superset_group;
  let start = i;
  while (start > 0 && slots[start - 1].superset_group === g) start--;
  let end = i + 1;
  while (end + 1 < slots.length && slots[end + 1].superset_group === g) end++;
  const left = slots.slice(start, i + 1);
  const right = slots.slice(i + 1, end + 1);
  const used = slots.map((s) => s.superset_group).filter((x) => x != null);
  const newG = Math.max(...used) + 1;
  const updates = [];
  if (left.length === 1) updates.push({ ...left[0], superset_group: null });
  if (right.length === 1) updates.push({ ...right[0], superset_group: null });
  else right.forEach((s) => updates.push({ ...s, superset_group: newG }));
  await saveMany('template_slots', updates);
  toast('Superset split');
}

function openSlotEditor(d, slot, onDone) {
  const isNew = !slot;
  const tplSlots = d.slotsByTpl.get(selectedTpl) || [];
  const s = slot || { template_id: selectedTpl, position: tplSlots.length + 1, category_id: d.categories[0] && d.categories[0].id, sets: 3, target_reps: 10, superset_group: null, default_exercise_id: null, note: '' };
  openSheet(isNew ? 'Add slot' : 'Edit slot', (body, api) => {
    const cat = h('select', { class: 'input', value: s.category_id }, d.categories.map((c) => h('option', { value: c.id }, c.name)));
    const defEx = h('select', { class: 'input' });
    const fillEx = () => {
      clear(defEx);
      defEx.append(h('option', { value: '' }, 'None (use last time)'));
      for (const e of exercisesFor(d, cat.value, s.default_exercise_id)) defEx.append(h('option', { value: e.id }, e.name));
      defEx.value = [...defEx.options].some((o) => o.value === s.default_exercise_id) ? s.default_exercise_id : '';
    };
    const before = s.default_exercise_id || '';
    cat.addEventListener('change', () => { s.default_exercise_id = null; fillEx(); });
    fillEx();
    const sets = h('input', { class: 'input', type: 'number', inputmode: 'numeric', value: s.sets ?? 3, min: '1' });
    const reps = h('input', { class: 'input', type: 'number', inputmode: 'numeric', value: s.target_reps ?? '', placeholder: 'Target reps' });
    const note = h('input', { class: 'input', type: 'text', value: s.note || '', placeholder: 'Optional note' });
    body.append(
      field('Category', cat),
      field('Default exercise', defEx, 'Used until you log something else here. After that, the exercise you used last comes up first.'),
      field('Sets (or rounds in a superset)', sets),
      field('Target reps', reps, 'When every set at your top weight reaches this, the app names the next weight.'),
      field('Note', note),
      h('button', {
        type: 'button',
        class: 'btn btn-primary block',
        onclick: async () => {
          const saved = await save('template_slots', {
            ...s,
            category_id: cat.value,
            default_exercise_id: defEx.value || null,
            sets: Math.max(1, parseInt(sets.value, 10) || 1),
            target_reps: parseInt(reps.value, 10) || null,
            note: note.value.trim(),
          });
          if (saved.default_exercise_id && saved.default_exercise_id !== before) {
            await setMeta(SLOT_DEFAULTS_KEY, { ...((await getMeta(SLOT_DEFAULTS_KEY, {})) || {}), [saved.id]: saved.updated_at });
          }
          api.close();
          toast(isNew ? 'Slot added' : 'Slot saved');
          onDone();
        },
      }, isNew ? 'Add slot' : 'Save')
    );
  });
}
