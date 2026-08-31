// Dashboard.jsx — the home screen. Two things and no more: the day spine (from
// the scheduler's pending triggers plus module timelines) and one tile per
// registered module. It's generic: it iterates MODULES and never names a
// specific one.
//
// The daily checklist used to live here as well. It doesn't any more: the place
// you decide what today holds is the planner, and the home screen is the clock
// above the doors — where you are in the day, and which room to walk into.
import { useEffect, useState } from 'react';
import { MODULES } from '../modules/index.js';
import { Icon } from './Icons.jsx';
import { DaySpine } from './DaySpine.jsx';
import { fmtDay } from '../services/time.js';
import { getConfig, isConfigured } from '../services/sync.js';

// Modules whose timed entries are prompts rather than appointments opt out of
// the spine with `offSpine` (see the contract in modules/index.js). Read once:
// the registry is static for the life of the app.
const OFF_SPINE = new Set(MODULES.filter(m => m.offSpine).map(m => m.id));

export function Dashboard({ ctx, now, upcoming, refreshKey, theme, onToggleTheme, onOpenSettings, alarmState, onFixAlarms }) {
  const [summaries, setSummaries] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [running, setRunning] = useState(null);
  const [flash, setFlash] = useState('');
  const [syncOff, setSyncOff] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out = {};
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
      }
      if (!alive) return;
      setSummaries(out);
      setAlerts(prompts);
      setSyncOff(off);
    })();
    return () => { alive = false; };
  }, [ctx, refreshKey]);

  // What the spine is allowed to show. An opted-out module's rows are dropped
  // here rather than never gathered, so the skeleton still knows nothing about
  // which module it is — only that it asked to stay off the clock.
  const scheduled = upcoming.filter(t => !OFF_SPINE.has(t.source));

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
        <DaySpine now={now} upcoming={scheduled} />
      </section>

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
