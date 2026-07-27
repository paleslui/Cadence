import { useMemo, useRef, useState } from 'react';
import { statKey } from './deck.js';
import { LEVEL_FILTERS, applyResult, filterByLevel, levelCounts, levelOf } from './levels.js';
import { GAMES, MODES, gameById, isJoker, modeLabel, modePool, normaliseArcade, playable, sessionDeck } from './games.js';
import { GameSummary, NotEnough } from './GameSummary.jsx';
import { Test } from './Test.jsx';
import { Type } from './Type.jsx';
import { Cloze } from './Cloze.jsx';
import { Speed } from './Speed.jsx';
import { Survival } from './Survival.jsx';
import { Match } from './Match.jsx';

// The games, by id. Each one gets the same props and speaks the same two words
// back — report() per answer, onEnd() when the run is over — so the shell never
// learns anything about how a particular game works.
const SCREENS = { test: Test, type: Type, cloze: Cloze, speed: Speed, survival: Survival, match: Match };

// modules/vocab/Arcade.jsx — the gaming hall.
//
// One menu, three knobs: which game, which language (or Joker, which crosses
// them), and which words — all of them, or just the ones at a given level. Then
// it hands a game a deck and gets out of the way.
//
// The shell owns the only thing every game shares: recording a result. Levels
// move here and nowhere else, so a new game cannot get the scoring subtly
// wrong, and every run ends on the same summary.
export function Arcade({ stats, onStats, settings, onSettings }) {
  const sel = normaliseArcade(settings.arcade);
  const [session, setSession] = useState(null);   // { game, mode, level, deck, pool, run }
  const [log, setLog] = useState([]);
  const [ended, setEnded] = useState(null);

  // The session's own view of the stats. Saving is async and a game can score
  // several answers a second, so the ref — not the prop — is what levels are
  // computed from mid-run; the prop catches up behind it.
  const statsRef = useRef(stats);
  if (!session && statsRef.current !== stats) statsRef.current = stats;

  // The menu's counts, which have to be right before anything is pressed.
  const pool = useMemo(() => modePool(sel.mode), [sel.mode]);
  const chosen = useMemo(() => filterByLevel(pool, stats, sel.level), [pool, stats, sel.level]);
  const counts = useMemo(() => levelCounts(pool, stats), [pool, stats]);

  function choose(patch) {
    onSettings({ arcade: { ...sel, ...patch } });
  }

  function start(gameId) {
    const gamePool = modePool(sel.mode);
    setSession({
      game: gameId,
      mode: sel.mode,
      level: sel.level,
      pool: gamePool,
      deck: sessionDeck(gamePool, statsRef.current, sel.level),
      run: (session ? session.run : 0) + 1
    });
    setLog([]);
    setEnded(null);
  }

  function quit() {
    setSession(null);
    setLog([]);
    setEnded(null);
  }

  // The one place a level ever moves. Returns the step it took, so a game can
  // show it inline without recomputing anything.
  function report(entry, correct) {
    const from = levelOf(statsRef.current, entry);
    const next = applyResult(statsRef.current, entry, correct);
    statsRef.current = next;
    onStats(next);
    const to = levelOf(next, entry);
    setLog(l => [...l, { key: statKey(entry), w: entry.w, lang: entry.lang, from, to, correct }]);
    return { from, to };
  }

  // A game's best is device-local, like the rest of vocab.settings: it's a
  // property of how you play here, not of the words.
  function recordBest(gameId, value) {
    const bests = settings.bests || {};
    if (!(value > (bests[gameId] || 0))) return false;
    onSettings({ bests: { ...bests, [gameId]: value } });
    return true;
  }

  if (ended) {
    return (
      <GameSummary
        {...ended}
        log={log}
        onAgain={() => start(session.game)}
        onExit={quit}
      />
    );
  }

  if (session) {
    const Game = SCREENS[session.game];
    const can = playable(session.game, session);
    const meta = gameById(session.game);
    return (
      <div className="arcade-play">
        <div className="arcade-playbar">
          <button className="btn tiny" onClick={quit}>← Hall</button>
          <span className="arcade-playmode">
            {meta.label} · {modeLabel(session.mode)}
            {session.level !== 'all' && ` · ${LEVEL_FILTERS.find(f => f.id === session.level).label}`}
          </span>
        </div>
        {can.ok
          ? <Game
              key={session.run}
              deck={session.deck}
              pool={session.pool}
              mode={session.mode}
              joker={isJoker(session.mode)}
              best={(settings.bests || {})[session.game] || 0}
              report={report}
              recordBest={v => recordBest(session.game, v)}
              onEnd={setEnded}
              onExit={quit}
            />
          : <NotEnough why={can.why} onExit={quit} />}
      </div>
    );
  }

  return (
    <div className="arcade">
      <div className="arcade-knobs">
        <p className="knob-label">Mode</p>
        <div className="chips">
          {MODES.map(m => (
            <button
              key={m.id}
              className={'chip' + (sel.mode === m.id ? ' on' : '') + (m.id === 'joker' ? ' joker' : '')}
              onClick={() => choose({ mode: m.id })}
            >{m.label}</button>
          ))}
        </div>
        <p className="hint knob-note">
          {isJoker(sel.mode)
            ? 'Every question crosses two languages, re-rolled as you go.'
            : `Everything in ${modeLabel(sel.mode)} — prompt, answer and the wrong options.`}
        </p>

        <p className="knob-label">Words</p>
        <div className="chips">
          {LEVEL_FILTERS.map(f => {
            const n = f.id === 'all'
              ? pool.length
              : filterByLevel(pool, stats, f.id).length;
            return (
              <button
                key={f.id}
                className={'chip' + (sel.level === f.id ? ' on' : '')}
                disabled={n === 0}
                onClick={() => choose({ level: f.id })}
              >{f.label}<span className="chip-count">{n}</span></button>
            );
          })}
        </div>
        <p className="hint knob-note">
          {chosen.length} word{chosen.length === 1 ? '' : 's'} in play · weakest first
          {counts[3] > 0 && ` · ${counts[3]} at +3`}
        </p>
      </div>

      <div className="arcade-games">
        {GAMES.map(g => {
          const can = playable(g.id, { deck: chosen, pool, mode: sel.mode });
          const best = (settings.bests || {})[g.id];
          return (
            <button
              key={g.id}
              className={'game-card' + (can.ok ? '' : ' off')}
              disabled={!can.ok}
              onClick={() => { choose({ game: g.id }); start(g.id); }}
            >
              <span className="game-name">
                {g.label}
                {best > 0 && <span className="game-best">{best}</span>}
              </span>
              <span className="game-blurb">{can.ok ? g.blurb : can.why}</span>
            </button>
          );
        })}
      </div>

      <p className="hint arcade-foot">
        Right answers push a word up, wrong ones pull it down, −3 to +3. The
        picker leans hard on whatever is lowest.
      </p>
    </div>
  );
}
