// calendarWidgetSnapshot.js — the plaintext snapshot the calendar widget reads.
//
// Same contract as widgetSnapshot.js (the checklist widget): the widget runs
// outside the app and can't decrypt the store, so the app writes it a small
// plaintext view of the calendar. Pure and testable — it only shapes data:
// three faces the widget flips between.
//
//   day    today's timed things, soonest first (time · title · colour)
//   week   this week's seven days (Mon-first): each day's item titles + a count
//   month  the month grid (Mon-first, 42 cells): day number + one busy dot
//
// Colours are the same hues the app uses: a planner task / calendar entry wears
// its area's colour (accentFor), a calendar entry with no area the rose, an
// alarm the brass. Everything is a hex string so the widget just tints a dot.
import { accentFor, addDays, dateKey, isFixed, itemsOnDate, liveItems, monthGrid } from '../modules/planner/model.js';
import { entriesForDay, isTimed } from '../modules/calendar/entries.js';
import { occursOnKey } from '../modules/reminders/model.js';

const ROSE = '#B5657A';
const BRASS = '#E0A458';
const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const entryColor = e => (e.area ? accentFor({ area: e.area, sub: e.sub }) : ROSE);

// Everything on a day as an ordered list of { title, color, t } — timed things
// first (soonest), then untimed. One source for all three faces so the Today
// agenda, the Week titles and the Month count never disagree.
function dayList(items, entries, alarms, d, key) {
  const timed = [];
  const untimed = [];
  for (const e of entriesForDay(entries, key)) {
    const row = { title: e.title || 'Event', color: entryColor(e), t: isTimed(e) ? e.time : null };
    (row.t ? timed : untimed).push(row);
  }
  for (const it of itemsOnDate(items, d).filter(x => !isFixed(x))) {
    const row = { title: it.title || 'Task', color: accentFor(it), t: it.start || null };
    (row.t ? timed : untimed).push(row);
  }
  for (const a of (alarms || []).filter(x => occursOnKey(x, key))) {
    timed.push({ title: a.label || 'Alarm', color: BRASS, t: a.time || '' });
  }
  timed.sort((a, b) => (a.t || '99').localeCompare(b.t || '99'));
  return [...timed, ...untimed];
}

// Today's timed things, soonest first (the agenda face stays time-led).
function dayAgenda(list) {
  return list.filter(r => r.t).map(r => ({ time: r.t, title: r.title, color: r.color }));
}

function weekLabel(mon, sun) {
  const sameMonth = mon.getMonth() === sun.getMonth();
  return `${mon.getDate()}${sameMonth ? '' : ' ' + MON[mon.getMonth()]} – ${sun.getDate()} ${MON[sun.getMonth()]}`;
}

/**
 * The calendar snapshot. `items` = planner.items (tombstones ok — filtered),
 * `entries` = calendarEntries.items, `alarms` = enabled reminders (migrated).
 */
export function buildCalendarSnapshot(items, entries, alarms, now = new Date()) {
  const live = liveItems(items || []);
  const todayK = dateKey(now);

  // month grid (Mon-first, 42 cells) — a count and the leading colour per day.
  const grid = monthGrid(now.getFullYear(), now.getMonth());
  const month = grid.map(cell => {
    const key = dateKey(cell);
    const list = dayList(live, entries, alarms, cell, key);
    return {
      day: cell.getDate(),
      out: cell.getMonth() !== now.getMonth(),
      today: key === todayK,
      count: list.length,
      color: list[0] ? list[0].color : null
    };
  });

  // this week, Monday-first — each day carries its items' titles (with colour)
  // so the face reads as a mini agenda, not a row of anonymous dots.
  const monday = addDays(now, -((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    const key = dateKey(d);
    const list = dayList(live, entries, alarms, d, key);
    return {
      dow: DOWN[d.getDay()],
      day: d.getDate(),
      today: key === todayK,
      count: list.length,
      titles: list.slice(0, 3).map(r => ({ title: r.title, color: r.color }))
    };
  });

  return {
    v: 1,
    today: todayK,
    labels: {
      today: `${DOWN[now.getDay()]} ${now.getDate()} ${MON[now.getMonth()]}`,
      week: weekLabel(monday, addDays(monday, 6)),
      month: `${MONTHS[now.getMonth()]} ${now.getFullYear()}`
    },
    day: dayAgenda(dayList(live, entries, alarms, now, todayK)),
    week,
    month
  };
}
