// calendarWidgetSnapshot.js — the plaintext snapshot the calendar widget reads.
//
// Same contract as widgetSnapshot.js (the checklist widget): the widget runs
// outside the app and can't decrypt the store, so the app writes it a small
// plaintext view of the calendar. Pure and testable — it only shapes data:
// three faces the widget flips between.
//
//   day    today's timed things, soonest first (time · title · colour)
//   week   this week's seven days (Mon-first): a count and a few colours each
//   month  the month grid (Mon-first, 42 cells): day number + one dot
//
// Colours are the same hues the app uses: a planner task / calendar entry wears
// its area's colour (accentFor), a calendar entry with no area the rose, an
// alarm the brass. Everything is a hex string so the widget just tints a dot.
import { accentFor, addDays, dateKey, isFixed, itemsOnDate, liveItems, monthGrid } from '../modules/planner/model.js';
import { entriesForDay, isTimed, startAt } from '../modules/calendar/entries.js';
import { occursOnKey } from '../modules/reminders/model.js';

const ROSE = '#B5657A';
const BRASS = '#E0A458';
const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const entryColor = e => (e.area ? accentFor({ area: e.area, sub: e.sub }) : ROSE);

// Everything a day holds, as colours (entries, then tasks, then alarms) and a count.
function dayColors(items, entries, alarms, d, key) {
  const ents = entriesForDay(entries, key);
  const tasks = itemsOnDate(items, d).filter(it => !isFixed(it));
  const als = (alarms || []).filter(a => occursOnKey(a, key));
  const colors = [
    ...ents.map(entryColor),
    ...tasks.map(accentFor),
    ...als.map(() => BRASS)
  ];
  return { count: ents.length + tasks.length + als.length, colors };
}

// Today's timed things, soonest first.
function dayAgenda(items, entries, alarms, d, key) {
  const rows = [];
  for (const e of entriesForDay(entries, key)) {
    if (isTimed(e)) rows.push({ t: e.time, title: e.title || 'Event', color: entryColor(e) });
  }
  for (const it of itemsOnDate(items, d).filter(x => !isFixed(x))) {
    if (it.start) rows.push({ t: it.start, title: it.title || 'Task', color: accentFor(it) });
  }
  for (const a of (alarms || []).filter(x => occursOnKey(x, key))) {
    rows.push({ t: a.time || '', title: a.label || 'Alarm', color: BRASS });
  }
  return rows.sort((a, b) => (a.t || '99').localeCompare(b.t || '99')).map(r => ({ time: r.t, title: r.title, color: r.color }));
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

  // month grid (Mon-first, 42 cells)
  const grid = monthGrid(now.getFullYear(), now.getMonth());
  const month = grid.map(cell => {
    const key = dateKey(cell);
    const c = dayColors(live, entries, alarms, cell, key);
    return {
      day: cell.getDate(),
      out: cell.getMonth() !== now.getMonth(),
      today: key === todayK,
      count: c.count,
      color: c.colors[0] || null
    };
  });

  // this week, Monday-first
  const monday = addDays(now, -((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    const key = dateKey(d);
    const c = dayColors(live, entries, alarms, d, key);
    return { dow: DOWN[d.getDay()], day: d.getDate(), today: key === todayK, count: c.count, colors: c.colors.slice(0, 4) };
  });

  return {
    v: 1,
    today: todayK,
    labels: {
      today: `${DOWN[now.getDay()]} ${now.getDate()} ${MON[now.getMonth()]}`,
      week: weekLabel(monday, addDays(monday, 6)),
      month: `${MONTHS[now.getMonth()]} ${now.getFullYear()}`
    },
    day: dayAgenda(live, entries, alarms, now, todayK),
    week,
    month
  };
}
