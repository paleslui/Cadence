// modules/vocab/Review.jsx — the review session: the Test game, dealt the due
// deck instead of a chosen one. A thin shell, not a game: it keeps exactly the
// contract Arcade.jsx keeps — report() relays to applyResult(), which remains
// the only primitive that ever moves a level — and ends on the same summary.
//
// Test caps a session at ten questions, so a long queue is eaten from the
// most-overdue end; "Play again" re-derives what's still due (every answer
// refreshed its word's `last`, so reviewed words have already left the queue).
import { useMemo, useRef, useState } from 'react';
import { allEntries, statKey } from './deck.js';
import { applyResult, levelOf } from './levels.js';
import { dateKey } from './engine.js';
import { dueWords } from './srs.js';
import { GameSummary } from './GameSummary.jsx';
import { Test } from './Test.jsx';

export function Review({ stats, onStats, onExit }) {
  const pool = useMemo(() => allEntries(), []);
  const statsRef = useRef(stats);
  const [deck, setDeck] = useState(() => dueWords(pool, stats, dateKey()));
  const [run, setRun] = useState(1);
  const [log, setLog] = useState([]);
  const [ended, setEnded] = useState(null);

  // Same shape as the Arcade's report(): the ref, not the prop, carries the
  // session's stats so quick answers never race the async save, and the
  // optional delta is relayed the same way. Review only ever deals Test, which
  // has no hint to take, but the two shells keeping one contract is the point.
  function report(entry, correct, delta = null) {
    const from = levelOf(statsRef.current, entry);
    const next = applyResult(statsRef.current, entry,
      delta == null ? correct : { correct, delta });
    statsRef.current = next;
    onStats(next);
    const to = levelOf(next, entry);
    setLog(l => [...l, { key: statKey(entry), w: entry.w, lang: entry.lang, from, to, correct }]);
    return { from, to };
  }

  function again() {
    setDeck(dueWords(pool, statsRef.current, dateKey()));
    setLog([]);
    setEnded(null);
    setRun(r => r + 1);
  }

  if (ended) {
    return (
      <GameSummary {...ended} title="Review" log={log} onAgain={again} onExit={onExit} />
    );
  }

  if (!deck.length) {
    return (
      <div className="study-done">
        <p className="game-over">Review</p>
        <div className="study-score win">Clear</div>
        <p className="hint">
          Nothing is due. Words come back as their level ages — the shakier the
          word, the sooner.
        </p>
        <div className="row-btns">
          <button className="btn ghost" onClick={onExit}>Back to Today</button>
        </div>
      </div>
    );
  }

  return (
    <div className="review-session">
      <div className="arcade-playbar">
        <button className="btn tiny" onClick={onExit}>← Today</button>
        <span className="arcade-playmode">
          Review · {deck.length} due{deck.length > 10 ? ' · ten at a time' : ''}
        </span>
      </div>
      <Test key={run} deck={deck} pool={pool} joker={false}
        report={report} onEnd={setEnded} onExit={onExit} />
    </div>
  );
}
