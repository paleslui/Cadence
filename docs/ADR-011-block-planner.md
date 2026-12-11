# ADR-011 — The block planner

Date: 2026-12-11   Status: proposed

Prototype the decision rests on: the interactive sketch at
`claude.ai/artifact/8CJfwTurvCA9tBk8mMMxo4` (tap-to-drop, 1–7 day grid,
range-stamp, per-block settings sheet). This ADR is the plan to make it real.

## Context

Planning a single day already works — the planner's Ivy / 1-3-5 checklist, and
the calendar's own timed entries (ADR-010). What's missing is laying out
*several days at once, fast*: roughing a week into time-boxes ("deep work 8–10,
admin, RH RE 13–15…") the way you'd time-box by hand, not too precise to keep.

The ask, settled over the prototype:

- Reusable **blocks** — a named activity with a duration and an area colour —
  dropped onto a **multi-day grid**, tapped into a slot or dragged to move.
- A grid of **1 to 7 days**, paged through time, its size a Settings default.
- **Stamp a day-template across a date range** (01.01 → 14.01 in two taps) —
  the real multi-day lever.
- Crucially: a block must be **"perfectly compatible with the calendar and its
  new features."** Opening a block's settings is the calendar-entry editor
  itself — reminder, full-screen alarm with a wallpaper, remind-at-end
  (v39–v41). Blocks are not a parallel world bolted beside the calendar.

## Decision

**A placed block *is* a calendar entry.** No new record for what lands on the
grid. Dropping or stamping a block goes through `entryStore.saveEntry`
(ADR-010), creating an ordinary timed `calendarEntries.items` event. That is
what makes "compatible with the calendar" true by construction rather than by
maintenance: a block inherits the day spine, per-field sync, past-editability,
and the whole v39–v41 alarm stack (reminder incl. the new 3/7/14-day leads,
full-screen + device-local wallpaper, the end nudge) with no new code in any of
those paths. The grid is a second way to *author* entries, the way the planner
is a second way to author dated tasks.

**One new field on the entry: `area` (+ `sub`), optional, for colour.** Today a
calendar entry is rose; a block is coloured by its area (business, p4rk, rhre,
admin, school, private — `planner/model.js` AREAS). So `calendarEntries` gains
an `area` unit:

```js
UNITS.area = ['area', 'sub']   // both null ⇒ the rose default, unchanged
```

Merged per unit by `fieldAt` like the rest (ADR-010). Entries made by hand keep
`area: null` and render exactly as now; only blocks set it. `EntryEditor` gains
an optional area/sub picker; `CalendarView`/`EntryRow` colour a timed entry by
`accentFor({area, sub})` when `area` is set, else the rose `--accent`.

**Two new synced collections for the reusable pieces.** These are the user's
own vocabulary and should follow them across devices, so they sync (per-unit
merge, tombstones final — the ADR-010 pattern). The wallpaper stays
device-local: only its filename rides in the record, exactly as for alarms.

```js
// blockTemplates.items — the palette
{ id, label, area, sub, minutes,          // the block itself
  reminderMinutes, fullscreen, endRemind, // the alarm defaults it drops with
  image,                                   // device-local wallpaper filename
  order, createdAt, updatedAt, updatedBy, deleted, deletedAt, fieldAt }

// dayTemplates.items — a named shape of a day
{ id, name,
  items: [ { templateId, startMin } ],     // ordered; startMin past day-start
  createdAt, updatedAt, updatedBy, deleted, deletedAt, fieldAt }
```

Dropping template `t` at minute `m` on day `k` = `saveEntry(ctx, null, {
kind:'event', date:k, time:fmt(m), endTime:fmt(m+t.minutes), area:t.area,
sub:t.sub, reminderMinutes:t.reminderMinutes, fullscreen:t.fullscreen,
endRemind:t.endRemind }, { data: <wallpaper copied from t.image> })`. Stamping a
day-template on day `k` creates one such entry per `items` row; stamping a
**range** is that, looped over every day in `[from, to]` — a batch of creates
(one `transactEntries` pass, to schedule alarms once).

**The surface: a new "Plan" tab in the Calendar**, beside Month / Week / Agenda
/ Events. The calendar owns "when", and blocks are entries, so this is where it
belongs — not a second home in the planner.

- A **palette** row of `blockTemplates` (tap to select; a "+" to add/edit one,
  which is a small editor reusing the alarm/area controls).
- A **1–7 day grid**: `N` day columns from a window start, a time gutter,
  hour lines, entries drawn by `startAt`/`endAt`, the day-start window and the
  "now" line as elsewhere. Fixed appointments (hand-made entries with no area,
  or a later `soft:false`) are the walls blocks flow around.
- **Tap-to-drop** (place the selected block at the tapped, snapped minute,
  nudged past any overlap), **drag-to-move** (pointer events; updates the
  entry's `date` + `time` across columns too — the prototype's model), **tap a
  block** to open the existing `EntryEditor`, **×** to delete.
- **Stamp menu**: template × { shown days | date range from–to }.
- **Accelerators**: copy day-1 → the rest, clear the view.

**Settings (device-local, `planner.settings`, with day-start and day-review):**
`planView` — default columns, 1–7. The grid's visible hour range can follow a
later setting; v1 shows the day-start day (e.g. 06:00–24:00 relative to it).

**Reminder lead times (shipped ahead of this, v42):** `REMINDERS` gains 3, 7
and 14 days (`4320, 10080, 20160`; 1 day was already there, all under the
4-week `REMINDER_MAX`). `reminderLabel` already renders them. Applies to every
calendar entry; a full-screen block can use the long leads too (`fullscreenAt`
reads `reminderMinutes` unchanged) — a two-weeks-out takeover is the user's call.

## Phasing

1. **Foundations.** Add the `area` unit to `calendarEntries` (model + merge +
   `EntryEditor` picker + coloured rendering). Build the grid tab reading and
   creating entries, with a provisional palette (the planner's areas, fixed
   durations). 1–7 view, paging, tap-to-drop, drag, tap-to-edit. This alone
   delivers fast multi-day blocking on top of the existing alarm stack.
2. **Templates.** `blockTemplates` store + palette management; `dayTemplates`
   store + the stamp menu (shown days + date range) + accelerators.
3. **Polish.** The `planView` setting; a `soft` flag to distinguish blocks from
   hard appointments explicitly; copy-week → next-week; snapping options.

## Consequences

- Blocks cost almost nothing in the alarm, sync and spine layers — they reuse
  ADR-010 and v39–v41 wholesale. The only model change there is one optional
  unit (`area`); everything else is new, self-contained stores and a new view.
- The grid can create many entries quickly (a two-week Workday stamp ≈ 100
  entries). `entryStore` already batches alarm scheduling inside one
  `transactEntries`; range-stamp must create inside one pass, not one per entry,
  or it will schedule the alarm window N times.
- `calendarEntries` entries without `area` must render unchanged (rose), so the
  colour rule keys off `area != null`, never defaults an area in.
- Deleting a `blockTemplate` must not touch the entries already dropped from it:
  they are independent calendar entries once created (a template is a stamp, not
  a parent). Editing a template changes only future drops.

## Open questions

- Tab home: Calendar (proposed) vs a Planner surface.
- Grid visible-hours range, and whether the window boundary is the day-start
  rollover or a separate "grid start".
- Whether `dayTemplates`/`blockTemplates` are worth syncing or stay device-local
  like the alarms (proposed: synced vocabulary, device-local wallpaper).
- A "soft block" vs "hard appointment" distinction now, or deferred to phase 3.
