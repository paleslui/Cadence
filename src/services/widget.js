// widget.js — pushes the plaintext today-plan snapshot to the Android
// home-screen widget. The builder (what goes in it) is pure and lives in
// widgetSnapshot.js; this file owns the when and the how.
//
// Bridge choice: a ~60-line custom Capacitor plugin in the native project
// (WidgetBridgePlugin.java) rather than a third-party one. Both suggested
// bridges were evaluated and neither cleanly fits a Capacitor 6 app:
// capacitor-widget-bridge (kisimedia; the @kisimedia-scoped name 404s) only
// ships releases for Capacitor >= 7 and hardcodes a Java 21 toolchain where
// this project builds on 17, and alesmraz/capacitor-native-widgets is not an
// npm package at all — a Capacitor-3-era Kotlin example repo with the widget
// class hardcoded, meant to be copied by hand. The whole job is two methods
// (putString + an update broadcast), and this native project is plain Java —
// so the lightest option is those two methods in-repo, with nothing new to
// trust or track on a hardened phone.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { storage } from './storage.js';
import { dateKey } from '../modules/planner/model.js';
import { buildWidgetSnapshot } from './widgetSnapshot.js';

const WidgetBridge = registerPlugin('WidgetBridge');

// Rebuild today's snapshot from storage and hand it to the widget. Called on
// app start, on foreground, after every edit and after every sync that changed
// data (see App.jsx) — cheap enough to run unconditionally at all of them.
// On the web build this is a no-op: there is no widget, and no native bridge.
export async function updateWidget() {
  if (Capacitor.getPlatform() !== 'android') return;
  const [items, settings] = await Promise.all([
    storage.get('planner.items', []),
    storage.get('planner.settings', {})
  ]);
  const snapshot = buildWidgetSnapshot(items || [], settings || {}, dateKey());
  await WidgetBridge.setItem({ key: 'today', value: JSON.stringify(snapshot) });
  await WidgetBridge.reloadWidget();
}
