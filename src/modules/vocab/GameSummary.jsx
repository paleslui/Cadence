import { ACCENTS, glossIn, langsFor, LABELS } from './deck.js';
import { levelSign, levelTone } from './levels.js';
import { TIP_FULL, TIP_HALF, TIP_NONE, sessionReport } from './games.js';

// The end of every game looks the same on purpose. Six games with six different
// scoreboards would make the one number that actually matters — where your
// words ended up — six different shapes to read.
//
// `score` and `detail` are the game's own: words cleared, streak, seconds. The
// movements below them are not, and are the point.
export function GameSummary({ title, score, detail, log, best, tone, onAgain, onExit }) {
  const r = sessionReport(log);
  const moved = [...r.up, ...r.down];

  return (
    <div className="study-done">
      <p className="game-over">{title}</p>
      <div className={'study-score' + (tone ? ' ' + tone : '')}>{score}</div>
      {detail && <p className="hint">{detail}</p>}
      {best != null && <p className="hint best-line">{best}</p>}

      {moved.length > 0 && (
        <div className="review moves">
          <h3 className="section-h">Where the words went</h3>
          {moved.map(m => (
            <div key={m.key} className="move-row" style={{ '--accent': ACCENTS[m.lang] }}>
              <span className="move-word">{m.w}</span>
              <span className="move-levels">
                <span className={'lvl lvl-' + levelTone(m.from)}>{levelSign(m.from)}</span>
                <span className="move-arrow">{m.to > m.from ? '↑' : '↓'}</span>
                <span className={'lvl lvl-' + levelTone(m.to)}>{levelSign(m.to)}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      {r.asked > 0 && (
        <p className="hint moves-note">
          {r.right}/{r.asked} right
          {r.up.length > 0 && ` · ${r.up.length} up`}
          {r.down.length > 0 && ` · ${r.down.length} down`}
          {r.flat.length > 0 && ` · ${r.flat.length} held`}
        </p>
      )}
      {r.asked === 0 && <p className="hint">Nothing answered — nothing moved.</p>}

      <div className="row-btns">
        <button className="btn primary" onClick={onAgain}>Play again</button>
        <button className="btn ghost" onClick={onExit}>Back to the hall</button>
      </div>
    </div>
  );
}

// A level moving under an answer, shown inline by the games. Nothing but the
// before and after — the arrow does the rest.
export function LevelStep({ step }) {
  if (!step) return null;
  return (
    <span className="level-step">
      <span className={'lvl lvl-' + levelTone(step.from)}>{levelSign(step.from)}</span>
      {step.to !== step.from && (
        <>
          <span className="move-arrow">{step.to > step.from ? '↑' : '↓'}</span>
          <span className={'lvl lvl-' + levelTone(step.to)}>{levelSign(step.to)}</span>
        </>
      )}
    </span>
  );
}

// The clue shown *before* you answer in Type and Cloze. A gapped sentence on its
// own is under-constrained — many words fit "the ___ was overwhelming" — so
// without knowing which meaning you're reaching for, the game becomes "remember
// which word pairs with which sentence" rather than recalling the word. The
// definition (and, in Joker, the other glosses) is that missing constraint: it
// pins down the one word that belongs, so the sentence tests placement, not memory.
export function PromptClue({ entry, answerLang }) {
  const others = langsFor(entry)
    .filter(l => l !== entry.lang && l !== answerLang)
    .map(l => ({ l, g: glossIn(entry, l) }))
    .filter(x => x.g);
  return (
    <div className="prompt-clue">
      <span className="clue-label">meaning</span>
      <p className="clue-def" lang={entry.lang}>{entry.def}</p>
      {others.length > 0 && (
        <p className="clue-gloss">
          {others.map((x, k) => (
            <span key={x.l} lang={x.l}>
              {k > 0 && ' · '}
              <span className="clue-lang">{x.l.toUpperCase()}</span> {x.g}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

// The hint, shared by Type and Cloze — two presses, and the field fills in.
//
// The cost is spelled out before it is paid, not after: the second press is
// the only thing in the Arcade that can take a level off a right answer, and
// a button that does that silently is a trap. Quiet rather than hidden — the
// build that matters is an Android WebView, where nothing appears on hover.
export function TipHint({ tip, onTip }) {
  const spent = tip >= TIP_FULL;
  return (
    <div className="tip-row">
      <button type="button" className="btn tiny" disabled={spent} onClick={onTip}>
        {tip === TIP_NONE ? 'Hint' : 'Give me the word'}
      </button>
      <span className="tip-state">
        {tip === TIP_NONE && 'half the word, free'}
        {tip === TIP_HALF && `Hint ${TIP_HALF}/${TIP_FULL} · still worth +1`}
        {spent && `Hint ${TIP_FULL}/${TIP_FULL} · this one costs a level`}
      </span>
    </div>
  );
}

// Shown instead of a game when the current mode and filter can't fill it. It
// says which knob to turn rather than just refusing.
export function NotEnough({ why, onExit }) {
  return (
    <div className="study-done">
      <p className="empty">{why}</p>
      <div className="row-btns">
        <button className="btn ghost" onClick={onExit}>Back to the hall</button>
      </div>
    </div>
  );
}
