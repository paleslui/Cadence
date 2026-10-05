# Cadence

A personal all-in-one: a **scheduling / trigger core** with **pluggable modules**.
Not built to ship — built for you. The core does one thing well (fire a reliable,
exact-time native notification), and every feature is a module pointed at that core.

It began as the **skeleton + home screen** with the native notification pipeline
wired end-to-end (a working Reminders module proved it). It now carries the
planner, the calendar with its task events, notes, habits, Lexicon and
reminders, synced between phone and laptop.

## Architecture

```
skeleton (this app)
├── services/
│   ├── scheduler.js   native LocalNotifications — the trigger core
│   ├── storage.js     Capacitor Preferences — shared persistence
│   ├── sync.js        encrypted cross-device sync: the COLLECTIONS and their merge rules
│   ├── merge.js       the shared merge helpers (by id, tombstones, last write wins)
│   ├── crypto.js      end-to-end encryption of what sync sends (AES-GCM, PBKDF2)
│   ├── backup.js      export / import of everything stored — the sideload safety net
│   ├── device.js      a stable id for this installation
│   ├── widget*.js     the home-screen widget's snapshot and its queued ticks
│   └── time.js        formatting helpers
├── components/        home screen, day-spine, icons  (skeleton-owned UI)
├── modules/
│   ├── index.js       the REGISTRY + the module contract (read this first)
│   ├── planner/       lists, priorities, the daily plan and the week's progress
│   ├── calendar/      the same records seen by date — month, week, the day's agenda
│   ├── taskEvents/    recurring missions and their runs (hosted by the Calendar)
│   ├── notes/         Keep-style notes, text or checklist
│   ├── habits/        daily habits: streaks, check-ins, the week grid
│   ├── reminders/     the seed module (functional)
│   └── vocab/         Lexicon — your daily words in one language, plus the Arcade
└── App.jsx            navigation + shared ModuleContext (dependency injection)

Design tokens and primitives are documented in `DESIGN.md`; everything visual
spends those.
```

The skeleton never names a specific module. It iterates the registry, renders a
tile per module, and hands each one a `ModuleContext` (`storage`, `scheduler`,
`navigate`, `refresh`, `modules`). The contract in `src/modules/index.js` is the
boundary — see `docs/ADR-004`.

### The home screen

Two things and no more: the **day spine** — the clock, and what the core will
fire next — and one **tile per module**. The daily checklist used to live here
too; it doesn't any more. The place you decide what today holds is the planner,
and the home screen is the clock above the doors.

The spine shows appointments: the OS triggers queued for today plus whatever
modules contribute through `timeline`. A module whose alarms are prompts rather
than appointments opts out with `offSpine: true` — Lexicon does, because a word
that arrives whenever is not an answer to "what happens next". It still
schedules and still fires; it just doesn't claim a slot on the clock.

### The Planner

What you are going to do, and what today gets of it. Four tabs over one data model:

- **Today** — the daily plan, using either **Ivy Lee** (six tasks, ranked, done in
  order) or **1-3-5** (one big, three medium, five small). A capacity meter stops
  you overcommitting. Every module's daily checks live here too, under
  *Every day* — this is the checklist's home.
- **Daily** — the fixed dailies: things that appear on every day's plan and take
  no slot.
- **Lists** — PARA-style areas (Businesses · School · Private), and inside each,
  ABCDE priorities (A must-do → E eliminate).
- **Progress** — the week: PLANNED / DONE / WEEK % up top with the rate drawn as
  well as printed, then one row per day where a pip per planned task lights when
  it's done. Read-only aggregation (`week.js`) over the same items — carrying a
  task over rewrites its day, and the review honestly shows the data as stored.
  Tap any day to open its plan.

Items with a date + time can set a reminder, which schedules a real OS trigger
through the core.

### The Calendar

The *when* of the same records, given its own front door. A task with a date **is**
a calendar entry — same record, different view — so the Calendar reads
`planner.items` and never writes them. Deciding what a day holds is still the
planner's job, and every "plan this day" hands over there.

