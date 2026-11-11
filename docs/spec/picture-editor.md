<!-- SPDX-License-Identifier: Apache-2.0 -->

# Picture editor (light version)

Owner decisions, 2026-11-03, 2026-11-10 and 2026-11-11. One core, two entries:

1. **Edit picture** on any picture in every editor (the picture's right-click menu in
   Docs, Sheets, Slides, Design, Website & App and PDF) opens the editor full screen as a
   modal, like Remove Background (editors.md, Remove Background). **Apply** replaces the
   picture in the host as one undo step; **Cancel**, Escape or the host's abort changes
   nothing.
2. **Picture**, a standalone editor kind on Home (shell.md, Home), opens and saves local
   image files in a normal tab, with the shared File menu and Quick access (shell.md,
   Shared editor File menu) like every other editor.

Our own code, no editor packages (no Fabric, tui, Filerobot or miniPaint). The full
picture editor (patch at content-aware quality on large areas, editing in a linked tab) is a Beta item in `TODO.md`.

## Package

`@gladoffice/picture-editor` (`packages/picture-editor`, Apache-2.0, Svelte 5 runes). The pixel
work is plain TypeScript on RGBA buffers (`Pixels`, the same shape as
`@gladoffice/cutout/colour`), so it is tested without a browser; the Svelte component only
draws, takes input and calls it.

- `openPictureEditor({ src, lang, signal, target })` opens the modal on a picture (a URL or
  its bytes) and resolves with `{ blob, width, height }` on Apply and `null` on Cancel,
  Escape or abort, like `openRemoveBackground`. The host applies the blob through its own
  undoable picture replacement (the same one Remove Background uses), so the change is one
  undo step there.
- `@gladoffice/picture-editor/shell` is the Picture kind's `mountEditor` (architecture.md,
  editor contract), mounted in the shell page like Code & Text and Music: the File row
  (File menu and Quick access) above the editor; Save writes the file's own format (PNG,
  JPEG, WebP, AVIF, TIFF, PSD or GIF; a BMP, ICO, SVG or HEIC saves as PNG beside it and
  counts as unsaved), Save As offers PNG, JPEG, WebP, AVIF, TIFF, PSD and GIF. A new picture
  is white, 1200 × 800 px.
- Everything loads on first use: the shell and the hosts import the package dynamically.
  The patch tool's worker loads when the tool is first used.

## Document

- A picture is a stack of **layers** the size of the picture, each with a name, visibility
  and opacity (0–100 %). Opening a file makes one layer; **Add picture as layer** adds
  another, centred and scaled down to fit. The layer list adds, duplicates, deletes,
  reorders, hides and merges down; one layer is active and the tools change it.
- Pictures larger than 4096 px on the longer side are scaled down when they open.
- **Undo and Redo** keep changes as 64 × 64 px tiles: an edit stores only the tiles it
  touched, before and after. Layer changes (add, delete, move, merge, opacity, visibility)
  are their own steps. The history keeps the last 100 steps and drops the oldest past
  256 MB. Ctrl/⌘+Z undoes, Ctrl+Y or ⇧⌘Z redoes.
- **Zoom and pan:** the picture fits the window when it opens; Ctrl/⌘+wheel or a pinch
  zooms about the pointer (10 %–3200 %), the wheel scrolls, Space-drag or a middle-button
  drag pans; the status bar has −, the percentage, + and Fit. Past 200 % pixels draw sharp.
- **Selection:** a soft mask (0–255 a pixel) or none (everything). Brush, eraser, smudge,
  Delete and the transforms keep to it. Select all (Ctrl/⌘+A), Deselect (Ctrl/⌘+D),
  Invert (Ctrl/⌘+Shift+I) and Feather (a radius, three box blurs) act on it; marching ants
  show its outline.

## Tools

- **Brush** and **Eraser:** size, opacity, hardness; the stroke follows the pointer through
  a smoothing filter (the pen trails the pointer by a set share, 0–90 %, so a shaky hand
  draws clean curves), and a pen's pressure scales the size. Round dabs at a quarter of the
  size apart; the eraser lowers alpha. One stroke is one undo step. Alt/Option while
  painting picks the colour.
- **Colour picker:** a click takes the colour under the pointer from the visible picture
  into the brush and text colour.
