# ADR-010: Calendar entries — the calendar's own records, merged per unit
Date: 2026-11-27   Status: accepted

## Context
Until now the Calendar owned nothing: it was a second reading of the
planner's dated tasks, plus the runs of task events (ADR-009). That kept one
answer to "what's on Thursday" for the planner's work — but it left no place
for what is not work: an appointment at 14:00, a birthday that takes the whole
day, a marker like "bins out". Those had to be disguised as planner tasks,
with a priority, an area and a tick box they don't have.

The ask was the shape of Google Calendar's standalone entries — created
directly on a day, independent of the planner's checklist, shown together with
the dated tasks and the runs, and *everything* in the calendar editable from
there, the past included.

## Decision

**A record of the calendar's own**, `calendarEntries.items`, with two kinds:

```js
{ id, kind: 'event' | 'note', title, date: 'YYYY-MM-DD',
  time: 'HH:MM' | null, endTime: 'HH:MM' | null, allDay,
  location, note, reminderMinutes: number | null,
  createdAt, updatedAt, updatedBy, deleted, deletedAt, fieldAt }
```

An *event* happens at a time (optionally with an end, the same day) or all day,
optionally somewhere, optionally with a reminder. A *note* is a titled marker on
a day — no clock, no reminder, no checklist. Times are **floating** wall time,
like the planner's: nothing derives an id from an instant (as task-event runs
do), so nothing needs two devices to agree on one, and an appointment is at
14:00 where it takes place. Every field is editable on any day — the model
refuses no edit for the day being past.

**Merged per unit, by `fieldAt` stamps** — the planner's completions pattern
and taskEvents' definitions: each edit stamps only the units it changed, and
per unit the later stamp wins (a tie goes to the canonically larger value).
The units are `title`, `date`, `location`, `note`, `reminder` — and **`when`**:
kind, all-day, start and end settle *together*. Merged one by one, a start
moved on the phone and an end moved on the laptop could combine into an event
that ends before it begins (the tests catch it: with `when` split into four
units, the fuzz's "every merged record is valid" check fails); as one unit,
the merged `when` is always one a device actually wrote. The reminder
stays its own unit — "15 minutes before" means the same before either time —
so the one cross-unit state a merge can leave is a reminder on what became a
note: dormant (no alarm, nothing shown) and cleared by the next edit of *when*.

A device edits on a clock it can't trust, so an edit's stamp is at least one
millisecond past what it edits: a slow clock's edit still wins over the value
it was looking at, rather than being handed back by the next sync.

A **tombstone is final** (and purged after 180 days by `purgeTombstones`, as
everywhere). Commutative, associative, idempotent: fuzzed over 3 000 rounds of
three devices editing, syncing pairwise and deleting, against an oracle that
recomputes each unit from the device that stamped it last.

**Reminders** are this device's business, like task events' alarms: a
device-local book (`calendarEntries.alarms`, never synced), one exact alarm per
timed entry with a reminder, through `scheduler.js` unchanged. Only reminders
still **ahead** are set — an event moved to an hour from now with a two-hour
reminder sets nothing rather than firing at once — inside a 62-day, 64-alarm
window that every reconcile tops up (start, return, the clock tick; never
prompting). An alarm is keyed by its entry *and its moment*: a move or a
rename re-sets a pending one, a delete cancels it, and a fired one is
**forgotten without cancelling** — on Android a cancel pulls a delivered
notification out of the tray.

**Editing what isn't the calendar's.** The calendar edits every record a day
shows, each through its owner's existing code: its own entries through
`entryStore.js`; a planner task in the planner's own `ItemEditor`, saved by the
planner's own store hook (`usePlanner` — its stamps, its reminders); a
task-event run by opening its event in the Events tab, the task events' own
editor. Each editor's header names the record class with the month's mark for
it (square, dot, ring), so none is mistaken for another.

## Alternatives considered
- **Make standalone events planner tasks with a flag.** One collection, but
  every event would carry an area, a priority and a done state, the planner's
  lists would fill with appointments, and its plan methods (Ivy Lee, 1-3-5)
  would have to learn to ignore them.
- **Per-field LWW on every field.** Simplest, and produces events that end
  before they start (and notes with a clock) under concurrent edits.
- **Whole-record LWW** (as `notes.items`). Loses a rename on one device to a
  move on the other.
- **Zoned instants** (like task-event schedules). Needed only where devices
  must agree on an instant; here they'd make a 09:00 appointment read 03:00 on
  a phone abroad.
- **Google's appointment schedules** (bookable slots). Left out: there is
  nobody to offer slots to, and booking needs a server that can be booked
  against. Google Calendar sync is out of scope too.

## Consequences
- `sync.js` gained one `COLLECTIONS` line; `merge.js`, `scheduler.js`,
  `crypto.js`, `storage.js` and `backup.js` are unchanged (a backup carries the
  new keys because it carries every key).
- Concurrent edits of the *same* unit still lose one side — a start moved on
  both devices keeps the later move, as any last-write-wins does.
- A task-event run's times stay what ADR-009 makes them: facts. The calendar
  opens the run's mission for editing (title, schedule, duration) and, while
  the run is open, its Start / Skip / End / Extend; it offers no way to rewrite
  an ended run's start or end, because nothing in the task-event model does.
- An entry ends on the day it starts. Multi-day events would need an end date
  of their own — a later increment, should it be missed.
