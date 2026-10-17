import { useRef, useState } from 'react';
import { ACCENTS, LABELS } from './deck.js';

// The dashboard's Language Weeks panel: whose week it is, today's words in
// that language, today's writing topic under them, and the one decision it
// offers — a different language, for this week only. Language, words and
// topic together are the day's fifteen-minute brief. Presentational: the loader in index.jsx reads the settings
// and hands over what to show, so this paints real content on its first render
// and can be checked as markup. `pending` is the loader still reading: the
// panel's frame without its contents, so the tiles below don't jump.
//
// The picker is a disclosure that opens in the flow of the page rather than a
// floating menu — nothing to position, nothing to clip at a screen edge, and
// every language a full-width target. Picking stores an override for this
// week; the rotation itself is never touched. While a pick is being saved the
// options are disabled but the trigger is not: focus goes back to it after a
// pick, and a disabled button would drop it on the floor.
//
// The topic is a quiet line in the week's colour, part of the same button as
// the words: tapping either opens Lexicon, where Today shows it large. It reads
// in the week's language — unless it is your own (`topicOwn`), which is shown
// as you wrote it and tagged lang="" (unknown): left untagged it would inherit
// the page's English and be read aloud as English whatever it is written in.
export function WeekGlance({
  pending = false, week = '', lang, scheduled, overridden = false, order = [], words = [],
  topic = '', topicOwn = false, busy = false, initialOpen = false, onPick, onOpen
}) {
  const [open, setOpen] = useState(() => !!initialOpen);
  const trigger = useRef(null);

  if (pending) {
    return (
      <section className="week-glance is-pending" aria-hidden="true">
        <div className="eyebrow"><span>This week</span></div>
        <div className="glance-card" />
      </section>
    );
  }

  const close = () => { setOpen(false); trigger.current?.focus(); };
  const onEscape = e => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(); } };
  const label = LABELS[lang] || lang;

  return (
    <section className="week-glance" style={{ '--accent': ACCENTS[lang] }} aria-label={`This week: ${label}`}>
      <div className="eyebrow">
        <span>This week</span>
        <span className="eyebrow-count">{week.split('-')[1] || ''}</span>
      </div>
      <div className="glance-card">
        <div className="glance-top">
          <button
            ref={trigger} type="button"
            className={'glance-pick' + (open ? ' is-open' : '')}
            aria-expanded={open} aria-controls={open ? 'week-glance-menu' : undefined}
            aria-label={`Language this week: ${label}. Change it for this week`}
            aria-busy={busy || undefined}
            onClick={() => setOpen(o => !o)} onKeyDown={onEscape}
          >
            <span className="glance-swatch" aria-hidden="true" />
            <span className="glance-lang" lang={lang}>{label}</span>
            <span className="glance-chev" aria-hidden="true" />
          </button>
          <span className="glance-note">{overridden ? 'this week only' : 'until Sunday'}</span>
        </div>

        {open && (
          <div
            className="glance-menu" id="week-glance-menu" role="group"
            aria-label="Language for this week"
            onKeyDown={onEscape}
          >
            {order.map(l => (
              <button
                key={l} type="button"
                className={'glance-option' + (l === lang ? ' on' : '')}
                style={{ '--chip': ACCENTS[l] }}
                aria-pressed={l === lang}
                disabled={busy}
                onClick={() => { close(); if (l !== lang) onPick?.(l); }}
              >
                <span className="glance-swatch" aria-hidden="true" />
                <span className="glance-option-label" lang={l}>{LABELS[l]}</span>
                {l === scheduled && (
                  <span className="glance-option-hint">{overridden ? 'back to rotation' : 'rotation'}</span>
                )}
              </button>
            ))}
            <p className="glance-menu-hint">Just until Sunday — next week follows the rotation.</p>
          </div>
        )}

        <button type="button" className="glance-words" onClick={onOpen}>
          {words.map(w => (
            <span key={w.w} className="glance-word">
              <span className="glance-w" lang={lang}>{w.w}</span>
              <span className="glance-def" lang={lang}>{w.def}</span>
            </span>
          ))}
          {topic && (
            <span className="glance-topic">
              <span className="glance-topic-label">Today’s topic</span>
              <span className="glance-topic-text" lang={topicOwn ? '' : lang}>{topic}</span>
            </span>
          )}
          <span className="sr-only"> — open Lexicon</span>
        </button>
      </div>
    </section>
  );
}
