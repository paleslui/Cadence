// modules/reminders/index.jsx — the seed module, and the app's walking skeleton:
// it exercises the whole native pipeline (permission → schedule → OS fires it).
import { useEffect, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { fmtClock, fmtDay, relative, toLocalInput } from '../../services/time.js';

const KEY = 'reminders.items';

async function load(ctx) { return (await ctx.storage.get(KEY, [])) || []; }
async function save(ctx, items) { await ctx.storage.set(KEY, items); }

function Screen({ ctx }) {
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000); d.setSeconds(0, 0);
    return toLocalInput(d);
  });
  const [perm, setPerm] = useState('prompt');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function refresh() {
    setItems((await load(ctx)).filter(r => new Date(r.at) > new Date())
      .sort((a, b) => new Date(a.at) - new Date(b.at)));
    setPerm(await ctx.scheduler.permission());
  }
  useEffect(() => { refresh(); /* eslint-disable-next-line */ }, []);

  async function ensurePermission() {
    if ((await ctx.scheduler.permission()) === 'granted') return true;
    const ok = await ctx.scheduler.requestPermission();
    setPerm(ok ? 'granted' : 'denied');
    if (!ok) setMsg('Notifications are blocked. Enable them in Settings → Apps → Cadence.');
    return ok;
  }

  async function add(atDate, label) {
    try {
      if (!(await ensurePermission())) return;
      const id = makeId('reminders');
      const reminder = { id, title: label || title || 'Reminder', at: atDate.toISOString() };
      await ctx.scheduler.schedule({ id, title: 'Cadence', body: reminder.title, at: atDate, extra: { module: 'reminders' } });
      const next = [...(await load(ctx)), reminder];
      await save(ctx, next);
      setTitle('');
      setErr('');
    setMsg(`Set ${label ? '' : '“' + reminder.title + '” '}for ${fmtClock(atDate)}.`);
      await refresh();
      ctx.refresh();
    } catch (e) {
      // Never fail silently: a dead-looking button is the worst outcome.
      setMsg('');
      setErr('Could not schedule that: ' + (e?.message || 'unknown error'));
    }
  }

  async function onAdd() {
    const d = new Date(when);
    if (isNaN(d) || d <= new Date()) { setErr('Pick a time in the future.'); return; }
    await add(d);
  }

  async function onTest() {
    await add(new Date(Date.now() + 60 * 1000), 'Test reminder (1 min)');
  }

  async function remove(r) {
    setErr('');
    await ctx.scheduler.cancel(r.id);
    await save(ctx, (await load(ctx)).filter(x => x.id !== r.id));
    await refresh();
    ctx.refresh();
  }

  return (
    <div className="module">
      <p className="module-lede">Reminders that fire like an alarm — at the exact minute, even if the app is closed.</p>

      <div className="card">
        <label className="field">
          <span>What</span>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Call the landlord" />
        </label>
        <label className="field">
          <span>When</span>
          <input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} />
        </label>
        <div className="row-btns">
          <button className="btn primary" onClick={onAdd}>Set reminder</button>
          <button className="btn ghost" onClick={onTest}>Test in 1 min</button>
        </div>
        {msg && <p className="statusline">{msg}</p>}
        {err && <p className="hint warn">{err}</p>}
        {perm === 'denied' && <p className="hint warn">Notifications are currently blocked for Cadence.</p>}
      </div>

      <h3 className="section-h">Upcoming</h3>
      {items.length === 0 && <p className="empty">Nothing scheduled. Set one above.</p>}
      <ul className="list">
        {items.map(r => (
          <li key={r.id} className="list-item">
            <div>
              <div className="li-title">{r.title}</div>
              <div className="li-sub">{fmtDay(new Date(r.at))} · {fmtClock(new Date(r.at))} · {relative(new Date(r.at))}</div>
            </div>
            <button className="btn tiny" onClick={() => remove(r)}>Cancel</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function summary(ctx) {
  const items = (await load(ctx)).filter(r => new Date(r.at) > new Date());
  if (!items.length) return ['Nothing scheduled'];
  const next = items.sort((a, b) => new Date(a.at) - new Date(b.at))[0];
  return [`${items.length} upcoming`, `next ${relative(new Date(next.at))}`];
}

export default {
  id: 'reminders',
  title: 'Reminders',
  tagline: 'Alarms for anything, at an exact time',
  accent: '#E0A458',
  glyph: 'bell',
  summary,
  Screen
};
