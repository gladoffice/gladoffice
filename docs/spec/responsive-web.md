<!-- SPDX-License-Identifier: Apache-2.0 -->

# Responsive websites

Status: **prototype** behind a flag (`responsive` export option, 2026-10-22), superseded by
[auto-layout.md](auto-layout.md) (v2: auto layout and breakpoints in the editor), which
reuses this converter as its migration and this spec's Motion and Nav rules. The default
HTML export is still the fixed 1440 px page scaled to the window (docs/spec/editors/website-app.md,
Website & App design › Export). This spec is the target; "Plan" at the end says what is
built and what is left.

## Pure CSS layout (hard rule)

Layout is CSS only; script may animate `transform` and `opacity` as a progressive
enhancement, never sizes or positions, and a page without script is complete. The rule and
its test are in [auto-layout.md](auto-layout.md) › Pure CSS layout.

## Why

An exported website today is a 1440 px page of absolutely placed boxes, scaled to the
window. On a phone the page shrinks to 27 %: 18 px body text becomes 5 px, nothing reflows,
nothing stacks. The owner bans JavaScript for layout and scaling (2026-10-22). A website
must adapt with CSS alone: content reflows to the viewport width, text stays readable, and
on a phone sections stack instead of shrinking.

## Scope

- **Websites only** (document kind `site`). The design in the editor stays a fixed 1440 px
  artboard; responsiveness is how the website _export_ (and Present, which shows the
  export) lays it out.
- **Apps** reflow too (owner, 2026-10-22): [auto-layout.md](auto-layout.md) › Apps.
- **Decks and designs** keep the fixed design.
- **PPTX, PDF and PNG** keep the fixed design: they render the artboard, never the
  responsive export.
- **v1 is automatic.** No new authoring is required: every existing website template
  converts as it is. Authoring hints and per-breakpoint overrides come later (Editor).

## Model

A page is a vertical **stack of sections**.

- **Section.** A `role: section` group is a section. Elements outside every section are cut
  into bands at the y positions no content element crosses (the bands an author draws as
  full-width background rects). A section is a full-bleed block: its background (the page
  background, a full-width rect or picture behind it) spans the viewport.
- **Ground.** In a section, an element that is not text and covers at least 90 % of the
  page's width and 70 % of the section's height is the section's ground: it is stretched
  behind the section (`position:absolute; inset:0`); a picture covers (`object-fit:
cover`).
- **Container.** The section's content sits in a centred container, `max-width` the
  design's width (1440), with fluid side padding: the design's own left margin, scaled with
  the viewport and never under 16 px.
- **Content tree.** Inside the container the content is a tree of **rows** (a vertical
  stack), **columns** (a horizontal grid), **boxes** (a card or a button: a shape or
  picture with content inside it) and **leaves** (one element). What cannot be expressed
  as rows and columns stays a **canvas** (below).
- **Full-bleed rows.** A row whose content spans the page's full width (a picture strip, a
  marquee) leaves the container's padding and spans the viewport.

## Converting absolute layout to flow

`responsiveLayout(page, width)` (`packages/artboard/src/export/html/responsive/layout.ts`)
is a pure function of the page. Every box is the element's axis-aligned bounding box
(rotated elements by their rotated bounds).

1. **Sections**, as above. A section's box is its group's box, or the band.
2. **Classify** each element of a section:
   - _ground_ (above);
   - _backdrop_: decoration (an element without a content role, or with `deco`) that is
     larger than a quarter of the section or overlaps two or more content elements. It is
     drawn behind the content, placed in percentages of the section's box;
   - _floater_: other decoration that overlaps one content element (a sticker on a picture,
     an underline swash under a heading). It rides on that element (its **host**), placed
     in percentages of the host's box;
   - _content_: everything else.
3. **Cut** the content recursively (XY-cut):
   - project the boxes on the y axis; each gap between them (overlaps of at most 4 page px
     are not overlaps) cuts the set into **rows**;
   - a single row is projected on the x axis; each gap cuts it into **columns**;
   - a set that neither cut splits is a **box** when one shape or picture contains all the
     others (within 4 page px): the shape or picture is the box's background and the others
     are cut again inside it (its insets become padding);
   - otherwise the set is a **canvas**.
