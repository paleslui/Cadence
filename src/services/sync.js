// sync.js — encrypted sync between devices via a shared endpoint.
//
// Shape of the thing: the server is a dumb store holding one encrypted blob and
// a revision number. It can't read the data, so it can't merge it — every merge
// happens here, on the device:
//
//   1. GET the current blob + rev
//   2. decrypt it with the passphrase-derived key
//   3. merge remote into local, collection by collection
//   4. save the merged result locally
//   5. encrypt and POST it back with the rev we read
//   6. if the server says 409, someone wrote in between: go back to 2
//
// Because every merge rule is order-independent and idempotent, running this at
// any time — or twice — converges. Nothing tracks "what changed since when".
import { mergeItems } from '../modules/planner/model.js';
import { mergeHabit } from '../modules/habits/model.js';
import { mergeEvents, mergeRuns } from '../modules/taskEvents/model.js';
import { mergeCounters, mergeById, unionMap, purgeTombstones } from './merge.js';
import { decryptJSON, deriveKey, encryptJSON, newSalt } from './crypto.js';
import { storage } from './storage.js';

const CFG = 'sync.config';         // { url, token, passphrase }
const STATE = 'sync.state';        // { rev, salt, lastAt, lastError }

// Every collection that travels between devices, with the rule for reconciling
// it. Adding a module means adding a line here — nothing else in sync changes.
//
// Deliberately absent: app.theme and planner.settings. Which list you were last
// browsing, and whether this screen is dark, are properties of a device rather
// than of your data.
export const COLLECTIONS = [
  {
    key: 'planner.items',
    empty: [],
    // Per-item last-write-wins, except completions, which merge per day on
    // their own timestamps — so two devices ticking different days both keep
    // theirs, and un-ticking a day actually sticks.
    merge: (mine, theirs) => purgeTombstones(mergeItems(mine, theirs))
  },
  {
    key: 'notes.items',
    empty: [],
    merge: (mine, theirs) => purgeTombstones(mergeById(mine, theirs))
  },
  {
    key: 'habits.items',
    empty: [],
    // Per-habit last-write-wins, except check-ins, which are unioned. The
    // planner's completions used to work this way and no longer do (they carry
    // a timestamp per day); habits keep the union until the same treatment is
    // worth it there, and pay the same price for it — an un-ticked day can be
    // restored by the other device still holding the tick.
    merge: (mine, theirs) => purgeTombstones(mergeById(mine, theirs, mergeHabit))
  },
  {
    key: 'taskEvents.items',
    empty: [],
    // Task event definitions: per-FIELD last-write-wins (each edited field
    // carries its own stamp, so a rename here and a reschedule there both
    // survive), and a tombstone is final.
    merge: (mine, theirs) => purgeTombstones(mergeEvents(mine, theirs))
  },
  {
    key: 'taskEvents.runs',
    empty: [],
    // Their runs merge as facts — first start, first extension, first end by
    // hand, … — each the earliest either device saw, and the visible state is
    // read back from those. Two devices ending the same run converge on one
    // end, and no merge ever stretches a run (taskEvents/model.js, mergeRun).
    // Only announcements are ever tombstoned: a started run is history.
    merge: (mine, theirs) => purgeTombstones(mergeRuns(mine, theirs))
  },
  {
    key: 'vocab.learned',
    empty: {},
    // Days you studied only ever accumulate.
    merge: unionMap
  },
  {
    key: 'vocab.stats',
    empty: {},
    // Counters per word: max wins, so neither device's practice is thrown away.
    merge: mergeCounters
  }
];

export const SYNCED_KEYS = COLLECTIONS.map(c => c.key);

// The web build is served from the same host as the endpoint, so the URL can be
// inferred rather than typed. One less thing to re-enter if a browser clears
// site data — and one less thing to get subtly wrong. Native builds run from
// localhost, where this would be nonsense, so they're left alone.
export function defaultEndpoint() {
  if (typeof window === 'undefined' || !window.location) return '';
  const { protocol, origin, hostname } = window.location;
  if (protocol !== 'https:' || hostname === 'localhost') return '';
  return origin + '/sync.php';
}

export async function getConfig() {
  const saved = (await storage.get(CFG, {})) || {};
  return { token: '', passphrase: '', ...saved, url: saved.url || defaultEndpoint() };
}
export async function setConfig(patch) {
  const next = { ...(await getConfig()), ...patch };
  await storage.set(CFG, next);
  return next;
}
export async function getState() {
  return (await storage.get(STATE, { rev: 0, salt: null, lastAt: null, lastError: null })) || {};
}
async function setState(patch) {
  const next = { ...(await getState()), ...patch };
  await storage.set(STATE, next);
  return next;
}

