import { ACCENTS, LABELS, LANGS } from './deck.js';

const COUNTS = [1, 2, 3, 4];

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

// The two knobs that decide what a day is. They sit above the words because
// they change them — and because they change the notification with them, which
// is the half you can't see from here. Exactly one language is on: this is the
// daily reading, not a filter, and the Arcade already answers "which languages"
// its own way.
function Toggles({ lang, count, busy, onSettings }) {
  return (
    <div className="lex-toggles" style={{ '--lang': ACCENTS[lang] }}>
      <div className="lex-toggle">
        <span className="lex-toggle-label">Language</span>
        <div className="chips">
          {LANGS.map(l => (
            <button
              key={l}
              className={'chip' + (l === lang ? ' on' : '')}
              style={{ '--chip': ACCENTS[l] }}
              disabled={busy}
              aria-pressed={l === lang}
              onClick={() => l !== lang && onSettings({ lang: l })}
            >{LABELS[l]}</button>
          ))}
        </div>
      </div>
      <div className="lex-toggle">
        <span className="lex-toggle-label">A day</span>
        <div className="chips lex-counts">
          {COUNTS.map(n => (
            <button
              key={n}
              className={'chip lex-count' + (n === count ? ' on' : '')}
              disabled={busy}
              aria-pressed={n === count}
              aria-label={`${n} word${n === 1 ? '' : 's'} a day`}
              onClick={() => n !== count && onSettings({ count: n })}
            >{n}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Today's words, plus the two toggles and the daily notification. Kept separate
// from the study modes: this is the passive half of the app, the one that shows
// up whether or not you go looking for it.
export function Today({ words, lang, count, done, streak, busy, settings, onToggleDone, onSettings }) {
  const n = words.length;
  return (
    <>
      <Toggles lang={lang} count={count} busy={busy} onSettings={onSettings} />

      <div className="lex-meta">
        <span>{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <span className="lex-streak">{streak > 0 ? `${streak}-day streak` : 'no streak yet'}</span>
      </div>

      {words.map(entry => <Card key={entry.lang + ':' + entry.w} entry={entry} />)}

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
          <span>Send me the {n === 1 ? 'word' : 'words'} each day</span>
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
          The notification carries the same {n === 1 ? 'word' : `${n} words`} in{' '}
          {LABELS[lang]} that you see here, each with its meaning, so you can read{' '}
          {n === 1 ? 'it' : 'them'} without opening the app. Days you’ve already marked
          learned are skipped.
        </p>
      </section>
    </>
  );
}
