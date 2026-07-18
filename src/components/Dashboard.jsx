// Dashboard.jsx — the home screen. Renders the day spine (from the scheduler's
// pending triggers plus module timelines), the shared daily-checks feed, and one
// tile per registered module. It's generic: it iterates MODULES and never names
// a specific one.
import { useEffect, useState } from 'react';
import { MODULES } from '../modules/index.js';
import { Icon } from './Icons.jsx';
import { DaySpine } from './DaySpine.jsx';
import { fmtDay } from '../services/time.js';

export function Dashboard({ ctx, now, upcoming, refreshKey, theme, onToggleTheme, onOpenSettings, alarmState, onFixAlarms }) {
  const [summaries, setSummaries] = useState({});
  const [checks, setChecks] = useState([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out = {};
      const rows = [];
      for (const m of MODULES) {
        if (m.summary) {
          try { out[m.id] = await m.summary(ctx); } catch { out[m.id] = []; }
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
    <div className="dashboard">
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
                  <span className={'tick static' + (c.done ? ' on' : '')}>{c.done ? '✓' : ''}</span>
                  <button className="task-body" onClick={() => ctx.navigate(c.moduleId)}>
                    <span className="task-title">{c.label}</span>
                    <span className="task-sub">{c.moduleTitle} · tap to open</span>
                  </button>
                  {c.meta && <span className="rank">{c.meta}</span>}
                  <span className="chev">›</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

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