export function isConfigured(cfg) {
  return !!(cfg && cfg.url && cfg.token && cfg.passphrase);
}

async function request(cfg, method, body) {
  const res = await fetch(cfg.url, {
    method,
    headers: {
      'Authorization': 'Bearer ' + cfg.token,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON error page */ }
  return { status: res.status, json };
}

/**
 * Run one full sync. Returns { ok, status, changed, rev, error? }.
 * `status` is one of: 'synced' | 'unconfigured' | 'auth' | 'passphrase' |
 * 'offline' | 'conflict' | 'server'
 */
export async function syncNow({ maxRetries = 2 } = {}) {
  const cfg = await getConfig();
  if (!isConfigured(cfg)) return { ok: false, status: 'unconfigured' };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let remote;
    try {
      remote = await request(cfg, 'GET');
    } catch {
      await setState({ lastError: 'offline' });
      return { ok: false, status: 'offline' };
    }
    if (remote.status === 401) {
      await setState({ lastError: 'auth' });
      return { ok: false, status: 'auth' };
    }
    if (remote.status !== 200) {
      await setState({ lastError: 'server' });
      return { ok: false, status: 'server', error: remote.json?.error };
    }

    const rev = remote.json?.rev ?? 0;
    const payload = remote.json?.payload || null;

    // The salt travels with the blob: both devices must derive the same key from
    // the same passphrase, so whoever writes first fixes the salt for everyone.
    const localState = await getState();
    const salt = payload?.salt || localState.salt || newSalt();

    let key;
    try {
      key = await deriveKey(cfg.passphrase, salt);
    } catch (e) {
      return { ok: false, status: 'server', error: e.message };
    }

    let remoteDoc = { data: {} };
    if (payload) {
      try {
        const doc = await decryptJSON(payload, key);
        // v1 blobs predate the collection registry; lift them into the new shape
        // so an existing store keeps working rather than being read as empty.
        remoteDoc = doc && doc.v === 2
          ? doc
          : { data: { 'planner.items': doc?.items || [], 'vocab.learned': doc?.vocab || {} } };
      } catch (e) {
        if (e.message === 'WRONG_PASSPHRASE') {
          await setState({ lastError: 'passphrase' });
          return { ok: false, status: 'passphrase' };
        }
        throw e;
      }
    }

    // Merge every registered collection, then write the results back locally
    // *before* uploading: if the push fails we've still gained whatever the
    // other device knew, and the next attempt will carry it up.
    const merged = {};
    for (const c of COLLECTIONS) {
      const local = (await storage.get(c.key, c.empty)) || c.empty;
      const remoteVal = (remoteDoc.data && remoteDoc.data[c.key]) !== undefined
        ? remoteDoc.data[c.key]
        : c.empty;
      merged[c.key] = c.merge(local, remoteVal);
      await storage.set(c.key, merged[c.key]);
    }

    const blob = await encryptJSON({ v: 2, data: merged, at: new Date().toISOString() }, key, salt);

    let put;
    try {
      put = await request(cfg, 'POST', { rev, payload: blob });
    } catch {
      await setState({ salt, lastError: 'offline' });
      return { ok: false, status: 'offline' };
    }

    if (put.status === 200) {
      await setState({ rev: put.json.rev, salt, lastAt: new Date().toISOString(), lastError: null });
      const count = Array.isArray(merged['planner.items']) ? merged['planner.items'].length : 0;
      return { ok: true, status: 'synced', rev: put.json.rev, items: count };
    }
    if (put.status === 409) continue;           // someone else wrote — merge again
    if (put.status === 401) {
      await setState({ lastError: 'auth' });
      return { ok: false, status: 'auth' };
    }
    await setState({ lastError: 'server' });
    return { ok: false, status: 'server', error: put.json?.error };
  }

  await setState({ lastError: 'conflict' });
  return { ok: false, status: 'conflict' };
}

export function describeStatus(status, error) {
  switch (status) {
    case 'synced': return 'Synced.';
    case 'unconfigured': return 'Not set up yet.';
    case 'auth': return 'The server rejected that token.';
    case 'passphrase': return 'Wrong passphrase — this data was encrypted with a different one.';
    case 'offline': return 'Couldn’t reach the server.';
    case 'conflict': return 'The other device kept writing — try again in a moment.';
    default: return 'Server error' + (error ? ': ' + error : '.');
  }
}
