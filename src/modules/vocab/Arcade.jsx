import { useMemo, useRef, useState } from 'react';
import { ACCENTS, LABELS, statKey } from './deck.js';
import { LEVEL_FILTERS, applyResult, filterByLevel, levelCounts, levelOf } from './levels.js';
import { GAMES, MATCH_SIZES, MODES, gameById, isJoker, modeLabel, modePool, normaliseArcade, normaliseClozeHard, normaliseMatchPairs, playable, sessionDeck } from './games.js';
import { GameSummary, NotEnough } from './GameSummary.jsx';
import { Learn } from './Learn.jsx';
import { Test } from './Test.jsx';
import { Type } from './Type.jsx';
import { Cloze } from './Cloze.jsx';
import { Speed } from './Speed.jsx';
import { Survival } from './Survival.jsx';
import { Match } from './Match.jsx';
import { Seed } from './Seed.jsx';

// The games, by id. Each one gets the same props and speaks the same two words
// back — report() per answer, onEnd() when the run is over — so the shell never
// learns anything about how a particular game works.
const SCREENS = { learn: Learn, test: Test, type: Type, cloze: Cloze, speed: Speed, survival: Survival, match: Match, seed: Seed };

// The rail's shorthand for each game — one glyph, no image files, so the build
// stays a single index.html. Purely decoration: the name is always beside it.
// U+FE0E asks for the text form of the two that would otherwise arrive as
// colour emoji, which would be the only colour on the screen not coming from
// the language.
// Learn's is a fleuron — the printer's mark for "start reading here".
// Seed's is a small solid triangle: a beginning that carries on.
const GLYPHS = {
  learn: '❧', test: '◧', type: '⌨︎', cloze: '▭', speed: '⚡︎', survival: '♥︎', match: '⧉', seed: '▸'
};

// What a game's personal best actually counts. Only the three games that keep
// one appear here; the rest show the words in play and nothing else, because a
// stat readout with no stat behind it is worse than a gap.
const BESTS = {
  speed: { label: 'Best run', unit: '' },
  survival: { label: 'Best streak', unit: '' },
  match: { label: 'Best spare', unit: 's' }
};

// The table's colour. Every language keeps its Lexicon accent; Joker takes the
// danger red. Handed to CSS as --lang, and everything tinted is a color-mix of
// it — so switching language re-tints the hero, the Play button, the selected
// game tile and the level chips in one assignment.
const langColour = mode => (isJoker(mode) ? 'var(--danger)' : ACCENTS[mode] || 'var(--brass)');

// "ital", "deut", "engl", "fran" — the card's small print, read off the real
// labels rather than a second list that could drift from them.
const cardTag = mode => (isJoker(mode) ? 'joker' : (LABELS[mode] || mode).slice(0, 4).toLowerCase());
const cardFace = mode => (isJoker(mode) ? '◆' : mode.toUpperCase());

