// Dashboard.jsx — the home screen. Renders the day spine (from the scheduler's
// pending triggers) and one tile per registered module. It's generic: it iterates
// MODULES and never names a specific one.
import { useEffect, useState } from 'react';
import { MODULES } from '../modules/index.js';
import { Icon } from './Icons.jsx';
import { DaySpine } from './DaySpine.jsx';
import { fmtDay } from '../services/time.js';

export function Dashboard({ ctx, now, upcoming, refreshKey }) {
  const [summaries, setSummaries] = useState({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const out = {};
      for (const m of MODULES) {
        if (m.summary) { try { out[m.id] = await m.summary(ctx); } catch { out[m.id] = []; } }
      }
      if (alive) setSummaries(out);
    })();
    return () => { alive = false; };
  }, [ctx, refreshKey]);

  return (
    <div className="dashboard">
      <header className="app-head">
        <div className="wordmark">Cadence</div>
        <div className="app-date">{fmtDay(now)}</div>
      </header>

      <section className="spine-wrap">
        <div className="eyebrow">Today</div>
        <DaySpine now={now} upcoming={upcoming} />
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
