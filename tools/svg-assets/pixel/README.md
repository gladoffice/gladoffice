<!-- SPDX-License-Identifier: Apache-2.0 -->

# Pixel assets: the `.px` text grid and its tools (proof of concept)

Status: proof of concept for the pixel-game asset family (owner, 2026-11-19). The drawer
writes a **text grid** (`<id>.px`, one palette letter per art pixel); `build.mjs` turns it
into the asset's SVG. Library integration (the `pixel` style in
`docs/spec/svg-asset-library.md`, the checker, frame playback in the editors) waits for the
owner's review of the pilot; until then this file is the format's specification.

Node 20 or later, no dependencies, no network.

```bash
node tools/svg-assets/pixel/build.mjs <file.px | folder>... [--out dir]          # .px → <id>.svg
node tools/svg-assets/pixel/validate.mjs <file.px | folder>... [--list list.json] [--report r.md]
node tools/svg-assets/pixel/preview.mjs <file.px | folder>... [--map m.pxmap]... --out sheet.html
node --test tools/svg-assets/pixel/tests/pixel.test.mjs
```

## The `.px` file

```
# comments start with "#"
id: tiles-pf-grass-top-pixel
name: Grass-topped soil tile, top
tags: grass, ground, tile, platformer, terrain
category: tiles
view: side
grid: 16x16
palette: meadow-24
tile: slice9 set pf-grass piece top
author: GPT-6.2 Astra xhigh
legend:
  . = none
  G = grass
  g = grass.light
  S = soil
pixels
gggGgggGggGgggGg
…16 rows of 16 letters…
```

- **Header** (`key: value`, in any order before `legend:`): `id` (kebab-case, ends in
  `-pixel`, equals the file name), `name` (English, at most 40 characters), `tags` (3–8,
  comma-separated), `category` (`people`, `animals`, `objects`, `vehicles`, `buildings`,
  `nature`, `symbols`, `tiles`), `view` (`side`: side view facing right; `top-down`: the
  ground seen from above, standing things showing their front; `icon`: UI and effects),
  `grid` (`WxH` art pixels, 1–256 each), `palette` (a file of `palettes/`), `author`.
  Optional: `tile` (below); for animated assets `fps` (1–30) and one `clip:` line per clip.
- **Legend**: `  <letter> = <swatch>` or `<swatch>.<tone>` of the palette, one per line,
  indented. Letters are `A–Z`, `a–z`, `0–9`; `.` is always transparent (`. = none`). Only
  the palette's colours exist: there is no way to write any other colour.
- **Pixels**: a still has one block after `pixels`; an animated asset has one block per
  frame after `frame <name>` (kebab-case, unique). Every block has exactly `H` rows of
  exactly `W` letters, all in the legend. The first frame is the setup (what a browser,
  the thumbnail and an insert show).
- **Clips**: `clip: walk = walk-1 walk-2 walk-3 walk-4` (frame names in play order, a
  frame may repeat). Every frame belongs to some clip (else a warning).
- **Tiles**: `tile: <kind> [set <set id>] [piece <piece>]`. Kinds: `fill` (repeats both
  ways), `wrap-x` (repeats sideways: parallax layers), `strip-y` (repeats downwards),
  `slice9` (pieces `top-left`, `top`, `top-right`, `left`, `fill`, `right`, `bottom-left`,
  `bottom`, `bottom-right`, `inner-top-left`, `inner-top-right`, …, or `sheet` for a 3×3
  sheet), `slice3` (`left`, `middle`, `right`), `edge13` (the 13-piece edge set: four outer
  corners, four edges, the fill, four inner corners). Neighbouring pieces of one set share
  their common edge pixel for pixel.

## The SVG it makes

- `viewBox="0 0 W H"` in art pixels; `width` and `height` are the grid times `k`, the
  largest whole number that keeps the longer side at most 1000 (16→62, 24→41, 48→20);
  `shape-rendering="crispEdges"`. All coordinates are whole numbers.
- The metadata block of svg-asset-library.md section 2 with `style: "pixel"`, `rig`
  `frames` (animated) or `none`, `size: null`, `ground` (side-view people, animals and
  vehicles: the row under the lowest painted pixel of the first frame), the swatches the
  asset uses (palette ids and tones), and a `pixel` field:
  `{ grid, zoom, palette, tile?, frames?: { fps, clips } }`.
- One `<path>` per colour with `data-gladoffice-swatch`; pixels are merged into rectangles
  (`M x y h w v h h -w z`): horizontal runs, extended downwards while the next row repeats
  the run.
- An animated asset has one group per frame,
  `<g data-gladoffice-bone="sprite" data-gladoffice-slot="sprite" data-gladoffice-skin="<frame>">`
  (the swappable parts of svg-asset-library.md section 8); every group after the first has
  `opacity="0"`, so any browser shows the first frame.
- The SVG is at most 40 KB (a warning above 24 KB).

## The validator

Errors: the header, the legend (unknown letters, a colour outside the palette, `.` not
transparent), the grid (a frame with the wrong number of rows or a row of the wrong
length), frames (unnamed in an animated asset, repeated, empty), clips (missing, naming an
unknown frame; a still with clips or `fps`), the size, the built SVG next to the `.px`
missing or different from what `build.mjs` makes (`--no-svg` skips that), and with
`--list` a grid, palette, frame count, category, view or name different from the list row.
A list id with no `.px` also fails the run (exit code 1).
Warnings: an unused legend letter, a frame in no clip, a side-view character whose
lowest painted row differs from the first frame's in a grounded frame (frames named
`jump…`, `fall…`, `hurt…`, `climb…`, `fly…`, `flap…`, `hop…` may leave the ground), an SVG
over 24 KB.

## The contact sheet and `.pxmap`

`preview.mjs` writes one self-contained HTML page: per asset the SVG at 4×, the art at 1×
and at the whole scale that fits a 240 px box, the moss-4 (four-shade) version by
lightness, every frame, each clip playing at its `fps`, and for tiles a tiling preview
(`fill` 3×3, horizontal pieces 3×1, vertical pieces 1×3, a `slice9` sheet laid out 5×4
pieces). A `.pxmap` lays assets on a grid of cells:

```
cell: 16x16
zoom: 3
legend:
  a = tiles-pf-grass-top-left-pixel
  b = tiles-pf-grass-top-pixel
  . = none
rows:
abbb
```

An asset larger than a cell is drawn from its cell's top left corner, in row order.

## Palettes

`palettes/meadow-24.json` (24 colours, side-view platformer), `hearth-16.json` (16, top-down
RPG), `moss-4.json` (four shades of green, our own values). Original values, CC0 1.0.
