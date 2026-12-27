# Cadence — design system

The whole vocabulary lives at the top of `src/styles.css` in the `:root` token
block. Screens spend tokens; they don't invent values. This file is the map.

**The soul, in one line:** warm charcoal (`#16151a`), brass (`#e0a458`),
Space Grotesk for words, IBM Plex Mono for numbers and labels — quiet,
typographic, no ornament that doesn't say something.

## Colour

| Token | Dark | Light | Role |
|---|---|---|---|
| `--bg` | `#16151a` | `#f6f3ee` | the room |
| `--panel` | `#201e26` | `#fffdfa` | card surface |
| `--panel-2` | `#26242e` | `#f0ebe2` | raised/input surface |
| `--line` | `#322f3b` | `#ddd4c6` | hairline borders |
| `--ink` | `#ece8e1` | `#23201c` | primary text |
| `--muted` | `#9a94a3` | `#6d665c` | secondary text |
| `--brass` | `#e0a458` | `#a8721f` | the identity colour |
| `--danger` | `#d98a76` | `#b4402f` | destructive / wrong |
| `--lv-good` | `#7E9B6A` | `#4f7040` | success / the +3 end of the level scale |

Three **scoped accents** are assigned inline from JS and consumed by CSS:

- `--accent` — the current module's colour (tiles, row edges, headers).
- `--chip` — an area/priority colour on chips and area tabs.
- `--lang` — the Arcade's language tint; set once on `.arcade`, every game
  surface mixes from it. Lexicon's Today toggles reuse it for the count chips.

A language's own colour (`ACCENTS` in `vocab/deck.js`) reaches CSS through
these: `--accent` on a surface that belongs to one language (a word card, the
dashboard's week glance, the Week tab), `--chip` on one choice among several (a
language chip, a dropdown option, a rotation row), and `--lang` where a whole
group takes the current language's tint (the Arcade, the count chips). In a list a
language is marked by a **swatch** — its colour as a 9–10px dot — and, on paper,
that dot darkens like any accent used as a fill.

**Light theme rule:** any accent used *as text or a solid fill* must be
darkened with `color-mix(in srgb, <accent> ~70%, #241f18)` to hold contrast on
paper. The end of `styles.css` collects every such restatement — add new ones
there, not inline.

Two traps in that block, both of which have bitten:

- Those restatements sit **last in the file**, so they beat an earlier rule of
  *equal* specificity. A surface with a `box-shadow` ring defined earlier (a
  "today" marker, say) loses it to the paper lift unless the light rule restates
  both. Check any new surface that carries an inset shadow.
- The lift group sets `background` as well as `box-shadow`. A surface tinted with
  a `color-mix` of its own accent must be given the shadow **separately**, or the
  group paints the tint away.

