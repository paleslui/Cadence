// App.jsx — the skeleton root. Owns navigation, the live clock, the pending-
// trigger feed, and builds the ModuleContext that every module receives.
import { useEffect, useMemo, useState, useCallback } from 'react';
import { storage } from './services/storage.js';
import { scheduler } from './services/scheduler.js';
import { getModule } from './modules/index.js';
import { Dashboard } from './components/Dashboard.jsx';
import { Icon } from './components/Icons.jsx';

export default function App() {
  const [active, setActive] = useState(null);     // module id or null (dashboard)
  const [now, setNow] = useState(new Date());
  const [upcoming, setUpcoming] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);

  const navigate = useCallback((id) => setActive(id), []);
  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

  // Shared spine handed to every module — dependency injection, not globals.
  const ctx = useMemo(() => ({ storage, scheduler, navigate, refresh }), [navigate, refresh]);

  // Live clock.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 20);
    return () => clearInterval(t);
  }, []);

  // Pull what the OS has queued, so the day spine reflects reality.
  useEffect(() => {
    let alive = true;
    scheduler.pending().then(list => { if (alive) setUpcoming(list); }).catch(() => {});
    return () => { alive = false; };
  }, [refreshKey, now]);

  const mod = active ? getModule(active) : null;

  return (
    <div className="app">
      {mod ? (
        <>
          <header className="mod-head" style={{ '--accent': mod.accent }}>
            <button className="iconbtn" onClick={() => setActive(null)} aria-label="Back">
              <Icon name="back" />
            </button>
            <h1 className="mod-title">{mod.title}</h1>
          </header>
          <main className="mod-main">
            {mod.Screen ? <mod.Screen ctx={ctx} /> : <p className="empty">This module has no screen yet.</p>}
          </main>
        </>
      ) : (
        <Dashboard ctx={ctx} now={now} upcoming={upcoming} refreshKey={refreshKey} />
      )}
    </div>
  );
}
