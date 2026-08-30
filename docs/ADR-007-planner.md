# ADR-007: Checklist and calendar as ONE module; modules contribute via two hooks
Date: 2026-07-18   Status: accepted

## Context
The planner (PARA-style areas + ABCDE priorities + a daily method) and the
calendar are the app's central features — other modules link into them (e.g. the
Lexicon daily word should appear as a check that opens Lexicon when tapped). Two
questions followed: one module or two, and does this belong in the skeleton core?

## Decision
**One module** (`src/modules/planner`), with three views over one data model:
Lists (areas × ABCDE), Calendar (month grid + day agenda), Today (the daily plan,
Ivy Lee or 1-3-5). A task with a date *is* a calendar entry — the same record,
viewed differently. Completion is unified via a `completions` map keyed by day so
one-off and repeating items share one code path. (The value was a bare `true`
until the day's state had to survive a merge; it is now `{ done, at }` — see
ADR-008.)

**It stays a module, not core.** Instead, the core contract gains two *optional,
read-only* hooks any module may implement:
- `dailyChecks(ctx)` → checkable daily actions surfaced on the planner's Today view;
  tapping one navigates to that module. The owning module keeps its own completion
  state — the planner only reads and links.
- `timeline(ctx)` → timed entries for today, merged into the dashboard day-spine.

`ModuleContext` also now carries `modules` (the registry), so a module can ask
others for contributions without importing them (which would create an import cycle).

## Alternatives considered
- **Separate `tasks` and `calendar` modules.** Rejected: two date/time models and a
  sync problem between our own modules, for no user-visible benefit.
- **Put the planner in the core.** Rejected: the skeleton must stay dumb and stable.
  If it knew about tasks, every future module would inherit that weight. The two
  hooks give the same integration with none of the coupling.
- **Planner imports other modules directly** to read their checks. Rejected: creates
  a circular dependency with the registry and hard-codes knowledge of each module.

## Consequences
Adding a module that appears on the daily checklist is now a two-line change in
that module (implement `dailyChecks`), with zero edits to the planner or skeleton —
demonstrated by the Lexicon stub, which already appears on Today and opens on tap.
Recurrence is deliberately simple (daily / weekdays / weekly); anything more
(RRULE, exceptions) would need a real recurrence engine and is deferred.
Cross-device sync remains unsolved and is the next architectural decision.
