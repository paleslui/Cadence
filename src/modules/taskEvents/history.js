// modules/taskEvents/history.js — task-event runs as calendar entries.
//
// Pure. The calendar asks one question of it: which runs belong on which day,
// and as what? A run belongs on
//
//   · every day its SPAN touches, start to end — a three-day run is on all
//     three, and a run still going reaches as far as now;
//   · the day it was ANNOUNCED while it is still ahead, or once skipped (that
//     it came round is history too);
//   · while it WAITS for an answer, its announcement day — and today as well,
//     carried, because what waits is today's business wherever it began.
//
// Each entry says what kind of thing it is (ahead / waiting / running / ended
// / skipped) and, through the run it carries, how it ended — the part of the
// history this feature exists to keep honest: stopped early by hand, ran its
// plan, or ended by hand at a time typed in after an extension.
//
// The month asks about 42 days at once, on every tick of the screen's clock,
// over a history that only grows — so the answer is an index built once per
// (runs, now), each run walked over only the days it touches.
import { dateKey, isLiveRun, statusOf, toMs } from './model.js';

/** How a run ended, in words — one phrase per endReason. */
export const END_WORDS = {
  manual: 'ended early',
  auto: 'ran its plan',
  'extended-manual': 'extended · end set by hand',
  superseded: 'closed when the next began',
  skipped: 'skipped',
  edited: 'times corrected by hand'
};

const startOf = key => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const keyAt = ms => dateKey(new Date(ms));

/**
 * Every run on every day from `firstKey` to `lastKey` (local days), as a Map
 * of day key → entries in the order the day happened:
 *
 *   { run, kind: 'ahead'|'waiting'|'running'|'ended'|'skipped',
 *     from, to,            // the part of its span on that day (ms)
 *     continues,           // it began before that day
 *     goesOn,              // it ends after that day (or hasn't ended)
 *     carried }            // a waiting announcement from an earlier day, shown today
 */
export function runsIndex(runs, firstKey, lastKey, now = new Date()) {
  const lo = startOf(firstKey).getTime();
  const hiDay = startOf(lastKey);
  const hi = new Date(hiDay.getFullYear(), hiDay.getMonth(), hiDay.getDate() + 1).getTime();
  const n = toMs(now);
  const today = keyAt(n);
  const map = new Map();
  const push = (key, entry) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(entry);
  };

  for (const r of runs || []) {
    if (!isLiveRun(r)) continue;
    if (!r.startedAt) {
      const at = toMs(r.announcedAt);
      const kind = r.endReason === 'skipped' ? 'skipped' : at <= n ? 'waiting' : 'ahead';
      const entry = { run: r, kind, from: at, to: at, continues: false, goesOn: false, carried: false };
      if (at >= lo && at < hi) push(keyAt(at), entry);
      const todayStart = startOf(today).getTime();
      if (kind === 'waiting' && at < todayStart && todayStart >= lo && todayStart < hi) {
        push(today, { ...entry, from: todayStart, carried: true });
      }
      continue;
    }
    const status = statusOf(r, now);
    const s = toMs(r.startedAt);
    // its end: written down, or past its plan (statusOf's reading), or — still
    // going — now
    const e = r.endedAt ? toMs(r.endedAt)
      : status === 'ended' && r.plannedEnd ? toMs(r.plannedEnd)
        : Math.max(n, s);
    if (s >= hi || e < lo) continue;
    // walk the local days it touches, inside the range asked about
    const first = new Date(Math.max(s, lo));
    let day = new Date(first.getFullYear(), first.getMonth(), first.getDate());
    while (day.getTime() < hi) {
      const dayStart = day.getTime();
      const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
      if (dayStart > e || (e === dayStart && s < dayStart)) break;   // ended at midnight: the day before's
      push(keyAt(dayStart), {
        run: r,
        kind: status === 'running' ? 'running' : 'ended',
        from: Math.max(s, dayStart),
        to: Math.min(e, next),
        continues: s < dayStart,
        goesOn: status === 'running' || e > next,
        carried: false
      });
      day = new Date(next);
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.from - b.from || (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0));
  }
  return map;
}

/** The runs on one local day — runsIndex for a single day. */
export function runsOnDay(runs, key, now = new Date()) {
  return runsIndex(runs, key, key, now).get(key) || [];
}

/** For each of `keys`, how many runs touch that day. */
export function runCounts(runs, keys, now = new Date()) {
  if (!keys.length) return {};
  const sorted = [...keys].sort();
  const index = runsIndex(runs, sorted[0], sorted[sorted.length - 1], now);
  return Object.fromEntries(keys.map(k => [k, (index.get(k) || []).length]));
}
