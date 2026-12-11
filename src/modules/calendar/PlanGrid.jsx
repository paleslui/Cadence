// modules/calendar/PlanGrid.jsx — the Plan tab: a 1–7 day grid for blocking
// out time fast. Everything it drops or moves is a calendar entry (entryStore),
// so a block IS an entry — it inherits the day spine, sync and the whole alarm
// stack. This view only authors them (ADR-011, phase 1):
//
//   · a PALETTE of areas (and their sub-lists) — tap one to arm it;
//   · tap an empty slot to drop a one-hour block of the armed area there;
//   · drag a block to move it (across days too);
//   · tap a block to open it in the calendar's own editor (area, reminder,
//     full-screen alarm, remind-at-end — all of it).
//
// Fixed appointments are just entries with no area (rose); blocks flow around
// them. Presentational: it never touches storage, only calls the writers it's
// handed, so the whole surface renders and checks without a device.
import { useMemo, useRef, useState } from 'react';
import { AREAS, accentFor, addDays, areaOf, dateKey, fromKey, subLabel } from '../planner/model.js';
import { isTimed } from './entries.js';

const DAY_START = 6 * 60, DAY_END = 23 * 60;   // visible window 06:00–23:00
const SNAP = 15, PXMIN = 0.7, DEFAULT_MIN = 60;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toMin(hhmm) { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? +m[1] * 60 + +m[2] : null; }
function fmt(min) { const h = Math.floor(min / 60), m = min % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
function snap(m) { return Math.round(m / SNAP) * SNAP; }

// the palette: each area, then its sub-lists, as droppable blocks
const PALETTE = [];
AREAS.forEach(a => {
  PALETTE.push({ area: a.id, sub: null, label: a.label, color: a.accent });
  (a.subs || []).forEach(s => PALETTE.push({ area: a.id, sub: s.id, label: s.label, color: s.accent || a.accent }));
});

export function PlanGrid({ entries = [], todayKey = dateKey(), onCreate, onMove, onOpen, busy = false }) {
  const base = useMemo(() => fromKey(todayKey), [todayKey]);
  const [view, setView] = useState(5);
  const [winStart, setWinStart] = useState(0);
  const [sel, setSel] = useState(null);          // palette index, or null
  const [drag, setDrag] = useState(null);        // { id, key, start } while dragging
  const movedRef = useRef(false);

  const keyOf = i => dateKey(addDays(base, winStart + i));
  const cols = Array.from({ length: view }, (_, i) => keyOf(i));

  const timed = useMemo(() => (entries || []).filter(isTimed), [entries]);
  const blocksOn = key => timed.filter(e => e.date === key);

  function durOf(e) { const s = toMin(e.time), en = toMin(e.endTime); return (en != null && en > s) ? en - s : DEFAULT_MIN; }
  function colorOf(e) { return e.area ? accentFor(e) : 'var(--accent)'; }

  // push a new block past anything it would overlap that day
  function resolve(key, start, min, ignoreId) {
    const occ = blocksOn(key).filter(e => e.id !== ignoreId).map(e => { const s = toMin(e.time); return [s, s + durOf(e)]; });
    let s = start, guard = 0;
    while (guard++ < 40) { const hit = occ.find(r => s < r[1] && (s + min) > r[0]); if (!hit) break; s = hit[1]; }
    if (s + min > DAY_END) s = Math.max(DAY_START, DAY_END - min);
    return snap(Math.max(DAY_START, s));
  }

  function placeAt(key, clientY, bodyEl) {
    if (sel == null || !onCreate) return;
    const rect = bodyEl.getBoundingClientRect();
    const raw = DAY_START + (clientY - rect.top) / PXMIN - DEFAULT_MIN / 2;
    const start = resolve(key, snap(raw), DEFAULT_MIN, null);
    const p = PALETTE[sel];
    onCreate({ kind: 'event', date: key, time: fmt(start), endTime: fmt(start + DEFAULT_MIN), title: p.label, area: p.area, sub: p.sub });
  }

  // ---- drag ----
  function onBlockDown(e, entry) {
    if (busy) return;
    e.preventDefault();
    const min = durOf(entry);
    const rect = e.currentTarget.getBoundingClientRect();
    const grabY = e.clientY - rect.top;
    const downX = e.clientX, downY = e.clientY;
    movedRef.current = false;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* fine */ }

    const move = ev => {
      if (!movedRef.current && Math.abs(ev.clientX - downX) < 4 && Math.abs(ev.clientY - downY) < 4) return;
      movedRef.current = true;
      let key = entry.date;
      document.querySelectorAll('.plan-col').forEach(c => {
        const r = c.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX < r.right) key = c.dataset.key;
      });
      const body = document.querySelector('.plan-col[data-key="' + key + '"] .plan-colbody');
      const r = (body || e.currentTarget.parentNode).getBoundingClientRect();
      let start = snap(DAY_START + (ev.clientY - r.top - grabY) / PXMIN);
      start = Math.max(DAY_START, Math.min(DAY_END - min, start));
      setDrag({ id: entry.id, key, start });
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      setDrag(d => {
        if (movedRef.current && d && onMove) {
          const start = resolve(d.key, d.start, min, entry.id);
          onMove(entry.id, { date: d.key, time: fmt(start), endTime: fmt(start + min) });
        } else if (!movedRef.current && onOpen) {
          onOpen(entry.id);
        }
        return null;
      });
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }

  // ---- render ----
  const hours = [];
  for (let h = DAY_START / 60; h < DAY_END / 60; h++) hours.push(h);
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  function rangeLabel() {
    const a = fromKey(cols[0]), b = fromKey(cols[cols.length - 1]);
    const left = a.getDate() + (a.getMonth() !== b.getMonth() ? ' ' + MON[a.getMonth()] : '');
    const right = b.getDate() + ' ' + MON[b.getMonth()];
    return view === 1 ? `${DOW[a.getDay()]} ${right}` : `${left} – ${right}`;
  }

  return (
    <div className="plan">
      <div className="plan-controls">
        <div className="plan-step" role="group" aria-label="Days shown">
          <button className="iconbtn sm" onClick={() => setView(v => Math.max(1, v - 1))} aria-label="Fewer days">−</button>
          <span className="plan-stepval">{view} {view === 1 ? 'day' : 'days'}</span>
          <button className="iconbtn sm" onClick={() => setView(v => Math.min(7, v + 1))} aria-label="More days">+</button>
        </div>
        <div className="plan-nav">
          <button className="iconbtn sm" onClick={() => setWinStart(w => w - view)} aria-label="Earlier">‹</button>
          <span className="plan-range">{rangeLabel()}</span>
          <button className="iconbtn sm" onClick={() => setWinStart(w => w + view)} aria-label="Later">›</button>
        </div>
        <button className="btn tiny" onClick={() => setWinStart(0)}>Today</button>
      </div>

      <div className="plan-palette">
        {PALETTE.map((p, i) => (
          <button key={i} type="button" className={'plan-chip' + (sel === i ? ' on' : '')}
            style={{ '--c': p.color }} aria-pressed={sel === i}
            onClick={() => setSel(sel === i ? null : i)}>
            <span className="plan-chip-dot" />{p.label}
          </button>
        ))}
      </div>

      <p className="hint plan-tip">
        {sel == null
          ? 'Pick a block above, then tap a slot to drop a 1-hour block. Drag to move, tap to open its settings.'
          : <>Dropping <b>{PALETTE[sel].label}</b> — tap a slot. Tap the block again to deselect.</>}
      </p>

      <div className="plan-scroller">
        <div className="plan-grid" style={{ '--cols': `repeat(${view}, ${view <= 3 ? '1fr' : 'minmax(118px,1fr)'})`, '--minw': (50 + view * 118) + 'px', '--pxmin': PXMIN }}>
          <div className="plan-corner" />
          {cols.map(key => {
            const d = fromKey(key), wd = d.getDay();
            return (
              <div key={key} className={'plan-dayhead' + (key === todayKey ? ' today' : '') + (wd === 0 || wd === 6 ? ' weekend' : '')}>
                <div className="plan-dow">{DOW[wd]}</div>
                <div className="plan-dt">{d.getDate()} {MON[d.getMonth()]}</div>
              </div>
            );
          })}

          <div className="plan-gutter">
            {hours.map(h => <div key={h} className="plan-tl"><span>{fmt(h * 60)}</span></div>)}
          </div>

          {cols.map(key => {
            const d = fromKey(key), wd = d.getDay();
            return (
              <div key={key} className={'plan-col' + (wd === 0 || wd === 6 ? ' weekend' : '')} data-key={key}
                onClick={e => { if (!e.target.closest('.plan-block')) placeAt(key, e.clientY, e.currentTarget.querySelector('.plan-colbody')); }}>
                {hours.map(h => <div key={h} className="plan-hour" />)}
                <div className="plan-colbody">
                  {blocksOn(key).map(e => {
                    const dragging = drag && drag.id === e.id;
                    const start = dragging ? drag.start : toMin(e.time);
                    const onDay = dragging ? drag.key : e.date;
                    if (onDay !== key) return null;
                    const min = durOf(e);
                    const label = e.area ? (subLabel(e.area, e.sub) || areaOf(e.area).label) : null;
                    return (
                      <div key={e.id} className={'plan-block' + (dragging ? ' dragging' : '') + (e.area ? '' : ' rose')}
                        style={{ top: (start - DAY_START) * PXMIN, height: Math.max(18, min * PXMIN - 3), '--c': colorOf(e) }}
                        onPointerDown={ev => onBlockDown(ev, e)}>
                        <div className="plan-bt">{fmt(start)}–{fmt(start + min)}</div>
                        <div className="plan-bn">{e.title || label || 'Block'}</div>
                        {(e.fullscreen || Number.isInteger(e.reminderMinutes)) && <span className="plan-bmark" style={{ background: e.fullscreen ? 'var(--brass)' : 'currentColor' }} />}
                      </div>
                    );
                  })}
                  {key === todayKey && nowMin > DAY_START && nowMin < DAY_END && (
                    <div className="plan-now" style={{ top: (nowMin - DAY_START) * PXMIN }} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