// modules/vocab/Arcade.jsx — the gaming hall.
//
// One menu, three knobs: which game, which language (or Joker, which crosses
// them), and which words — all of them, or just the ones at a given level. Then
// it hands a game a deck and gets out of the way.
//
// The menu is laid out as a dealer's shoe: the language cards stack down the
// left, the chosen one deals the table on the right — the featured game, its
// stats and the Play button — and the rack of games runs under it. The three
// knobs are unchanged; only where they sit is. Selecting a game no longer
// starts it, so the hero can say what it is before you commit to a run — and
// a game with a setting of its own — Match's grid size, Cloze's grade — puts
// it there, in the hero, where it is read as part of what you are about to
// play. Both are built into the game's first render, so neither could live
// inside the round without restarting it.
//
// The shell owns the only thing every game shares: recording a result. Levels
// move here and nowhere else, so a new game cannot get the scoring subtly
// wrong, and every run ends on the same summary.
export function Arcade({ stats, onStats, settings, onSettings }) {
  const sel = normaliseArcade(settings.arcade);
  // Match's own knob. It lives beside the other three rather than inside the
  // game because the grid is built on the game's first render — a toggle in
  // the round would either do nothing or restart it.
  const matchPairs = normaliseMatchPairs(settings.matchPairs);
  // Cloze's grade, chosen here for the same reason: the rounds are built on the
  // game's first render, and a difficulty that changed mid-run would be two
  // games sharing one score.
  const clozeHard = normaliseClozeHard(settings.clozeHard);
  const [session, setSession] = useState(null);   // { game, mode, level, pairs, hard, deck, pool, run }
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
      pairs: matchPairs,
      hard: clozeHard,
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
  //
  // `delta` is optional and almost never passed: a game that says nothing gets
  // the original ±1. Type and Cloze pass one when a hint was taken, worked out
  // by tipDelta() in games.js — the shell relays it, it never invents one.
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
      <div className="arcade-play" style={{ '--lang': langColour(session.mode) }}>
        <GameSummary
          {...ended}
          log={log}
          onAgain={() => start(session.game)}
          onExit={quit}
        />
      </div>
    );
  }

  if (session) {
    const Game = SCREENS[session.game];
    const can = playable(session.game, session);
    const meta = gameById(session.game);
    return (
      <div className="arcade-play" style={{ '--lang': langColour(session.mode) }}>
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
              pairs={session.pairs}
              hard={session.hard}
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

  // The menu: a shoe of language cards on the left, the featured game on the
  // right, the rest of the rack under it. One colour runs through all of it.
  const featured = gameById(sel.game) || GAMES[0];
  const can = playable(featured.id, { deck: chosen, pool, mode: sel.mode, pairs: matchPairs });
  const best = (settings.bests || {})[featured.id];
  const bestStat = BESTS[featured.id];
  const levelLabel = LEVEL_FILTERS.find(f => f.id === sel.level).label;

  return (
    <div className="arcade" style={{ '--lang': langColour(sel.mode) }}>
      <div className="shoe-wrap">
        <div className="shoe">
          {MODES.map(m => (
            <button
              key={m.id}
              type="button"
              className={'shoe-card' + (sel.mode === m.id ? ' on' : '') + (isJoker(m.id) ? ' joker' : '')}
              style={{ '--lang': langColour(m.id) }}
              aria-pressed={sel.mode === m.id}
              title={m.label}
              onClick={() => choose({ mode: m.id })}
            >
              <span className="shoe-face">{cardFace(m.id)}</span>
              <span className="shoe-tag">{cardTag(m.id)}</span>
            </button>
          ))}
        </div>

        <div className="arcade-hero">
          <p className="hero-eyebrow">{modeLabel(sel.mode)} · {levelLabel}</p>
          <h3 className="hero-title">{featured.label}</h3>
          <p className="hero-desc">{featured.blurb}</p>
          <div className="hero-meta">
            {bestStat && (
              <div>
                <div className="k">{bestStat.label}</div>
                <div className={'v' + (best > 0 ? ' good' : '')}>
                  {best > 0 ? best + bestStat.unit : '—'}
                </div>
              </div>
            )}
            <div>
              <div className="k">In play</div>
              <div className="v">{chosen.length}</div>
            </div>
          </div>
          {featured.id === 'cloze' && (
            <div className="hero-knob">
              <span className="hero-knob-label">Clue</span>
              <div className="chips">
                {[[false, 'Meaning'], [true, 'Hard']].map(([v, label]) => (
                  <button
                    key={label}
                    type="button"
                    className={'chip' + (clozeHard === v ? ' on' : '')}
                    aria-pressed={clozeHard === v}
                    onClick={() => clozeHard !== v && onSettings({ clozeHard: v })}
                  >{label}</button>
                ))}
              </div>
            </div>
          )}
          {featured.id === 'match' && (
            <div className="hero-knob">
              <span className="hero-knob-label">Pairs</span>
              <div className="chips">
                {MATCH_SIZES.map(n => (
                  <button
                    key={n}
                    type="button"
                    className={'chip' + (matchPairs === n ? ' on' : '')}
                    aria-pressed={matchPairs === n}
                    aria-label={`${n} pairs`}
                    onClick={() => n !== matchPairs && onSettings({ matchPairs: n })}
                  >{n}</button>
                ))}
              </div>
            </div>
          )}
          <button className="hero-play" disabled={!can.ok} onClick={() => start(featured.id)}>
            Play →
          </button>
          {!can.ok && <p className="hint hero-why">{can.why}</p>}
        </div>
      </div>

      <div className="game-rail">
        {GAMES.map(g => {
          const ok = playable(g.id, { deck: chosen, pool, mode: sel.mode, pairs: matchPairs }).ok;
          return (
            <button
              key={g.id}
              type="button"
              className={'rail-tile' + (sel.game === g.id ? ' on' : '') + (ok ? '' : ' off')}
              aria-pressed={sel.game === g.id}
              onClick={() => choose({ game: g.id })}
            >
              <span className="rail-glyph">{GLYPHS[g.id] || '◆'}</span>
              <span className="rail-name">{g.label}</span>
            </button>
          );
        })}
      </div>

      <div className="chips arcade-levels">
        {LEVEL_FILTERS.map(f => {
          const n = f.id === 'all' ? pool.length : filterByLevel(pool, stats, f.id).length;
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

      <p className="hint arcade-foot">
        {isJoker(sel.mode)
          ? 'Every question crosses two languages, re-rolled as you go.'
          : `Everything in ${modeLabel(sel.mode)} — prompt, answer and the wrong options.`}
        {' '}Weakest words come round first{counts[3] > 0 ? `, and ${counts[3]} are at +3` : ''}.
      </p>
    </div>
  );
}
