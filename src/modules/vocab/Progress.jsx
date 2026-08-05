// modules/vocab/Progress.jsx — seeing yourself improve. Renders
// progressSummary() and nothing else: no scoring, no writes, no new keys.
import { useMemo } from 'react';
import { ACCENTS, LABELS, allEntries } from './deck.js';
import { levelSign, levelTone, MAX_LEVEL, MIN_LEVEL } from './levels.js';
import { dateKey } from './engine.js';
import { progressSummary, studyCalendar } from './progress.js';

const CAL_WEEKS = 12;

export function Progress({ stats, learned }) {
  const todayKey = dateKey();
  const p = useMemo(
    () => progressSummary(allEntries(), stats, learned, todayKey),
    [stats, learned, todayKey]
  );
  const cal = useMemo(
    () => studyCalendar(learned, todayKey, CAL_WEEKS),
    [learned, todayKey]
  );

  const levels = [];
  for (let n = MIN_LEVEL; n <= MAX_LEVEL; n++) levels.push(n);
  const maxCount = Math.max(1, ...levels.map(n => p.distribution[n]));

  return (
    <div className="progress-view">
      <div className="stats card week-stats">
        <div className="stat">
          <span className="k">Known · +3</span>
          <span className={'v' + (p.known > 0 ? ' good' : '')}>{p.known}</span>
        </div>
        <div className="stat"><span className="k">Practised</span><span className="v">{p.practised}/{p.total}</span></div>
        <div className="stat">
          <span className="k">Streak</span>
          <span className="v">{p.streak}{p.streak > 0 ? 'd' : ''}</span>
        </div>
        {p.accuracy !== null && (
          <div className="stat"><span className="k">Accuracy</span><span className="v">{Math.round(p.accuracy * 100)}%</span></div>
        )}
      </div>

      <h3 className="section-h">Where the bank stands</h3>
      {p.practised === 0 && (
        <p className="hint dist-note">Every word starts at 0 — the games move them.</p>
      )}
      <div className="dist">
        {levels.map(n => (
          <div key={n} className={'dist-row lvl-' + levelTone(n)}>
            <span className="lvl">{levelSign(n)}</span>
            <span className="dist-track">
              <span className="dist-bar" style={{ width: `${(p.distribution[n] / maxCount) * 100}%` }} />
            </span>
            <span className="dist-count">{p.distribution[n]}</span>
          </div>
        ))}
      </div>

      <h3 className="section-h">Days studied</h3>
      <div className="study-cal">
        {cal.map((week, i) => (
          <div key={i} className="study-cal-week">
            {week.map(day => (
              <span
                key={day.key}
                className={'study-cell' + (day.on ? ' on' : '') + (day.future ? ' future' : '')}
                title={day.key}
              />
            ))}
          </div>
        ))}
      </div>
      <p className="hint">
        The last {CAL_WEEKS} weeks · {p.daysStudied} day{p.daysStudied === 1 ? '' : 's'} in all
        {p.streak > 1 && ` · ${p.streak} in a row`}.
      </p>

      <h3 className="section-h">By language</h3>
      <ul className="list">
        {p.perLang.map(l => (
          <li key={l.lang} className="plang-row" style={{ '--accent': ACCENTS[l.lang] }}>
            <span className="plang-name">{LABELS[l.lang]}</span>
            <span className="plang-nums">
              <span className={'lvl lvl-' + levelTone(MAX_LEVEL)}>{l.known}</span>
              <span className="plang-note">known</span>
              {l.struggling > 0 && (
                <>
                  <span className={'lvl lvl-' + levelTone(-1)}>{l.struggling}</span>
                  <span className="plang-note">shaky</span>
                </>
              )}
              <span className="plang-of">{l.practised}/{l.total}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
