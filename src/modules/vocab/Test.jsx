import { useState } from 'react';
import { ACCENTS, LABELS, buildQuestions, scoreLabel } from './deck.js';
import { LevelStep, NotEnough } from './GameSummary.jsx';

// Ten multiple-choice questions. The calmest thing in the Arcade: no clock, no
// lives, one answer at a time.
//
// Both directions in one language (word → meaning, meaning → word), or in Joker
// the same word across two, re-rolled per question. Either way every option is
// in the answer's language — mix them and you can pick the right one out by its
// script without knowing anything.
//
// Answering shows the sentence the word lives in, whether you were right or
// wrong. Only showing it after a mistake teaches the word to the half of the
// room that already knew it.
export function Test({ deck, pool, joker, report, onEnd, onExit }) {
  // Built on first render, not in an effect, so the first paint is the question
  // rather than a fallback. The deck arrives already weighted by the shell.
  const [questions] = useState(() =>
    buildQuestions(deck, 10, null, { joker, pool, keepOrder: true }));
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);
  const [step, setStep] = useState(null);
  const [correct, setCorrect] = useState(0);

  if (!questions.length) {
    return <NotEnough why="These words can't make a fair question — try another filter." onExit={onExit} />;
  }

  const q = questions[i];
  const last = i + 1 === questions.length;

  function choose(opt) {
    if (picked) return;
    setPicked(opt);
    setStep(report(q.entry, opt.correct));
    if (opt.correct) setCorrect(c => c + 1);
  }

  function next() {
    if (last) {
      onEnd({
        title: 'Test',
        score: `${correct}/${questions.length}`,
        detail: scoreLabel(correct, questions.length)
      });
      return;
    }
    setPicked(null);
    setStep(null);
    setI(n => n + 1);
  }

  return (
    <div className="study">
      <div className="study-bar">
        <span>{i + 1}/{questions.length}</span>
        <span className="study-mid">
          {q.kind === 'joker'
            ? `${LABELS[q.promptLang]} → ${LABELS[q.answerLang]}`
            : LABELS[q.entry.lang]}
        </span>
        <span>{correct} right</span>
      </div>
      <div className="progress"><span style={{ width: `${(i / questions.length) * 100}%` }} /></div>

      <div className="quiz-prompt" style={{ '--accent': ACCENTS[q.promptLang] }}>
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
        {q.options.map(o => {
          const state = !picked ? ''
            : o.correct ? ' right'
            : (o === picked ? ' wrong' : ' dim');
          return (
            <button key={o.key} className={'quiz-option' + state} lang={q.answerLang}
              onClick={() => choose(o)}>
              {o.text}
            </button>
          );
        })}
      </div>

      {picked && (
        <>
          <div className={'answer-note' + (picked.correct ? ' right' : ' wrong')}
            style={{ '--accent': ACCENTS[q.entry.lang] }}>
            <div className="an-head">
              <b lang={q.entry.lang}>{q.entry.w}</b>
              <LevelStep step={step} />
            </div>
            <p className="an-def" lang={q.entry.lang}>{q.entry.def}</p>
            <p className="quiz-ex" lang={q.entry.lang}>{q.entry.ex}</p>
          </div>
          <button className="btn primary wide" onClick={next}>
            {last ? 'See result' : 'Next'}
          </button>
        </>
      )}
    </div>
  );
}
