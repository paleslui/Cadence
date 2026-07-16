# ADR-005: Native shell via Capacitor; LocalNotifications as the trigger core
Date: 2026-07-09   Status: accepted

## Context
The predecessor web PWA's daily notification worked once, then stopped — exactly
the best-effort background-wake-up failure predicted for a hardened Chromium
(GrapheneOS/Vanadium). An app whose spine is "remind me at a time" cannot depend
on that. Reliable, exact-time triggers that survive the app being closed are a
hard requirement.

## Decision
Wrap the web app in a native Android shell with Capacitor and schedule reminders
through `@capacitor/local-notifications`, using `allowWhileIdle` so triggers fire
through Android Doze. The scheduler is a single service; every module schedules
through it. Persistence uses `@capacitor/preferences`. Both plugins keep a web
fallback, so browser dev still runs.

## Alternatives considered
- **Stay a web PWA.** Already proven unreliable on the target device. Rejected.
- **Web Push + a backend cron.** Needs a server and routes through Google FCM —
  more infrastructure and worse privacy on a de-Googled phone. Rejected.
- **Full native (Kotlin) app.** Maximal control, but discards the working web
  codebase and the module model, and is far more to maintain solo. Rejected.

## Consequences
Exact-time, offline, server-less notifications — the core is now trustworthy.
Cost: an Android build toolchain (Android Studio) and a sideloaded APK, rebuilt
via `npm run build && npx cap sync` after web changes. iOS is available later from
the same codebase if ever wanted.
