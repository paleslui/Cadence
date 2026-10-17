import { useEffect, useRef, useState } from 'react';
import { ACCENTS, LABELS } from './deck.js';
import { DEFAULT_TOPICS, FIELD_LANG, normaliseOverrides, withOverride } from './topics.js';
import { Icon } from '../../components/Icons.jsx';

const COUNTS = [1, 2, 3, 4];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Today's writing topic, first thing on the tab: what the day's words are for.
// The week's colour on its edge, the topic large, and the brief's other two
// halves in a line under it. Your own topic is shown as you wrote it, line
// breaks and all, tagged lang="" — language unknown: it may not be in the
// week's, and untagged it would inherit the page's English.
function TopicCard({ topic, own, lang, weekday, count }) {
  return (
    <section className="lex-topic" style={{ '--accent': ACCENTS[lang] }} aria-labelledby="lex-topic-h">
      <div className="lex-topic-when">
        <span id="lex-topic-h">Today’s topic</span>
        <span>{DAY_NAMES[weekday] || ''}</span>
      </div>
      <p className="lex-topic-text" lang={own ? '' : lang}>{topic}</p>
      <p className="lex-topic-note">In {LABELS[lang] || lang}, with today’s {count === 1 ? 'word' : 'words'} — about fifteen minutes.</p>
    </section>
  );
}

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
// is the half you can't see from here.
//
// The language is the WEEK's now (Language Weeks): the rotation picks it, and
// the chips here only swap it for this week — the same override the dashboard's
// dropdown sets, one rule in both places. Choosing the rotation's own language
// goes back to the rotation. Exactly one language is on: this is the daily
// reading, not a filter, and the Arcade already answers "which languages" its
// own way.
function Toggles({ lang, scheduled, overridden, order, count, busy, onWeekLanguage, onSettings }) {
  return (
    <div className="lex-toggles" style={{ '--lang': ACCENTS[lang] }}>
      <div className="lex-toggle">
        <span className="lex-toggle-label">Week</span>
        <div className="chips">
          {order.map(l => (
            <button
              key={l}
              className={'chip' + (l === lang ? ' on' : '')}
              style={{ '--chip': ACCENTS[l] }}
              disabled={busy}
              aria-pressed={l === lang}
              onClick={() => l !== lang && onWeekLanguage(l)}
            >{LABELS[l]}</button>
          ))}
        </div>
      </div>
      {overridden && (
        <p className="lex-toggle-note">
          Just this week — the rotation had {LABELS[scheduled]}, and picks up again on Monday.
        </p>
      )}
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

const moved = (order, i, by) => {
  const next = [...order];
  [next[i], next[i + by]] = [next[i + by], next[i]];
  return next;
};

// The rotation, top to bottom: the order the weeks take their turns in. Moving
// a language changes which week is whose from now on — this one included —
// while the cycle keeps its anchor, so nothing else needs resetting.
//
// Focus follows the row. Rows are keyed by language, so a move makes React
// carry the focused row's node to its new place, which blurs it; and a row
// that reaches an end disables the button just pressed. So after every new
// order the same language's button in the same direction takes focus again
// (or its other one, at an end), and Reset hands it to the first row. The
// buttons stay live while the alarms are rebuilt for the same reason — a
// rebuild is queued behind the last one, so a quick second move is safe.
function Rotation({ order, scheduled, defaultOrder, onOrder, children }) {
  const isDefault = order.join() === defaultOrder.join();
  const buttons = useRef({});
  const refocus = useRef(null);
  useEffect(() => {
    const want = refocus.current;
    if (!want) return;
    refocus.current = null;
    const el = buttons.current[want] || null;
    const other = buttons.current[want.replace(/:(up|down)$/, (_, d) => (d === 'up' ? ':down' : ':up'))] || null;
    (el && !el.disabled ? el : other)?.focus();
  }, [order]);
  const move = (l, i, by) => {
    refocus.current = `${l}:${by < 0 ? 'up' : 'down'}`;
    onOrder(moved(order, i, by));
  };
  return (
    <section className="card lex-rotation">
      <h3 className="card-h">Language weeks</h3>
      <ol className="lex-rot">
        {order.map((l, i) => (
          <li key={l} className="lex-rot-row" style={{ '--chip': ACCENTS[l] }}>
            <span className="lex-rot-n">{i + 1}</span>
            <span className="lex-rot-swatch" aria-hidden="true" />
            <span className="lex-rot-lang" lang={l}>{LABELS[l]}</span>
            {l === scheduled && <span className="lex-rot-now">this week</span>}
            <span className="lex-rot-moves">
              <button
                ref={el => { buttons.current[`${l}:up`] = el; }}
                className="iconbtn lex-rot-move" disabled={i === 0}
                aria-label={`Move ${LABELS[l]} earlier`}
                onClick={() => move(l, i, -1)}
              ><Icon name="up" size={16} /></button>
              <button
                ref={el => { buttons.current[`${l}:down`] = el; }}
                className="iconbtn lex-rot-move" disabled={i === order.length - 1}
                aria-label={`Move ${LABELS[l]} later`}
                onClick={() => move(l, i, 1)}
              ><Icon name="down" size={16} /></button>
            </span>
          </li>
        ))}
      </ol>
      <p className="hint">
        Every Monday the next language down the list takes over; after the last
        comes the first again. A new order counts at once — this week included.
      </p>
      {!isDefault && (
        <button className="btn tiny lex-rot-reset" onClick={() => { refocus.current = `${defaultOrder[0]}:down`; onOrder([...defaultOrder]); }}>
          Reset to {defaultOrder.map(l => l.toUpperCase()).join(' → ')}
        </button>
      )}
      {children}
    </section>
  );
}

// The seven writing topics, Monday to Sunday, each a field showing its default
// in English (FIELD_LANG) until you change it. Saved as you type, like a note;
// withOverride() decides what a field's text means: blank, or still the English
// it showed, is the default — in the week's language, whatever that is — and
// anything else is yours, shown exactly as written every week.
//
// While you type, the field holds your draft, so emptying it to start over
// does not snap the default back under your cursor; leaving the field lets go
// of the draft and it shows what is stored — the default again, if you left it
// empty. Each field is described by its state ("default" / "your own"), so a
// screen reader hears what the sighted get from the marker and the colour.
//
// Reset goes where the button was, never into a field: focusing a textarea
// would raise the phone's keyboard (and Reset all would scroll a screen up to
// Monday's). A day's Reset hands focus to the "default" marker that replaces
// it. Reset all asks once — it would wipe every topic you typed, and nothing
// syncs them back: the button you tapped becomes "Keep them", focus and finger
// still on it — and it keeps its width (an invisible copy of its first label
// sizes it), so "Yes, reset" appears wholly beside the spot you tapped and a
// double tap keeps. A yes within a moment of arming is ignored as well. After a
// reset a status line takes the buttons' row — same height, so the page (whose
// last row this is) doesn't jump — says so, and takes focus.
function TopicFields({ overrides: given, today, onTopics }) {
  const overrides = normaliseOverrides(given);
  const [drafts, setDrafts] = useState(() => ({}));
  const [confirming, setConfirming] = useState(() => false);
  const [cleared, setCleared] = useState(() => false);
  const markers = useRef([]);
  const status = useRef(null);
  const armedAt = useRef(0);
  const own = Object.keys(overrides).length;
  const settle = i => setDrafts(({ [i]: _, ...rest }) => rest);
  const edit = (i, text) => {
    setConfirming(false);            // touching a field calls off a pending Reset all
    setCleared(false);
    setDrafts(d => ({ ...d, [i]: text }));
    onTopics?.(withOverride(overrides, i, text));
  };
  const reset = i => {
    setConfirming(false);
    setCleared(false);
    settle(i);
    onTopics?.(withOverride(overrides, i, ''));
    // the marker mounts with this click's render; React flushes it before the
    // next task, so focus it then
    setTimeout(() => markers.current[i]?.focus(), 0);
  };
  const arm = () => {
    if (!confirming) armedAt.current = Date.now();
    setConfirming(!confirming);
  };
  const resetAll = () => {
    if (Date.now() - armedAt.current < 300) return;   // the second half of a double tap (Android's window)
    setDrafts({});
    setConfirming(false);
    setCleared(true);
    onTopics?.({});
    setTimeout(() => status.current?.focus({ preventScroll: true }), 0);
  };
  return (
    <div className="lex-topics">
      <h4 className="lex-topics-h">Daily topics</h4>
      <p className="hint">
        One writing topic for each weekday — always the same day, shown in that
        week’s language. Rewrite any of them; empty a field, or leave it as it
        is, and that day keeps its default.
      </p>
      <ol className="lex-topic-fields">
        {DAY_NAMES.map((name, i) => {
          const mine = overrides[i];
          const typing = drafts[i] !== undefined;
          const state = `lex-topic-state-${i}`;
          return (
            <li key={name} className={'lex-topic-field' + (mine ? ' is-own' : '')}>
              <div className="lex-topic-field-head">
                <label htmlFor={`lex-topic-${i}`}>{name}</label>
                {i === today && <span className="lex-topic-today">today</span>}
                {mine
                  ? (
                    <>
                      <span id={state} className="sr-only">your own</span>
                      <button type="button" className="btn tiny lex-topic-reset"
                        aria-label={`Reset ${name} to its default topic`} onClick={() => reset(i)}>Reset</button>
                    </>
                  )
                  : (
                    <span id={state} className="lex-topic-default" tabIndex={-1}
                      ref={el => { markers.current[i] = el; }}>default</span>
                  )}
              </div>
              <textarea
                id={`lex-topic-${i}`} className="lex-topic-input" rows={2} aria-describedby={state}
                lang={mine || typing ? '' : FIELD_LANG}
                value={typing ? drafts[i] : (mine ?? DEFAULT_TOPICS[i][FIELD_LANG])}
                onChange={e => edit(i, e.target.value)}
                onBlur={() => settle(i)}
              />
            </li>
          );
        })}
      </ol>
      <p className="hint lex-topics-note">
        Your text appears exactly as you write it — in every week, whatever its
        language. It is never translated.
      </p>
      {own > 0 && (
        <div className="lex-topics-actions">
          <button type="button" className="btn tiny lex-topics-reset" onClick={arm}>
            <span className="lex-topics-sizer" aria-hidden="true">Reset all topics</span>
            <span>{confirming ? `Keep ${own === 1 ? 'it' : 'them'}` : 'Reset all topics'}</span>
          </button>
          {confirming && (
            <button type="button" className="btn tiny lex-topics-confirm" onClick={resetAll}>Yes, reset</button>
          )}
          <span className="sr-only" role="status">
            {!confirming ? ''
              : own === 1 ? 'Reset your own topic to its default? “Yes, reset” is next to “Keep”.'
                : `Reset all ${own} of your topics to the defaults? “Yes, reset” is next to “Keep”.`}
          </span>
        </div>
      )}
      {own === 0 && cleared && (
        <div className="lex-topics-actions">
          <p className="hint lex-topics-cleared" role="status" tabIndex={-1} ref={status}>
            Every day is back on its default topic.
          </p>
        </div>
      )}
    </div>
  );
}

// Today's topic and words, plus the two toggles, the daily notification and
// the rotation with the week's topics. Kept separate from the study modes: this
// is the passive half of the app, the one that shows up whether or not you go
// looking for it.
export function Today({
  words, lang, scheduled, overridden = false, order, defaultOrder, count, done, streak, busy, settings,
  weekday, topic = '', topicOwn = false, topicOverrides, onToggleDone, onSettings, onWeekLanguage, onOrder, onTopics
}) {
  const n = words.length;
  return (
    <>
      {topic && <TopicCard topic={topic} own={topicOwn} lang={lang} weekday={weekday} count={n} />}

      <Toggles
        lang={lang} scheduled={scheduled} overridden={overridden} order={order} count={count}
        busy={busy} onWeekLanguage={onWeekLanguage} onSettings={onSettings}
      />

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
          The notification carries the same {n === 1 ? 'word' : `${n} words`} you see
          here, each with its meaning, so you can read {n === 1 ? 'it' : 'them'} without
          opening the app — in {LABELS[lang]} this week, and every week after in that
          week’s language. Days you’ve already marked learned are skipped.
        </p>
      </section>

      {order && defaultOrder && (
        <Rotation order={order} scheduled={scheduled} defaultOrder={defaultOrder} onOrder={onOrder}>
          <TopicFields overrides={topicOverrides} today={weekday} onTopics={onTopics} />
        </Rotation>
      )}
    </>
  );
}