**Accent as a wash.** A colour that belongs to the record rather than to the
module — a note's colour — reads better as `color-mix(in srgb, <accent> ~10%,
var(--panel))` across the whole surface than as a stripe on its edge. Keep the
mix at or below ~11%: above that, `--muted` text on top of it stops clearing
4.5:1.

**State washes.** Two states light a whole surface, and only these two:

- *asks for something* — a brass wash (`color-mix(in srgb, var(--brass) 7%,
  var(--panel))`, border at 38%): a task-event run waiting for Start, in the
  Events tab and in the Calendar alike, the same ask the dashboard's prompt makes.
- *happening* — green: a run that is going. On a Calendar run row it is a wash
  (`--lv-good` at 8%, border at 34%); the Events tab's *Now* card takes a 3px
  green edge instead, since the row's left edge is already the Calendar's rose.

The state's word, where there is one, is a mono uppercase label in the same
colour (`READY`, `RUNNING`). On paper the brass word darkens like every accent
used as text; `--lv-good` is already dark there. A washed surface keeps its
wash in the light theme, so it takes `--elev-1` on its own (the second trap
above).

**Shape before colour, in the Calendar.** A day holds three kinds of record,
and each has one mark, everywhere it appears: a **dot** is a planner task (in
its area's colour), a **square** is one of the calendar's own entries (in the
Calendar's rose), a **ring** is a task event's run. The month draws them; the
editors' headings carry them (the square beside *Calendar entry*, the area's
dot beside *Planner task*). Colour alone would not do it — the rose edge is on
both an entry's row and a run's — so a new kind of record in the Calendar
needs a new shape, not a new hue.

**The rose as small text** (an entry's `EVENT` / `NOTE`) is mixed 80% with
`--ink` in the dark — the raw rose is about 4:1 on `--panel`, the mix clears
5:1 — and darkened like every accent on paper.

## Type

`--sans` (Space Grotesk) for prose and titles; `--mono` (IBM Plex Mono) for
times, counts, eyebrows, buttons — anything that reads as data. No other fonts.

Scale: `--fs-micro` 10.5 · `--fs-label` 11 · `--fs-note` 12.5 · `--fs-mono` 13
· `--fs-body` 15 · `--fs-title` 16 · `--fs-screen` 20. Display sizes above 20px
are per-surface (`clamp()` on the word cards, 40px scores) and stay local.
Mono labels are uppercase with `0.08–0.18em` tracking — that tracking *is* the
eyebrow look; don't letter-space the sans.

## Spacing

`--sp-1..6` = 4 / 8 / 12 / 16 / 22 / 28, plus `--gutter` (18px, the screen's
side padding). The load-bearing ones: **28** between major screen sections,
**12** below an eyebrow, **8** between list rows, **16** inside a card.

## Radii

`--r-xs` 5 (tiny badges) · `--r-sm` 7 (nested controls: tabs, segs, ticks) ·
`--r-md` 10 (rows, inputs, buttons) · `--r-lg` 12 (cards, tiles) · `--r-xl` 14
(sheets, flashcards, the arcade table) · `--r-pill`. Rule of thumb: the bigger
and higher-stacked the surface, the rounder — and a control nested inside a
rounded parent takes the next radius down.

## Elevation

Exactly two shadows, used sparingly:

- `--elev-1` — a hairline paper lift; **light theme only**, where panels lose
  the dark gradient. Dark theme separates with `--line` borders, not shadows.
- `--elev-2` — overlay depth; currently only the bottom sheet.

Do not add a third shadow for rank. Depth is still `--line` borders in the dark
and `--elev-1` on paper.

One intentional **lustre** layer sits on top of that, kept subtle:

- A fixed ambient brass glow behind everything — `body::before`, a viewport-fixed
  radial from the top-right, echoing the glow on novus-opus.ch. It shows only in
  the margins and between surfaces: a quiet light, never a wash. A toned-down
  restatement covers the light theme.
- Surfaces may carry a hairline lit top-edge (`box-shadow: inset 0 1px 0
  rgba(255,255,255,~.05)`) so they catch that light. This is edge-light, not
  elevation — keep it at or below ~6% so it reads as sheen, not a border, and (per
  the light-theme traps above) let the paper-lift group restate `.card` on paper.

No *coloured* glows on individual components; the lustre is brass and ambient only.

## Motion

Three durations, two curves, defined once:

- `--t-fast` 140ms — micro feedback: a question dealing in, right/wrong tint.
- `--t-med` 180ms — entrances (sheet, screen), state tints on selection.
- `--t-slow` 220ms — larger reveals: progress bars, summaries.
- `--ease-out` for entrances and feedback; `--ease-in-out` for anything that
  moves and settles in place.

Rules, non-negotiable:

1. Everything respects `prefers-reduced-motion: reduce` — the global reset in
   `styles.css` kills all CSS transitions/animations, so **use CSS, not JS**,
   for motion and you're covered automatically.
2. No looping/ambient animation, no parallax, no bounce.
3. Motion never blocks input or delays a result being shown.
4. Two sanctioned exceptions to the scale: press feedback (`:active`
   `translateY(1px)`, ~50–60ms transition) which is touch response, not
   motion; and the Speed timer's `.1s linear` tick — a clock must not ease.
5. **Never hide a control until `:hover`.** The build that matters is an Android
   WebView, where `:hover` does not fire before the tap — a dimmed-at-rest
   affordance is simply invisible there. Quiet is a colour (`.btn.tiny` is
   already the quietest button here), not an opacity.

## Primitives

All in `styles.css` under PRIMITIVES; every screen builds from these.

| Class | What it is |
|---|---|
| `.card` (+ `.card-h`) | panel surface, 16px padding, `--r-lg` |
| `.eyebrow` | mono uppercase section label, optional right-aligned `.eyebrow-count` |
| `.section-h` | mono uppercase divider heading inside a screen |
| `.btn` + `.primary/.ghost/.tiny/.wide/.danger` | the button set; `.iconbtn` for glyph-only. `:disabled` dims a button that is there but can't act yet (a press in flight, a delete blocked while a run is going) — never a new colour: `.primary`/`.ghost` to 0.4, `.tiny`, `.chip` and `.sheet-action` to 0.35. Say why beside it |
| `.field` | labelled input block; `input/select/textarea.notes` all share one look |
| `.search` | the standalone search input |
| `.chip` (+ `.on`, `--chip`) | pill filter/selector; `.chips` is the row |
| `.list` / `.list-item` | plain rows |
| `.task` | the tickable row: accent left edge, `.tick`, `.task-body`, `.task-sub` |
| `.tabs`/`.tab` | segmented view switcher; `.seg` (+ `.on`) for the smaller in-card variant — a form's either/or. The selected seg's word *is* its state, so on paper it darkens |
| `.sheet-*` | the bottom action sheet (via `ActionSheet.jsx`) |
| `.alert-strip` (+ `.cal-now`) | one-decision prompt with a single `.btn.tiny`, in the module's accent; the Calendar's line about what its task events are doing now is one. The words wrap before the button gives way |
| `.statusline` / `.hint` / `.empty` / `.badge` | status prose |
| `.sr-only` | read aloud, never painted — a control's purpose where its visible text is the content it opens |
| `.empty-state` | the considered nothing: dashed card for feeds with no rows |
| `.stack` | vertical card rhythm (Settings and friends), 14px gap |
| `.stats` / `.stat` | a row of headline figures — mono label over mono number |
| `.cal-head` + `.cal-title`/`.cal-month`/`.cal-sub` | the paging header: two arrows around a centred two-line title. Shared by the Calendar and the planner's Progress — keep it unscoped |
| `.plan-banner` (+ `.cal-jump`) | "you are looking at somewhere other than today", with the one button that takes you back |
| `.pip` (+ `.on`) | one unit of planned work, lit when done — the capacity meter, the Progress rows |
| `.screen-enter` | screen entrance (settle-in, `--t-med`; nothing under reduced motion) |
| `.lvl lvl-*` | the seven-tone word-level badge (colour from `currentColor`) |

## State modifiers

A state introduced on a surface is an `is-…` class (`.tev-run.is-due`,
`.cal-run.is-running`, `.note-card.is-pinned`), never a bare word a primitive
or badge already owns: the planner owns a `.due` badge, and a card that matched
it came out in its mono 10px. The primitives' selected state stays `.on`, and
older words (`.sel`, `.today`, `.done`, `.tinted`) predate the rule and stay. A
second axis gets its own prefix (`.cal-run.is-ended.end-manual`).

## Surfaces

Not primitives, but shared enough to know by name:

| Class | What it is |
|---|---|
| `.tev-row` | a task-event definition in the Events list: the task idiom (panel, line, the Calendar's rose edge) with its state as a mono word top-right |
| `.tev-run` (+ `.is-due`/`.is-running`) | a run in *Now*: one card per run that asks or is happening, its buttons inside. Waiting wears the brass wash; running a green 3px edge |
| `.cal-run` (+ `.is-ahead/waiting/running/ended/skipped`) | a run in the Week and the agenda — its own row in the day's one timeline, beside the dated tasks and the entries: the clock column holds its start (its announcement while it hasn't started, `…` when it carries over from an earlier day), a mono kind word sits where a task's priority would. Ahead and skipped have no surface, only an outline; waiting and running take the state washes |
| `.cal-ring` | a run in a month cell: a hollow ring where a task is a dot, so the two never read as one |
| `.cal-mark` | a calendar entry in a month cell: a 5px rose square (the third shape — see *Shape before colour*). A cell holds four marks; `cellMarks` (month.js) gives every kind on the day at least one and counts the rest as "+n". Also the glyph of a note's row and of the entry editor's heading, larger. Darkens on paper like an accent fill |
| `.cal-item` (+ `.is-timed/.is-allday/.is-note`) | a calendar entry in the week and the agenda: the task idiom with the Calendar's rose edge, told from a run's row (rose too) by its clock column — start over end (`.cal-when-end`), `all day` in two mono lines, or the square for a note — and by its word on the right: what it IS (`EVENT`, `NOTE`, `.cal-item-kind`, rose) where a run says what state it is in. A `<button>` once it can be edited (`data-entry` lets focus find it again) |
| `.cal-edit` (+ `.is-entry/.is-task`) / `.cal-edit-h` | the frame around every editor the Calendar opens in place of its views: a mono heading naming the KIND with its mark (square or the task's dot, `--task`), the day or list on the right, one quiet line saying where the record lives. The entry's form spends the task events' form idiom (`.tev-form`, `.tev-segs`, `.tev-next`, `.tev-actions`, `.tev-danger`) — one form language in the Calendar; a task's form is the planner's own `ItemEditor`, untouched. The tabs go while it is open; focus lands on the heading (an existing record) or the title (a new one), and back on the row afterwards |
| `.cal-day-btns` | the agenda's two ways to fill a day, *Add to …* and *Plan …*: side by side while both labels fit, one under the other when a long day name doesn't (`flex-wrap`, labels `nowrap`) |
| `.note-card` / `.note-sheet` | a note on the board, and the same note open — both washed in the note's own colour (≤11%) so what you edit looks like what you tapped |
| `.week-glance` / `.glance-*` | Lexicon's panel on the dashboard: a card (accent edge, the dark gradient, the paper lift in light) with this week's language as its title. The title is the trigger of an **in-flow dropdown** — `.glance-menu` opens below it in the page, not floating over it, so nothing is positioned or clipped and every option is a full-width target; the trigger carries `.is-open`, the options are buttons with `aria-pressed` and a 10% wash when on, Escape closes and hands focus back. `.is-pending` is the frame while it loads, held at the default reading's height (four words and a two-line topic, as most defaults take at 360px; a one-line topic loads 17.5px shorter) so the tiles mostly don't jump |
| `.lex-week-*` | the Week tab: this week's language at display size (`clamp(34px, 10vw, 44px)`, local like the word cards), and the next weeks as quiet rows with a swatch. Nothing on it is pressable |
| `.lex-rot-*` | the rotation card on Today: one row per language, the order it takes its weeks in, moved with up/down `.iconbtn`s (36px) — buttons rather than dragging, for a thumb and a keyboard alike |
| `.lex-topic` | today's writing topic, first on Today: a card like `.lex-week-now` (accent edge, the dark gradient, the paper lift in light), the topic at reading size (`clamp(19px, 5.4vw, 22px)`, ink, not accent — it is prose), a mono eyebrow with the weekday, the accent rule under it. Your own topic keeps its line breaks (`pre-line`) |
| `.glance-topic` | the same topic on the dashboard, a quiet line under the words inside their button: mono micro label, then the text at `--fs-note` in the week's colour — mixed 80% with `--ink` in dark and 58% with `#241f18` on paper, because a raw accent at that size misses 4.5:1 — clamped to three lines. Your own topic is tagged `lang=""` (unknown) here and on Today, so it doesn't inherit the page's English |
| `.lex-topics` / `.lex-topic-field` | the seven topic fields under the rotation, in the same card behind a dashed rule and a mono eyebrow (a section of the card, not a second title): a mono label per weekday, `today` in brass, the field's default in `--muted` until it is yours (then `--ink` and a brass edge, `.is-own`), a `.btn.tiny` Reset in place of the word *default*. Textareas grow with their text (`field-sizing: content`). A reset never focuses a field — on a phone that raises the keyboard — but what took the button's place: a day's *default* marker, or after *Reset all* a status line holding the row's height (the row is the page's last, so removing it would jump the page). *Reset all* asks once: the tapped button becomes *Keep* at its full width (an invisible copy of its first label sizes it — so a double tap keeps), and the *Yes* beside it wears `--danger` |
| `.tabs.lex-tabs` | Lexicon's six-tab bar: tabs sized to their words instead of split evenly, so the longest label still fits at 360px; narrower than that the row scrolls rather than clipping a label |

## Adding a surface

Take the module's accent as `--accent` (inline, from the registry), build from
primitives, pick sizes from the scale. If it needs a colour no token covers,
the answer is almost always `color-mix` of an existing token — a new hue is a
design decision, not a CSS edit. Check both themes before calling it done:
light is a first-class citizen, not an afterthought.

A row or card that is a `<button>` must say `font-family: var(--sans)`: a
button inherits nothing but the UA's font, and a whole board once came out in
the system face that way. Give it the press feedback (`:active`
`translateY(1px)`) and a target of at least 36px; check it at 360px wide, where
a long title or an unbroken word (`overflow-wrap: anywhere`) is the first thing
to break the layout.
