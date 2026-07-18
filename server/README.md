# Cadence sync server

A single PHP file that holds one **encrypted** blob and a revision number.

It cannot read your data — the payload is encrypted on the device with a key
derived from a passphrase the server never sees. Which also means it cannot
*merge*: merging happens on each device (`src/services/sync.js`), and the server
only prevents two devices from overwriting each other unnoticed.

```
GET  /sync.php   ->  { rev, payload }        (payload null when empty)
POST /sync.php   <-  { rev, payload }        stores only if rev matches
                     409 + current state on mismatch, so the client re-merges
Auth: Authorization: Bearer <token>
```

## Setting it up on Hostpoint

1. **Create the subdomain** `cadence.novus-opus.ch` in the Control Panel under
   *Websites*, and enable **SSL** for it. HTTPS is required: WebCrypto (and so
   encryption) refuses to run on an insecure origin.

2. **Upload** `sync.php`, `.htaccess` and your filled-in `config.php` into that
   site's document root, using the Control Panel's Explorer or SFTP.

3. **Set the data path.** `config.php` defaults to `__DIR__ . '/../cadence-data/state.json'`
   — one level *above* the web root, so the encrypted blob can never be fetched
   over HTTP even if PHP were misconfigured. Adjust if your layout differs; the
   directory is created automatically on first write.

4. **Point the app at it.** In Cadence → Settings → Sync, on each device:
   - Endpoint URL: `https://cadence.novus-opus.ch/sync.php`
   - Access token: the `token` value from `config.php`
   - Encryption passphrase: **the same on every device**

5. Tap **Sync now** on one device, then the other.

## Notes

- **Don't enable Hostpoint's password protection on this subdomain.** That adds
  HTTP Basic Auth, which the app doesn't send, so every sync would fail with 401.
  The token is the authentication.
- `.htaccess` forwards the `Authorization` header to PHP (many Apache/CGI setups
  strip it) and denies direct access to `config.php` and any `.json`.
- **The passphrase cannot be recovered.** Lose it and the server's copy is
  unreadable — your devices still hold their own decrypted copies, so export a
  backup from Settings before changing anything.
- The blob is small (a few hundred KB at most); there's no database to manage.

## Testing it by hand

```bash
curl -s https://cadence.novus-opus.ch/sync.php                       # 401
curl -s -H "Authorization: Bearer YOUR_TOKEN" \
     https://cadence.novus-opus.ch/sync.php                          # {"rev":0,...}
```

If the first returns your data instead of 401, stop — the token check isn't
running, which usually means `.htaccess` wasn't uploaded.
