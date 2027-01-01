<!-- SPDX-License-Identifier: Apache-2.0 -->

# Auto layout and breakpoints (websites)

Status: **spec, v2** (owner decision, 2026-10-22: the Figma, Webflow and Framer model in
the editor itself). It supersedes the automatic-only export of
[responsive-web.md](responsive-web.md), whose converter becomes the migration (Converter,
below) and whose motion and nav rules still hold.

Owners: the data model, the layout engine, canvas rendering, the CSS export and the
converter are one agent's (branch `feat/responsive-web`); the editor UI (auto-layout panel,
sizing controls, breakpoint switcher, override indicators, width preview) is another's,
built against this spec.

## Principles

1. **The desktop design is stored geometry.** Every element keeps its `x`, `y`, `width`,
   `height` as today. For an element inside auto layout they are the layout engine's
   result at the document's width (`doc.width`, 1440 for websites) and the editor writes
   them back after every change (one undoable operation), on every page the change
   touched, not only the page on show: an AI edit of page 3 while page 1 shows lays page 3
   out and a hugging page grows to hold a section added at its end (`an edit on a page not
on show lays that page out too: a section added at the end grows it`; an FAQ fell below
   a 4400 px page, 2026-11-05). A document whose text is in a
   right-to-left language (the language its HTML export takes, `layout/direction.ts`) is laid
   out right to left there too, so an edit never mirrors its rows (`an edit on a right-to-left
page keeps its rows running right to left`, `store/editorStore.test.ts`); so are the canvas
   preview at a tablet or phone width, drag to reorder and Ungroup with its checks (`the
preview lays out a right-to-left row right to left`, `a drop in a right-to-left row lands
by reading order`, `ungrouping a row on a right-to-left page keeps every child in place at
every width`). So everything that reads
   geometry today (PPTX, PDF, PNG, thumbnails, the template gallery, the AI's operations,
   older builds of GladOffice) sees the desktop design and keeps working.
2. **Auto layout is optional per group.** A group without `autoLayout` places its children
   absolutely, as today. A document without any auto layout behaves exactly as today.
3. **One engine.** `resolveLayout` (below) decides boxes for the editor canvas at any
   width; the CSS export emits flexbox that a browser lays out the same way. Acceptance
   compares the two.
4. **Desktop first.** Tablet and phone override only what changes.
5. **Websites only, for now.** Auto layout is accepted on any group, but breakpoints and
   the width preview are offered for documents of kind `site`. Apps, decks and designs
   ignore `responsive` overrides.

## Pure CSS layout (hard rule, owner, 2026-10-22)

- **Layout is CSS only.** Positions, sizes, stacking, menus, swipe rows, sticky bars,
  accordions, focal crops and reordering are flex and grid, media and container queries,
  `position: sticky`, `scroll-snap`, `<details>`, `object-position`. No script measures or
  writes a size or a position.
- **Scroll motion prefers CSS**: `position: sticky` for pins and stacks, scroll-driven
  animations (`animation-timeline: view()` / `scroll()`) inside `@supports`. Script is only
  a progressive enhancement that animates `transform` and `opacity`, where CSS cannot (a
  browser without scroll timelines).
- **Without script** (off or failing) the page is complete, readable and laid out.
- Acceptance (`export/html/flow-runtime.test.ts`): `the site runtime never writes sizes or
positions`, `the app runtime never writes sizes or positions` (no width, height, inset,
  margin, padding, flex, grid, order, display or position in any style attribute changes
  after load, resize and scroll).

## Data model (`packages/artboard/src/types.ts`)

### On groups: `autoLayout`

```ts
/** a group (or a page) that lays out its children in a row or a column */
export interface AutoLayout {
  direction: 'row' | 'column'
  /** px between children on the main axis */
  gap: number
  /** px between lines when wrapping; absent: `gap` */
  lineGap?: number
  /** px inside the group's edges */
  padding: { t: number; r: number; b: number; l: number }
  /** rows only: children flow onto further lines when they do not fit */
  wrap?: boolean
  /** cross axis: where children sit across the line */
  align: 'start' | 'center' | 'end' | 'stretch'
  /** main axis: how free space is distributed */
  justify: 'start' | 'center' | 'end' | 'space-between'
}
```

- `GroupElement.autoLayout?: AutoLayout` — the group's children (except `absolute`
  ones) are laid out by it, in `order` (below) then array order.
- `Page.autoLayout?: AutoLayout` — the page itself is the root container: its width is the
  viewport's and its height its content's (hug); the stored `Page.height` is the resolved
  desktop height. Website pages made by the converter are a `column` with gap 0 holding
  the sections.
- `start` and `end` are logical: in a right-to-left document (`dir="rtl"`, the HTML export
  language) a row's `start` is the right edge and children run right to left, as in CSS.
  A row's array order is therefore its reading order in every language: the first child of
  an Arabic row is its rightmost, and the same row read in English starts at the left
  (template-semantics.md, Reading order of right-to-left templates).
- **Right-to-left pages mirror every inline-direction spacing** (owner, 2026-11-02): a
  padding's and a margin's `l` is its inline start and `r` its inline end, so on a
  right-to-left page `l` is the right side, everywhere the layout is drawn: the engine
  (`resolveLayout`), the CSS export, the canvas's drop targets, Ungroup (the margins that keep the children in the group's slot), the converter (which measures
  insets as drawn and stores them as start and end) and the layout panel (whose Left and Right
  fields edit the sides as seen). A website designed left to right therefore reads as its
  mirror image in Arabic or Hebrew: the start gutter the design gives its brand and headings
  is on the right. The wide-window centring (CSS export) widens the same sides, and a narrower
  child at a column's start moves in from the right. Absolutely placed children are not
  mirrored: their constraints and stored places stay physical, as drawn. Acceptance:
  `right-to-left pages mirror every inline-direction spacing` (`layout/resolve.test.ts`,
  `export/html/flow.test.ts`), `a bottom bar of a right-to-left column starts at the right`,
  `a narrower child at the start of a right-to-left column moves in from the right on a wide
window`, `a group turned to auto layout on a right-to-left page stores the mirror of its
left-to-right twin` (`layout/convert-group.test.ts`).
- `GroupElement.scaleContent?: true` — an absolute group (no `autoLayout`) whose content
  scales as one picture with the group's width: positions, sizes, font sizes, strokes and
  radii are multiplied by `width / designWidth` (`designWidth` = the stored desktop
  width). For collages, cut-outs over pictures, rotated stickers. Without it, absolute
  children follow their constraints and keep their font sizes.
- `GroupElement.honeycomb?: { columns: number; gap: number }` — a hive (owner, 2026-12-02;
  stylepick.md, The Honeycomb layout): an absolute group whose children, in order, are
  the cells of interlocking rows of flat-topped hexagons, `columns` cells a row (an integer
  1–24) and `gap` px (finite, ≥ 0) between neighbouring edges, as `arrange` with
  `layout: 'honeycomb'` places them (agent-editors.md, Layout helper). In the editor it is
  stored geometry like any absolute group; the CSS export lays it out again (CSS export,
  Honeycomb). Ungrouping drops it with the group, and so does turning the group to auto
  layout (the flow lays it out from then on, also after Fix positions;
  `layout/convert-group.test.ts`: `a hive turned to auto layout is a hive no more`).

- **Resize with its content.** The px of a layout (gap, line gap, padding, a child's margins and
  minimum and maximum sizes, a hive's gap) scale with the type and strokes, by the smaller of the
  two ratios. What a breakpoint changes stays as it is: the tablet and phone widths do not grow
  with the design (`utils/resize.test.ts`, resize with auto layout).

### On children: `layout`

```ts
export type Sizing = 'fixed' | 'fill' | 'hug'

/** how an element sits in its parent (auto layout or absolute) */
export interface LayoutChild {
  /** absent: 'fixed' (text: width 'fixed') */
  width?: Sizing
  /** absent: 'fixed'; text: 'hug'; 'ratio': the stored width:height ratio */
  height?: Sizing | 'ratio'
  /** with 'fill' on the main axis: its share of the free space (CSS flex-grow); absent 1 */
  grow?: number
  minWidth?: number
  maxWidth?: number
  /** a hugging element is at least this tall (a section keeps its design height) */
  minHeight?: number
  /** px outside the child, added to the parent's gap and padding; may be negative */
  margin?: { t: number; r: number; b: number; l: number }
  /** taken out of the auto layout: placed by its constraints in the parent's box */
  absolute?: boolean
  /** absolute children, and children of absolute groups */
  constraints?: { h: HConstraint; v: VConstraint }
}
export type HConstraint = 'left' | 'right' | 'left-right' | 'center' | 'scale'
export type VConstraint = 'top' | 'bottom' | 'top-bottom' | 'center' | 'scale'
```

- `ElementBase.layout?: LayoutChild`. Absent fields take the defaults above; an element
  with no `layout` in an auto-layout group is `fixed` × `fixed` (text: `fixed` × `hug`).
- **fixed**: the stored size, never wider than the parent's content box (CSS
  `max-width: 100%`).
