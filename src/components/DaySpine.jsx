// DaySpine.jsx — the dashboard signature. A vertical thread with "now" at the
// top and each upcoming scheduled trigger as a node below it. It makes the app's
// thesis literal: your time, and what the core will fire next.
import { fmtClock, relative } from '../services/time.js';

export function DaySpine({ now, upcoming }) {
  return (
    <div className="spine">
      <div className="spine-node now">
        <span className="dot" />
        <div className="spine-body">
          <div className="spine-time">{fmtClock(now)}</div>
          <div className="spine-label">now</div>
        </div>
      </div>

      {upcoming.length === 0 ? (
        <div className="spine-node muted">
          <span className="dot hollow" />
          <div className="spine-body">
            <div className="spine-label">The day ahead is clear — nothing scheduled.</div>
          </div>
        </div>
      ) : (
        upcoming.slice(0, 4).map(t => (
          <div className="spine-node" key={t.id}>
            <span className="dot hollow" />
            <div className="spine-body">
              <div className="spine-time">{fmtClock(t.at)} <span className="rel">· {relative(t.at)}</span></div>
              <div className="spine-label">{t.body || t.title}</div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
