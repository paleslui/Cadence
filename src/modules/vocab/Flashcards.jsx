import { useState } from 'react';
import { ACCENTS, LABELS, mastery, shuffle, statFor } from './deck.js';
import { applyResult, levelOf, levelSign, levelTone } from './levels.js';

// Karteikarten. Tap to turn the card over, then say whether you had it. The
// "again" pile comes back at the end of the round rather than being lost, which
// is the whole point of working through a stack of cards.
export function Flashcards({ deck, stats, onStats, onExit }) {
  // Seeded from the deck on first render rather than in an effect: building it
  // in useEffect meant the first paint showed the empty "all done" screen.
  const [queue, setQueue] = useState(() => shuffle(deck));
  const [again, setAgain] = useState([]);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const [round, setRound] = useState(1);
  const [deckRef, setDeckRef] = useState(deck);

  if (deck !== deckRef) {           // deck switched: start a fresh round
    setDeckRef(deck);
    setQueue(shuffle(deck)); setAgain([]); setFlipped(false); setDone(0); setRound(1);
  }

  const card = queue[0];
  const total = deck.length;

  function answer(knew) {
    if (!card) return;
    onStats(applyResult(stats, card, knew));
    const rest = queue.slice(1);
    const pile = knew ? again : [...again, card];
    setDone(d => d + (knew ? 1 : 0));
    setFlipped(false);
    if (rest.length) { setQueue(rest); setAgain(pile); return; }
    if (pile.length) { setQueue(shuffle(pile)); setAgain([]); setRound(r => r + 1); return; }
    setQueue([]); setAgain([]);
  }

  if (!deck.length) return <p className="empty">This deck is empty.</p>;

  if (!card) {
    return (
      <div className="study-done">
        <div className="study-score">All {total} cards cleared</div>
        <p className="hint">
          {round > 1
            ? `Took ${round} passes — the ones you missed came back until they stuck.`
            : 'Straight through, first pass.'}
        </p>
        <div className="row-btns">
          <button className="btn primary" onClick={() => { setQueue(shuffle(deck)); setDone(0); setRound(1); }}>
            Go again
          </button>
          <button className="btn ghost" onClick={onExit}>Done</button>
        </div>
      </div>
    );
  }

  const seen = statFor(stats, card);
  const m = mastery(stats, card);
  const level = levelOf(stats, card);

  return (
    <div className="study">
      <div className="study-bar">
        <span>{done}/{total}</span>
        <span className="study-mid">{again.length ? `${again.length} to revisit` : ''}</span>
        <span>{round > 1 ? `pass ${round}` : ''}</span>
      </div>
      <div className="progress"><span style={{ width: `${(done / total) * 100}%` }} /></div>

      <button
        className={'flashcard' + (flipped ? ' flipped' : '')}
        style={{ '--accent': ACCENTS[card.lang] }}
        onClick={() => setFlipped(f => !f)}
      >
        <span className="fc-lang">{LABELS[card.lang]}</span>
        {!flipped ? (
          <>
            <span className="fc-word">{card.w}</span>
            <span className="fc-hint">tap to turn over</span>
          </>
        ) : (
          <>
            <span className="fc-pos">{card.pos}</span>
            <span className="fc-def">{card.def}</span>
            <span className="fc-ex">{card.ex}</span>
            <span className="fc-tr">
              {Object.entries(card.tr).map(([k, v]) => (
                <span key={k}><b>{k.toUpperCase()}</b> {v}</span>
              ))}
            </span>
          </>
        )}
        {seen.seen > 0 && (
          <>
            <span className={'fc-mastery ' + m.level}>{m.label}</span>
            <span className={'lvl fc-level lvl-' + levelTone(level)}>{levelSign(level)}</span>
          </>
        )}
      </button>

      {flipped ? (
        <div className="row-btns study-answer">
          <button className="btn ghost wide" onClick={() => answer(false)}>Again</button>
          <button className="btn primary wide" onClick={() => answer(true)}>Got it</button>
        </div>
      ) : (
        <p className="hint centred">Turn the card over before judging yourself.</p>
      )}
    </div>
  );
}
