// Dashboard.jsx — the home screen. Renders the day spine (from the scheduler's
// pending triggers plus module timelines), the shared daily-checks feed, and one
// tile per registered module. It's generic: it iterates MODULES and never names
// a specific one.
import { useEffect, useState } from 'react';
import { MODULES } from '../modules/index.js';
import { Icon } from './Icons.jsx';
import { DaySpine } from './DaySpine.jsx';
import { ActionSheet } from './ActionSheet.jsx';
import { fmtDay } from '../services/time.js';
import { getConfig, isConfigured } from '../services/sync.js';

export function Dashboard({ ctx, now, upcoming, refreshKey, theme, onToggleTheme, onOpenSettings, alarmState, onFixAlarms }) {
  const [summaries, setSummaries] = useState({});
  const [checks, setChecks] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [running, setRunning] = useState(null);
  const [flash, setFlash] = useState('');
  const [menuFor, setMenuFor] = useState(null);
  const [syncOff, setSyncOff] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out = {};
      const rows = [];
      const prompts = [];
      let off = false;
      try { off = !isConfigured(await getConfig()); } catch { /* leave the warning off */ }
      for (const m of MODULES) {
        if (m.summary) {
          try { out[m.id] = await m.summary(ctx); } catch { out[m.id] = []; }
        }
        if (m.alerts) {
          try {
            const list = await m.alerts(ctx);
            (list || []).forEach(a => prompts.push({ ...a, moduleId: m.id, accent: m.accent }));
          } catch { /* a broken module must not take down the dashboard */ }
        }
        if (m.todayChecks) {
          try {
            const list = await m.todayChecks(ctx);
            (list || []).forEach(c => rows.push({
              ...c, moduleId: m.id, moduleTitle: m.title, accent: m.accent
            }));
          } catch { /* a broken module must not take down the dashboard */ }
        }
      }
      if (!alive) return;
      setSummaries(out);
      setChecks(rows);
      setAlerts(prompts);
      setSyncOff(off);
      setLoaded(true);
    })();
    return () => { alive = false; };
  }, [ctx, refreshKey]);

  // Two feeds, rendered in the same order the planner's Today view uses:
  // fixed dailies first, then whatever was picked for today.
  const GROUPS = [
    { id: 'daily', label: 'Every day' },
    { id: 'plan',  label: 'Today’s plan' }
  ];

  return (
    <div className="dashboard screen-enter">
      <header className="app-head">
        <div className="wordmark">Cadence</div>
        <div className="head-right">
          <span className="app-date">{fmtDay(now)}</span>
          {onToggleTheme && (
            <button
              className="iconbtn theme-btn"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
          )}
          {onOpenSettings && (
            <button className="iconbtn theme-btn" onClick={onOpenSettings}
              aria-label="Settings" title="Settings">
              <Icon name="gear" size={17} />
            </button>
          )}
        </div>
      </header>

      {alerts.map(a => (
        <div className="alert-strip" key={a.moduleId + ':' + a.id} style={{ '--accent': a.accent }}>
          <span>{a.label}</span>
          <button
            className="btn tiny"
            disabled={running === a.id}
            onClick={async () => {
              setRunning(a.id); setFlash('');
              try {
                const res = await a.run(ctx);
                const moved = res?.moved ?? 0;
                const skipped = res?.skipped ?? 0;
                // `skipped` means: from the other method, sent back to Lists —
                // carry-over never drops for capacity any more, it overflows.
                setFlash(moved
                  ? `Moved ${moved} to today${skipped ? ` — ${skipped} from the other method went back to Lists.` : '.'}`
                  : skipped
                    ? `${skipped} from the other method went back to Lists.`
                    : 'Nothing to carry over.');
                ctx.refresh();
              } catch {
                setFlash('That didn’t work.');
              }
              setRunning(null);
            }}
          >{running === a.id ? '…' : a.action}</button>
        </div>
      ))}
      {flash && <p className="statusline dash-flash">{flash}</p>}

      {syncOff && onOpenSettings && (
        <div className="alert-strip">
          <span>This device isn’t syncing — changes here stay here.</span>
          <button className="btn tiny" onClick={onOpenSettings}>Set up</button>
        </div>
      )}

      {alarmState === 'denied' && (
        <div className="alarm-warning">
          <span>
            <strong>Exact alarms are off.</strong> Reminders won’t fire at the right
            time — and any already scheduled have been cleared.
          </span>
          <button className="btn tiny" onClick={onFixAlarms}>Fix</button>
        </div>
      )}

      <section className="spine-wrap">
        <div className="eyebrow">Today</div>
        <DaySpine now={now} upcoming={upcoming} />
      </section>

      {loaded && checks.length === 0 && (
        <section className="checks-wrap">
          <div className="eyebrow">Today’s plan</div>
          <div className="empty-state">
            Nothing on the list today.<br />
            <span className="hint">Open the planner to pick tasks, or let the day stay quiet.</span>
          </div>
        </section>
      )}

      {GROUPS.map(g => {
        const rows = checks.filter(c => (c.group || 'daily') === g.id);
        if (!rows.length) return null;
        const left = rows.filter(c => !c.done).length;
        return (
          <section className="checks-wrap" key={g.id}>
            <div className="eyebrow">
              {g.label}
              <span className="eyebrow-count">{left === 0 ? 'all done' : `${left} left`}</span>
            </div>
            <ul className="list">
              {rows.map(c => (
                <li
                  key={c.moduleId + ':' + c.id}
                  className={'task check' + (c.done ? ' done' : '')}
                  style={{ '--accent': c.accent }}
                >
                  {c.toggle ? (
                    <button
                      className="tick"
                      onClick={async () => { await c.toggle(ctx); ctx.refresh(); }}
                      aria-label={c.done ? 'Mark undone' : 'Mark done'}
                    >{c.done ? '✓' : ''}</button>
                  ) : (
                    <span className={'tick static' + (c.done ? ' on' : '')}>{c.done ? '✓' : ''}</span>
                  )}
                  <button className="task-body" onClick={() => ctx.navigate(c.moduleId)}>
                    <span className="task-title">{c.label}</span>
                    <span className="task-sub">{c.moduleTitle} · tap to open</span>
                  </button>
                  {c.meta && <span className="rank">{c.meta}</span>}
                  {c.actions && c.actions.length > 0 ? (
                    <button className="btn tiny menu-btn" onClick={() => setMenuFor(c)} aria-label="More">⋯</button>
                  ) : (
                    <span className="chev">›</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {menuFor && (
        <ActionSheet
          title={menuFor.label}
          subtitle={menuFor.moduleTitle}
          onClose={() => setMenuFor(null)}
          actions={menuFor.actions.map(a => ({
            ...a,
            run: async () => { await a.run(ctx); ctx.refresh(); }
          }))}
        />
      )}

      <section>
        <div className="eyebrow">Modules</div>
        <div className="tiles">
          {MODULES.map(m => (
            <button
              key={m.id}
              className={'tile' + (m.comingSoon ? ' soon' : '')}
              style={{ '--accent': m.accent }}
              onClick={() => ctx.navigate(m.id)}
            >
              <div className="tile-top">
                <span className="tile-icon"><Icon name={m.glyph} /></span>
                {m.comingSoon && <span className="badge">soon</span>}
              </div>
              <div className="tile-title">{m.title}</div>
              <div className="tile-tagline">{m.tagline}</div>
              <div className="tile-summary">
                {(summaries[m.id] || []).map((line, i) => <span key={i}>{line}</span>)}
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
