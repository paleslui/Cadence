#!/usr/bin/env node
// Unit test for the writing topics (src/modules/vocab/topics.js): seven daily
// topics, Monday = 0 … Sunday = 6, fixed to the weekday (no rotation), shown in
// the week's language, each day replaceable word for word by your own text.
//
// Run:  node scripts/test-writing-topics.mjs
// topics.js and weeks.js are dependency-free ESM, so plain node is enough. The
// weekday is a local calendar day, so run it in more than one zone:
//   for tz in UTC Europe/London Europe/Zurich America/New_York Pacific/Auckland America/Nuuk \
//       Asia/Kathmandu America/St_Johns Pacific/Kiritimati Pacific/Pago_Pago \
//       America/Santiago America/Havana Australia/Lord_Howe Asia/Tehran \
//       Europe/Moscow America/Sao_Paulo America/Mexico_City; do
//     TZ=$tz node scripts/test-writing-topics.mjs || break; done
// The last block re-runs every one of these zones in-process as well, so a
// single run in any zone covers them all.
import {
  DEFAULT_TOPICS, FIELD_LANG, normaliseOverrides, normaliseTopics, topicForDay, weekdayIndex, withOverride
} from '../src/modules/vocab/topics.js';
import {
  ANCHOR_MONDAY, DEFAULT_ORDER, effectiveLanguage, overrideFor, weekStartMonday, weekdayIndex as weeksWeekday
} from '../src/modules/vocab/weeks.js';

let failures = 0;
let passes = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passes++; return; }
  failures++;
  console.error(`FAIL  ${name}\n      expected ${e}\n      got      ${a}`);
}
function ok(name, cond) { check(name, !!cond, true); }

