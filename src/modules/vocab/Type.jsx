import { useState } from 'react';
import { ACCENTS, LABELS } from './deck.js';
import { TIP_FULL, TIP_NONE, buildTyping, judgeTyped, tipDelta, tipSeed } from './games.js';
import { LevelStep, NotEnough, PromptClue, TipHint } from './GameSummary.jsx';

// Ten words, no options. Recognising the right answer among four is a much
// smaller thing than producing it, and multiple choice will happily carry a
// word to +3 that you couldn't write down. This is the honest road.
//
// The matching is lenient about everything that isn't the word: case, accents,
// bracketed alternatives, ß against ss, ü against u or ue. It is not lenient
// about the word. A one-letter miss reads back as "almost" — and still counts
// as wrong, because it was.
//
// The hint is the way out of a blank field without leaving the round: the
// first press seeds half the word and costs nothing, the second writes the
// whole thing in and caps the round at −1. Untimed, so it never races a clock.
// What each press is worth is tipDelta()'s to say, not this screen's.
export function Type({ deck, joker, report, onEnd, onExit }) {
  // First render, not an effect: the first paint must be a prompt.
  const [rounds] = useState(() => buildTyping(deck, 10, null, { joker }));
  const [i, setI] = useState(0);
  const [value, setValue] = useState('');
  const [verdict, setVerdict] = useState(null);
  const [step, setStep] = useState(null);
  const [tip, setTip] = useState(TIP_NONE);
  const [score, setScore] = useState({ right: 0, almost: 0, tipped: 0 });

  if (!rounds.length) {
    return <NotEnough why="Nothing here can be asked for in writing — try another filter." onExit={onExit} />;
  }

  const r = rounds[i];
  const last = i + 1 === rounds.length;

  // The hint replaces what's in the field rather than appending to it: the
  // seed is a prefix of the answer, and half a word stuck onto a wrong guess
  // is neither.
  function takeTip() {
    if (verdict || tip >= TIP_FULL) return;
    const next = tip + 1;
    setTip(next);
    setValue(tipSeed(r.answer, next));
  }

  function check(e) {
    if (e) e.preventDefault();
    if (verdict || !value.trim()) return;
    const v = judgeTyped(value, r.answer);
    setVerdict(v);
    setStep(report(r.entry, v === 'right', tipDelta(tip, v === 'right')));
    setScore(s => ({
      right: s.right + (v === 'right' ? 1 : 0),
      almost: s.almost + (v === 'almost' ? 1 : 0),
      tipped: s.tipped + (tip > TIP_NONE ? 1 : 0)
    }));
  }

  function next() {
    if (last) {
      // The score counts right answers; the hints are said separately rather
      // than deducted from it, because a hinted answer was still written out.
      const notes = [];
      if (score.almost) notes.push(`${score.almost} almost — one letter out`);
      if (score.tipped) notes.push(`${score.tipped} with a hint`);
      onEnd({
        title: 'Type',
        score: `${score.right}/${rounds.length}`,
        detail: notes.length ? notes.join(' · ') : 'Written out in full, every time.'
      });
      return;
    }
    setVerdict(null);
    setStep(null);
    setValue('');
    setTip(TIP_NONE);
    setI(n => n + 1);
  }

  return (
    <div className="study">
      <div className="study-bar">
        <span>{i + 1}/{rounds.length}</span>
        <span className="study-mid">
          {joker ? `${LABELS[r.promptLang]} → ${LABELS[r.answerLang]}` : LABELS[r.entry.lang]}
        </span>
        <span>{score.right} right</span>
      </div>
      <div className="progress"><span style={{ width: `${(i / rounds.length) * 100}%` }} /></div>

      <div className="quiz-prompt" style={{ '--accent': ACCENTS[r.promptLang] }}>
        <span className="quiz-kind">Write it in {LABELS[r.answerLang]}</span>
        <span className={joker ? 'quiz-word' : 'quiz-defprompt'} lang={r.promptLang}>{r.prompt}</span>
        {!joker && <span className="quiz-pos">{r.entry.pos}</span>}
      </div>

      {/* Single-language Type already shows the definition as the prompt, so the
          word is well constrained. Joker shows a bare word in another language —
          add the meaning so you're recalling a specific word, not guessing which
          of several translations was intended. */}
      {joker && !verdict && <PromptClue entry={r.entry} answerLang={r.answerLang} />}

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

      {!verdict && <TipHint tip={tip} onTip={takeTip} />}

      {verdict && (
        <>
          <div className={'answer-note ' + verdict} style={{ '--accent': ACCENTS[r.entry.lang] }}>
            <div className="an-head">
              <span className={'verdict ' + verdict}>
                {verdict === 'right' ? 'Right' : verdict === 'almost' ? 'Almost' : 'Not this time'}
              </span>
              <LevelStep step={step} />
            </div>
            <p className="an-answer" lang={r.answerLang}>{r.answer}</p>
            {verdict !== 'right' && (
              <p className="hint">
                {verdict === 'almost' ? 'One letter out — counts as a miss.' : `You wrote “${value.trim()}”.`}
              </p>
            )}
            <p className="an-def" lang={r.entry.lang}>
              <b lang={r.entry.lang}>{r.entry.w}</b> — {r.entry.def}
            </p>
            <p className="quiz-ex" lang={r.entry.lang}>{r.entry.ex}</p>
          </div>
          <button className="btn primary wide" onClick={next}>
            {last ? 'See result' : 'Next'}
          </button>
        </>
      )}
    </div>
  );
}
