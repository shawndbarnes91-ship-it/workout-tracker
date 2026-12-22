// Words for sync trouble, and when to warn that things have not saved (pure; tested in tests/unsaved.test.mjs).

export const UNSAVED_WARN_MS = 24 * 3600e3;

/** When the oldest unsaved change started waiting. count: waiting now; since: stored value or null. */
export function nextUnsavedSince(count, since, nowIso) {
  return count > 0 ? since || nowIso : null;
}

export function shouldWarn(count, since, nowMs) {
  return count > 0 && !!since && nowMs - Date.parse(since) >= UNSAVED_WARN_MS;
}

/** A sync error in plain words. */
export function plainError(msg) {
  const m = String(msg || '');
  if (!m) return '';
  // A database that just woke up answers with these for a few minutes.
  if (/schema cache|could not find|does not exist|starting up|not accepting connections|connection refused|\b(502|503|504|52\d)\b|bad gateway|unavailable/i.test(m)) {
    return 'The database is still starting. Try again in a few minutes. Your data is safe on this phone.';
  }
  if (/failed to fetch|networkerror|load failed|network|importing a module|timed? ?out|offline/i.test(m)) return 'Could not reach the database. Check your connection and try again.';
  if (/jwt|api ?key|invalid key|401|403|permission denied|row-level security/i.test(m)) return 'The server refused the request. Check the Supabase key in config.js.';
  return `Something went wrong: ${m}`;
}
