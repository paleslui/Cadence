import { useState } from 'react';
import { ACCENTS, LABELS, buildQuestions, scoreLabel } from './deck.js';
import { applyResult } from './levels.js';

// Multiple choice, both directions (word → meaning and meaning → word) so you
// can't coast on recognising a shape. Answering shows the result immediately —
// feedback at the end of ten questions is too late to learn from.
export function Test({ deck, stats, onStats, onExit }) {
  // Built on first render, not in an effect, so the first paint is the question
  // rather than the "deck too small" fallback.
  const [questions, setQuestions] = useState(() => buildQuestions(deck, 10));
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);
  const [wrong, setWrong] = useState([]);
  const [correct, setCorrect] = useState(0);
  const [deckRef, setDeckRef] = useState(deck);

  function start() {
    setQuestions(buildQuestions(deck, 10));
    setI(0); setPicked(null); setWrong([]); setCorrect(0);
  }

  if (deck !== deckRef) { setDeckRef(deck); start(); }

  if (!questions.length) {
    return (
      <p className="empty">
        This deck is too small to test on — a fair question needs three other
        words in the same language. Pick a language or “Everything”.
      </p>
    );
  }

  const q = questions[i];
  const finished = i >= questions.length;

  if (finished) {
    return (
      <div className="study-done">
        <div className="study-score">{correct}/{questions.length}</div>
        <p className="hint">{scoreLabel(correct, questions.length)}</p>
        {wrong.length > 0 && (
          <div className="review">
            <h3 className="section-h">Worth another look</h3>
            {wrong.map(w => (
              <div key={w.id} className="review-row" style={{ '--accent': ACCENTS[w.entry.lang] }}>
                <span className="review-word">{w.entry.w}</span>
                <span className="review-def">{w.entry.def}</span>
              </div>
            ))}
          </div>
        )}
        <div className="row-btns">
          <button className="btn primary" onClick={start}>Test again</button>
          <button className="btn ghost" onClick={onExit}>Done</button>
        </div>
      </div>
    );
  }

  function choose(opt) {
    if (picked) return;
    setPicked(opt);
    onStats(applyResult(stats, q.entry, opt.correct));
    if (opt.correct) setCorrect(c => c + 1);
    else setWrong(w => [...w, q]);
  }

  return (
    <div className="study">
      <div className="study-bar">
        <span>{i + 1}/{questions.length}</span>
        <span className="study-mid">{LABELS[q.entry.lang]}</span>
        <span>{correct} right</span>
      </div>
      <div className="progress"><span style={{ width: `${(i / questions.length) * 100}%` }} /></div>

      <div className="quiz-prompt" style={{ '--accent': ACCENTS[q.entry.lang] }}>
        <span className="quiz-kind">
          {q.kind === 'meaning' ? 'What does this mean?' : 'Which word is this?'}
        </span>
        <span className={q.kind === 'meaning' ? 'quiz-word' : 'quiz-defprompt'}>{q.prompt}</span>
      </div>

      <div className="quiz-options">
        {q.options.map(o => {
          const state = !picked ? ''
            : o.correct ? ' right'
            : (o === picked ? ' wrong' : ' dim');
          return (
            <button key={o.key} className={'quiz-option' + state} onClick={() => choose(o)}>
              {o.text}
            </button>
          );
        })}
      </div>

      {picked && (
        <>
          {!picked.correct && (
            <p className="hint">
              <b>{q.entry.w}</b> — {q.entry.def}<br />
              <span className="quiz-ex">{q.entry.ex}</span>
            </p>
          )}
          <button
            className="btn primary wide"
            onClick={() => { setPicked(null); setI(n => n + 1); }}
          >
            {i + 1 === questions.length ? 'See result' : 'Next'}
          </button>
        </>
      )}
    </div>
  );
}
