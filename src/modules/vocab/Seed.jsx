import { useState } from 'react';
import { ACCENTS, LABELS } from './deck.js';
import { GAP, buildSeed, judgeTyped } from './games.js';
import { LevelStep, NotEnough } from './GameSummary.jsx';

// A gapped sentence, four word-beginnings under it, and a field.
//
// The round is two decisions rather than one. First you pick which word was
// cut out — but from four *fronts* rather than four whole words, so the choice
// tells you nothing you don't half-know already. Then you write the rest of it
// out, which is Type's question asked of a word you have just committed to.
//
// It sits between Cloze and Type on purpose: Cloze gives you the sentence and
// nothing else, Type gives you a definition and a blank field, and this gives
// you the two or three letters that turn "I know the one" into being able to
// write it down. That gap is where most half-learned words live.
//
// Getting the beginning wrong ends the round there — showing the right word,
// because being handed the answer is the whole of what you get for the miss.
// There is no hint here: the beginning already is one, and a hint on top of a
// hint would leave nothing to answer. See buildSeed() in games.js for why
// Joker asks for the headword rather than a gloss.
export function Seed({ deck, pool, joker, report, onEnd, onExit }) {
  const [rounds] = useState(() => buildSeed(deck, pool, 10, null, { joker }));
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);      // the option chosen, or null
  const [value, setValue] = useState('');
  const [verdict, setVerdict] = useState(null);
  const [step, setStep] = useState(null);
  const [score, setScore] = useState({ right: 0, almost: 0, missed: 0 });

  if (!rounds.length) {
    return <NotEnough why="No sentence here can be gapped four ways — try another filter." onExit={onExit} />;
  }

  const r = rounds[i];
  const last = i + 1 === rounds.length;
  const [before, after] = r.sentence.split(GAP);
  const typing = !!picked && picked.correct && !verdict;

  // The wrong beginning is not a first guess to be corrected — the four fronts
  // are the question, so choosing one answers it. Right, and the field opens
  // seeded with what you picked.
  function pick(opt) {
    if (verdict || picked) return;
    setPicked(opt);
    if (opt.correct) {
      setValue(opt.text);
      return;
    }
    setVerdict('wrong');
    setStep(report(r.entry, false));
    setScore(s => ({ ...s, missed: s.missed + 1 }));
  }

  function check(e) {
    if (e) e.preventDefault();
    if (verdict || !typing || !value.trim()) return;
    const v = judgeTyped(value, r.accept);
    setVerdict(v);
    setStep(report(r.entry, v === 'right'));
    setScore(s => ({
      right: s.right + (v === 'right' ? 1 : 0),
      almost: s.almost + (v === 'almost' ? 1 : 0),
      missed: s.missed
    }));
  }

  function next() {
    if (last) {
      const notes = [];
      if (score.missed) notes.push(`${score.missed} wrong beginning${score.missed === 1 ? '' : 's'}`);
      if (score.almost) notes.push(`${score.almost} almost`);
      onEnd({
        title: 'Seed',
        score: `${score.right}/${rounds.length}`,
        detail: notes.length ? notes.join(' · ') : 'Started right and finished it, every time.'
      });
      return;
    }
    setPicked(null);
    setValue('');
    setVerdict(null);
    setStep(null);
    setI(n => n + 1);
  }

  const optionClass = opt => {
    if (!picked) return 'seed-option';
    if (opt.correct) return 'seed-option right';
    return 'seed-option' + (opt === picked ? ' wrong' : ' dim');
  };

  return (
    <div className="study">
      <div className="study-bar">
        <span>{i + 1}/{rounds.length}</span>
        <span className="study-mid">{LABELS[r.sentenceLang]}</span>
        <span>{score.right} right</span>
      </div>
      <div className="progress"><span style={{ width: `${(i / rounds.length) * 100}%` }} /></div>

      <div className="quiz-prompt cloze-prompt" style={{ '--accent': ACCENTS[r.sentenceLang] }}>
        <span className="quiz-kind">
          {picked ? 'Finish the word' : 'Which word starts the gap?'}
        </span>
        <p className="cloze-sentence" lang={r.sentenceLang}>
          {before}
          <span className={'cloze-gap' + (verdict ? ' filled' : '')} lang={r.answerLang}>
            {verdict ? r.answer : '     '}
          </span>
          {after}
        </p>
      </div>

      {/* The fronts stay on screen after the choice rather than being replaced:
          the one you took is the seed now sitting in the field, and a screen
          that swapped itself out would hide what you had just committed to. */}
      <div className="seed-options">
        {r.options.map(opt => (
          <button
            key={opt.text}
            type="button"
            className={optionClass(opt)}
            disabled={!!picked}
            lang={r.answerLang}
            onClick={() => pick(opt)}
          >{opt.text}</button>
        ))}
      </div>

      {typing && (
        <form className="type-form" onSubmit={check}>
          <input
            className="search type-input"
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder={`finish it in ${LABELS[r.answerLang]}…`}
            lang={r.answerLang}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck="false"
          />
          <button className="btn primary wide" type="submit" disabled={!value.trim()}>Check</button>
        </form>
      )}

      {verdict && (
        <>
          <div className={'answer-note ' + verdict} style={{ '--accent': ACCENTS[r.entry.lang] }}>
            <div className="an-head">
              <span className={'verdict ' + verdict}>
                {verdict === 'right' ? 'Right'
                  : verdict === 'almost' ? 'Almost'
                    : picked && !picked.correct ? 'Wrong beginning' : 'Not this time'}
              </span>
              <LevelStep step={step} />
            </div>
            <p className="an-answer" lang={r.answerLang}>{r.answer}</p>
            {verdict !== 'right' && (
              <p className="hint">
                {picked && !picked.correct
                  ? `It began “${r.seed}”, not “${picked.text}”.`
                  : verdict === 'almost'
                    ? 'One letter out — counts as a miss.'
                    : `You wrote “${value.trim()}”.`}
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
