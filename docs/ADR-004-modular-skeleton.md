# ADR-004: One app, modules as internal plug-ins (not separate repos)
Date: 2026-07-09   Status: accepted

## Context
The app is a personal "all-in-one" that will grow branches over time (vocab,
reminders, habits, journal…). The owner asked whether to build each branch as a
separate project assembled into a skeleton. The branches must share one trigger
engine, one notification channel, one datastore, and one dashboard — that shared
core is the entire reason for the app.

## Decision
A single repository and app shell. Each feature is a **module**: a self-contained
folder under `src/modules/<name>` exporting an object that satisfies a fixed
contract (`AppModule` in `src/modules/index.js`). Modules register in one array.
The skeleton hosts whatever is registered and injects a `ModuleContext`
(storage, scheduler, navigate, refresh) — dependency injection, not globals. The
skeleton contains no module-specific code.

## Alternatives considered
- **Separate Git repos wired as submodules/packages.** Gives isolation but adds
  cross-repo plumbing that dwarfs the feature work on a solo project, and makes
  sharing the core awkward. Rejected. The clean in-repo boundary makes extracting
  a module into its own repo easy later if it's ever justified.
- **Everything in one flat codebase, no module boundary.** Fast at first, but the
  branches would entangle and the "all-in-one" would collapse into mud. Rejected.

## Consequences
Branches are developed in isolation and can't break each other (the contract is
the boundary — handbook §4/§6). Adding one is: new folder + one registry line.
All modules share the real trigger core. Storage starts as key-value (Preferences);
a module that outgrows it can adopt SQLite behind the same storage service without
touching other modules.
