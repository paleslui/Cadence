import { ACCENTS, LABELS } from './deck.js';
import { ANCHOR_MONDAY, weeksAhead } from './weeks.js';

// "12–18 Oct" in the reader's own style. formatRange where the engine has it
// (every WebView this ships to does); two dates and a dash where it doesn't.
function span(from, to) {
  const f = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short' });
  try { return f.formatRange(from, to); } catch { return `${f.format(from)} – ${f.format(to)}`; }
}

// The Week tab: whose week this is, and the ones after it. It shows and
// decides nothing — the language is the rotation's, or this week's override
// (picked on Today or on the dashboard); the order itself is set on Today.
// Presentational, so it paints its real content on the first render.
export function Week({ today = new Date(), order, override, ahead = 3 }) {
  const [now, ...next] = weeksAhead(today, order, ANCHOR_MONDAY, override, 1 + ahead);
  const label = LABELS[now.lang];
  return (
    <div className="lex-week">
      <section className="lex-week-now" style={{ '--accent': ACCENTS[now.lang] }} aria-labelledby="lex-week-lang">
        <div className="lex-week-when">
          <span>Week {Number(now.key.slice(6))}</span>
          <span>{span(now.monday, now.sunday)}</span>
        </div>
        <h2 className="lex-week-lang" id="lex-week-lang" lang={now.lang}>{label}</h2>
        <p className="lex-week-note">
          {now.overridden
            ? `Changed for this week only — the rotation had ${LABELS[now.scheduled]}. On Monday it carries on.`
            : `The daily words are ${label} until Sunday night.`}
        </p>
      </section>

      <div className="eyebrow">Coming up</div>
      <ol className="lex-week-list">
        {next.map(w => (
          <li key={w.key} className="lex-week-row" style={{ '--accent': ACCENTS[w.lang] }}>
            <span className="lex-week-swatch" aria-hidden="true" />
            <span className="lex-week-row-lang" lang={w.lang}>{LABELS[w.lang]}</span>
            <span className="lex-week-row-when">{span(w.monday, w.sunday)}</span>
          </li>
        ))}
      </ol>
      <p className="hint">
        Each Monday the next language takes over — {order.map(l => LABELS[l]).join(' → ')},
        then round again. The order is set on the Today tab.
      </p>
    </div>
  );
}
