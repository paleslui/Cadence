# Automated web deploys

Push to `main` and the web app is rebuilt and published to
`https://cadence.novus-opus.ch`. The Android app is unaffected — that still
ships via `npm run release` and an APK you install yourself.

## Secrets to add

GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**

| Secret | Value |
|---|---|
| `HOSTPOINT_HOST` | `sl1702.web.hostpoint.ch` |
| `HOSTPOINT_USER` | `janaki5` |
| `HOSTPOINT_SSH_KEY` | the **private** key (`~/.ssh/cadence_deploy`) — copy with `cat ~/.ssh/cadence_deploy \| pbcopy` |
| `HOSTPOINT_HOST_KEY` | *(optional but better)* output of `ssh-keyscan -H sl1702.web.hostpoint.ch` |

No path secret: the server decides where the file lands (see below).

## Generating a deploy key

Make a key **just for this**, with no passphrase — CI can't type one — and never
reuse your personal SSH key:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/cadence_deploy -N "" -C "cadence github deploy"
cat ~/.ssh/cadence_deploy.pub    # -> paste into Hostpoint › Advanced › SSH access
cat ~/.ssh/cadence_deploy        # -> paste into the HOSTPOINT_SSH_KEY secret
```

Then enable SSH access for the hosting in Control Panel → **Advanced → SSH access**.

## The key is locked to one action

This hosting account carries 21 sites. An unrestricted key in a CI secret could
rewrite any of them, so the key is pinned server-side to a forced command:

```
command="/home/janaki5/bin/cadence-deploy",restrict ssh-ed25519 AAAA... cadence-github-deploy
```

`~/bin/cadence-deploy` (source: `server/cadence-deploy.sh`) reads a file from
stdin, checks it is a plausible build, and renames it into place. With that in
`authorized_keys` the key gets **no shell**, and cannot reach the other 20 sites,
`sync.php`, `config.php`, or the encrypted store. Any command the client asks for
is ignored — the server always runs the wrapper. `restrict` additionally disables
port, agent and X11 forwarding.

To reinstall or change the wrapper:

```bash
scp -i ~/.ssh/cadence_deploy server/cadence-deploy.sh \
    janaki5@sl1702.web.hostpoint.ch:~/bin/cadence-deploy
ssh -i ~/.ssh/cadence_deploy janaki5@sl1702.web.hostpoint.ch 'chmod 700 ~/bin/cadence-deploy'
```

(Only possible *before* the forced command is pinned, or with another key.)

## What this still doesn't protect against

Whoever can replace `index.html` can publish a build that captures your
encryption passphrase. End-to-end encryption protects your data at rest on
Hostpoint — not against a tampered client. So:

- **Keep the repository private.**
- The APK is unaffected: it's signed locally with a key that never leaves the Mac.

If you'd rather not accept that at all, delete `deploy-web.yml` and keep uploading
the one file by hand; everything else works identically.

## Safety built into the workflow

- The build is checked before upload (file present, plausible size, app markers),
  so a broken bundle can't replace a working app.
- The file lands as `index.html.new` and is moved into place, so a dropped
  connection can't serve a truncated page.
- Host key pinning via `HOSTPOINT_HOST_KEY` when provided.
- The deploy is verified afterwards by fetching the live URL.