- **Month** — the shape of the weeks: one dot per still-open entry in its area's
  colour, so where the work sits reads before a single word does. Days holding
  nothing stay genuinely empty; today wears the brass ring, and a day you have
  already picked tasks for gets its own small mark. A task event's run is a
  hollow ring beside them.
- **Week** — the same seven days spelled out, each with its entries and runs.
- **Events** — the task events below: what is running or waiting now, the list
  of missions, the editor.
- Under Month and Week, the selected day's **agenda** — the question a calendar
  is actually opened to answer — with the day's runs under their own eyebrow.

It also feeds the home spine with today's timed entries (`timeline`), which is why
the planner no longer does: one appointment listed twice on the clock would be
worse than one listed under the wrong name.

The one thing the Calendar stores is its task events (`taskEvents.items` and
`taskEvents.runs`, synced) and this device's alarm book for them
(`taskEvents.alarms`, local). A planner task and a task event stay two records
on purpose — bringing them into one structure is later work.

### Task Events

Recurring *missions* — monthly bookkeeping, a fortnightly deep clean, a one-off
tax return — that come round on a schedule, wait for you to start them, and keep
the **real** start and end. They live in the Calendar (a third tab, *Events*,
beside Month and Week), because a mission is a thing that happens at a time and
its runs are history; the logic is in `src/modules/taskEvents/`.

**Two records.** A *definition* (`taskEvents.items`: title, schedule, default
duration) and its *runs* (`taskEvents.runs`), one per time it came round:

```
announced ── Start ──▶ running ── End now ──────────▶ ended (manual, at the moment pressed)
    │                     │  └─ plan runs out ──────▶ ended (auto, AT the planned end)
    │                     └─ Extend ─▶ running, no planned end ─ End… + time ─▶ ended (extended-manual)
    └─ Skip ─▶ ended (skipped)
```

A fifth end, *superseded* ("closed when the next began"), comes only from a
merge: a run one device extended while the other wrote down its auto-end and
started the next one is closed where the next began.

- **Schedule** — once (a date and time), or every *n* months / weeks / days, on
  the first or last day of the month or week (Monday–Sunday, as everywhere in
  the app), at a time. *Starting* fixes the phase of "every n"; the schedule
  keeps the zone it was set in, so every device names the same instant (the
  editor says so on a device elsewhere, and offers to move it).
- **Time-true ends** — an automatic end is dated to the planned end, however
  late the app looks; ending an extended run asks for the time you actually
  stopped (from the start up to now), so a forgotten stop can't stretch it.
  An announcement doesn't expire; it waits until it is answered, and only a
  change to the schedule replaces it.
