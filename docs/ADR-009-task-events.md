# ADR-009: Task events — runs are facts, schedules live in their own zone
Date: 2026-10-05   Status: accepted

## Context
A task event is a recurring mission (monthly bookkeeping, a weekly deep clean)
with a lifecycle: it is *announced*, you *start* it, it *ends*. The user's one
hard requirement is time integrity: every time stored on a run is a time
somebody meant. An automatic end is dated to the planned end even when the app
only opens days later; an end typed after an extension is the time typed; a run
is never stretched — not by a phone left in a drawer, and not by a merge.

Two things make that harder than it looks, and both come from sync between a
phone and a laptop:

1. **Two devices act on the same run without having synced.** Each presses
   Start, or one extends while the other — not knowing — writes down the
   auto-end. Per-field last-write-wins (the brief's suggestion) picks the
   *latest-written* end: two ends of one run come from two devices that each
   thought it was still running, so the later one is exactly the stretched one.
   Merging the visible fields also mixed one device's plan with the other's
   end, and a fuzz test showed "earliest end wins" is not even associative
   (an auto end that won one merge could hide a hand end, then be voided by an
   extension in the next).

2. **Runs are created by the app on every device.** The next run is made when
   the current one ends, and the auto-end can be discovered on both devices.
   Random ids would leave duplicates; ids derived from the announced instant
   only fold together if both devices compute the same instant — which they
   don't if a schedule is evaluated in each device's own time zone.

## Decision

**Definitions** (`taskEvents.items`) merge per field: each edited field carries
its own stamp (`fieldAt`), the later stamp wins, a field one side lacks makes no
claim, and a tombstone is final. The editor saves only the fields that changed,
so a rename synced in while it was open survives a save that never touched the
title.

**Runs** (`taskEvents.runs`) keep their visible fields — `startedAt`,
`plannedEnd`, `endedAt`, `endReason`, `extended` — but those are *derived*. What
merges is a set of **facts**, each the earliest either device saw:

```js
facts: { start: { at, plannedEnd }, extendedAt, handEnd: { at, reason },
         autoEnd, skippedAt, supersededAt }
```

`deriveRun` reads them against the *first* start: an extension counts only if
it came before that start's plan ran out; the end is the earliest of the first
hand end, any recorded auto end not preceded by an extension, and the plan
itself once some fact proves it passed. Facts are only ever added and each is a
min, so the merge is commutative, associative and idempotent (fuzzed: 6 000
rounds × 6 groupings), no end is ever later than one a device recorded, and an
ended run stays ended — except an auto end that an earlier Extend makes void.
A started run is history: no tombstone deletes it.

**Run ids are derived**, `eventId@announcedAt` (with a `#n` suffix in the rare
case a tombstone already holds that id; reconcile folds any duplicate that
leaves), and **one rule** (`expectedNextAt`) says when a definition's next run
is announced: the first occurrence after the latest of each answered run's
announcement and start (a skipped run counts from when it was skipped; one
answered before the schedule last changed only from when it was answered), and
the moment the schedule last changed. Two devices therefore create the *same*
record and sync folds it into one.

**Schedules are wall time in their own zone** (`schedule.tz`, the IANA zone of
the device that set them), evaluated through `Intl` — not in the zone of
whichever device asks. A schedule this device cannot evaluate (a zone its ICU
doesn't know, a period from a newer version) is left alone by reconcile; the
device that can read it decides. Recurrence also carries **`startsOn`**, the
phase of "every n" (Nov/Jan/Mar vs Oct/Dec/Feb), defaulting to the day of the
first occurrence after the schedule was set.

**Reconcile** (pure) writes down what the clock decided — auto-ends at the
plan, follow-up announcements, one open run per definition — and repairs the
one state a merge can produce but not fix: a run reopened by a void auto-end
while its successor was already started is closed where that one began
(`'superseded'`). The skeleton calls it through an optional module hook at
start, on foreground, after every background sync, and on its clock tick.

## Alternatives considered
- **Per-field last-write-wins on the visible fields** (the brief's
  suggestion). Simple, and stretches a run whenever two devices end it.
- **Earliest end over visible fields.** Fixes the common case, but isn't a
  semilattice: the result depends on merge grouping (found by fuzzing).
- **Random run ids + dedupe in reconcile.** Converges, but every auto-end
  briefly shows two announcements and fires two sets of alarms.
- **Floating (device-local) schedules with period-index ids.** Avoids `Intl`,
  but day-level schedules near midnight still disagree across zones, and a
  device that changes zone re-announces a period it already ran.

## Consequences
- A run record is larger (the facts ride along). `factsOf` reads them back
  out of the visible fields for any record written without them.
- An extension made on one device wins over an auto-end the other wrote down
  without knowing — the person said "keep going". The run then needs an end
  typed by hand, which is what extending asks for anyway.
- A schedule set in Zurich fires at Zurich's 09:00 on a phone in New York. That
  is the price of every device agreeing on the instant. Editing it there keeps
  Zurich (the time field still means Zurich's 09:00); the editor says so —
  "At and Starting are Zurich time, where it was set up", with the answer line
  under it naming the device's zone — and one tap (then Save) moves the
  schedule to the device's own zone, which every device then follows.
- `merge.js`, `scheduler.js` and `sync.js` needed no change beyond two
  `COLLECTIONS` entries; the rules live in `taskEvents/model.js`.
