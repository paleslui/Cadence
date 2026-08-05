import { useState } from 'react';
import { ACCENTS, LABELS, glossIn, langsFor } from './deck.js';
import { GAP, buildLearn, judgeTyped } from './games.js';
import { NotEnough } from './GameSummary.jsx';

// Meet the words before the other games harden them. The front of the card
// teaches — the word, what it means, what it is in the other three languages —
// and the back asks for it once, typed into its own sentence. Flip back and
// forth as often as you like; nothing is timed, a miss costs nothing, and no
// level ever moves: this screen never calls report(), which is the only door a
// level moves through.
//
// Joker changes nothing here but the deck (all four languages instead of one).
// The gap sits in each word's own sentence, so only the headword can fill it —
// see buildLearn() for why the teaching mode keeps that simpler behaviour.
export function Learn({ deck, onEnd, onExit, startFlipped = false }) {
  // First render, not an effect: the first paint must be a card.
  const [rounds] = useState(() => buildLearn(deck, 10));
  const [i, setI] = useState(0);
  // startFlipped seeds the back face for the SSR check; the app never sets it.
  const [flipped, setFlipped] = useState(!!startFlipped);
  const [value, setValue] = useState('');
  const [miss, setMiss] = useState(null);      // 'almost' | 'wrong' | null
  const [solved, setSolved] = useState(false);

  if (!rounds.length) {
    return <NotEnough why="No words to meet here — try another filter." onExit={onExit} />;
  }

  const r = rounds[i];
  const e = r.entry;
  const last = i + 1 === rounds.length;
  const others = langsFor(e).filter(l => l !== e.lang);
  const [before, after] = r.gapped ? r.sentence.split(GAP) : [null, null];

  function check(ev) {
    if (ev) ev.preventDefault();
    if (solved || !value.trim()) return;
    const v = judgeTyped(value, r.accept);
    if (v === 'right') { setSolved(true); setMiss(null); return; }
    setMiss(v);                    // stay put: study, retry — never a penalty
  }

  function next() {
    if (last) {
      onEnd({
        title: 'Learn',
        score: `${rounds.length} words`,
        detail: 'Met and written out — nothing scored, no level touched.'
      });
      return;
    }
    setI(n => n + 1);
    setFlipped(false); setValue(''); setMiss(null); setSolved(false);
  }

  return (
    <div className="study">
      <div className="study-bar">
        <span>{i + 1}/{rounds.length}</span>
        <span className="study-mid">{LABELS[e.lang]}</span>
        <span>no scoring</span>
      </div>
      <div className="progress"><span style={{ width: `${(i / rounds.length) * 100}%` }} /></div>

      {!flipped && !solved && (
        <button className="flashcard" style={{ '--accent': ACCENTS[e.lang] }} onClick={() => setFlipped(true)}>
          <span className="fc-lang">{LABELS[e.lang]}</span>
          <span className="fc-word" lang={e.lang}>{e.w}</span>
          <span className="fc-pos">{e.pos}</span>
          <span className="fc-def" lang={e.lang}>{e.def}</span>
          <span className="fc-tr">
            {others.map(l => (
              <span key={l}><b>{l.toUpperCase()}</b> {glossIn(e, l)}</span>
            ))}
          </span>
          <span className="fc-hint">tap to try it in its sentence</span>
        </button>
      )}

      {flipped && !solved && (
        <>
          <button
            type="button"
            className="quiz-prompt cloze-prompt learn-back"
            style={{ '--accent': ACCENTS[e.lang] }}
            onClick={() => setFlipped(false)}
          >
            <span className="quiz-kind">{r.gapped ? 'Write it back into its sentence' : 'Write it out'}</span>
            {r.gapped ? (
              <p className="cloze-sentence" lang={e.lang}>
                {before}
                <span className="cloze-gap" lang={e.lang}>{'     '}</span>
                {after}
              </p>
            ) : (
              // No clean gap in this example — the word itself is the prompt,
              // so the round still ends in writing it.
              <p className="cloze-sentence" lang={e.lang}><b>{e.w}</b> — {e.def}</p>
            )}
            <span className="fc-hint">tap to turn back to the word</span>
          </button>

          <form className="type-form" onSubmit={check}>
            <input
              className="search type-input"
              value={value}
              onChange={ev => { setValue(ev.target.value); setMiss(null); }}
              placeholder={`in ${LABELS[e.lang]}…`}
              lang={e.lang}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck="false"
            />
            <button className="btn primary wide" type="submit" disabled={!value.trim()}>Check</button>
          </form>

          {miss && (
            <div className="answer-note learn-miss" style={{ '--accent': ACCENTS[e.lang] }}>
              <span className="verdict almost">Not quite</span>
              <p className="hint">
                {miss === 'almost'
                  ? 'One letter out — so close. Fix it and check again.'
                  : 'Try again, or turn the card back over and have another look.'}
              </p>
            </div>
          )}
        </>
      )}

      {solved && (
        <>
          <div className="answer-note right" style={{ '--accent': ACCENTS[e.lang] }}>
            <div className="an-head"><span className="verdict right">Right</span></div>
            <p className="an-answer" lang={e.lang}>{e.w} <span className="quiz-pos">{e.pos}</span></p>
            <p className="an-def" lang={e.lang}>{e.def}</p>
            <p className="quiz-ex" lang={e.lang}>{e.ex}</p>
            {r.removed && r.removed !== e.w && (
              <p className="hint">In the sentence it appears as <b>{r.removed}</b>.</p>
            )}
            <span className="fc-tr">
              {others.map(l => (
                <span key={l}><b>{l.toUpperCase()}</b> {glossIn(e, l)}</span>
              ))}
            </span>
          </div>
          <button className="btn primary wide" onClick={next}>
            {last ? 'Finish' : 'Next'}
          </button>
        </>
      )}
    </div>
  );
}
