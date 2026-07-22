# Automated web deploys

Push to `main` and the web app is rebuilt and published to
`https://cadence.novus-opus.ch`. The Android app is unaffected — that still
ships via `npm run release` and an APK you install yourself.

## Secrets to add

GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**

| Secret | Value |
|---|---|
| `HOSTPOINT_HOST` | your hosting server, e.g. `sl1702.web.hostpoint.ch` |
| `HOSTPOINT_USER` | the hosting account's main username (Control Panel → Server Overview → Identity) |
| `HOSTPOINT_SSH_KEY` | the **private** key whose public half you added in Control Panel → Advanced → SSH access |
| `HOSTPOINT_PATH` | the site's document root, e.g. `/home/<user>/www/cadence.novus-opus.ch` |
| `HOSTPOINT_HOST_KEY` | *(optional but better)* output of `ssh-keyscan -H sl1702.web.hostpoint.ch` |

## Generating a deploy key

Make a key **just for this**, with no passphrase — CI can't type one — and never
reuse your personal SSH key:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/cadence_deploy -N "" -C "cadence github deploy"
cat ~/.ssh/cadence_deploy.pub    # -> paste into Hostpoint › Advanced › SSH access
cat ~/.ssh/cadence_deploy        # -> paste into the HOSTPOINT_SSH_KEY secret
```

Then enable SSH access for the hosting in Control Panel → **Advanced → SSH access**.

## Worth understanding before enabling this

This key can overwrite the file that *serves the app*. Someone who could rewrite
`index.html` could publish a build that captures your encryption passphrase and
decrypt everything on the server — the end-to-end encryption protects the data at
rest on Hostpoint, not against a tampered client.

That isn't a reason to avoid automated deploys, but it does mean:

- **Keep the repository private.** Secrets aren't exposed by a public repo, but
  workflows from forks and a wider audience are avoidable risk for zero benefit.
- **Prefer a scoped account over the main one.** Hostpoint can create an FTP user
  restricted to a single directory (Advanced → FTP), which cannot reach the rest
  of the server. It's the tighter option if you'd rather limit the blast radius.
- **Deploys are not automatic for the phone.** The APK is still signed locally
  with a key that never leaves your Mac.

If that trade doesn't appeal, delete `deploy-web.yml` and keep uploading the one
file by hand — everything else works exactly the same.

## Safety built into the workflow

- The build is checked before upload (file present, plausible size, app markers),
  so a broken bundle can't replace a working app.
- The file lands as `index.html.new` and is moved into place, so a dropped
  connection can't serve a truncated page.
- Host key pinning via `HOSTPOINT_HOST_KEY` when provided.
- The deploy is verified afterwards by fetching the live URL.
