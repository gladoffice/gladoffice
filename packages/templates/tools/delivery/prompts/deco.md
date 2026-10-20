# Task: decoration kinds the inference was unsure about

GladOffice templates (posters, slides, websites, cards…) will be restyled in one click: a visual
style recolours, redraws and swaps decoration by its kind. Every element without a `role` is
decoration and gets a kind (`deco`). A script proposed kinds for all of them; for the elements in
`input.json` it was unsure. Decide each one by looking at the template.

`input.json` here is an array, one record per template: `id`, `category`, `size`, and `pages`, each
with `page` (1-based), `render` (a PNG of the page as designed) and `decoRender` (the same page with
every decoration kind drawn as a labelled outline: solid where the element already carries a kind,
dashed with "?" where the script was unsure) and `elements`: the unsure ones, each with `key`, `id`,
`type`, its `box` `[x, y, width, height]` in page pixels, fill, stroke, shape, picture
description, the script's `proposal` (kind, or kind/ornament kind) and its `reason`. Look at both renders of every page that has unsure elements: find each
element by its box, then decide.

Write `output.json` here: `{ "<key>": "<kind>" | "ornament/<ornament kind>" | null, … }` with every
`key` of `input.json`, nothing else. Do not modify or create any other file. Do not run network
commands.

## The kinds

- `ground` — a shape filling (most of) the page behind everything: the page's colour field.
- `texture` — a full-bleed texture (paper, grain, cloth) at the very bottom of the page.
- `card` — a panel content sits on (a box behind text or a picture, a band behind a headline, an
  edge-to-edge band).
- `accent` — a small solid mark that emphasises: a dot, a bar under a title, a tab, a highlight
  block, a badge shape, an arrow on a button.
- `divider` — a line or thin rule that separates content.
- `border` — an outline around the page, a card or a picture (a frame drawn as a stroke).
- `ornament-line` — a decorative line that is ornament rather than structure (a wavy, dotted or
  stitched flourish line, a scalloped edge strip drawn as a line).
- `connector` — a line or arrow that links two pieces of content (timeline rails, flow arrows).
- `ornament` — a decorative piece with its own shape; give its kind: `ornament/corner` (corner
  piece), `ornament/divider` (a centred flourish between blocks), `ornament/sticker` (a standalone
  motif: star, sparkle, flower, blob, doodle), `ornament/edge` (a strip along an edge), or
  `ornament/frame` (a frame piece around content).
- `drawing` — a part of an illustration, a chart, an icon or a diagram drawn from shapes and lines
  (axes, bars, leaves of a drawn plant, strokes of a drawn object). A style never restyles it. If
  one part of a drawing is `drawing`, every part of it is.
- `null` — no kind: the element is not decoration at all (it is content that should have had a
  role) or nothing fits. Use it rarely.

## Rules

- Decide by what the element does on the page, not by its type alone: a long thin rectangle under
  a heading is a `divider` or an `accent`, not a `card`.
- Keep the proposal when it is right; change it only when the render shows otherwise.
- Elements of one drawing get the same kind (`drawing`); repeated identical pieces get the same kind.

## Before you finish

Check `output.json` with a small script: it parses, has exactly the keys of `input.json`, every value
is `null` or one of the kinds above (an ornament with one of its five kinds). Fix and rewrite if
anything fails.