4. **Canvas.** Overlapping art (collages, cut-outs over pictures, rotated stickers, text
   set over art) keeps its absolute layout inside a box with the canvas's aspect ratio
   (`aspect-ratio`, `container-type: inline-size`); every length inside it is in units of
   the canvas's own width (`cqw`), so the canvas scales only itself, never the page.
5. **Right to left.** Columns are emitted in reading order. In a page whose language is
   right to left (`dir="rtl"`, docs/spec/editors.md, HTML export language) the first
   column is the rightmost box, and the grid runs right to left, so the desktop layout is
   the design and the phone stack reads from the start.

A page **converts cleanly** when every reading text (`title`, `heading`, `subtitle`, `body`,
`list`, `quote`, `cta`, `nav`, `eyebrow`, `stat`, `caption`, `price`, `contact`) is in flow,
that is not inside a canvas. A template converts cleanly when all its pages do. The rest
need a hand pass (Plan).

## Emitting HTML and CSS

`responsiveMarkup` rewrites the export's own rendered page (the markup the fixed export
uses; no second renderer): it moves the element nodes into the section, container, row,
column and box elements and rewrites their absolute positions. No script lays out or scales
anything.

- **Units.** Every length inside an element is rewritten to `calc(N * var(--u))`, where
  `--u` is one design pixel at the current size:
  - a text leaf: `clamp(m/N px, 100vw / 1440, 1px)` — the type scales with the viewport,
    never above the design and never under its minimum `m` (below);
  - a picture, shape or other leaf: `calc(100cqw / w)` of its own box (`w` its design
    width), so it scales with its column;
  - a canvas: `calc(100cqw / w)` of the canvas.
- **Rows** are a flex column. The space between rows is the design's gap, scaled like text
  (`clamp(0.4·g, g / 14.4 vw, g)`). A row narrower than its parent keeps its design inset
  and width as percentages on desktop and tablet, and takes the full width on phone.
- **Columns** are a CSS grid whose tracks are the design's widths and gaps in `fr` (each
  content track `minmax(0, Wfr)`), so at 1440 the columns are where the design has them.
  Each column keeps its design offset from the row's top (scaled like a gap); `align-self:
start`.
- **Boxes** are `position:relative` blocks with their background element stretched behind
  (`inset:0`); their padding is the content's design inset, scaled like a gap. A box's
  minimum height is its design height on desktop.
- **Text** is `height: auto` (its design height becomes nothing); its width is its column's.
- **Pictures** keep their aspect ratio; a picture used as ground or a box background
  covers (`object-fit: cover`).
- **Thin shapes** (dividers and rules, at most 8 px thick) keep their thickness in px and
  take their column's width or height.

### Breakpoints

| Width        | Name    | Layout                                                                                             |
| ------------ | ------- | -------------------------------------------------------------------------------------------------- |
| ≥ 1024 px    | desktop | the design: rows, columns at their design widths, scaled with the viewport below 1440              |
| 640–1023 px  | tablet  | as desktop; a row of four or more columns wraps into two columns                                   |
| < 640 px     | phone   | columns stack in reading order; rows and text take the full width; column offsets drop; nav menu  |

- **Type** uses the web type scale (packages/templates/AUTHORING.md, Web type scale): a text
  of design size `N` px has the minimum size `m = N` for `N ≤ 16`, `m = max(15, 0.9·N)` up
  to 22 px (body and UI stay readable), and `m = min(N, 12 + 0.36·N)` above (a 48 px
  heading is at least 29 px, a 120 px title 55 px).
- **Pictures** in a stacked column take the full width at their aspect ratio; one wider
  than 2.5:1 is cropped to 16:9 on phone (`object-fit: cover`).
- A **canvas** in a stacked column takes the full width at its aspect ratio.

### Nav

The nav is the top section (or the band in the top 220 px) holding two or more `role: nav`
texts with links.

- Desktop: the converted row, as designed, with its nav states.
- Below 1024 px (tablet and phone; the links do not fit a tablet bar): the brand stays;
  the links and the bar's call to action collapse into a menu
  without script, a `<details class="r-menu">` whose `<summary>` is a menu button
  (`aria-label` "Menu" in the document's language). Opened, it lists the links in the nav's
  font and colours, the page it is on marked (its nav state's `active`).
- The details element is hidden at desktop width and the designed links are hidden below
  1024 px (CSS `@media`), so each width has one set of links in the accessibility tree.

## Motion

Scroll motion (docs/spec/motion.md §6 and 9.11) reads positions. In a reflowing page these
are the live positions of the element nodes, never the design's y.

| Effect                          | Responsive page                                                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Scroll reveal (6.1)             | the item's top and bottom are its node's `getBoundingClientRect()` read on scroll (one read a frame); sections reveal as units    |
| Hover, nav states (6.2, 9.30)   | unchanged (pure CSS and element events)                                                                                            |
| Loops                           | unchanged                                                                                                                          |
| Parallax (6.3)                  | the band's range is measured from the band's node on load and resize instead of design px × k; off on phone                      |
| Sticky nav (6.4)                | CSS `position: sticky` on the nav section                                                                                         |
| Sticky stack (6.4)              | CSS `position: sticky` on each card (top offset 40 px × index); off on phone when a card is taller than 70 % of the viewport       |
| Pin, pin-scrub, h-scroll (6.5–6.7) | measure each pin's section node on load and resize (top, height) and map step windows from design px to live px by linear interpolation inside the section; **off on phone and tablet**: the final state shows, the page does not grow |
| Scroll-scrubbed sequences (6.6) | as pins: windows mapped to the section's live box; off on phone                                                                    |
| Scroll theme (page colour)      | windows mapped to the live box of the step's anchor section; kept on every width                                                  |
| Count / scroll value            | mapped like scrubs; off on phone (the final number shows)                                                                          |

Measuring positions is not layout: the runtime reads where CSS put things and never sets a
size or a scale. As built in v2: [auto-layout.md](auto-layout.md) › Scroll motion (pins are
CSS sticky; scrubs, theme and parallax are driven from live boxes; below 1024 px pins and
scrubs rest at their end).

## Editor

- **Width preview.** The Present view of a website gets a width switch (desktop 1440,
  tablet 768, phone 390) that sizes its frame, so a designer sees the responsive export
  before exporting. Later the canvas can show a phone preview beside the artboard.
- **Hints, later.** Per-section and per-element hints a designer can set where the
  automatic conversion is wrong: "keep as one picture" (force a canvas), "stack order",
  "hide on phone", "full bleed". Stored on the element as `responsive` (not yet in the
  model); the converter reads them before its own rules.
- **Per-breakpoint overrides, later.** Text size and visibility per breakpoint.
- v1 needs none of it: existing templates convert automatically.

## Plan

Built (prototype): the converter (`layout.ts`), the markup rewrite (`emit.ts`), the
`responsive` flag on `exportHtmlFiles` / `buildHtmlFiles` and the artboard dev harness
(`__exportHtml(t, { responsive: true })`), live-position reveal; a catalogue report
(`packages/templates/tools/responsive-report.ts`) counting clean conversions.

Left before it is the default: live-measured pins, scrubs and parallax; the Present width
switch; hand passes on the templates the report lists; then the flag becomes the default
for websites and the fixed export stays behind an "exact layout" option.

## Acceptance

Unit (`packages/artboard/src/export/html/responsive/layout.test.ts`):

- `cuts a section into rows by vertical gaps`
- `cuts a row into columns by horizontal gaps`
- `columns run right to left on an rtl page`
- `a shape holding text is a box with padding`
- `overlapping art stays a canvas`
- `full-width background rects are a section ground`
- `a small decoration over a picture rides on it`
- `role: section groups are sections`
- `bands without section groups are cut where nothing crosses`
- `a page converts cleanly when no reading text is in a canvas`

Emit (`responsive/emit.test.ts`):

- `the responsive export has no scale script and no absolute page`
- `text lengths become design units`
- `a nav collapses into a details menu on phone`
