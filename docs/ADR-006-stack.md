# ADR-006: Vite + React (JavaScript) for the app layer
Date: 2026-07-09   Status: accepted

## Context
The skeleton needs navigation, a reactive dashboard, and a clean per-module
component boundary. Capacitor already requires Node/npm (its plugins are npm
packages), so a bundler is in play regardless.

## Decision
Vite + React, in plain JavaScript/JSX. The module contract is documented via
JSDoc typedefs. `base: './'` in Vite config so assets resolve inside the native
file:// webview. A tiny state-based navigation (dashboard ↔ module screen) instead
of a router dependency.

## Alternatives considered
- **Vanilla JS, no build.** What the vocab PWA used; fine for one screen, but a
  multi-module app with a reactive dashboard and shared state gets unwieldy.
  Rejected — and Capacitor pulls in npm anyway, so "no build" was illusory.
- **TypeScript.** A typed `AppModule` interface is attractive, but adds a compile
  layer and friction for a solo project. Deferred; JSDoc captures the contract for
  now and TS remains an easy, reversible upgrade.
- **react-router / larger deps.** Unnecessary for two view states. Kept deps lean.

## Consequences
Familiar, well-documented, low-friction. Small dependency surface. If the module
contract ever needs enforcement, adopting TypeScript is incremental.
