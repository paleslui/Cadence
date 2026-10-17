// modules/vocab/topics.js — Writing topics: what today's fifteen minutes are about.
//
// Seven topics, one per day of the week, Monday the first. They do NOT rotate:
// Monday is always the report, Sunday always the reflection — the weekday
// alone decides. What changes is the language a topic is shown in: the WEEK's
// (weeks.js, effectiveLanguage), so it always reads in the language you are
// writing that week. The week's language, the day's words and the day's topic
// together are the whole brief.
//
// Every default exists in all four languages. A topic you rewrite is yours: it
// is shown exactly as you wrote it, in every week whatever that week's
// language — never translated, never touched. Those rewrites (`overrides`,
// { 0..6: text }, index 0 = Monday) are the only stored thing, device-local in
// vocab.settings like the rotation order; nothing here syncs.
//
// Pure: no React, no storage, no clock unless one is asked for. The weekday
// comes from weeks.js, the same local calendar day and the same Monday the
// weeks turn over on.
import { weekdayIndex } from './weeks.js';

export { weekdayIndex };

/**
 * THE DEFAULTS — index 0 Monday … 6 Sunday, each in all four languages. One
 * kind of text a day, each sized for fifteen minutes, so a week of them works
 * through the range: report, story, argument, description, opinion, message,
 * reflection. Informal throughout (du / tu / you). French keeps its
 * non-breaking space before `:` and `?`, so a line never wraps before one.
 * Frozen: an override is stored beside them, never written into them.
 */
export const DEFAULT_TOPICS = Object.freeze([
  {   // Monday — report
    it: 'Scrivi un breve resoconto di questi ultimi giorni.',
    de: 'Schreibe einen kurzen Bericht über deine letzten Tage.',
    en: 'Write a short report on the past few days.',
    fr: 'Écris un court compte rendu de ces derniers jours.'
  },
  {   // Tuesday — story
    it: 'Racconta una breve storia, inventata o vissuta.',
    de: 'Erzähle eine kleine Geschichte – erfunden oder erlebt.',
    en: 'Tell a short story — true or made up.',
    fr: 'Raconte une petite histoire, inventée ou vécue.'
  },
  {   // Wednesday — argument
    it: 'Discuti brevemente una tesi: i pro e i contro di qualcosa.',
    de: 'Erörtere kurz eine These: Vor- und Nachteile von etwas.',
    en: 'Pick a claim and weigh up the arguments for and against.',
    fr: 'Discute brièvement une thèse\u00a0: pèse le pour et le contre.'
  },
  {   // Thursday — description
    it: 'Descrivi con precisione un luogo, una persona o un oggetto.',
    de: 'Beschreibe genau einen Ort, eine Person oder ein Objekt.',
    en: 'Describe a place, a person or an object in detail.',
    fr: 'Décris avec précision un lieu, une personne ou un objet.'
  },
  {   // Friday — opinion
    it: 'Che cosa pensi di un tema d’attualità? Spiega brevemente perché.',
    de: 'Was denkst du über ein aktuelles Thema? Begründe kurz.',
    en: 'What do you think about a current issue? Briefly give your reasons.',
    fr: 'Que penses-tu d’un sujet d’actualité\u202f? Justifie brièvement.'
  },
  {   // Saturday — message
    it: 'Scrivi un breve messaggio a qualcuno.',
    de: 'Schreibe eine kurze Nachricht an jemanden.',
    en: 'Write a short message to someone.',
    fr: 'Écris un court message à quelqu’un.'
  },
  {   // Sunday — reflection
    it: 'Rifletti: che cosa hai imparato o provato questa settimana?',
    de: 'Reflektiere: Was hast du diese Woche gelernt oder gefühlt?',
    en: 'Look back: what did you learn or feel this week?',
    fr: 'Fais le point\u00a0: qu’as-tu appris ou ressenti cette semaine\u202f?'
  }
].map(t => Object.freeze(t)));

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// A record as JSON or a caller writes one: a plain object or an array. Not a
// String wrapper (whose characters would read as days), a Date, a Map.
const isRecord = v => v !== null && typeof v === 'object'
  && (Array.isArray(v) || [Object.prototype, null].includes(Object.getPrototypeOf(v)));
