# Security

## Reporting a vulnerability

Please **do not** open a public issue for a security problem.

Report it privately through GitHub: on the repository's **Security** tab choose
**Report a vulnerability** (Private Vulnerability Reporting). That opens a
private advisory only the maintainer can see. Include what you found, how to
reproduce it, and the impact you expect. You'll get a first reply within about
a week.

## What this app is

Cadence is a personal, offline-first productivity and language app. The web
build and the Android app share the same source. There is no multi-tenant
backend: optional sync stores **one encrypted blob** on a small PHP endpoint
the user controls.

## Threat model

The design assumes the sync server (and anyone who can read its disk or
intercept it) is **not trusted with your data**:

- Data is encrypted on the device with **AES-GCM-256** before it is sent. The
  key is derived from your passphrase with **PBKDF2-SHA256** (a fresh random
  salt per account, a fresh random IV per write). See `src/services/crypto.js`.
- The passphrase and the sync access token **never** reach the repository, the
  build, or any exported file — they are entered on the device and kept there.
  The server only ever holds ciphertext it cannot read and cannot merge.
- The sync endpoint (`server/sync.php`) authenticates every request with a
  bearer token compared in constant time, validates the payload shape, caps its
  size, writes atomically, and keeps the data file outside the web root.

What is therefore **out of scope**: the confidentiality of data on a device the
attacker already controls (unlocked phone, compromised OS), and a weak
passphrase the user chooses — PBKDF2 slows guessing but cannot save a guessable
passphrase. Choose a long, unique one.

## Supported versions

This is a single-user project; only the latest `main` is supported. Security
fixes are applied there and shipped in the next release build.