// Local wall-clock instants, built from calendar parts: "Sunday 23:59" is
// Sunday 23:59 wherever the test runs.
const at = (y, m, d, hh = 12, mi = 0, ss = 0, ms = 0) => new Date(y, m - 1, d, hh, mi, ss, ms);
const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const LANGS = ['it', 'de', 'en', 'fr'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// --- an independent reference ------------------------------------------------
// Days from the civil date (Howard Hinnant's algorithm), with no Date object,
// so the reference cannot share a time-zone bug with the code under test.
function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
const refWeekday = (y, m, d) => ((daysFromCivil(y, m, d) + 3) % 7 + 7) % 7;   // Mon = 0; day 0 was a Thursday

// --- the defaults ------------------------------------------------------------
{
  check('seven topics', DEFAULT_TOPICS.length, 7);
  ok('each one in exactly the four languages',
    DEFAULT_TOPICS.every(t => JSON.stringify(Object.keys(t).sort()) === JSON.stringify([...LANGS].sort())));
  ok('every variant has text', DEFAULT_TOPICS.every(t => LANGS.every(l => typeof t[l] === 'string' && t[l].trim() === t[l] && t[l].length > 10)));
  for (const l of LANGS) check(`no two days share a topic (${l})`, new Set(DEFAULT_TOPICS.map(t => t[l])).size, 7);
  ok('frozen, the list and every day', Object.isFrozen(DEFAULT_TOPICS) && DEFAULT_TOPICS.every(Object.isFrozen));
  // every one of the 28, word for word, Monday first: a translation slipped
  // onto the wrong day, or a day turned into another kind of text, fails here.
  // The German is the brief's own wording (Tuesday's dash set as a German one).
  check('the defaults, word for word, in the brief’s order: report, story, argument, description, opinion, message, reflection',
    DEFAULT_TOPICS, [
      { it: 'Scrivi un breve resoconto di questi ultimi giorni.',
        de: 'Schreibe einen kurzen Bericht über deine letzten Tage.',
        en: 'Write a short report on the past few days.',
        fr: 'Écris un court compte rendu de ces derniers jours.' },
      { it: 'Racconta una breve storia, inventata o vissuta.',
        de: 'Erzähle eine kleine Geschichte – erfunden oder erlebt.',
        en: 'Tell a short story — true or made up.',
        fr: 'Raconte une petite histoire, inventée ou vécue.' },
      { it: 'Discuti brevemente una tesi: i pro e i contro di qualcosa.',
        de: 'Erörtere kurz eine These: Vor- und Nachteile von etwas.',
        en: 'Pick a claim and weigh up the arguments for and against.',
        fr: 'Discute brièvement une thèse : pèse le pour et le contre.' },
      { it: 'Descrivi con precisione un luogo, una persona o un oggetto.',
        de: 'Beschreibe genau einen Ort, eine Person oder ein Objekt.',
        en: 'Describe a place, a person or an object in detail.',
        fr: 'Décris avec précision un lieu, une personne ou un objet.' },
      { it: 'Che cosa pensi di un tema d’attualità? Spiega brevemente perché.',
        de: 'Was denkst du über ein aktuelles Thema? Begründe kurz.',
        en: 'What do you think about a current issue? Briefly give your reasons.',
        fr: 'Que penses-tu d’un sujet d’actualité ? Justifie brièvement.' },
      { it: 'Scrivi un breve messaggio a qualcuno.',
        de: 'Schreibe eine kurze Nachricht an jemanden.',
        en: 'Write a short message to someone.',
        fr: 'Écris un court message à quelqu’un.' },
      { it: 'Rifletti: che cosa hai imparato o provato questa settimana?',
        de: 'Reflektiere: Was hast du diese Woche gelernt oder gefühlt?',
        en: 'Look back: what did you learn or feel this week?',
        fr: 'Fais le point : qu’as-tu appris ou ressenti cette semaine ?' }
    ]);
  ok('informal throughout: du, tu, never Sie, vous or Lei',
    DEFAULT_TOPICS.every(t => !/\b(Sie|Ihr|Ihre|Ihren|Ihnen)\b/.test(t.de)
      && !/\b(vous|votre|vos)\b|ez\b/i.test(t.fr) && !/\b(Lei|Suo|Sua|Suoi)\b/.test(t.it)));
  ok('French keeps a non-breaking space before : and ?',
    DEFAULT_TOPICS.every(t => !/[^  ][:?]/.test(t.fr)));
  ok('and no other language has one', DEFAULT_TOPICS.every(t => ['it', 'de', 'en'].every(l => !/[  ]/.test(t[l]))));
  ok('typographic apostrophes only', DEFAULT_TOPICS.every(t => LANGS.every(l => !t[l].includes("'"))));
}

// --- weekdayIndex ------------------------------------------------------------
{
  // the week of 12–18 October 2026 (ISO 2026-W42), and the one after
  check('Monday … Sunday → 0 … 6', [12, 13, 14, 15, 16, 17, 18].map(d => weekdayIndex(at(2026, 10, d))), [0, 1, 2, 3, 4, 5, 6]);
  check('the next Monday → 0 again', weekdayIndex(at(2026, 10, 19)), 0);
  check('Sunday 23:59 → 6', weekdayIndex(at(2026, 10, 18, 23, 59)), 6);
  check('Sunday 23:59:59.999 → 6', weekdayIndex(at(2026, 10, 18, 23, 59, 59, 999)), 6);
  check('Monday 00:00 → 0', weekdayIndex(at(2026, 10, 19, 0, 0)), 0);
  check('Monday 00:01 → 0', weekdayIndex(at(2026, 10, 19, 0, 1)), 0);
  check('Saturday 00:00 → 5, Saturday 23:59 → 5', [weekdayIndex(at(2026, 10, 17, 0)), weekdayIndex(at(2026, 10, 17, 23, 59))], [5, 5]);
  check('a date key reads as that calendar day', ['2026-10-12', '2026-10-18', '2026-10-19'].map(weekdayIndex), [0, 6, 0]);
  check('so does the date part of an ISO string', weekdayIndex('2026-10-18T23:59:00.000Z'), 6);
  check('a timestamp is read as its local day', weekdayIndex(at(2026, 10, 15, 8).getTime()), 3);
  check('across a year end: Thu 31 Dec 2026, Fri 1 Jan 2027', [weekdayIndex(at(2026, 12, 31)), weekdayIndex(at(2027, 1, 1))], [3, 4]);
  check('a leap day: Thu 29 Feb 2024', weekdayIndex(at(2024, 2, 29)), 3);
  ok('a non-date is NaN', [new Date(NaN), 'not a date', {}].every(x => Number.isNaN(weekdayIndex(x))));
  check('no date means today', weekdayIndex(), (new Date().getDay() + 6) % 7);
  ok('an empty string is a non-date, not today', Number.isNaN(weekdayIndex('')));
  check('timestamp 0 is the epoch’s own local day, not today', weekdayIndex(0), (new Date(0).getDay() + 6) % 7);
  check('before 1970: Thu 25 Dec 1969, Sun 28 Dec 1969, Mon 1 Jan 1900',
    [at(1969, 12, 25), at(1969, 12, 28), at(1900, 1, 1)].map(weekdayIndex), [3, 6, 0]);
  check('far back, on the proleptic Gregorian calendar Date uses: 14 Oct 1066', weekdayIndex(new Date(1066, 9, 14, 12)), refWeekday(1066, 10, 14));
  check('…and as date keys', ['1969-12-28', '1900-01-01'].map(weekdayIndex), [6, 0]);
  check('null means today too, as everywhere in weeks.js', weekdayIndex(null), (new Date().getDay() + 6) % 7);
  ok('it is weeks.js’s own, re-exported', weekdayIndex === weeksWeekday);
  // agrees with the week the rest of the app starts on Monday: the index is
  // exactly the number of calendar days since weekStartMonday — every day of
  // 1967–1970 (negative day numbers) and 2025–2028, against the reference too
  let bad = 0;
  for (let i = 0; i < 8 * 366; i++) {
    const d = i < 4 * 366 ? at(1967, 1, 1 + i, 9) : at(2025, 1, 1 + i - 4 * 366, 9);
    const monday = weekStartMonday(d);
    const days = daysFromCivil(d.getFullYear(), d.getMonth() + 1, d.getDate())
      - daysFromCivil(monday.getFullYear(), monday.getMonth() + 1, monday.getDate());
    if (weekdayIndex(d) !== days || days !== refWeekday(d.getFullYear(), d.getMonth() + 1, d.getDate())
      || weekdayIndex(d) !== (d.getDay() + 6) % 7) bad++;
  }
  check('eight years: the index is the days since weekStartMonday, and the reference’s', bad, 0);
}

// --- topicForDay ---------------------------------------------------------------
{
  // each weekday, each language: that day's default in that language
  for (let i = 0; i < 7; i++) {
    const d = at(2026, 10, 12 + i, 10);
    check(`${DAYS[i]}: its own topic, in each language`, LANGS.map(l => topicForDay(d, l)), LANGS.map(l => DEFAULT_TOPICS[i][l]));
  }
  check('no rotation: the same weekday, weeks apart, is the same topic',
    [at(2026, 10, 14), at(2026, 10, 21), at(2027, 3, 3), at(2019, 5, 1)].map(d => topicForDay(d, 'en')),
    Array(4).fill(DEFAULT_TOPICS[2].en));

  // in the WEEK's language — effectiveLanguage, the rotation or this week's swap
  const SAT = at(2026, 10, 17, 9);          // 2026-W42: Italian
  const MON = at(2026, 10, 19, 9);          // 2026-W43: German
  check('Saturday of the Italian week: the message topic, in Italian',
    topicForDay(SAT, effectiveLanguage(SAT)), DEFAULT_TOPICS[5].it);
  check('Monday of the German week: the report topic, in German',
    topicForDay(MON, effectiveLanguage(MON)), DEFAULT_TOPICS[0].de);
  const swap = overrideFor('fr', SAT);
  check('this week swapped to French: the topic follows it',
    topicForDay(SAT, effectiveLanguage(SAT, DEFAULT_ORDER, ANCHOR_MONDAY, swap)), DEFAULT_TOPICS[5].fr);
  check('another order: its language opens the anchor week, and the topic with it',
    topicForDay(SAT, effectiveLanguage(SAT, ['en', 'fr', 'it', 'de'])), DEFAULT_TOPICS[5].en);
  // over two months of days: the topic is always the weekday's, in the week's language
  let wrong = 0;
  for (let i = 0; i < 63; i++) {
    const d = at(2026, 10, 12 + i, 18);
    const lang = effectiveLanguage(d);
    const ref = DEFAULT_TOPICS[refWeekday(d.getFullYear(), d.getMonth() + 1, d.getDate())][lang];
    if (topicForDay(d, lang) !== ref) wrong++;
  }
  check('nine weeks: weekday picks the topic, week picks the language', wrong, 0);

  // your own text replaces exactly that day, word for word, in every language
  const mine = { 2: '  Pro & contra: <Homeoffice>?\nZwei Absätze.  ' };
  const WED = at(2026, 10, 14);
  check('a rewrite wins on its day, exactly as written', topicForDay(WED, 'it', DEFAULT_TOPICS, mine), mine[2]);
  check('…in every language: never translated', LANGS.map(l => topicForDay(WED, l, DEFAULT_TOPICS, mine)), Array(4).fill(mine[2]));
  check('…and in every week', [at(2026, 10, 21), at(2026, 10, 28), at(2027, 6, 2)].map(d => topicForDay(d, effectiveLanguage(d), DEFAULT_TOPICS, mine)), Array(3).fill(mine[2]));
  check('the other six days keep their defaults',
    [0, 1, 3, 4, 5, 6].map(i => topicForDay(at(2026, 10, 12 + i), 'fr', DEFAULT_TOPICS, mine)),
    [0, 1, 3, 4, 5, 6].map(i => DEFAULT_TOPICS[i].fr));
  check('string keys work like numbers (a JSON round trip)',
    topicForDay(WED, 'de', DEFAULT_TOPICS, JSON.parse(JSON.stringify(mine))), mine[2]);
  check('a blank rewrite is the default', topicForDay(WED, 'de', DEFAULT_TOPICS, { 2: '   ' }), DEFAULT_TOPICS[2].de);
  check('an empty one too', topicForDay(WED, 'de', DEFAULT_TOPICS, { 2: '' }), DEFAULT_TOPICS[2].de);
  check('garbage rewrites are ignored', topicForDay(WED, 'de', DEFAULT_TOPICS, 'nope'), DEFAULT_TOPICS[2].de);
  check('a non-string rewrite is ignored', topicForDay(WED, 'de', DEFAULT_TOPICS, { 2: 42 }), DEFAULT_TOPICS[2].de);
  check('a rewrite for another day does not leak', topicForDay(WED, 'de', DEFAULT_TOPICS, { 3: 'Thursday’s' }), DEFAULT_TOPICS[2].de);
  check('all seven rewritten: each day its own',
    DAYS.map((_, i) => topicForDay(at(2026, 10, 12 + i), 'it', DEFAULT_TOPICS, Object.fromEntries(DAYS.map((n, j) => [j, n])))), DAYS);

  // a missing language falls back to English
  const partial = DEFAULT_TOPICS.map(t => ({ en: t.en, de: t.de }));
  check('no French variant → the English', topicForDay(WED, 'fr', partial), DEFAULT_TOPICS[2].en);
  check('an existing variant is still used', topicForDay(WED, 'de', partial), DEFAULT_TOPICS[2].de);
  check('a blank variant counts as missing', topicForDay(WED, 'it', DEFAULT_TOPICS.map(t => ({ ...t, it: '  ' }))), DEFAULT_TOPICS[2].en);
  check('a language nobody has → the English', topicForDay(WED, 'es'), DEFAULT_TOPICS[2].en);
  check('a language named like Object.prototype’s members → the English, never a function',
    ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf'].map(l => topicForDay(WED, l)), Array(5).fill(DEFAULT_TOPICS[2].en));
  check('no language given → the English', topicForDay(WED), DEFAULT_TOPICS[2].en);
  check('a day with neither the language nor English → nothing', topicForDay(WED, 'fr', DEFAULT_TOPICS.map(() => ({ de: 'x' }))), '');
  check('a rewrite still wins over a partial table', topicForDay(WED, 'fr', partial, { 2: 'mine' }), 'mine');
  check('a garbage table is the defaults', topicForDay(WED, 'it', null), DEFAULT_TOPICS[2].it);
  check('a non-date has no topic', [topicForDay(new Date(NaN), 'en'), topicForDay('garbage', 'en', DEFAULT_TOPICS, { 0: 'x' })], ['', '']);
  check('no date means today', topicForDay(undefined, 'en'), DEFAULT_TOPICS[(new Date().getDay() + 6) % 7].en);
}

// --- normaliseOverrides -----------------------------------------------------------
{
  for (const junk of [undefined, null, 0, 1, true, 'a string', () => {}, Symbol('s')]) {
    check(`garbage → {} (${typeof junk})`, normaliseOverrides(junk), {});
  }
  check('days 0–6 with text are kept', normaliseOverrides({ 0: 'a', 6: 'g' }), { 0: 'a', 6: 'g' });
  check('the text exactly as written — no trimming', normaliseOverrides({ 1: '  two\nlines  ' }), { 1: '  two\nlines  ' });
  check('empty and whitespace-only strings are not rewrites', normaliseOverrides({ 0: '', 1: '   ', 2: '\n\t', 3: 'kept' }), { 3: 'kept' });
  check('non-strings are dropped', normaliseOverrides({ 0: 42, 1: null, 2: ['x'], 3: { de: 'x' }, 4: true, 5: 'kept' }), { 5: 'kept' });
  check('keys outside 0–6 are dropped', normaliseOverrides({ 7: 'x', '-1': 'x', 10: 'x', foo: 'x', 2: 'kept' }), { 2: 'kept' });
  check('look-alike keys are dropped', normaliseOverrides({ '01': 'x', '1.0': 'x', ' 1': 'x', '1 ': 'x', 'Infinity': 'x' }), {});
  check('a JSON __proto__ key is just dropped', normaliseOverrides(JSON.parse('{"__proto__": {"0": "x"}, "1": "kept"}')), { 1: 'kept' });
  ok('…and pollutes nothing', ({})[0] === undefined && Object.prototype[0] === undefined);
  check('an array reads index → day', normaliseOverrides(['mon', '', 'wed']), { 0: 'mon', 2: 'wed' });
  check('a sparse one too', normaliseOverrides([, , , 'thu']), { 3: 'thu' }); // eslint-disable-line no-sparse-arrays
  check('an inherited key is not an own rewrite', normaliseOverrides(Object.create({ 0: 'inherited' })), {});
  check('a String wrapper is not a record of days', normaliseOverrides(new String('abc')), {}); // eslint-disable-line no-new-wrappers
  check('nor a Date or a Map', [normaliseOverrides(new Date()), normaliseOverrides(new Map([[0, 'x']]))], [{}, {}]);
  check('a prototype-less object is fine', normaliseOverrides(Object.assign(Object.create(null), { 4: 'fri' })), { 4: 'fri' });
  let reads = 0;
  check('a value is read once: what passes the check is what is kept',
    normaliseOverrides({ get 1() { return reads++ ? 42 : 'tue'; } }), { 1: 'tue' });
  const given = { 0: 'a', 1: '', 9: 'x' };
  normaliseOverrides(given);
  check('the input is not mutated', given, { 0: 'a', 1: '', 9: 'x' });
  const out = normaliseOverrides(given);
  out[3] = 'y';
  check('the output is a fresh object', given, { 0: 'a', 1: '', 9: 'x' });
  const clean = { 0: 'a', 4: 'e' };
  check('already clean → the same contents', normaliseOverrides(clean), clean);
  check('idempotent', normaliseOverrides(normaliseOverrides({ 0: 'a', 1: ' ', 8: 'x' })), { 0: 'a' });
}

// --- normaliseTopics ----------------------------------------------------------------
{
  for (const junk of [undefined, null, 'x', 7, [], {}]) {
    check(`garbage → the defaults (${Array.isArray(junk) ? 'array' : typeof junk})`, normaliseTopics(junk), DEFAULT_TOPICS);
  }
  ok('always seven days', [null, [{ en: 'a' }], Array(20).fill({ en: 'b' })].every(t => normaliseTopics(t).length === 7));
  const t = normaliseTopics([{ en: 'Mon', de: 'Mo' }, 'junk', { en: '  ' }, { de: 'Do', xx_YY: 'dropped', 9: 'dropped', fr: 3 }]);
  check('a day keeps the variants it has', t[0], { en: 'Mon', de: 'Mo' });
  check('a junk day is its default', t[1], { ...DEFAULT_TOPICS[1] });
  check('a day with only blanks is its default', t[2], { ...DEFAULT_TOPICS[2] });
  check('non-language keys and non-strings are dropped, the gap stays', t[3], { de: 'Do' });
  check('days past the given ones are the defaults', t.slice(4), DEFAULT_TOPICS.slice(4).map(d => ({ ...d })));
  check('an object keyed 0–6 works like an array', normaliseTopics({ 3: { en: 'Thu' } })[3], { en: 'Thu' });
  check('an extra language is kept', normaliseTopics([{ en: 'a', es: 'b' }])[0], { en: 'a', es: 'b' });
  check('an inherited day is not an own one', normaliseTopics(Object.create({ 3: { en: 'x' } }))[3], { ...DEFAULT_TOPICS[3] });
  check('…nor in an array', normaliseTopics(Object.create([{ en: 'inh' }]))[0], { ...DEFAULT_TOPICS[0] });
  check('an inherited language is not a variant', normaliseTopics([Object.create({ en: 'inh' })])[0], { ...DEFAULT_TOPICS[0] });
  check('a String wrapper day is no day', normaliseTopics([new String('abc')])[0], { ...DEFAULT_TOPICS[0] }); // eslint-disable-line no-new-wrappers
  // a polluted Object.prototype (some other script's doing) adds no day and no language
  Object.prototype[3] = { en: 'polluted day' };             // eslint-disable-line no-extend-native
  Object.prototype.xx = 'polluted language';               // eslint-disable-line no-extend-native
  let polluted;
  try { polluted = [normaliseTopics({})[3], normaliseTopics([{ en: 'a' }])[0], normaliseOverrides({})]; }
  finally { delete Object.prototype[3]; delete Object.prototype.xx; }
  check('a polluted prototype adds no day, no language, no rewrite', polluted, [{ ...DEFAULT_TOPICS[3] }, { en: 'a' }, {}]);
  const copy = normaliseTopics(null);
  copy[0].en = 'changed';
  check('the defaults come back as copies, never the frozen originals', DEFAULT_TOPICS[0].en, 'Write a short report on the past few days.');
  const given = [{ en: 'a', bad: 1 }];
  normaliseTopics(given);
  check('the input is not mutated', given, [{ en: 'a', bad: 1 }]);
}

// --- withOverride: what a field's text makes of the rewrites --------------------------
{
  check('text sets that day', withOverride({}, 2, 'mine'), { 2: 'mine' });
  check('…exactly as typed', withOverride({}, 2, ' mine \n'), { 2: ' mine \n' });
  check('the other days are kept', withOverride({ 0: 'a', 6: 'g' }, 3, 'd'), { 0: 'a', 3: 'd', 6: 'g' });
  check('replacing a day', withOverride({ 3: 'old' }, 3, 'new'), { 3: 'new' });
  check('blank text clears the day', withOverride({ 3: 'old', 4: 'e' }, 3, '  '), { 4: 'e' });
  check('so does empty text', withOverride({ 3: 'old' }, 3, ''), {});
  check('a non-string clears it', withOverride({ 3: 'old' }, 3, null), {});
  for (const junk of [42, true, {}, ['x'], { toString: () => 'x' }, undefined]) {
    check(`a ${Array.isArray(junk) ? 'array' : typeof junk} text clears it, never stringified`, withOverride({ 3: 'old' }, 3, junk), {});
  }
  check('the default as shown (English) is not a rewrite', withOverride({}, 0, DEFAULT_TOPICS[0].en), {});
  check('…nor with stray spaces around it', withOverride({ 0: 'old' }, 0, `  ${DEFAULT_TOPICS[0].en} `), {});
  check('the field shows English', FIELD_LANG, 'en');
  check('another language’s default IS a rewrite: type the German, keep the German', withOverride({}, 6, DEFAULT_TOPICS[6].de), { 6: DEFAULT_TOPICS[6].de });
  check('…and every week then shows it, whatever its language',
    topicForDay(at(2026, 10, 18), 'it', DEFAULT_TOPICS, withOverride({}, 6, DEFAULT_TOPICS[6].de)), DEFAULT_TOPICS[6].de);
  check('the default in another case is a rewrite', withOverride({}, 0, DEFAULT_TOPICS[0].en.toUpperCase()), { 0: DEFAULT_TOPICS[0].en.toUpperCase() });
  const custom = DEFAULT_TOPICS.map((t, i) => (i === 2 ? { en: 'Custom Wednesday', de: 'Eigener Mittwoch' } : t));
  check('with a table of its own, that table’s English is what counts as untouched', withOverride({}, 2, 'Custom Wednesday', custom), {});
  check('…and the built-in English is then a real rewrite', withOverride({}, 2, DEFAULT_TOPICS[2].en, custom), { 2: DEFAULT_TOPICS[2].en });
  check('but another day’s default is a real rewrite', withOverride({}, 1, DEFAULT_TOPICS[0].en), { 1: DEFAULT_TOPICS[0].en });
  check('the default edited by one letter is a rewrite', withOverride({}, 0, DEFAULT_TOPICS[0].en + '!'), { 0: DEFAULT_TOPICS[0].en + '!' });
  check('a string index works', withOverride({}, '5', 'sat'), { 5: 'sat' });
  for (const bad of [-1, 7, 2.5, 'x', null, NaN, undefined, ['3'], '03']) check(`index ${String(bad)} changes nothing`, withOverride({ 1: 'b' }, bad, 'x'), { 1: 'b' });
  check('garbage rewrites are cleaned on the way', withOverride({ 1: '', 9: 'x', 2: 'c' }, 4, 'e'), { 2: 'c', 4: 'e' });
  const given = { 1: 'b' };
  withOverride(given, 1, 'changed');
  withOverride(given, 1, '');
  check('the input is never mutated', given, { 1: 'b' });
  check('round trip: what it stores is what topicForDay shows',
    topicForDay(at(2026, 10, 16), 'it', DEFAULT_TOPICS, withOverride({}, 4, 'Venerdì: il mio tema')), 'Venerdì: il mio tema');
}

// --- determinism ------------------------------------------------------------------------
{
  for (const d of [at(2026, 10, 17, 9), at(2019, 2, 28, 23, 59), at(2031, 7, 7, 0, 0)]) {
    const run = x => [weekdayIndex(x), topicForDay(x, 'fr'), topicForDay(x, 'de', DEFAULT_TOPICS, { 1: 'x', 3: 'y' })];
    check(`the same input twice, the same answer (${keyOf(d)})`, run(d), run(new Date(d.getTime())));
  }
  // nothing reads the clock when a date is given
  const RealDate = globalThis.Date;
  class NoClock extends RealDate {
    constructor(...args) { if (!args.length) throw new Error('clock read'); super(...args); }
    static now() { throw new Error('clock read'); }
  }
  globalThis.Date = NoClock;
  let read = null;
  let got;
  try {
    const d = new RealDate(2026, 9, 16, 9);
    got = [weekdayIndex(d), topicForDay(d, 'it'), topicForDay(d, 'it', DEFAULT_TOPICS, { 4: 'mine' }),
      normaliseOverrides({ 4: 'mine' }), withOverride({}, 4, 'mine'), normaliseTopics(null).length];
  } catch (e) { read = e.message; } finally { globalThis.Date = RealDate; }
  check('given a date, nothing reads the clock', read, null);
  check('…and the answers are the usual ones', got, [4, DEFAULT_TOPICS[4].it, 'mine', { 4: 'mine' }, { 4: 'mine' }, 7]);
}

// --- the local calendar day decides, in any zone -------------------------------------------
{
  // One instant, two devices: 21:30 UTC on Sunday 18 October 2026 is Sunday
  // evening in Zurich (the Italian week's reflection) and Monday morning in
  // Auckland (the German week's report).
  const instant = Date.UTC(2026, 9, 18, 21, 30);
  const saved = process.env.TZ;
  const read = tz => {
    process.env.TZ = tz;
    const d = new Date(instant);
    return [keyOf(d), weekdayIndex(d), topicForDay(d, effectiveLanguage(d))];
  };
  check('Zurich: still Sunday, the reflection in Italian', read('Europe/Zurich'), ['2026-10-18', 6, DEFAULT_TOPICS[6].it]);
  check('Auckland: already Monday, the report in German', read('Pacific/Auckland'), ['2026-10-19', 0, DEFAULT_TOPICS[0].de]);
  // the same CALENDAR day is the same weekday and the same topic everywhere:
  // every third day from 1990 to 2059, at 00:00, 00:01, 12:00, 23:59 and
  // 23:59:59.999 (zones whose midnight is skipped on a DST night land on the
  // first instant that exists — still that day)
  const zones = ['UTC', 'Europe/London', 'Europe/Zurich', 'America/New_York', 'Pacific/Auckland', 'America/Nuuk',
    'Asia/Kathmandu', 'America/St_Johns', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Santiago',
    'America/Havana', 'Australia/Lord_Howe', 'Asia/Tehran', 'Europe/Moscow', 'America/Sao_Paulo', 'America/Mexico_City'];
  const byDay = new Map();
  let wrong = 0;
  for (const tz of zones) {
    process.env.TZ = tz;
    for (let i = 0; i < 70 * 365; i += 3) {
      for (const [hh, mi, ss, ms] of [[0, 0, 0, 0], [0, 1, 0, 0], [12, 0, 0, 0], [23, 59, 0, 0], [23, 59, 59, 999]]) {
        const d = new Date(1990, 0, 1 + i, hh, mi, ss, ms);
        // compare against the day the Date READS as: Kiritimati skipped
        // 31 December 1994, and a skipped midnight can land elsewhere
        const [y, m, dd] = [d.getFullYear(), d.getMonth() + 1, d.getDate()];
        const answer = `${weekdayIndex(d)}|${topicForDay(d, effectiveLanguage(d))}`;
        // the same day as a date key reads the same weekday in every zone
        // (a key parsed as UTC midnight would be yesterday west of Greenwich)
        if (hh === 12 && (weekdayIndex(keyOf(d)) !== refWeekday(y, m, dd)
          || weekdayIndex(`${keyOf(d)}T23:59:00.000Z`) !== refWeekday(y, m, dd))) wrong++;
        if (weekdayIndex(d) !== refWeekday(y, m, dd)
          || topicForDay(d, effectiveLanguage(d)) !== DEFAULT_TOPICS[refWeekday(y, m, dd)][effectiveLanguage(d)]) wrong++;
        const key = keyOf(d);
        if (!byDay.has(key)) byDay.set(key, new Set());
        byDay.get(key).add(answer);
      }
    }
  }
  let split = 0;
  for (const [day, set] of byDay) if (set.size !== 1 && split++ < 3) check(`${day} agrees in every zone`, [...set], ['one answer']);
  check(`70 years, five times a day (and as date keys), ${zones.length} zones: every day matches the reference`, wrong, 0);
  check('…and every calendar day has one answer in all of them', split, 0);
  if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved;
}

console.log(failures ? `\n${failures} FAILED, ${passes} passed` : `\nall ${passes} passed (TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone})`);
process.exit(failures ? 1 : 0);