- **Smudge:** drags colour along the stroke (each dab mixes the colour it carries with the
  pixels under it, by strength); runs on the main thread, limited to each dab's square, so
  it follows the pointer at once (owner brief: the light version's smudge is basic).
- **Text:** a click opens a text box; font (the shared font list), size, colour and bold;
  Enter starts a new line, Ctrl/⌘+Enter, a click outside or the tool switch commits it as
  a new layer named after its text; Escape drops it.
- **Rectangle select** (owner, 2026-11-11): dragging draws a rectangle selection; Shift
  while dragging keeps it square; a click without a drag deselects. Shift at the start of
  the drag adds to the selection, Alt subtracts. Feather (the toolbar's radius) softens it
  as for any selection.
- **Lasso** (owner, 2026-11-11): dragging draws a freehand outline; on release the outline
  closes with a straight line and its inside (non-zero fill, antialiased edge) becomes the
  selection; Shift adds, Alt subtracts, as for Rectangle select.
- **Select by colour:** a click selects the pixels within the tolerance (0–100 %, as
  Remove Background's By color) of the clicked colour, connected to it (Contiguous, the
  default) or everywhere; Shift adds to the selection, Alt subtracts.
- **Transform** (selection or, without one, the whole layer): Flip horizontally, Flip
  vertically, Rotate 90° left and right, and a frame with four corner handles: dragging a
  corner moves it alone (four-corner warp), Shift-dragging scales evenly about the
  opposite corner, dragging inside moves; Enter or Apply commits, Escape cancels. Every
  transform maps the selection's box onto a quadrilateral (a homography, sampled
  bilinearly), so flip, rotate, scale and warp share one function.
- **Remove background:** the shared dialog (`openRemoveBackground`) on the active layer;
  its result's alpha, scaled back up, limits the layer's alpha at the layer's full size, so the colours keep their resolution (one undo step).
- **Patch** (owner, 2026-11-11, like Photoshop's Patch tool, Source mode): draw a freehand
  outline round what should go (or start from the current selection); then drag inside it
  to where the replacement should come from: while dragging, the outline follows the
  pointer and the area under it shows in place as a preview; on release the selected
  area takes the texture of the source area and is blended into its surroundings at the
  edge (the difference between source and destination along the outline is spread over
  the inside by a membrane, i.e. a Poisson-style seamless clone solved on the page or in
  the patch worker for large areas), so colour and light match. Shift/Alt while drawing
  the outline add/subtract as for Lasso. One undo step; Escape while dragging cancels.
- **Content-aware fill** (owner, 2026-11-11; the former paint-over patch): fills the
  current selection from the rest of the picture by PatchMatch (Barnes et al. 2009, coarse
  to fine, 7 × 7 patches) in a worker, loaded the first time it is used. A toolbar button
  next to Feather; disabled without a selection. One undo step.

## Formats

- **In:** what the browser decodes: PNG, JPEG, WebP, GIF (first frame), BMP, ICO, AVIF,
  SVG (drawn at its size); and, from modules loaded on use, TIFF (the largest page), PSD
  (its layers, below) and HEIC. The first bytes decide, not the name.
- **Out:** PNG, JPEG (quality 0.92, on white), WebP (quality 0.92); and, loaded on use,
  AVIF (quality 80), TIFF (uncompressed RGBA), PSD (below) and GIF (below). Apply in the
  modal hands back PNG, or JPEG when the picture came in as JPEG and has no transparency (so
  a photo does not grow tenfold in the document).
- **PSD** (ag-psd, MIT) opens as its layers with their names, visibility and opacity, each
  placed at its offset on a layer the size of the picture; a group's layers open in its
  place (a hidden group hides them, its opacity multiplies theirs). Blend modes, masks,
  adjustment layers and effects are not kept (the layer's pixels are). It saves every
  layer the same way, with the flattened picture for programs that read only that.
- **GIF out** (gifenc, MIT): one visible layer makes a still picture; more make an
  animation, a frame for each visible layer from the bottom, each drawn over the frames
  before it, 100 ms apart, looping; 256 colours a frame, 1-bit transparency.
- **TIFF** with UTIF.js (utif2, MIT, already used by Docs for embedded TIFFs).
- **AVIF out** with jSquash's encoder (Apache-2.0; libavif and libaom, BSD-2-Clause), its
  single-threaded WebAssembly build.
- TIFF, PSD, GIF out and AVIF out run in one worker (`src/formats/formats.worker.ts`),
  started on the first such file and loading each format on its first use: a large picture
  does not stop the page, and the libraries never share a chunk with an editor that uses
  them too (UTIF.js in Docs), so no editor's first open grows.
- **HEIC in** (iPhone photos): libheif and its HEVC decoder libde265 are LGPL-3.0, and the
  project ships no GPL or LGPL code (music.md, editors.md Video export), so neither is
  used. Safari opens HEIC as an image. Elsewhere our own HEIF reader (Apache-2.0; ISO/IEC
  23008-12: items, grid tiles, `ispe`, `clap`, `irot`, `imir`) hands the HEVC tiles to the
  browser's video decoder (WebCodecs), which Chrome and Edge have on Windows and macOS with
  the system's HEVC support; where it has none (Firefox, most Linux), the file does not
  open and the message says to use Safari, or Chrome or Edge on Windows or macOS.
- Every format module is served from our own origin (architecture.md, no third-party
  requests); licences are in NOTICE and the build's third-party notices.
- **From the system:** the Picture kind opens .heic, .heif, .tif, .tiff and .psd from the
  installed web app's file handlers (the manifest lists only these pictures: the formats
  the system's own viewers often cannot open). The desktop app registers no picture types.

## Look

Full screen (the modal covers the window; the tab fills the editor area). A tool rail on
the inline-start side, the tool's options in a bar above the canvas, the layers on the
inline-end side, the canvas on a checkerboard, the status bar below. Colours from the
theme tokens only; the picture itself never uses chrome tokens. The modal's head has
the title, Undo and Redo, Cancel and Apply; the tab's File row has File and Quick access.
Strings live in the package's own dictionaries (21 languages, English source,
`satisfies` against it), switched live like Remove Background's.

## Budgets

The editor's code at most 120 KB Brotli, the patch worker at most 20 KB Brotli, both
loaded only when used (`tools/check-web-build.mjs`, quality.md, Budgets). None of the
format modules (`src/formats/`, ag-psd, utif2, gifenc, jSquash) is in the editor's first
open or the initial shell; the build prints each one's size.

## Acceptance (test names)

`packages/picture-editor/tests`:

- `undo and redo restore only the tiles a stroke touched`
- `the history drops the oldest steps past its limits`
- `layer changes undo and redo`
- `layers composite with their opacity and visibility`
- `merge down keeps the look`
- `a smoothed stroke trails the pointer and pressure scales the dab`
- `the eraser lowers alpha inside the selection only`
- `smudge carries colour along the stroke`
- `select by colour picks connected pixels within the tolerance, or every close pixel`
- `invert and feather change the selection mask`
- `flip, rotate, scale and four-corner warp map the selection through one homography`
- `patchmatch fills a hole from the rest of the picture`
- `rectangle select makes a rectangle mask, Shift adds and Alt subtracts`
- `lasso select fills the closed outline into the mask`
- `patch moves the source texture into the selection and blends the edge`
- `content-aware fill fills the selection from the rest of the picture`
- `fit and zoom about a point keep the point still`
- `the modal hands back the edited picture on Apply and nothing on Cancel`
- `the cut-out limits the layer alpha at full size`
- `every dictionary has every key`
- `the first bytes tell TIFF, PSD and HEIC from the formats the browser opens`
- `TIFF round-trips the pixels`
- `PSD keeps the layers, their names, visibility and opacity`
- `animated GIF has one frame per visible layer`
- `AVIF export writes an AVIF the decoder reads back`
- `the HEIF reader finds the HEVC picture, and the tiles of a grid in order`

Hosts (`apps/docs`, `apps/sheets`, `packages/artboard`, `apps/pdf`):

- `Docs picture right-click edits the picture and undo restores it`
- `Sheets picture right-click edits the picture and undo restores it`
- `artboard picture right-click edits the picture as one undoable change`
- `a picture given as a data: URL is read without fetch` (`tests/formats.test.ts`): hosts hand over pasted and template pictures as data: URLs, and the app's Content-Security-Policy does not let the page fetch data: URLs
- `PDF picture right-click edits the picture and undo restores it`

Standalone (`apps/web`, E2E Chromium `e2e/web/picture-editor.spec.ts`):

- `Home opens a new Picture tab and a picture file opens in it`
- `the picture editor draws, undoes and saves a PNG`
- `a PSD opens with its layers and saves as TIFF`
- `a HEIC opens where the browser decodes HEVC, and says why where it does not`

`tools/tests/check-web-build.test.mjs`: `the picture formats stay out of the picture
editor's first open`.
