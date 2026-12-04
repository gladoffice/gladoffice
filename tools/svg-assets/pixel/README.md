<!-- SPDX-License-Identifier: Apache-2.0 -->

# Pixel assets: the `.px` text grid and its tools (proof of concept)

Status: proof of concept for the pixel-game asset family (owner, 2026-11-19). The drawer
writes a **text grid** (`<id>.px`, one palette letter per art pixel); `build.mjs` turns it
into the asset's SVG. Library integration (the `pixel` style in
`docs/spec/svg-asset-library.md`, the checker, frame playback in the editors) waits for the
owner's review of the pilot; until then this file is the format's specification.

Node 20 or later (`insert.mjs`: 22.18 or later), no dependencies, no network.

```bash
node tools/svg-assets/pixel/build.mjs <file.px | folder>... [--out dir]          # .px → <id>.svg
node tools/svg-assets/pixel/raster.mjs <file.px | folder>... [--out dir]         # .px → <id>.png (APNG when animated)
node tools/svg-assets/pixel/validate.mjs <file.px | folder>... [--list list.json] [--report r.md]
node tools/svg-assets/pixel/preview.mjs <file.px | folder>... [--map m.pxmap]... --out sheet.html
node tools/svg-assets/pixel/seams.mjs <file.px | folder>... [--report r.md]       # tile seams across a set
node tools/svg-assets/pixel/check-picture.mjs <file.png>... --scale k --palette id[,id] [--max-kb 400]
node tools/svg-assets/pixel/compose.mjs <map.pxmap> <folder>... --out m.svg|m.png [--scale k] [--frame f] [--palette moss-4]
node tools/svg-assets/pixel/insert.mjs <asset-id> [--scale 4] [--x n --y n] [--clip walk] [--flip] [--palette moss-4] [--prefix id] [--out el.json]
node tools/svg-assets/pixel/insert.mjs <map.pxmap> <folder>... [--scale 4] [--x n --y n] [--frame f] [--palette moss-4] [--prefix id]
node tools/svg-assets/pixel/editor.mjs <folder> [--port 4190]                    # the editor, served
node tools/svg-assets/pixel/editor.mjs --standalone editor.html                  # the editor, one file
node --test tools/svg-assets/pixel/tests/*.test.mjs
```

Code: `px-core.mjs` is the format (parse, check, build, `.pxmap`), with no imports so the
editor page can inline it; `px-edit.mjs` writes `.px` text back; `px.mjs` adds the Node side
(palette files, folders) and re-exports both.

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
  `nature`, `symbols`, `tiles`), `view` (`side`: side view facing right; `top`: the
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
  their common edge pixel for pixel: the right column of a piece equals the left column of
  the piece to its right (so a repeating piece's left and right columns are the same
  pixels), and likewise bottom row and top row. `seams.mjs` checks this across every piece
  it is given (errors) and warns when a lone `fill` or `wrap-x` tile's opposite edges differ;
  give it the folders of the approved pieces too.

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

## The PNG and APNG it makes

`raster.mjs` makes the asset's picture for the picture library (svg-asset-library.md
section 15, Pictures; `packages/templates/IMAGES.md` section 11c) from the same `.px`:

- A still is an RGBA PNG at the grid size, one image pixel per art pixel: `.` fully
  transparent, every other letter its palette colour, opaque.
- An animated asset is always an APNG at the grid size. It plays its **first clip that
  moves** forever (`num_plays` 0): the first clip, or, when that one holds a single frame
  (`idle = closed`), the next clip with two frames or more; with no such clip, every frame
  once in file order. One APNG frame per slot, consecutive repeats of a frame merged into one
  frame with the summed delay, a slot lasting `1000 / fps` ms (written exactly: `delay_num`
  the slots, `delay_den` the fps). The first APNG frame, the clip's first frame, is also the
  default image a reader without APNG shows. Each frame covers the grid and replaces the one
  before (`dispose_op` 0, `blend_op` 0).
- The bytes are deterministic: filter 0 on every row, zlib level 9, no time or text chunks.

`png.mjs` is the PNG and APNG writer (CRC-32 and chunks of its own; `node:zlib` deflates),
shared with `compose.mjs`. Node built-ins only, like the other tools here.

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
`compose.mjs` turns a map into one picture: an SVG in art pixels, or a PNG at a whole scale
(nearest neighbour), at one frame and optionally in a four-shade palette.

`insert.mjs` prints the native elements a template places (artboard element JSON, one
group) for an asset or a composed map, made by the app's own converter
(`packages/artboard/src/media/svg-asset-native.ts`), so a template gets exactly what the
host's insert makes (svg-asset-library.md section 15, Insert for templates): whole scales
only, `--x`/`--y` snapped to multiples of the scale, the asset's `assetId` (and `assetPack`
when read from a library bundle that `packs.json` pins), a map as one group with the
`assetIds` it draws. Assets are read from `apps/svg/library` (`--library dir|none`), else
built from their `.px` (`apps/svg/pixel-sources`, or the folders given). It needs Node 22.18
or later (Node's type stripping loads the converter) and the repository's layout around it:
`packages/artboard/src/media/svg-asset-native.ts`, `utils/id.ts`, `utils/pathCommands.ts`
and `packages/ui/src/swatches.ts` (the type imports are stripped, not loaded).

## The editor

A drawing tool for the people who make the assets, not part of the GladOffice app. One page
(`editor.html` with `editor.js`; `editor.mjs` fills in the format code and the palettes) that
edits a `.px` both ways: drawing on the canvas rewrites the rows of the `.px` (only the
lines that change; comments and the header stay as they are), and typing in the source pane
redraws at once. It works in Firefox and WebKit, opened from disk or served:

- **Opened from disk** (`--standalone`): Open… (or drop files on the page) reads `.px` and
  `.pxmap` files; Save downloads the `.px`, Download SVG its SVG. Open the assets a map uses
  together with the map.
- **Served** (`editor.mjs <folder>`, http://127.0.0.1:4190/ by default, local only): the
  folder's `.px` and `.pxmap` files are listed; Save (Ctrl+S) writes the `.px` and, when it
  has no errors, its SVG beside it, exactly as build.mjs would. Only `.px` and `.pxmap` files
  inside the folder can be read or written.

What it does: pencil (B; the right button erases), eraser (E), fill (F), pick (I or
Alt+click), undo and redo (Ctrl+Z, Ctrl+Y); the legend as colour chips and the palette's
other colours (a click adds a legend letter, the swatch's initial when free); live previews
at 1×, 4×, moss-4 and the 240 px box, and the tiling of a tile; a View switch that shows
everything in a four-shade palette; frames (duplicate, rename with the clips following,
delete; `[` and `]` step) with onion skin (the previous frame, and the next one fainter);
the ground line (red: the first frame's lowest painted row; orange: this frame's when it
differs) and the anchor column; locked edges (top, right, bottom, left; on when the `.px`
has `tile:`) that cannot be painted; clip playback at the `.px`'s fps or another; a `.pxmap`
preview (pick one, or type one) in which the asset being edited shows live, optionally
animated; and the validator's errors and warnings as you draw. Without a browser, build.mjs,
validate.mjs and preview.mjs do the same checks.

## Palettes

`palettes/meadow-24.json` (24 colours, side-view platformer), `hearth-16.json` (16, top-down
RPG), `moss-4.json` (four shades of green, our own values). Original values, CC0 1.0.
