// sync.js — encrypted sync between devices via a shared endpoint.
//
// Shape of the thing: the server is a dumb store holding one encrypted blob and
// a revision number. It can't read the data, so it can't merge it — every merge
// happens here, on the device:
//
//   1. GET the current blob + rev
//   2. decrypt it with the passphrase-derived key
//   3. merge remote into local (by item id; see mergeItems)
//   4. save the merged result locally
//   5. encrypt and POST it back with the rev we read
//   6. if the server says 409, someone wrote in between: go back to 2
//
// Because the merge is order-independent and idempotent, running this at any
// time — or twice — converges. Nothing tracks "what changed since when".
import { mergeItems, purgeTombstones } from '../modules/planner/model.js';
import { decryptJSON, deriveKey, encryptJSON, newSalt } from './crypto.js';
import { storage } from './storage.js';

const CFG = 'sync.config';         // { url, token, passphrase }
const STATE = 'sync.state';        // { rev, salt, lastAt, lastError }
const ITEMS = 'planner.items';
const VOCAB = 'vocab.learned';

// Deliberately NOT synced: theme and planner.settings are per-device preferences
// (which list you were last browsing shouldn't jump between machines).
export const SYNCED_KEYS = [ITEMS, VOCAB];

export async function getConfig() {
  return (await storage.get(CFG, { url: '', token: '', passphrase: '' })) || {};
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

// Union of the vocab "learned days" map — same reasoning as completions:
// two devices marking different days are not competing edits.
function mergeVocab(a, b) { return { ...(a || {}), ...(b || {}) }; }

function buildDoc(items, vocab) {
  return { v: 1, items, vocab, at: new Date().toISOString() };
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

    let remoteDoc = { items: [], vocab: {} };
    if (payload) {
      try {
        remoteDoc = await decryptJSON(payload, key);
      } catch (e) {
        if (e.message === 'WRONG_PASSPHRASE') {
          await setState({ lastError: 'passphrase' });
          return { ok: false, status: 'passphrase' };
        }
        throw e;
      }
    }

    const localItems = (await storage.get(ITEMS, [])) || [];
    const localVocab = (await storage.get(VOCAB, {})) || {};

    const mergedItems = purgeTombstones(mergeItems(localItems, remoteDoc.items || []));
    const mergedVocab = mergeVocab(localVocab, remoteDoc.vocab);

    // Save locally first: if the upload fails, we've still gained whatever the
    // other device knew, and the next attempt will push.
    await storage.set(ITEMS, mergedItems);
    await storage.set(VOCAB, mergedVocab);

    const blob = await encryptJSON(buildDoc(mergedItems, mergedVocab), key, salt);

    let put;
    try {
      put = await request(cfg, 'POST', { rev, payload: blob });
    } catch {
      await setState({ salt, lastError: 'offline' });
      return { ok: false, status: 'offline' };
    }

    if (put.status === 200) {
      await setState({ rev: put.json.rev, salt, lastAt: new Date().toISOString(), lastError: null });
      return { ok: true, status: 'synced', rev: put.json.rev, items: mergedItems.length };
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
