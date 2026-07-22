import { ACCENTS, LABELS } from './deck.js';

function Card({ entry }) {
  return (
    <article className="lex-card" style={{ '--accent': ACCENTS[entry.lang] }}>
      <div className="lex-head">
        <span className="lex-lang">{LABELS[entry.lang]}</span>
        <span className="lex-pos">{entry.pos}</span>
      </div>
      <h2 className="lex-word" lang={entry.lang}>{entry.w}</h2>
      <p className="lex-def" lang={entry.lang}>{entry.def}</p>
      <p className="lex-ex" lang={entry.lang}>{entry.ex}</p>
      <dl className="lex-tr">
        {Object.entries(entry.tr).map(([k, v]) => (
          <div key={k} className="lex-tr-row">
            <dt>{k.toUpperCase()}</dt>
            <dd lang={k}>{v}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

// Today's four words, plus the daily notification settings. Kept separate from
// the study modes: this is the passive half of the app, the one that shows up
// whether or not you go looking for it.
export function Today({ picks, langs, done, streak, busy, settings, onToggleDone, onSettings }) {
  return (
    <>
      <div className="lex-meta">
        <span>{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <span className="lex-streak">{streak > 0 ? `${streak}-day streak` : 'no streak yet'}</span>
      </div>

      {langs.map(l => picks[l] && <Card key={l} entry={picks[l]} />)}

      <button className={'btn primary wide' + (done ? ' is-done' : '')} onClick={onToggleDone}>
        {done ? 'Learned today ✓' : 'Got it — mark today learned'}
      </button>

      <section className="card" style={{ marginTop: 18 }}>
        <h3 className="card-h">Daily notification</h3>
        <label className="check-row">
          <input
            type="checkbox" checked={settings.notify} disabled={busy}
            onChange={e => onSettings({ notify: e.target.checked })}
          />
          <span>Send me the words each day</span>
        </label>
        <div className="settings-row">
          <span>Time</span>
          <select
            className="select" value={settings.hour} disabled={busy || !settings.notify}
            onChange={e => onSettings({ hour: Number(e.target.value) })}
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
            ))}
          </select>
        </div>
        <p className="hint">
          The notification carries all four words, so you can read them without
          opening the app. Days you’ve already marked learned are skipped.
        </p>
      </section>
    </>
  );
}
