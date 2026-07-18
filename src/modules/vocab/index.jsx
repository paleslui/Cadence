// modules/vocab/index.jsx — Lexicon placeholder, but with a REAL daily check so
// the planner ↔ module link works end to end today. The full word app gets ported
// in here next increment; the dailyChecks contract below won't change.
import { useEffect, useState } from 'react';

const KEY = 'vocab.learned'; // { 'YYYY-MM-DD': true }

function todayKey() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function Screen({ ctx }) {
  const [done, setDone] = useState(false);
  const key = todayKey();

  useEffect(() => {
    ctx.storage.get(KEY, {}).then(m => setDone(!!(m || {})[key]));
  }, [ctx, key]);

  async function mark() {
    const map = (await ctx.storage.get(KEY, {})) || {};
    if (map[key]) delete map[key]; else map[key] = true;
    await ctx.storage.set(KEY, map);
    setDone(!!map[key]);
    ctx.refresh();
  }

  return (
    <div className="module">
      <p className="module-lede">
        The four-language word app will live here — reusing the shared scheduler for
        its daily word, so notifications are finally reliable.
      </p>
      <div className="card">
        <p className="hint">
          Coming next: port the word bank, add spaced repetition, wire the daily
          trigger into the core. The daily check below already appears in Planner → Today.
        </p>
        <div className="row-btns" style={{ marginTop: 14 }}>
          <button className="btn primary" onClick={mark}>
            {done ? 'Learned today ✓' : 'Mark today’s words learned'}
          </button>
        </div>
      </div>
    </div>
  );
}

async function todayChecks(ctx) {
  const map = (await ctx.storage.get(KEY, {})) || {};
  return [{ id: 'vocab-daily', label: 'Learn today’s four words', done: !!map[todayKey()], group: 'daily' }];
}

async function summary(ctx) {
  const map = (await ctx.storage.get(KEY, {})) || {};
  return [map[todayKey()] ? 'Done today' : 'Not done today'];
}

export default {
  id: 'vocab',
  title: 'Lexicon',
  tagline: 'Four advanced words a day, four languages',
  accent: '#5B84B1',
  glyph: 'book',
  comingSoon: true,
  summary,
  todayChecks,
  Screen
};
