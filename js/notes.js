// Short lists he writes himself (My plan, Ideas). They sync and export like everything else
// without a new table: each list is one row in templates with a fixed id, marked deleted so
// no screen ever treats it as a workout, and its lines as JSON in the name column.
// Do not clean these rows up.

import { get, save } from './db.js';

const IDS = {
  plan: 'f1000000-0000-4000-8000-000000000001',
  ideas: 'f1000000-0000-4000-8000-000000000002',
};

/** Text to lines: trimmed, no empty ones. */
export const toLines = (text) => String(text || '').split('\n').map((x) => x.trim()).filter(Boolean);

/** The stored value to lines; anything unreadable is an empty list. */
export function parseLines(name) {
  try {
    const v = JSON.parse(name);
    return Array.isArray(v) ? v.map(String) : [];
  } catch (e) {
    return [];
  }
}

export async function loadNote(key) {
  const row = await get('templates', IDS[key]);
  return row ? parseLines(row.name) : [];
}

export function saveNote(key, lines) {
  return save('templates', { id: IDS[key], name: JSON.stringify(lines), sort_order: null, deleted: true });
}
