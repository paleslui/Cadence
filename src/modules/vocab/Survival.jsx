import { useState } from 'react';
import { ACCENTS, LABELS } from './deck.js';
import { SURVIVAL_LIVES, SURVIVAL_WRITTEN_AT, buildSurvival, judgeTyped, survivalStage } from './games.js';
import { LevelStep, NotEnough } from './GameSummary.jsx';

// Three lives and no finish line. The deck cycles rather than running out, so
// the only thing that ends a run is getting three wrong.
//
// It ramps: the first eight rounds are multiple choice, everything after that
// is written. Starting on a blank field would mean spending three lives
// learning the rules; eight rounds in, there's no excuse left.
export function Survival({ deck, pool, joker, best, report, recordBest, onEnd, onExit }) {
  const [rounds] = useState(() => buildSurvival(deck, pool, { joker }));
  const [i, setI] = useState(0);
  const [lives, setLives] = useState(SURVIVAL_LIVES);
  const [cleared, setCleared] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [value, setValue] = useState('');
  const [picked, setPicked] = useState(null);
  const [verdict, setVerdict] = useState(null);
  const [step, setStep] = useState(null);

  if (!rounds.length) {
    return <NotEnough why="These words can't fill a run — try another filter." onExit={onExit} />;
  }

  const r = rounds[i];
  const written = r.stage === 'typing';
  const nextIsWritten = i + 1 < rounds.length && rounds[i + 1].stage === 'typing';

  // One scorer for both halves of the game: an "almost" reads differently on
  // screen but costs a life like any other miss.
  function score(right, label) {
    setVerdict(label || (right ? 'right' : 'wrong'));
    setStep(report(r.entry, right));
    if (!right) {
      setStreak(0);
      setLives(l => l - 1);
      return;
    }
    const run = streak + 1;
    setCleared(c => c + 1);
    setStreak(run);
    if (run > bestStreak) setBestStreak(run);
  }

  function choose(opt) {
    if (verdict) return;
    setPicked(opt);
    score(opt.correct);
  }

  function check(e) {
    if (e) e.preventDefault();
    if (verdict || !value.trim()) return;
    const v = judgeTyped(value, r.answer);
    score(v === 'right', v);
  }

  function next() {
    const done = lives <= 0 || i + 1 >= rounds.length;
    if (done) {
      const beaten = recordBest(bestStreak);
      onEnd({
        title: 'Survival',
        score: String(cleared),
        tone: lives <= 0 ? 'loss' : 'win',
        detail: (lives <= 0 ? 'Out of lives' : 'Nothing left to ask')
          + ` · best streak ${bestStreak} · ${survivalStage(cleared).label.toLowerCase()} by the end`,
        best: beaten
          ? (best ? `New best streak — ${bestStreak} beats ${best}` : `First on the board: ${bestStreak}`)
          : (best ? `Best streak so far: ${best}` : null)
      });
      return;
    }
    setVerdict(null);
    setStep(null);
    setPicked(null);
    setValue('');
    setI(n => n + 1);
  }

  return (
    <div className="study">
      <div className="study-bar">
        <span className="lives">
          {Array.from({ length: SURVIVAL_LIVES }, (_, n) => (
            <span key={n} className={'life' + (n < lives ? '' : ' spent')}>●</span>
          ))}
        </span>
        <span className="study-mid">
          {written ? 'Written' : `Choice · written at ${SURVIVAL_WRITTEN_AT}`}
        </span>
        <span>{cleared} cleared{streak > 1 ? ` · ${streak} in a row` : ''}</span>
      </div>

      <div className="quiz-prompt" style={{ '--accent': ACCENTS[r.promptLang] }}>
        <span className="quiz-kind">
          {written
            ? `Write it in ${LABELS[r.answerLang]}`
            : r.kind === 'meaning' ? 'What does this mean?'
            : r.kind === 'word' ? 'Which word is this?'
            : `Say it in ${LABELS[r.answerLang]}`}
        </span>
        <span className={r.kind === 'word' || (written && !joker) ? 'quiz-defprompt' : 'quiz-word'}
          lang={r.promptLang}>
          {r.prompt}
        </span>
      </div>

      {written ? (
        <form className="type-form" onSubmit={check}>
          <input
            className="search type-input"
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder={`in ${LABELS[r.answerLang]}…`}
            lang={r.answerLang}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck="false"
            disabled={!!verdict}
          />
          {!verdict && (
            <button className="btn primary wide" type="submit" disabled={!value.trim()}>Check</button>
          )}
        </form>
      ) : (
        <div className="quiz-options">
          {r.options.map(o => {
            const state = !verdict ? ''
              : o.correct ? ' right'
              : (o === picked ? ' wrong' : ' dim');
            return (
              <button key={o.key} className={'quiz-option' + state} lang={r.answerLang}
                onClick={() => choose(o)}>
                {o.text}
              </button>
            );
          })}
        </div>
      )}

      {verdict && (
        <>
          <div className={'answer-note ' + verdict} style={{ '--accent': ACCENTS[r.entry.lang] }}>
            <div className="an-head">
              <span className={'verdict ' + verdict}>
                {verdict === 'right' ? 'Right' : verdict === 'almost' ? 'Almost' : 'Not this time'}
              </span>
              <LevelStep step={step} />
            </div>
            <p className="an-def" lang={r.entry.lang}>
              <b lang={r.entry.lang}>{r.entry.w}</b> — {r.entry.def}
            </p>
            <p className="quiz-ex" lang={r.entry.lang}>{r.entry.ex}</p>
            {verdict !== 'right' && lives > 0 && (
              <p className="hint">{lives === 1 ? 'One life left.' : `${lives} lives left.`}</p>
            )}
          </div>
          <button className="btn primary wide" onClick={next}>
            {lives <= 0 ? 'See how it went'
              : !written && nextIsWritten ? 'Written from here — go on'
              : 'Next'}
          </button>
        </>
      )}
    </div>
  );
}