- **One open run per mission** — the next is announced when the current one
  ends, measured from its start (a run started late leaves no backlog of stale
  announcements; one started early doesn't announce itself twice).

**Where it shows.** The dashboard asks "Start ‹title›?" with one button while
an announcement is due; the Calendar tile and a line on Month/Week say what is
running or ready to start; the Events tab holds *Now* (cards with Start · Skip, End now · Extend,
End… with the time field), the list of missions, and the editor. Month, Week and
the day's agenda show the runs beside the dated tasks — a hollow ring where a
task has a dot, their own row saying how each one ended.

**Alarms.** Each announcement still ahead when it is written gets an exact alarm
at its time (`largeBody`/`summaryText` for the expandable text) — one already
due by then, like the follow-up of a run that ended late, shows only as the
dashboard prompt — and each running run an alarm at its planned end. They are this device's business — a device-local book
(`taskEvents.alarms`, never synced) is kept in line with the runs and checked
against `scheduler.pending()`, so a restore or exact alarms switched off are
repaired on the next pass.

**Sync.** Definitions merge per field (`fieldAt` stamps; a delete is final).
Runs merge as *facts* — first start, first extension, first end given by hand,
first recorded auto-end, … — each the earliest either device saw, and the
visible fields are derived from them, so two devices ending one run converge on
the real end and no merge stretches a run. Run ids are derived from what they
announce, so two devices create the same follow-up rather than two. The full
reasoning is in `docs/ADR-009-task-events.md`.

**Waking up.** An alarm only notifies; nothing writes a run while the app is
closed. The module contract's optional `reconcile` hook is how the skeleton has
it written down — at start, on every return to the foreground, after every
background sync, and on the clock tick while open.

**Tests.** `node scripts/test-task-events.mjs` (the model: recurrence in many
zones, the lifecycle, the merge algebra under fuzzing, reconcile, alarms) and the
bundled `.smoke-task-events.mjs` / `.smoke-task-events-ui.mjs` (store, hooks,
two devices, every screen) — build commands in their headers.

### Notes

A board of Keep-style cards — text or checklist, in a colour of their own, pinned
ones first, searchable by title, text and checklist lines. The colour is a wash across the whole
card rather than a stripe, and the note opens on a sheet in the same colour, so
what you edit looks like what you tapped. The board shows a checklist's open
lines (all of them once it's done) with the app's own tick in miniature, how far through it is, and when it
was last touched. The editor saves as you type and lets a long title or line
wrap as it does on the card; pin, checklist ↔ text and the rest sit in one bar
above it, the colours below.
`notes.items` syncs per note, last write wins, with tombstones. Folders and tags
are later work.

### Lexicon (vocab)

Advanced words a day in **one** language, each glossed in the other three. Five
tabs: **Today** (the day's words and the daily notification), **Cards**
(flashcards), **Arcade**, **Browse** (the whole bank, searchable), and
**Progress** (the level distribution, a studied-days grid, and a per-language
breakdown — pure aggregation in `progress.js`).

**Two toggles** at the top of Today decide what "a day" means: which language
(exactly one — it/de/en/fr) and how many words of it (1–4). They live in
`vocab.settings`, device-local, defaulting to German and four.

They decide it for the **notification** too, not just the screen: the alarm
carries exactly the words the tab is showing, and turning either knob rebuilds
the queued window — an alarm carries its text with it, so leaving it alone would
deliver last week's answer to this week's question.

The alarm carries the words *with their meanings*, a line each, under a first
line that is exactly what it always said:

```
Today's 4 Deutsch words
Fernweh · Zeitgeist · verschmitzt · besonnen
Fernweh — Sehnsucht nach fernen Orten
…
```

Words first, because Android ellipsises a body it can't fit — so the change can
only be richer than before, never poorer. Android paints `body` on one collapsed
line and expands only a notification given a *style*: `services/scheduler.js`
forwards `largeBody` + `summaryText` (BigTextStyle, which this payload is written
for), so pulling the notification open shows every word with its meaning.
(`inboxList`, a line per word, is not forwarded.)

The selection is pure and additive (`engine.js`, `pickWordsForDay`). The first
word of a day is exactly the one the bank has always given for that day and
language, so `count: 1` is the old reading and turning the count up adds words
rather than replacing the one you had. The extras are spread evenly around the
same cycle's permutation, so consecutive days never overlap — except across a
cycle boundary, where the bank reshuffles and knows nothing of the last pass's
tail. That is the original one-a-day picker's own behaviour; closing it would
mean giving every existing day a different word.

**Review (spaced repetition).** `srs.js` derives review intervals *from* the
level (it never moves one): struggling and level-0 words come back daily, +1
rests two days, +2 four, +3 eight. Due-ness reads each stat record's `last`
timestamp — which already syncs — so there is deliberately no extra storage
key, and answering a word anywhere clears it from the queue. The planner's Today
tab shows a "Review N words due" row through the module's own hooks, and
Lexicon's own Today tab leads into a session: the Test game dealt the due deck,
ten at a time, most-overdue first.

**Levels.** Every word carries one number, −3…+3, moved a single step per
answer: right pushes it up, wrong pulls it down. It's not a spaced-repetition
schedule and doesn't pretend to be — it's "how am I doing on this word right
now", and it drives everything: the Arcade's picker (weighted sampling without
replacement, so a −3 word is eight times likelier to come round early than a
+3), the Struggling / New / Learning / Known filter, and the coloured number
beside every word in Browse. The logic is pure and lives in `levels.js`.

Levels are stored *inside* the existing per-word `vocab.stats` record, next to
`seen/correct/wrong/last`, so they sync with no change to `sync.js`.
`mergeCounters` takes the max of every numeric field, so two devices that
disagree keep the higher level — deliberate, and noted in `applyResult()`.

**The Arcade** is one menu with three knobs — game, mode, level filter — and
eight games. A mode is either a single language (prompt, answer and every wrong
option in it) or **Joker**, which crosses two languages and re-rolls the pair
every question: Fernweh → wanderlust → envie d'ailleurs. The rule that makes
Joker fair is that all the options are in the *answer's* language; mix them and
you can pick the right one out by its script without knowing the word.

| Game | What it is |
|---|---|
| **Learn** | Meet the words — no pressure, no scoring. |
| **Test** | Ten multiple-choice questions, both directions. The calm one. |
| **Type** | No options — write the word out. The honest road to +3. |
| **Cloze** | The word cut out of its own example sentence. |
| **Seed** | The same gap, but you pick the word's first letters and finish it. |
| **Speed** | Timed multiple choice; one miss or timeout ends the run. |
| **Survival** | Three lives, endless, turns from choice to typing after eight. |
| **Match** | Words ↔ meanings against a clock; cross-lingual in Joker. |

Two games carry a setting of their own, and both sit in the hero beside the
Play button rather than inside the round — each is built into the game's first
render, so a knob turned mid-run would either do nothing or restart it:

- **Match** picks its grid: **4, 6 or 8** pairs. The clock scales with it
  (30s / 45s / 60s), so a pair is worth the same time at every size, and the
  grid has to be *full* — `playable` refuses a size the words can't fill and
  says which knob to turn.
- **Cloze** picks its grade: **Mit Bedeutung** (the meaning shown under the
  gap) or **Hart** (the gapped sentence and nothing else). Hard is the more
  memory-bound of the two on purpose — without the meaning, part of what a gap
  asks is "which word belonged to this sentence", and recall through rote beats
  not reaching for the word at all.

**Seed** is the newest and sits between Cloze and Type. A gapped sentence, four
*word-beginnings* under it — one real, three the fronts of other words of the
same language — and once you pick, that beginning drops into the field for you
to finish. Wrong beginning ends the round at −1 and shows the word. It asks for
the headword even in Joker: the whole interaction is "pick the start of a word,
then finish the word", and every headword in the bank is a single word where
12% of the glosses are phrases, so a third of one would be a fragment rather
than a beginning.

**Hints** (Type and Cloze only, and untimed by definition). One button, two
presses: the first seeds the field with half the word and costs nothing; the
second writes the whole thing in and caps the round at **−1**, or **−2** if you
then get it wrong anyway. The arithmetic is `tipDelta()` in `games.js`, kept
monotone in both directions — being right is never worth less than being wrong,
and more help is never worth more — so a right answer can't fall below −1 and a
wrong one can't climb above it. Seed has no hint: the beginning already is one.

`Arcade.jsx` owns the one thing every game shares — `report(entry, correct,
delta?)`, the only place a level ever moves — so a game added later can't get
the scoring wrong, and every run ends on the same summary. The optional `delta`
is how the hint is paid for; `applyResult()` takes a boolean *or* `{ correct,
delta }`, and keeps the two apart deliberately: the counters record what was
typed, the level records what it was worth. Games are pure-logic-first:
everything decidable without React lives in `games.js` and is unit-tested.
Personal bests (Speed, Survival, Match), the grid size and the Cloze grade sit
in `vocab.settings`, device-local, alongside which game and mode you last had
open.

### How other modules plug into the checklist

Any module can offer a daily check without the planner knowing it exists:

```js
// in src/modules/<name>/index.jsx
async function todayChecks(ctx) {
  const done = await hasDoneItToday(ctx);
  return [{ id: 'my-daily', label: 'Do the thing', done }];
}
export default { id: 'mymodule', /* … */, todayChecks };
```

It then appears under **Planner → Today → Every day**, and tapping it opens that
module. Lexicon and Habits already do this — and since the home screen stopped
showing the checklist, the planner is the only place these rows appear.

A module can also implement `timeline(ctx)` to put timed entries on the home
day-spine, or set `offSpine: true` to stay off it entirely — its `timeline`
entries *and* the OS triggers it schedules. All of these are optional and
read-only — see `docs/ADR-007`.

One more optional hook, and one extension of `alerts`, came with task events:

- `reconcile(ctx) → Promise<boolean>` — write down what the clock has decided
  while the app was closed (a run that reached its planned end, the next
  announcement), and say whether anything changed. The skeleton calls it at
  start, on every return to the foreground, after every background sync (one
  started by hand in Settings is caught on the next tick), and on its clock
  tick; when it returns `true`, open views reload and a sync is queued. It is
  the one hook that writes; keep it idempotent.
- An alert's `run` may resolve to `{ message }` — what happened, in the
  module's own words, which the dashboard shows under the alerts (where the
  planner's carry-over shows its count).

## Run it in the browser (fast dev loop)

```bash
npm install
npm run dev        # opens a local dev server with hot reload
```
In the browser, Capacitor's plugins use web fallbacks, so the UI works but
notifications are best-effort — the real thing is the Android build below.

## Build the Android app (reliable notifications)

### One-time setup on this Mac

Nothing Android-related is installed yet — `java`, the SDK and Android Studio are
all missing. Install **Android Studio** (it bundles a JDK and the SDK):

```bash
brew install --cask android-studio     # or download from developer.android.com
```

Open it once and let it finish the first-run SDK download. Then set:

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
```

> **Note on this machine:** your shell exports `NODE_ENV=production`, which makes
> `npm install` delete devDependencies (including Vite). In this project always
> use `npm install --include=dev`, or unset it in `~/.zshrc`.

### Build and run

```bash
npm install --include=dev
npm run build          # web assets -> dist/
npx cap sync android   # copy dist/ + plugins into the native project
npx cap open android   # opens Android Studio
```

In Android Studio: wait for Gradle, then **Run** with the phone connected, or
**Build → Build Bundle(s)/APK(s) → Build APK(s)** for a file to sideload.

Re-run `npm run build && npx cap sync android` after any web change.

### Signing — read this before the first install

Android refuses to update an app signed with a different key. If you rebuild with
a new keystore you must **uninstall first, which erases all app data**. So:

1. Create one keystore and never replace it:
   ```bash
   keytool -genkey -v -keystore ~/keys/cadence.keystore \
     -alias cadence -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Back up that file *and* its password somewhere safe (not this repo — `.gitignore`
   blocks `*.keystore` and `*.jks` deliberately).
3. Export a backup from Settings → Backup before any risky reinstall.

### Installing on GrapheneOS

Transfer the APK and open it; allow installation from that source when asked.
On first launch Cadence asks for notification permission (required from Android 13).

Because there's no Play Store, updates are manual. Two workable routes:

- **Manual:** copy each new APK to the phone and open it (same signing key = updates
  in place, data preserved).
- **Obtainium:** publish signed APKs as GitHub releases and point Obtainium at the
  repo; it then notifies you of updates. Much less friction if you iterate often.

### Why the manifest matters

`android/` is committed to git on purpose. `AndroidManifest.xml` declares:

- **`USE_EXACT_ALARM`** — granted at install on Android 14+, intended for alarm and
  calendar apps. Without it, reminders degrade to inexact and fire "sometime around"
  the right time.
- **`SCHEDULE_EXACT_ALARM`** — the Android 12–13 equivalent. From Android 13 it is
  *denied by default* and must be allowed under Settings › Apps › Cadence ›
  Alarms & reminders.

Regenerating the native project would silently drop these, which is why it's tracked.

Even when granted, exact notifications can be switched off per-app — and doing so
**deletes every alarm already scheduled**. Cadence checks that setting on launch and
whenever it returns to the foreground, and shows a warning on the home screen rather
than going quiet.

The local-notifications plugin contributes `POST_NOTIFICATIONS`, `WAKE_LOCK`,
`RECEIVE_BOOT_COMPLETED` and a boot receiver, so alarms survive a reboot.

### How repeating reminders are scheduled

Android's *repeating* alarms are inexact by design, which would undo the whole point
of going native. So each occurrence is scheduled as its own exact alarm: a rolling
14-day window per item (`REMIND_HORIZON`), refilled whenever the app is opened, with
days you've already ticked off skipped. See `plannedAlarms()` in
`src/modules/planner/model.js` — it's a pure function so the policy is testable
without a device.

## Backup

Settings (gear icon on the home screen) → **Backup**. Export writes a JSON snapshot of
everything stored; on the phone it goes through the share sheet, in a browser it
downloads. Restore validates the file, shows what it contains, and asks before
overwriting.

This matters more than usual here: the app is sideloaded, stores everything
on-device, and has no cloud copy — so a keystore mistake or a reinstall is
unrecoverable without an export.

## Add a module later (the whole workflow)

This is what the skeleton exists for. Adding a branch touches two files and never
requires an uninstall.

1. Create `src/modules/<name>/index.jsx` exporting an object matching the
   `AppModule` contract in `src/modules/index.js`:

   ```jsx
   function Screen({ ctx }) {
     // ctx gives you: storage, scheduler, navigate, refresh, modules
     return <div className="module">…</div>;
   }

   export default {
     id: 'habits',
     title: 'Habits',
     tagline: 'Streaks and daily check-ins',
     accent: '#7E9B6A',
     glyph: 'check',
     summary,      // optional: lines for the home-screen tile
     todayChecks,  // optional: rows in the shared "Every day" feed
     timeline,     // optional: timed entries on the day-spine
     reconcile,    // optional: catch up on what the clock decided (writes)
     Screen
   };
   ```

2. Register it — one line in `src/modules/index.js`:

   ```js
   import habits from './habits/index.jsx';
   export const MODULES = [planner, calendar, vocab, notes, habits, reminders];
   ```

3. Ship it:

   ```bash
   npm run release
   ```

   That bumps `versionCode`, builds the signed APK to `~/Desktop/cadence-release.apk`,
   and stages the web build at `~/Desktop/cadence-upload/index.html`.

4. **Phone:** open the APK and install over the existing app. No uninstall, no data
   loss — same signing key. **Mac:** upload the single `index.html` to the site root.

Nothing else changes: the home screen picks up the new tile, the planner surfaces any
`todayChecks` it declares, and once its storage key has a line in `COLLECTIONS`
(below) sync carries it.

### If a module needs its data synced

`src/services/sync.js` holds the `COLLECTIONS` registry. Add the module's
storage key with a merge rule — see the `habits.items` line for the pattern
(by id, tombstones, last-write-wins, check-ins unioned), the per-day
completions merge in `src/modules/planner/model.js` for field-level rules, or
`mergeEvent`/`mergeRun` in `src/modules/taskEvents/model.js` for per-field
stamps and records that merge as facts. Whatever the rule, it must not care
about order or grouping and must change nothing when merged again — fuzz it.

## Updating the app

| What changed | What to do |
|---|---|
| Web / Mac | `git push` — GitHub Actions builds and deploys to cadence.novus-opus.ch |
| Phone | `npm run release` — builds, signs, and installs to a connected phone |
| Server API (`sync.php`) | upload by hand; it changes rarely |

`npm run release` leaves the signed APK at `~/Desktop/cadence-release.apk`. Send
it to the phone however you like and tap it: same package, same signing key, so
it updates in place and keeps all its data.

### Why not adb

`npm run phone` exists and will `adb install -r` to a paired device, but it is
deliberately *not* part of `npm run release`. adb needs Developer Options and a
debugging listener left enabled on the phone — a permanent attack surface on a
hardened OS, traded for skipping a file transfer. Not worth it here.

### GrapheneOS notes

- `INTERNET` is a **revocable per-app permission** on GrapheneOS, unlike stock
  Android. If sync ever reports it can't reach the server, check
  Settings › Apps › Cadence › Permissions › **Network** before suspecting the
  server.
- Installing an APK asks for permission for whichever app you opened it from
  (Files, a browser, etc.) — that's per-source and expected.
- Exact alarms are unaffected by any of this; see the permissions section above.

### Why the APK isn't built in CI

The web app is built by GitHub Actions, but the APK is signed on this Mac on
purpose. Putting the keystore and its password into CI secrets would mean the key
that can push an update to your phone lives on someone else's server. Signing
stays local; only the finished file moves.

If you want updates while away from the Mac, publish the built APK as a GitHub
Release (`brew install gh`, then `gh release create`) and point **Obtainium** on
the phone at the repo — it will notify you when a new one appears. Same locally
signed artifact, just delivered over the internet instead of your LAN.

`versionCode` increments on every release, which is what Android and installers
like Obtainium use to recognise an update. `versionName` mirrors `package.json`.

The web build is a **single self-contained `index.html`** — no `assets/` folder to
keep in step. If an old `assets/` directory is still on the server from an earlier
deploy, it can be deleted.

## Definition of Done (increment 1)


Skeleton with a real module registry and injected context · home screen with the
day-spine fed by actual pending OS triggers · one functional module (Reminders)
exercising permission → schedule → cancel · one stub module proving a second tile
drops in cleanly · native build documented · decisions recorded in `docs/`.

### Habits

Daily habits with one tick a day. Each habit keeps a `days` map of check-ins:
the screen shows a streak (today is forgiven while unticked) and a Monday-first
week grid where yesterday can still be ticked but the future can't. Habits
surface in the planner's Today tab as tickable rows via `todayChecks`, and a
one-line alert appears on the home screen when a streak of two or more is one
miss from breaking.
`habits.items` syncs like notes — per-habit last-write-wins with tombstones —
except check-ins, which union on merge — so un-ticking a day can still be undone
by the other device holding the tick. The planner's completions made the same
trade until it turned out un-ticking a task was permanently impossible, and now
carry a timestamp per day (see `docs/ADR-008-completions.md`); habits and
`vocab.learned` keep the union, with the same limitation on a much smaller
surface.

## Next increments (rough order)

1. ~~**Cross-device sync**~~ — done: encrypted blob sync via `sync.php`, merged
   on-device per collection (see `src/services/sync.js` and Settings → Sync).
2. ~~Port **Lexicon** into the vocab module~~ — done, and grown a level system,
   the Arcade, a Progress tab and spaced-repetition review since.
3. ~~**Habit tracker** module~~ — done: streaks, daily check-ins, the week grid.
4. ~~**Calendar** as its own module~~ — done: month, week and the day's agenda,
   over the planner's own dated records.
5. ~~**Recurring missions**~~ — done as **Task Events** in the Calendar: a
   schedule of their own, a start and an end that are the real ones, synced as
   facts. Still later: one structure for task events and planner tasks, and
   appointments with times of their own.
6. **Notes: folders and tags** — the board earns them once there are enough
   notes to lose one.
7. A proper status-bar notification icon, and app launcher icons.
8. Consider SQLite (`@capacitor-community/sqlite`) if a module outgrows key-value
   storage (see `docs/ADR-004` note on storage).

## Sync — no longer an open question

Phone and laptop share their data through `sync.php`, a store holding one
encrypted blob it cannot read. Each device pulls it, decrypts it with a key
derived from the passphrase, merges it into its own data collection by
collection, and pushes the result back (`src/services/sync.js`, Settings →
Sync). The app stays local-first; a device that is offline syncs later. A new kind of
synced record is one `COLLECTIONS` line with a merge rule — see
*If a module needs its data synced* above.
