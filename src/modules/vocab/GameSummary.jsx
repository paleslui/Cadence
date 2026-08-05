import { ACCENTS } from './deck.js';
import { levelSign, levelTone } from './levels.js';
import { sessionReport } from './games.js';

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
