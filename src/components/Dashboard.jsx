// Dashboard.jsx — the home screen: the day spine (from the scheduler's pending
// triggers plus module timelines), the glances modules offer (a small live
// panel each — see `Glance` in the contract), and one tile per registered
// module. It's generic: it iterates MODULES and never names a specific one.
//
// The daily checklist used to live here as well. It doesn't any more: the place
// you decide what today holds is the planner, and the home screen is the clock
// above the doors — where you are in the day, and which room to walk into.
import { Component, useEffect, useState } from 'react';
import { MODULES } from '../modules/index.js';
import { Icon } from './Icons.jsx';
import { DaySpine } from './DaySpine.jsx';
import { fmtDay } from '../services/time.js';
import { getConfig, isConfigured } from '../services/sync.js';

// Modules whose timed entries are prompts rather than appointments opt out of
// the spine with `offSpine` (see the contract in modules/index.js). Read once:
// the registry is static for the life of the app.
const OFF_SPINE = new Set(MODULES.filter(m => m.offSpine).map(m => m.id));
const GLANCES = MODULES.filter(m => m.Glance);

// A Glance is a module's own code running inside the home screen. If it throws
// while rendering, it disappears rather than taking the dashboard with it —
// the same promise the hooks get from their try/catch below.
class Contained extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

// One prompt and its one button. Its own component so the strip can be
// rendered — and checked — without the dashboard's data loading around it.
export function AlertStrip({ alert, busy, onRun }) {
  return (
    <div className="alert-strip" style={{ '--accent': alert.accent }}>
      <span>{alert.label}</span>
      <button className="btn tiny" disabled={busy} onClick={onRun}>
        {busy ? '…' : alert.action}
      </button>
    </div>
  );
}

export function Dashboard({ ctx, now, upcoming, refreshKey, theme, onToggleTheme, onOpenSettings, alarmState, onFixAlarms }) {
  const [summaries, setSummaries] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [running, setRunning] = useState(null);
  const [flash, setFlash] = useState('');
  const [syncOff, setSyncOff] = useState(false);
  // The clock, by the minute. Some prompts become due without anything being
  // written — an announcement whose time has come — so the hooks are asked
  // again as the minutes pass, not only when data changes. (refresh() would
  // also queue a sync; this doesn't.)
  const minute = Math.floor(now.getTime() / 60000);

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
  }, [ctx, refreshKey, minute]);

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
        <AlertStrip
          key={a.moduleId + ':' + a.id}
          alert={a}
          busy={running === a.id}
          onRun={async () => {
            setRunning(a.id); setFlash('');
            try {
              const res = await a.run(ctx);
              if (typeof res?.message === 'string') {
                // A module that says what happened, in its own words.
                setFlash(res.message);
              } else {
                const moved = res?.moved ?? 0;
                const skipped = res?.skipped ?? 0;
                // `skipped` means: from the other method, sent back to Lists —
                // carry-over never drops for capacity any more, it overflows.
                setFlash(moved
                  ? `Moved ${moved} to today${skipped ? ` — ${skipped} from the other method went back to Lists.` : '.'}`
                  : skipped
                    ? `${skipped} from the other method went back to Lists.`
                    : 'Nothing to carry over.');
              }
              ctx.refresh();
            } catch {
              setFlash('That didn’t work.');
            }
            setRunning(null);
          }}
        />
      ))}
      {/* always there, so what an alert's button did is announced as it
          lands — a live region that appears with its text is not reliably read */}
      <p className="statusline dash-flash" role="status">{flash}</p>

      {syncOff && onOpenSettings && (
        <div className="alert-strip quiet">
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

      {GLANCES.map(m => (
        <Contained key={m.id}>
          <m.Glance ctx={ctx} now={now} refreshKey={refreshKey} />
        </Contained>
      ))}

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