- **fill**: on the main axis, a share (`grow`) of the space left after fixed and hug
  children, gaps and margins (CSS `flex: grow 1 0`); on the cross axis, the parent's
  content size (CSS `align-self: stretch`). **Height on a column's main axis** (2026-12-30):
  a text or a group with content in flow starts at its content's height and grows by its share
  of what the column has left, so nothing in it is cut (CSS `flex: grow 0 auto`); a shape, a
  picture or a group without content starts at its `minHeight`, else at nothing. That is for a
  column whose height is fixed, filled or a ratio, or that hugs with a `minHeight`; in a column
  that only hugs, a shape or picture set to fill starts at its stored height (and grows from
  there where the row stretches the column, unless a text or group beside it fills too: that one
  takes the room, else the picture would grow by a share of it on every relayout). A filling text's
  lines are worked out from its words: its stored height is the share it had last, never its content's.
  A bottom bar's free space goes to the filling children first. Acceptance:
  `a filling child takes the height a column has left`, `a filling text pushes a card's button
down to the end of its stretched row` (`resolve.test.ts`), `a filling text shares a height by its
lines, not by the share it had, so a second relayout changes nothing`, `a filling picture beside a
filling text in a stretched card keeps its height from relayout to relayout` (`ops.test.ts`), `height
fill on a column exports as flex-grow` (`flow.test.ts`).
- **hug**: the size of the content — a text's lines at its width, a group's laid-out
  children plus padding — and at least `minHeight`. A picture or shape cannot hug
  (treated as `fixed`). A group **with no content in flow** (every shown child `absolute`
  or pinned to `stay`, at least one shown) has nothing to hug: it keeps its design
  proportions, `width × storedHeight / storedWidth` (as `ratio`), so a section that is only
  a ground picture scales down with its width instead of collapsing where a breakpoint drops
  its `minHeight` to 0; a group whose shown children are all lines (a rule) keeps its stored
  height instead. `minHeight` and the padding still apply as floors; a group with no shown
  child hugs its padding (`contentlessHeight` in `layout/resolve.ts`, owner bug report
  2026-10-31: pictures vanished at tablet and phone widths in 400-odd website templates). Hug **widths**: a group's children (a row: their sum and gaps; a
  column: the widest) plus padding, a collapsed group its 44 px menu button; a text its
  stored width (an approximation of CSS max-content), capped at the available width.
- **ratio** (height): `width × storedHeight / storedWidth`, for pictures, shapes and
  `scaleContent` groups. At its stored width (within the hundredth of a pixel stored
  geometry is rounded to) a box keeps its stored height, as does a group with no content in
  flow: a proportion read back from rounded geometry grew or shrank the box a little on
  every relayout, and every edit then moved everything below it (bars of `ratio` height in a
  fill row of `website-atelier-bouge-kinetic-club-g31142`, 2026-11-02;
  `relayout settles boxes that keep their stored proportions at a fill width`,
  `components/responsive/ops.test.ts`).