const filled = v => typeof v === 'string' && v.trim() !== '';
const DAY_KEY = /^[0-6]$/;           // '0'…'6' exactly: not '07', not '1.0', not ' 1'
const LANG_KEY = /^[a-z]{2,3}$/;     // a language code, as words.json spells them

/**
 * The language the settings fields show a default in, before you change it —
 * readable, and the same every week. Text still identical to that is the
 * default left alone, not a rewrite (withOverride).
 */
export const FIELD_LANG = 'en';

/**
 * The rewrites as read from storage, made safe: only days 0–6, only text that
 * has something in it — a blank or whitespace-only field is not a rewrite, it
 * is the default. The text itself is kept exactly as written. Anything else
 * (null, a string, a number, an unknown key) is dropped, so garbage yields {}.
 */
export function normaliseOverrides(raw) {
  const out = {};
  if (!isRecord(raw)) return out;
  for (const k of Object.keys(raw)) {
    const v = raw[k];                // read once: what is checked is what is kept
    if (DAY_KEY.test(k) && filled(v)) out[k] = v;
  }
  return out;
}

/**
 * A topics table made whole: always seven days, each an object of language →
 * text. A day keeps the variants it has (any language code, non-blank text);
 * a day with none — missing, blank, not an object — is that day's default. A
 * day that lacks only some languages keeps the gap: topicForDay falls back to
 * its English for those. Takes an array or an object keyed 0–6.
 */
export function normaliseTopics(raw) {
  return DEFAULT_TOPICS.map((fallback, i) => {
    const day = isRecord(raw) && own(raw, i) ? raw[i] : null;
    const out = {};
    if (isRecord(day)) {
      for (const l of Object.keys(day)) {
        const v = day[l];
        if (LANG_KEY.test(l) && filled(v)) out[l] = v;
      }
    }
    return Object.keys(out).length ? out : { ...fallback };
  });
}

/**
 * The topic to show for `date`, in `lang` — the week's effective language. A
 * rewrite for that weekday wins, word for word; otherwise the day's topic in
 * `lang`, or in English where it has no such variant. '' for a non-date (no
 * weekday to ask about) or a day with neither.
 */
export function topicForDay(date = new Date(), lang = 'en', topics = DEFAULT_TOPICS, overrides = {}) {
  const i = weekdayIndex(date);
  if (!Number.isFinite(i)) return '';
  const mine = normaliseOverrides(overrides)[i];
  if (mine) return mine;
  const day = normaliseTopics(topics)[i];
  // own keys only: a `lang` of 'constructor' must not find Object.prototype's
  return (own(day, lang) && day[lang]) || (own(day, 'en') && day.en) || '';
}

/**
 * The rewrites after day `index`'s field has been set to `text`. Kept exactly
 * as typed — or dropped, the day back on its default, when the text is blank
 * or is still, word for word, the default the field showed (that day's topic
 * in FIELD_LANG): leaving the field alone must not freeze its English for
 * every week. Anything else is yours, even another language's default — type
 * the German and the German is what every week shows. An index outside 0–6
 * changes nothing.
 */
export function withOverride(overrides, index, text, topics = DEFAULT_TOPICS) {
  const out = normaliseOverrides(overrides);
  const i = typeof index === 'number' ? index
    : typeof index === 'string' && DAY_KEY.test(index) ? Number(index) : NaN;   // not Number(): null is 0
  if (!Number.isInteger(i) || i < 0 || i > 6) return out;
  const t = typeof text === 'string' ? text : '';
  const shown = normaliseTopics(topics)[i];
  const untouched = own(shown, FIELD_LANG) && shown[FIELD_LANG].trim() === t.trim();
  if (!t.trim() || untouched) delete out[i];
  else out[i] = t;
  return out;
}
