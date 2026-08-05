import { useEffect, useRef, useState } from 'react';
import { ACCENTS, LABELS, buildQuestions } from './deck.js';
import { TICK, comboMultiplier, speedBonus, speedLimit, speedNext } from './games.js';
import { NotEnough } from './GameSummary.jsx';

// Multiple choice against a draining bar. One miss or one timeout and the run
// is over — which is the point: recognition you have to reach for isn't
// recognition, and a game that lets you sit on a question measures patience.
//
// A right answer buys time back rather than resetting the clock, so answering
// fast is worth something later. The allowance tightens by a tenth of a second
// per word cleared, down to a floor, so a good run gets harder instead of
// going on forever. Running out counts as a miss on the word that was showing.
export function Speed({ deck, pool, joker, best, report, recordBest, onEnd, onExit }) {
  // Built on first render, like every deck in this module.
  const [questions] = useState(() =>
    buildQuestions(deck, Math.min(deck.length, 60), null, { joker, pool, keepOrder: true }));
  const [i, setI] = useState(0);
  const [remaining, setRemaining] = useState(() => speedLimit(0));
  const [cleared, setCleared] = useState(0);
  const [streak, setStreak] = useState(0);
  const [points, setPoints] = useState(0);
  const over = useRef(false);         // the run ends exactly once, however it ends

  // The clock. An effect is unavoidable for this one — but the questions are
  // not built in one, so the first paint is still a real question.
  useEffect(() => {
    if (over.current || !questions.length) return undefined;
    const id = setInterval(() => setRemaining(r => Math.max(0, r - TICK)), TICK);
    return () => clearInterval(id);
  }, [i, questions.length]);

  useEffect(() => {
    if (remaining > 0 || over.current || !questions.length) return;
    report(questions[i].entry, false);        // it was on screen and unanswered
    finish('Out of time');
  }, [remaining]);

  if (!questions.length) {
    return <NotEnough why="These words can't make a fair question — try another filter." onExit={onExit} />;
  }

  const q = questions[i];
  const limit = speedLimit(cleared);
  const share = Math.max(0, Math.min(1, remaining / limit));
  const multiplier = comboMultiplier(streak);

  function finish(why, wordsCleared = cleared, scored = points) {
    if (over.current) return;
    over.current = true;
    const beaten = recordBest(wordsCleared);
    onEnd({
      title: 'Speed',
      score: String(wordsCleared),
      tone: wordsCleared >= questions.length ? 'win' : 'loss',
      detail: `${why} · ${scored} point${scored === 1 ? '' : 's'}`,
      best: beaten
        ? (best ? `New best — ${wordsCleared} beats ${best}` : `First on the board: ${wordsCleared}`)
        : (best ? `Best so far: ${best}` : null)
    });
  }

  function choose(opt) {
    if (over.current) return;
    report(q.entry, opt.correct);
    if (!opt.correct) {
      finish('Missed one');
      return;
    }
    const done = cleared + 1;
    const scored = points + comboMultiplier(streak + 1);
    setCleared(done);
    setPoints(scored);
    if (i + 1 >= questions.length) {
      finish('Cleared the whole deck', done, scored);
      return;
    }
    setStreak(s => s + 1);
    setRemaining(r => speedNext(r, done));
    setI(n => n + 1);
  }

  return (
    <div className="study speed">
      <div className="study-bar">
        <span>{cleared} cleared</span>
        <span className="study-mid">
          {multiplier > 1 && <span className="combo" key={multiplier}>×{multiplier} combo</span>}
        </span>
        <span>{points} pts</span>
      </div>

      <div className={'clock' + (share < 0.25 ? ' urgent' : '')}>
        <span style={{ width: `${share * 100}%` }} />
      </div>
      <p className="hint clock-note">
        <span>{(remaining / 1000).toFixed(1)}s left · {(limit / 1000).toFixed(1)}s a word</span>
        <span className="time-add" key={cleared}>
          +{(speedBonus(cleared) / 1000).toFixed(1)}s{cleared === 0 ? ' a hit' : ''}
        </span>
      </p>

      <div key={i} className="quiz-prompt dealt" style={{ '--accent': ACCENTS[q.promptLang] }}>
        <span className="quiz-kind">
          {q.kind === 'meaning' ? 'What does this mean?'
            : q.kind === 'word' ? 'Which word is this?'
            : `Say it in ${LABELS[q.answerLang]}`}
        </span>
        <span className={q.kind === 'word' ? 'quiz-defprompt' : 'quiz-word'} lang={q.promptLang}>
          {q.prompt}
        </span>
      </div>

      <div className="quiz-options">
        {q.options.map(o => (
          <button key={o.key} className="quiz-option" lang={q.answerLang} onClick={() => choose(o)}>
            {o.text}
          </button>
        ))}
      </div>
    </div>
  );
}
