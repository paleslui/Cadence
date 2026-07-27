import { useMemo, useState } from 'react';
import { ACCENTS, LABELS, mastery, statFor } from './deck.js';
import { LEVEL_FILTERS, filterByLevel, levelOf, levelSign, levelTone } from './levels.js';

// The whole bank, searchable. Search covers the headword, the definition and
// every translation, so looking up "wistful" finds the German word you half
// remember from the English side.
//
// Every row carries its level on the right. That number is the same one the
// Arcade acts on, so this view is where you find out what it's been doing —
// filter to Struggling and you're looking at exactly the words the picker has
// been putting in front of you.
export function Browse({ deck, stats }) {
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('all');
  const [open, setOpen] = useState(null);

  const atLevel = useMemo(() => filterByLevel(deck, stats, level), [deck, stats, level]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return atLevel;
    return atLevel.filter(e =>
      e.w.toLowerCase().includes(needle) ||
      (e.def || '').toLowerCase().includes(needle) ||
      Object.values(e.tr || {}).some(v => String(v).toLowerCase().includes(needle))
    );
  }, [atLevel, q]);

  return (
    <div className="browse">
      <input
        className="search"
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="Search words, meanings, translations…"
        autoCapitalize="off"
      />

      <div className="chips filter-chips">
        {LEVEL_FILTERS.map(f => {
          const n = f.id === 'all' ? deck.length : filterByLevel(deck, stats, f.id).length;
          return (
            <button
              key={f.id}
              className={'chip' + (level === f.id ? ' on' : '')}
              disabled={n === 0 && level !== f.id}
              onClick={() => setLevel(f.id)}
            >{f.label}<span className="chip-count">{n}</span></button>
          );
        })}
      </div>

      <p className="hint">{rows.length} of {deck.length}</p>

      {rows.length === 0 && (
        <p className="empty">
          {q.trim() ? 'Nothing matches that.' : 'No words at this level yet.'}
        </p>
      )}

      <ul className="browse-list">
        {rows.map(e => {
          const key = `${e.lang}:${e.w}`;
          const m = mastery(stats, e);
          const s = statFor(stats, e);
          const n = levelOf(stats, e);
          const isOpen = open === key;
          return (
            <li key={key} className="browse-item" style={{ '--accent': ACCENTS[e.lang] }}>
              <button className="browse-head" onClick={() => setOpen(isOpen ? null : key)}>
                <span className="browse-word">{e.w}</span>
                <span className="browse-meta">
                  <span className="browse-lang">{LABELS[e.lang]}</span>
                  <span className={'lvl lvl-' + levelTone(n)} title={`level ${levelSign(n)}`}>
                    {levelSign(n)}
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="browse-body">
                  <p className="browse-pos">{e.pos}</p>
                  <p className="browse-def">{e.def}</p>
                  <p className="browse-ex">{e.ex}</p>
                  <dl className="lex-tr">
                    {Object.entries(e.tr).map(([k, v]) => (
                      <div key={k} className="lex-tr-row"><dt>{k.toUpperCase()}</dt><dd>{v}</dd></div>
                    ))}
                  </dl>
                  {s.seen > 0 && (
                    <p className="hint">
                      Tested {s.seen}× · {s.correct} right, {s.wrong} wrong · {m.label}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
