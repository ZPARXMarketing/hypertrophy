// Account sync. merge() is pure (tested in test/sync.test.js); the rest talks to /api.

// Combine two copies of the app data. Nothing is lost: lists are joined by id, and the local copy
// wins where both have the same item. Deletions travel as tombstones in `deleted`.
export function merge(local, remote) {
  if (!remote) return local;
  const del = {};
  for (const k of ['sessions', 'exercises', 'routines', 'groups', 'body']) {
    del[k] = [...new Set([...(local.deleted?.[k] || []), ...(remote.deleted?.[k] || [])])];
  }
  const join = (k, key = 'id') => {
    const gone = new Set(del[k]);
    const out = new Map();
    for (const x of remote[k] || []) if (!gone.has(x[key])) out.set(x[key], x);
    for (const x of local[k] || []) if (!gone.has(x[key])) out.set(x[key], x);
    return [...out.values()];
  };
  return {
    ...remote,
    ...local,
    sessions: join('sessions').sort((a, b) => (a.date < b.date ? -1 : 1)),
    exercises: join('exercises'),
    routines: join('routines'),
    groups: join('groups'),
    body: join('body', 'date').sort((a, b) => (a.date < b.date ? -1 : 1)),
    active: local.active || remote.active || null,
    plan: local.plan || remote.plan || null,
    settings: { ...remote.settings, ...local.settings },
    deleted: del,
  };
}

// Record a deletion so other devices drop it too.
export function tombstone(S, kind, id) {
  S.deleted ||= {};
  (S.deleted[kind] ||= []).includes(id) || S.deleted[kind].push(id);
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/${path}`, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok, status: res.status, data };
}
