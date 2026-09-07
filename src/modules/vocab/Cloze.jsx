import { useState } from 'react';
import { ACCENTS, LABELS } from './deck.js';
import { GAP, TIP_FULL, TIP_NONE, buildCloze, judgeTyped, tipDelta, tipSeed } from './games.js';
import { LevelStep, NotEnough, PromptClue, TipHint } from './GameSummary.jsx';

// The sentence with the word cut out of it. A definition tells you what a word
// means; a sentence tells you where it goes, which is the part that decides
// whether you can ever use it.
//
// One language: fill the gap back in. Joker: the sentence stays in its own
// language — you have to read it — and the gap wants the meaning in another.
//
// The hint works exactly as it does in Type: half the word free, the whole
// word for a level. The seed is the round's canonical answer, so at full it is
// something judgeTyped accepts — the inflected form the gap removed is still
// accepted too, it just isn't what the hint hands you. It is offered in both
// grades: the hint is the cost you choose to pay, the grade is the game you
// chose to play, and neither should quietly disable the other.
//
// `hard` drops PromptClue and nothing else — the gap, the judging, Joker and
// the hint are identical either way. See normaliseClozeHard() in games.js for
// why the harder grade leans on memory on purpose.
export function Cloze({ deck, joker, hard = false, report, onEnd, onExit }) {
  const [rounds] = useState(() => buildCloze(deck, 10, null, { joker }));
  const [i, setI] = useState(0);
  const [value, setValue] = useState('');
  const [verdict, setVerdict] = useState(null);
  const [step, setStep] = useState(null);
  const [tip, setTip] = useState(TIP_NONE);
  const [score, setScore] = useState({ right: 0, almost: 0, tipped: 0 });

  if (!rounds.length) {
    return <NotEnough why="No sentence here can be gapped — try another filter." onExit={onExit} />;
  }

  const r = rounds[i];
  const last = i + 1 === rounds.length;
  const [before, after] = r.sentence.split(GAP);

  function takeTip() {
    if (verdict || tip >= TIP_FULL) return;
    const next = tip + 1;
    setTip(next);
    setValue(tipSeed(r.answer, next));
  }

  function check(e) {
    if (e) e.preventDefault();
    if (verdict || !value.trim()) return;
    const v = judgeTyped(value, r.accept);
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
      const notes = [];
      if (score.almost) notes.push(`${score.almost} almost`);
      if (score.tipped) notes.push(`${score.tipped} with a hint`);
      onEnd({
        title: 'Cloze',
        score: `${score.right}/${rounds.length}`,
        detail: notes.length ? notes.join(' · ') : 'Every gap in its place.'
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
          {joker ? `${LABELS[r.sentenceLang]} → ${LABELS[r.answerLang]}` : LABELS[r.sentenceLang]}
        </span>
        <span>{score.right} right</span>
      </div>
      <div className="progress"><span style={{ width: `${(i / rounds.length) * 100}%` }} /></div>

      <div className="quiz-prompt cloze-prompt" style={{ '--accent': ACCENTS[r.sentenceLang] }}>
        <span className="quiz-kind">
          {joker ? `Fill the gap in ${LABELS[r.answerLang]}` : 'Fill the gap'}
          {hard && ' · hard'}
        </span>
        <p className="cloze-sentence" lang={r.sentenceLang}>
          {before}
          <span className={'cloze-gap' + (verdict ? ' filled' : '')} lang={r.answerLang}>
            {verdict ? r.answer : '     '}
          </span>
          {after}
        </p>
      </div>

      {!hard && !verdict && <PromptClue entry={r.entry} answerLang={r.answerLang} />}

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
            {verdict !== 'right' && (
              <p className="hint">
                {verdict === 'almost' ? 'One letter out — counts as a miss.' : `You wrote “${value.trim()}”.`}
              </p>
            )}
            <p className="an-def" lang={r.entry.lang}>
              <b lang={r.entry.lang}>{r.entry.w}</b> — {r.entry.def}
            </p>
            {r.removed && r.removed !== r.entry.w && (
              <p className="hint">In the sentence it appears as <b>{r.removed}</b>.</p>
            )}
          </div>
          <button className="btn primary wide" onClick={next}>
            {last ? 'See result' : 'Next'}
          </button>
        </>
      )}
    </div>
  );
}