- **Pins** (`layout.pin`, websites and apps): `top` and `bottom` keep a child of the page at
  the viewport's edge as the page scrolls (`position: sticky`; a bottom one takes the free
  space above it); `stay` keeps a floating child (a floating button) where it was designed on
  the screen (`position: fixed`, its constraints measured against the viewport). At a
  breakpoint `none` (the panel's Off, the op's `pin: null`) turns off the pin it would
  inherit, as `ratio: 0` (Crop ratio › Original, the op's `ratio: null`) does an inherited
  crop ratio (2026-12-30); an earlier version drops both and inherits. Acceptance:
  `pinning is a layout field, overridable per breakpoint` (`components/responsive/ops.test.ts`),
  `setBreakpoint writes the mobile patterns where they apply` (`agent/layout-ops.test.ts`).
- Constraints, measured from the parent's box (its padding is ignored, as in Figma), with
  the stored desktop geometry as reference (absent: `left` / `top`, except that a child
  covering its parent's whole width or height as designed stretches with it,
  `defaultConstraints`): `left` keeps the left distance, `right` the
  right one, `left-right` both (the width stretches), `center` the offset of its centre
  from the parent's centre, `scale` left and width as fractions of the parent's width (and
  likewise vertically).
- A **ground** (a section's background rect or picture) is an `absolute` child with
  `left-right` × `top-bottom`, drawn first. A picture stretched this way covers its box
  (the existing crop pan `cropX`/`cropY` applies).

### Breakpoints: `responsive`

```ts
export type Breakpoint = 'tablet' | 'phone'

/** what a breakpoint changes; everything else is inherited */
export interface LayoutOverride {
  hidden?: boolean
  /** position among its siblings in auto layout (lower first; absent: array index) */
  order?: number
  /** fixed sizes and absolute positions at this breakpoint */
  x?: number
  y?: number
  width?: number
  height?: number
  layout?: Partial<Omit<LayoutChild, 'constraints'>> & { constraints?: LayoutChild['constraints'] }
  /** groups and pages with auto layout */
  autoLayout?: Partial<Omit<AutoLayout, 'padding'>> & { padding?: AutoLayout['padding'] }
  /** text: the size of the box's base style; runs with their own size scale by the same ratio */
  fontSize?: number
  /** text */
  align?: TextAlign
  /** an auto-layout group of links shown as a menu button (Nav, below) */
  collapse?: boolean
  /** text: line height (Mobile patterns) */
  lineHeight?: number
  /** a stack of heading-and-text pairs shown as an accordion (Mobile patterns) */
  accordion?: boolean
  /** pages: the id of the call to action repeated in a sticky bar (Mobile patterns) */
  ctaBar?: string
}

// on ElementBase and Page:
responsive?: { tablet?: LayoutOverride; phone?: LayoutOverride }
```

- **Widths.** Desktop is `doc.width` (1440) and applies from 1024 px up; tablet applies
  below 1024 px; phone below 640 px. The width preview shows desktop at `doc.width`,
  tablet at 768 and phone at 390 (`BREAKPOINTS` in `layout/breakpoints.ts`).
- **Cascade.** The effective element at a width is desktop ⊕ tablet (below 1024) ⊕ phone
  (below 640): later wins per field; `padding`, `margin` and `constraints` are replaced
  whole, other objects merge field by field. `effectiveElement(el, bp)` and
  `effectivePage(page, bp)` (`layout/breakpoints.ts`) are the only readers.
- Overrides hold **only changed fields**. The editor removes a field equal to the
  inherited value and an empty override object.
- `x`/`y` overrides apply only to absolute children; `width`/`height` only where the
  sizing is `fixed` (or the element is absolute).

### Who may carry what

| Field          | Where                                                                          |
| -------------- | ------------------------------------------------------------------------------ |
| `autoLayout`   | `group`, `Page`                                                                |
| `scaleContent` | `group` without `autoLayout`                                                   |
| `honeycomb`    | `group` without `autoLayout`                                                   |
| `layout`       | any element whose parent is a group or a page                                  |
| `responsive`   | any element, `Page`; only in documents of kind `site` (kept, unused elsewhere) |
| `collapse`     | an override of a `group` with `autoLayout`                                     |

### `.glad` parser (`export/gladoffice-file.ts`)

Schema stays 3: the fields are optional and older files have none. `sanitizeLayout`
(called from `sanitizeBasics` and for pages):

- `autoLayout`: `direction` one of the two, `gap`/`lineGap` finite ≥ 0, `padding` four
  finite numbers ≥ 0, `wrap` boolean, `align`/`justify` from their lists; anything
  invalid drops `autoLayout` (the group stays absolute, its stored geometry intact). On a
  non-group element it is dropped.
- `layout`: unknown sizings drop the field; `grow` finite > 0; `minWidth`/`maxWidth`
  finite ≥ 0; `margin` four finite numbers; constraints from their lists.
- `responsive`: only the keys `tablet` and `phone`; inside, only `LayoutOverride` keys with
  valid values (the same checks); an invalid key is dropped, not the whole override.
- `scaleContent`: `true` or dropped.
- `honeycomb`: on a group without `autoLayout`, `columns` an integer 1–24 and `gap` finite
  ≥ 0, no other keys; anything else drops it (the group keeps its stored geometry)
  (`layout/sanitize.test.ts`: `a hive survives sanitizing and a bad one is dropped`).

Acceptance (`gladoffice-file.test.ts`): `auto layout survives a save and load`,
`invalid auto layout is dropped and the group stays absolute`, `unknown override keys are
dropped`.

### Template validator (`packages/artboard/src/template-rules/validate-rules.mjs`)

- the parser's checks, as errors: `autoLayout` only on groups and pages and well formed,
  `scaleContent` only on a group without auto layout, `layout` values from their lists;
- `responsive` only in websites, only `tablet` and `phone`, only override keys;
- `layout-geometry`: the stored desktop boxes equal `resolveLayout(page, doc.width)` within
  1 px (`layoutGeometryProblems`, `packages/artboard/src/layout/validate.ts`). The `.mjs`
  validator cannot run the TypeScript engine, so the tools that write auto layout (the
  converter, the editor's relayout) run this check.
- `scaled-text` (templates only, websites and apps; `scaledTextProblems`): no shown text
  with a reading role (title, heading, subtitle, body, list, quote, cta, nav, eyebrow, stat,
  caption, price, contact) or none inside a `scaleContent` group, charts and drawings
  included: it would shrink with the page on a phone (owner, 2026-10-29). Such a text goes
  in the flow; a turned one is a flow child of its own (its rotation drawn, its box
  unturned); a chart's or diagram's parts become an absolute group without `scaleContent`
  whose children follow it by `scale` constraints, so the drawing follows the group's width
  while its texts keep their sizes (a `minWidth` in a swipe row, or a smaller breakpoint
  `fontSize`, where the drawing gets too small for them). A chart's own axis and tick labels
  (`label`) may stay in scaled art.
- the rough "text likely overflows its box" estimate skips a text whose `layout.height` is
  `hug`: the layout engine measures it and grows its box to its lines, whatever its stored
  `autoHeight`.

Acceptance: `src/layout-validate.test.ts` (templates): `accepts auto layout, sizing and
website breakpoints`, `flags invalid auto layout and auto layout on a non-group`, `flags
responsive overrides outside websites`, `flags reading text in scaled art in a template`; `layout/validate.test.ts` (artboard): `flags stored
boxes that differ from the resolved desktop layout`; `src/elements-validate.test.ts`
(templates): `a paragraph may wrap inside its box; a word wider than the box, or a fixed box
too short, fails` (a hugging text passes). Narrow letters count less, as in a diagram's own
measure (`the check finds no overflow in a mind map as it was made`).

### Settled geometry (`packages/templates/tools/settle-geometry.mjs`)

Owner report, 2026-11-02: pages whose stored geometry contradicts their own layout (a 1,210 px
child in a 1,200 px frame, a text box taller than its lines) moved untouched elements on the
first edit, when the editor writes the layout back. The tool opens each website and app
template in the real editor (`packages/artboard/dev/settle.html`, headless Chromium), draws
every page until the measured text heights, the pictures' aspects and the relayout every edit
runs change nothing more, and writes the settled `x`, `y`, `width` and `height` (and a laid-out
page's `height`) back where they differ by more than 0.5 px; every other byte of the file stays.
The breakpoints follow: their boxes are resolved from the stored design. Run it after a change
to the layout engine or to text measuring, over the catalogue (`--all --write`, at most two
browsers), then `bun run validate` and the translation fit check (`tools/translations.mjs
check`) on the templates whose text boxes changed size.

Acceptance: the first-edit sweep (`utils/edit-sweep.test.ts`, run with `EDIT_SWEEP=<file of
template ids>`): `a colour-only edit moves nothing` on every page of real templates.

### Full-width sections fill (`packages/templates/tools/fill-full-width.mjs`)

A full-width section fills its parent (owner, 2026-11-02). In a website, an in-flow child of an auto-layout
column that is exactly as wide as the design (`width === doc.width`) is `layout.width: 'fill'`,
not `fixed`: a fixed one stops at the design width on a wider screen (a band, a picture, a
ground) while its fill siblings span it. Below the design width the two are the same (a fixed
box is capped at its parent's content box), so the change only shows above it.

The tool changes `fixed` to `fill` only where that cannot move anything at the design width:
the parent is a column, not wrapping and not hugging, its content box (width minus side padding)
is the element's width, the element has no side margins and is not pinned `stay`, and at every
website breakpoint that inherits the width the margins stay zero and the parent stays a
column. A breakpoint that gave the element its own `width` while inheriting `fixed` gets
`layout.width: 'fixed'` of its own. Apps are left alone (owner, 2026-11-02): an app shows in
a centred phone-width column, and filling that wider column moved its content off centre.
Everything else is listed with a reason (`parent-row`, `parent-padded`, `margins`, …) and left
alone. It edits only those fields in the JSON text; every other byte stays.

The validator warns (`full-width-fixed`) about every element the tool would change, so new
templates do not bring the problem back. Acceptance (`tools/fill-full-width.test.mjs`): `a
full-width fixed section in an unpadded column becomes fill, nothing else changes`, `skips a
full-width section whose parent pads it`, `skips a full-width section with side margins, on the
design or at a breakpoint`, `skips a full-width child of a row`, `an app is left alone: it shows in a phone-width
column, centred (owner, 2026-11-02)`, `is idempotent: a second run finds nothing and changes
nothing`; `src/layout-validate.test.ts`: `warns about a full-width section fixed at the design
width in an auto-layout column`.

### No negative text gaps (`packages/templates/tools/no-negative-text-gap.mjs`)

A text never covers the text above it (owner report, 2026-11-02: the hero subtitle of
`website-wetland-day-guadalajara-g33790` under its two-line title). In an auto-layout column a
text's top margin is its distance from the box of the text above; a negative one pulls it up
into that box. That is harmless where the box above has room below its ink (a big number's
line height, a label tucked beside it), but where the two inks meet, the lower text is drawn
over the upper one, on the canvas, in Present and in the export alike (all three lay out the
same margins). The catalogue had 173 texts with a top margin below −5 px right after a text,
in 106 templates; most came from designs whose absolute boxes already collided (the converter
keeps the designed distance as a negative margin) or from margins written against a stored
text height taller than the measured one.

The tool draws each website and app template with such a margin in the artboard harness
(`packages/artboard/dev/render.html`, `__inkBoxes`: every text's lines with their ink, the
glyphs' own outlines, real fonts, design width). A pair is left as it is when no line of the
lower text shares width with a line of the upper one (side by side), when their ink stays at
least 1 px apart, or when it is drawn one over the other on purpose: a shadow (the same words)
or a backdrop glyph (at most four characters at three times the other's size or more, or
faded below 0.5 opacity, with the text set at least 0.4 of the glyph's height into it).
Otherwise the lower text's `layout.margin.t` becomes the one that puts the designer's own gap
between the two inks: the median ink gap of the template's other pairs of the same two roles
that no negative margin pulls together, kept between half and twice a gap from the type sizes
(half the smaller size plus 0.15 of the larger), or that type gap where the template has none.
A tablet or phone override that carried the old margin follows (capped at 64 and 40 px, as
the converter caps them). Only those margins change; run `tools/settle-geometry.mjs` on the
changed templates afterwards. The pairs left as they are go, with their margins, into
`scripts/text-gaps-measured.json`; the validator warns (`text-overlaps-previous`, an error for
a template) about every pulled-up text in a website or app template that is not in it, so a
new or changed negative margin is measured before it ships.

Acceptance (`tools/no-negative-text-gap.test.mjs`): `the ink gap counts only lines that share
some width`, `a text whose ink meets the text above gets the template own gap between the two
inks`, `without a gap of its own the template takes one from the type sizes`, `leaves a
pulled-up text whose ink stays apart, side by side, a shadow or a backdrop glyph`, `a shallow
touch of a big short number is fixed, not taken for a backdrop`, `a breakpoint that carried
the old margin follows, capped as the converter caps it`, `the validator flags a pulled-up text
until it is measured with that margin`; `src/layout-validate.test.ts`: `warns about a text
pulled up into the text above that no measurement left apart`.

### PPTX, PDF, PNG, thumbnails

They read the stored geometry: the desktop design. They ignore `autoLayout`, `layout` and
`responsive`. PPTX export writes groups as today; PPTX import never creates auto layout.

## Apps (owner, 2026-10-22)

App screens use the same model and engine (`kind: 'app'` in `ResolveOptions`, `convertPage`,
`flowMarkup`); the editor gives them `layoutKind="app"`.

- **Base and breakpoints.** The design (390 wide) is the base, from 320 to 599 px: content
  reflows, text keeps its size, lists and cards fill the width. `tablet` applies from 600 to
  1023 px (`breakpointAt(width, 'app')`, `APP` in `layout/breakpoints.ts`); `phone` is unused.
  From 1024 px the app is a phone-wide column (`max-width: 480px`), centred on a neutral
  backdrop, unscaled. No fluid range.
- **Bars.** `layout.pin: 'top' | 'bottom'` on a child of the screen keeps it at the
  viewport's edge (`position: sticky`); a bottom bar takes the free space above it
  (`margin-top: auto` in a screen at least `100dvh` tall), so a short phone never clips the
  content and a tall one leaves no gap under the bar. The engine does the same with
  `viewportHeight`, and without one with the document's height, so that the design canvas shows the
  screen as the phone does (`a filling picture of an app screen has the height its bars leave, and
shrinks with it`). Pinned bars pad themselves with `env(safe-area-inset-*)` and the page
  sets `viewport-fit=cover`.
- **Tablet.** The scrolling content is a centred column (`APP.tabletContent`, 720 px; bars
  span the width); a list or grid of three or more similar cards is two to a line.
- **Design chrome.** `chrome: 'status-bar'` marks a phone status bar drawn in the design
  (the converter's `statusBar`: within the top 60 px, a `time` text or an element named
  status, battery, signal, clock, wifi or notch). The editor, PNG and PDF draw it; the HTML
  export and Present never do, and the top bar's padding leaves out its band (the device's
  own bar and safe area take its place). It is an absolute child of the top bar, so it never
  moves the flow.
- **Converter.** As for websites, without website breakpoints; the top band (≤ 160 px) is
  pinned top and a band within 60 px of the screen's bottom (≤ 160 px) pinned bottom; what
  spans most of its stack fills it with its insets kept on both sides; scaled art grows at
  most 1.25 × on a tablet.

## Layout engine (`packages/artboard/src/layout/`)

```ts
export interface Resolved {
  x: number // page px, at this width
  y: number
  width: number
  height: number
  hidden: boolean
  /** scaleContent groups and their descendants: the factor their content is drawn at */
  scale: number
}
/** measures a text box's height at a width (the editor: the canvas text layout; tests: a stub) */
export type MeasureText = (el: TextElement, width: number, fontSize: number) => number

export interface ResolveOptions {
  designWidth?: number // the stored design's width (doc.width); absent: `width`
  designHeight?: number // doc.height, for a page without its own height
  rtl?: boolean // rows run right to left
  kind?: 'site' | 'app' // an app's breakpoints (Apps)
  viewportHeight?: number // the screen's height: app screens grow to it (absent: to `designHeight`); `stay` pins measure from it
}
export function resolveLayout(
  page: Page,
  width: number,
  measure: MeasureText,
  opts?: ResolveOptions,
): { boxes: Map<string, Resolved>; height: number }
export function relayoutPage(
  page: Page,
  width: number,
  measure: MeasureText,
  opts?: ResolveOptions,
): Page
/** an element's height at a width at desktop, at the design width (what the converter uses) */
export function heightOf(el: CanvasElement, width: number, measure: MeasureText): number
```

- Pure; no DOM. `relayoutPage` writes the desktop result back into the stored geometry
  (`x`, `y` relative to the parent group as stored today, `width`, `height`, `Page.height`).
- **Breakpoint**: from `width` (≥ 1024 desktop, ≥ 640 tablet, else phone); every element is
  read through `effectiveElement`.
- **Page**: with `autoLayout`, the page is a container `width` wide whose height is
  its content's (hug); without, elements keep their stored boxes (scaled by nothing).
- **Container algorithm** (a subset of CSS flexbox, the one the export emits):
  1. Content box = the container's box minus padding.
  2. In-flow children: not `hidden`, not `absolute`, sorted by `order` then index.
  3. Main sizes: fixed → stored (or overridden) size, capped at the content size and at
     `minWidth`/`maxWidth`; hug → measured (text: `measure` at the cross size for a column,
     at its fixed width for a row; groups: recursively); fill → 0 for now.
  4. Lines: without `wrap` one line. With `wrap`, a child starts a new line when the line's
     main sizes (fill children count `minWidth` or 0) plus gaps and margins exceed the
     content size.
  5. Free space per line = content main size − sizes − gaps − margins. Fill children share
     the positive free space by `grow`, then clamp to `minWidth`/`maxWidth`; as in CSS flex
     layout, the boxes a clamp moves keep their clamped size and the others share the rest
     again by `grow`, until no clamp moves a box. A fill capped at its `maxWidth` therefore
     gives the room it cannot take to the other fills, in the editor as in the export (a
     single pass left a sibling at grow 1 beside a capped grow of 470 one pixel wide on a
     tablet, 2026-11-30). A row's fills give each a `grow` (their design widths) or none:
     a fill left at grow 1 beside a grow of its sibling's design width gets a sliver of the
     row whenever the sibling is not capped (template-semantics.md, Fill shares).
  6. Cross sizes: fill → the line's cross size (single line: the content's cross size;
     a hug container's cross size is its tallest child); hug text in a row → measured at
     its main size; `ratio` → main/cross from the stored ratio.
  7. Positions: `justify` distributes leftover main space (`space-between` with one child
     is `start`); `align` places each child across its line; margins add outside.
     A hug container then takes its content's size plus padding (a group with no content
     in flow: its design proportions, Sizing above).
  8. Absolute children are placed last, by their constraints against the container's
     resolved box, from their stored (desktop) offsets.
- **Absolute groups** (no `autoLayout`) resolve their children by constraints against the
  group's resolved box, from their offsets in the group's stored (desktop) box at every
  width, as the CSS export does: a size override at a breakpoint moves the box, not the
  design the constraints are measured from (2026-11-01). `scaleContent` groups resolve their children as their desktop
  boxes times `k = resolvedWidth / storedWidth` and pass `scale = k` down; their content is
  drawn as designed, so a child's own breakpoint overrides (`hidden` too) do not apply there,
  as on the canvas and in the export.
- **Text** inside auto layout wraps at its resolved width; its height is `measure` at that
  width and its size at that width (`fontSizeAt`, below).
- **The desktop range** (1024 px up to the design width) shrinks with the viewport so that a
  1024 px window shows the design rather than a squeezed copy of it (owner review of the
  prototype, 2026-10-22):
  - **fluid display type**: a text designed over 22 px is drawn at
    `max(floor, size × width / designWidth)`, where `floor` is its tablet `fontSize`, else
    the type minimum (responsive-web.md › Breakpoints) (`fontSizeAt`, `fluidFloor` in
    `layout/breakpoints.ts`);
  - **fluid spacing**: gaps, line gaps, padding and margins are multiplied by
    `clamp(0.7, width / designWidth, 1)`.
    Body and UI type (22 px or less), fixed sizes, tablet and phone are not fluid.
    A row of fixed-width boxes that fills the design's content width therefore runs past the
    window below the design width; templates make such boxes fill the row in proportion to
    their design widths, capped at them, and the template validator names any that remain
    (template-semantics.md, Rows in the desktop range).

Acceptance (`layout/resolve.test.ts`): `a column stacks children with gap and padding`,
`fill children share free space by grow`, `a fill capped at its maximum gives the rest of the row to the other fills`, `a fill raised to its minimum takes its room from the other fills`, `hug groups take their content size`, `wrap moves
children to the next line`, `justify space-between spreads children`, `align stretch fills
the cross axis`, `absolute children follow their constraints`, `scaleContent scales its
content`, `scaled art's children keep their design visibility at a breakpoint`, `a hug group of only absolute pictures keeps its design proportions`, `a hug group
of only absolute lines keeps its design height`, `a hug group with no shown children hugs its
padding`, `phone overrides tablet overrides desktop`, `hidden children take no space`,
`order reorders children`, `rtl rows run right to left`, `relayout at the document width
keeps a converted page's design boxes`, `absolute children are measured from the group's
stored box at a breakpoint`, `scaled art scales by its stored width at a breakpoint`.

## Canvas rendering

- The editor canvas has a **preview width** (the UI agent's switcher; default `doc.width`).
  At `doc.width` it renders the stored geometry, as today. At another width it renders
  `resolveLayout(page, previewWidth)`: `PageRenderer` takes an optional
  `boxes: Map<string, Resolved>` and draws each element at its resolved box (absolute, as
  today), hides `hidden` ones, uses the effective `fontSize`/`align`, and draws
  `scaleContent` content with `transform: scale(k)` from the group's top-left
  (`layout/render.ts`, `resolvedPage`; the group carries a drawn-only `drawScale`, which the
  parser drops). The page is `previewWidth` wide and `height` tall. `PageRenderer` also takes
  `designWidth` (the document's width) for fluid display type.
- Editing at desktop writes stored geometry (then `relayoutPage`). Editing at tablet or
  phone writes the change into that breakpoint's override (the UI agent's operations
  call `setOverride(el, bp, patch)` in `layout/breakpoints.ts`, which drops values equal to
  the inherited ones).
- A change the relayout undoes is no change: when the document after `relayoutPage` equals
  the one before (a measured text height below the box's `layout.minHeight`, which the
  layout raises back), the store keeps its document, so the canvas does not redraw and
  measure again in a loop.
  Acceptance: `store/editorStore.test.ts`, `a text height the layout's minimum height
overrides leaves the document as it was`.
- A hugging page stores its height in whole pixels, and the layout places its absolute
  children (a background stretched `top-bottom`) in that rounded box, so a relayout of an
  unchanged page changes nothing (else each one moved them by the rounding, and the canvas
  redrew and measured forever). Acceptance: `components/responsive/ops.test.ts`, `keeps a
stretched background still on a second relayout when its height is not whole pixels`.
- A drag inside an auto-layout group reorders children (drop index, with an insertion
  line) instead of moving them; Ctrl/⌘ at the drop takes the child out of the flow
  (`absolute`) and a drop outside the group (desktop) moves it to the parent
  (docs/spec/editors/website-app.md, Auto layout and breakpoints › Drag to reorder).
- **Layout frames.** In the editor a group with `autoLayout` is called a layout frame; its
  **ground** is the one child that is a shape or a picture, `absolute`, covering the
  group's stored box and painted behind the flow (the section background the converter
  makes). The editor shows and edits the ground's fill, corner radius and border as the
  frame's (docs/spec/editors.md › Layout frames); the data stay as they are.

## CSS export (`export/html/flow.ts`)

A website or app page with `autoLayout` exports as flow markup by default (owner,
2026-10-23); a page without it keeps the fixed export (CSS-scaled). The HTML export
dialog's **Exact layout** option (`HtmlExportOptions.exact`, shown when a page has auto
layout) exports every page fixed. No script lays out or scales anything. Acceptance
(`flow.test.ts`): `exact layout keeps the fixed export for pages with auto layout`.

- Each element keeps its rendered node (the same renderer); its desktop styles are inline,
  the root is `.al-page`, a group's flex container is its inner `div.al-in`:
  - container: `display:flex; flex-direction; gap; row-gap (lineGap); padding;
flex-wrap; align-items; justify-content` (`start`/`end` as `flex-start`/`flex-end`, which
    follow `dir`; padding and margins as physical sides, `l` and `r` turned round on a
    right-to-left page);
  - child: fixed `flex:none; width:Wpx; max-width:100%` (in a column, `max-width:calc(100% -
side margins)`, as the engine caps it, so a box set in from the edge shrinks under 1440
    instead of overflowing); fill on the main axis
    `flex:grow 1 0; min-width:0` (a column's height: Sizing); hug `flex:none; width:auto` (text: `width:auto` in a
    row, its content box); cross fill `align-self:stretch`; `ratio` `height:auto;
aspect-ratio:W/H; min-height:0` (the ratio alone sets the height: without the zero floor a
    stretched box grew to its content's automatic minimum, a 1,440 px square for a wave shape
    whose drawing is a square view box, 2026-11-02); text heights are `auto`; `margin`; `order`; a hug group with no
    content in flow `height:auto; aspect-ratio:W/H` of its stored size (all lines:
    `height:Hpx`), its `min-height` a floor, as the engine (Sizing);
  - absolute child: `position:absolute` with `left`/`right`/`width` or percentages
    (`scale`), `translate:-50%` for `center`; the parent is `position:relative`;
  - `scaleContent` group: `container-type:inline-size; aspect-ratio`, and every length
    inside it as `calc(N * var(--u))` with `--u: calc(100cqw / storedWidth)` (the
    prototype's unit rewrite). The stroke widths and dashes of the shapes in it are such
    lengths too, as the canvas draws them: a stroke that keeps its px width where its box is
    stretched is written with the group's unit (2026-12-31). Acceptance
    (`flow-cases.test.ts`): `the strokes in scaled content scale with it`;
  - ground pictures `object-fit: cover`. On a phone (websites) a page section's picture
    ground under its text (opaque, uncut, shown there, with content in flow, not holding the
    menu) is a band at
    the top in its design proportions (`aspect-ratio`, between half and three quarters of
    its width high), the section's content starts under it (`padding-top` plus that share
    of the width), and under the content the same picture with the same crop stays the
    ground (`.al-in::before`, `background: url() cropX% cropY% / cover`, the picture's
    filter; grounds behind the picture hidden). The stacked text covered nearly the whole
    picture before (2026-11-03, QA scan 3: 358 pictures in 326 websites). Acceptance
    (`flow.test.ts`): `a section picture under its text shows whole above the text on a phone`, `a section picture under the menu stays the ground on a phone`.
- **Units**: spacing (gap, padding, margin) is `calc(N * var(--s))`, with
  `--s: clamp(0.7px, calc(100vw / designWidth), 1px)` on desktop and `1px` below; a text's
  sizes are `calc(N * var(--fu))`, with `--fu: clamp(floor/size px, calc(100vw /
designWidth), 1px)` for desktop display type and `breakpointSize/size px` below. Below
  390 px no text reads under 12 px: a size under 12 px at some breakpoint is written
  `max(var(--fmin, 0px), calc(N * var(--fu)))`, with `--fmin: 12px` on `.al-page` only under
  390 px, so 390 px and up keep the design (2026-11-03: 2,610 texts in 453 templates read
  9–11 px at 320 px). A breakpoint's `--fu` is rounded up to four decimals, never down,
  so a designed breakpoint size is never read a fraction under it (14 px set to 12 px on a
  phone read 11.9994 px: QA scan 4, 42 texts in 12 templates). Acceptance (`flow.test.ts`):
  `text under 12 px reads at least 12 px below 390 px and as designed from 390 px up`,
  `a breakpoint's text size never computes under its designed size`.
- **Breakpoints**: one `@media (max-width:1023.98px)` and one `@media (max-width:639.98px)`
  block per page. Every element's declarations are computed at desktop, tablet and phone
  from the effective model (its own overrides and its parent's), and each block holds what
  differs from the width above it (`[data-el-id="…"]{…!important}`), so the browser's
  cascade is the model's. Rules that only add (a collapsed menu, an accordion, a swipe
  row's children, a breakpoint's alignment or line height) have no desktop set to differ
  from: the tablet's go in a block of the tablet's own range
  (`@media (min-width:640px) and (max-width:1023.98px)`) and the phone block states the
  phone's, so a phone can turn off what the tablet turned on. Where any sibling has an
  `order` at a breakpoint, every sibling exports its order there (its index when it has
  none), as the engine sorts them, shifted so the least is 0: the browser paints an absolute
  child of a flex container as `order: 0`, so a section moved first with a negative order
  would paint under the page's texture and its frame's grounds (QA scan 4, E10). An element hidden on desktop and shown at a breakpoint
  is in the markup, hidden on desktop by its CSS. Element ids in selectors are CSS-escaped
  (every character but a letter, a digit, `-` and `_`), so no id can end the `<style>`
  block.
- **QA rules** (QA run on feat/responsive-qa, 2026-10-23): on a phone every link is at least
  44 px tall (`:where(a.artboard-el, [data-href])`, weaker than any element's own rule, so a
  link hidden on a phone stays hidden; a button that is one link, a layout frame, is at least
  44 px tall through its content box, `a.artboard-el>.al-in`, so its label needs no height of
  its own and a taller design stays as tall); a link narrower than 44 px, and a link on a run
  of text, gets a hit area of at least 44 × 44 px (45, so rounding never leaves it short) around it without moving the layout (an `::after` under
  its content; a text holding links lets taps through everywhere but on its links, so a
  neighbour's hit area never takes a tap on a link's own letters; QA scan 3, E7); a designed `minHeight` shrinks with the desktop
  range's spacing (no empty bands at 1024); a fixed-width text in a row may shrink to its
  longest word before the row overflows (`flex: 0 1 auto; min-width: min-content`); text
  paints above the art it was set on (`z-index: 1`).
- **Wider than designed** (owner, 2026-11-02): above the design width a page-level section's
  ground and background span the window while its content keeps the design width, centred
  (the standard full-bleed pattern). The frame that holds the content (the section, or the
  first full-width frame inside it with side padding; frames without side padding are
  full-bleed bands and pass this on to theirs) adds to each padded side half of what it is
  wider than the design (`calc(padding + max(0px, calc(50% - half the design width)))`). A
  side designed with no padding (a column set against the window's edge, as a hero's text
  panel with its scrim) stays at the edge: the frame's flow children, which must all touch
  that edge, grow towards it by the same amount and move their own content in by it, so their
  grounds reach the edge and their content lines up with the other sections. A frame with no side
  padding passes this on: its full-width children (bands) centre their own content, and a
  narrower child placed from the start (or end) of the column takes the amount as extra
  margin, so it lines up too. Absolute
  children placed from a widened side move with the content; a ground covering its whole
  frame spans it. Every amount is `max(0px, …)` of a box's own width, so at and below the
  design width nothing moves (pixel-identical). Apps use the same rule in their desktop column
  (their design width is the phone's). Acceptance (`flow.test.ts`): `wider than designed, a
section spans the window and its content stays centred at the design width`, `wider than
designed, a column set against an open edge grows to it and keeps its content in place`, `wider
than designed, a narrower child of a section with no side padding moves in with the centred
content`.
- **A panel follows its column** (QA scan 3, E10, 2026-11-03; scan 4, 2026-11-04): a shape
  with a solid colour (any outline, tilted or not), placed (absolute) in a frame or on the
  page behind some of its columns, leaves the texts drawn on it on another ground at a
  breakpoint where it is hidden or, narrower than its frame, where a row in the frame stacks
  into a column (it keeps its place and size while its columns go full width). From that
  breakpoint each layout frame it held whole (with text, every text of it drawn on the panel, nothing
  nearer under it such as a card's own ground, and without a ground of its own) draws the panel's colour behind its content (`[data-gl-col]`,
  in the panel's colours in either scheme; past a text, or a frame with no side padding, by 6 px
  above and below and 12 px at the sides, so no letter stands at its edge, 2026-12-31) and the
  panel is left out; above it nothing
  changes. A frame with a ground of its own is on that ground, not the panel: the search
  stops there. A column held by panels at two depths takes the nearer one's. An unturned
  panel that fills its box (a rectangle, rounded or not, or a ticket; on a slanted or round
  one stacked text would run off the edge) under everything its frame holds in flow (a card's paper inside its border, a hero's box over
  a picture) stays the panel where a row inside stacks (2026-12-30): it grows with the frame,
  as far from its edges as designed while the frame's padding holds that, else as far as the
  padding leaves beside the room the content had on the panel. Not for apps (their screens keep the design width). Acceptance (`flow.test.ts`): `a card's paper inside
its border stays a panel where the card's buttons stack`, `a panel behind a row's
column follows the column where the row stacks`, `a tilted or shaped panel follows its
column too`, `a panel's colour reaches past a text that stands on it alone`, `a panel never paints a column that lies on a nearer frame's own ground`, `a
page-level panel hidden at a breakpoint follows the columns lying wholly on it`, `a panel
never paints a text drawn on a card's own inset ground`.
- **Room below a growing section** (owner, 2026-11-02): a hugging group with a minimum height
  and no bottom padding, whose design left room below its content, gets on desktop a bottom
  padding of its top padding (at least 24 px, at most the room it was designed with), so when
  a wide window grows its content past the minimum its last line keeps clear of the next
  section; at the design width nothing moves (the minimum height still wins). Acceptance
  (`flow.test.ts`): `a section that hugs past its minimum height keeps room below its last
line`.
- **Grounds, plain shapes and buttons**: a frame's plain ground is CSS on the frame, plain
  shapes and straight lines are `div`s with CSS, and a button is one `<a>` (docs/spec/editors/website-app.md,
  Website & App design, Semantic boxes and links); this runs on the rendered page before the
  flow restyling, so the copies a menu, an accordion or the call-to-action bar make are
  semantic too.
- **Pictures** in flow cover whatever box they get (`object-fit: cover`, the crop pan as
  `object-position`); a crop zoom and PowerPoint crops are not kept.
- **Pictures cut to a shape** (`mask`, docs/spec/editors/design-styles.md, Pictures cut to a shape)
  keep their shape at every width: the canvas's `clip-path: path(…)` is in the designed
  px and would not follow a box that CSS resizes, so the export clips with a CSS mask
  instead, an SVG of the outline (`viewBox` of the element's size,
  `preserveAspectRatio="none"`) stretched over the box (`mask-size: 100% 100%`). The
  outline is computed per breakpoint from the effective size (a phone override of the
  width or height gives the phone its own aspect-aware outline) and changes in the media
  blocks like any other declaration; between and below the designed sizes it stretches
  with the box. The border is the same outline, stretched the same way
  (`preserveAspectRatio="none"`) with `vector-effect: non-scaling-stroke`, so it stays on
  the shape and as wide as designed; a breakpoint with its own outline has its own border
  drawing, shown only there. Inside a `scaleContent` group the picture scales as one with
  the group, with the desktop outline. Acceptance (`flow.test.ts`): `a picture cut to a
shape exports its outline as a mask stretched over its box`, `a masked picture's border
stretches with the mask and keeps its width`, `a masked picture resized at a breakpoint
takes that breakpoint's outline`, `a masked picture in scaled content keeps its mask`;
  e2e (Chromium, `e2e/web/flow-export.spec.ts`): `a masked picture keeps its shape and
border at 1280 and 390`.
- **Groups with no content in flow** (Sizing): Acceptance (`flow.test.ts`): `a hug group
with only absolute children exports its design aspect ratio`, `a hug group of only lines
exports its design height`; e2e (Chromium, `e2e/web/flow-export.spec.ts`): `a picture
section with no content keeps its proportions at 672 and 390`. Templates
  (`packages/templates/src/responsive-pictures.test.ts`): `no website picture collapses at
tablet or phone widths`.
- **Soft line breaks**: below desktop, the designer's manual line breaks inside running
  text (`body`, `subtitle`, `caption`, `quote`, `footer`, `attribution`, or no role at
  22 px or less) are spaces when the line before has 20 or more characters, does not end a
  sentence or clause (`. ! ? : ;` and their wide forms) and the next line is not a list item
  (`softBreaks`, `softText` in `layout/breakpoints.ts`). In a `footer` a next line that starts
  with a capital letter or a digit keeps its break too: an address over the opening hours (`a
footer keeps the break before a line that starts anew`). Headings, short lines (addresses,
  verse) and lists keep their breaks. Export: each soft break is a `span.al-br` whose
  `white-space` is `normal` below 1024 px; the canvas preview and the engine's measure use
  `softText`.
- **Hyphenation**: below 1024 px running text, marked `.al-run`, takes `hyphens: auto` (the
  page's `lang` picks the rules); a heading, a title or any other text keeps its words whole
  (no hyphen is inserted: "or-ange" in a phone title) and every text may still break an
  overlong word that would not fit on its own line (`overflow-wrap`). Acceptance
  (`export/html/flow.test.ts`): `below desktop only running text hyphenates: a heading keeps
its words whole`. Korean text (`:lang(ko)`) uses `word-break: keep-all` at every width,
  with `overflow-wrap: anywhere` for a word too long to fit on its own.
- **Nav**: a group with `collapse` at a breakpoint is drawn there as
  `<details class="al-menu">` with a `<summary>` menu button (`aria-label`: "Menu" in the
  document's language) listing its link children, an external one opening in a new tab as in the nav (`an external
link in the collapsed menu opens in a new tab, as in the nav`); its own children are hidden at
  that breakpoint. The menu needs no script; a few lines close an open
  menu on Esc and return the focus to its button. Owner findings, 2026-11-03:
  - _Colours_: the panel is the ground the nav's links are drawn on (the shape under its first
    link, else the page's colour) and the links keep their colour; in each scheme a pair under
    4.5:1 takes that scheme's text on its ground instead (no scheme: black or white on the
    panel). The menu button keeps the links' own colour (it sits on the bar). Both schemes'
    values are written on the menu (`--menu-fg-l/-d`, `--menu-bg-l/-d`, `--menu-ink-l/-d`) and
    the scheme export leaves them (`data-scheme-owner="gc-kept"`).
  - _Place_: the panel hangs from the nav's inline-end edge: the boxes between the button and
    the first group across the bar (filled in a column or alone in its row, or fixed at least
    360 px on a phone, 720 px on a tablet), none of them holding an absolute child, are not
    positioned there, so that group's box is the panel's containing block; the button is
    stacked over its neighbours and the boxes holding an open menu over what follows them; `top: auto` keeps it under the button. It is
    at most the window less 2 × 16 px wide, scrolls on its own past the window's height
    less 96 px, mirrors on a right-to-left page (logical insets), has 44 px rows and a
    focus-visible outline.
- **Keyboard** (decision 2026-12-30): Tab reaches every link, button and field in the order of
  the page: the document order, and where a breakpoint's `order` changes it, the order shown
  (`reading-flow: flex-visual` on that container; a browser without it keeps the document
  order). A group's own columns are read one after the other. The skip link comes first
  (template-semantics.md). The focus ring is black between two white lines, so it shows on any
  ground and picture (the browser's own is lost on a dark one); on a swipe row's cards it is
  drawn inside, where the row does not cut it. Acceptance (`flow.test.ts`): `orders at a
breakpoint start at 0, so grounds and the page texture stay behind a section moved first`,
  `a link's focus ring shows on any ground, inside a swipe row's card`.
- **Motion**: Scroll motion, below.

Acceptance (`export/html/flow.test.ts`): `an auto-layout group exports as flex`, `a fixed box
in a column never outgrows its line less its side margins`,
`fill exports as flex-grow`, `breakpoint overrides become media rules`, `a collapsed nav
exports a details menu`, `the menu panel takes the ground its links are drawn on`, `menu
links under 4.5:1 on the panel take the scheme's text on its ground, in both schemes`, `a menu
without a scheme falls back to black or white on its panel`, `the menu panel hangs from the
nav's inline-end edge and stays inside the window`, `a group filling a row beside the brand is
not across the bar: the panel hangs from the row`, `Esc closes an open menu`, `pages
without auto layout keep the fixed export`; e2e (one
browser): `the exported page at 1440, 768 and 390 matches resolveLayout within 2 px`.

Additional acceptance: `Korean flow text keeps words together with an overlong-word fallback`
(`flow.test.ts`); `Korean phone headings wrap between words and very long words remain readable`
and `Snowshoe Runners footer links share one desktop row and navigate to Join`
(`e2e/web/flow-export.spec.ts`). The Snowshoe Runners footer's four links share the
available row width on desktop; below desktop they keep fixed widths and may wrap.
Unit acceptance (`packages/templates/src/template-fixes.test.ts`):
`Snowshoe Runners footer links fit one row at desktop widths on every page`.

Template fit repairs preserve source copy, translated copy and base type sizes. Their
navigation, inset cards, timelines and decorative captions follow the available width
at 1280, 768 and 390 px. Arabic and Hebrew source layouts and their left-to-right
translations use the same fitting containers; absolute anchors must respect the
document's reading direction. Height may grow with the text.
Acceptance (`packages/templates/src/translation-fit-overflow-5.test.ts`):
`remaining template layouts keep source and direction-changing exports inside every viewport: %s`.

### Honeycomb (owner, 2026-12-02)

A hive group (`honeycomb`, Data model) exports as a CSS grid of hexagons, never as
absolute boxes (`export/html/hive.ts`). The group's own box follows its parent like any
child, with `height:auto`. Its inner `div.al-in` becomes `.gl-hive`, a grid of `columns`
tracks one column pitch wide, each a percentage of the hive's own width (`(columns − 1)`
pitches and a cell), never equal parts of the box: the last track reaches past the hive
when the pitch is wider than a cell (a gap wider than `1/(2√3)` ≈ 28.87 % of a cell), and
stops short of its right edge otherwise; each cell is its child node, `aspect-ratio:1`, as
wide as a cell (`width` a percentage of its track), placed in its own slot by its index
(`grid-area: row/column`, per breakpoint), the next row pulled up by a negative bottom
margin and every second cell of a row moved half a row down (`translate`, so a cell's own
`transform` stays). The last row's cells have no bottom margin, and the grid's bottom
padding (half a row) is there only when that row has a lower cell, so the hive ends where
the editor's does. The cell rules are `!important`, so a flow child's inline `margin: 0px` never wins;
a cell that is neither a picture nor a shape keeps its design size, centred in its cell, as
in the editor; selectors are built with the flow export's `elSel`, which escapes every
character of an id outside `[A-Za-z0-9_-]`. The grid's bottom padding makes room for that half row, a share of the group's box (the
grid's containing block, which percentage padding resolves against). All lengths are
percentages of the grid, so the hive scales with the window. A picture fills its cell and
keeps its hexagon as the flow export's stretched mask (Pictures cut to a shape); a shape's
drawing stretches with its box. It runs over the flow markup (`hiveMarkup`, called by the
bundle after `flowMarkup`), its rules after the flow's. Below desktop the hive
collapses: 2 cells a row on a tablet (when it has more), 1 on a phone (each cell at most its
design width, centred, no offset). No script, no `clip-path: path()` in px. The cell size
is the pictures' and plain shapes' size (a drawn `path` shape is not a tile and keeps its
size, as in the editor); a hive of other cells only takes it from the pitch between its
first two cells' centres. A cell that is neither moves half a row down by its margins, never
by a `translate` (which would move it by its own height), and keeps its designed proportions
(`aspect-ratio` width/height; a text's height follows its lines). On desktop the grid spans
the whole hive, `(columns − 1)` pitches and a cell, from its first cell's top left, even when
the group's box (its children's bounds) is smaller, as when labels are narrower than their
cells; below desktop it fits the group's box. The hive never sets a cell's `display` or
`visibility`: a hidden cell is hidden by the flow export's own rules (`display:none` at the
breakpoints it is hidden at, its subtree with it), and because every cell has its own slot
the cells after it keep their columns and rows; a cell hidden everywhere has no node and
gets no rule. So an entrance's hidden state, a status bar's `display:none` and a hidden
hive's links stay as the flow left them. On a phone the hive is one column in reading order
(`grid-area:auto`). An app follows its own breakpoints (Apps): two columns in its tablet
range (600 to 1,023.98 px), its design's columns above and below it, never a site's phone
rules. A hive inside a hive is a grid too, each
hive's rules matching only its own grid. Acceptance
(`export/html/hive.test.ts`): `a hive exports as a CSS grid with interlocking rows`,
`a hive collapses to two columns on a tablet and one on a phone`, `a hive's pictures keep
their hexagon as a stretched mask`, `a hive overrides the cells’ own margins, and keeps any
other cell its size`, `a hostile element id cannot leave the style sheet`, `a hidden cell
keeps its place in the hive`, `a hive inside a hive lays out as a grid too`, `a hive of
labels takes its cell size from their pitch, and staggers them by margin`, `a drawn path in
a hive keeps its own size`, `a cell hidden on desktop and shown on a tablet keeps its slot on
desktop`, `an app's hive follows the app's breakpoints, its columns kept below the tablet
range`, `a hive's permanently hidden cells get no rules`, `a hive whose last row has one cell
reserves no half row below it`, `a link in a hive hidden on a tablet stays hidden there`,
`a short hive keeps its pitch and cell size in the export` (the geometry tests compute the boxes the CSS gives in
design px); in a real browser
(`e2e/web/flow-export.spec.ts`): `a hive interlocks in the real layout and collapses to one
column on a phone`. The converter keeps a hive whole: the cut takes it as one
leaf (`layout/cut.test.ts`: `a hive is one leaf`), so it never becomes a scaled canvas.

## Scroll motion (`animation/flow-scroll.ts`)

A page laid out by CSS keeps the design's scroll motion (docs/spec/motion.md §6, 9.11). The
structure is CSS; script only drives animation time, `transform` and the page's colour, and
without it every element shows its final state.

| Effect                             | Desktop (≥ 1024 px)                                                                                                                   | Below 1024 px                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Pin (`timeline.pins`)              | the section in `.al-pin` (its scroll length `d px + dv vh` as content after it, `::after`), `position: sticky; top: 0`                | no pin: the section scrolls                           |
| Pinned scrubs (`s.pin`)            | progress = how far the wrapper has scrolled past its section's top margin over its scroll length; the step's slice of it, as designed | final state                                           |
| Section scrubs, scroll values      | the design window moved with the step's section (`data-al-y`: its designed top)                                                       | final state                                           |
| Scroll fade, a stack's shrinking   | as section scrubs                                                                                                                     | start state: their end is not the design              |
| Scroll theme (page colour)         | as page scrubs; the colour is taken when its window ends                                                                              | the same                                              |
| Sticking (`s.stick`, sticky stack) | `position: sticky` at the designed offset (`.al-stick`, `--stick`)                                                                    | scrolls                                               |
| Parallax (`timeline.scroll`)       | the band's own `ViewTimeline` where supported (fine pointer), else its live box each frame; touch: half the move                      | tablet: as desktop; phone: off                        |
| h-scroll                           | as a pinned scrub                                                                                                                     | start state; the row is a swipe row (Mobile patterns) |

- Under `prefers-reduced-motion: reduce`, the system motion policy hides the
  `.al-pin::after` scroll spacer and resets `.al-pinned` and `.al-stick` to normal
  flow at every width. This is CSS and also works without JavaScript. The `always`
  policy keeps desktop pins and sticking; `never` emits no pin or stick structure.
  Acceptance: `system motion exports CSS that removes pin spacers and sticking under reduced motion`,
  `always motion keeps desktop pin spacers under reduced motion` (`flow.test.ts`),
  `never motion emits no flow pin or sticky-stack structure` (`flow.test.ts`),
  `reduced motion removes desktop pin gaps and sticking while readers scroll Four Weathers`
  (`e2e/web/flow-export.spec.ts`).
- A step's band is its top-level section: the page's child, or the child of a boxless
  wrapper on the page (`display: contents`, the semantic export's `main.gl-main`,
  template-semantics.md), never the wrapper itself. An element placed on the page outside
  the section its parallax band or scrub window was measured against carries that section's
  id (`step.sec`, never a match by designed top, which a decoration can share), and its
  step reads that section's live box. Ids are matched by value (an id with a quote finds its
  section and stops no other effect); the section that times a step also decides whether it
  is `position: fixed`; a window on a pinned section starts below the section's top margin
  in its `.al-pin` wrapper, as a pin's slice does. Acceptance: `a section id with a quote
finds its section and stops no other effect`, `a fixed decoration times its section scrub
by its section, not by page scroll`, `a page-placed fade on a pinned section starts below
the section’s top margin`, `a parallax picture in a section inside the
main landmark follows its section`, `a section scrub inside the main landmark follows its
section’s live top`, `a parallax on an element placed on the page itself follows the section
it was measured against` (`animation/flow-scroll.test.ts`), `a scroll step placed on the
page names the section it is measured against` (`animation/web4.test.ts`).
- Reveal reads each element's live box (responsive-web.md › Motion).
- A `scroll-scrub` with `over: page` uses the live CSS page's scroll range, like a
  page scroll value, without script layout or pin spacers. Acceptance: `page scrubs use the live CSS page
range`, `below desktop %s rests at its start, as designed` (`animation/flow-scroll.test.ts`) and `a page scrub compiles a whole-page
window` (`animation/web4.test.ts`). Whole-page instrument scrubs and values continue
  to follow user scrolling at every width and in reduced motion; automatic entrances,
  loops and parallax remain off there. Without script their stored final reference
  stays readable.
- Scroll values update their existing numeric text node without replacing styled runs.
  A whole-page HUD uses the page's scroll position and actual CSS height at every
  width. Acceptance: `page counts reach their final value at the end of the live CSS
page`, `fixed HUD counts follow page scroll and return to the final reading below
desktop` (`animation/flow-scroll.test.ts`).
- Acceptance: `export/html/flow-runtime.test.ts` (no layout writes); in a browser (review
  harness), a pinned section of a converted flagship plays frame for frame as the fixed
  export at 1440.

## Mobile patterns (owner, 2026-10-22)

Phone-specific forms the converter applies where they fit; each is an ordinary override, so
the editor can change or remove it per breakpoint. All are CSS.

| Pattern                   | Model                                                                                                                  | Converter applies it to                                                                                                                        | Export                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Swipe row**             | `autoLayout.swipe: true` on a row (an override)                                                                        | a wide row of three or more similar cards (groups within 30 % of each other's size, or a `collection`), on phone instead of stacking           | `overflow-x: auto; scroll-snap-type: x mandatory`; each child `flex: 0 0 min(80%, 320px)`, `scroll-snap-align: start`; on phone the row runs to the screen edges (below); the engine lays children out the same, past the right edge                                                                                                                                                                                                                                                                                                                                        |
| **Art direction**         | `layout.ratio` (width / height) overrides a picture's stored ratio; the crop pan (`cropX`, `cropY`) is its focal point | a picture taller than 4:5 or wider than 16:9, on phone: clamped into 4:5 … 16:9                                                                | `aspect-ratio`; the picture covers, `object-position` from the focal point                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Picture first**         | `order`                                                                                                                | a stacking row of a picture and its text: on phone the picture comes first                                                                     | `order`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Quiet decoration**      | `hidden`                                                                                                               | on phone, ornaments and decoration riding on text (`deco` ornament, accent or texture, and floaters on a text)                                 | `display: none`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Phone type rhythm**     | `fontSize`, `lineHeight` overrides                                                                                     | display type: phone size `min(size, 14 + 0.4 × size)` (a 116 px title 60, a 48 px heading 33); running text: line height at least 1.5 on phone | `--fu`, `line-height`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Sticky call to action** | `responsive.phone.ctaBar` on a page: the id of its primary call to action                                              | a website's first page with a call to action (a `cta` text, or a box holding one) in its first two sections                                    | a copy of the link, with the button it is the label of, or without one in the ink that reads on the bar in each scheme (2026-12-31), in `.al-cta-bar`, `position: sticky; bottom: 0` as the page's last block (so at the end it rests after the footer and covers nothing), shown only on phone, under the menu (z-index 15 < 20); where scroll-driven animations exist it fades in only once the page's own call to action has scrolled out (`view-timeline` on the source, `timeline-scope` on the page, range `exit`); `scroll-padding-bottom` keeps anchors clear of it |
| **Accordion**             | `accordion: true` on a stack (an override)                                                                             | on phone, a `faq` section's stack, or a stack of three or more heading-and-text pairs                                                          | each pair becomes `<details>` (the heading the `<summary>`); the designed stack is hidden there; a heading wraps beside the plus sign, which stays inside the card and takes its colour; the copies keep the colours of the elements they copy in both schemes, and a card its ground's (2026-12-31)                                                                                                                                                                                                                                                                        |

- **A phone swipe row runs to the screen edges** (owner, 2026-11-06). The row bleeds past
  the page's side padding to both edges of the screen, so the peeking next card is cut by the
  screen edge itself and reads as "swipe for more". At rest the first card still lines up with
  the page content's start edge, and at the end the last card scrolls fully into view with the
  same gutter after it; right-to-left pages mirror. The export knows the gutters from the model:
  on each side, the sum of the side paddings and side margins of the row's ancestors at phone
  (page included). The row's box takes those as negative side margins (stretched, no maximum
  width); its scrolling container takes them, plus the row's own side margin and padding, as its
  side padding and its `scroll-padding`, so snapping keeps the first card on the content edge.
  CSS only, no new elements; desktop and tablet are unchanged. Only a row whose ancestors all
  flow in columns at phone, each filling its line (fill, or fixed at least as wide as the phone
  range, with no narrower maximum width), bleeds; any other keeps its padded box. Acceptance:
  `a phone swipe row runs to the screen edges with the first card on the content edge`,
  `a right-to-left phone swipe row mirrors its bleed`, `a swipe row inside a narrow box keeps its
padded box` (`flow.test.ts`).
- `LayoutOverride` gains `lineHeight`, `accordion` (groups) and `ctaBar` (pages);
  `AutoLayout` gains `swipe`; `LayoutChild` gains `ratio`. The parser and validator accept
  them on the same terms as the other fields.

## Converter (`layout/convert.ts`)

`convertPage(page, width, measure, { rtl })` → `{ page, wrappers, stuck, drift, moved }`.
It turns an absolute website page into auto layout with the prototype's cut
(responsive-web.md › Converting absolute layout to flow, now `layout/cut.ts`), relayouts it
at the design width and reports how far any element's desktop box moved from the design
(`drift`, page px: a text by its alignment anchor and the top of its lines). It must run
where text can be measured: the dev harness's `__convertSite` measures on the rendered page
(`packages/artboard/dev/src/render.ts`); outside a browser `estimateTextHeight` is an
approximation (catalogue reports only).

| Cut node      | Becomes                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| page          | `Page.autoLayout` column, gap 0, padding 0                                                                                                                                                                                                                                                                                                                                                            |
| section       | the existing `role: section` group (else a new one), `autoLayout` column; width fill, height hug, `minHeight` its design height (tablet: 0); its content inset as padding (tablet: sides ≤ 40, top and bottom ≤ 64; phone: sides 20, ≤ 40); the gap above it as its top margin                                                                                                                        |
| ground        | absolute child, `left-right` × `top-bottom`, drawn first                                                                                                                                                                                                                                                                                                                                              |
| backdrop      | absolute child, `scale` × `scale`; a decorative plane larger than a tenth of the section is hidden on tablet and phone                                                                                                                                                                                                                                                                                |
| rows          | a group, `autoLayout` column, gap 0; each child's distance from the one above as its top margin (tablet ≤ 64, phone ≤ 40) and its inset from the start edge as its start margin (0 below desktop); children all centred on the stack: `align: center`                                                                                                                                                 |
| cols (wide)   | a group, `autoLayout` row, gap = the smallest gap (floored), the rest as start margins; children width fill, `grow` = their design width (text columns reach their real box where it fits); phone: `direction: column`, gap 28, stretch, margins 0; a column under 300 px on a 768 px tablet: the same on tablet; four or more: tablet `wrap` with `minWidth` half a tablet line                      |
| cols (narrow) | (under half the page wide, or in the topbar) a group, `autoLayout` row with `wrap`, children `fixed` at their widths                                                                                                                                                                                                                                                                                  |
| topbar        | (only the columns holding its links) its row split into two ends pushed apart (`justify: space-between`) at its widest space; below desktop the first end fills and the second hugs; its run of nav links (texts, or groups around one) a row with tablet `collapse`, `order: 99`, width hug; an end holding that menu and a button (no brand) collapses whole on phone, so header actions never clip |
| box           | a group, `autoLayout` column; the shape or picture an absolute `left-right` × `top-bottom` ground; padding the content's inset (the far side at most the near side, at least 24; tablet sides ≤ 40, phone ≤ 20); width fixed, height hug, `minHeight` the design height; below desktop a picture box keeps its proportions as `minHeight` (a shape box: 0)                                            |
| group         | the existing group (id, role, link, motion kept), `autoLayout` column holding its own cut                                                                                                                                                                                                                                                                                                             |
| canvas        | a group without auto layout, `scaleContent: true`, width fixed, height `ratio`                                                                                                                                                                                                                                                                                                                        |
| turned leaf   | (rotation ≠ 0) a `scaleContent` group of its turned bounds holding it                                                                                                                                                                                                                                                                                                                                 |
| floater       | an absolute `scale` × `scale` child of a group around its host (a text host: an auto-layout column; any other host: a `scaleContent` group)                                                                                                                                                                                                                                                           |
| leaf          | text width fixed (capped at its stack), height hug; pictures and shapes width fixed (fill in wide columns), height `ratio`; rules (≤ 8 px) height fixed; a vertical rule between wide columns is hidden where they stack                                                                                                                                                                              |

- **Charts drawn from parts** (a line, or a shape drawn by its own `path`, with the `chart`
  role or `deco: drawing`, over points, ticks, grid lines and labels) stay one `scaleContent`
  group: everything reaching into the plot's box (widened by 48 px sideways, 32 px up and
  down for axis labels) joins it, except headings and running text. A shape drawn by its
  own path counts only its path's extent (`pathBox`), so a line drawn over a page-sized box
  is where its line is. Labels in it scale with it; in a template, its reading texts
  (values, headings, captions) are then moved out by hand (Template validator,
  `scaled-text`).
- **Headings over columns** (live check 2026-11-07). A one-line text narrower than its box
  (a centred "How it works" in a 1,280 px box over three step columns) is cut by its ink,
  which can sit inside one column. When a centred or right-aligned text lies above or below
  two or more columns and its own box spans them all, the columns are not cut first, so
  the text is a row of its own above (or below) them. A start-aligned text is left alone:
  its ink already begins at the first column. Checked on every website and app template
  page flattened to an absolute page: 399 of 11,175 pages cut differently (143 templates),
  309 with less desktop drift, 8 with more (at most 94 px: a centred brand over a nav row,
  a right-aligned count over chips); stored templates are auto layout and never reach the
  cut (`../tmp/ai-live/cut-regress/`). Before, the heading joined
  the middle column, which widened to it and moved 112 px left of where it was designed
  (deepseek-v4-pro's Ledgerly page; `a heading over columns stays a row above them`).
- **Text partly over art** (a title over the edge of a picture or plain shape) is cut from
  it when the overlap is at most a third of the text's extent on that axis; the overlap
  stays as a negative margin, so the desktop is the design and a phone stacks them apart.
  A plain (unturned) shape or picture behind part of the text (a panel under a title, a
  picture under a caption) becomes a layer behind the rest (a box whose `behind` layer is
  placed by `scale` constraints), up to three layers, when the rest then cuts without text
  left in art; on a phone such a picture joins the flow first. Only text on turned pieces
  stays in scaled art.
- **Set-in pictures** (2026-11-01). A section's ground picture set in from the section's
  edges (a band of more than a tenth of the section left above or below it, or beside it) is
  a picture beside, above or below the section's text, not a ground: its design-px insets
  would leave it no room once the section hugs its text below desktop (0 px at 672 or 390).
  On the desktop it stays where it was designed; from tablet down it joins the flow at the
  section's full content width, height `ratio`, before the content (with 24 px below it)
  when it lies above every text, else after it (24 px above it), and the shapes drawn as
  layers of it (the same box: a fade, a frame) are hidden there. When a text lies over it, it
  is a ground after all: from tablet down it drops its insets and covers the section
  (`setInPicture`, `setInOverride`). Templates converted before the rule get the same
  override from `bun packages/templates/tools/set-in-pictures.ts --write`, for the pictures
  it fixes: those that keep less than half of their proportional height at 672 or 390
  (`packages/templates/src/responsive-pictures.test.ts`), covering only where the picture
  would have no area at all (a picture that is merely cut short keeps its text off it).
- Turned cards (a rotated shape holding content) are boxes of their own unturned size; a
  turned host with riders keeps its turned bounds; content reaching past its container
  keeps its width with the overhang as a negative margin; layers of one picture (a picture
  and frame or mask pieces sharing one box) are one scaled picture; content bleeding off the
  page keeps its overhang on the desktop and fills the section below it.
- Columns keep their texts' anchors: a centred text's column stays centred on its designed
  box, a right-aligned one keeps its right edge; a section's own stack (outside columns)
  reaches its texts' real boxes. Art running down most of the page (taller than 60 % of a
  long page) is the page's own background art, at its edge, hidden below desktop; it joins
  no section (not even the one around its middle, which would draw it over every section
  above). A page-wide one (at least 90 % of the width) is the page's ground: drawn first,
  `left-right` × `top-bottom` over the whole page, at every width.
- Sections over one another (a header over the hero's ground) merge: the later section
  group becomes a group of the first's content.
- New wrapper groups get ids `<page>-al-<n>`, no role. Element ids, roles, links,
  animations and translations are untouched.
- **Paint order.** Siblings that overlap keep the design's paint order: a canvas, and a
  host with its riders, draw their parts in the design's order, not the cut's (a tab bar's
  card stays behind its tabs); decoration taken out of a group's flow (a card or band
  behind part of a group) goes behind the group's content, unless the design drew it over
  everything there it overlaps (a stamp on a card). A card or picture drawn behind a text
  is never put over it.
- Text designed over 22 px gets a phone `fontSize` (the type minimum) and, from 40 px, a
  tablet one (`max(minimum, 0.68 × size)`, under the 0.71 a 1024 px window gives, so the
  desktop range is plain proportion).
- Art reaching past the page's edge is clipped to the page (a known drift).
- `convertGroup(group, measure, { rtl, designWidth, kind })` turns one group to auto layout (the editor's
  "auto layout" on a selection): its children cut as a section's are, laid out at the
  document's width (the desktop breakpoint, or an app's base) with the group at its own
  width and the design's own insets, so nothing moves; the group keeps its id, place, role, link, motion and own `layout`.
- Run on the six review sites first; report the rate over the catalogue
  (`packages/templates/tools/responsive-report.ts` in Node, the harness in a browser; the
  report measures a page already in auto layout as stored, its `scaleContent` groups and the
  reading texts in them, and converts only absolute pages);
  migrate nothing else until the owner agrees.

Acceptance (`layout/convert.test.ts`): `rows become a column group`, `columns become a row
group with fill weights`, `a canvas becomes a scaleContent group`, `the converted page
relayouts to its design boxes`, `columns stack on phone`, `the topbar collapses below
1024`; keeps backgrounds behind text: `a card drawn behind part of a group stays behind its
text`, `a scaled bar draws its card behind its labels`, `a page-wide ground stays behind
every section`, `a mark drawn behind a text stays behind it`; set-in pictures: `a picture
set in below a section's text joins the flow below desktop`, `a set-in picture under a text
covers its section below desktop`.
