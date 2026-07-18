// crypto.js — end-to-end encryption for synced data.
//
// The server stores an opaque blob. It never sees the passphrase or the key, so
// it cannot read your tasks — and, by the same token, cannot merge them either.
// Merging therefore happens on the device (see sync.js).
//
// AES-GCM 256 with a key derived from your passphrase by PBKDF2-SHA256.
// The salt is stored *with* the ciphertext: it isn't secret, and both devices
// must derive the same key from the same passphrase, so it has to be shared.
const enc = new TextEncoder();
const dec = new TextDecoder();

export const KDF_ITERATIONS = 250000;
const subtle = () => (globalThis.crypto && globalThis.crypto.subtle) || null;

function b64(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s);
}

function unb64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return a;
}

export function newSalt() { return b64(randomBytes(16)); }

export async function deriveKey(passphrase, saltB64) {
  const s = subtle();
  if (!s) throw new Error('WebCrypto unavailable — sync needs a secure context (https).');
  const material = await s.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return s.deriveKey(
    { name: 'PBKDF2', salt: unb64(saltB64), iterations: KDF_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// -> { v, salt, iv, ct }  — everything the other device needs except the passphrase.
export async function encryptJSON(obj, key, saltB64) {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))
  );
  return { v: 1, salt: saltB64, iv: b64(iv), ct: b64(ct) };
}

export async function decryptJSON(payload, key) {
  if (!payload || payload.v !== 1) throw new Error('Unrecognised encrypted payload.');
  let plain;
  try {
    plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: unb64(payload.iv) }, key, unb64(payload.ct)
    );
  } catch {
    // AES-GCM authenticates: a failure here means the wrong passphrase or
    // tampered data. Those are worth distinguishing from a network problem.
    throw new Error('WRONG_PASSPHRASE');
  }
  return JSON.parse(dec.decode(plain));
}
