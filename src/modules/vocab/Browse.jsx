import { useMemo, useState } from 'react';
import { ACCENTS, LABELS, mastery, statFor } from './deck.js';

// The whole bank, searchable. Search covers the headword, the definition and
// every translation, so looking up "wistful" finds the German word you half
// remember from the English side.
export function Browse({ deck, stats }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return deck;
    return deck.filter(e =>
      e.w.toLowerCase().includes(needle) ||
      (e.def || '').toLowerCase().includes(needle) ||
      Object.values(e.tr || {}).some(v => String(v).toLowerCase().includes(needle))
    );
  }, [deck, q]);

  return (
    <div className="browse">
      <input
        className="search"
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="Search words, meanings, translations…"
        autoCapitalize="off"
      />
      <p className="hint">{rows.length} of {deck.length}</p>

      {rows.length === 0 && <p className="empty">Nothing matches that.</p>}

      <ul className="browse-list">
        {rows.map(e => {
          const key = `${e.lang}:${e.w}`;
          const m = mastery(stats, e);
          const s = statFor(stats, e);
          const isOpen = open === key;
          return (
            <li key={key} className="browse-item" style={{ '--accent': ACCENTS[e.lang] }}>
              <button className="browse-head" onClick={() => setOpen(isOpen ? null : key)}>
                <span className="browse-word">{e.w}</span>
                <span className="browse-meta">
                  <span className="browse-lang">{LABELS[e.lang]}</span>
                  {s.seen > 0 && <span className={'dot-mastery ' + m.level} title={`${s.correct}/${s.seen}`} />}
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
