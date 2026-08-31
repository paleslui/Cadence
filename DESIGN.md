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
  surface mixes from it.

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

Do not add a third. No glows.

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
| `.btn` + `.primary/.ghost/.tiny/.wide/.danger` | the button set; `.iconbtn` for glyph-only |
| `.field` | labelled input block; `input/select/textarea.notes` all share one look |
| `.search` | the standalone search input |
| `.chip` (+ `.on`, `--chip`) | pill filter/selector; `.chips` is the row |
| `.list` / `.list-item` | plain rows |
| `.task` | the tickable row: accent left edge, `.tick`, `.task-body`, `.task-sub` |
| `.tabs`/`.tab` | segmented view switcher; `.seg` for the smaller in-card variant |
| `.sheet-*` | the bottom action sheet (via `ActionSheet.jsx`) |
| `.alert-strip` | one-decision prompt with a single `.btn.tiny` |
| `.statusline` / `.hint` / `.empty` / `.badge` | status prose |
| `.empty-state` | the considered nothing: dashed card for feeds with no rows |
| `.stack` | vertical card rhythm (Settings and friends), 14px gap |
| `.stats` / `.stat` | a row of headline figures — mono label over mono number |
| `.cal-head` + `.cal-title`/`.cal-month`/`.cal-sub` | the paging header: two arrows around a centred two-line title. Shared by the Calendar and the planner's Progress — keep it unscoped |
| `.plan-banner` (+ `.cal-jump`) | "you are looking at somewhere other than today", with the one button that takes you back |
| `.pip` (+ `.on`) | one unit of planned work, lit when done — the capacity meter, the Progress rows |
| `.screen-enter` | screen entrance (settle-in, `--t-med`; nothing under reduced motion) |
| `.lvl lvl-*` | the seven-tone word-level badge (colour from `currentColor`) |

## Adding a surface

Take the module's accent as `--accent` (inline, from the registry), build from
primitives, pick sizes from the scale. If it needs a colour no token covers,
the answer is almost always `color-mix` of an existing token — a new hue is a
design decision, not a CSS edit. Check both themes before calling it done:
light is a first-class citizen, not an afterthought.
