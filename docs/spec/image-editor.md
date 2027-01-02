<!-- SPDX-License-Identifier: Apache-2.0 -->

# Image editor (light version)

Owner decisions, 2026-11-03, 2026-11-10 and 2026-11-11. One core, two entries:

The app's name is **Image** and its New link slug is `image` (`#/new/image`; owner decision
2026-11-11). Everything the user reads says image, not picture: the Home card, the tab,
**Edit image** and the image library. Internally it is image too (owner, 2026-11-11; done
2026-11-14): the kind id `image`, the package `@gladoffice/image-editor`, its CSS classes,
the `--kind-image*` tokens, the shell's `label_image`, `action_image`, `description_image`
and `untitled_image` keys, and the file and test names. `#/new/picture` and `#/new/photo`
stay as aliases of `#/new/image`. What a browser stored under the old kind id `picture`
still works: shell.md, Stored data from older versions.

1. **Edit image** on any picture in every editor (the picture's right-click menu in
   Docs, Sheets, Slides, Design, Website & App and PDF) opens the editor full screen as a
   modal, like Remove Background (editors/design-slide-tools.md, Remove Background). **Apply** replaces the
   picture in the host as one undo step; **Cancel**, Escape or the host's abort changes
   nothing. Escape first cancels what is under way in the editor (a menu, a dialog, an
   outline, a text box, a transform). Otherwise, with unapplied edits (the picture has
   undo steps, `doc.dirty`), it asks "Discard your changes?" in the editor's centred dialog,
   with **Keep editing** (focused; Enter and Escape choose it) and **Discard changes**;
   Discard closes like Cancel, Keep editing leaves the modal and its edits as they were,
   focus back in the modal. Without edits Escape closes at once. Cancel and ✕ do not ask:
   they are deliberate clicks on a control that says what it does, while Escape is also the
   key that ends a lasso or a transform, so one press too many would lose the work
   (usability review, 2026-11-13, finding 7.1).
2. **Image** (kind id `image`), a standalone editor kind on Home (shell.md, Home), opens and saves local
   image files in a normal tab, with the shared File menu and Quick access (shell.md,
   Shared editor File menu) like every other editor.

Our own code, no editor packages (no Fabric, tui, Filerobot or miniPaint). The full
image editor and editing in a linked tab are Alpha since 2026-11-11 (Full image editor
and Linked tab, below); the patch at content-aware quality on large areas stays a Beta item
in `TODO.md`.

## Package

`@gladoffice/image-editor` (`packages/image-editor`, Apache-2.0, Svelte 5 runes). The pixel
work is plain TypeScript on RGBA buffers (`Pixels`, the same shape as
`@gladoffice/cutout/colour`), so it is tested without a browser; the Svelte component only
draws, takes input and calls it.

- `openImageEditor({ src, lang, signal, target })` opens the modal on a picture (a URL or
  its bytes) and resolves with `{ blob, width, height }` on Apply and `null` on Cancel,
  Escape or abort, like `openRemoveBackground`. The host applies the blob through its own
  undoable picture replacement (the same one Remove Background uses), so the change is one
  undo step there.
- `@gladoffice/image-editor/shell` is the Image kind's `mountEditor` (architecture.md,
  editor contract), mounted in the shell page like Code & Text and Music: the File row
  (File menu and Quick access) above the editor; Save writes the file's own format (PNG,
  JPEG, WebP, AVIF, TIFF, PSD or GIF; a BMP, ICO, SVG or HEIC saves as PNG beside it and
  counts as unsaved), Save As offers PNG, JPEG, WebP, AVIF, TIFF, PSD and GIF. A new picture
  is white, 1200 × 800 px, until the start card sets another size (Start card, below).
- Everything loads on first use: the shell and the hosts import the package dynamically.
  The patch tool's worker loads when the tool is first used; so do the adjustments, the
  magnetic lasso and the shortcuts list (Budgets).

## Start card and canvas size (owner decision, 2026-11-14, #15)

Usability review I-N2a and I-N2b: a new image was a fixed white 1200 × 800 sheet with no
hint and no way to choose its size.

- **Start card.** A new Image tab (File › New, Home's card, `#/new/image`: a tab without a
  file) shows a card in the middle of the canvas: **New image**, then **Open image…** (File ›
  Open into this tab: the shell's `open-here` request; the first file chosen takes this blank
  tab's place, never a second tab beside it; Settings opened while the file is read closes
  first, so the picture shows at its own address, review round 4), **Image library** (the shell's image library in
  its **New file** mode for this tab, `#/image-lib?new=<tabId>`: the card means the tab is
  blank, so the chosen picture **replaces** this blank tab's document and becomes its image at
  the picture's own size, never a second tab and never a layer on the blank sheet; owner
  decisions, 2026-12-03, which replaced the card's Paste button, while Edit › Paste stays;
  without the shell there is no Image library button; it is a link, `<a href>` to that
  address with `plainClick`, from `EditorContext.libraryHref`) and the new picture's size:
  **Width** and **Height** (1 px to the editor's largest side, Document), a **Size** list of presets
  (1200 × 800, 1920 × 1080, 1080 × 1080, 1080 × 1920, 800 × 600) that fills them, and
  **Background** (White or Transparent), with **Start drawing**. Start drawing makes the
  blank picture that size and background, hides the card and gives the picture the focus; it is the creation of the
  picture, not an edit, so it records no undo step and the tab stays clean, unless a Save has already read the
  blank picture: then the new one is a change from that file (`tests/save-races.test.ts`:
  `a Save after Start drawing writes the new canvas, not the one saved before`). A copy of it
  (an agent's delivery) is no such file, until the agent marks the tab saved with it (`a copy
of a picture no file holds leaves Start drawing no change`, `a copy taken before Start
drawing never marks the new canvas saved`). The card goes
  for good at the first edit of any kind (a stroke, a paste, a library picture, an AI op),
  at the first press on the canvas, and when Open image is chosen; Image library only asks
  the shell, so leaving the library without a choice leaves the card (a choice replaces the
  whole tab). No library code loads with the card. The card's whole surface takes the
  pointer: a press on its blank parts does nothing (the card stays and no tool acts), and
  only a press on the canvas outside the card reaches the tool (owner decision, 2026-11-20),
  so a user who simply starts painting beside the card paints at once on the white
  1200 × 800 sheet. The card loads with the first new image, not with the editor. A tab
  opened on a file, and the Edit image modal, show no card.
- **The size dialog is the card** (decided here, 2026-11-14): the size choice the owner
  asked for when a new image is created sits on the start card every new image shows,
  instead of a dialog before it. A dialog first would add a step to every new image and
  hide the canvas behind it; on the card the size is there for whoever wants it and costs
  nothing to whoever starts drawing.
- **Canvas size…** (Image menu, after Image size…; Ctrl/⌘+Alt+C, as Photoshop): width and
  height in pixels (1 to the editor's largest side) and an **Anchor**, a 3 × 3 grid of buttons (the centre by
  default) that says where the old picture stays. OK changes the canvas without scaling
  anything: every pixel layer is cut or extended about the anchor, the new area
  transparent; every layer mask is cut or extended the same way, its new area white (the
  layer shows there, as a mask from no selection does); the selection moves with the
  picture and is cut with it (dropped when nothing is left). One undo step named as the
  row, through the step that changes the picture's size (`resize`, src/doc-steps.ts); the same size
  changes nothing. The dialog loads on use (`src/size/`).

Acceptance (`tests/start.test.ts`): `a new image shows the start card and a file does
not`, `Start drawing makes the picture the chosen size and background without an undo
step`, `the start card goes at the first edit`, `the start card's Open image and Image
library put their choice in this blank tab`; (`apps/web/tests/workspace-file-menu.test.ts`)
`a blank tab's own Open puts the file in its place, no extra tab left behind`;
(`apps/web/tests/library-choose.test.ts`) `an item from its own editor applies to an empty
document in its tab`; (`tests/image-size.test.ts`): `canvas size extends and cuts
every layer and mask about the anchor in one undo step`. E2E (`e2e/web/image-editor-start.spec.ts`):
`a new image starts at a chosen size from the start card and Canvas size extends it`.

## Document

- A picture is a stack of **layers** the size of the picture, each with a name, visibility
  and opacity (0–100 %). Opening a file makes one layer; **Add picture as layer** adds
  another, centred and scaled down to fit. The layer list adds, duplicates, deletes,
  reorders, hides and merges down; one layer is active and the tools change it.
- Pictures larger than the editor's largest size are scaled down when they open. That size
  (`editorLimits` and `fitScale`, `src/doc.ts`) depends on the engine (owner decision,
  2026-12-10; acceptance:
  `a Chromium engine edits 8192 px a side and 50 MP; phones, WebKit, Firefox and the command line 4096 px`):
  - In a Chromium engine on a computer (Chrome, Edge, Windows desktop WebView2; told by
    `navigator.userAgentData`, whose `mobile` keeps Android phones at 4096 px for their
    memory), it is 8192 px on the longer side and at most 50 MP. A 48 MP picture took about
    1.2 GB and painted at 60 fps there.
  - Every layer and every mask is the size of the picture, so a layered file (.psd,
    .gladimage, an animation) opens there at the size at which they hold at most 500 MP (2 GB)
    together, though never smaller than the 4096 × 4096 px every engine opens: ten layers of
    48 MP open whole, twenty at 25 MP each (`layersScale`, `src/size/fit-editor.ts`; decision
    2026-12-30; acceptance: `opens whole while its layers hold at most 500 MP together, and
scaled down past that`, `never opens smaller than in the other engines`). Layers added in
    the editor are not counted.
  - Everywhere else (WebKit: Safari, all iOS browsers, the macOS and Linux desktop apps;
    Firefox; the command line), it is 4096 px. Playwright's WebKit took 6.5 GB and about 1.3 s
    a brush frame on the same 48 MP picture (../tmp/image-size-limit/RESULT.md).
  - A decode whose canvas the browser cannot give at that size opens at 4096 px instead
    (no 2D context, or one that draws nothing, as Chromium and WebKit give over their limits;
    a 1-px probe tells), with the same notice and Save As (acceptance:
    `a decode canvas the browser cannot give opens at 4096 px, says so and asks where to save`).
  - Larger pictures wait for the tiled canvas (Beta).

  The Image tab says so once in its notice, with both sizes, and the tab counts as unsaved
  from the start (as a converted file does). Its first Save asks where to save (Save As, the
  shell's `save-as-first`), so a Save never writes the smaller image over the file it came from
  unasked, on the web or in the desktop app (owner decision, 2026-12-10; acceptance:
  `a picture scaled down on opening asks where its first Save goes`). A linked tab (Linked tab,
  below) is the exception: its picture is part of the host document, and Save writes the smaller
  picture back into it as before (acceptance:
  `a scaled-down picture in a linked tab still saves back into its host`). The command line's
  `image apply` on such a picture writes only to an `--out` file: without one it refuses, and
  the input keeps its size (acceptance: `image apply never writes a scaled-down picture over its input`).
  The command line and MCP (`image read|apply`)
  open such a picture the same way, by the same code (`fitToEditor` and
  `fitLayersToEditor`, `src/size/fit-editor.ts`, loaded only for a format or file that needs it, so the
  resampler stays out of the editor's first open), with a `scaled_down` warning naming both sizes,
  instead of refusing it (acceptance: `image read and apply scale a picture over 4096 px
down as the app does`; test depth, 2026-11-19).

- A file the browser cannot decode as an image fails with the editor's own message ("This
  image cannot be opened here.", in the UI language), not the browser's English; a PNG
  without its IEND chunk or a JPEG without its end marker opens as far as it decodes and
  the notice says once that the file is damaged.
- **Undo and Redo** keep changes as 64 × 64 px tiles: an edit stores only the tiles it
  changed, and of each only the side the layer does not show: undo and redo exchange the two
  (`tests/core.test.ts`: `an edit of the whole layer keeps only the tiles it changed`, `a step keeps
one side of its tiles and goes back and forth exactly`). Layer changes (add, delete, move, merge, opacity, visibility)
  are their own steps. The history keeps the last 100 steps and drops the oldest past
  256 MB, a buffer that several steps hold counted once (replacing the last step included, never
  evicting that step itself; `tests/core.test.ts`:
  `replaceLast evicts older steps past the byte ceiling without evicting the replaced step`);
  the newest two steps stay whatever they weigh. A step counts the layers and masks it adds or
  takes away (`tests/layers.test.ts`: `the history counts the layers and masks a step takes away or adds`).
  So the newest steps have no ceiling of their own, and a run joined into one step must hold one
  copy of the layer, not one per change (`tests/shape-layers.test.ts`: `a run of shape changes
holds one copy of the layer, not one a change`; `tests/text-runs.test.ts`: `a layer-level restyle is one
undo step`). Only changes of one kind to the same layer join (`src/shape/layer.ts`, `src/text/commit.ts`; `two shapes
changed in turn within a second are two undo steps and keep both changes`, `two texts restyled
in turn within a second are two undo steps and keep both changes`, `a shape deleted and brought
back between two changes keeps the first as its own step`). Ctrl/⌘+Z undoes, Ctrl+Y or ⇧⌘Z redoes. Every step has a name, and the History
  panel lists them (History panel, below). While an operation is pending (a free
  transform, a crop frame, a warp, an outline), Ctrl/⌘+Z steps back inside it first and
  never undoes a step before it (Pending operations, below).
- **Zoom and pan:** the picture fits the window when it opens; Ctrl/⌘+wheel or a pinch
  (which arrives as Ctrl+wheel) zooms about the pointer over the canvas (10 %–3200 %), the
  wheel scrolls, Space-drag or a middle-button drag pans. **Above 100 % every pixel draws as a
  crisp square** (nearest-neighbour: the canvas's smoothing is off; owner decision, 2026-12-04;
  before it, past 200 %), the playing frame and the onion skin too; at or below 100 % the
  picture is smoothed as before. There is no option: it is display only, for every picture
  (Pixel art, below).
  The canvas takes the window's size from its size observer's entry, never from a layout
  read in the callback: WebKit reports the size before the editor's lazy stylesheet has
  loaded, and a read then forces the layout it held back, which it reports as a
  ResizeObserver loop error (as Home, shell.md; release suite, WebKit, 2026-12-21).
  Acceptance: `the canvas takes its size from the size observer's entry`
  (`packages/image-editor/tests/rail.test.ts`); E2E `image: opens with no console error`
  (`e2e/web/ui-consistency.spec.ts`).
  **A small picture opens zoomed in** (owner decision, 2026-11-14, #17; usability review
  I-P8): when the picture would fit at twice its size or more, the fit (on open, Fit width
  & height and Ctrl/⌘+0) zooms in by the largest whole factor that fits, at most 800 %, so
  a 16 × 16 icon fills a good part of the window instead of being a speck; a picture that
  fits at 100 % but not at 200 % stays at 100 %, and a larger one is fitted below 100 % as
  before. Whole factors keep every pixel the same size on screen.
  **Zoom keys** (owner request, 2026-11-20): the shared `zoomKey` (`@gladoffice/ui/zoom-keys`,
  editors.md, Zoom keys), wherever focus is in the editor except in a text field:
  Ctrl/⌘+= (or +) and Ctrl/⌘+− step the zoom in and out, Ctrl/⌘+0 is Fit width & height,
  Ctrl/⌘+Alt+0 Fit width (as in the design and PDF editors; it was 100 % before) and
  Ctrl/⌘+Alt+1 100 % (Ctrl/⌘+1 too where the page gets it: a browser tab keeps Ctrl+1, so
  Ctrl/⌘+Alt+1 is the 100 % key that always works), by key or key code (`Equal`, `Minus`,
  `NumpadAdd`, `NumpadSubtract`, `Digit0`, `Numpad0`, `Digit1`), so any layout works; the
  browser never zooms the page with them. Plain + and − still step the zoom.
  **Scrollbars** (owner request, 2026-11-24): while the picture is not wholly in view, a
  horizontal and a vertical scrollbar over the canvas show and pan it, the scrollable area
  the picture with a 24 px margin (the shared `CanvasScrollbars`, editors.md, Canvas
  scrollbars).
  **Status bar** (#17, I-N7; owner request, 2026-11-20): the picture's size, and while a
  selection exists the size of its bounds ("Selection 120 × 80 px"); at the right, the
  **Keyboard shortcuts** button (the shared one, editors.md, Keyboard shortcuts button),
  then the **view tools**, Hand and Zoom (the shared `@gladoffice/ui/svelte/ViewTools.svelte`,
  editors.md, View tools; owner decision, 2026-11-23, item 8): a click chooses that tool, as
  H and Z do, and the button of the current one is pressed; a press held 350 ms on Zoom (or
  a right-click, or ArrowDown) opens a small menu, Zoom in and Zoom out, the Zoom tool's
  mode (Tool rail, Zoom tool), opening upward from the bar. Then the shared zoom group
  (`@gladoffice/ui/svelte/ZoomGroup.svelte`, as in the design editor, so the keyboard
  button sits right before Zoom out; in the design editor Present follows it): Zoom out, the slider
  (10 % at the left end, 100 % at the centre tick, 3200 % at the right; within 4 % of the
  centre it snaps to 100 %), Zoom in, the editable percentage (a click turns it into a
  field: Enter applies the typed percent, clamped to 10–3200 %, Escape restores), **Fit
  width** and **Fit width & height**, their tooltips ending with their keys. Below 640 px
  the slider is hidden, as in the other editors. The group loads after the editor's first
  open (Budgets): its chunk is the shared `ZoomGroup` one that Music and SVG load too.
  **The fits** mean what they mean in the design editor: Fit width & height is the fit a
  picture opens with (the whole picture inside the canvas, a small one zoomed in as
  above); Fit width fills the canvas's width with the picture's width (by the same whole
  factors up to 800 % for a small picture), and a picture then taller than the canvas
  starts at its top, the fit margin above it.
  Acceptance (`tests/status-bar.test.ts`): `a small picture fits at a whole zoom up to
800 %`, `a picture that fits at 100 % but not at 200 % opens at 100 %`, `fit width fills
the width and starts a tall picture at its top`, `the status bar's zoom group reads
keyboard shortcuts, Hand, Zoom, −, slider, +, percentage, Fit width and Fit width & height`,
  `the
percentage takes a typed zoom within 10–3200 %`, `the status bar shows the selection's size
while there is one`; (`tests/view-tools.test.ts`) `the zoom keys work by key code, Ctrl+Alt+0
fits the width and Ctrl+Alt+1 shows 100 %`, `the Zoom button's menu sets the Zoom tool's mode and a click then zooms out`.
  On touch (usability review, 2026-11-13) a second finger drops what the first one started
  (a stroke leaves no trace and no undo step) and the two fingers pinch to zoom about their
  middle and pan; nothing is drawn until every finger has lifted.
- **Selection:** a soft mask (0–255 a pixel) or none (everything). Brush, eraser, smudge,
  Delete and the transforms keep to it. Select all (Ctrl/⌘+A), Deselect (Ctrl/⌘+D),
  Invert (Ctrl/⌘+Shift+I) and Feather (a radius, three box blurs) act on it; marching ants
  show its outline, its pixel edges joined into closed polylines so the dashes march along
  slanted and curved edges too (usability review, 2026-11-13).

## Tools

- **Brush** and **Eraser:** size, opacity, hardness, smoothing; a pen's pressure scales the
  size. Dabs of the brush tip (below) at a quarter of the size apart; the eraser lowers alpha.
  One stroke is one undo step. Alt/Option while painting picks the colour.
- **Brush tip and taper** (owner decision, 2026-12-14; Alpha): Brush, Eraser and Smudge
  share one dab engine (`Stroke`, `src/stroke.ts`), and the three tools share its tip and
  taper. The model has two parts, so later brushes (pressure along the agent's points, size
  and flow curves, flow apart from opacity, scatter and jitter with a seed, bitmap tips,
  paper grain, ink load and depletion, colour pickup, wetness) add fields to them without a
  new op shape:
  - **Tip** (`tip {shape, roundness, angle, angleFollowsStroke}`): `shape` is **Round** (a
    circle or, with roundness below 100 %, an ellipse; the default and the only tip before
    2026-12-14), **Flat** (a rectangle with rounded corners, a chisel or a flat brush) or
    **Bristle** (the flat tip in streaks: a row of bristles across the tip's long axis, each
    with its own strength and some dry, so a stroke leaves lines along its way, as a dry
    flat brush does; the bristles' strengths come from the stroke's first point, so a stroke
    is the same every time it is painted). `roundness` 1–100 % is the short axis over the
    long one (default 100); `angle` −180° to 180° turns the long axis clockwise from the
    picture's x axis (default 0); with `angleFollowsStroke` the angle is measured from the
    stroke's direction instead (the direction smoothed over about a radius of the way, so a
    hand's jitter does not shake it), so a flat tip at 90° paints its full width along any
    curve. A following tip waits for the stroke's first move before its first dab; a stroke
    that never moves gets one dab at `angle`. The dabs are spaced by the tip's reach along
    the stroke's direction (a quarter of the size for a round tip, as before), so a thin
    tip moved across its width leaves no gaps.
  - **Dynamics** (`dynamics {taperStart, taperEnd}`): the size grows from nothing over the
    stroke's first `taperStart` px of way and shrinks to nothing over its last `taperEnd`
    px (0–1,000 px each, default 0; a stroke shorter than both together never reaches its
    full size). Pixels, not a share of the stroke, because the app does not know a stroke's
    length until it ends: with Taper end the dabs trail the pen by `taperEnd` px of way while
    painting and the tail is painted on release. Taper changes the size only; opacity along
    the stroke belongs to the later flow dynamics.
  - The dabs are laid along the stroke's way by distance (arc length), so a path of many
    close points and one of few far points paint alike; a dab's size, angle and taper are
    taken at its place on the way.
  - **Where:** Tip, Roundness, Angle, Follow stroke and the tapers are in the Brush settings
    panel's Tip and Shape & taper sections (Brush options UI, below), not on the bar; their
    words are in the late dictionary. A dab at least 0.75 px across its short axis, so a
    thin tip on whole pixels still paints a line; past a turn of more than about 18° a thin
    tip lays a dab at the corner, so its spacing along the old direction leaves no gap. The
    values are the session's, as the brush's other options. The brush cursor stays the
    circle of the size (Brush cursor, below).
  - Acceptance (`tests/brush-tip.test.ts`): `the default round tip paints as before`, `a flat
tip at an angle paints a thin line along its long axis and a wide one across it`, `a tip
that follows the stroke keeps its width along a turn`, `a bristle tip leaves streaks along
the stroke, the same for the same stroke`, `taper start and end shrink the stroke's ends
to a point`, `with taper end the tail is painted when the stroke finishes`, `dabs are
spaced by arc length: dense and sparse points paint alike`, `a thin tip moved across
its width leaves no gaps`, `the eraser and the smudge take the tip and the taper`;
    agent (`tests/agent-strokes.test.ts`): `brush with a tip and taper paints as the tool
with the same options`, `tip and dynamics reject unknown fields and out-of-range values`;
    batch 1 of Brush options UI (`tests/brush-options.test.ts`): `every Brush settings field
names its op field and both take the same range`, `the angle dial steps 1° with the arrows
and 15° with Shift`, `F5 opens and closes Brush settings, and Escape in it closes it back to
its button`; E2E (`e2e/web/image-editor-brush-tip.spec.ts`): `the brush options bar sets a
flat tip, its angle and taper, and a stroke paints with them` (through Brush settings).
- **Smoothing** (owner, 2026-11-23; Photoshop's Smoothing in its pulled-string form): the
  stroke's pen trails the pointer on a string. Within a radius of the pen the pointer moves
  freely and the pen stays; past it the pen is pulled along behind the pointer, so a shaky
  hand draws a calm curve. The radius is in screen pixels, smoothing 0–90 % × 0.6, so 10 %
  (the default, as Photoshop's; 40 % before 2026-11-24, owner) is 6 px on screen at any zoom
  and 0 % paints at the pointer. The string starts
  slack and grows (owner bug report, 2026-11-24: "the stroke only starts after the pointer has
  moved a long way, so it is much shorter than the drag"): the stroke starts at the press point,
  the radius is at most half the way the pointer has travelled since the press, so the pen
  moves with the pointer's first move and the full radius holds after twice its length; on
  release the pen catches up, the stroke ending at the release point (Photoshop's Catch-up on
  stroke end). Before 2026-11-23 the option was an average of each pointer
  event with the last pen position: with the many events a browser sends it had no visible
  effect (owner: "smoothing does nothing"). One filter (`Smoother`, `src/paint.ts`) serves
  every tool that shows the option: Brush, Eraser, Smudge and the brush-like tools (blur,
  sharpen, dodge, burn, clone stamp, healing brushes). Acceptance (`tests/smoothing.test.ts`):
  `the smoothing is 10 % by default`, `with no smoothing the pen is at the pointer`, `the pen moves with the pointer's first move:
the string grows to half the way travelled`, `the pen stays while the pointer moves inside
the string's radius`, `past the radius the pen follows at the radius, along the pointer's
path`, `the radius is in screen pixels: zoomed in it is smaller in picture pixels`,
  `a shaky line is drawn straighter with smoothing than without`, `on release the pen catches
up with the pointer`; every painting tool's stroke (`tests/brush-drag.test.ts`, `a brush drag
paints from the press point, follows the pointer from the first move and ends at the
release`, and one case per tool) and in a browser (`e2e/web/image-editor-paint.spec.ts`, `a
mouse drag paints from the press point to the release point`).
- **Brush cursor** (owner, 2026-11-23): with a tool that paints with the brush's dabs (Brush,
  Eraser, Smudge, the brush-like tools, Spot healing, Quick selection) the pointer itself is
  the brush outline: a CSS cursor made from an SVG of a circle the brush's size at the
  current zoom, its hotspot in the middle, drawn as a thin dark ring inside a thin light one
  so it shows on any colour. It moves with the system pointer, so it never lags. Browsers
  ignore a cursor image larger than 128 × 128 px: when the circle would not fit (with its
  rings), the system cursor is hidden and an outline element over the canvas takes its place,
  moved by a transform in the pointer event itself (`pointerrawupdate` where the browser has
  it, else `pointermove`; no redraw of the canvas and no framework update). Under 8 px on
  screen the cursor is a small crosshair with the circle round its centre, so a tiny brush is
  still aimed. While Space (the hand) or Ctrl+Space (zoom) is held, those cursors show
  instead. Acceptance (`tests/brush-cursor.test.ts`): `the cursor is an SVG circle the
brush's size times the zoom, its hotspot in the middle`, `the ring is a dark circle inside a
light one`, `a circle larger than the cursor limit leaves the cursor to the outline element`,
  `a tiny brush gets a crosshair with its circle`; E2E (`e2e/web/image-editor-owner-1123.spec.ts`):
  `the brush tools' cursor is the brush outline`.
- **Colour picker:** a click takes the colour under the pointer from the visible picture
  into the foreground colour (Tool rail, below), which the brush and the text use.
- **Smudge:** drags colour along the stroke (each dab mixes the colour it carries with the
  pixels under it, by strength); runs on the main thread, limited to each dab's square, so
  it follows the pointer at once (owner brief: the light version's smudge is basic).
- **Text:** a click opens a text box; Enter starts a new line, Ctrl/⌘+Enter, a click
  outside or the tool switch commits it as a new layer named after its text; Escape drops
  it. The options bar shows no hint line (owner, 2026-11-23).
  **Styles on selected characters** (owner, 2026-11-23, Photoshop-like): a text holds
  **runs**, each a piece of the text with its own style: font, size, bold, italic,
  underline and colour (`src/text/runs.ts`; offsets are UTF-16 indices of the plain text,
  "\n" separates lines). A text source keeps its base style (`TextSpec`'s font, size,
  bold, colour, italic, underline: the style of an empty box) and its `runs` (absent: one
  run of the whole text in the base style, which is what the AI's `text` op and Recognize
  text make). Runs are kept normalized: no empty run, no two neighbours of the same style.
  **Options bar:** Font (the suite's shared font picker, `@gladoffice/fonts`,
  `FontField.svelte`, as SVG Vector's Text › Font; docs/spec/fonts.md: every GladOffice
  font and the device's own, with search; a GladOffice font is loaded, `ensureFont`, for
  every run's family, weight and style before the text is drawn), Size (slider field),
  **Bold**, **Italic** and **Underline** toggles (`aria-pressed`, `mixed` when the
  characters differ) and a **Colour** swatch (new text starts with the foreground colour).
  The bar shows, in this order: the open box's selected characters (a field they differ in
  is blank: no family on the font button, an empty size field, a mixed toggle, a striped
  swatch), else the style the box types next at its caret, else (Text tool, no box open,
  the active layer a text layer) the style common to all its characters, else the defaults
  of the next text. Typing a size into a mixed selection sets it even when it matches
  the default. A change applies to the selected characters only; with a caret only,
  to what is typed next (the pending typing style, dropped when the caret moves) and to
  the defaults; with the text layer selected and no box open, to all its characters,
  redrawn at once, one undo step (Text style) a change, a slider drag or a run of changes
  less than a second apart joining one step (as nudges do); otherwise to the defaults.
  **Typing** takes the style of the character before the caret (at the start, the first
  character's), or the pending typing style; text typed over a selection takes its first
  character's style. Ctrl/⌘+B, I and U toggle bold, italic and underline as the toggles do.
  **The box** (`src/text/TextBox.svelte`, loaded when a box first opens) is a
  `contenteditable` element whose spans show the runs; the runs are authoritative: an
  input is read back as plain text and compared with the old text (common start and end)
  to find what was replaced, then the spans are drawn again and the selection is put back
  by its offsets. The text an input method composes (Chinese, Japanese; a phone keyboard keeps
  each word composed until a space or a suggestion) is taken when the composition ends, or
  before the first thing that would lose it: the text is committed (a tap on the picture), the
  spans are drawn again (a phone turned changes the zoom), a style, a line break, a paste or an
  undo changes the runs. Enter inserts a line break in the
  runs; a paste inserts plain text only; a drop does nothing. The box does not wrap
  (`white-space: pre`, as the drawing), and an empty box or an empty last line keeps the
  caret's height (a zero-width character that is never part of the text, in the style
  typed next). **The box stays open while its options change** (owner, 2026-11-23): a
  press on a control of the options bar (font, size, the toggles, colour, the Text options)
  does not commit the text; the box's selection is kept, and the box takes the focus back
  with its selection when the control is done. The text is committed when the focus
  leaves both the box and the options bar (a click on the canvas, another control of the
  editor). **Undo inside the box:** while it is open, Ctrl/⌘+Z, Ctrl/⌘+Shift+Z and Ctrl+Y
  (and Edit › Undo and Redo) step through the box's own changes, as a pending operation
  (Pending operations): each style change is one step, a burst of typing (inputs less
  than a second apart) one step, each paste its own step. With none left, Undo closes the
  box as Escape does.
  **The box and the drawn text line up** (owner, 2026-11-23): the box has no border of its
  own in the layout (its dashed frame is an outline), and the text is laid out as CSS lays
  out the box, whose spans each carry their font and the unitless line height 1.25 inside
  a container of font size 0 (no strut taller than the text): each piece of a run on a
  line has half its leading plus its font's ascent (`fontBoundingBoxAscent` of that font
  and size) above the baseline and the rest of its 1.25 em below; a line's baseline is its
  top plus the largest "above" of its pieces, the next line starts at that baseline plus
  the largest "below"; an empty line takes the style of its newline. Pieces advance by
  their measured width. Italic is the font's italic; underline is a bar a tenth of the
  size thick, its top a twentieth of the size under the baseline, in the run's colour (as Chromium
  draws the box's underline, measured; a canvas cannot read a font's own underline metrics),
  and the box's underline skips no descenders (`text-decoration-skip-ink: none`), as drawn.
  Clicking into a text and committing it moves no letter.
  Acceptance (`tests/text-box.test.ts`): `a press on an options-bar control keeps the text
box open with its selection`, `the text is committed when the focus leaves the box and the
options bar`, `a tap on the picture commits the word a phone keyboard still composes`, `the box drawn
again takes the word a phone keyboard still composes: a turned phone, a style, an undo`, `a font
or size change applies to the open box`, `the drawn baseline is the CSS
baseline: half the leading plus the ascent`, `the text options show no hint`, `undo inside
the box steps back a style change, then the typing`, `Undo after two quick text pastes leaves the first insertion`; (`tests/text-runs.test.ts`): `runs
model split and merge`, `a style applied to a range changes only that range`, `typing
inherits the caret style and a pending typing style`, `the range style shows mixed fields
as blank`, `two sizes on one line share one baseline`, `an empty line takes its newline's
style`, `a layer-level restyle is one undo step`; E2E
  (`e2e/web/phone-touch.spec.ts`): `Image: a tap on the photo commits the word a phone
keyboard still composes`; (`e2e/web/image-editor-owner-1123.spec.ts`): `a font picked while a text box is open
applies to its text`; (`e2e/web/image-editor-text.spec.ts`): `selected words take their own
colour and size and undo brings the text back`.
- **Text stays editable** (owner decision, 2026-11-14, #32; usability review I-N5): the
  layer a text makes is a **text layer**: it keeps its text's source (the text and its
  runs, its place, its base style and the Text options' orientation, stroke and shadow)
  beside its pixels, which are the text drawn as before. With the Text tool a click on a
  visible text layer's lettering (its content's box, the topmost such layer) reopens the
  box on it with its runs and settings (the defaults and the foreground colour take its
  first character's style), and the old lettering hides while the box is open. Committing
  redraws the same layer from the edited text, in one undo step (Edit text) that brings
  back the old pixels, runs and name; a layer whose name was its text's first line takes
  the new first line. Escape, or an empty text, leaves the layer as it was. Where the
  layer's content was moved since (Move, a nudge), the box opens where the lettering is
  now and the redrawn text stays there. **A text layer holds only its text** (owner,
  2026-11-24; Photoshop's and Photopea's type layers): as a shape layer (Layer model ›
  Shape layers, Rasterizing), a press of a tool that would change its pixels asks first
  "This text layer must be rasterized before proceeding. Its text will no longer be
  editable." with Cancel and Rasterize. Fill commands also ask before painting (Busy).
  Other pixel edits (the Pen's Stroke path, filters, adjustments, warps, Delete, Cut, Remove background,
  Merge down into it, the AI's pixel ops) rasterize it in its own undo step, in the same
  one place (`PictureDoc.begin`). The shape tools and the Pen's Make shape make their own
  layer, and a path stays a work path, so neither draws into a text. Moving a text layer
  without a selection (a drag, nudges, a free transform whose frame only moved, the AI's
  `move`) keeps it a text layer. **A text keeps a transform** (owner decision, 2026-11-24, P5;
  Photoshop's type-layer transform): its source holds an affine matrix `[a, b, c, d, e, f]`
  (picture pixels, as a canvas's `setTransform`; absent: none) that maps the text as laid
  out from its place onto the picture, so a free transform that scales it (evenly or not),
  turns it (Rotate 90°, Rotate by angle, the frame's rotation) or flips it keeps it a text
  layer: the box-to-frame map is composed into its transform in the same undo step, which
  brings the old source back, and the text is then drawn again from its source with the new
  transform (crisp, joined to that step while it is still the last one). Only a transform
  that is not affine (a four-corner warp: Ctrl/⌘-drag of a corner, distort or perspective;
  Warp, Liquify) rasterizes it in its step, as Photoshop asks to rasterize for them; the AI's
  `transform` (scale, angle) follows the same rule. The text's side of a Move or transform
  (`shapeMoves.text`, as `shapeMoves.map` for shapes) lives in `src/text/commit.ts`, loaded
  with every text layer (its commit, or a PSD's type layers as they open), so the editor's
  first open carries only the call. Every drawing of a text (a commit, Edit
  text, a restyle, the Text options' stroke and shadow) applies its transform. The shadow
  is the text's own: its offset and blur are set in the text's axes, so a text that is turned,
  scaled or flipped casts its shadow turned, scaled or flipped with it (the offset goes
  through the transform's linear part, `[a, b, c, d]`, and the blur is multiplied by the
  square root of the absolute value of its determinant, the scale the lettering's size
  takes; a text without a transform is drawn as before). Its source's
  box is the box its lettering covered when it was last drawn (transformed), so the Text tool
  and Auto-select find a transformed text by its drawn lettering's box. The text box of a
  transformed text opens transformed (CSS `transform` on the live box, about its place), so
  the typing shows scaled, turned or flipped where the lettering is; committing redraws it
  with the same transform, so a moved, scaled and edited text stays where it was. Layer styles (a stroke among them) and the Text options' stroke and shadow are
  not pixel edits and keep it a text layer. A resize by the same factor on both sides (Image
  size with its proportions kept, Smart Upscale) scales the text's source with the picture in
  the same step (its place, its sizes, its box), so the next edit draws it at its new size
  (owner decision, 2026-12-03); a resize that changes the proportions, a crop, a canvas size and
  a rotation keep the source as before. A duplicate of a text layer is a text layer too. Texts the AI's
  `text` op draws and Recognize text's lines are text layers too (one run each).
  **Saving** (owner, 2026-11-23): PSD is the editor's only layered format, and a text
  layer saves there as a Photoshop **type layer** (`src/formats/psd-text.ts`) together with
  its drawn pixels, so every reader shows it as drawn: its text (lines joined by "\r", as
  Photoshop stores them), the transform of its anchor (the first line's baseline at the
  left; for vertical text the first column's middle at the top; the anchor is the box's
  corner plus 0.925 of the first line's largest size down, or half of 1.25 of it left, the
  same rule both ways, so our own files reopen to the pixel): `[1, 0, 0, 1, x, y]` for a
  text without a transform, else its whole transform with the anchor mapped through it
  (`[a, b, c, d, …]` and the mapped anchor as `tx, ty`), the
  base style and one style run a run (font `{ name: family }`, fontSize, fauxBold,
  fauxItalic, underline, fillColor), the stroke of the Text options as each run's
  strokeFlag, strokeColor and outlineWidth, and `orientation: 'vertical'` for vertical
  text. The shadow of the Text options is not a type-layer setting, and a Photoshop drop shadow
  would be drawn a second time over the pixels, which have it: it is kept in the file's
  GladOffice record (`gladoffice:texts`, Full image editor › Text), so a text reopened here has it
  still. A `.gladimage` keeps the whole source. Every other format saves a text layer's
  pixels. **Opening** a PSD type layer (ours or Photoshop's) gives a text layer: its pixels
  from the file, its source from the type data: one run a style run, the family from the
  font name (a PostScript name loses its style suffix such as `-Bold` or `-Italic`, which
  sets bold or italic, and an `MT`, `PS` or `PSMT` ending; words written together are
  split, so `TimesNewRomanPSMT` is Times New Roman), size, bold (fauxBold or a Bold
  suffix), italic, underline and colour, the place from the transform, so the Text tool
  reopens it with its runs. The transform is read whole: its scale (the length of its y
  axis) multiplies the sizes, as before, and what is left (a turn, a flip, an uneven scale,
  a skew) becomes the text's transform about its anchor, so a Photoshop file with a scaled,
  turned or flipped type layer opens as an editable text drawn where it was. A picture scaled down on opening scales its texts' sources
  with it. A text opened from a PSD goes back as the type layer it was, also when it was moved,
  scaled or turned (`textOverPsd`): it holds what the editor has no setting for (tracking, leading,
  justification, caps, strikethrough, baseline shift, horizontal scale, paragraph spacing,
  anti-aliasing, the font's own face). In a picture resized by one factor, or scaled down on opening,
  the type layer's transform is scaled, as Photoshop does. A text is the editor's own to draw only
  when it holds every setting in the type layer with that value (`psdOnly`, `src/text/psd-only.ts`): what a run has here, or
  the value the editor's drawing amounts to, which is Photoshop's default, or any value of a setting that does nothing
  to what is drawn (the language, the hyphenation, the frame of a text on no path). Any other setting or value, known to us or
  not, is Photoshop's own (superscript, a kerned pair, an indent, a Light face, a CMYK colour). With one of those
  a scale, turn or flip keeps the transformed pixels, as drawing the text again
  would lose its look. Closing any untouched text box keeps the pixels and text settings
  with no undo step. Once its text or
  style is changed or it is warped, it is drawn and saved as the editor draws it, without them. The
  notice line says so at that moment (`lossTextSettings`), `editText` in its result, and undo brings
  them back. Acceptance (`tests/psd-kept.test.ts`): `a text of a resized picture is scaled by its
transform`; (`tests/text-edit.test.ts`): `a Photoshop text opened and closed as it was changes nothing`,
  `a scaled Photoshop text keeps its letters as they were drawn`, `a Photoshop text drawn again loses its
settings, which is told once, and undo brings them back`, `the notice line says what an edited Photoshop text
loses`, `a committed text keeps its source on its
layer`, `a click with the Text tool on a text layer reopens its text and settings`,
  `editing a text redraws its layer in one undo step that brings back the old text`, `Escape
or an empty text leaves the text layer as it was`, `a moved text reopens where it is now`,
  `a duplicate of a text layer is a text layer`, `a pixel tool on a text layer asks to rasterize
it`, `a filter on a text layer rasterizes it in the same step`, `a
move keeps a text layer`, `a scaled, turned or flipped text stays a text layer with its
transform`, `undo of a text's transform brings back its old source`, `a distorted text is
rasterized in its step`, `every drawing of a text applies its transform`, `editing a
transformed text keeps its transform and place`, `a transformed text is picked by its
lettering`, `the box of a transformed text opens transformed`; (`tests/text.test.ts`):
  `a transformed text's shadow offset and blur follow its transform`; (`tests/text-psd.test.ts`):
  `a text is the editor's own only where it holds every setting and its value, known or not`,
  `a plain text of Photoshop's is the editor's own`,
  `PSD round trip of runs keeps the runs and the pixels`, `PSD round trip keeps a text's shadow`, `a Photoshop font name gives its
family and style`, `PSD round trip keeps a text's transform`, `a Photoshop type layer's turn
becomes its text's transform`. E2E (`e2e/web/image-editor-text.spec.ts`): `a committed text
is edited again with the Text tool and undo brings back the old text`, `a transformed text
stays editable`.
- **Rectangle select** (owner, 2026-11-11): dragging draws a rectangle selection; Shift
  while dragging keeps it square; a click without a drag deselects. Shift at the start of
  the drag adds to the selection, Alt subtracts. Feather (the toolbar's radius) softens it
  as for any selection.
- **Lasso** (owner, 2026-11-11): dragging draws a freehand outline; on release the outline
  closes with a straight line and its inside (non-zero fill, antialiased edge) becomes the
  selection; Shift adds, Alt subtracts, as for Rectangle select.
- **Select by colour:** a click selects the pixels within the tolerance (0–100 %, as
  Remove Background's By color) of the clicked colour, connected to it (Contiguous, the
  default) or everywhere; Shift adds to the selection, Alt subtracts. Its options end in a
  **Remove background…** button (owner, 2026-11-18; `data-command="image.options.remove-background"`):
  the Image menu's Remove background… on the active layer, the same dialog, notices and
  undo step; the dialog's code still loads only on the click.
- **Move** (selection or, without one, the whole layer; owner, 2026-11-13): a drag moves
  the pixels and is applied on release as one undo step named Move; a click without a drag
  changes nothing. The arrow keys nudge (Keyboard, Nudges). There is no Apply for Move.
  Whole-pixel moves and flips copy pixels directly. Other transforms sample each pixel
  once (`a cropped layer flips pixel for pixel without sampling`, `tests/transform-copy.test.ts`).
  **Live pixels** (owner, 2026-12-04; Photoshop's and Photopea's): during a drag (a Move, an
  Alt-drag's duplicate, or a drag of the free transform's frame or handles: move, scale,
  rotate, distort) the moved pixels show at the pointer's position every frame, not only the
  frame's outline; the original place shows what is beneath; what shows matches what the
  release applies (layer opacity, mask, blend mode and layer style included). A drag never
  composites the whole picture each frame. At its first move the moved pixels are lifted out
  of the layer once. **Fast way** (the active layer and every visible layer above it plain:
  normal blend, no mask, no style, not in a group; the active layer at 100 % opacity and the
  target, no animation view): the picture up to the active layer is composited once, the
  visible layers above once (cropped to their content, none when there is nothing above),
  and each paint draws the moved pixels, mapped to the frame, between the two (a distorted
  frame as two triangles until the release resamples it exactly). **Layer model's way** (a
  layer mask as the target, an opacity under 100 %, or the layer model needed by the active
  layer or a visible layer above it): each frame, at most once per animation frame, puts
  the lifted pixels at the frame and composites only the area the frame touched, widened by
  the layer style's reach (shadow, glow, outside stroke). **Frame only**, as before the
  change: when the moved area is over 16 MP or the picture over 32 MP, when a frame of the
  layer model's way would touch more than 2 MP (the pixels then wait at their last place),
  or when the browser gives no canvas to draw on. The marching ants stay at the selection's
  place until the release. Enter, Apply or any step during a drag applies the pixels where
  they show; so do Copy, Cut and Ctrl/⌘+J, before they read the layer. A drag that only
  moves (not a handle) moves by whole picture pixels, as Photoshop's Move tool does, so at
  any zoom the live pixels and the release are the same crisp pixels, never half a pixel
  resampled. The code loads with the Move tool (`src/editor/move-live.ts`), not with the
  editor. Acceptance (`tests/move-live.test.ts`): `a Move drag shows the layer's pixels at
the pointer before the release`, `a Move drag shows a selection's pixels at the pointer
and what is beneath at their place`, `a drag of a layer under another keeps the upper
layer on top`, `a drag on a picture with the layer model shows the pixels at the
pointer`, `a Move drag composites the picture once, not every frame`, `a Move drag of a
shape layer shows its drawing at the pointer`, `a Move drag of a text layer shows its
lettering at the pointer`, `an Alt-drag shows the duplicate at the pointer and the
original in place`, `a drag of a corner handle shows the scaled pixels`, `a drag just
outside a corner shows the turned pixels`, `a Move drag of a layer mask shows the masked
picture`, `a Move drag at 50 % opacity shows what the release gives`, `a Move drag of a
layer with a drop shadow leaves no trail and cuts no shadow`, `the layer model's frames
composite only the area they touch`, `above the limits a drag shows only its frame, as
before`, `Escape during a drag puts the picture back`, `Enter during a drag applies the
pixels where they show`, `Copy during a drag takes the pixels where they show`, `Cut
during a drag takes the pixels where they show`, `Ctrl+J during a drag takes the pixels
where they show`, `Ctrl+J during a drag of a selection takes the selection's pixels where they
show`, `a Move drag moves by whole pixels, live and at the release`; in a real
  browser `a Move drag shows the pixels at the pointer before the release`
  (`e2e/web/image-editor-move-live.spec.ts`).
  **Auto-select** (owner, 2026-11-23; Photoshop's and Photopea's Auto-Select Layer, always
  on, no option): without a selection, a press on the canvas first makes the topmost visible
  layer with a visible pixel under the pointer (alpha of at least 8 of 255, through the
  layer's opacity and mask; a text, a shape, a path or painted pixels alike) the active
  layer, and the same drag moves it at once, without a release in between. A shape layer is
  picked by its drawn fill and stroke (its pixels); a **text layer by its lettering's box**
  (its text source's box, moved with its content, as the Text tool finds it), so a press
  between the letters or inside an O picks the text (owner, 2026-11-23). A press where no
  layer has a visible pixel keeps the active layer. Ctrl/⌘ while pressing moves the active
  layer instead (Photoshop's toggle). Shift-click, several chosen layers and Auto-select
  group: Layer model › Several layers. Groups and adjustment layers are not picked (their
  pixel layers are); a hidden layer never is. With a selection the drag moves the selection's
  pixels on the active layer as before. A pending free transform is not affected (a press
  outside its frame applies it). Acceptance (`tests/move-autoselect.test.ts`): `a press on a
layer's pixels makes it active and the drag moves it`, `the topmost layer with a visible
pixel wins`, `a press on transparent pixels keeps the active layer`, `Ctrl/⌘ moves the
active layer`, `with a selection the active layer's pixels move`, `auto-select picks a text
layer by its lettering's box`, `auto-select picks a shape layer by its drawn pixels`; E2E
  (`e2e/web/image-editor-owner-1123.spec.ts`): `the Move tool picks the layer under the
pointer and drags it in one press`.
  **Right-click: the layers here** (Beta proposal P4, owner, 2026-11-26; in Alpha, owner decision 2026-12-10; Photoshop's): a
  right-click on the canvas with Move (no drag or mode under way) opens a menu at the pointer
  listing every layer that shows there, the topmost first, found as Auto-select finds one
  (`layersAt`), the active one checked; a row makes that layer active. Where no layer shows,
  no menu; other tools keep the canvas's right-click doing nothing. Menu mark
  `data-pe-menu="layers"`, rows `data-pe-layer-pick`; its name `layersHere` ("Layers under the
  pointer"). Acceptance (`tests/move-autoselect.test.ts`): `a right-click with Move lists the
layers under the pointer and a row makes one active`.
  **Layer bounds** (owner, 2026-11-24; Photoshop's and Photopea's layer bounds): without a
  selection the Move tool works on the box round the active layer's content (its pixels
  that are not wholly transparent, `contentBox`: a text's lettering, a shape's drawn fill and
  stroke, a picture's visible pixels), never on the whole picture. A drag's frame, the free
  transform's frame and handles (Ctrl/⌘+T, the Transform button), the flips, the rotations
  and Rotate by angle use that box, so a small layer flips and turns about its own centre
  and its handles sit on its content. With the Move tool chosen, nothing pending and no
  selection, the active pixel layer's bounds show as a thin outline in the frame's colour,
  following every change of the layer; none for an empty or hidden layer, a group or an
  adjustment layer. An empty layer neither moves nor transforms (no step).
  **Transform handles** (owner, 2026-11-24, P1; Photoshop's Show Transform Controls, always
  on, no option): the outline carries the free transform's eight handles (four corners, four
  side middles), and a drag of one starts the same pending free transform as Ctrl/⌘+T
  (Transform below: Apply or Enter, Cancel or Escape, one undo step "Free transform"), that
  drag being its first adjustment (a click on a handle without a drag starts nothing, so a
  double-click on a text's handle still edits it); a drag just outside a corner (up to 12 screen pixels past
  its handle's reach, outside the frame) starts it turning. A press elsewhere inside the
  bounds moves the layer as before, and a press on a handle never picks another layer
  (Auto-select). A layer whose bounds are under 24 screen pixels across shows the outline
  without handles, so a press on it moves it (Ctrl/⌘+T still transforms it). The handles and
  their code (`src/editor/move-handles.ts`) load with the Move tool, not with the editor.
  **Hover outline** (owner, 2026-11-24, P11; Photopea's): with the Move tool, no button
  pressed, nothing pending, no selection and no Ctrl/⌘ held, the layer a click would pick
  (Auto-select's topmost hit) shows a faint outline of its bounds; none where no layer has a
  visible pixel, and never for a touch pointer. Acceptance (`tests/move-handles.test.ts`): `a
drag of a handle of the layer's bounds starts the free transform, applied in one undo step`,
  `a click on a handle without a drag leaves nothing pending`, `a side scales one way, Shift keeps the proportions, Alt scales about the centre`, `just
outside a corner a drag turns the frame about its centre, Shift in 15° steps`, `a press inside
the bounds away from the handles still moves the layer`, `hovering outlines the layer a click
would pick; none over empty canvas, while pressed or on touch`; E2E
  (`e2e/web/image-editor-move.spec.ts`): `a drag of a corner handle scales the layer`, `the
hover outline follows the pointer`.
  **Align** (owner, 2026-11-24, P2; Photoshop's align buttons for one layer): after Rotate by
  angle… the Move tool's options show six icon buttons in one group, Align left edges, Align
  horizontal centers, Align right edges, Align top edges, Align vertical centers and Align
  bottom edges (Lucide's align-start, -center and -end icons, vertical then horizontal; their
  names are the tooltips and accessible names, late strings). Each moves the active layer's
  content box (Layer bounds) to the selection's box, or to the canvas without a selection, by
  whole pixels (a centre rounds), so the pixels are not resampled; the whole layer moves even
  with a selection, and the selection stays. One undo step (Move) each; none when the layer is
  aligned already. A shape layer's geometry and a text layer's source follow as for a Move
  drag. Several layers and groups, and Distribute: Layer model › Several layers. The buttons
  are disabled with nothing to align (an empty or hidden layer, or an adjustment layer), while a transform is pending and during a long action. They are
  command-search entries (`image.align.left`, `.hCenter`, `.right`, `.top`, `.vCenter`,
  `.bottom`, under Move, with English aliases), and their code loads with the Move tool's
  options. Acceptance (`tests/move-align.test.ts`): `the six alignments of a box to a target,
in whole pixels`, `Align horizontal centers centres the layer on the canvas in one undo step`,
  `with a selection the layer aligns to the selection's box, which stays`, `the buttons are
disabled with nothing to align`; E2E (`e2e/web/image-editor-move.spec.ts`): `Align horizontal
centers centres the layer`.
  **Double-click on a text** (owner, 2026-11-24; Photoshop's and Photopea's double-click with
  the Move tool): a double-click with the Move tool on a visible text layer's lettering (as
  Auto-select finds it, the topmost) opens its text box as the Text tool's click does; the
  Text tool is chosen while the box is open and the Move tool again when the box closes
  (committed, Escape, or a press outside it); the presses count anew once the box is open, so
  a quick double-click right after it closes opens it again. A double-click elsewhere does what two clicks do.
  **Shift** while dragging keeps the move horizontal, vertical or at 45° (the nearest of
  the eight directions), as in Photoshop. **Alt/Option-drag copies** (Photoshop's and
  Photopea's): without a selection the drag moves a duplicate of the active layer (made
  above it and active once the pointer moves; one undo step "Duplicate layer" with the
  move), the original stays; with a selection it moves a copy of the selected pixels and
  leaves them in place too. An Alt-click without a drag changes nothing.
  Acceptance (`tests/move-parity.test.ts`): `without a selection the free transform's frame
is the layer's content box`, `a flip turns a small layer about its own centre`, `the
active layer's bounds show with the Move tool and follow the layer`, `an empty layer does
not move`, `a double-click on a text with the Move tool opens its text box and Move comes
back when it closes`, `the time between the clicks counts, not when a slow device handles
them`, `Shift keeps a drag horizontal, vertical or at 45°`, `Alt-drag moves a
duplicate of the layer in one undo step`, `Alt-drag with a selection copies its pixels`;
  E2E (`e2e/web/image-editor-text.spec.ts`): `a double-click with the Move tool edits a text`.
- **Transform** (selection or, without one, the whole layer): Flip horizontally, Flip
  vertically, Rotate 90° left and right (the Move tool's options), the options' **Transform**
  button (right after Warp; owner decision, 2026-11-20; its tooltip names the keys), or
  Ctrl/⌘+T (Ctrl/⌘+Alt+Shift+T in a browser tab; Keyboard), start a
  pending free transform: a frame with four corner and four edge handles. The options'
  **Rotate by angle…** icon button (right after Rotate 90° right; owner decision,
  2026-11-20; its icon an angle, ∠ with its arc, rising at 45°: our own drawing in
  `src/rotate/angle-icon.ts`, owner 2026-11-21) opens the Image menu's Rotate by angle… dialog (the same component, loaded on
  the click); its OK turns the frame's corners by the angle about their centre, one
  adjustment of the pending free transform (started if need be) on the selection or the
  layer, never the whole image, applied with Enter or Apply as Rotate 90° is. Acceptance
  (`tests/rotate-angle.test.ts`): `the Move tool's Rotate by angle… turns the free
transform's frame, applied with Apply`; E2E (`e2e/web/image-editor-rotate.spec.ts`):
  `the Move tool's Rotate by angle… turns the layer in a pending frame`. As in Photoshop
  (owner, 2026-11-24): dragging a side's handle scales across that side, a corner's both
  ways, in the frame's own axes about the opposite side or corner; Shift keeps the
  proportions, Alt/Option scales about the frame's centre; Ctrl/⌘-dragging a corner moves it
  alone (distort, the four-corner warp a plain corner drag was before 2026-11-24); dragging
  just outside a corner turns the frame about its centre (Shift: in 15° steps), with a
  turning cursor; dragging inside moves; each drag, flip,
  rotation or run of nudges is one adjustment of the pending transform (Pending
  operations, below). Enter or Apply commits, Escape or Cancel cancels, a click outside
  the frame and its turning zones commits. The cursor says what a drag does: a resize cursor over a handle (by
  the handle's side of the frame), move inside (usability review, 2026-11-13). Every
  transform maps the selection's box onto a quadrilateral (a homography, sampled
  bilinearly), so flip, rotate, scale and warp share one function. The pending transform
  keeps the original pixels and the accumulated corners: each adjustment redraws from the
  original, so the pixels are resampled once, from the original, however many adjustments
  there were. The hint ("Drag a handle to scale, ⇧ keeps proportions; drag outside a corner to rotate, inside to move")
  shows after Cancel and Apply only while the frame is pending, as Warp shows its own; the
  Move tool shows no hint otherwise (owner decision, 2026-11-20). The hint and the Transform button's
  label are late strings (Budgets, the late dictionary `src/late/`). The button, the pending
  Cancel and Apply and the hint come after the Warp button in the DOM as on screen, so Tab
  follows the visual order: the options bar draws the lazily loaded options a second time
  after the modes (`after`), which costs the bar a few bytes only. Acceptance
  (`tests/rotate-angle.test.ts`): `the Move tool's Transform button starts the free
transform after Warp and the hint shows only while it is pending`, `the free transform's
keys are Ctrl/⌘+T and Ctrl/⌘+Alt+Shift+T`; E2E (`e2e/web/image-editor-rotate.spec.ts`):
  `the Move tool's Transform button starts the frame and shows the hint until Apply`.
- **Remove background:** the shared dialog (`openRemoveBackground`) on the active layer;
  its result's alpha, scaled back up, limits the layer's alpha at the layer's full size, so the colours keep their resolution (one undo step).
  The notice says "Removing the background…" (painted first) while the layer is prepared
  for the dialog and again while the result is applied (usability review, 2026-11-13).
  Beside it the notice's **Cancel**, and Escape, stop it (long actions, owner 2026-11-13):
  the preparing is dropped (`untilAborted`) and no dialog opens; while the result is
  applied it is dropped before the layer changes. The layer and the history stay as they
  were. The dialog has its own Cancel in between.
- **Patch** (owner, 2026-11-11, like Photoshop's Patch tool, Source mode): draw a freehand
  outline round what should go (or start from the current selection); then drag inside it
  to where the replacement should come from: while dragging, the outline follows the
  pointer and the area under it shows in place as a preview (built again only when the
  offset moves, not at every redraw of the marching ants; `the Patch preview is built once
per offset, not at every redraw`, `tests/long-actions.test.ts`; and cheaply, so a
  whole-picture selection keeps up with the pointer on a slow device: the selection's box and
  its runs of fully selected pixels are found once per selection, not per offset, and the part
  of a run whose source is inside the picture is copied as one block (its code loads with the
  Patch blend's, `src/patch.ts`, at the first drag, not at the editor's first open); `the Patch preview is the
layer under the moved outline, clamped at the edges and faded by the selection`, `the Patch
preview finds the selection's box and runs once per selection, not at every offset`,
  `tests/patch-preview.test.ts`); on release the selected
  area takes the texture of the source area and is blended into its surroundings at the
  edge (the difference between source and destination along the outline is spread over
  the inside by a membrane, i.e. a Poisson-style seamless clone), so colour and light
  match. Shift/Alt while drawing the outline add/subtract as for Lasso. One undo step;
  Escape while dragging cancels. The blend runs in a patch worker of its own (the
  selection's box with a ring of one pixel and the source area it reads, cropped from the
  layer), as Content-aware fill does, with the same notice, "Filling… 40%" (the share of
  the membrane's sweeps done, each level weighed by its cells), and the same **Cancel**
  and Escape: the worker is terminated and the layer and the history stay as they were
  (long actions, owner 2026-11-13).
- **Content-aware fill** (owner, 2026-11-11; the former paint-over patch): fills the
  current selection from the rest of the picture by PatchMatch (Barnes et al. 2009, coarse
  to fine, 7 × 7 patches) in a worker, loaded the first time it is used. One step, as in
  Photoshop (owner, 2026-12-04): select the object, run the fill, and the selection is filled
  at once from the area round it; the selection stays. Where it is: **Select › Content-aware
  fill** (the Select menu's fills group, just above Feather; `data-pe-menu-fill`), **Edit ›
  Content-aware fill** (after Paste; `data-pe-edit-fill`), and Shift+Backspace or Shift+F5
  (Photoshop's Fill keys; the browser's Shift+F5 reload does not run while the editor has
  the keys). Without a selection the two menu rows are disabled and their tooltip says
  "Select an area first" (`selectAreaFirst`); with one it says "Fill the selection from the
  area around it" (`contentAwareFillTip`). The keys without a selection fill nothing and the
  notice says "Select an area first". (Until 2026-12-04 this line spoke of a toolbar button
  next to Feather: the first version of 2026-11-11 had one in the selection options row,
  and the same day the tools series moved it into the Content-aware fill tool's options,
  below; Feather itself moved into the Select menu.) The Healing group's **Content-aware fill
  tool** (Tool rail) is the other way in: it fills the inside of an outline drawn with it.
  Patch, which copies another area into the selection, is a tool of its own (above), never
  this fill. Acceptance (`tests/content-aware-fill.test.ts`): `Select › Content-aware fill
fills a brush dot inside a rectangle selection at once`, `Edit › Content-aware fill fills
the selection at once too`, `Content-aware fill is disabled without a selection and says
to select an area first`, `Shift+Backspace fills the selection by Content-aware fill`,
  `Shift+Backspace without a selection fills nothing and says to select an area first`,
  `the agent's contentAwareFill fills the selection round a brush dot as the menu does`.
  One undo step. While it runs, Undo and
  Redo do nothing (they never undo the step before it). While it runs the notice
  says how much of the fill is done, "Filling… 40%" (usability review, 2026-11-13; owner,
  2026-11-13): the share of the patch searches done, each pyramid level weighed by the
  pixels it fills times its passes, reported after each pass. Beside the notice a
  **Cancel** button (`cancel`), and Escape, stop the fill at once: the patch worker is
  terminated (each fill runs in a worker of its own, `@gladoffice/platform/worker-task`),
  the notice clears and shows no error, and the layer and the history are as they were
  before the fill (no step is recorded). The spot healing brush shows the same notice and
  Cancel. One long action runs at a time: while one runs, the keys that would start
  another (Enter, Shift+Backspace, Shift+F5, Ctrl/⌘+Alt+F) do nothing, so its Cancel and
  Escape stay with it.
  Texture, not blur (owner, 2026-11-11: no AI model, no new dependency, no WASM; tuned by
  `packages/image-editor/bench/patch-quality.ts`, 2026-11-12): each finer level takes its
  first colours from the coarser level's matches scaled up, copied from its own pixels
  (not from the coarser level's blurred colours); a patch may match another whose mean
  colour differs by up to 12 levels a channel and is copied shifted by that difference,
  so light and shading carry on and a smooth gradient stays smooth; the shift costs extra
  in proportion to how textured the patch is (its mean squared step between neighbouring
  pixels, which a smooth ramp hardly has), so in texture an unshifted match wins and a
  darker or lighter patch never stands in for it (and a large shift rules a candidate out
  before its pixels are compared, which keeps the fill fast); votes are weighted by
  how much worse a patch matches than the best one there, and the last pass at full size
  copies the pixel of each pixel's own match instead of an average, so grass, gravel,
  fabric and grain keep their detail. The same input always gives the same fill (a fixed
  random seed).
- **Content-aware fill, AI mode** (owner, 2026-11-20; Alpha): a **Smart** checkbox (`smartFill`;
  named "AI" until the owner's decision of 2026-11-30: it runs a model on the device and needs
  no AI provider, so it carries no AI mark, ai.md, AI mark) in the
  options of Content-aware fill and of the Spot healing brush (`data-pe-ai-fill`, one choice
  for both while the page is open, off by default; its tooltip says "Remove an object or
  blemish with an AI model. The first use downloads it (about 14 MB)."; in the desktop app,
  which carries the model (desktop.md, What the app carries), only "Remove an object or
  blemish with an AI model." (`aiFillHintInApp`, chosen by `filesInApp` of
  `@gladoffice/heavy-files/in-app`; acceptance `its tooltip names the first-use download in a
browser, none in the desktop app, which carries the model`, `tests/ai-fill-mode.test.ts`);
  the strings are in the late dictionary (`src/late/`, Budgets), loaded with the options, so the
  editor's first open does not carry them). PatchMatch stays the
  default: it keeps full resolution and is better on large textured areas and small blemishes;
  the model is better where an object crosses lines and edges. The wording is always removing
  an object or blemish, never anything else. This reverses the 2026-11-11 "no AI model, no
  WASM" note for this mode only.
  - The model is **MI-GAN 512** (Picsart AI Research, Places2 weights; code and weights MIT),
    its ONNX pipeline (uint8 image and mask in, mask 0 = hole, uint8 image out) converted to
    fp16 weights by GladOffice (14.2 MB; the float32 original, 28 MB, is the fallback should
    fp16 ever fail). The FFHQ face model is not used. Its training data, Places2, is offered
    "for academic research and education purposes"; the owner accepted those terms for
    GladOffice (2026-11-20), as for the upscaler's DIV2K.
  - The fill crops the selection's box grown by max(128 px, half its longer side), made
    square where the picture allows, scales it to 512 × 512 (bilinear; the hole at that size
    is every model pixel over a selected pixel, grown by one pixel), runs the model in a worker
    of its own (`src/ai-fill.worker.ts`), scales the answer back and writes only the selected
    pixels, mixed in by the selection's value; alpha is kept. A big hole in a big photo comes
    back softer than PatchMatch's fill. The worker is shared by every Picture tab and its
    replies carry no request id, so fills queue and run one at a time; a queued fill's Cancel
    ends it at once (`two fills at once (two tabs) each get their own answer from the shared
worker`).
  - The model sits beside Remove Background's in the models' versioned folder
    (`cutout/<hash>/`) and runs on the build's one onnxruntime-web 1.31.1 (`ort/<hash>/`,
    `@gladoffice/heavy-files/ort`, opened as Remove Background opens it; architecture.md, Heavy
    files on use), so a runtime either tool downloaded serves the other. The model file is not
    in git: it is the `inpaint` release pack (`packages/cutout/inpaint/`, `tools/packs`, fetched
    by `bun run assets:fetch`; required: a build refuses without it). A dev server or test
    run without it warns, serves no model and hides the Smart option (`GLADOFFICE_AI_FILL` is
    `off`); its licence, `packages/cutout/assets/inpaint/LICENSE-MI-GAN`, stays in git.
    Backends: WebGPU on a real adapter, else WebAssembly, and WebAssembly when the GPU
    cannot open or run the model; in the desktop app its native ONNX Runtime first, with the
    same fallbacks (native-compute.md, ONNX Runtime, The page's side). Nothing of it is in the editor's first open: `src/ai-fill.ts`
    and the worker load on the first fill with the box ticked, and the model and runtime
    download then (once; the offline cache keeps them).
  - The notice is the fill's, "Filling… 40%" (here the share of the download; the model's
    own run reports nothing), with Cancel and Escape: the worker is terminated, no step is
    recorded and the layer is as it was. One undo step. The agent's spot healing
    (`src/agent/retouch.ts`) follows the option too.
  - Acceptance (`packages/image-editor/tests/ai-fill.test.ts`): `reads a square round the
hole with at least the margin, inside the picture`, `grows the margin with a large hole`,
    `scales a picture to the model size and back without shifting it`, `gives the model
planar RGB and a mask with 0 in the hole, grown by a pixel`, `scales the answer back with the
picture's own alpha`, `changes only the selected pixels, mixed in by the selection value`,
    `is false with nothing selected and never runs the model`, `leaves the picture as it was when
cancelled, even if the model answers`; (`tests/ai-fill-mode.test.ts`) `is off by default, and
the checkbox turns it on and off`, `is absent from a build without the model (the inpaint
pack)`, `off: the fill stays PatchMatch and the model never loads`,
    `on: a fill without its own stand-in goes to the model, with progress and signal`, `on: an
explicit fill (the agent, tests) is kept`; (`tests/ai-fill-worker.test.ts`) `runs on WebAssembly
without a real GPU adapter`, `prefers WebGPU on a real adapter`, `falls back to WebAssembly when
the GPU cannot open or run the model`, `passes on WebAssembly's failure`; (E2E, `e2e/web/image-editor-ai-fill.spec.ts`, Chromium) `AI fill
removes the selected object in one undo step, from our own origin`.

## Tool rail (owner, 2026-11-11)

The rail is grouped like Photoshop's: one button a group, showing the group's tool used
last (the first one at the start). The group's other tools are in a **flyout** (owner
decisions, 2026-11-23, items 5 and 12):

- **Mouse and touch on a group with more than one tool** (the press logic is the shared
  `@gladoffice/ui/press-menu`, a small pure state machine). When the group is **not** the
  current one, a short press chooses its shown tool; a press held 350 ms opens the flyout at
  that moment (not on release); then releasing on one of the flyout's tools chooses it and
  closes the flyout, releasing on the group's button chooses the shown tool and leaves the
  flyout open, and releasing anywhere else chooses nothing and leaves it open. When the
  group **is** the current one, the press opens the flyout at once (on pointer down);
  releasing on a tool chooses it and closes the flyout; releasing on the button or
  elsewhere changes nothing and leaves it open. A finger does the same (hold, slide, lift):
  the release is read from the point under the finger, not the captured button, the
  buttons take no browser panning sideways (`touch-action: pan-y` on a phone's scrolling
  rail, `none` elsewhere) and no long-press callout.
- **One button a group** (owner, 2026-11-23): the group's button is the rail's only control
  for it, with no wrapper and no separate arrow button; a group with more than one tool
  draws a small arrow in its button's bottom-right corner (the button's own `::after`, no
  control of its own). A right-click on such a button opens the flyout too. The keyboard:
  Enter and Space choose the shown tool, as a click; ArrowDown (Alt+ArrowDown too) opens the
  flyout, its current tool focused; Escape closes it and gives the focus back to the button.
  Such a button is a menu button (owner decision, 2026-11-23): `aria-haspopup="menu"`, and
  `aria-expanded` while its flyout is open. It is no command search target (no
  `data-command`); the group's tools are, each found by name and chosen by Run as in the
  flyout, which it leaves closed (command-search.md, Menu buttons' rows). A group of one tool
  is a plain button and command.
- The flyout lists each tool's icon and name (no letter on each row), moves with the arrow
  keys, chooses with Enter or a click, and closes with Escape (the focus back on the button
  that opened it) or a click outside. Its **footer** names the group's keys once: the letter
  and Shift with the letter in the platform's form, "M · Shift+M Next tool in the group"
  (`⇧M` on macOS); it is not a menu row.
- **Letters:** the group's letter chooses its shown tool (the one used last); Shift+letter
  steps to the group's next tool (and wraps). A group button's tooltip names the tool and its
  letter, "Brush (B)"; a group with more than one tool adds Shift+letter, "Lasso (L,
  Shift+L)".
- **Hand and Zoom are not on the rail** (owner decision, 2026-11-23, item 8): they are the
  view tools of the status bar's zoom group (Look, Status bar), before its Zoom out. H, Z,
  Space and Ctrl+Space still choose or hold them.

Acceptance (`tests/toolbar.test.ts`): `a short press chooses the group's tool and a long
press opens its flyout at 350 ms`, `releasing on a flyout tool after a long press chooses it
and closes the flyout`, `a press on the current group opens its flyout at once and a release
on the button keeps it open`, `a group is one button with the corner arrow and ArrowDown
opens its flyout`, `the flyout lists the tools without letters and shows the
group's keys once in its footer`, `the rail has no Hand or Zoom; the tooltips name the letter
and Shift+letter`; (`tests/keys.test.ts`) `a group's letter chooses its last used tool and
Shift+letter steps through the group`; (`packages/ui/tests/press-menu.test.ts`) `a press
that is not on the current group chooses on a short release and opens the menu at the
threshold`, `a release after the menu opened chooses the item under it, the trigger's
default or nothing`, `a press on the current group opens the menu at once and a release on
the trigger changes nothing`. E2E (`e2e/web/image-editor-rail.spec.ts`): `a long press on a
rail group and a drag onto a flyout tool chooses it`, `a rail group is one button and the
keyboard opens its flyout from it`, `Hand and Zoom sit in the status bar
before Zoom out and H and Z still choose them`.

| Group      | Letter | Tools, in order                                                   |
| ---------- | ------ | ----------------------------------------------------------------- |
| Move       | V      | Move (the Transform tool above)                                   |
| Marquee    | M      | Rectangle select, Ellipse select                                  |
| Lasso      | L      | Lasso, Polygonal lasso, Magnetic lasso                            |
| Select     | W      | Select by colour                                                  |
| Crop       | C      | Crop; Smart Upscale & Enhance… (a command, below a separator)     |
| Eyedropper | I      | Colour picker                                                     |
| Healing    | J      | Spot healing brush, Healing brush, Patch, Content-aware fill      |
| Brush      | B      | Brush, Pencil                                                     |
| Stamp      | S      | Clone stamp                                                       |
| Eraser     | E      | Eraser                                                            |
| Fill       | G      | Gradient, Paint bucket                                            |
| Blur       | R      | Blur, Sharpen, Smudge                                             |
| Dodge      | O      | Dodge, Burn                                                       |
| Text       | T      | Text                                                              |
| Shapes     | U      | Rectangle, Rounded rectangle, Ellipse, Polygon, Star, Line, Arrow |

Hand (H) and Zoom (Z) are tool groups for the keys and the shortcuts list, but they sit in
the status bar's zoom group, not on the rail (above).

- **Fits the window** (usability review, 2026-11-13): when the window is too short for the
  rail, the tools and the colours wrap into a second column instead of scrolling out of
  sight (on a phone, under 640 px, the rail stays one column and scrolls, as SVG
  Vector's phone rail does); the tool buttons are the SVG family's toolbar buttons
  (shell.md, Editor families: 28 px, 16 px glyphs, the current tool in the kind colour on
  its soft fill, no border box; 44 px on a touch screen); a flyout or menu that would cross the window's edge opens moved back inside it,
  placed by the shared menu helper (docs/spec/shell.md, Menus stay in the window): a
  flyout with no room below its group flips up.
- **Foreground and background colour** sit under the tools: two overlapping swatches
  (a click opens the colour input for that one), a swap button (X) and a reset button (D:
  black on white, the start values). Brush, text, bucket, shapes and Alt+Backspace use the
  foreground; the gradient runs from foreground to background; Ctrl/⌘+Backspace fills with
  the background. The colour picker sets the foreground (Alt-click: the background).
- **Zoom tool:** a click zooms in one step about the pointer, Alt-click zooms out. Its mode,
  set from the Zoom button's menu in the status bar (Zoom in, Zoom out), swaps the two: in
  the Zoom out mode a click zooms out and Alt-click in; the button then shows the zoom-out
  icon. Ctrl+Space held always zooms in (Alt: out), whatever the mode.
- **Content-aware fill tool:** draws a freehand outline like Lasso and fills its inside on
  release, from the area round it: draw round the object to remove it. The outline makes no
  selection and the fill never reads the selection as its source (a selection made before
  is left as it was). The options bar says so first, "Draw around the object to remove it"
  (`contentFillToolHint`, owner 2026-12-04: a user who dragged a rectangle with this tool
  saw nothing happen and no word why); a drag whose outline holds no pixel (a straight drag,
  a click) fills nothing and the notice shows the same words. With a selection, the options
  bar's **Fill selection** button (or Enter) fills it; its tooltip is the Select menu row's
  (Content-aware fill). The same fill is in the Select and Edit menus. Acceptance
  (`tests/content-aware-fill.test.ts`): `the Content-aware fill tool fills the inside of an
outline drawn round a brush dot`, `a straight drag with the Content-aware fill tool fills
nothing and shows how to use the tool`.
- **Options bar:** always one row of a fixed height, whatever the tool (it never wraps;
  when the window is too narrow it scrolls sideways, and then a pending Cancel and Apply
  (transform, crop, warp) stay stuck at its end edge until applied; usability review,
  2026-11-13). It holds the tool's fields only. Every value with a slider (size, opacity,
  hardness, smoothing, strength, exposure, tolerance, Width, Contrast and Frequency of the
  magnetic lasso, Straighten, Liquify's size and strength, the text's size and its shadow's
  opacity) is the shared **slider field**
  (`@gladoffice/ui/svelte/SliderField.svelte`, shell.md, Slider field; owner decision,
  2026-11-23 and 2026-11-24): a number field, its unit inside the box, with a small arrow;
  the slider shows under it while the field has the focus, as in Photoshop's Opacity. Acceptance (`tests/slider-fields.test.ts`): `every slider of the
options bar is a slider field`.
- **Menus beside File** (owner decision, 2026-11-14, #40; usability review I-N11): the
  **Edit**, **Select** (Select all, Deselect, Reselect, Invert selection, Content-aware
  fill, Feather with its radius), **Image** (the adjustments below, the size and turn rows,
  Remove background, Recognize text), **Layer** (Rasterize layer; Layer model › Shape layers)
  and **Filter** menu buttons sit in the head row, in menu-bar order: in
  the Image tab after File and Quick access (Quick access right after File, as in every
  editor; owner, 2026-11-17); in the Edit image modal after its title. The menu buttons,
  their menus and the toolbar buttons are the SVG family's (shell.md, Editor families):
  plain text menu buttons with no border box or chevron, menus with the File menu's
  surface and rows (each row carries `data-command="image.<menu>.<id>"`, e.g.
  `image.edit.undo`, `image.select.feather`, `image.image.rotate-left`,
  `image.filter.<command id>`), each hung under its button (while one is open, pointing at another
  button opens that one; Escape closes it and gives its button the focus back).
  They are the shared `MenuBar` (packages/ui/src/svelte/MenuBar.svelte), Feather its
  `extra` row. Separators part a menu's groups: Edit (Undo, Redo | Cut, Copy, Paste, Paste in place | Content-aware fill),
  Select (the selection rows | the fills and Select subject | Feather), Image (see below),
  Layer (Rasterize layer only, owner 2026-11-23; the Layers panel's other commands could join
  it later), Filter (Looks… | each pack's filters | Smart; Looks › The dialog).
  **The Image menu has submenus** (owner decision, 2026-11-21; Photoshop's Image menu):
  **Adjustments ▸** | Auto Tone, Auto Color, Auto Enhance… (Auto adjustments) | Image size…, Smart Upscale & Enhance…, Canvas size…, Fit canvas to content | **Image rotation ▸**
  | Remove background…, Recognize text (OCR)… | Insert from image library… (what other
  packs add to the Image menu, after the owner's list). Adjustments holds every adjustment
  in Photoshop's order and groups: Brightness/Contrast…, Levels…, Curves… | Hue/Saturation…,
  HSL…, Temperature/Tint…, Color balance…, Black & white…, Photo filter…, Channel mixer… |
  Invert colours, Threshold…, Gradient map…, Selective color… | Desaturate. Image rotation
  holds Rotate 180°, Rotate 90° right, Rotate 90° left, Rotate by angle… | Flip
  horizontally, Flip vertically (the rows keep their names; the owner's "90° clockwise" is
  the existing Rotate 90° right). A submenu row is the shared menu bar's
  (`MenuBarSubmenu`, shell.md, Editor families › Submenus): a `menuitem` with
  `aria-haspopup="menu"` and a `›`, its menu a `role="menu"` beside it, toward the window's
  middle (the shared `submenuOf` placement: the reading side, the other side when there is
  no room); it opens on hover, a click, Enter, Space or → (← right to left), and ← or Escape
  closes it only, the focus back on its row; pointing at or focusing another row closes it.
  Every row keeps its `data-command` (`image.image.levels`, `image.image.rotate-right`), its
  `data-pe-*` hook and its shortcut, shown in the submenu row; the shortcuts work as before
  and the AI ops are unchanged. The two submenu rows are `data-pe-adjustments` and
  `data-pe-image-rotation`; their labels are late strings (`src/late/`), loaded with the
  menu rows, and the submenu's code (`MenuBarSubmenu.svelte`) is imported by the menu
  rows' own chunk, so the editor's first open grows only by the shared bar's few bytes
  that draw a submenu row (shell.md, Editor families › Submenus). Acceptance (`tests/image-size.test.ts`): `the Image
menu reads Adjustments ▸, the sizes, Image rotation ▸, then Remove background… and
Recognize text…`; (`packages/ui/tests/menu-bar.test.ts`): `a submenu row opens its menu
beside it on hover, click or the arrow key, and Escape closes only the submenu`. The rail's flyouts and the New adjustment layer menu use the same
  surface and rows at their anchor. The editor's kind colour (`--kind-image-accent`) is
  its accent: File, the current tool, the menus' checks and the focus ring are in it.
  The head row wraps on a narrow window instead of hiding them. Before 2026-11-14 they
  were at the far end of the options bar, off screen on a phone (finding 9.2).
- **A picture dropped on the canvas** (owner decision, 2026-11-14, #40; I-N10) becomes a new
  layer, as Add picture as layer does: decoded by the editor's own decoder, centred and
  scaled down to fit, the active layer, one undo step. The canvas area is a file drop zone
  for pictures (shell.md, File drop zones): a drop of other files, or of more than one
  picture, is left to the shell (each file opens in its own tab, as before). A file that
  does not decode says the editor's cannot-open message. Acceptance (`tests/menus-drop.test.ts`):
  `the Edit, Select, Image and Filter menus sit in the head row after File`, `a picture
dropped on the canvas becomes a new layer in one undo step`, `a drop of another file is
left to the shell`, `the menus are the shared menu bar: plain buttons, panels under them,
separators between groups`, `the rail's tools are the shared toolbar buttons in the kind
colour`.
- Every rail button and menu row shows its shortcut in its tooltip or at the end of the
  row; a flyout shows its group's keys once, in its footer.

## Selection tools (owner, 2026-11-11)

Shift at the start adds to the selection and Alt subtracts, for all of them; each new
selection is antialiased. **Reselect** (Ctrl/⌘+Shift+D) brings back the selection that
Deselect or a replacing selection dropped last.

**The selection is part of the history** (owner decision, 2026-11-23; Photoshop's History
panel; before, a selection change was not an undo step and undoing a Move left the outline
where it had been moved). Every history step keeps the selection as it was before and after
it: undo and redo bring back the outline together with the pixels (a Move, a nudge, a crop,
a transform, a paste). A selection change on its own is a step of its own, named after what
made it: the tool (Rectangle select, Ellipse select, Lasso, Polygonal lasso, Magnetic lasso,
Quick selection, Select by colour, Pen) or the command (Select all, Deselect, Reselect,
Invert selection, Feather, Select subject, a layer's pixels loaded as the selection), and a
run of outline nudges with the arrow keys less than a second apart is one step (Nudge
outline). A selection that does not change (Deselect without a selection) records nothing.
One press-and-drag of Quick selection is one step. A change of the selection inside a pending
operation (a free transform, a warp) is part of that operation's step. The AI's selection ops
are part of its batch step, whose undo and redo also bring back the active layer and the paint
target (layer or mask) from before and after the batch; a batch that only selects is no step. Steps hold their masks by reference (a mask is never changed in
place) and count a new mask's bytes towards the history's memory limit. Acceptance
(`tests/history-selection.test.ts`): `undoing a Move brings the selection back with the
pixels`, `undo and redo of a batch bring back its selection, active layer and paint target`,
`a batch's selection alone is no step, and the next step's undo keeps it`, `random batches of ops
undo and redo to the same picture` (`tests/undo-walk.test.ts`),
`redo moves the selection again`, `a new selection is its own step and undo brings
back the previous one`, `Deselect is a step and undo selects again`, `an unchanged selection
records no step`, `a drag of Quick selection is one step`, `nudges of the outline join into
one step`, `a joined nudge run keeps the selection from before the run`; E2E
(`e2e/web/image-editor-owner-1123.spec.ts`): `select, move, undo: the outline comes back with
the pixels`.

- **Ellipse select:** dragging draws an ellipse in the dragged box; Shift while dragging
  keeps it a circle; a click without a drag deselects.
- **Polygonal lasso:** each click adds a corner, a line follows the pointer; Shift keeps the
  segment to multiples of 45°; Backspace (or Ctrl/⌘+Z while the outline is drawn, instead
  of an undo; Ctrl/⌘+Shift+Z puts it back) removes the last corner; a double-click, Enter or
  a click on the first corner closes the outline into the selection; Escape drops it.
- **Magnetic lasso:** a click starts; as the pointer moves, the outline follows the
  strongest edge between the last anchor and the pointer (a shortest path over the
  flattened picture's gradient, searched within **Width** px of the pointer); anchors drop
  by themselves along the way (**Frequency**) and at a click; Backspace or Ctrl/⌘+Z removes the last
  anchor (Ctrl/⌘+Shift+Z puts it back); a double-click, Enter or a click on the first anchor closes; Escape drops it.
  Options: Width 1–40 px (10), Contrast 1–100 % (10: edges weaker than this do not
  attract), Frequency 0–100 (57). Its module loads when the tool is first chosen.
- **Crop:** a frame with eight handles starts on the whole picture (or the selection's
  box); dragging a handle resizes it, dragging inside moves it; outside the frame the
  picture is dimmed. Options: **Aspect** (Free, Original, 1:1, 4:3, 3:2, 16:9, 5:4, and a
  custom width : height pair) with a button that swaps the two sides; **Straighten**, an
  angle from −45° to 45° (a slider and a number) that turns the picture under the frame,
  the frame shrinking as needed to stay inside the turned picture; Cancel and Apply.
  Enter or Apply turns every layer by the angle (bilinear), cuts all of them to the frame
  and makes the frame's size the picture's size; the selection is dropped. One undo step,
  which brings back the size and every layer. Escape cancels. The crop is pending once the
  frame was moved or resized or the aspect or the angle was changed (each such change is
  one adjustment; a run of Straighten changes less than a second apart is one); a frame
  that only started on the selection's box, or an untouched one, is not pending. When Undo or
  Redo changes the picture's size, the frame starts anew in the chosen aspect (`undoing a crop
puts the frame of the chosen aspect on the picture, ready to apply`). A pending
  crop is applied without a question when another tool is chosen, another action starts,
  or the picture is saved or exported (owner, 2026-11-13; it replaces the earlier "Apply
  the crop?" question).

## Pixels outside the canvas (Beta; owner, 2026-11-13)

A layer keeps the pixels that leave the canvas, as Photoshop's layers do: its bounds are
independent of the canvas, and the canvas is a window onto the layers.

- **Model** (`src/outside.ts`; its plain arithmetic, all the `.gladimage` reader needs, is `src/whole.ts`): a pixel layer's or a mask's canvas part stays its pixels,
  which every tool reads and paints, so painting and fills change the canvas part only.
  **Filters and adjustments** with no selection change the whole layer, as Photoshop's do:
  the canvas part and the outside are put together, the filter (in its worker) or the
  adjustment runs on them as one picture, so a blur runs across the edge, and the result is
  split again, one undo step (`filterWhole`, `applyWhole`; the Filter and Adjustments
  menus and the AI's adjustment and filter ops alike). The result stays within the layer's
  box (the canvas and its kept outside). With a selection they change the selected canvas
  pixels only. The dialog's preview shows the canvas part filtered alone; the result sees
  the pixels past the edge too, so near the edges a blur or an edge filter, and Add Noise's
  grain, may differ a little from the preview. A filter laid on a grid (Pixelate's cells,
  `FilterDef.grid`) runs from a corner on the grid laid from the canvas's corner, so its
  cells on the canvas are the preview's (`gridBox`). What is laid out on the picture's frame
  (Vignette, a look with a vignette; `FilterDef.framed`), Blur Background, whose mask is the
  canvas's, and the models that see the canvas (Smart Denoise, Colorize) change the canvas
  part only. The work grows with the layer's box (Limit, below). Acceptance: `Pixelate's cells on a layer with pixels outside the canvas start at the
canvas's corner, as the preview's`, `a look and Auto Enhance change the whole layer in the
app’s worker too, a vignette its canvas part alone`. What lies past the edges is
  `Layer.outside`: a box in canvas pixels (it may start at negative x and y) and its pixels, the canvas part of the box unused. It is
  kept only as far as the layer holds something there (alpha above 0; on a mask a grey that
  is not white, white being where a mask has nothing kept) and is never changed in place: a
  step sets a new one and undo brings the old one back.
- **Loading:** the first open holds only the model's field and a hook (`beyond` in
  `src/pixels.ts`); the code comes with the long actions, fetched while idle, or with a file
  whose layers have an outside. A Move drag, a nudge or a free transform that lands before then
  waits for it, so nothing that left the canvas is lost. Offline before it was cached, a
  drag lands cut at the canvas's edge and a nudge, itself a long action, does nothing. Acceptance (`tests/outside-late.test.ts`): `a Move drag
released before the code has loaded waits for it and keeps what left the canvas`.
- **Limit** (memory): one rule, `keptBox` in `src/whole.ts`. A layer's box, the canvas
  included, is kept whole up to twice the largest picture any engine edits: 16,384 px a side
  and 100 megapixels (`LARGEST_LAYER`), on every device alike, as a file moves between them.
  What a step puts past that is dropped when it lands, from the sides farthest from the
  canvas. A move or a transform that would leave nothing of the layer is refused: the layer
  stays where it is (the frame is cancelled and the notice line says why; the AI's op says it
  is too large). Acceptance (`tests/outside.test.ts`): `a nudge and a free transform refused as
too far from the canvas say so`.
  Every step that sets an outside and every reader (PSD, `.gladimage`) cuts through it
  (`splitWhole`) and no writer has a bound of its own, so what the editor holds, a file holds
  and opens again. A crop or a smaller canvas never makes the box larger, so it never deletes
  what the layer kept (owner, 2026-12-10). Acceptance (`tests/outside-kept.test.ts`): `a
layer’s box is kept whole within twice the largest picture, else cut to it, the canvas always
in it`, `random crops, moves and undo keep every pixel, and .gladimage and PSD open with the
same`, `a large crop saves a .gladimage and a PSD that open with every cropped pixel`, `Move
after a large crop moves the picture, not a cut of it stretched`, `a move past the limit cuts
what lies past it alone, and the file opens with the rest`, `a box over the limit is cut from
its farthest sides, a near one whole`, `a layer no part of which could be kept stays where it
is`, `a nudge that would leave nothing of the layer keeps the run’s last place and its step`, `a
crop is undone after a Move, however large the picture`. Each step holds both
  outsides, the one it replaces and the one it sets (the step that made the first may be gone,
  or it came with the file), and the history's memory limit (Document) counts each once over
  all its steps. Acceptance: `a crop keeps what the old canvas kept, however far past the new
edge`, `the history counts the outside a step replaces and the one it sets, each once`, `a
buffer several steps hold counts once, and the newest two steps stay whatever they weigh`
  (`tests/core.test.ts`).
- **Move and free transform** without a selection take the whole layer: the frame is the
  box round its content outside the canvas included, and the pixels the frame takes past an
  edge are kept. Moving a layer off the canvas and back brings every pixel back. With a
  selection, the selected canvas pixels move and those that cross the edge are kept too. The
  arrow-key nudges, Align and Flip, and the AI's `move`, `transform`, `alignLayer` and
  `flipLayer` take the same path (`moveInEdit`, `transformWhole`). A drag of a layer that has
  pixels outside the canvas shows them live as they come in (Move › Live pixels): the moved
  pixels are lifted from the whole layer, and only its canvas part is lifted out of the
  layer. With no canvas memory left (the outline way) such a layer stays where it was until
  the release, so no whole-layer buffer is taken while memory is short. The Move tool's layer
  bounds include the outside. Acceptance (`tests/move-live.test.ts`): `a Move drag of a layer
with pixels outside the canvas shows them coming in`, `with no canvas memory left, a drag of
a layer with pixels outside the canvas moves the frame alone`.
- **Canvas size** never deletes: what the smaller canvas cuts off stays outside it, and the
  area a larger one adds shows what was outside. **Crop** keeps the pixels outside the frame
  unless its options' **Delete cropped pixels** is on (off by default), straightened or not:
  a straightened crop (an angle not 0) turns what it keeps outside with the layer, sampled
  bilinearly as the crop samples (`cropTurned`). The AI's `crop` op takes `deleteCropped`
  (default false). Both go through `src/size/reframe.ts` (`reframe`, `cropTurned`), as Fit
  canvas to content and Reveal All do.
- **Reveal All** (Image menu, under Fit canvas to content; menu mark `data-pe-reveal-all`):
  the canvas grows to the union of itself and every pixel layer's content (hidden layers
  included; masks, groups and adjustment layers do not count), as one undo step named as the
  row, the selection moved with the canvas. The canvas never grows past the editor's largest
  picture (Document: `MAX_SIDE` a side, `MAX_AREA`): the growth is shared between the two ends
  and the rest stays outside. Nothing outside: no step. The AI's
  `revealAll {}` (group `size`) runs the same code, so `gladoffice image apply` and MCP
  `image_apply` take it.
- **Rotate and flip the image** turn the outside with the layer. **Image size** scales it by
  the same factors and the same resampler as the canvas part (only what lands within the
  limit is resampled, together with the canvas part so the edge has its neighbours, its ends
  rounded as the canvas's: `Image size lines the outside up with the canvas part, its ends
rounded as the canvas’s`); **Rotate by angle** and a straightened crop turn a layer that has an
  outside as one picture, once, with the free transform's sampler (`placedWhole`), so outside
  pixels that turn onto the new canvas land on it. Smart Upscale drops the upscaled layer's
  outside (the model sees the canvas only; undo brings it back) and scales the other layers'
  as Image size does (`scaling`).
- **Layers:** Duplicate layer and Layer via copy (Ctrl/⌘+J, the AI's `layerViaCopy`) with no
  selection copy the outside. The AI's `image_read` gives each layer's box with its outside.
  Acceptance: `Rotate by angle brings outside pixels that turn into the grown canvas onto it`,
  `Layer via copy without a selection, Smart Upscale of another layer and image_read keep the
pixels outside the canvas`. Merge down merges the two outsides, the
  upper one drawn Normal at its opacity through its mask, the mask's own outside included
  (its blend mode acts on the canvas part only); undo brings both back. Acceptance: `merging
down hides what the upper layer’s mask hides outside the canvas`. A shape or text layer is drawn from its source over the
  canvas and as far past it as it reaches, within the limit, so a new one, an edit, a restyle
  or a move never leaves stale pixels outside; a text's place is measured on its whole
  lettering. Acceptance: `a shape past the canvas edge is redrawn outside it too`
  (`tests/shape-layers.test.ts`), `a text moved past the canvas edge is edited in place, its
outside redrawn` (`tests/text-edit.test.ts`). The command line's drawn text holds the canvas
  part only.
- **Export** flattens the canvas only. **PSD** writes each pixel layer with its whole
  rectangle (left and top may be negative, right and bottom past the canvas) and reads such a
  layer back with its pixels outside the canvas, up to the limit; a layered file scaled down
  as it opens (Document) keeps none. A layer mask with pixels outside the canvas is written
  with its whole rectangle and white as its default colour (where it keeps nothing the layer
  shows); one without is written at the canvas's size, its default colour white when the
  layer has pixels outside the canvas (so Photoshop shows them) and black otherwise, as
  before. A PSD mask whose rectangle
  reaches past the canvas is read back with those pixels outside it, up to the limit.
- The selection stays the canvas's size: it never reaches outside.

Acceptance (`tests/outside.test.ts`): `moving a layer off the canvas and back keeps its
pixels`, `a move past the edge is one undo step that undo and redo restore with the outside`,
`Reveal All grows the canvas to the union of the layer bounds`, `Reveal All with nothing
outside records no step`, `Fit canvas to content grows to content outside the canvas`,
`Canvas size keeps the pixels it cuts off`, `a crop keeps the pixels outside the frame unless
Delete cropped pixels`,
`Image size scales the outside with the picture`, `Rotate by angle turns the outside about the
canvas centre`, `a straightened crop keeps the pixels outside the frame unless Delete cropped
pixels`, `adjustments and filters change the pixels outside the canvas when nothing is
selected`, `merging down keeps both layers’ pixels outside the canvas`, `the Move tool’s nudges take a
layer past the edge and back, and Image › Reveal All shows it`, `rotating the image turns the
outside`, `a PSD round-trip keeps a layer’s pixels outside the canvas`, `a PSD round-trip
keeps a layer mask’s pixels outside the canvas`, `revealAll grows the
canvas as Image › Reveal All does`; E2E
(`e2e/web/image-editor-outside.spec.ts`): `moving a layer off the canvas and
Image › Reveal All brings it back`, `Crop with Delete cropped pixels off keeps the cut pixels
for Reveal All`.

## Paint tools (owner, 2026-11-11)

All keep to the selection, change the active layer, and are one undo step a stroke, click
or drag. The brush-like ones (blur, sharpen, dodge, burn, clone stamp, healing brushes)
share the brush's dabs, smoothing and pen pressure, and the `[` `]` size keys.

- **Paint bucket:** a click fills, with the foreground colour, the pixels within the
  **Tolerance** (0–100 %, 15) of the clicked colour, connected to it (**Contiguous**, on)
  or everywhere. Options also: Opacity, **All layers** (compare against the visible picture
  instead of the active layer), **Anti-alias** (on; Pixel art, below).
- **Gradient:** a drag from the start point to the end point draws the gradient over the
  layer (or the selection); a line shows the drag; Shift keeps it to multiples of 45°.
  Options: **Type** (Linear, Radial, Angle, Diamond), **Colours** (Foreground to background,
  Foreground to transparent), Reverse, Opacity.
- **Shapes** (shape layers since 2026-11-23; Layer model › Shape layers): each drag makes a
  new **shape layer** above the active one with the shape in the dragged box, antialiased;
  Shift keeps the box square (a line or arrow: to multiples of 45°). The selection is not
  used (as in Photoshop). Options: **Fill** (a checkbox and its colour, on, the foreground
  colour until a colour is picked here), **Stroke** (a checkbox and its colour, off; there
  is no dash) with **Width** (1–100 px); Rounded rectangle: Radius; Polygon: Sides (3–12);
  Star: Points (3–12), its inner corners at half the radius; Line and Arrow: Fill (the
  line's colour) and Width (the line's width, no Stroke), the arrow with a head at the end
  three widths long. The shape tools are no longer exceptions of the paint tools' rules
  above: they keep to no selection and change no layer's pixels.
- **Blur** and **Sharpen:** Size, Hardness, Strength (1–100 %). Each dab blurs the pixels
  under it (a 3 × 3 mean, mixed in by strength and the dab's falloff) or sharpens them
  (the difference from that mean added back, clamped).
- **Dodge** and **Burn:** Size, Hardness, **Range** (Shadows, Midtones, Highlights),
  **Exposure** (1–100 %). Dodge lightens and Burn darkens the pixels of that tonal range
  under the dab; Alt while painting uses the other one.

## Brush engine: tips, grain, dynamics, presets (owner decision, 2026-12-14; Alpha)

The brush grows in three batches, all in Alpha, so that the user and the agent can paint ink
wash (xieyi, gongbi, flying white, ink wash, splashed ink), oil, watercolour, dry media,
pencil, pens, marker and airbrush convincingly. Batch 1 gives the tip its shape (Tools ›
Brush tip and taper). Batch 2 adds bitmap tips, the papers, the pressure shapes, ink
depletion, seeded variation and the presets; it lands in two parts: 2b, the media, the
pure functions, the field table and the presets below (`src/brush/`, no UI and no ops yet),
and 2a, which wires them into the stroke (`src/stroke.ts`), Brush options UI and
`image_apply`. Batch 3 adds wetness, pickup, edge darkening and granulation. Physical
simulation (diffusion on xuan paper, blooms, impasto relief) stays out: textured deposition,
pressure dynamics and depletion give a convincing stylised version of each medium at a
fraction of the cost. The fields and their ranges are Brush options UI's table
(`BRUSH_FIELDS`, `src/brush/fields.ts`, in the ops' units: %, px, degrees); the functions
here take shares 0–1, converted where a stroke starts.

### Tip masks

A bitmap tip (a `tip.shape` beside round, flat and bristle) is a square grayscale mask, its
value the share of the dab's colour that reaches the paper (0–255). In the mask x runs along
the tip's long axis (the axis `tip.angle` turns, as for the flat tip) and y along its short
one; `sampleTip` reads it at the tip's own place (−1 to 1 each way, bilinear, 0 outside).
The bristle masks keep a hair's value the same down y, so a tip turned across the stroke
(angle 90°, Follow stroke) leaves continuous streaks along it. Each mask has its dab spacing
(`TIP_SPACING`, a share of the size): a hair's streak stays unbroken only with dabs close
together. The masks are our own, drawn by a deterministic generator
(`packages/image-editor/scripts/brush-media.ts`, `bun run --filter @gladoffice/image-editor
brush-media`, run under Node so the bytes match the test's) and written as lossless WebP by
the editor's own writer into `src/brush/media/` (128 px, the pencil 64 px, the splashes
256 px; about 40 KB in all, the papers about 290 KB, xuan 164 KB of it; no third-party picture, so no
ASSET-MODIFICATIONS record; `tools/check-binaries.mjs` lists the folder). They load on the
first use of a brush or paper that names them, never in the editor's first open
(`loadBrushMedia`, `src/brush/media.ts`). A small brush reads a large mask point by point;
a smaller copy serves a small dab (`tipFor`, Dynamics).

| Id              | Medium                         | Look                                                                                          |
| --------------- | ------------------------------ | --------------------------------------------------------------------------------------------- |
| `bristle-round` | ink brush (xieyi)              | a round bundle of hairs, its density uneven across the stroke                                 |
| `bristle-split` | flying white (feibai)          | the hairs in clumps with gaps between them, which open as the ink runs out: streaks, not dots |
| `bristle-flat`  | flat oil                       | a flat brush: a wide, short footprint of dense hairs                                          |
| `knife`         | palette knife                  | a wedge, thin at one end, hard edged, with scrape lines along the stroke                      |
| `chalk`         | chalk, soft pastel             | a rough block, its edges broken and its inside speckled                                       |
| `charcoal`      | charcoal                       | a softer, longer block with darker clumps                                                     |
| `pencil`        | graphite pencil                | a small hard round tip with a fine speckle                                                    |
| `splash-1…3`    | splashed ink (pomo)            | three seeded blobs with satellite drops; a stroke picks one per dab                           |
| `wash`          | ink wash (danran), watercolour | a soft round wash with an irregular edge                                                      |

### Paper grain

The paper is the picture's (`texture.paper`: `smooth`, the default, `xuan`, `watercolour`,
`pastel`, `canvas`; Brush options UI), each a tileable grayscale height map, 256 px (xuan 512 px, so its long fibres do not repeat
at a glance), in the
same folder and made by the same generator: a nearly flat hot-press paper, xuan paper's
cloudy pulp with long fibres, cold-press watercolour paper's rounded tooth, laid Ingres
pastel paper, a canvas weave. It is anchored to the canvas, not to the stroke: the grain under
a pixel depends only on the pixel's place, so strokes laid over each other catch the same
peaks (`sampleGrain`, wrapping and bilinear, `src/brush/grain.ts`). The brush says how much
it shows (`texture.grain`): a dab's coverage loses grain × (1 − the paper's height), never
below zero (`grainCoverage`), so at full grain the valleys stay empty.

### Dynamics

- **One stroke engine** (`Stroke`, `src/stroke.ts`, batch 1's): the stroke's points (`x`,
  `y`, a `pressure` 0–1, 1 when missing, and for Pressure from speed the `time` in ms) are
  kept as a way; dabs fall at even steps along its length (`march`), the pressure
  interpolated, each dab with its distance from the start and the direction of travel. The
  step depends on the dab (a share of its pressured size; a bitmap tip's `TIP_SPACING`). The
  same path drawn with more or fewer points gives the same dabs; a pen held still moves its
  pressure on; a stroke that never moves is one dab. The pointer and the ops feed the same
  `Stroke`, so a person's stroke and an agent's are the same pixels. Size = size ×
  `pressureCurve(sizeCurve, sizeMin, p)`: the default (Linear from 20 %) is the brush's
  radius rule before presets, so the default brush paints exactly as it did.
- **Per pixel**, in this order: the tip's coverage (`cover`: round, flat, bristle, or
  `sampleTip` of a bitmap tip's mask, its smaller copy for a small dab: `tipFor` halves the
  mask while it stays at least twice the dab's diameter, so a small brush does not alias),
  the ink (`inkDeposit`), the paper's grain (`grainCoverage` of `sampleGrain` at the pixel's
  centre), then `depositToward` with the dab's flow (× Pressure › Flow), then the opacity.
  Coverage is kept in 16 bits; at flow 100 % it is the old 8-bit maximum rule exactly.
- **Ink brush hairs** (`Bristles`, `src/brush/bristles.ts`; the `bristle-round`,
  `bristle-split` and `bristle-flat` tips): the mask is read in 16 tracks across the tip,
  each a hair bundle with its own ink amount (80–125 % of the stroke's), its own period of
  dryness noise and its own ragged start and end; the tracks wobble slightly along the
  stroke. A track paints solid while its ink lasts (a loaded brush floods the paper's tooth,
  so xieyi is rich black where loaded) and, once dry, opens gaps that start at random points
  and lengthen as the ink runs out: flying white breaks up organically instead of in
  parallel rails. A stroke's seed is its first point's (a person's), or the op's `seed`.
- **Pressure shapes** (`pressureCurve`, `src/brush/curve.ts`): `dynamics.sizeCurve` and
  `dynamics.flowCurve` are Off (1 whatever the pressure), Linear, Soft (1 − (1 − p)², most
  of the effect at a light touch) or Firm (p², only at a press), running from
  `dynamics.sizeMin` (`flowMin`) at no pressure to 100 % at full. Pressure from speed
  (`pressureFromSpeed`) reads a mouse's or a finger's speed as pressure, 1 standing still
  and 0 at 2 px/ms and over.

### Flow and ink

- **Flow** (`dabFlow`, `depositToward`, `src/brush/ink.ts`): each dab's coverage of a pixel
  (the tip, the ink and the paper already in it) is a ceiling; the pixel moves the dab's flow
  of the way up to it and never past it, so flow builds up over overlapping dabs while a
  bristle's gap stays a gap, and the stroke's opacity scales the result. At flow 100 % this
  is the most any dab gave, the brush's rule before flow. The flow is quoted for dabs a
  quarter of the size apart and shared out among closer dabs, 1 − (1 − flow)^(spacing / 0.25),
  so a bitmap tip's close dabs do not paint darker.
- **Ink** (`inkAt`, `inkDeposit`): a stroke starts with `ink.load` and spends it with the
  distance travelled (`ink.depletion`, Runs dry), measured in dab diameters so a big brush
  runs dry after the same number of its own widths as a small one: ink = load ×
  e^(−depletion × distance / (14 × size)). Below 75 % ink the brush is dry: the mask's weaker
  hairs stop reaching the paper first (a mask value under the dryness, 1 − ink / 0.75, leaves
  nothing, with a soft step of 15 % of the dryness above it), so the split-bristle mask opens
  into the long gaps of flying white, and the tone pales with the dryness (1 − 0.6 ×
  dryness: 70 % half dry). An empty brush lays nothing.
- **Pressure › Flow** scales the flow, not the coverage: a light touch lays less each dab,
  and overlapping dabs still build up to the full coverage.

### Variation

Every random choice is a hash of the stroke's `seed`, the dab's index and a channel, so a
stroke repeats exactly and a dab's jitter does not depend on the others (`jitter`,
`src/brush/random.ts`): `dynamics.scatter` moves the dab inside a disc of that share of the
size, `sizeJitter` scales its size down by up to that share, `angleJitter` turns the tip by
up to that many degrees either way, and a tip with variants (the splashes) picks one per dab
(`pickVariant`).

### Presets

`BRUSH_PRESETS` (`src/brush/presets.ts`) holds Brush options UI's 23 built-in presets in its
order and groups, each an id, an English name, a group and its values as the op's own JSON:
only the fields it changes, in the ops' units, the rest taking `BRUSH_FIELDS`' defaults
(`fieldValue`). Round names nothing, so it paints as the brush before presets. No preset
names the paper, which is the picture's. The presets that name `wet.*` fields paint with the
wet media (Wet media below). A contact sheet of every tip, paper and
preset with the long flying-white, xieyi, oil and chalk demos (`brush-media -- --sheet
<dir>`, painted by the editor's own `Stroke` through `strokeCoverage`) is how they are tuned.
An op without a preset paints as its tool starts (`TOOL_START`): the brush with Round, the
eraser with Round at hardness 100, the smudge with Soft round. On the command line, which
has no WebP decoder, the tips and papers are drawn by the generator
(`@gladoffice/image-editor/brush/draw-media`, the same pixels as the files).
The picture's paper (`PictureDoc.paper`) is saved in a PNG as a `tEXt` chunk "GladOffice
paper" beside the Info and in a PSD's XMP (`gladoffice:paper`), Smooth writing nothing; the
editor, the agent and the CLI read it back.

### Loading

The brush is the tool the editor opens with, but only the plain bar and the smoothing are in
its first open (Brush options UI › Budgets): the stroke engine (`Stroke`, `src/stroke.ts`) and
everything a stroke reads (the field table, bitmap tips, grain, ink, jitter, wet media) load
with the `long-actions` chunk while the opened editor is idle, and the WebP files of a tip or
paper when a brush first names them (a preset chosen, a field changed in Brush settings).
A press never paints wrong while they load: the stroke (`PressedStroke`,
`src/editor/pressed-stroke.ts`) keeps the pen's points until the engine and the media its
brush names (`strokeMediaIds`: the bitmap tip, and the picture's paper when its grain shows
or a wash granulates on it) have arrived, then paints them all at once, and the release waits
for that before the stroke becomes its undo step. A press made with everything loaded paints
at once, as before. A media file that cannot load (offline before it was cached) is said in
a notice and the stroke paints without it; an engine that cannot load paints nothing and
leaves no undo step. The values are those of the press (a copy), so a change during the wait
does not reach the stroke (Finger painting included). A second finger during the wait drops
the stroke as it does a painted one, and a dropped stroke settles at once, so the release and
the commands after it never wait for the network. Once released, the stroke takes no more
points (a hovering pen) and commits in its own input turn. While a stroke is held, another
pointer's press, moves and release are ignored (a palm beside the pen), except a second finger
beside a finger's stroke, which pinches. Every media file settles before the stroke is made, so
a paper that fails keeps the tip that loaded. Tests: `a press before the engine loads paints its points once it arrives`
and `a dropped press settles at once, before its media arrive`
(`tests/pressed-stroke.test.ts`), `a stroke waits for its bitmap tip and paper`, `a paper
that cannot load keeps the tip that did` and `a tip
that cannot load is said and the stroke paints without it` (`tests/brush-begin.test.ts`).

### Acceptance (test names)

`packages/image-editor/tests/brush-media.test.ts`: `the committed bitmap tips and papers are
what the generator draws`, `every bitmap tip and paper loads as grayscale on first use`,
`a failed fetch of a tip is tried again`, `the split-bristle mask changes across the stroke,
not along it`, `every paper tiles without a seam`. The loader's test stands in for the
browser's decoder; batch 2a's E2E paints with a bitmap tip in Chromium.

`packages/image-editor/tests/brush-engine.test.ts`: `dabs fall at even steps along the way
whatever the point density`, `a point's pressure scales the size from the smallest size up`,
`a bitmap tip is empty outside its square`, `a single point is one dab`, `the pressure
shapes map pressure from the least value up`, `the same seed and dab index give the same
jitter`, `the same seed paints the same scattered stroke, another seed another`, `ink runs
out after the same number of diameters at any size`, `a dry brush opens gaps where the mask
is weak first`, `flow builds up to the dab's coverage and never past it`, `a low flow stroke
builds up where it crosses itself, never past the opacity`, `grain belongs to the canvas:
overlapping strokes sample the same value`, `grain empties the valleys at full amount`,
`every preset names only known fields within their ranges`, `every preset paints a stroke
that differs from Round`, `a flying-white stroke breaks up along its length as the ink runs
out`. `tests/brush-paper.test.ts`: `a PNG keeps the paper beside its Info and reads it
back`, `a PSD keeps the paper in its XMP and reads it back`.

### Wet media (owner decision, 2026-12-14; Alpha, batch 3)

Two ways of laying paint that a plain brush cannot fake with opacity: wet colour that the
brush picks up and drags (oil wet-on-wet, gouache) and a transparent wash whose pigment
gathers at its edges and in the paper's grain (watercolour). Both are pure functions over
the layer's RGBA bytes (`src/brush/wet.ts`; no DOM), called once per dab by the dab engine
(`Stroke`, `src/stroke.ts`) with the dab's centre and radius, so they take the tip, taper,
spacing and pressure of batches 1 and 2 unchanged; a dab's shape comes in as a coverage
function of the offset from its centre (round with the brush's hardness by default). Both
keep to the selection and report each box they are about to change first (the undo tiles).

- **Colour pickup** (`WetMix`; options `pickup` and `wetness`, 0–1): the brush holds a
  reservoir of paint the size of its tip, a colour per tip pixel, filled with the brush's
  colour. Each dab lays the reservoir down (by the dab's coverage × opacity, each dab over
  the last); then, over the way the brush moved since the last dab, every reservoir pixel
  the tip covers moves towards the layer's colour under it at the rate `pickup` (the share
  of the reservoir's colour that is the layer's after one brush diameter of way, were there
  no thinning), and every reservoir pixel moves back towards the brush's colour at the rate
  `wetness` (the share of picked-up colour still in the brush after one diameter; 0: gone
  almost at once, 1: never). The two rates are solved together and exactly over each step
  (towards their balance `(pickup rate × layer + thinning rate × paint) / (sum)`), so the
  dab spacing changes neither how far colour is carried nor the mix it settles at. The rate
  is the same in every reservoir pixel the tip covers (one that fell off with the tip's
  softness would leave the reservoir's rim the brush's colour, an arc at every dab). Its
  dabs are an eighth of the size apart, as the smudge's.
  - It takes up the layer as it was before the stroke (the undo tiles' copy,
    `TileEdit.originalRow`), never the paint this stroke has just laid: otherwise denser
    dabs would cover the canvas with the brush's own paint before it could be picked up. So
    a stroke picks up earlier strokes' wet paint but not its own where it crosses itself.
  - It takes up only selected pixels (each sample weighted by the selection, the rate by the
    selected share), so colour from outside the selection never gets in.
  - The reservoir moves with the tip and is read where each pixel sits under it, so a drag
    carries the colour of the places behind the brush forwards: the smudge's carried colour
    (Tools › Smudge, the same sampling), with the brush's own paint added. Colours mix
    premultiplied by their alpha, so picking up transparent pixels thins the paint without
    darkening it. With `pickup` 0 the brush lays its own colour.
- **Watercolour wash** (`Wash`; options `edgeDarkening` 0–1 and `granulation` 0–1, an
  optional paper `grain`): a stroke is one wash. Each dab raises the stroke's coverage map
  (the most any dab gave a pixel, as the plain brush), and the layer shows the original
  pixels with the wash over them, so overlapping dabs never build up. The wash darkens what
  is under it as transparent paint does: multiply over painted pixels, normal into
  transparent ones (the W3C compositing formula), at coverage × opacity × the pigment
  density (at most 1). Opacity caps what overlapping dabs give; the pigment density (dark
  edges, the grain's valleys) can take a pixel past it, as pooled pigment does.
  - Edge darkening is computed once, on the whole stroke's footprint, when the stroke ends
    (as the paint dries): the mean coverage within a square of radius 30 % of the brush size
    (at least 1 px; cut to the canvas, so a wash running off the canvas does not darken along
    its edge) is subtracted from the coverage, and the pigment density becomes
    `1 + 2 × edgeDarkening × max(0, coverage − mean) / coverage` (relative to the pixel's
    coverage, so a wash laid at a low flow dries to as dark a rim for its depth), so the density rises towards the
    footprint's border and is 1 in its inside (and in a soft rim, whose coverage is below
    its mean: only darkening, never lightening). Never per dab: darkening each dab's outline
    leaves rings along the stroke. While the stroke is painted it shows the plain wash.
  - Granulation: pigment settles in the paper's valleys. The grain is the picture's paper,
    a tiled grey picture anchored to the canvas (255 a peak; batch 2's papers), and the density is
    multiplied by `1 + 0.3 × granulation × (1 − 2 × grain)`, which keeps the mean density on an
    even grain (at the full range the cold-press paper's cells read as a sponge). Without a grain there is no granulation. Applied from the first dab on.
  - The finish works in bands of 64 rows, each over the columns its rows were painted in
    grown by the radius (a summed-area table per band), so a long zigzag stroke costs about
    its footprint, not its whole bounding box.
- **Performance** (the dab engine runs on the main thread, as the smudge, so the brush
  follows the pointer): a dab costs the dab's box and, for the pickup, the reservoir pixels
  the tip covers, the layer before the stroke read a row at a time; the wash's finish costs
  one pass over its bands and one look per painted pixel, once. No Worker, OffscreenCanvas
  or WebAssembly is needed at these costs: they are those of the plain Brush, which already
  paints on the main thread. Measured on the development machine (2026-12-14, a 2000 px
  canvas, through a real `TileEdit`): a 60 px brush zigzagging across the canvas twice,
  about 520 dabs, 0.6–2 ms a pickup dab and 0.2–0.6 ms a wash dab, against 1.1–1.8 ms for
  the plain Brush's; the wash's finish 40–200 ms once at the end, a third to a half of the
  plain stroke's whole time; a 300 px pickup dab 11–30 ms, against 29–47 ms for the plain
  Brush's (its dabs are 37 px apart, so a fast stroke lays a few dozen a second). The test
  (`tests/brush-wet.test.ts`, `a 500-dab stroke on a 2000 px canvas stays within the
per-dab budget`) holds each to a multiple of the plain Brush's time on the same path in
  the same run, so a loaded machine slows both alike.
- **Fields** (Brush options UI, its table: the Wet section of Brush settings, Brush only):
  `wet.wetness`, `wet.pickup`, `wet.edgeDarkening` and `wet.granulation`, 0–100 % each,
  default 0 (the engine takes them as 0–1). There is no medium switch: a stroke is a wash
  when `edgeDarkening` or `granulation` is above 0 (its pickup and wetness are then unused),
  otherwise a colour pickup when `pickup` is above 0, otherwise the plain brush. The grain
  is the picture's paper (Brush options UI, `texture.paper`; Smooth has no grain, so it
  does not granulate), not a field of the wet group. Flow (batch 2): the pickup lays
  coverage × flow × opacity a dab (wet paint is moved, never stacked to a cap); the wash
  takes coverage × flow into its coverage map, so overlapping dabs never pass Opacity.
- **Presets** (batch 3's rows of `src/brush/presets.ts`, Brush options UI): Round wash
  (the wash tip at flow 45 %, edge darkening 60 %, granulation 40 %), Flat wash (the same
  with a flat tip), Granulating wash (granulation 90 %, edge darkening 30 %), Wet on wet
  (pickup 40 %, wetness 80 %, soft round: oil or gouache worked wet into wet), Gouache (a flat
  tip, pickup 20 %, wetness 40 %); Flat oil and Bristle oil take pickup 35 %, wetness 70 %,
  Palette knife pickup 50 %, Ink wash pickup 10 %.
- **Wiring**: `Stroke` (`src/stroke.ts`) makes one `WetMix` or `Wash` per stroke of the
  Brush (never the eraser or smudge) and hands it each dab: the dab's centre and a radius
  whose square holds the turned tip, with the stroke's own coverage as the `cover` function
  (the tip or bitmap tip at the dab's size and angle, the ink left, the paper's grain under
  `texture.grain`, times the flow; for a wash, twice the tip's coverage up to 1 and no
  `texture.grain`: the wash floods the tip's shape flat inside its half-strength outline,
  so the drying edge darkens the rim and not every fleck of a mottled mask or the paper's
  tooth, and its paper shows by granulation), the TileEdit's `touch` and `originalRow`, the selection,
  and the picture's paper as `grain` (none on Smooth; the previews, `src/brush/preview.ts`,
  make their stroke's look the same way from the picture's paper, so a wash previews as it
  paints); a bristle bitmap tip's hairs are not
  used by a wet stroke (its mask is). The reservoir holds a turned tip's corners (√2 of the
  size). The wash's `finish` runs once when the stroke ends. Wet strokes lay their dabs an
  eighth of the size apart, or a bitmap tip's own spacing where that is closer (further apart,
  a hair mask's streaks show each dab as a rung); a mix dab lays its paint for the way since
  the last dab, the full share every quarter of the radius (`1 − (1 − s)^(step / (r/4))`), so a
  bitmap tip's close dabs do not each repaint the band and tick it. When its step is over
  half a pixel it lays that share from two places spread evenly along the step (each half
  the share, its coverage and reservoir read at that place, the last place the dab itself and the paper's grain read under the pixel; four places measured no
  smoother at twice the cost): a part of the tip
  only a few dabs wide, such as the palette knife's thin edge, is otherwise under two dabs
  at one pixel and three at the next, and shows as a faint periodic tick along the stroke
  at 400 %. Along a segment of the
  way the direction of a following tip turns from the last segment's to this one's. The `brush` op, the CLI and MCP take the fields
  through `src/brush/fields.ts` (One core, thin shells); the demo harness
  (`bench/brush-wet-demo.ts`) writes PNGs of each medium beside the plain opacity brush.
- Wiring tests (`tests/brush-wet-stroke.test.ts`): `a watercolour stroke darkens its edge
when it ends`, `an oil stroke drags the colour it crosses`, `a wet stroke keeps to the
selection and is one undo step`, `a wash on Smooth paper does not granulate`, `the palette
knife's thin edge shows no periodic tick along a straight stroke`, `a wash's preview paints
as its stroke, on Smooth paper and on a grained one`; E2E
  (`e2e/web/image-editor-brush-options.spec.ts`): `a watercolour stroke darkens its edge`,
  `an oil drag picks up colour`.
- Acceptance (`tests/brush-wet.test.ts`): `with no pickup the brush lays its own colour`,
  `a pickup dab paints round its own centre, however far its step`, `a pickup dab's places along its step read the paper under the pixel, not under the tip`,
  `a drag carries colour from where the brush has been`, `a plain opacity brush carries no
colour`, `wetter paint carries picked colour further`, `the dab spacing does not change
the balance of picked and brush colour`, `pickup takes up only selected pixels`, `the dab
spacing does not change the pickup`, `picking up transparent pixels thins the paint
without darkening it`, `pickup keeps to the selection`, `TileEdit.originalRow reads a row
across touched and untouched tiles as it was`, `a wash does not build up where its dabs overlap`,
  `edge darkening darkens the footprint's border, not its inside`, `edge darkening along a
stroke leaves no rings`, `the wash shows plain until the stroke ends`, `granulation
darkens the grain's valleys and keeps the mean`, `a wash multiplies over the colour
under it`, `a wash keeps to the selection`, `edge darkening or granulation makes a wash,
else pickup a mix, else the plain brush`, `a 500-dab stroke on a 2000 px canvas stays
within the per-dab budget`.

## Retouch tools (owner, 2026-11-11)

- **Clone stamp:** Alt-click sets the source point (a cross marks it); painting copies the
  pixels at the same offset from the source. Options: Size, Opacity, Hardness, **Aligned**
  (on: the offset stays for the next strokes; off: every stroke starts again at the source
  point), **Sample** (Current layer, All layers). The stroke reads the picture as it was
  when the stroke began, so it never copies its own paint. Painting without a source
  shows "Alt-click to set the source". One undo step a stroke.
- **Healing brush:** the same Alt-click and stroke; while painting the copied pixels show
  as they are; on release the painted area keeps the source's texture and is blended into
  its surroundings as Patch does (the membrane of `src/clone.ts`). Options: Size,
  Hardness, Aligned, Sample. One undo step.
- **Icons** (owner, 2026-11-23): the healing group never uses stars or sparkles, which mean
  AI in this editor (the AI fill option, Select subject): Spot healing brush is a bandage
  with a dashed spot beside it, Healing brush a bandage, Patch a patch of cloth with its
  stitching, Content-aware fill a dashed frame filled with a pattern. The four are our own
  drawings in the lucide style (`src/tools/heal-icons.ts`). Acceptance
  (`tests/heal-icons.test.ts`): `no tool of the healing group uses the AI sparkle icons`,
  `the four healing tools have four different icons`.
- **Spot healing brush:** painting marks an area (shown as a tint); on release it is
  filled from the pixels round it by the content-aware fill (the patch worker), searching
  only the area near the stroke, with the fill's "Filling… 40%" notice and Cancel. Options:
  Size, Smart (Content-aware fill, AI mode). One undo step.

## Brush options UI (owner request, 2026-12-14; Alpha)

How the brush engine's options (Tools › Brush tip and taper; the media brushes and the wet
brushes that follow it) are shown, so that a person paints well with the presets alone and
finds every other option in one place. It covers Brush, Eraser and Smudge; the brush-like
tools (blur, sharpen, dodge, burn, clone stamp, healing brushes) keep their bars as they are.
The three batches add to it in order: batch 1 (tip and taper) the Brush settings panel with
its Tip and Shape & taper sections, batch 2 (media) the preset picker, Flow, the Dynamics,
Texture & paper and Ink sections and My brushes, batch 3 (wet) the Wet section and the wet
presets. A section or field appears only once its batch has landed (no empty sections). This
section replaces the options-bar sentence of Brush tip and taper: Tip, Roundness, Angle,
Follow stroke and the tapers live in Brush settings, not on the bar.

**Principles.** Presets first: choosing a preset is the normal way to change brushes. The bar
holds what changes stroke by stroke; everything else is in one Brush settings panel, in
sections that open on demand. Every field of the panel is a field of the `brush`, `eraser` and
`smudge` ops, under the same name in words, so what a person sees is what the agent sends.

### The options bar

- **Brush:** Preset · Size · Opacity · Flow · Smoothing · Brush settings. **Eraser:** the
  same. **Smudge:** Preset · Size · Strength · Smoothing · Brush settings. Hardness leaves the
  bar for Brush settings › Tip (it means nothing for a bitmap tip; Shift+`[` `]` still
  change it). Until batch 2 lands, Hardness stays on the bar where Flow will be.
- **Preset** (`data-pe-brush-preset`): a button showing the preset's stroke thumbnail
  (48 × 20 px, drawn by the engine) and its name, cut with an ellipsis after 16 characters;
  under 640 px the thumbnail only, the name in its tooltip and accessible name. A
  **modified** preset (below) shows a dot after the name and its accessible name ends with
  ", modified". A press opens the preset picker.
- **Size, Opacity, Flow, Smoothing, Strength** are slider fields (Options bar) with their
  unit inside the box. **Flow** (batch 2; `flow` 1–100 %, default 100): how much paint each
  dab lays; overlapping dabs build up to the stroke's **Opacity**, which a stroke never
  passes however often it crosses itself. The tooltips say this in one sentence each.
- **Brush settings** (`data-pe-brush-settings`, a sliders icon, `aria-expanded`,
  `aria-controls`): opens and closes the Brush settings panel. It stays at the bar's end
  edge with its own space while the fields scroll sideways on a phone.

### The preset picker

- A popover under the Preset button (desktop) or a bottom sheet (under 640 px), with the
  menu surface (shell.md, Menus). It lists the presets in groups under headings, in this
  order: **My brushes** (when there are any, below), **Basic**, **Ink**, **Oil**,
  **Watercolour**, **Dry media**, **Pens**. Each row is a stroke preview (an S-curve drawn by
  the engine at the row's width, 48 px high, a pen's pressure rising and falling along it, in
  black or the preset's own colour on white paper: document content, the same in both
  themes) with the preset's name under it. Desktop: two columns, 520 px wide, at most the
  window's height less 16 px, scrolling inside; phone: one column, rows 64 px, the headings
  sticky.
- Rows are drawn when they scroll into view (`@gladoffice/ui/in-view`), so opening the
  picker never waits for 25 previews; a row shows its name at once.
- Keyboard: a `listbox` of `option` rows in `group`s named by their headings, the arrow keys
  move in the grid (`@gladoffice/ui` `ListboxGrid`), Home and End, typing a name's first
  letters moves to it, Enter or a click chooses and closes, Escape closes with the focus
  back on the Preset button. `,` and `.` on the canvas choose the previous and next preset in
  this order without opening the picker (Photoshop's keys). A right-click on the canvas with
  Brush, Eraser or Smudge opens the same picker at the pointer (its top-left corner there,
  kept inside the window; a bottom sheet on a phone), with the current preset focused and the
  same keys; Escape or a choice closes it with the focus back on the canvas. The right-click
  that ends or starts an Alt+right-drag (Keys and pointer) does not open it.
- **Choosing a preset** sets every field of the panel to the preset's values (a field the
  preset does not name takes its default). **Size and Opacity are the person's:** each preset
  remembers the Size and Opacity last used with it in the session and starts at its own
  defaults, so a pencil comes back small and a wash comes back large. Choosing a preset is
  not an undo step (tool options never are).
- **The built-in presets** (batch 2, wet ones batch 3), each an id, an English name and
  values in one table (`src/brush/presets.ts`): Basic: Round (`round`, the brush's values
  before presets: hardness 70, so the default brush paints as before), Soft round, Airbrush;
  Ink (Chinese ink painting): Xieyi brush (freehand), Gongbi line (fine outline), Flying white
  (dry brush), Ink wash (light wash), Splashed ink; Oil: Flat oil, Bristle oil, Palette knife; Watercolour: Round wash, Flat wash,
  Wet on wet, Granulating wash, Gouache (batch 3); Dry media: Graphite pencil (not "Pencil", which is the pixel tool),
  Charcoal, Chalk, Soft pastel; Pens: Ink pen, Calligraphy pen, Marker. The names are UI
  strings (late dictionary), translated as every string is.
- Each of Brush, Eraser and Smudge has its own current preset and its own changes to it for
  the session (Eraser starts at Round with hardness 100, Smudge at Soft round), so painting
  with Flying white and switching to the eraser does not erase in streaks.

### Brush settings

- **Where:** on a desktop (640 px and wider) a floating panel, 320 px wide, at the top
  inline-end corner of the canvas area (never over the Layers column), at most the canvas
  area's height, scrolling inside. It is not modal (`role="dialog"`, `aria-modal="false"`,
  named Brush settings): painting on the canvas leaves it open, so a change can be tried at
  once. Under 640 px it is a bottom sheet over the canvas, at most 70 % of the height, the
  canvas usable above it; it closes the Layers sheet when it opens and the other way round.
  It closes with its ×, the Brush settings button again, Escape while the focus is in it
  (the focus back on the button), F5 or a tool without a brush; it opens again as it was left.
- **Head:** the preset's name as a button (it opens the preset picker), **Modified** while
  any field differs from the preset (Size and Opacity never count), **Reset** (enabled only
  then: back to the preset's values, Size and Opacity kept), and **Save as my brush…**
  (below).
- **Live preview** under the head, sticky at the top while the sections scroll: the same
  S-curve as the picker's rows, 288 × 72 px on white paper, with the current foreground
  colour (black for the eraser's preview, over a mid grey) and the picture's paper (below),
  drawn again on the next animation frame after a change (a wet brush at most every 100 ms).
  `role="img"`, its name "Stroke preview".
- **Sections** in this order, each a heading with a disclosure button (`aria-expanded`,
  `aria-controls`); Tip opens by default, the others start closed, and each keeps its open
  or closed state for the session. A section whose fields the current tool does not use is
  not shown (Smudge: no Texture & paper, Ink or Wet; Eraser: no Ink or Wet).

| Section         | Label (UI)             | Op field                      | Range, unit, default                      | Control                          |
| --------------- | ---------------------- | ----------------------------- | ----------------------------------------- | -------------------------------- |
| bar             | Preset                 | `preset`                      | a built-in id                             | preset picker                    |
| bar             | Size                   | `size`                        | 1–300 px                                  | slider field                     |
| bar             | Opacity                | `opacity`                     | 1–100 %, 100                              | slider field                     |
| bar             | Flow                   | `flow`                        | 1–100 %, 100                              | slider field                     |
| bar (Smudge)    | Strength               | `strength`                    | 1–100 %, 60                               | slider field                     |
| Tip             | Tip                    | `tip.shape`                   | round, flat, bristle; batch 2 bitmap tips | tile grid (`radiogroup`)         |
| Tip             | Hardness               | `hardness`                    | 0–100 %, 70; round and flat tips only     | slider field                     |
| Shape & taper   | Roundness              | `tip.roundness`               | 1–100 %, 100                              | slider field                     |
| Shape & taper   | Angle                  | `tip.angle`                   | −180–180 °, 0                             | number field and dial            |
| Shape & taper   | Follow stroke          | `tip.angleFollowsStroke`      | off                                       | checkbox                         |
| Shape & taper   | Taper start, Taper end | `dynamics.taperStart`, `…End` | 0–1,000 px, 0                             | number fields                    |
| Dynamics        | Pressure › Size        | `dynamics.sizeCurve`          | off, linear, soft, firm; linear           | four named shapes (`radiogroup`) |
| Dynamics        | Smallest size          | `dynamics.sizeMin`            | 0–100 %, 20                               | slider field                     |
| Dynamics        | Pressure › Flow        | `dynamics.flowCurve`          | off, linear, soft, firm; off              | four named shapes                |
| Dynamics        | Least flow             | `dynamics.flowMin`            | 0–100 %, 0                                | slider field                     |
| Dynamics        | Scatter                | `dynamics.scatter`            | 0–100 % of the size, 0                    | slider field                     |
| Dynamics        | Size jitter            | `dynamics.sizeJitter`         | 0–100 %, 0                                | slider field                     |
| Dynamics        | Angle jitter           | `dynamics.angleJitter`        | 0–180 °, 0                                | slider field                     |
| Texture & paper | Paper                  | `texture.paper`               | smooth, xuan, watercolour, pastel, canvas | tile grid; the picture's (below) |
| Texture & paper | Grain                  | `texture.grain`               | 0–100 %, 0                                | slider field                     |
| Ink             | Ink load               | `ink.load`                    | 1–100 %, 100                              | slider field                     |
| Ink             | Runs dry               | `ink.depletion`               | 0–100 %, 0                                | slider field                     |
| Wet             | Wetness                | `wet.wetness`                 | 0–100 %, 0                                | slider field                     |
| Wet             | Pickup                 | `wet.pickup`                  | 0–100 %, 0                                | slider field                     |
| Wet             | Edge darkening         | `wet.edgeDarkening`           | 0–100 %, 0                                | slider field                     |
| Wet             | Granulation            | `wet.granulation`             | 0–100 %, 0                                | slider field                     |

- **One table:** the rows above are one list in code (`src/brush/fields.ts`: path, label
  key, section, tools, range, unit, default, control); the panel, the ops' validation and
  ranges, the presets' check and the agent guide's field list are all made from it, so a
  label and its op field cannot drift. The batches' own specs name the final field paths;
  when one differs from this table, the table changes in the same commit. Two op fields have
  no control: `seed` (a person's strokes take theirs from the stroke's first point, as the
  bristles do) and the pressure in `points` (a person's comes from the pen).
- **Tip tiles:** 56 × 40 px tiles (64 × 48 on a touch screen), each the tip's own dab drawn
  by the engine, its name in the tooltip and accessible name; arrows move and choose, as a
  radio group. Hardness is disabled for a bitmap tip, its tooltip saying why.
- **Angle dial** (`data-pe-angle-dial`): a 28 px circle (44 px on a touch screen) beside the
  Angle number field, drawing the tip's outline at its Angle and Roundness (so one look shows
  both); dragging round it sets the angle, Shift snaps to 15°. It is a `slider` with
  `aria-valuetext` such as "30°": arrows step 1°, Shift+arrows 15°, Home 0°. With Follow
  stroke on, the dial shows an arrow for the stroke's direction and the angle reads as the
  turn from it.
- **Pressure curves are named shapes, not a curve editor:** Off (pressure changes nothing),
  Linear, Soft (light pressure already gives most of the effect) and Firm (it takes a firm
  press), each a 28 px button drawing its curve, its name in the tooltip; with Smallest size
  (Least flow) the curve runs from that share to 100 %. A curve editor is Beta at the
  earliest, if presets cannot do without one.
- **Without a pen** (an editor setting in Dynamics, not a brush field and not part of a
  preset; `localStorage['gladoffice.image.pressureFromSpeed']`): the checkbox **Mouse and
  finger: pressure from speed**, off by default, so a mouse paints at full pressure as
  today (predictable; the tapers and Runs dry shape a mouse stroke already). On, a fast
  movement reads as light pressure. While no pen has touched the canvas in the session, one
  line under the curves says "Pressure needs a pen, or Pressure from speed".
- **Paper is the picture's, Grain is the brush's.** Real paper is under every stroke, its
  tooth lines up from stroke to stroke and from brush to brush, and an agent painting a
  landscape must not send it a hundred times; so the paper type is one setting of the open
  picture (default Smooth, canvas-anchored), shown in this
  section as "Paper (this picture)", and each brush says how much it shows through with
  Grain. The paper does not draw itself on the picture: it changes only where paint lands.
  Choosing a preset never changes the paper (owner decision, 2026-12-14). Changing the paper
  (here or by an AI stroke that names one) is an undo step, so the picture needs saving and a
  rejected AI batch leaves the paper as it was. The paper is saved
  with the picture where the format has room for it, PNG (beside the picture's Info) and PSD,
  and read back on opening, so a picture painted on xuan paper goes on on xuan paper; any
  other format opens on Smooth (owner decision, 2026-12-14). The ops take `texture.paper`
  too, defaulting to the picture's paper (as saved in the file, in the app and the CLI), so an
  outside agent's stroke can name it.
- **Ink:** the brush starts every stroke with its Ink load and, with Runs dry above 0, lays
  less as the stroke goes on (by distance), so a long Flying white stroke breaks up at its end.
- **Save as my brush…** (batch 2): asks for a name (an inline field in the head, Enter saves,
  Escape cancels) and saves the current values as a brush in **My brushes**, the first group
  of the picker (`localStorage['gladoffice.image.brushes']`, at most 50; each the op's own
  JSON of brush fields with a version, so it can be read back as an op). A My brushes row
  has a Delete button (shown on hover and focus, always on a touch screen), with the app's
  undo toast. No rename, import or export in Alpha. Ops name built-in presets only (an
  outside agent cannot see a browser's own brushes).

### Keys and pointer

| Keys                                                      | Action                                                                                                                                          |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `[` `]`; Shift+`[` `]`                                    | size down, up; hardness down, up (as before)                                                                                                    |
| 1 … 9, 0; Shift+1 … 9, Shift+0                            | opacity 10 % … 100 %; flow 10 % … 100 % (Photoshop's; Shift with a digit is read by key code, since Shift turns it into a sign on most layouts) |
| `,` `.`                                                   | previous, next preset                                                                                                                           |
| F5                                                        | Brush settings, open or close (Photoshop's; a page may take F5 from the browser)                                                                |
| Alt+right-drag (Windows, Linux); Ctrl+Option+drag (macOS) | sideways: size; up and down: hardness, with the brush outline and its number shown (Photoshop's; Alt alone keeps picking the colour)            |

The new keys join `src/keys.ts`, so they show in the Keyboard shortcuts list and its test
holds (the drag as words, "Brush size and hardness: Alt+right-drag", "Ctrl+Option+drag" on
macOS). **The drag:** with Brush, Eraser or Smudge, Alt with the right button, or Ctrl+Alt with
the primary one (Ctrl+Option on macOS, where Ctrl turns a click into a right-click), pressed on the canvas does not paint; while it is held, moving
right grows the size by 2 px a screen px over the zoom (the ring's edge follows the pointer
sideways, 1–300), left shrinks it, up hardens by 1 % every 2 screen px and down softens it
(0–100 %). The brush outline stays at the press place instead of following the pointer: a
ring of the size with a second ring at the hardness (where the full strength ends), and the
size and hardness written beside it, drawn on the canvas's overlay in the outline's black
and white. The drag is its pointer's alone: another pointer neither changes nor ends it. Releasing keeps the values (tool options: not an undo step); its code loads with
the brush cursor (`src/editor/brush-cursor.ts`, just after the first open). Every control of the bar and the panel is reached with Tab in reading order, has a
visible label or an accessible name from its label, is 28 px high on a desktop (24 px for
sliders) and 44 px on a touch screen, and shows a pointer cursor; colours come from the
theme tokens except the previews' paper and paint (document content); nothing is a native
select (the shared `Select`, the tile grids and the shape buttons are our own), and the
artboard's `Segmented` moves to `@gladoffice/ui` if the curve buttons need it (Search before
you write a helper).

### Pen, finger and mouse

- A pen's pressure drives the curves; its tilt is not used in Alpha.
- **Touch while a pen is used:** once a pen has pressed on the canvas in the session, one
  finger on the canvas pans and two pinch instead of painting, with any tool (palm
  rejection, as Procreate and Photoshop on iPad do); without a pen, a finger paints as
  today. **Palms:** while a pen is on the canvas, and for 500 ms after it lifts, a touch that
  comes down on the canvas is a palm: it is ignored until it lifts (no pan, no paint, no
  end to the pen's stroke). A pen that comes down while fingers are panning or pinching ends
  that gesture, and those fingers are palms from then on, so a palm resting before the pen
  never moves the picture under it. A finger's pan follows that finger alone (a pen hovering
  beside it does not move it), and once a pen has been used a finger's long press opens no
  preset picker.
- The previews always show a pen's rising and falling pressure: they show what the brush
  can do.

### AI and CLI

The `brush`, `eraser` and `smudge` ops take `preset` (a built-in id, applied first) and any
field of the table as an override, plus `seed` and `points` with an optional pressure
(`[x, y, p]`). `guide("image", "paint")` lists the presets with their values and the fields
with their labels, ranges and defaults, made from the same two tables, so the agent and the
panel describe one brush in the same words. A new field reaches the CLI and MCP in the same
change (One core, thin shells).

### Budgets

The editor's first open carries only the bar's Size, Opacity, Flow, Smoothing and Strength
with their defaults (`src/brush/start.ts`, which the field table takes them from), the
smoothing (`src/paint.ts`) and the press that waits for the engine
(`src/editor/pressed-stroke.ts`; Brush engine › Loading). The stroke engine (`src/stroke.ts`
with the bitmap tips, grain, ink, jitter and wet media), the field table
(`src/brush/fields.ts`), the presets, the Preset button (an empty slot of its width until
then), the picker, the panel, its dial and the previews join the `long-actions` chunk the
opened editor fetches while idle (apps/web/config/shared-helpers.ts, `imageOnUse`).

### Acceptance (test names)

Unit (`tests/brush-options.test.ts`): `the bar shows Preset, Size, Opacity, Flow, Smoothing
and Brush settings for the brush`, `the smudge bar shows Strength instead of Opacity and
Flow`, `brush, eraser and smudge keep their own presets`, `every Brush settings field names
its op field and both take the same range`, `a section appears only when the tool uses it,
and Hardness is disabled for a bitmap tip`, `the angle dial steps 1° with the arrows and 15°
with Shift`, `the paper is the picture's and every brush stroke uses it`, `Shift with a
number sets the flow`; (`tests/brush-presets.test.ts`) `the default preset paints as the
brush did before presets`, `choosing a preset sets every field and keeps the Size and
Opacity last used with it`, `a changed field marks the preset modified and Reset brings back
its values but not Size and Opacity`, `Size and Opacity never mark a preset modified`, `the
comma and period keys step through the presets`, `Save as my brush adds a My brushes row that
paints the same and can be deleted`, `My brushes holds at most 50, and a damaged store reads
as none`, `with Pressure from speed off a mouse paints at full pressure`, `a fast mouse
stroke is thinner with Pressure from speed on`; (`tests/brush-engine.test.ts`) `a point's
pressure scales the size from the smallest size up`, `every preset names only known fields
within their ranges`, `every preset paints a stroke that differs from Round`; agent
(`tests/agent-strokes.test.ts`) `a brush op with a preset paints as the tool with that preset
chosen`, `the guide lists every preset and every field with its UI label`;
(`tests/brush-pointer.test.ts`) `Alt and a right-drag change the size sideways and the
hardness up and down`, `Ctrl+Alt and a drag do it too (Ctrl+Option on macOS)`, `after a pen has pressed, a
finger pans instead of painting`, `a touch while the pen is down or within 500 ms of its lift
is ignored`, `a pen ends a finger's pan and that finger stays ignored`, `a right-click opens
the preset picker at the pointer, and not after an Alt+right-drag`.
E2E (`e2e/web/image-editor-brush-options.spec.ts`, Chromium; then the other engines once):
`the preset picker opens from the bar, moves with the arrow keys and chooses with Enter`,
`Brush settings stays open while painting and Escape closes it back to its button`, `a
changed setting shows Modified and Reset clears it`, `a pen stroke with rising pressure is
thinner where the pressure is light`, `a saved brush is in My brushes after a reload and can
be deleted`, `a picture painted on xuan paper opens on xuan paper from its PNG`, `on a phone
the Brush settings button stays in view and the panel is a bottom sheet`, `a right-click on the canvas opens the preset picker at the pointer, with its keys`, `Alt and a right-drag change the size sideways and the hardness up and down`.

## Pixel art (owner decision, 2026-12-04; Alpha)

Pixel art is drawn one pixel at a time, with exact colours, and must never be smoothed. The
display draws every pixel square above 100 % for every picture (Document, Zoom and pan); the
rest is a per-picture **Pixel art mode**.

- **Where it is kept** (decided here, 2026-12-04): the mode is the open picture's own setting,
  `PictureDoc.pixelArt`, for the session. No format the editor saves (PNG, JPEG, WebP, AVIF,
  TIFF, PSD, GIF) has a place for an editor setting, and the editor keeps no picture settings
  beside its files, so it is not written into the file; a picture opened again is judged again
  (below). Turning it on or off is not an edit: no undo step, and the picture stays unsaved or
  saved as it was. The editor mirrors it in its own reactive state (`ed.pixel.on`) and follows
  a change the AI makes (`pixelArt` op) at the end of its batch.
- **Image › Pixel art** (a checkbox row, `image.image.pixel-art`, `data-pe-pixel-art`, in a
  group of its own after Remove background… and Recognize text…) turns it on and off. Its label
  is a late string, so the editor's first open does not grow.
- **Turned on by itself** when a picture is opened (a file in an Image tab, a library picture,
  the Edit image modal; not a new image from the start card, not the command line) whose size
  is at most **256 × 256 px**, which every library pixel asset is (packages/templates/IMAGES.md,
  Pixel pictures): the notice says **Pixel art mode on** with a close button
  (`data-pe-notice-close`, the editor's Close label) that dismisses it; the next notice replaces
  it. Turning the mode off is remembered for that picture for the page's life (the picture's
  key: the file's name and size in a tab, the picture's address in the modal), so opening it
  again in the same session leaves the mode off and shows no notice.
- **What the mode changes** (each one stays adjustable in its tool's options; turning the mode
  on sets them, turning it off sets them back):
  - **Pixel grid**: from 800 % zoom up, a line one screen pixel wide on every pixel edge of the
    visible picture, in the `--pixel-grid` theme token (light and dark themes, packages/ui
    tokens.css). While the mode is on the status bar shows a **Pixel grid** toggle button
    (`aria-pressed`, `data-pe-pixel-grid`, before Hand) that hides and shows it for this picture.
  - **Pencil** (new tool, the Brush group, B and Shift+B): a square tip of whole pixels,
    **Size** 1–64 px (default 1), no anti-aliasing and no blending: each pixel under the tip
    takes the foreground colour exactly, opaque; the **right button** erases the pixels under
    the tip exactly (transparent; on a layer mask it paints black). The tip at a point covers
    the pixel under it and, for a larger size, the square of that size about it (its top-left
    `size − 1` halved down to the left and up). A drag joins its positions with straight pixel
    lines (Bresenham), so a fast drag leaves no gap; Shift-click draws a straight line from the
    last point of the last stroke; Alt-click picks the visible colour into the foreground. It
    keeps to the selection, hard: only pixels selected at 50 % or more change. One undo step a
    stroke ("Pencil"). With the mode on, the Pencil is the Brush group's tool: the rail shows
    it, and it is chosen when the Brush was the current tool; off, the Brush comes back.
  - **Eraser › Pixel** (a checkbox after the eraser's own options, `data-pe-eraser-pixel`): the
    eraser clears whole pixels to transparent under a square tip of the brush size (rounded,
    at least 1 px), with no softness, opacity or smoothing, joined as the Pencil's. On with the
    mode.
  - **Paint bucket**: **Tolerance** 0 (exact colour) and **Anti-alias** off (a new checkbox,
    `data-pe-bucket-antialias`, on by default: the fill as before). Off, the filled pixels are
    hard: a pixel of a soft selection is filled when it is selected at 50 % or more, fully.
  - **Image size…**: **Resampling** (`data-pe-size-resample`): Smooth (as before, the default)
    or **Nearest neighbor** (each new pixel takes the colour of the old pixel its centre falls
    in; no new colours), the default with the mode on.
  - **Snap to pixels** (the Move tool's options, `data-pe-snap-pixels`): a Move drag moves by
    whole pixels, and the free transform's corners land on whole pixels and its pixels are
    sampled nearest-neighbour, so moving, flipping, turning by 90° and scaling by whole factors
    keep every pixel as it was; the drag's live pixels are sampled the same way (`with Snap to
pixels the scaled pixels show sampled nearest, as the release samples them`,
    `tests/move-live.test.ts`). On with the mode.
  - **Anti-alias** for the selections (`data-pe-select-antialias`, in the options of
    Rectangle select, Ellipse select, Lasso, Polygonal lasso and Magnetic lasso; on by default):
    off, a new selection is hard, on whole pixels (a pixel is in when the antialiased outline
    covers 50 % or more of it). Off with the mode.
- **The image library's pixel pictures** (IMAGES.md, Pixel pictures; their browse hits carry
  `pixelated`): the picture browser draws their thumbnails with square pixels
  (`image-rendering: pixelated`) and its pick carries `pixelated: true`, which the design hosts
  place with their `pixelated` flag (editors/design-styles.md, Pixel-art pictures); opened in an
  Image tab they are at most 256 × 256 px, so the mode turns on as above. Acceptance
  (`tests/library.test.ts`): `a pixel-art picture draws its thumbnail crisp and its pick says
pixelated`.
- **Animated pixel pictures** (a library pixel asset with frames is an APNG) open as the frames
  group of Animation (below): one frame a layer with its delay, onion skin and playback as for
  any animation; the Eyedropper and the frame strip are unchanged.
- **AI parity** (AI, Pixel art ops): the ops `pixelArt`, `pencil`, `setPixels` and `bucket`,
  and `imageSize`'s `resample`.
- **Lazy loading** (Budgets): the mode's code, the grid, the Pencil, the options' checkboxes and
  the agent's pixel ops are modules of their own (`src/pixel/`), loaded when the mode first turns
  on, the Pencil is first chosen or a tool with a pixel option is first chosen. The first open
  carries only the editor's pixel options state, the size check on opening and the calls into
  those modules.

Acceptance (`tests/pixel-art.test.ts`): `above 100 % the canvas draws pixels without
smoothing, at or below it smoothed`, `Image › Pixel art turns the mode on and off without an
undo step`, `a picture of at most 256 × 256 px opens in pixel art mode with a notice that can be
dismissed`, `a larger picture and a new image open without it`, `turning the mode off is
remembered for that picture in the session`, `the mode makes the Pencil the Brush group's tool
and sets the tools' pixel options`, `the pixel grid shows from 800 % and its button hides it`;
(`tests/pencil.test.ts`): `the pencil paints the exact foreground colour without anti-aliasing`,
`a fast drag leaves no gap`, `the right button erases exactly`, `the size is a square of whole
pixels`, `the pencil keeps to a hard selection`, `Shift-click draws a line from the last point`,
`a pencil stroke is one undo step`; (`tests/pixel-options.test.ts`): `the eraser's pixel mode
clears whole pixels`, `the bucket without anti-aliasing fills a soft selection hard`, `nearest
neighbor resizing makes no new colours`, `with Snap to pixels a move and a 2× scale keep every
pixel`, `a selection without anti-aliasing is hard on whole pixels`.

## Adjustments (owner, 2026-11-11)

The **Image** menu's **Adjustments** submenu (beside File; Menus beside File): Brightness/Contrast…, Hue/Saturation…
(Ctrl/⌘+U), Curves… (Ctrl/⌘+M; Ctrl/⌘+L too, there are no levels), Invert colours
(Ctrl/⌘+I), Desaturate (Ctrl/⌘+Shift+U), Remove background… (it opens a dialog). They change the active layer,
inside the selection when there is one (weighted by the mask). Invert colours and
Desaturate act at once; the others open a small dialog beside the canvas:

- **Brightness/Contrast:** two sliders, −100 to 100.
- **Hue/Saturation:** Hue −180° to 180°, Saturation −100 to 100, Lightness −100 to 100.
- **Curves:** a 256 × 256 graph over the layer's histogram; **Channel** (RGB, Red, Green,
  Blue); a click on the curve adds a point (up to 14), dragging moves it, dragging it off
  the graph removes it; the curve through the points is a monotone cubic.
- Each dialog has **Preview** (on), Reset, Cancel and OK. With Preview on, the canvas
  shows the result while the values change (the change is a lookup table for each channel
  where it can be, so a 4096 px picture follows the slider; updates are at most one a
  frame). OK is one undo step; Cancel or Escape leaves the layer as it was.
- The dialogs and their maths load when the Image menu's first adjustment is used.

## Recognize text (owner, 2026-11-20)

The **Image** menu's last group holds **Remove background…** and, after it, **Recognize
text (OCR)…** (`data-command="image.image.recognise-text"`). It opens a small dialog beside
the canvas, like the other Image-menu dialogs (`ToolContext.dialog`):

- **Engine.** The PDF editor's Tesseract, shared, never a second engine: the recognition
  core (tesseract.js with `tesseract-core-simd-lstm`), English and the other 20 UI
  languages' `tessdata_fast` files on demand, all from our own origin (`pdf/tessdata/`;
  architecture.md, Heavy files on use). The driver lives in `@gladoffice/ocr`, which the PDF
  editor uses too. Nothing of it loads before the dialog's **Recognize** is pressed; the
  dialog itself (`src/ocr/`) loads when the menu row is chosen, and the row's label is in
  the late dictionary (`src/late/`, Budgets), which loads with the menu rows, so
  the first open does not grow at all.
- **Language** (owner, 2026-11-20). The dialog starts in the language last chosen in either
  OCR dialog, this one or the PDF editor's (one localStorage key, `gladoffice.ui.ocrLanguage`,
  `rememberedOcrLanguage` and `rememberOcrLanguage` in `@gladoffice/i18n/ocr-languages`);
  on first use, or when storage is blocked (every read and write is guarded and never
  fails), the UI language's tessdata, English when it has none. No choice is needed before
  **Recognize**. The **Language** list (the 21 languages by their own names) changes it and
  remembers the choice for both editors. This dialog always recognizes with English beside
  the chosen language (`ocrLanguagesWith`, as `ocrLanguagesFor` does for the UI language);
  English alone when English is chosen.
- **Area.** The selection's bounding box when there is a selection, else the whole
  picture; the line under Language says which (**Selection** or **Whole image**). The
  dialog reads the **visible composite** (what the canvas shows, every visible layer, as
  `doc.flattenBox`), not the active layer: text is read as the user sees it, wherever it
  was painted. The composite is laid on white; inside the box, pixels outside the
  selection's mask (a lasso, an ellipse) become white, so only the selection is read.
- **Orientation.** As the PDF OCR does: the area is read as it stands; when that reads
  poorly, it is read again turned a quarter, three quarters and a half, and the most
  confident reading is kept (`recognizeBestOrientation`, `@gladoffice/ocr`). The boxes of
  a turned reading are mapped back to the picture.
- **Recognize** starts it. The editor is busy; the notice says "Recognizing text…" with the
  percentage of the current pass, and its **Cancel** (and Escape) stop it: the
  recognition worker is terminated and nothing changes. A failure (the core or a language
  file did not load, e.g. offline the first time) says so in the dialog.
- **Result.** The recognized text, lines in reading order and a blank line between blocks,
  in a read-only text area with **Copy**, which copies all of it in one click (the
  Clipboard API; where it is refused the text area's text is selected for Ctrl/⌘+C). No
  text found says "No text was found."
- **Add as text layers.** One **text layer** per recognized line (Tools → Text, Text stays
  editable), so each line stays editable with the Text tool: its text, the Text tool's
  font and bold, the foreground colour, placed at the line's top-left corner in picture
  pixels (the area's offset plus the line's box) at a size of the line box's height ÷ 1.2
  (Tesseract's line box spans ascender to descender, the text tool's line is 1.25 em),
  at least 6 px. All the lines are **one undo step** (named Text, as the Text tool's), the
  layers above the active one in reading order. Lines of a turned reading are placed
  level at their mapped box. The dialog closes after adding. Past the same memory bound as
  the AI op's `addLayers` (512 MB of layers, `textLayersSize` in `src/ocr/lines.ts`) it adds
  none and stays open, saying why: "{count} text layers would take {mb} MB, more than
  {limit} MB. Select fewer lines and recognize again, or copy the text." (review 2026-12-16).
- **Identify font** (decision 2026-11-27, built 2026-12-31; fonts.md, Identify a font). Under
  the text, for one line: the tallest, or another chosen in **Line** when there are several.
  **Closest fonts** then lists up to five GladOffice fonts, the best first and chosen, each name
  beside the line's longest word drawn in it. "Comparing fonts…" shows the percentage and can
  be cancelled. No font near says "No similar font was found."; fonts that cannot be had say so
  and to check the connection. Nothing is loaded before the button is pressed.
- **Replace with editable text** makes that line real text in the chosen font (it identifies
  first when that was not done): the line's ink is filled from around it, as content-aware fill
  does, on a layer **Repaired ground** above all others, and over it goes a text layer of the
  measured size, place, turn and colour. One undo step, and the picture's own layers are not
  touched. The Text tool draws regular and bold, so a weight from 600 up is bold and any other
  is regular. The dialog stays open for the next line; a line whose text
  layer is there is not replaced twice; undo, and another font can be tried.
  A picture changed since it was read says "The picture has changed. Recognize the text again."
  Text on a transparent ground is not replaced: no layer above could hide it. Cancel, also while
  the text is drawn, leaves the picture as it was.
- **Close** (or Escape) closes the dialog; it changes nothing by itself.
- **AI** (owner correction, 2026-12-07: OCR is offered to AI). The op `recognizeText
{language?, addLayers?, identifyFonts?, replace?}` (picture group, `src/agent/ocr.ts`) is the dialog's own reading:
  the same area, engine, orientation and lines. `language` is one of the 21 Tesseract codes
  (English is read beside it, as `ocrLanguagesWith` gives); without it, the language last
  chosen in either OCR dialog, else the interface language's. The text comes back in the
  op's summary line (lines and blocks as the Result shows them; "no text found" when there is
  none), followed by `; lines: ` and the lines as JSON, each `{ "text", "box": [left, top,
right, bottom], "block" }` in picture pixels, and the picture is unchanged. `addLayers: true` adds the lines as text layers as Add
  as text layers does (sans-serif, not bold, the foreground colour), one step of the batch.
  Every layer holds the whole picture's pixels, so the op refuses, adding none, when the
  lines' layers would take more than 512 MB together (lines × width × height × 4 bytes; a
  300 dpi letter page holds about 15), naming the size and the way out: select fewer lines,
  or read without `addLayers` (review 2026-12-16: 60 lines at 600 dpi took about 7.5 GB and
  crashed the tab). The Image tab's summary of a run that changed neither the picture nor the
  selection is "Read the picture". `identifyFonts: true` adds to each line `"fonts"`, up to five
  as `"Lato 700"` or `"Lora 400 italic"`, and `"color"`; `replace: true` does that and what
  Replace with editable text does, with the best font, for every line, over one repaired ground.
  It is for clean graphics (posters, screenshots,
  exports), not for photographs, whose text is often misread. A line read unsurely (its words'
  confidence, by their length, under 74 of 100) or taller than 80 % of the picture is left as it is,
  and the summary says how many and which: "left 4 of 15 line(s) that were read unsurely: […]". The
  dialog has no such rule: there a person picks the line. A line without a font, or on a
  transparent ground, keeps its ink, and the summary says how many
  were replaced; none, or no text at all, is a refusal, so the file is not written. At most 30 lines at once, the same memory bound, and not together with `addLayers`.
- **One core.** Reading a picture (`readPicture`, `src/ocr/read.ts`: the best orientation, each
  turn encoded as PNG) is shared: the Image tab encodes with the browser's codec and takes its
  own origin's language files; the command line (`gladoffice image apply`, MCP `image_apply`)
  runs the same `@gladoffice/ocr` in Node with the language data of `image read --ocr`
  (pdf-agent.md, OCR without the app). There the default language is English; a batch of
  recognizeText without `addLayers` or `replace` and other reads writes nothing; and language data that
  cannot be had refuses the op as `unavailable` with what to do, so best-effort keeps the
  ops before it.

Acceptance (`tests/agent-ocr.test.ts`, the recognizer faked): `returns the text of the whole
picture and changes nothing`, `reads the selection box and adds a text layer a line at its
place, as one step`, `refuses text layers that would take more memory than the bound, adding
none`, `says when there is no text, and is refused where no recognizer runs`,
`the Image tab's surface reads in the chosen language and English, else the interface
language's`, `the summary gives each line with its box`; CLI
(`packages/cli/tests/ocr-node.test.ts`): `image apply recognizeText reads a picture here and
leaves its file as it is` (the real recognizer), `recognizeText without its language data is
refused alone, with what to do`, `recognizeText replace puts text layers in the fonts found over
the repaired ground`.

Acceptance (`tests/ocr-fonts.test.ts`, the recognizer and the font finder faked):
`identifyFonts gives each line's fonts and colour and changes nothing`, `replace repairs the
ground and lays each line over it in its font, as one step`, `a turned line keeps its turn,
through a reading turned a quarter too`, `a line that cannot be placed keeps its ink, and
nothing placed is refused`, `refuses replace with addLayers, and more lines than fonts are found
for at once`, `replace in a picture without text, or on a transparent ground, is refused and
writes nothing`, `a line read in the default language is compared in it`, `replace leaves the lines read
unsurely, and one as tall as the picture, and says which`, `Replace in a picture
changed since it was read asks to recognize again`, `Cancel while a text is drawn leaves the
picture as it was`, `Identify font lists the closest fonts of the tallest line with a sample of its
word`, `Replace with editable text puts the chosen font over the repaired ground, one undo
step`, `says when no font is near or the fonts cannot be had, changing nothing`.

Acceptance (`tests/ocr.test.ts`, with a stub engine, never real tessdata):
`the Image menu has Recognize text after Remove background`,
`recognize text starts in the remembered language, else the UI language, with English`,
`a language chosen in the dialog is remembered for both OCR dialogs`,
`recognize text reads the selection's box with the outside whitened, else the whole picture`,
`recognize text shows the text and Copy copies all of it`,
`recognize text says when nothing was found`,
`Cancel stops recognition and changes nothing`,
`text lines map back from a turned reading`,
`text layers sit at the lines' boxes with a size from their height`,
`Add as text layers adds one text layer per line in one undo step`,
`Add as text layers refuses layers that would take more memory than the bound, saying why`.
`@gladoffice/i18n` (`tests/ocr-languages.test.ts`): `the OCR language is remembered across
dialogs, the UI language on first use`, `the OCR language falls back when storage throws`.
`@gladoffice/ocr`: `the best orientation keeps the most confident pass`,
`words carry their block and line`. E2E (`e2e/web/image-ocr.spec.ts`):
`image editor recognizes the text of a generated PNG`.

## History panel (owner, 2026-11-11)

In the inline-end column under Layers, as Photoshop's History panel: the opening state
(**Open**) and every undo step, oldest first, each with its name (the tool or command:
Brush, Crop, Curves, Merge down, Rectangle select, Deselect…) and the icon of the tool that
made it where there is one (the rail's icon; a command's step has none), the current state
marked and the undone steps after it dimmed. Acceptance (`tests/history-panel.test.ts`): `a step
named after a tool shows the tool's icon, a command's step none`. A click on a row undoes or
redoes up to that state; a new change after going back drops the dimmed steps. The list
follows the history's limits (the last 100 steps) and scrolls to the current state. The rows are
left-aligned, like the layer names. While an operation is pending its rows are disabled:
the pending operation is applied or cancelled first (Pending operations).

## Pending operations (owner, 2026-11-13)

A pending operation is one that shows its result before it is applied: a free transform,
a crop frame that was changed, Mesh warp and Liquify, and an outline being drawn
(polygonal and magnetic lasso, pen). Everything else is applied at once, one undo step
each (a Move drag, a run of nudges, a stroke, a fill, a content-aware fill).

- **Ctrl/⌘+Z** first steps back the latest adjustment inside the operation (a drag of the
  frame, a flip, an aspect, a warp point, a liquify stroke, an outline's last corner, an
  open text box's last style change or burst of typing, Tools › Text); when
  none is left, it cancels the operation and the picture is as it was before it.
- **Ctrl/⌘+Shift+Z** or **Ctrl+Y** redoes those adjustments; a new adjustment drops the
  ones stepped back.
- **Escape** (or Cancel) cancels the whole operation; **Enter** (or Apply) commits it as
  one undo step. Apply and Cancel stay in the options bar, as a choice.
- Choosing another tool, starting another action (a menu command, a layer change, a
  selection command, a new step from any tool), saving or exporting commits it at once,
  without a question. A click outside a free transform's frame commits it.
- Ctrl/⌘+Z never skips past a pending operation to undo an earlier step; the Edit menu,
  the QuickAccess (and modal) Undo and Redo buttons and the History panel follow the same
  rule. While a long action runs (a content-aware fill, a patch), Undo and Redo do nothing.
- A tool says it has an operation pending through its handler's `pending()`, which returns
  its `undo`, `redo` and `canRedo` (`src/pending.ts`); a handler without one that has a
  drag under way is cancelled by Ctrl/⌘+Z instead (`cancel`). The document applies a
  pending operation before any other step starts (`PictureDoc.settle`).

## Keyboard (owner, 2026-11-11)

Keys act only in the visible editor and never while the focus is in a text field (the rule
of the Ctrl+Z fix). On macOS Ctrl is ⌘ and Alt is Option; tooltips and the list show the
form of the platform.

The image editor leaves composition and AltGraph input alone (`Typing leaves layer opacity unchanged`).

| Keys                                         | Action                                                                                                                                    |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| V M L W C I J B S E G R O T U H Z            | the group's tool used last; with Shift, the group's next tool (H and Z: the status bar's Hand and Zoom)                                   |
| `[` `]`                                      | brush size down, up; with Shift, hardness down, up (by 25)                                                                                |
| 1 … 9, 0                                     | opacity 10 % … 90 %, 100 % of the tool (its strength or exposure where it has no opacity); with a tool that has none, of the active layer |
| X, D                                         | swap, reset the foreground and background colours                                                                                         |
| Ctrl+A, Ctrl+D, Ctrl+Shift+D, Ctrl+Shift+I   | select all, deselect, reselect, invert the selection                                                                                      |
| Delete, Backspace                            | clear the selection's pixels                                                                                                              |
| Alt+Backspace, Ctrl+Backspace                | fill the selection (or the layer) with the foreground, background                                                                         |
| Shift+Backspace, Shift+F5                    | content-aware fill of the selection (Tools › Content-aware fill)                                                                          |
| Arrows; Shift+arrows                         | move the selection's outline (Move tool: the layer's or selection's pixels) by 1 px; 10 px                                                |
| Ctrl+T, Ctrl+Alt+Shift+T                     | free transform (the Move tool with its frame)                                                                                             |
| Ctrl+J                                       | layer via copy (the selection's pixels, or the layer, as a new layer)                                                                     |
| Ctrl+E                                       | merge down                                                                                                                                |
| Ctrl+Shift+N, Ctrl+Alt+Shift+N               | new layer                                                                                                                                 |
| Ctrl+M, Ctrl+L; Ctrl+U; Ctrl+I; Ctrl+Shift+U | curves; hue/saturation; invert colours; desaturate                                                                                        |
| Ctrl+Z; Ctrl+Y, Ctrl+Shift+Z; Ctrl+Alt+Z     | undo (inside a pending operation: its last adjustment, then the operation); redo (step forward); step backward                            |
| Ctrl+0; Ctrl+Alt+0; Ctrl+1, Ctrl+Alt+1       | fit width & height; fit width; 100 %                                                                                                      |
| Ctrl+=, Ctrl+−                               | zoom in, out (`+` and `−` alone too; by key code: Zoom keys)                                                                              |
| Space (held); Ctrl+Space (held)              | the hand; the zoom tool                                                                                                                   |
| Enter; Escape                                | commit (transform, crop, warp, text with Ctrl, outlines, a dialog's OK); cancel the whole pending operation                               |
| Ctrl+S, Ctrl+Shift+S                         | Save, Save As (Image tab only; the shared File menu's own keys)                                                                           |
| Ctrl+X, Ctrl+C, Ctrl+V; Ctrl+Shift+V         | cut, copy; paste a picture as a new layer; paste in place (Cut, copy and paste, below)                                                    |
| ?                                            | the Keyboard shortcuts list                                                                                                               |

- **Nudges** (usability review, 2026-11-13; owner, 2026-11-13): with the Move tool, each
  nudge is applied at once (no Apply), and nudges less than a second apart join into one
  undo step, so nudging 30 px is one Move in the history. The second counts from the end of
  the last nudge, not its start, so a run on a large layer or a slow machine, where one
  nudge can take longer than a second to apply, still joins (WebKit E2E flake, 2026-11-14).
  Inside a pending free transform the nudges move its frame instead, a run of them as one
  adjustment. Acceptance (`tests/pending.test.ts`): `a run of slow nudges is still one undo
step: the second counts from the end of the last`.
- **Enter on a button** (usability review, 2026-11-13): a focused button takes its own
  Enter, except a button of the options bar that is neither a Cancel nor a menu (Flip,
  Rotate, Swap sides): there Enter applies what is under way (a transform, a crop, an
  outline), as the hint says, and presses the button only when nothing is.
- **Keys a browser keeps:** a page in a normal browser tab never receives Ctrl+T, Ctrl+N,
  Ctrl+W, Ctrl+Shift+N or Ctrl+1 … 8 (Chrome, Edge, Firefox). The second key of each pair
  above always works (Ctrl+Alt+Shift+T, Ctrl+Alt+Shift+N, Ctrl+Alt+1, as Photoshop and
  Photopea have the last two); the first works where the page gets it (the installed app's
  window, the desktop app, Safari). Free transform's second key is Ctrl/⌘+Alt+Shift+T
  (owner decision, 2026-11-20), not Photoshop's Ctrl+Alt+T: GNOME, Ubuntu and KDE open a
  terminal with Ctrl+Alt+T before the page sees it. No major browser (Chrome, Edge, Firefox,
  Safari) and no default desktop (Windows, macOS, GNOME, KDE) takes Ctrl/⌘+Alt+Shift+T
  (Chrome's Ctrl+Shift+T and Shift+Alt+T need those modifiers exactly), and the editor's
  only other T key is Shift+T, the text group's next tool. Ctrl+G does nothing until layer groups exist
  (Full image editor, Layer model).
- **Keyboard shortcuts list:** a dialog with every shortcut by section (Tools, Colours,
  Selection, Layers, Image, View, History, File), in the shared list
  (`@gladoffice/ui/svelte/ShortcutsDialog.svelte`, editors.md, Keyboard shortcuts button); it opens with `?` and from a keyboard button in the status bar, and
  loads when first opened. It is built from the same table the key handler reads
  (`src/keys.ts`), so the list and the keys cannot differ. The next tool of a group shows
  as "Shift + the tool's letter", not the eighteen letters; a long name wraps beside its
  keys, which stay level with its first line (usability review, 2026-11-13).

## Cut, copy and paste (owner, 2026-11-12)

Following the owner's decision on rich Photoshop-like shortcuts.

- **Ctrl/⌘+V** with a picture on the clipboard pastes it as a new layer above the active
  one. Each paste is one undo step named Paste. The picture keeps its size (scaled down only when it is
  larger than the canvas, as Add image as layer does). It is decoded by the editor's own
  decoder (`src/codec.ts`, loaded on the paste), like Add image as layer. **Where it lands**
  (owner decisions, 2026-11-23): a picture this editor copied or cut last (Copy or Cut,
  recognised by its size; the place is kept in memory for the page, `src/clipboard.ts`)
  lands, in the **same picture**, always where it was copied from, in view or not. Pasted
  into **another picture** (another Image tab, an Edit image modal) it keeps the same
  coordinates when it fits inside that canvas there, else it is centred on the canvas. Any
  other picture (copied in another program) is centred on the selection's bounds when there
  is a selection (the selection stays), else on the canvas, as before.
  **After a paste** (owner, 2026-11-23) the new layer is the active one (selected in the
  Layers panel), and when the pasted piece is not wholly in view the view pans, at once and
  at the same zoom, just enough to bring it in (with a margin of 16 screen px where there is
  room); only a piece larger than the view zooms the view out, to fit it. Acceptance
  (`tests/clipboard.test.ts`): `a paste out of view pans the view to it at the same zoom`,
  `a piece larger than the view zooms out to fit`, `the pasted layer is the active one`.
- **Edit › Paste in place** (Ctrl/⌘+Shift+V; Photoshop's Paste Special › Paste in Place):
  a picture this editor copied lands at the coordinates it was copied from, in any picture,
  even where part of it falls outside the canvas; any other picture lands as Paste places
  it. The key is read like Ctrl/⌘+V's: the editor notes Shift on the key press and reads
  the `paste` event that follows.
- The key itself is left to the browser: the editor reads the `paste` event's
  clipboardData, which needs no permission. A paste without a picture (text only, nothing)
  changes nothing and is left to whoever else handles it; a paste into a text field stays
  in the field.
- **Ctrl/⌘+C** (Copy) puts the active layer's selected pixels on the clipboard as a PNG,
  cropped to the selection's bounds (a soft selection's edge becomes transparency), or the
  whole layer when nothing is selected; the picture does not change. **Ctrl/⌘+X** (Cut) is
  Copy, then the Delete key's clearing of the selected pixels, as one undo step named Cut;
  nothing is cleared when the copy fails. A layer without pixels (a group, an adjustment
  layer) says so instead. Pasting the copy back with a selection still there puts it back
  in place (Paste centres on the selection's bounds).
- These keys are left to the browser too: the editor acts on the `copy` and `cut` events.
  The event's own data cannot hold a picture, so the editor writes the PNG with
  `navigator.clipboard.write` inside that event (a user gesture: no permission prompt). A
  copy or cut in a text field, or with text selected on the page, stays the browser's.
  When the write fails the status bar says the image could not be copied.
- **Safari** (WebKit E2E probe, 2026-12-21): WebKit fires these three events only with the
  focus in an editable element, and a click on the canvas focuses the canvas, so Ctrl/⌘+V,
  C and X sent nothing there. The editor keeps the canvas editors' clipboard target
  (`@gladoffice/ui/clipboard-target`; editors/design-editing.md, Canvas clipboard keys in
  Safari) in its root, also inside the Edit image modal. It is fetched right after the first
  open (in its first open it was over the cap, Budgets), so a key pressed before it arrives
  sends nothing in Safari, as before. Ctrl/⌘+Shift+V is not a paste key
  in Safari, so Paste in place there is Edit › Paste in place.
- **Edit menu** (owner, 2026-11-12): beside File, before Select (Menus beside File): Undo, Redo, Cut,
  Copy, Paste (and Paste in place), then Content-aware fill (owner, 2026-12-04; Tools ›
  Content-aware fill), each with its key in the platform's form (Ctrl+Z, or ⌘Z on macOS, from the key table as
  every menu here). Undo and Redo run the editor's own undo and redo (the keys' and the
  QuickAccess buttons') and are disabled when there is nothing to undo or redo; while an
  operation is pending, Undo is enabled (it steps back inside the operation) and Redo only
  when the operation has an adjustment to redo (Pending operations). Cut and
  Copy write with `navigator.clipboard.write`; when the browser refuses, the status bar
  says to press the key.
- **Edit › Paste:** reads the clipboard with `navigator.clipboard.read` (the image/* types). When
  the browser refuses the read, or has no such API, the status bar says to press Ctrl/⌘+V;
  with no picture on the clipboard it says so. As in Slides' Paste data
  (docs/spec/conversions.md, 7).
- The menu, the listeners, the cropping and the placement are a few lines in the editor
  (`src/clipboard.ts`); nothing new loads at the first open.

Acceptance (`packages/image-editor/tests/clipboard.test.ts`):

- `a pasted picture becomes a new layer centred on the canvas in one undo step`
- `Undo after two quick pastes leaves the first picture`
- `a pasted picture is centred in the selection's bounds`
- `a copy pastes back where it was copied from in the same picture, in view or not`
- `a copy pasted into another picture keeps its coordinates when it fits there`
- `a copy that does not fit at its coordinates in another picture is centred on the canvas`
- `Paste in place keeps the copy's coordinates in another picture too`
- `Ctrl+Shift+V and Edit › Paste in place put a copy at its coordinates in another picture`
- `a picture larger than the canvas is scaled down to fit`
- `a paste without a picture changes nothing`
- `a paste into a text field stays in the field`
- `Edit › Paste adds the clipboard's picture as a layer`
- `Edit › Paste says to press Ctrl+V when the clipboard cannot be read`
- `the Edit menu lists Undo, Redo, Cut, Copy, Paste, Paste in place and Content-aware fill with their keys and disables what cannot run`
- `the selected pixels are cropped to the selection's bounds with its edge as alpha`
- `Ctrl+C puts the selected pixels on the clipboard as a PNG and changes nothing`
- `Ctrl+C without a selection copies the whole layer`
- `Ctrl+X copies and clears the selected pixels in one undo step`
- `a copy in a text field or of selected text stays the browser's`
- `Edit › Copy says to press Ctrl+C when the clipboard cannot be written`
- `Edit › Undo and Edit › Redo step through the history`

E2E Chromium and Firefox (`e2e/web/image-editor-paste.spec.ts`): `a PNG pasted with Ctrl+V becomes a
new layer and undoes in one step`; `a selection copied with Ctrl+C pastes back as a new layer`;
(`e2e/web/image-editor-owner-1123.spec.ts`) `a cut selection pastes back in the same place`.

## Code layout

- `src/tools/registry.ts` holds the groups and the tools: each tool is a `ToolDef` (id,
  group, icon, name key, and either `builtin` or `load()`, which imports the tool's
  handler). A handler gets the editor's context (`src/tools/context.ts`: the document, the
  view, the colours, the shared brush options, `select`, `recomposite`, `draw`, `notice`,
  `t`) and implements `down`, `move`, `up`, and optionally `key`, `cancel`, `commit`,
  `overlay` (what it draws over the canvas) and `options` (its Svelte component for the
  options bar). The tools from before 2026-11-11 stay built into the editor (`src/editor/`).
- `ImageEditor.svelte` is the frame: its props, exports and effects, the canvas area and the
  styles shared by the whole editor. Its state is one `EditorState` (`src/editor/state.svelte.ts`)
  made once per editor; the modules beside it act on that state (`canvas.ts` drawing,
  `pointer.ts` input, `transform.ts` the Move tool, `select.ts`, `text.svelte.ts`,
  `commands.ts` pending operations, Undo, modes and tool choice, `actions.ts` the clipboard,
  the drop and the calls of the long actions, which `long-actions.ts` holds and which load on
  first use (Patch, Content-aware fill, the turns, Fit canvas, Remove background, a pasted
  or dropped picture's layer, the Move tool's double-click on a text, the Move options' flips
  and turns and Content-aware fill's hint; the document queue of Busy that runs them,
  `command-queue.svelte.ts` with `prepareCommand` in `pointer.ts`, stays; fetched while
  idle after the first open, `likelyAfterOpen`, never in it; Budgets), `keys.ts`, `popups.ts`, `context.ts` the tools' context), and the options bar,
  the tool rail, the Layers column, the status bar and the popup menus are child components
  there, each with the styles of its own elements (architecture refactor, 2026-11-15). No file
  of the editor is over about 800 lines.
- Tools, menu commands and panels are registered in packs (`src/packs/select.ts`,
  `paint.ts`, `retouch.ts`, `adjust.ts`), so a pack is added without touching the editor
  component. A group shows the tools that are registered.
- Every undo step carries a name key (`Step.label`), which the History panel shows; a step
  can change the picture's size (Crop).

## Image library (owner, 2026-11-11)

The editor reaches every picture of the image library (packages/templates/IMAGES.md §12;
editors/design-styles.md, Library pictures), all kinds, through a **library browser**:

- **New from image library…** (Image tab only: the shared File menu, directly under New,
  the shell's `newFrom: 'imageLibrary'` offer, as SVG's New from asset…; owner decision,
  2026-11-17; shell.md, Shared editor File menu): opens a new Image tab on the library
  (`#/new/image?library`, below), whose choice becomes that new image. It replaced the
  former "Open from image library" row next to Open.
- **Since 2026-11-18** New from image library… and Home's count open the shell's image
  library at `#/image-lib` (libraries.md); New from image library… opens it at
  `#/image-lib?new=<tabId>` and a chosen picture follows its rule (3): applied in an empty
  tab, a new tab beside one with content (never a question, since 2026-12-03). The two items
  here describe the earlier flow.
- **Since 2026-12-03** (owner decision) the editor has **no browser of its own**: Insert from
  image library and the library button open the shell's image library at
  `#/image-lib?insert=<tabId>` (`EditorContext.openLibrary('pictures', { insert: true })`;
  libraries.md, 3 and 5), whose mode dropdown starts on Insert into this tab. The chosen
  picture comes back as `insertLibraryItem`, is decoded, and is placed as below by the step
  the shell runs while the file is writable (libraries.md, 3, One write gate; acceptance `a
file taken by another window while the item was prepared gets nothing`,
  `packages/image-editor/tests/library.test.ts`). Without the shell (the
  Edit image modal of Docs, Sheets, PDF and the design editors) there is no Insert from
  image library: the command and the button exist only where the host can open the library
  (the Image tab).
- **`#/new/image?library`** (Home's Image card count; shell.md, Library count buttons;
  owner decision, 2026-11-15): a new Image tab whose browser opens at once in the Open mode
  (the shell's tab template `library`, as `#/new/3d?scenes`). The chosen picture becomes
  this tab's image, at its own size, named after it and unsaved (it exists nowhere yet, so
  the first save asks where); the start card goes. Closing the browser leaves the new
  blank image with its start card. If the image was edited before the choice, the picture
  opens in a new tab.
- **The library button** (Image tab only, right after Quick access; shell.md, Editor
  families › Library button; owner decision, 2026-11-17): **Image library**, a pictures
  icon, tooltip "Insert from image library"; it runs Insert from image library.
- **Insert from image library** (the Image menu; the Image tab only):
  places the chosen picture as a new layer named after it, centred and scaled down to fit
  as Add picture as layer does, makes it the active layer and chooses the Move tool, so it
  can be moved and transformed at once. One undo step. A picture that cannot be read says
  "The image could not be loaded." over the canvas.
- **The browser** (the shell's image library view, `PictureBrowser`) is a dialog with (since 2026-11-17 in the gallery frame, with the subject
  groups as its category rail: [gallery-frame.md](gallery-frame.md), The image library browser):
  - one text box that searches everything: subject, styles (their names and aliases),
    keywords (typical pictures' tags among them), colour names and kind, through the
    template search lexicon (a query's words map to the shared English concepts; the
    lexicon is reused, not rebuilt). A word of any of the 21 languages is found whatever
    the interface language: the lexicon shards load as for the template search (the
    interface language's, English's for a Latin letter, the query's writing systems', every
    Latin-script language after a Latin miss; IMAGES.md §12, Searching). Only the subject
    and style names shown stay in the interface language and English (`with a German
interface the picture browser finds pictures for a Chinese and a Spanish word`);
  - five filters: **Kind** (Pictures, Textures, Patterns, Graphics, Decorations, Logos and
    icons; all at the start), **Orientation** (Landscape, Portrait, Square), **Type** (Any,
    Photo, 3D render, Illustration (all) with Painted, Drawn, Print, Vector and Collage
    indented under it, Texture & pattern: IMAGES.md §12, Type filter; the library address's
    `type`), a row of
    twelve **colour** swatches (red, orange, yellow, green, teal, blue, purple, pink,
    brown, black, white, grey) and a **Transparent background** toggle (cut-outs);
  - the 14 subject groups as chips: a click searches that subject. There is no style
    filter (the text box finds style names);
  - a grid of thumbnails (the picture's thumbnail where it has one, the picture itself
    otherwise, loaded lazily) that grows by 60 as it is scrolled. A picture's title is
    "subject name · style name" in the interface language (both names exist in every
    language; no new titles); its tooltip is the English subject sentence. Without a
    query the pictures come in a fixed order;
  - a click chooses; Escape or Close leaves.
- No AI at build or run time: every field the browser searches is derived by rules
  (IMAGES.md §12).
- It loads on first use: the dialog (`src/library/`), the library module of
  `@gladoffice/templates`, the lexicon and the index files are not in the editor's first
  open. Opening the browser reads the index and its shards; the keywords
  (the shards of `library/keywords-<n>.json` its words need) and the lexicon shards wait for the first non-empty query
  (IMAGES.md §12, Browser index). The pictures come from our own origin or picture sites (architecture.md, Pictures
  site).
- The entries register through the frame (`src/packs/library.ts`); the editor component
  does not change.

## Full image editor (owner, 2026-11-11; Alpha, after the tools series)

The same editor, the same two entries; the light version's name stays for what it was.
Everything here is JavaScript only (no new WASM), our own code, and loads on use unless it
says otherwise. Each item is one undo step with a name, keeps to the selection where that
makes sense, and has its shortcut in the tooltip and the shortcuts list.

### Layer model

- **Rename** (owner decision, 2026-11-14, #24; usability review I-N6): a double-click on a
  layer's name, in either Layers list, turns it into a text field with the name selected;
  Enter or leaving the field renames the layer (one undo step, Rename layer; an empty or
  unchanged name keeps even trailing spaces), Escape keeps the old name. On an adjustment layer a
  double-click on the name renames it and a double-click elsewhere on its row opens its
  dialog again, as before.
- **Blend modes:** Normal, Multiply, Screen, Overlay, Darken, Lighten, Colour dodge, Colour
  burn, Hard light, Soft light, Difference, Exclusion, Hue, Saturation, Colour, Luminosity
  (the W3C compositing formulas). A select in the Layers header row (Layers, below).
- **Layer masks:** a layer may have a mask (0–255 a pixel; it multiplies the layer's
  alpha). Layers panel: Add mask (from the selection when there is one, else white),
  a mask thumbnail beside the layer's (a click makes the mask the paint target, a click on
  the layer's thumbnail the pixels again; the target has a ring), Disable/Enable (Shift-click
  the thumbnail), Delete mask, Apply mask (into the alpha). With the mask as the target,
  every paint tool, fill, gradient and adjustment works on the mask in greys; Alt-click on
  the thumbnail shows the mask alone. Ctrl/⌘-click on a mask or layer thumbnail loads it as
  the selection.
- **Groups:** Ctrl/⌘+G puts the active layer into a new group; Ctrl/⌘+Shift+G ungroups. A
  group has a name, visibility, opacity and a blend mode (Pass through, the default, or one
  of the modes above: the group is composited alone first); it folds and unfolds in the
  panel; Move up/down carry a layer into and out of a group at its edges; deleting a group
  deletes its layers (one step). Groups nest.
- **Adjustment layers:** New adjustment layer (a menu in the Layers panel) adds a layer
  without pixels that applies one adjustment (any of Adjustments above and More adjustments
  below) to what is under it in its group, through its own mask, at its opacity. Double-click
  opens its dialog again with its values. OK adds one undo step only if those values changed.
- **PSD:** blend modes, masks, groups and the adjustment layers that PSD has (the ones
  ag-psd reads and writes) are kept both ways, and one opened from a PSD goes back as it was read
  with only what was changed since: Hue/Saturation's Colorize and colour ranges moved from their
  usual places, a gradient map's
  middle colours, a photo filter's Lab colour, Use Legacy. Where these change the look, the notice
  says that they are not shown. The three adjustments Photoshop has none of go as those of its own
  that look the same (Beta, 2026-12-30; measured over the whole range of colours, partly
  transparent ones too: at most one level of 255 a channel, HSL by colour exact):
  - **Temperature and tint** as Levels: each channel is multiplied by a number, which is a
    white point (more) or an output white (less). It opens again as Levels, under its name.
  - **Desaturate** as a monochrome Channel mixer of 30, 59 and 11 %, luma's weights. It opens
    again as that. Photoshop's Hue/Saturation at −100 is not used: its grey is HSL's lightness.
  - **HSL by colour** as Hue/Saturation with its ranges, whose usual places (full 15° round the
    hue, fading over 30° more) are ours. A Photoshop Hue/Saturation with ranges in those places
    opens as HSL by colour, so it is shown as well; without ranges it opens as Hue/Saturation.

  Photoshop's own drawing of Hue/Saturation is not ours to the level (HSL by colour takes the
  Hue/Saturation dialog's formulas). The flattened picture is always written. Other formats save
  the visible result, as before. Tests (`tests/adjust3.test.ts`): `temperature and tint, desaturate
and HSL by colour look the same from a PSD, partly transparent pixels too`, `a Photoshop
Hue/Saturation with ranges in their usual places opens as HSL by colour, others as Hue/Saturation`.

- The compositing of these loads on use (Budgets, below).

- **Lock** (owner decision, 2026-11-23, Photoshop's Lock all): every layer row has a lock
  button (lucide Lock / LockOpen, `aria-pressed`, `data-pe-lock`) beside the eye; a locked
  row shows the closed lock at all times, an unlocked row shows the open lock only on hover
  or focus (always on a touch screen). Locking and unlocking is one undo step (Layer lock,
  through `setLayer`, like visibility). A locked layer, its mask and every layer of a locked
  group refuse every pixel and position edit: the paint, retouch, fill and Move tools
  on the canvas (not the shape tools: each drag makes a new shape layer, so a locked active
  layer does not stop it; Shape layers below), Free transform, the adjustments, filters and warps, Delete, Fill, Cut,
  Apply mask, Merge down into or out of it, its opacity and blend mode, and Delete layer.
  Each refusal changes nothing, records no step and says "The layer is locked." in the
  notice line. Selecting, hiding, renaming and moving it in the stack still work, as does
  every operation on the whole picture (crop, image and canvas size, rotate). The check is
  one place, `PictureDoc.lockedLayer` in `src/doc.ts`: `edit`, `removeLayer`, `mergeDown`
  and the opacity of `setLayer` refuse there, `begin` throws (a tool that would paint asks
  first), and the canvas asks it before a painting tool's press (`refusesLocked`,
  `src/editor/lock.ts`). A duplicate of a locked layer is unlocked, as in Photoshop. PSD
  writes and reads the lock as Photoshop's lock all (`protected`: transparency, composite
  and position). Acceptance (`tests/layer-lock.test.ts`): `a locked layer refuses a pixel
edit, delete, merge and opacity and says so`, `lock is one undo step and a duplicate is
unlocked`, `a layer in a locked group is locked`, `a locked layer refuses a brush stroke
on the canvas`, `PSD keeps the layer lock`.

- **Several layers** (Beta, 2026-12-30; P3 of the Move tool proposals, as in Photoshop and
  Affinity). Beside its active layer the picture keeps which layers are chosen with it
  (`PictureDoc.chosen`: their ids and the active layer's; `several`: the layers, or null for
  one). The choice belongs to the session: it is not saved and choosing is no undo step. It
  holds only while the same layer is active, so whatever makes another layer active (a new
  layer, a merge, a plain click) leaves one layer chosen, and every tool that needs one layer
  goes on with the active one: the paint, retouch, fill and selection tools, Cut, Copy and
  Delete of pixels.
  - **Choosing in the panel:** a click on a row's name or thumbnail chooses that layer alone.
    Ctrl/⌘-click on the name adds the layer, which becomes active, or takes it out (the last
    one stays); Ctrl/⌘-click on the thumbnail still loads the selection. Shift-click on the
    name or the layer's thumbnail chooses the rows from the active layer to it; the active
    layer stays, so the next Shift-click measures from it again. A folded group's row stands
    for its layers.
  - **By keys:** when the keyboard brought the focus to the list (after a click the arrows still
    nudge), the Up and Down arrows choose the next row, with Shift the rows from the active
    layer to it. Ctrl/⌘+Enter on a name adds it or takes it out, Shift+Enter chooses to it.
  - **By touch** (Beta, 2026-12-30): a finger held on a row's name or thumbnail
    (`@gladoffice/ui/long-press`) adds the layer or takes it out, as Ctrl/⌘-click on the name
    does; lifting it changes nothing more, and no context menu opens. While several are chosen a
    tap does the same; with one left a tap chooses one again. A finger that moves first scrolls.
    The eye, the lock, a group's arrow, a mask's thumbnail and a double tap (Rename) stay as they
    are, and so do mouse and pen.
  - **On the canvas** (Move, no selection, nothing pending): Shift-click adds the layer
    Auto-select finds, or takes out a chosen one; Shift-drag moves all of them straight. A
    press on a chosen layer keeps them all for the drag; a click there without a drag chooses
    it alone. A press where no layer shows keeps the choice and drags it.
  - **Auto-select group** (a checkbox in Move's options while the picture has a group; for the
    session, off at first): a press picks the outermost group of the layer it finds.
  - **A group counts as its pixel layers** for Move and what follows from it, a group alone too
    (Move said that it has no pixels). A chosen layer in a chosen group counts once.
  - **On all of them, each one undo step:** Move, nudges and the free transform with its flips
    and turns, about the box round them all; an Alt-drag's copies; Align, to the selection's
    box, else to the box round them all (one layer: to the canvas), a group as one;
    **Distribute horizontally** and **vertically** (two buttons after Align, from three layers
    or groups on): the first and the last stay and the gaps between become equal; Duplicate
    layer (also Ctrl/⌘+J without a selection), each copy above its original; Delete layer;
    Ctrl/⌘+G, into one group at the topmost one's place; the eye and the lock of a chosen row;
    Opacity (the digit keys too) and Blend mode. With a selection, Move and the transform move
    the selected pixels of each; a shape or text layer the selection touches asks to be
    rasterized first, one it does not touch stays as it is.
  - **Locked layers stay put:** they are left out and the notice says "The layer is locked."; a
    group with a locked layer in it is not deleted. When all are locked nothing happens.
    Deleting never takes the last pixel layer.
  - **Disabled with several chosen**, as they are for one layer: Move up and down, Merge down,
    Add mask, Layer style, Ungroup, Rasterize, Warp, Remove background, Smart Upscale &
    Enhance, the Auto commands, the adjustments and the filters. A new adjustment layer goes
    above the active layer.
  - **Live pixels:** the ways of one layer (Tools › Move). The fast way draws the moved layers
    and the runs of layers between them in order; a layer in groups that pass everything
    through counts as plain.
  - **Accessible:** both lists are grids (`role="grid"`, `aria-multiselectable`), each row with
    `aria-selected`. A chosen row looks as an active one; among several the active one has a bar
    at its start.
  - **For the assistant, the command line and MCP:** `layers`, a list of indices, instead of
    `layer` in `move`, `transform`, `alignLayer`, `duplicateLayer`, `deleteLayer`,
    `groupLayer` and `setLayer`, and `distributeLayers {axis, layers}`. They run the same code; a
    locked layer among them is refused by its number, as for one. `image_read` marks the layers
    chosen with the active one with +.
  - **Loading:** choosing, the common frame and its parts load with the Move tool or the first
    such click (`src/layers/several.ts`, `src/editor/several.ts`); the first open gains the
    field and the hooks.
  - Acceptance (`tests/several-layers.test.ts`): `Ctrl/⌘-click adds a layer or takes it out,
Shift-click chooses a range`, `arrows with Shift choose rows once the keyboard brought the
focus`, `another active layer ends the choice, and undo brings it back`, `Shift-click with
Move adds a layer and a drag moves all in one undo step`, `a click on a chosen layer chooses
it alone, a drag from it moves all`, `a held finger adds a layer or takes it out, and a tap does
while several are chosen`, `Auto-select group moves the group`, `a run of nudges
moves all in one undo step`, `the free transform scales all about their common box`, `an
Alt-drag moves copies, one undo step with them`, `locked layers stay put`, `Align and
Distribute move the chosen layers`, `delete, duplicate, group, hide, opacity and blend act on
all in one undo step`, `what is for one layer is disabled`; (`tests/move-live.test.ts`) `a
drag of several shows them at the pointer, the layer between in its place`;
    (`tests/agent-several.test.ts`) `layers takes several in one step`, `a wrong list is
refused`; E2E (`e2e/web/image-editor-several-layers.spec.ts`): `Shift-click chooses two
layers and one drag moves both`, `a held finger and a tap choose several layers`.

### Shape layers (owner, 2026-11-23; Photoshop's and Photopea's shape layers)

A shape layer is a pixel layer whose pixels are always drawn from a vector source, as a text
layer's are from its text: compositing, blend modes, opacity, masks, lock, layer styles,
thumbnails, the history's tiles, export and the AI see its pixels unchanged.

- **Model** (`src/shape/model.ts`, pure, loaded with the shape tools): `Layer.shape` holds the
  geometry in picture pixels (a rectangle, a rounded rectangle with its corner radius or an
  ellipse by its box; a polygon by its box and sides, a star by its box and points; a line
  or an arrow by its two ends and its width; or a general `path`: subpaths of Bézier anchors,
  the Pen's `Anchor`, each open or closed), its `fill` (`#rrggbb` or none) and its `stroke`
  (`{color, width}` or none; no dash). It is drawn onto a picture-sized buffer by the lasso's
  polygon rasteriser (`lassoMask`, non-zero, antialiased; the subpaths of a path are filled
  together as a union, so a hole in a compound path from another program fills): the fill
  inside, then the stroke over it, the stroke of a closed shape lying inside its edge (as the
  former Outline did) and the stroke of an open path centred on it. Line and arrow are their
  outline filled. The source is plain data (structured-clone safe) and never changed in
  place: every change sets a new one, so steps and duplicates share them safely.
- **Tools** (Paint tools › Shapes): each drag of a shape tool makes its own new shape layer
  above the active one, named after the shape and a number (Rectangle 1, Rectangle 2…; the
  late string `shapeLayerName`), as one undo step named after the shape, and makes it
  active. The selection is not used and a locked active layer does not stop it (Lock).
  The Pen's options get **Make shape** (`data-pe-pen-shape`, one step "Make shape"): the
  work path becomes a new shape layer named Shape 1…, a closed path filled with the
  foreground colour, an open path stroked (centred) with the brush's size in the foreground
  colour and no fill; the work path is then done. The Pen does not edit a shape layer's
  points (Ctrl/⌘-drag keeps to the work path): a shape layer's geometry changes by Move and
  free transform, which suffice for Alpha (decided by cost, 2026-11-23).
- **The options bar edits the active shape layer:** with a shape tool chosen and a shape
  layer active (its pixels the target), Fill, Stroke, their colours, Width, Radius, Sides and
  Points show that layer's values (from the moment it becomes active) and a change redraws
  it, one undo step "Edit shape" for each change, a run of changes less than a second
  apart (a held spin button, colours dragged in the picker) joining one step, as nudges
  do. The tool takes the values for its next shapes too. Which fields show follows the
  layer's kind (Radius for a rounded rectangle, Sides for a polygon, Points for a star,
  Width without Stroke for a line); for a path none of these three. A locked layer refuses.
- **Move and transform keep the geometry:** the Move tool on a shape layer without a
  selection (a drag or arrow-key nudges) moves the pixels as before while dragging and on
  release redraws the layer from its moved geometry, crisp, in the same one undo step
  (Move), which brings back the old geometry and pixels. A free transform (Ctrl/⌘+T, the
  Transform button, the flips, the rotations, Rotate by angle) on a shape layer without a
  selection maps the geometry through the frame's quad on Apply and redraws it: a pure
  scale and move of a rectangle, rounded rectangle or ellipse keeps its kind (a rounded
  rectangle its radius), as does an unflipped one of a polygon or star and a uniform one of a
  line or arrow (its width scaled); anything else turns the shape into a `path` whose anchors
  and handles are mapped (through the homography). The stroke's width stays. With a
  selection, Move and the transform move the selected pixels and the layer is rasterized in
  that step (as any edit without a question below).
- **Rasterizing:** a press of a tool that changes pixels (the tools of the Lock check:
  brush, eraser, smudge, the brush-like tools, bucket, gradient, the healing tools, patch,
  content-aware fill, and Move with a selection) on a shape layer asks first, in the
  editor's centred question (`Question.svelte`, the Edit image modal's Discard question
  generalised): "This shape layer must be rasterized before proceeding. Its shape will no
  longer be editable." with **Cancel** and **Rasterize** (the primary, focused; Enter
  rasterizes, Escape cancels). Rasterize is one undo step "Rasterize layer" (undo brings the
  shape back); the press itself paints nothing (as in Photoshop), the next press paints. Fill commands use the same question (Busy). Every
  other pixel edit of a shape layer without a press (filters, adjustments, warps, Delete,
  Cut, Apply mask, Merge down into it, the Pen's Stroke path, the AI's
  ops) rasterizes it in its own undo step: `PictureDoc.begin` drops the layer's shape (or a text layer's source) when
  the edit's step is made and the step brings it back on undo (one place, as the lock).
  Changing the picture's size (crop, image and canvas size, rotate the image) rasterizes
  the shape layers in that step too, except a resize by the same factor on both sides (Image
  size with its proportions kept, Smart Upscale): it scales each shape's geometry and stroke
  width with the picture, in the same step, and the layer stays a shape (owner decision,
  2026-12-03; `resizeUniform`, `src/size/resize.ts`). Painting the layer's mask is not a pixel edit of the
  shape.
- **Layer › Rasterize layer** (`data-command="image.layer.rasterize"`, the menu bar's
  Layer menu, after Image): enabled when the active layer is a shape or a text layer; it
  drops the shape (or the text's source) and keeps the pixels, one undo step "Rasterize
  layer". A rasterized text layer is no longer reopened by the Text tool.
- **Layers panel:** a document with a shape layer uses the layer model's panel (as one
  with a blend mode does); a shape layer's row has a small shape badge (lucide Shapes,
  `data-pe-shape-badge`, title "Shape layer") after its name; the thumbnail is its pixels.
  Blend mode, opacity, lock and Layer style work on it as on any pixel layer. A duplicate
  of a shape layer is a shape layer.
- **PSD:** a shape layer is written as a Photoshop vector shape layer: `vectorFill` (its
  fill's solid colour, or the stroke's when it has no fill), `vectorStroke` (`fillEnabled`,
  `strokeEnabled`, `lineWidth` in pixels, the stroke colour, `lineAlignment` the stroke's
  Align for a shape whose subpaths are all closed, centre otherwise; read back as the
  stroke's Align on a closed shape), `vectorMask` (its Bézier
  subpaths in pixels, non-zero) and, for a rectangle, rounded rectangle and ellipse,
  `vectorOrigination` (Photoshop's live shape: its type, box and corner radii), with its
  drawn pixels as the layer's image so every reader shows it. Reading a PSD layer with a
  vector mask and a solid vector fill or stroke (ours or Photoshop's) gives a shape layer:
  a live rectangle, rounded rectangle (equal radii) or ellipse origination untransformed
  gives that kind, anything else a `path` (a polygon, star, line or arrow comes back as a
  path that draws the same); its pixels come from the file, or are drawn when the file has
  none. Gradient or pattern fills, an inverted vector mask or one that starts with all
  pixels are read as pixels only, as before. A PSD larger than 4096 px, scaled down as it
  opens, opens its shape layers as pixels. Other formats save the visible result.
- **Stroke Align** (Beta proposal P6, owner, 2026-11-26; in Alpha, owner decision 2026-12-10; Photoshop's stroke options'
  Align): a closed shape's stroke lies inside its edge (the default), centred on it or
  outside it (`ShapeSource.stroke.align`, absent for inside); an open path's stroke stays
  centred. The options bar shows Position (the Layer style stroke's own strings: Inside,
  Center, Outside; `data-pe-shape-align`) after Width while a stroke is on, for every shape
  tool but Line and Arrow and for a path shape layer none; a change redraws the active shape
  layer in the Edit shape step. The AI's `editShape` takes `strokeAlign`. Acceptance: `a closed shape's stroke lies inside,
centred on or outside its edge as Align says`.
- **Stroke Caps, Corners and Dashes** (Beta proposal P6, the rest): `stroke.cap` (butt,
  round, square: how an open path and each dash ends), `stroke.join` (miter, round, bevel:
  how the stroke turns a corner; a miter longer than 4 stroke widths becomes a bevel, as in
  Photoshop and SVG) and `stroke.dash` (dash and gap lengths in stroke widths, as Photoshop's
  dash set). Round, round and solid, what shapes drew before, are the defaults and are not
  written. The options bar shows Caps, Corners and Dashes (Solid, Dashed `[4, 2]`, Dotted
  `[0, 2]`: zero-length dashes with round caps; `data-pe-shape-caps`, `-corners`,
  `-dashes`) while a stroke is on, for every shape tool but Line and Arrow; a change redraws
  the active shape layer in the Edit shape step. PSD writes `lineCapType`, `lineJoinType`
  and `lineDashSet` (round and solid when unset) and reads them back. The AI's `editShape`
  takes `strokeCap`, `strokeJoin` and `strokeDash` (`[]` is solid). Acceptance: `a
stroke's caps, corners and dashes draw as Photoshop's`.
- **Budgets:** the model, the shape layer operations and the PSD mapping load with the
  shape tools, the Pen's Make shape, a document that has a shape layer, or the PSD worker;
  the first open gains only the hooks: `begin`'s drop, the Move tool's call into the shape
  module once it is loaded, the press check beside the lock's and the Layer menu's button.

Acceptance (`packages/image-editor/tests/shape-layers.test.ts`): `the shape model draws the
fill inside and the stroke inside a closed edge, centred on an open path`, `a shape drag
makes a new shape layer each time`, `changing the fill redraws the layer in one undo step`,
`moving a shape layer moves its geometry`, `a free transform maps the geometry`, `a pixel
tool asks to rasterize and Rasterize is one undo step`, `a filter on a shape layer
rasterizes it in the same step`, `Layer › Rasterize layer turns a shape or text layer into
pixels`, `Make shape turns the work path into a shape layer`, `a shape layer row has the
shape badge and its blend mode and opacity work`, `export renders shape layers`;
(`tests/shape-psd.test.ts`) `PSD keeps shape layers as vector shape layers`, `a vector
layer without pixels opens drawn from its path`; E2E (`e2e/web/image-editor-shapes.spec.ts`):
`two rectangles make two shape layers; one's fill changes, it moves and is
rasterized`.

### Layer styles (audit P8)

Non-destructive effects on a pixel layer (a text layer is one): the layer's pixels never
change, the effects are drawn from them each time the picture is composited, and they follow
every later edit of the layer. No switch: they ship in Alpha (owner decision, 2026-11-19),
in the editor's existing Layers panel; the code (`src/layers/style.ts`, the dialog) loads
when a layer first gets a style or a file with styles opens.

- **The four effects** (`Layer.style`; any of them, each on while it is present):
  - **Drop shadow** `{color, opacity, angle, distance, size}`: the layer's shape in `color`
    (default `#000000`), `opacity` 0–100 % (75), moved `distance` 0–200 px (5) away from
    the light at `angle` −180° to 180° (120: the light comes from the upper left, the shadow
    falls to the lower right, as in Photoshop), softened by `size` 0–100 px (5).
  - **Stroke** `{color, size, position, opacity}`: an outline `size` 1–50 px (3) wide in
    `color` (`#000000`), `position` `outside` (default), `inside` or `center` of the
    shape's edge, `opacity` 0–100 % (100). The edge is where the layer's alpha crosses half;
    the outline follows it at a true distance (round corners outside), antialiased.
  - **Outer glow** `{color, opacity, size}`: the shape softened by `size` 1–100 px (10)
    round the layer in `color` (`#ffffbe`), `opacity` 0–100 % (75), drawn under it.
  - **Colour overlay** `{color, opacity}`: the layer's colours replaced by `color`
    (`#ff0000`) at `opacity` 0–100 % (100), its alpha kept.
- **Order** (bottom to top): drop shadow, outer glow, an outside stroke (or the outer half
  of a centre stroke), the layer with its colour overlay, an inside stroke (or the inner
  half). The shape is the layer's alpha times its mask; the styled layer is then composited
  with the layer's blend mode and opacity (the mask is already in it). A hidden layer draws
  no effects. Groups and adjustment layers have no style.
- **Layers panel:** a **Layer style…** button in the actions row, for a pixel layer;
  a styled layer's row shows a small "fx" button that opens the same dialog. The actions-row
  button shows the same italic "fx" mark as the row's badge, in the 14 px icon slot, never a
  sparkle (which reads as AI). Both buttons keep the layer chosen at the click
  (`Layer style applies to the layer chosen before the dialog loads`). The button opens the **Layer style** dialog
  beside the canvas: the four effects, each a checkbox with its fields (colour, sliders with
  numbers, the stroke's Position select), Preview (on), Reset, Cancel and OK, as the
  adjustment dialogs. With Preview on the canvas follows the values; OK is one undo step
  named Layer style (nothing when the values did not change); Cancel or Escape leaves the
  layer as it was. On a phone, opening it (as any dialog beside the canvas) closes the Layers
  sheet, which would cover it.
- **Other operations:** Duplicate copies the style; Merge down draws the upper layer's
  effects into the layer below (the result keeps the look); Apply mask keeps the style; the
  thumbnails show the layer's own pixels.
- **Files:** PSD keeps the four effects both ways as Photoshop layer effects (ag-psd's
  `effects`: `dropShadow`, `stroke`, `outerGlow` and `solidFill`, the first of each, with
  the fields above; for a new effect other fields as Photoshop's defaults), the layer's pixels
  unbaked and the flattened picture with the effects drawn. An opened layer's or group's effects go
  back as they were read, with only what was changed since (`effectsToPsd`): choke, noise, blend
  mode, global light, effects that are switched off and those we do not draw (inner shadow, bevel,
  satin, gradient overlay, a second one of a kind) stay, and the notice names those not drawn. An
  angle set here no longer follows the global light. A shown effect with a pattern is still lost, and
  named. Every other format saves the visible result.
- **Agent:** `layerStyle {layer?, dropShadow?, stroke?, outerGlow?, colorOverlay?, remove?}`
  (group `layer`): each effect given is set (fields left out keep the layer's current values
  or the defaults above; `{}` turns it on with them), `remove` lists effects to take off; one
  step. `image_read` lists a layer's effects ("style drop shadow, stroke"). The CLI and MCP
  run it too (PSD keeps it; the other formats save the result).
- **Cost:** the effects are drawn only for the box being composited, grown by their reach
  (shadow distance and size, glow size, stroke size), with three box passes for the
  softening and a linear-time distance transform for the stroke, so a stroke while painting
  redraws only round the brush.

Acceptance (`packages/image-editor/tests/layer-style.test.ts`):

- `a drop shadow falls away from the light, softened, under the layer`
- `an outside, inside and centre stroke follow the edge at their width`
- `an outer glow lies round the shape and a colour overlay recolours it, keeping its alpha`
- `the style follows a later edit of the layer and composites with the layer's opacity and mask`
- `the layer style dialog previews, applies as one step and cancels`
- `the Layer style button opens the dialog and closes the Layers sheet over it`
- `the Layer style button shows the row badge's fx mark, not a sparkle`
- `duplicate keeps the style and merge down bakes it`
- `PSD keeps drop shadow, stroke, outer glow and colour overlay`
- `layerStyle sets and removes effects through the agent, and image_read lists them`
- E2E (`e2e/web/image-editor-layers.spec.ts`): `a stroke and a drop shadow from the layer
style dialog show on the canvas and undo in one step`

### More selection tools

- **Quick selection** (Select group, W; first in the group): painting with a round brush
  (Size) grows the selection from the painted pixels over neighbouring pixels of similar
  colour and stops at edges (region growing over the flattened picture or the layer, the
  threshold following the colours under the brush); Alt subtracts; **Sample all layers**.
- **Select subject** (Select menu, and a button in the Select group's options): runs the
  Remove background model (the existing cut-out, loaded as it is today) on the visible
  picture and makes its mask the selection. No picture changes. The notice says "Finding
  the subject…" (painted first), and "Loading the model… 40%" while the model and its
  runtime download; beside it **Cancel**, and Escape, stop it (long actions, owner
  2026-11-13): the cut-out's worker is terminated (`findSubject`'s signal), the notice
  clears, and the selection and the history stay as they were. A failed download (offline,
  a host error) says so in the notice with Smart Upscale's words ("The model could not be
  downloaded. Check the connection and try again."; `downloadFailedText`,
  `@gladoffice/cutout/subject`), and choosing Select subject again tries again; any other
  failure says "The subject could not be found." (acceptance: `Select subject says a failed
download failed, so choosing it again retries`). Blur Background's subject search says the
  same.
- **Pen** (a new group, P, after Text): clicks add corner points, click-drag adds smooth
  points with handles; Alt-drag breaks a handle; a click on the first point closes the
  path; Ctrl/⌘-drag moves a point or handle; Backspace or Ctrl/⌘+Z removes the last point (Ctrl/⌘+Shift+Z puts it back); Escape
  ends the path open. Options: **Make selection** (Enter), **Fill path** (foreground),
  **Stroke path** (the brush's size and the foreground), **Make shape** (a new shape layer
  from the path; Layer model › Shape layers). One work path at a time; it is
  not saved with the file.

### Warps

- **Mesh warp** (Move tool options: Warp; Ctrl/⌘+Shift+R): a grid of 3 × 3 patches (4 × 4
  points; Grid: 2, 3, 4 or 6 patches a side) over the selection's box or the layer; dragging
  a point bends the picture (bicubic patches, sampled bilinearly); Enter applies, Escape
  cancels; Ctrl/⌘+Z steps back the last point drag, then cancels (a new Grid starts the
  points, and their adjustments, again).
- **Liquify** (Filter menu, Ctrl/⌘+Shift+X): a full-canvas mode on the active layer (or the
  selection) with tools Push, Twirl, Pucker, Bloat and Reconstruct, each with Size and
  Strength; it keeps a displacement field at a quarter of the resolution and redraws the
  preview each frame; OK applies (bilinear), Cancel leaves the layer; Ctrl/⌘+Z steps back
  the last stroke (the last 20 are kept), then cancels.
- **Smudge feel:** the smudge samples its carried colour at sub-pixel positions, dabs at an
  eighth of the size, and has **Finger painting** (starts with the foreground colour); the
  four-corner warp keeps straight lines straight (it is a homography, as before) and gains
  the frame's edge handles (scale one side).

### Text

- **Vertical text:** an orientation toggle in the Text options; columns run top to bottom,
  the lines right to left; Latin letters stay upright (`writing-mode: vertical-rl`,
  `text-orientation: mixed`) as the browser sets them.
- **Effects:** Stroke (width 0–250 px, Photoshop's largest, so a stroke scaled with the picture keeps its width when drawn again and in a PSD; colour) and Shadow (offset x and y, blur, colour,
  opacity), set in the Text options and drawn when the text is committed.
- **Runs in vertical text** (2026-11-23): each piece is drawn in its run's font, size and
  colour; a column is as wide as 1.25 times the largest size in it, the columns placed
  from the right one after the other, and an underline runs down the left of its piece.
- **Type on a path** (Beta proposal P8, owner, 2026-11-26; in Alpha, owner decision 2026-12-10; Photoshop's text on a path):
  with the Text tool, a click within 4 screen px of the active work path (Paths panel) or of
  a path shape layer's outline starts a text that runs along that path; anywhere else Text
  starts a point text as before. The text keeps a copy of the path
  (`TextSpec.path = {path: PenPath, offset}`, `offset` the px along the path where the text
  starts, the click's foot on it), so editing or deleting the source path later leaves the
  text as it is. It is one line: Enter commits it (Ctrl/⌘+Enter as in point text; not while an input
  method is composing), and a paste's line breaks become spaces; each character is
  placed by its advance along the flattened path, its baseline on the path and turned to
  the path's direction at the character's middle; characters past the path's end are not
  drawn (Photoshop hides them too), and on a closed path the text wraps once round. Runs,
  colour, stroke and shadow draw as for point text; vertical orientation and underline are
  ignored on a path. Editing reopens the same live box above the path's start (the
  characters edit as a line there and are laid on the path when committed), and Move moves
  the text with its path (`textAt` translates `path` with the lettering and keeps `offset`);
  a free transform draws the text and its path through the text's transform. PSD: the text is written as
  pixels with its text record as point text, and each text's path (moved with its lettering) is kept
  in a GladOffice element of the file's XMP (`gladoffice:texts`, URI-encoded JSON by layer
  id: `{ path?, frame?, shadow? }`), so the text reopens on its path here; a missing or damaged record opens the texts as
  point text. Photoshop's own text-on-path record lives in the type engine data, which
  ag-psd reads (`textPath`) but cannot write, so Photoshop sees point text. A Photoshop text on a
  path opens on its path (Beta, 2026-12-30): its Bézier segments and where the text starts on them;
  one on the path's other side (Flip) opens as point text, as we do not draw it. Where Photoshop's
  text ends before the path does, that end is not kept. It stays as
  Photoshop drew it until its text or style is changed, and is saved with its path in our record. The AI's `text` op takes
  `path` (`[x, y]` points, a polyline) and `pathOffset`. Acceptance: `characters on a path
follow its direction and stop at its end`, `a click on the work path with Text starts text
on the path`, `a text on a path is drawn a character at a time along it, and moves with Move`, `a Photoshop text on a path opens on its path, and keeps it when it is saved`, `the text op
types on a path given as points from an offset`, `a text on
a path reopens on its path from a PSD`, `a damaged GladOffice record in a PSD's XMP opens the
texts as point text`, `Enter commits a text on a path`, `Enter in point text is the box's own new
line`.
- **Paragraph text** (Beta proposal P9, owner, 2026-11-26; in Alpha, owner decision 2026-12-10; Photoshop's paragraph type): a
  drag with the Text tool (farther than 4 screen px) draws a frame, and the text typed in it
  wraps at the frame's width; a click still starts point text. The Text tool decides on
  release (a dashed frame shows while dragging), so its box opens when the press ends. The
  frame is
  `TextSpec.frame = {width, height}` in px from the text's place (`x`, `y`), each at least
  one character of the size. Lines break at spaces, and anywhere inside a word longer than
  the width and between CJK characters (the browser's `overflow-wrap: anywhere` in the live
  box; `layoutLines` the same when drawing, so box and drawing break alike); Enter still
  starts a new paragraph. Lines whose bottom falls below the frame are not drawn, as in
  Photoshop (the live box shows them past its bottom edge, so nothing typed is lost). Vertical paragraph text wraps at the frame's height into more columns, from the right:
  its place (`x`) is the frame's right edge and the frame runs left from it (a drag's right
  side), its width handles sit on the left edge (Left widens it), sideways Latin runs break
  between words, and inside a word longer than the frame is high (`a sideways word longer than a
vertical frame is high breaks inside, as in the box`), and columns past the frame's left edge are not drawn (the first column always is). A vertical
  frame is at least a column wide and a character deep (`frameMin`; a horizontal one a character
  wide and a line deep), for a drag and for the handles. Acceptance: `a vertical paragraph frame
narrower than a column still draws its first column`, `a narrow vertical drag makes a frame at
least a column wide`. A vertical paragraph
  text is saved to PSD as point text with its frame in the GladOffice XMP record (`gladoffice:texts`,
  below), so it reopens here as a paragraph; Photoshop shows the pixels as drawn and re-flows
  the text into one column when it is edited there (Photoshop's vertical box text is a later step).
  Acceptance: `PSD round trip keeps a vertical paragraph text's columns`. Runs,
  effects, Move, free transform and editing again work as for point text (`textAt` keeps
  `frame`); the live box opens at the frame's size. While the box is open (a new
  paragraph text, or one opened again), handles on its right edge, bottom edge and corner
  (`data-pe-text-handle` e, s, se) resize the frame by dragging, at least a character of the
  size each way; the box keeps the focus, and the new frame is drawn when the text is
  committed. The handles are in the Tab order after the box (named Width, Height, and both);
  on a focused handle the arrow keys resize the frame by 1 px (10 with Shift), the right edge
  with Left and Right, the bottom with Up and Down, the corner with all four, and the box
  stays open while the focus is on a handle. For a screen reader a handle is a slider that says
  the frame's size; its keys never move a selection or choose a tool, and Escape drops the text
  as in the box (`a paragraph box's handles keep their keys from the selection and the tools, and
say the frame's size`). A transformed paragraph text shows no handles (its frame changes with Free
  transform). PSD: a paragraph text is written as Photoshop's box text (`shapeType: 'box'`,
  `boxBounds` the frame) and a box text is read back with its frame, so it wraps in both
  programs. The AI's `text` op takes `width` and `height` (both or neither) for paragraph
  text. Acceptance: `a dragged Text frame wraps the text at its width`, `lines below a
paragraph frame are not drawn`, `PSD round trip keeps a paragraph text's frame`, `the text
op makes paragraph text with width and height`, `a dragged Text frame opens a box at its width,
and the text keeps the frame`, `a paragraph box's handles resize its frame, and a reopened
text shows them`, `a paragraph box's handles resize its frame with the arrow keys and keep the box
open`, `vertical paragraph text wraps at the frame height into columns from the right`, `a
vertical paragraph frame runs left from its right edge, its width handles on the left`. Built so far (branch feat/beta-image-move-proposals): wrapping
  and the frame's height in the drawing (`drawnLines`), vertical text too; the Text tool's drag, the live box at
  the frame's size and its handles; the AI's
  `width` and `height`; PSD box text (`boxBounds` `[0, 0, width, height]` from the
  transform's origin at the frame's top-left; to be checked in Photoshop).
- **Warp Text** (Beta proposal P7, owner, 2026-11-26; in Alpha, owner decision 2026-12-10; Photoshop's Warp Text): a Text
  options button (Warp text…, `data-pe-warp-text`, shown while a text layer that is not on a path is active and no box
  is open: it acts on the layer) opens a small dialog, previewed live on the canvas as the filter dialogs are
  (Preview box, Reset; the layer keeps its pixels until OK, which redraws the text as its own
  `textStyle` step, never joined to a restyle just before and none when the warp is unchanged;
  Cancel leaves it as it was; `WarpPreview` over the adjustments' `Session`: the unwarped
  lettering and its box are drawn once, the warp runs in the frame, at most once a frame, into
  the session's reused picture, and nothing shows once the dialog is closed) with Photoshop's styles (None, Arc, Arc Lower, Arc Upper, Arch, Bulge, Shell
  Lower, Shell Upper, Flag, Wave, Fish, Rise, Fisheye, Inflate, Squeeze, Twist), Horizontal
  or Vertical, Bend and Horizontal and Vertical Distortion (−100 to 100 %, Photoshop's
  ranges and defaults: Bend 50, the distortions 0). The text stays editable: the warp is
  `TextSpec.warp = {style, bend, h, v, vertical?}`, and the lettering is drawn as before and
  then mapped through the style's envelope over the lettering's box, sampled bilinearly
  with the Mesh warp's sampler (one envelope function a style, `src/text/warp.ts`, each a
  map from the unit box to the warped one; the distortions add Photoshop's perspective in
  x and y). The live box shows the text unwarped while it is open, the warped lettering
  hidden, as Photoshop does. A paragraph text, a text on a path and a vertical text warp
  the same way over their lettering (Photoshop allows warp on point and paragraph text; on
  a path the style is ignored, as Photoshop disables it). Move, Free transform and runs work
  as before; the warp bends the lettering along its own axes, over its whole box (a part off
  the canvas too), and the text's transform comes after (`warpInto`; decision 2026-12-31), as in
  Photoshop. PSD: written and read as
  ag-psd `warp` (`style`, `value` the bend, `perspective` and `perspectiveOther` the
  distortions, `rotate` horizontal or vertical), so Photoshop shows the same text warped,
  and our envelopes are compared with Photoshop's renders by hand (to be checked). A Photoshop
  warp we do not draw (Custom, Cylinder) opens unwarped and is kept as read (`TextSource.psdWarp`)
  and written back while the text is not redrawn; a redraw here drops it, as the drawing has none. The
  AI's `text` and `editText` take `warp {style, bend?, distortH?, distortV?, vertical?}`
  (`vertical`: the Vertical choice); `style: "none"` removes it. Acceptance: `each warp style moves the
lettering as its envelope says`, `a warped text reopens unwarped in its box and is warped
again on commit`, `PSD round trip keeps a text's warp`, `PSD round trip keeps a Photoshop warp we do not draw
while the text is not redrawn`, `the text op warps text, and editText changes or removes
the warp`, `the Text options' Warp text dialog warps the active text layer, and None takes it off`,
  `a warped text is drawn through its warp and keeps it when edited`, `a turned text is warped
along its own axes, as Photoshop does`, `a warped text partly off the canvas keeps its envelope`, `Warp text previews live on
the canvas and changes the layer only on OK`, `the warp preview warps once a frame however many
values come in`, `a warp preview that is ready after Cancel shows nothing`, `Warp text OK is its own
step, and none when the warp is unchanged`, `Warp text is not offered on a text on a path`. The envelopes are our own
  approximations of Photoshop's; matching its renders is to be checked by hand.

### More adjustments and filters

- **Adjustments** (Image menu, and as adjustment layers): **Levels** (Ctrl/⌘+L from now on;
  black, grey and white input points over the histogram, output range, channel),
  **Colour balance** (Ctrl/⌘+B; three sliders for shadows, midtones and highlights,
  Preserve luminosity), **Black and white** (six colour sliders, Tint), **Threshold** (a
  level over the histogram), **Gradient map** (the foreground-to-background gradient or a
  two-colour one, Reverse). Same dialog behaviour as Adjustments above.
- **Filters** (a **Filter** menu beside File, after Image; Ctrl/⌘+Alt+F repeats the
  last one): **Gaussian blur** (radius 0.1–250 px), **Unsharp mask** (amount, radius,
  threshold), **Add noise** (amount, Uniform or Gaussian, Monochromatic), **Reduce noise**
  (strength, Preserve details: an edge-keeping smoothing), **Pixelate** (cell size). Each a
  dialog with Preview, OK as one undo step, on the active layer inside the selection. On a
  layer over one megapixel shown below 100 % (usability review, 2026-11-13) the preview runs
  on a copy scaled to the zoom (the pixel sizes, radius and cell size, scaled with it) and
  is drawn back at the layer's size, so a 4000 × 3000 photo follows the slider; OK sets the
  busy state, waits for it to paint, then runs the filter on the full layer. The preview and
  OK run in a filter worker (Off the page, below).

#### Further adjustments (audit P10)

No switch: they ship in Alpha (owner decision, 2026-11-19). Each is an
`src/adjust/<name>.adjustment.ts` (a pure function of the pixels or a lookup table), a row of
the Image menu, a New adjustment layer entry and an `image_apply` op of the adjust group (its
fields from the definition), with the shared slider dialog (`Sliders.svelte`), which also takes
on/off boxes, colour pickers and a choice of part (an output channel or a colour range, each
part with the same sliders):

- **Photo filter** `{color, density, preserveLuminosity}`: each channel multiplied by the
  filter colour's (default `#ec8a00`, a warming filter), mixed in by Density 0–100 % (25);
  Preserve luminosity (on) adds back the luma the filter took. PSD: a photo filter layer.
- **Channel mixer** `{red, green, blue, monochrome}`: each output channel
  `{red, green, blue, constant}` (−200 to 200 %; the identity by default) is that mix of the
  source's channels plus the constant's share of white; Monochrome gives every channel the red
  output's mix. PSD: a channel mixer layer.
- **Selective colour** `{reds, yellows, greens, cyans, blues, magentas, whites, neutrals,
blacks, absolute}`: each range `{cyan, magenta, yellow, black}` (−100 to 100 %) changes the
  inks (1 − red, 1 − green, 1 − blue; black on all three) of the pixels in that range, by how
  much of the range each pixel is (reds: red the largest channel, by its lead over the middle
  one; yellows: blue the smallest, by the middle one's lead over it; and so on round the
  wheel; whites: by how far the smallest channel is above half; blacks: by how far the largest
  is below half; neutrals: what is neither saturated nor at the ends). Relative (default)
  changes an ink by that share of what is there, Absolute adds it. PSD: a selective colour
  layer.
- **Temperature and tint** `{temperature, tint}` (−100 to 100): Temperature raises red and
  lowers blue (warmer) or the reverse, by up to 30 %; Tint lowers green (towards magenta) or
  raises it. A lookup table a channel. PSD: a Levels layer (Layer model › PSD).
- **HSL by colour** `{master, reds, yellows, greens, cyans, blues, magentas}`: each part
  `{hue (−180° to 180°), saturation, lightness (−100 to 100)}`; a pixel takes Master plus the
  share of each range its hue is in (full within 15° of the range's hue, 0°, 60° … 300°,
  fading out over the next 30°); greys take Master only. The shift is the Hue/Saturation
  dialog's. PSD: a Hue/Saturation layer with its colour ranges.

Acceptance (`packages/image-editor/tests/adjust3.test.ts`):

- `photo filter warms the picture and keeps its luma with preserve luminosity`
- `channel mixer swaps and mixes channels and makes a monochrome picture`
- `selective colour changes only the pixels of the chosen range, relative or absolute`
- `temperature warms or cools and tint shifts green and magenta`
- `HSL by colour shifts one hue range and leaves the others and the greys`
- `the slider dialog shows parts, boxes and colours and previews the values`
- `PSD keeps photo filter, channel mixer and selective colour layers`
- `the new adjustments are Image menu rows and image_apply ops`
- E2E (`e2e/web/image-editor-filters.spec.ts`): `photo filter from the Image menu previews,
applies and undoes`

#### Further filters (audit P10)

No switch: they ship in Alpha (owner decision, 2026-11-19). Each is an `src/filters/<name>.ts`
(a pure function of the pixels, as the other filters; the dialog runs it in the filter
worker, Off the page), a row of the Filter menu with
the shared filter dialog and its zoomed preview (the px fields scale with it), and an
`image_apply` op of the filter group:

- **Motion blur** `{angle, blurDistance}`: each pixel the average (colours weighted by alpha)
  of the pixels on a line through it, Distance 1–200 px (10) long at Angle −180° to 180° (0,
  horizontal; counter-clockwise); the edges repeat the border pixels. A running sum along
  each line keeps its cost the same at any distance (a pixel-by-pixel line at 150 px took
  over 30 s on a 1200 × 800 picture in WebKit).
- **High pass** `{radius}` 0.1–250 px (10): mid grey plus the difference from a Gaussian blur
  of that radius; flat areas turn grey, detail stands out (for sharpening on a layer set to
  Overlay).
- **Median** `{radius}` 1–50 px (2): each channel the median of the square of that radius
  round the pixel (a sliding histogram); removes specks and keeps edges.
- **Emboss** `{angle, embossHeight, amount}`: grey relief lit from Angle (135°): mid grey plus
  the lightness Height 1–10 px (3) towards the light minus that away from it, times Amount
  1–500 % (100).
- **Find edges** (no fields; acts at once, one undo step): each channel's Sobel gradient,
  inverted, so flat areas are white and edges dark lines in their colours.
- Alpha is kept by all but Motion blur, which blurs it with the colours.

Acceptance (`packages/image-editor/tests/filters2.test.ts`):

- `motion blur smears along its angle and not across it`
- `motion blur's cost does not grow with its distance`
- `high pass turns flat areas grey and keeps the edges`
- `median removes a speck and keeps an edge`
- `emboss lights edges from its angle on grey`
- `find edges makes flat areas white and edges dark`
- `the further filters are Filter menu rows and image_apply ops; find edges acts at once`
- E2E (`e2e/web/image-editor-filters.spec.ts`): `motion blur previews, applies and undoes`

#### Film grain and Vignette (owner decision, 2026-12-15; Alpha)

Two filters the Looks recipes use, also on their own: rows of the Filter menu with the shared
filter dialog (Film grain… right after Add noise, Vignette… right after Pixelate),
`image_apply` ops of the filter group (their fields from the definitions, as the further
filters), run in the filter worker. Both keep alpha, and Amount 0 leaves the pixels as they
are.

- **Film grain** `{amount, size, roughness, monochromatic}` (`src/filters/film-grain.ts`):
  Amount 0–100 % (25; at 100 % a midtone varies by about 24 levels, σ), Size 0.5–8 px (1.5),
  Roughness 0–100 % (50), Monochromatic (on). The grain is a blurred noise field: a random
  value a pixel (running on past the picture's edges), blurred with σ Size / 4 (the Gaussian
  blur's own blur), scaled back to unit spread and passed through a contrast curve (a blend,
  by how far Size is past 1 px, of the value and tanh(1.4 × value), scaled back to unit spread
  again) that gives the clumps the crisp edges of real grains; it has no grid in it. Grain over
  2 px adds grains of half its size at weight 0.8 (film has every size up to the largest; one
  size alone reads as a pattern), and Roughness mixes in a fine layer a pixel across (weight
  0.6 × Roughness, so 0.3 at the default). The sum is scaled back to unit spread, so Amount
  means the same at every size. The random values are a hash of the pixel's place and a fixed
  seed, so the preview, OK, a repeat and the tests give the same grain.
  It is weighted by the pixel's luma as on film: by 4·L·(1 − L) (L 0–1), strongest in the
  midtones and none in pure black or white. Monochromatic adds one grain to red, green and
  blue; without it each channel has its own. Size is a px field: the zoomed preview (and a
  caller such as Looks, on a thumbnail) scales it with the copy. Below one pixel the grain is
  a pixel's own value with its strength times the size, which is how averaging finer grain
  into one pixel weakens it. A reduced copy also passes `scale` (the zoomed preview passes its
  factor; an op has no such field): the grain's strength is then set to the spread the full
  picture's grain keeps when reduced by that much (the mean of blocks of 1 / scale pixels,
  measured on a patch of 24 × 24 blocks), so a reduced copy looks as the full picture would
  reduced.
  - **Large pictures:** the grain is made a band of rows at a time (about 2 million pixels
    a band, at least 64 rows), each band's noise running on past its top and bottom by the
    same margin as past the picture's edges, wider than the blur's kernel, and drawn from
    the same hash of the place, so the bands meet without a seam and the result is byte for
    byte the whole picture's at once. Its working memory is a band's two planes instead of
    several of the picture's size: on a 6000 × 4000 picture in Node
    (`bench/film-grain-large.ts`, 2026-12-15, a loaded machine) the process's peak 553 → 348
    MB at Size 1.5 and 632 → 352 MB at Size 8 in colour (the picture and its result are 192
    MB of that), the time the same within the machine's noise (7–11 s and 74–77 s).
- **Vignette** `{amount, size, feather, roundness}` (`src/filters/vignette.ts`): Amount −100
  to 100 % (40; above 0 darkens, below 0 lightens), Size 0–100 % (50), Feather 0–100 % (60),
  Roundness −100 to 100 (0). A pixel's distance r from the picture's centre is measured on an
  ellipse through the corners (r = 1 there): Roundness 0 follows the picture's aspect, 100 is
  a circle, negative values stretch it beyond the aspect. The vignette starts at r = Size and
  reaches its full strength over Feather (a smoothstep from Size to Size + Feather, at least
  0.01). The change is made in linear light (gamma 2.2), so the hue is kept and nothing is
  washed grey: a darkening multiplies each channel by 2^(−3 · Amount · f) (Amount 100 % takes
  three stops off at full strength), a lightening does the same to the distance from white.
  The result depends only on the distance, so it is symmetric about both centre lines and
  changes steadily towards the edge.

Acceptance (`packages/image-editor/tests/film-filters.test.ts`):

- `film grain is the same on every run and keeps alpha`
- `film grain is strongest in the midtones`
- `a larger film grain size makes larger clumps`
- `film grain on a reduced copy looks like the reduced picture`
- `film grain in bands gives the same bytes as the whole picture at once`
- `vignette darkens the corners, keeps the centre and is symmetric`
- `vignette darkens steadily towards the edge and keeps the hue and alpha`
- `a negative vignette lightens the corners`
- `amount 0 leaves the picture unchanged`
- `film grain and vignette are Filter menu rows and image_apply ops`
- E2E (`e2e/web/image-editor-filters.spec.ts`): `film grain and vignette apply from the Filter
menu`

#### Light and style effects (Beta, 2026-12-30)

Eight more filters, all procedural (no pictures, no models), at the end of the Filter menu's
filters, each with the shared dialog, an `image_apply` op of the filter group and the filter
worker. Each gives the same picture on every run: chance comes from a hash of the place, and
Variation (1–20) picks another set. All but Glitch keep the alpha; light is added in linear
light (gamma 2.2, `src/filters/light.ts`). Flare and Rainbow are of 2026-12-31.

- **Light leak** `{amount, size, angle, hue, variation}`: three soft patches and two narrow
  streaks of light on the side Angle names (0 right, 90 top), Size deep. Red fills up first,
  then green, then blue, so the colour goes from red over orange to near white; Hue turns it.
- **Flare** `{amount, placeX, placeY, size, angle, hue}`: a bright light at a place, with a warm
  glow, six fine rays, a long cold streak along Angle, a faint ring, and six discs on the line
  from the place through the picture's middle. Size is the glow's reach, Hue turns all but the
  white.
- **Rainbow** `{amount, placeX, placeY, size, angle, width}`: a bow whose top is at the place, red
  outside, violet inside, its ends faded out at the height of its middle, the sky inside a
  little lighter. Size is its radius, Width the band in % of the radius, Angle leans it (0
  upright).
- **Their place and handles.** `placeX` and `placeY` (−50 to 150 %, one decimal) are shares of the
  picture's width and height, so the light may lie outside it; Size is a share of its longer side.
  Nothing is in pixels, so the preview on a reduced copy and OK at full size are one picture.
  While the dialog is open and Preview is on, the canvas shows two handles joined by a line
  (`FilterDef.place`, `src/filters/PlaceHandles.svelte`, loaded with the filter dialog): the first
  lies at the place, the second is half of Size away and sets Size and Angle (for Rainbow it
  hangs from the bow's top towards its middle). They are for the pointer alone, hidden from a
  screen reader and the Tab key: each value they set is a field of the dialog.
- **Halation** `{amount, radius, threshold}`: what is lighter than Threshold (in linear light)
  glows round itself, a near and a far blur, in red with 0.3 green and 0.06 blue.
- **Halftone** `{cellSize, angle, inks}`: dots on turned screens, black at Angle, cyan −30°,
  magenta +30°, yellow −45° from it, or black alone. The dots' cover is the tone (the
  screen's own share of heights), so the picture seen from afar keeps its lightness.
- **Glitch** `{amount, variation}`: bands of rows in up to three clusters slip sideways, round
  the edge; red and blue part from green, further in the bands that slipped.
- **Pencil sketch** `{radius, amount, shading, monochromatic}`: the picture's lightness over its
  blurred own gives the lines; slanting strokes shade the dark parts, two layers of them in
  the darkest. The strokes have a size in the picture's pixels, so a preview passes `scale`.
  Without Monochromatic the picture's colours show, paler.
- **Comic** `{colorSteps, lineWidth, amount}`: Reduce noise twice, lightness in Color steps
  flat steps, stronger colour, and ink lines where a fine and a coarse blur differ.

Not made: flares and rainbows (they need a place in the picture, a handle on the canvas), double
exposure (two layers and Screen do it), pixel art (Pixelate and the Pixel art mode).

Acceptance (`packages/image-editor/tests/style-filters.test.ts`):

- `each gives the same picture on every run`, `all but Glitch keep the alpha`
- `light leak lights the side its angle names, red furthest in, and only ever adds light`
- `a flare is brightest at its place, with a streak along its angle, and only adds light`
- `a rainbow has its top at its place, red outside and violet inside, and fades at its ends`
- `flare and rainbow on a reduced copy look like the reduced picture`
- `the handles on the canvas and the fields set the same place, angle and size`
- (`e2e/web/image-editor-filters.spec.ts`) `rainbow: a drag of its handles on the canvas sets the
place, the size and the angle`
- `halation glows red round a light and leaves a picture without lights as it is`
- `halftone prints dots whose cover is the tone, white stays plain`
- `glitch moves whole rows and parts the colours; an even picture stays even`
- `pencil sketch draws a dark line at an edge on white paper`
- `comic flattens the tones to its steps and inks the edges`
- `the light and style effects are Filter menu rows and image_apply ops`
- E2E (`e2e/web/image-editor-filters.spec.ts`): `a pencil sketch and a glitch apply from the
Filter menu`

#### Blur Background and Remove Scratches & Dust (owner decision, 2026-12-10; Alpha, moved from Beta the same day)

Two photo fixes of the Beta plan (`docs/research/beta-plans/photo-ai.md`, rows 2 and 3) that
need no new model: Blur Background uses the shipped cut-out model, Remove Scratches & Dust is
classical image analysis plus the existing Content-aware fill. Both are Filter menu rows
beside their classical twins, dialogs with Preview, OK as one undo step on the active layer
inside the selection, and `image_apply` ops. Search commands also finds them by their aliases
(bokeh, portrait blur, depth of field; dust, scratches, old photo, film scan), English in every
language until their translation.

- **Blur Background…** (`data-pe-command-blurBackground`, right after Gaussian blur): the
  cut-out model (Select subject's worker, notice and download share; its Cancel and Escape
  stop it, nothing changes) finds the subject on the active layer's pixels, at most 2048 px a
  side; without a subject the notice says "The subject could not be found." and no dialog
  opens. The dialog then has **Blur** 0–100 px (20), **Feather** 0–20 px (4) and **Blur the
  subject instead** (off). The background is blurred with a lens blur: a flat disc of radius
  Blur, averaged in linear light (gamma 2.2) so a highlight spreads into a bright disc, over
  the background's pixels only, so the subject's colours do not bleed into a halo round it
  (the subject's pixels with Blur the subject instead); alpha is kept. A blur over 8 px runs
  on a copy reduced by a whole factor (the disc at most 8 px there) and is scaled back
  bilinearly. The mask, scaled to the layer and softened by a Gaussian of σ Feather / 2,
  mixes the layer's own pixel (the subject) with the blurred one. The mask is the filter's
  data (`FilterDef.data`, a 0–255 plane): it goes with the pixels to the filter worker (copied,
  each preview sends it again), so the preview (on the zoom's copy, the mask scaled to it) and
  OK run there as the other filters'. Repeat Filter finds the subject again on the layer it
  acts on (the mask is that layer's, not the dialog's), then applies the kept values.
  `src/filters/blur-background.ts` (the filter),
  `src/photo/blur-background.ts` (the pixel maths, shared with the op) and
  `src/photo/blur-background-command.ts` (the row).
- **Remove Scratches & Dust…** (`data-pe-command-removeScratches`, right after Reduce noise),
  a filter (`src/filters/remove-scratches.ts`, the detector `src/photo/scratches.ts`) run in
  the filter worker. Fields: **Remove** Dust · Scratches · Dust and scratches (the last by
  default), **Sensitivity** 0–100 (50), **Max size** 1–20 px (6: a scratch's width, a speck's
  diameter), **Show the mask** (off). The detector works on luma: the white and black
  top-hats (the luma minus its opening, its closing minus the luma) with a square of side
  Max size + 2 (separable running maximum, van Herk–Gil-Werman), each pixel's response also
  at most its difference from the median of the square of radius Max size round it (a sliver
  of an object cut off by two scratches is thin but has the object's colour, so it stays).
  Pixels above a threshold, 6 + (100 − Sensitivity) / 2 + 3σ (σ the picture's noise by
  Immerkaer, as Auto Enhance), are the seeds, grown to the connected pixels above half of it;
  light and dark marks are found apart (the strip of background between a dark scratch and a
  dark edge near it is a light mark and must not widen the scratch). Each 8-connected part is
  judged by the diagonal of its box: a speck's is at most 1.5 × Max size + 1; a scratch's at
  least max(12, 4 × Max size) with a mean width (its pixels over that diagonal) of at most
  Max size, which holds however it curves or crosses another. Anything else is the picture's
  detail and stays; a speck lying on a scratch goes with the scratch. Specks that crowd are
  the picture's own texture (a star field, sparkle on water): a speck with at least 6 other
  specks of its kind (light or dark) whose centres lie within 5 × Max size or a sixth of the
  picture's short side, whichever is more, of its own stays. By an edge part of that circle
  lies outside the photo, so the count asked for shrinks with the share of the circle inside
  (6 × that share, rounded up, at least 2): a star at the edge of a star field has fewer
  neighbours only because the frame cuts them off. The second radius makes it hold at
  any resolution: a large night photo's stars lie far apart in pixels but are many to the
  frame, and that circle is about 6 % of a 4:3 frame, so a kind of speck counts as texture from
  about 90 to the frame on. Dust is sparse, so a scan that dust has covered that densely keeps
  it (measured: 160 × 120 with 30 specks 87–98 % found; 1600 × 1200 with 30 specks 95 %,
  with 60 specks 80–88 %). Lines that crowd are the picture's own too (grass, twigs, wood
  grain, the edges of a stack of paper, star trails): of a scratch only the pixels go round
  which the parts larger than a speck, of either kind, cover at most 6 % of the square of
  radius 5 × Max size beyond the scratch's own pixels there (its mean width along the square's
  longer side, which the frame cuts short by an edge); a scratch that runs from a clear sky
  into grass goes in the sky and stays in the grass (owner's tuning pass, 2026-12-15; the
  owner's scans in `fixtures-local/photo-ai/` were not on the machine, so it was measured on
  library photos: found on clean photos at the defaults before → after, a starry mountain
  0.01 → 0.01 %, a canyon at night 0.92 → 0.36 %, a peak under stars 2.5 → 0.42 %, an
  observatory under stars 1.3 → 0.44 %, star trails 3.2 → 2.5 %, a garden table still life
  4.2 → 1.4 %, a tree on a grass hill 5.5 → 0.53 %; scripted scratches on the same photos
  60–100 % found, 91–100 % before, the rest left where they cross texture; the scenes drawn
  in code unchanged). The kept parts, grown
  by 1 px, are filled by the Content-aware
  fill (PatchMatch, `inpaint`), each group of parts within its own box (parts closer than the
  fill's margin, 2 × Max size + 16 px, share one), in the same worker. Show the mask changes
  only the preview: the found pixels are drawn red instead of filled; OK, Repeat filter and
  the op treat it as off (a filter field marked `preview`). Like every filter's preview it
  runs on the zoom's copy, so a mark thinner than a screen pixel may show only at a closer
  zoom; OK finds it at full size.
- **Smart fill of the marks** (owner, 2026-12-10; TODO Alpha › b38z): where the build ships
  the Smart fill model (the `inpaint` pack, `aiFillShipped`), OK, Repeat Filter and the app's
  `removeScratches` op fill the marks with it instead of the Content-aware fill. The filter
  worker finds the marks only (the internal value `marksOnly`, never a field: the marks come
  back as the alpha of its answer); the page's AI fill (`fillMarksByAi`, `src/ai-fill.ts`: the
  Smart option's worker, download and Cancel) then fills them at full size, never scaled: the
  picture is cut into cells of 384 px, and each cell that holds marks goes to the model in the
  512 × 512 window round it (64 px of context on every side, moved inside the picture at its
  edges; a picture narrower or lower than 512 px is mirrored out to the window, never
  scaled). Every mark in the window is hole to the model, but only the cell's marks are
  written, so a mark across two cells is filled from both sides. The share done is half the
  finding and half the cells filled (the first cell's part is the model's download); the op
  reports each new hundredth to the agent, as a cell can take seconds (agent-rpc.md, Long
  calls). A Cancel counts even when no mark was found and no cell ran. Where the
  model cannot load or run (offline before its first download, a failing backend) the filter
  runs again with the Content-aware fill, so OK still repairs; Cancel stops either. The
  preview (Show the mask too) and the command line (which has no model) keep the
  Content-aware fill; without the pack nothing changes. The detector and its fill are given
  to the filter only where it runs (`useDetector`: the filter worker, the command line), so the
  page's chunks never carry them: that made room in the editor's budget for this fill
  (2026-12-15). Measured 2026-12-15 (scripted damage on
  three library photos at 1600 px, PSNR over the found pixels, Content-aware fill → Smart
  fill): a garden still life 14.0 → 15.3 dB, a tree on a grass hill 19.5 → 20.4 dB, a peak
  under stars 22.3 → 22.1 dB; on the flat scene drawn in code the Content-aware fill is
  closer (51.6 against 29.7 dB). It is slower: 12–15 cells took 103–147 s on WebAssembly
  under Bun on a loaded machine, the Content-aware fill 7–23 s there (a browser with WebGPU,
  or the desktop's native runtime, is faster; not measured yet).
- **Ops:** `blurBackground {blur?, feather?, blurSubject?, layer?}` (alias `invert` →
  `blurSubject`), group picture, needs the cut-out model, rejected when the model finds no
  subject; it runs on the command line with the cut-out model as `removeBackground` does.
  `removeScratches {defects?: dust | scratches | dustAndScratches, sensitivity?, maxSize?,
layer?}` is a filter op (from the filter registry; Show the mask is not a field) and runs
  everywhere, the command line too.
- **Cost** (measured 2026-12-10, Node, a loaded machine, 3000 × 2250): the detector about
  3 s, the fill of a few marks about 1 s; Blur Background's OK about 2 s in the filter worker.

Acceptance (`packages/image-editor/tests/photo-fixes.test.ts`; the fixtures are a scene
drawn in code with scripted damage, `tests/damaged-photo.ts`):

- `lens blur spreads a bright point into a flat disc of its radius`
- `blur background blurs the background, keeps the subject and bleeds no subject colour into it`
- `blur the subject instead blurs the subject and keeps the background`
- `blur background runs in the filter worker with the mask as its data`
- `blur background spreads no subject colour into the background without feather`
- `the cut-out mask of a picture larger than the model covers the whole picture`
- `Repeat Filter finds the subject again: the mask is the layer it acts on`
- `blur background finds the subject, previews, applies as one undo step and stays inside the selection`
- `without a subject no dialog opens and nothing changes`
- `blurBackground is an op of the cut-out model and is rejected without a subject`
- `the detector finds at least 90 % of scripted scratch and dust pixels with at most 1 % false positives on the clean picture`
- `the detector leaves a star field alone`: a night sky of 200 stars 1–3 px across, at most
  1 % of the star pixels found, and scratches drawn over it still found at 90 % or more; the
  same at 800 × 600 with 400 stars (96 % of them were found while the radius was 5 × Max size
  alone), where 15 dust specks on the dark sky are still found at 90 % or more
- `the detector leaves stars at the photo’s edges alone`: 800 × 600 of sky to every edge with
  270 stars, at most 1 % of the star pixels found in the band along each edge (about 5 % at
  the edges before the share), and 15 dust specks on that sky still found at 90 % or more
- `the detector leaves lines in a crowd of lines alone and still finds a scratch in clear ground`:
  grass of dark blades 9 px apart, at most 5 % of the blade pixels found (99.9 % before the
  crowd of lines), a scratch across the sky above it found at 90 % or more, and a 5 px
  scratch by the left edge at 80 % or more (33 % while its own pixels were counted in the
  whole square)
- `remove scratches and dust raises the PSNR of a damaged picture and leaves a clean one nearly as it was`
  (measured: 23.0 dB damaged, 27.8 dB repaired; the test asks for 4 dB more)
- `show the mask paints the found pixels red in the preview only`
- (`tests/scratches-smart.test.ts`, a stand-in model) `marksOnly answers the marks as the
alpha of the picture`, `the Smart fill fills every mark at full size, cell by cell, writing
only the cell's marks`, `with the inpaint pack OK fills the marks with the Smart fill model`,
  `without the pack, or when the model fails, OK fills with the Content-aware fill`, `a Cancel
during the Smart fill leaves the layer as it was`
- `the new rows follow Gaussian blur and Reduce noise; removeScratches is a filter op without showMask`
- CLI (`packages/cli/tests/image-photo-fixes.test.ts`): `image apply removes scratches from a file`,
  `image apply blurs the background with the cut-out model`
- E2E (`e2e/web/image-editor-photo-fixes.spec.ts`, Chromium): `blur background finds the subject,
previews, applies as one undo step`, `remove scratches previews, shows the mask in the preview
only and applies as one undo step` (its OK fills with the Smart fill model, asked for from our
  own origin)

#### Smooth Skin and Replace Sky (Beta, 2027-01-01)

Two photo fixes without a model, Filter menu rows after Remove Scratches & Dust. Both are filters like the
others: they change the layer's own pixels, inside the selection, in one undo step, and Repeat
Filter runs them again. No face is looked for, and no face is shaped.

- **No layer is added** (decision 2027-01-01). They first added layers with a mask above the
  picture, which did not share its visibility, opacity, mask and animation frame: a hidden
  portrait's skin showed. Changed in place, the layer keeps all four.
- **What can be adjusted afterwards:** the layer's opacity, mask and style as before, not the filter's own
  mask. To keep the original, or to paint where the fix shows, run it on a duplicate of the layer and
  give that a mask; a selection made first limits it.

- **Smooth Skin…** `{amount, size}`: Amount 0–100 % (60), Size 0.2–2 % of the longer side (0.8),
  the marks up to about that size. In the filter dialog, previewed as every filter.
  - **What it does** (`src/photo/smooth-skin.ts`): a guided filter on a copy reduced by a whole
    factor (a quarter of Size) finds what is uneven between the pores and the features; only that
    difference is added to the picture, so everything finer (pores, hair, freckles' rims) and every
    edge stays.
  - **Where:** on skin colours, by the red-blue chroma light and dark skin share, along the
    picture's edges. Wood, clay, sand and red hair have it too: a selection keeps them out. Where
    the layer is not opaque, nothing is smoothed.
- **Replace Sky…**: finds the sky; without one the notice says "No sky was found in this picture." and
  no dialog opens. The dialog has four skies we draw (Clear, Clouds, Golden, Sunset: tiles) and
  **Open image…** for a picture of the user's own; the canvas previews the choice, Clouds first. The
  newest choice wins, also while a picture is still being read; OK waits for that picture, and one
  that cannot be read leaves the dialog open with the reason.
  - **Finding it** (`src/photo/sky-mask.ts`): Living Photo's Detect gives the rough sky on a copy of at
    most 800 px. A dark smooth place at the top is taken out, a light cloud at the side is taken in, and
    a place that is green, or dark and not blue, is no sky. Then, in a band round the edge, a pixel
    is sky by how near its colour is to the sky's there, measured against the land's; eight rounds
    on the copy reach the gaps in a tree, the last is on the full picture. Where land and sky have one
    colour, or differ no more than the sky's own clouds do (snow under a white and grey sky), the rough edge stays. Transparent space counts as what lies below it in its column, so space
    above the picture is no land.
  - **What it cannot do:** a plain light wall at the top looks like an overcast sky and is taken for
    one (a selection keeps it out); sky wholly enclosed by leaves or stems far from open sky stays old.
  - **The skies** (`src/photo/skies.ts`): a gradient from the horizon up and noise on a flat layer seen
    from below; no picture, the same on every run. An overcast one was drawn too and left out: it looked cheap.
  - **The new sky** (`src/photo/replace-sky.ts`) covers the box from the top to the lowest sky, the middle of
    what is too wide or high. Towards the horizon its mask thins by up to 30 %, so the old
    haze shows through. A gamma for each channel moves the land's colour a fifth of the way the
    sky's went. The layer's transparency stays as it was.
- **Off the page:** both run whole in the filter worker; `src/filters/smooth-skin.ts` and `replace-sky.ts` are its
  entries (`FilterDef.data` brings the sky's mask and the user's picture). Their pixel code, Detect and the
  drawn skies are in no page chunk (`FilterDef.workerOnly`): only the worker and the command line import
  `src/photo/worker-pixels.ts`, and the dialog's tiles come from the worker too. Loaded with the first use; the first open is unchanged.
- **Ops:** `smoothSkin {amount?, size?, layer?}`, a filter op, and `replaceSky {sky?: clear | clouds | golden | sunset, picture?, layer?}`
  (`picture` as `insertPicture`'s `name`), group picture, which makes the dialog's two runs (find, then
  replace), in the app, the CLI and MCP. `replaceSky` is rejected when no sky is found.

Acceptance (`packages/image-editor/tests/retouch-photo.test.ts`, pictures drawn in code):

- `smooth skin evens out blotches on light and dark skin and keeps pores and edges`
- `smooth skin leaves what has no skin colour alone`
- `Smooth Skin changes the layer's own pixels in one step`
- `the sky is found to its edge, through the gaps of a tree`
- `snow on a ridge under grey and white clouds stays land, and the clouds over it are sky`
- `a lawn, a dark room and a picture without a smooth top have no sky`
- `transparent space above the picture is no land: the sky under it is found`
- `the drawn skies are the same on every run and lighter at the horizon`
- `Replace Sky puts the sky in and tones the land in the layer's own pixels in one step, as the op does`
- `Replace Sky without a sky says so, opens nothing and changes nothing`
- `the newest choice wins while a picture is still read, and OK waits for it`
- `the dialog previews a sky, Cancel leaves the picture, and a picture of the user's own is taken`
- `on a hidden or masked layer over others neither shows anything new, and no layer is added`
- `smoothSkin and replaceSky are ops inside the selection, and replaceSky is rejected without a sky`
- CLI (`packages/cli/tests/image-photo-fixes.test.ts`): `image apply replaces a sky and smooths skin`
- E2E (`e2e/web/image-editor-photo-fixes.spec.ts`, Chromium): `replace sky finds the sky in its worker, previews a sky and applies it as one undo step`

#### Auto adjustments (owner decision, 2026-12-10; Alpha)

The automatic layer over the existing adjustments and filters, in Photoshop's conventions:
classical image statistics only, no model and no network. The analysis is
`src/adjust/auto.ts`, a pure module of the pixels that the editor, the AI's ops and the
command line share; every result is a set of values for an existing adjustment or filter, so
the user can fine-tune it in that adjustment's dialog.

- **Image menu**, a group right after Adjustments ▸: **Auto Tone** (Ctrl/⌘+Shift+L), **Auto
  Color** (Ctrl/⌘+Shift+B), **Auto Enhance…** (rows `data-pe-command-autoTone`,
  `-autoColor`, `-autoEnhance`). The two keys were free in the editor's key table and the
  shell. Auto Tone and Auto Color act at once on the active pixel layer, inside the
  selection when there is one (the analysis reads the selected pixels), as one undo step named
  after them; their result is a Levels change. The three rows are disabled, with the tooltip
  "The active layer has no pixels." or "The layer is locked.", on a group, an adjustment, a
  text or a shape layer, on a layer mask as the target and on a locked layer. The analysis
  reads about one megapixel: every n-th opaque (and selected) pixel in reading order, so a
  thin selection is read too.
- **Auto Tone:** Levels on the RGB channel only (no colour shift): black and white input points
  at the 0.1 % and 99.9 % points of the three channels' joint histogram, and a gamma that moves
  the stretched mean luma towards mid grey, kept within 0.7–1.6. A flat picture (the two points
  closer than 8 levels) is left as it is.
- **Auto Color:** the colour cast neutralised, then Auto Tone's contrast. The cast is
  estimated as shades of grey (a power mean, p = 4) of each channel over the mid-tones (luma
  10–90 %) in linear light (gamma 2.2); each channel's gain brings its mean to the luma of the
  three (Rec. 709 weights), clamped to 0.6–1.6 in linear light. The gains are Levels' per-channel
  white input (gain above 1) or output white (below 1); Auto Tone's points are then measured on
  the corrected picture and set on the RGB channel.
- **Levels dialog:** an **Auto** button (the fields take Auto Tone's values; the user can change
  them; Preview follows), and three eyedroppers beside the Channel choice, **Set black point**,
  **Set gray point** and **Set white point** (`data-pe-auto`, `data-pe-pick="black|grey|white"`):
  pressed, the next click on the canvas samples that pixel of what the dialog reads (the layer,
  or for an adjustment layer the picture below it, without it and what lies over it, its groups
  kept; a transparent pixel is ignored) and sets each
  colour channel's levels so that the pixel becomes black (each channel's black input at the
  pixel's value), white (each channel's white input at it) or a neutral grey of its own luma
  (each channel's gamma). The canvas cursor is a crosshair while a pick is armed; pressing the
  button again disarms it, and closing the dialog drops it.
- **Temperature/Tint dialog:** an **Auto** button (the cast estimated as for Auto Color, as
  Temperature and Tint) and one eyedropper **Pick a neutral color** (`data-pe-pick="neutral"`)
  that sets Temperature and Tint so the clicked pixel turns neutral (black, which has no
  colour, sets both to 0). Both are hooks of the
  adjustment's definition (`auto`, `picks`), which the shared slider dialog and Levels draw
  with one row (`AutoRow.svelte`), so adjustment layers of Levels and Temperature/Tint get them
  in the same dialog.
- **Auto Enhance…** (dialog): the active layer is analysed (tone and colour on a copy of at most
  about one megapixel, as above; noise and softness on a full-resolution crop of
  at most 1024 × 1024 from its middle):
  - exposure: the joint histogram's 0.1 % and 99.9 % points and the mean luma ("Too dark" for a
    mean below 110 with the white point below 200 and the black point below 40, so a night
    scene that keeps its highlights is not; "Too bright" for a mean above 170 with the black
    point above 60, so a product on white that keeps its shadows is not; "Low contrast" when the
    points span less than 180 levels);
  - colour cast: what should be grey shows a cast, so only near-grey pixels count (largest minus
    smallest channel at most half the largest): the mean, in linear light, of the near-grey
    mid-tones' colour and the near-grey highlights' colour (luma above 190; each group only when
    it holds at least 0.5 % of the samples), as CIELAB a\* and b\* ("Warm cast", "Cool cast",
    "Green cast", "Magenta cast" when its chroma is above 20; the larger of a\* and b\* names
    it). Its Temperature and Tint are the ones that make that colour neutral, with Auto Color's
    0.6–1.6 gain limit, so a sepia-toned picture is softened, not stripped (the dialog's Auto
    and Image › Auto Color keep shades of grey over all mid-tones, as above);
  - noise: the median absolute response of Immerkaer's Laplacian difference kernel on luma
    (σ ≈ median / (0.6745 · 6), robust to edges); "Visible noise" above σ = 5 (fine texture,
    stone, denim or pencil, measures up to σ ≈ 5 with no noise);
  - softness: the variance of the 4-neighbour Laplacian of luma less the noise's share
    (20 σ²); "Slightly soft" below 120 where the picture has detail (luma deviation above 12);
  - black and white: mean chroma (largest minus smallest channel) below 3; then the colour
    step is left out.

  It lists the steps in this order, each a row with a checkbox, its name, a one-line finding and
  a Strength slider (0–100 %, 100 by default): Reduce noise → Levels (tone) → Temperature/Tint
  (cast) → Unsharp mask. A step that is not needed is listed unchecked with "Looks fine".
  Under the rows: "Each step uses the matching adjustment; open it from Image › Adjustments to
  fine-tune." Preview, Reset, Cancel and OK are the adjustment dialogs' (`Buttons.svelte`).
  The checked steps run, with their strength applied, as one pixel map
  (`src/filters/auto-enhance.ts`: Reduce noise's and Unsharp mask's own maps and Levels' and
  Temperature/Tint's own tables), through the filter dialog's session: the preview and OK run in
  the filter worker (Off the page), OK is one undo step "Auto Enhance". Strength scales Reduce
  noise's strength, Levels' points and gamma towards neutral, Temperature and Tint, and Unsharp
  mask's amount.

  Tuning (2026-12-10): 40 photos drawn at random (seed 10) from the picture library's `photo`
  medium (`packages/templates/assets/picture-mediums.json`: product shots on white, interiors,
  street and night scenes, textiles, a pencil portrait), each analysed as it is and as seven
  degraded copies: dark (gamma 2.2, × 0.6), flat (70 + 0.45 v), bright (70 + 1.1 v), cool (red
  × 0.88, blue × 1.15), warm (red × 1.12, blue × 0.82), noisy (σ 9 luma and σ 4 chroma noise)
  and soft (Gaussian blur, radius 2.5). With the thresholds above: originals 33 of 40 "Looks
  fine" (the other 7 a warm or cool cast, all warm-lit or strongly coloured scenes: a cinema,
  lamp light, yellow paper, a carved gourd, a night sky); dark 39 "Too dark"; flat 40 "Low
  contrast"; bright 28 "Too bright" and 3 "Low contrast"; warm 29 a cast; noisy 40 "Visible
  noise"; soft 31 "Slightly soft" (the rest smooth subjects with little detail to lose). Cool
  copies are found 2 times in 40: a blue shift of that size measures less than a warm scene's
  own colour, and Image › Auto Color still corrects it. A cast threshold of 15 finds 36 warm and
  6 cool copies but flags 11 originals.

- **AI and command line** (One core, thin shells): `autoTone` and `autoColor` (adjust group;
  `layer`), and `autoEnhance` (adjust group; `analyse: true` returns the findings and the
  planned values without changing anything, the active layer included, and on the command line
  without writing the file, as `pickColor`; `steps` sets a step's strength 0–100, 0 leaves it
  out, an omitted step keeps the suggestion: 100 when needed, else 0). They are `image_apply`
  ops in the app, the CLI and MCP alike. The app's assistant runs Auto Enhance in the filter
  worker like the dialog's OK (`ApplyEnv.filter`, stopped with the run); the command line, which
  has no worker, runs it in its own process. Acceptance
  (`packages/cli/tests/image.test.ts`): `image apply with only autoEnhance's analyse writes
nothing back`.

Acceptance (`packages/image-editor/tests/auto-adjust.test.ts`):

- `auto tone stretches a dark low-contrast picture with the same points for every channel`
- `auto tone leaves a flat picture as it is`
- `auto tone reads a one-pixel-wide selection of a large picture`
- `auto color neutralises a warm cast within two levels`
- `the noise estimate finds noise on a noisy flat picture and none on a clean one`
- `softness is found on a blurred picture and not on a sharp one`
- `a black and white picture skips the colour step`
- `the gray point pick turns the picked pixel neutral; black and white picks set the channel points`
- `the neutral pick sets temperature and tint that neutralise the pixel`
- `auto tone and auto color are Image menu rows with their keys, one undo step each, disabled on a layer without pixels`
- `the Levels dialog's Auto fills the fields and its eyedroppers take a canvas pick`
- `the temperature and tint dialog's Auto fills the sliders`
- `the Auto Enhance dialog lists the steps in order with findings and applies the checked ones as one step`
- `autoTone, autoColor and autoEnhance are image_apply ops; analyse changes nothing`
- `the app's autoEnhance runs through the filter worker's hook`
- `a night scene with its highlights and a product on white with its shadows look fine; a sepia cast is limited`
- E2E (`e2e/web/image-editor-auto.spec.ts`): `auto tone from the Image menu
applies and undoes`, `levels eyedropper sets the gray point from a canvas click`, `auto
enhance previews, applies the checked steps and undoes`

#### Colorize (owner decisions, 2026-12-10; Beta)

Plan: `docs/research/beta-plans/photo-ai.md` (all its recommendations approved). Colours a black
and white photo. A model on the device, so, like Smart Upscale & Enhance, no AI mark and no "AI"
in its name; Search commands also finds it by its aliases (AI colorize, colourise, colorise, add
colour, black and white to colour, old photo, and the Chinese words for "add colour" and
"colour a black and white photo").

- **Switched off, and not to ship with this model** (decision 2026-12-31: none whose training data is
  for non-commercial research only). The notices no longer name it.
- **Model:** DDColor tiny (`ddcolor_paper_tiny`; code and weights Apache-2.0; trained on
  ImageNet, whose terms allow non-commercial research; ASSET-MODIFICATIONS.md), 55.0 M parameters,
  converted by us from upstream's weights and code at pinned revisions
  (`packages/cutout/tools/convert-ddcolor.py`, pinned URLs and SHA-256; never a community ONNX
  file) to ONNX with fp16 weights and float32 input, output and arithmetic:
  `ddcolor-tiny_fp16.onnx`, 135.5 MB (about 124 MB as it travels compressed). It is the
  `colorize` release pack (`packages/cutout/colorize/`, optional until published), served at a
  URL of its content (`models/<sha>/`) in pieces of at most 20 MiB, on the shared
  onnxruntime-web, in the models worker with the cut-out and the upscaler
  (`@gladoffice/cutout`, `./colorize`). Not bundled and not in `offline-plan.json`: the web app
  and the desktop and mobile apps download it from our own origin on first use, check each
  piece against the build's list and keep it in Cache Storage (desktop.md, What the app
  carries) (owner decision D4, 2026-12-10:
  page-download on desktop too, so the desktop
  installer stays as it is). A build without the pack hides the row (`GLADOFFICE_COLORIZE=off`,
  as the AI fill). A build uses the pack only when the environment sets `GLADOFFICE_COLORIZE=on`.
- **One pass, the picture's own lightness** (`src/colorize.ts`): the model sees the layer
  shrunk to 512 × 512 (each model pixel the mean of the layer pixels it covers) as grey of its
  own CIE L* (upstream's pre-processing: L* with a* = b* = 0, back to sRGB, 0–1), and answers
  a* and b* at 512 × 512. Each layer pixel keeps its own L* and alpha, and takes the answer's
  a*b* sampled bilinearly at its place and scaled by the colour strength, so full-resolution
  detail is never touched and nothing is tiled. A colour outside sRGB is pulled toward grey
  until it fits (never clipped, which would change its lightness), so the luma stays within one
  level. Fully transparent pixels count with the colour they hold.
- **Where it runs:** the page makes the 512 × 512 input (`colorizeInput`) and sends only that
  to the models worker, which releases the model's session right after its one run (it runs once
  a dialog; its weights need not wait for the worker's idle end). The full-resolution merge runs
  in the same worker (`colorizeMerge`; a 24 MP layer would stall the page for seconds) while the
  notice says "Colorizing…" and the editor is held; it reads two tables per pixel (L* of linear
  Y, sRGB of linear light, 4,096 steps, interpolated) instead of a cube root and three powers.
  The dialog's preview mixes the same merge on the page, on its small copy. A Colorize cancelled
  while its model downloads does not run once the download ends.
- **Filter menu:** in the last group, **Smart**, after Smart Denoise…, **Colorize…**
  (`data-pe-command-colorize`). Disabled while the editor is busy; a group or adjustment layer
  or a locked layer as the active layer does nothing (as Smart Upscale & Enhance); disabled with the tooltip "The layer already has colour." when the layer
  has colour: a mean chroma (max − min of a pixel's channels) of 3 or more, Auto Enhance's
  black-and-white line, read from at most 65,536 evenly spread visible pixels
  (`src/adjust/chroma.ts`, small so the menu needs no Auto Enhance code). Choosing the row
  while its dialog loads joins it.
- **The dialog** is Smart Upscale & Enhance's (`UpscaleDialog.svelte`, `kind` `colorize`;
  `openColorize` in `@gladoffice/cutout/upscale-dialog`, resolving with `{ strength, ab }`): its
  frame, first-use note, download progress, failure lines and Try again, keys and focus, with
  one control, **Colour strength** 0–150 % (100, `data-colorize-strength`), and a before/after
  preview of the whole layer scaled to at most 384 px on its long side (nearest neighbour),
  and no estimate line (nothing is left to run after Apply). Unlike the tiled models,
  the preview is the job: the model runs once, on the whole layer, when the dialog opens, and
  the slider only mixes its answer again on the page (`mergeChroma`), so moving it never reruns
  the model. **Apply** applies at full resolution as soon as the worker's merge is back, inside the selection taken when the
  row was chosen (weighted by its mask, `masked`), alpha kept, in one undo step, "Colorize";
  there is no background job. Help line: "Colours a black and white photo. The colours are a
  guess; a lower strength gives softer colours." First-use note: "Downloads about 130 MB,
  once" (the model and the runtime not yet stored).
- **Op** `colorize {layer?, strength? 0–150, default 100}` (image_apply, picture group,
  `needs: 'model'`): the same model, merge and selection, applied in the batch at once; one
  undo step. A layer that already has colour is not refused (an agent may tint a toned print);
  the result says how much colour it added. The file CLI and MCP refuse it with where it runs
  (live tab; a gap in `packages/cli/tests/headless-parity.json` with the owner's decision, D7:
  "needs the colorize model (130 MB), which runs in the GladOffice app", as `upscale`).
- **The switch reaches the agents.** The op follows the same switch as the menu row: the one
  `colorizeShipped()` of `@gladoffice/cutout/folder`, read by the shared catalogue
  (`imageOps`, `imageOpCatalogBody` and `needText` take `withColorize`, defaulting to it). The
  CLI build defines `GLADOFFICE_COLORIZE` as the web build decides it: off unless the
  environment sets it to `on` and the colorize pack is there (`packages/cli/build.mjs`,
  `apps/web/config/heavy-files.ts`), so the CLI never names an op the app's menu hides. Off, the in-app assistant, the CLI and the MCP
  server name Colorize nowhere (op lists, the picture group's summary, `guide image`, guide
  search, `image apply --help` and the MCP tool list, whose text names no op that a switch
  hides) and refuse `colorize` as any unknown op (`unknown_op`); on, it is listed and refused
  with where it runs, as above. Vitest sees no value, so the parity guard runs with it on and
  its gap entry stays.

Acceptance:

- (`packages/cutout/tests/colorize.test.ts`) `the model input is the picture as grey, 3 × 512 ×
512`, `colorize keeps the luma within one level`, `colorize gives colour, scaled by strength,
and keeps alpha`, `the colour is sampled where the pixel is`
- (`packages/cutout/tests/colorize-model.test.ts`, with the pack) `colorize gives colour and
keeps the luma within one level (needs the colorize pack)`
- (`packages/cutout/tests/protocol.test.ts`) `the worker runs the colorize model by its own file
and answers its a*b*`, `colorize takes only the 512 input and releases its session after the
run`, `a colorize cancelled while its model loads does not run`, `the worker merges the colour
at the strength and answers the RGBA`
- (`packages/cutout/tests/colorize.test.ts`) `colorize keeps the exact luma within one level,
also far out of gamut`, `colorize reads tables per pixel, not cube roots`
- (`packages/image-editor/tests/colorize-menu.test.ts`) `Apply merges in the worker with the
Colorizing notice, the editor held`
- (`packages/image-editor/tests/colorize.test.ts`) `the colorize op colours the layer inside the
selection in one undo step`, `the colorize op needs its model`
- (`packages/cutout/tests/upscale-dialog.test.ts`) `Colorize's dialog runs the model once on the
whole layer and mixes the strength`
- (`packages/image-editor/tests/colorize-menu.test.ts`) `Filter › Colorize… colours the layer
inside the selection in one undo step`, `Cancel changes nothing`, `colorize is disabled on a
colour layer`, `a build without the colorize pack has no Colorize row`
- (`packages/image-editor/tests/denoise.test.ts`) `the Filter menu ends with the Smart group`
  (Smart Denoise…, then Colorize…)
- (`packages/cli/tests/image-colorize-switch.test.ts`) `the CLI build has colorize off unless
GLADOFFICE_COLORIZE is on, as in the Alpha build`, `off: the guide and help name no colorize,
and image apply refuses it as an unknown op`, `on: the guide lists colorize and image apply
refuses it with where it runs`, `off: no tool, schema or guide names colorize, and image_apply
refuses it as an unknown op`, `on: the guide lists colorize and image_apply refuses it with
where it runs`
- E2E (Chromium): `colorize is disabled on a colour layer`

#### Smart Denoise (owner decisions, 2026-12-10; Alpha, moved from Beta the same day)

Plan: `docs/research/beta-plans/photo-ai.md` (all its recommendations approved). A model on the
device, so, like Smart Upscale & Enhance, no AI mark and no "AI" in its name; Search commands
also finds it by its aliases (AI denoise, noise reduction, remove noise, grain and the same in
Chinese).

- **Model:** NAFNet-SIDD-width32 only (Apache-2.0 code, SIDD training data Apache-2.0; SCUNet is not used),
  29.2 M parameters, converted by us from upstream's checkpoint
  (`packages/cutout/tools/convert-nafnet.py`, pinned SHA-256; never a community ONNX file) to
  ONNX with fp16 weights and float32 input, output and arithmetic: `nafnet-sidd-w32_fp16.onnx`,
  58.8 MB (about 54 MB as it travels compressed). It is the `denoise` release pack
  (`packages/cutout/denoise/`, optional: published, but the push tier's web build does not fetch it), served at a URL of its content
  (`models/<sha>/`, as Colorize's) in pieces of at most 20 MiB on the shared onnxruntime-web, in the models
  worker with the cut-out and the upscaler (`@gladoffice/cutout`). Not in `offline-plan.json`.
  A build without the pack hides the row (`GLADOFFICE_DENOISE=off`, as the AI fill) and warns;
  `gladoffice-build.json` records `"denoise"`, and the deploy guard refuses a build without it
  (architecture.md, Deploying), so a release never ships without Smart Denoise. The
  desktop and mobile apps do not carry it: they download it from our own site on first use,
  as Colorize's (desktop.md, What the app carries; the first-use note and progress show,
  `modelInApp`); its GPU path waits for the native bridge (native-compute.md), until then it
  runs the web path.
- **Tiles** (`upscale-tiles.ts`, shared with Smart Upscale & Enhance: one tile runner for every
  tiled model, each model a row of `TILE_MODELS`: its file, its output factor, its margin and
  the multiple its input sides must be): 256 px tiles with a 32 px margin of real neighbours,
  each tile's input padded by repeating its edge pixels to a multiple of 16 (the network's four
  halvings), only the tile's own part kept. The network's channel attention averages the whole
  tile, so tiled is not exactly whole: on a 768 × 512 photo with σ 25 noise the tiled result
  differs from one pass by 1.7 levels on average and the step across a tile border is within a
  level of the picture's own (2026-12-10). Fully transparent pixels take their nearest visible
  colour first; the result keeps the layer's alpha.
- **Filter menu:** a last group, Smart, after the filters and parted from them by a separator
  (the menu bar has no group headings), with **Smart Denoise…**
  (`data-pe-command-smartDenoise`; Search commands id `image.filter.smartDenoise`); the existing
  rows stay as they are. Disabled while the editor is busy; a group or adjustment layer as the
  active layer does nothing, a locked layer does nothing (as Smart Upscale & Enhance).
- **The dialog** is Smart Upscale & Enhance's, generalised (`UpscaleDialog.svelte`, `kind`
  `denoise`; `openDenoise` in `@gladoffice/cutout/upscale-dialog`): the same frame, before/after
  preview, first-use note ("Downloads about 55 MB, once": the model and the runtime not yet
  stored), download progress, failure lines and Try again, estimate, keys and focus. Its control
  is **Keep grain** 0–100 % (0), a page-side mix of the layer with the model's output (moving it
  never reruns the model); the preview is a 192 px crop at the layer's centre, run with a real
  tile's margin, shown at 1:1 (half before, half after) and mixed live. Help line: "Removes
  noise from photos taken in low light or at high ISO. Fine detail may soften; Keep grain
  brings some back." Apply resolves with `{ keepGrain, estimateMs }`.
- **The job** is Smart Upscale & Enhance's background job (`upscale-command.ts`, `kind`
  `denoise`): the notice's progress ("Denoising… 3 of 40, about 2 min left"), its Cancel, the
  tab's close question ("Smart Denoise is still running. Closing the tab stops it, and the
  picture is not changed."), choosing the row again joins it. **One tiled job at a time**
  (review, 2026-12-10: the notice has one line and one Cancel): while Smart Denoise or Smart
  Upscale & Enhance runs, choosing either row shows the running job's notice and Cancel and
  opens no dialog; the close question ends when that job ends, whatever dialog is open. The
  result
  waits for a quiet editor, a changed, locked or deleted layer or a changed canvas gets it as a
  new layer named "Smart Denoise" with the notice "The layer changed, was locked or was deleted
  while Smart Denoise ran, so the result is a new layer.". Unlike Upscale it is a filter: the
  result is mixed by Keep grain and kept to the selection taken when the row was chosen
  (weighted by its mask, `masked`), alpha included; one undo step, "Smart Denoise".
- **Op** `smartDenoise {layer?, keepGrain? 0–100}` (image_apply, picture group, `needs:
'model'`): the same model, tiles, mix and selection, applied in the batch at once. The file
  CLI and MCP run it in Node on onnxruntime-web's WebAssembly build (`nodeDenoise(dir)`,
  `@gladoffice/cutout/node`) when the model is installed (`dist/cutout/` beside the bundle, or
  the checkout's `packages/cutout/denoise/`); without it the op is refused with where it runs
  (live tab). It is slow there (minutes for a photo).

Acceptance:

- (`packages/cutout/tests/upscale-tiles.test.ts`) `a denoise tile is padded to a multiple of 16
and only its own part is kept`, `the tile runner runs a scale-1 model tile by tile with the
picture's alpha`, `the worker runs the denoise model by its own file`
- (`packages/cutout/tests/client.test.ts`) `Smart Denoise's first-use note counts its own model,
and its job words are its own`
- (`packages/cutout/tests/upscale-dialog.test.ts`) `Smart Denoise's dialog previews, mixes Keep
grain and applies with its value`
- (`packages/cutout/tests/denoise-model.test.ts`, the real model in Node when the pack is
  fetched, skipped otherwise) `smart denoise lowers the noise of a noisy picture and tiles join
without seams` (PSNR +6 dB on σ ≈ 25; tiled vs whole under 2 levels on average)
- (`packages/image-editor/tests/denoise.test.ts`) `keep grain mixes the layer back and the
selection keeps the rest`, `the Filter menu ends with the Smart group`, `a build without the
denoise pack has no Smart Denoise row`, `smart denoise is one undo step, or a new layer when
the layer changed`, `one tiled job at a time: the other row shows the running job and its
Cancel`, `smart jobs: the close question ends with the last running job, not with an open
dialog`
- (`packages/image-editor/tests/agent.test.ts`) `smartDenoise is an image_apply op that needs
its model`
- (`packages/cli/tests`) `the command line runs smartDenoise with the installed model and refuses
it without`
- (`e2e/web/image-editor-smart-denoise.spec.ts`, Chromium, a build with the `denoise` pack)
  `smart denoise previews, applies in the background and undoes`, `a failed model download says
so and Try again works`

#### Looks (owner decision, 2026-12-15; Alpha)

**Filter › Looks…**: 34 colour and film presets, each a chain of the existing
adjustments and filters (no pixel maths of their own), with an **Amount** slider (0–100 %, 100
by default) that mixes the result with the original. One undo step "Looks" on the active pixel
layer inside the selection, as the other filters. No model, no network.

- **Core** (`src/looks/`, shared by the dialog, the AI's op and the command line):
  - `looks.ts`: `export interface Look { id: string; group: 'film' | 'colour' | 'mono' | 'mood';
steps: readonly LookStep[] }`, `LookStep = { kind: 'adjustment'; id; values } | { kind:
'filter'; id; values; mix? }`: `id` is an adjustment registry id (`src/adjust/registry.ts`)
    or a filter's name (`FilterDef.name`); `values` are laid over that adjustment's or filter's
    defaults, key by key; `mix` (0–100, default 100) is how much of a filter step's result is
    laid over its input, which is how Dreamy's glow is made from Gaussian blur.
    `export const LOOKS: readonly Look[]` is in dialog order, by group.
  - `render.ts`: `renderLook(src: Pixels, look: Look, amount: number, scale = 1): Pixels`
    (`Pixels` is the editor's ImageData-shaped `{width, height, data}`, which the command line
    has in Node, where there is no ImageData), pure: each step is the adjustment's own map or
    the filter's own `render`, in order; then each colour channel is `src + (result − src) · amount / 100` (0 gives the
    picture unchanged, 100 the chained steps), alpha untouched. `scale` is the preview's
    downscale (a thumbnail, a copy at the zoom): every `px` field of a filter step is multiplied
    by it, so a blur, the grain size or a pixel cell measured in picture pixels looks the same
    on the small copy (the filters take a distance below their field's least: Film grain weakens
    its grain as a reduced copy would, Gaussian blur's least radius changes next to nothing).
    The adjustments' defaults and maps a look uses live in `src/adjust/maps.ts`, which their
    definitions spread: a definition names its dialog, a Svelte component, and the filter
    worker is bundled without Svelte's compiler, so nothing a look reaches imports the
    registry or a component.
  - `src/filters/look.ts`: the filter definition that the filter worker and the filter dialog's
    session run (`{look, amount, scale}`; `scale` is its one `px` field, so the dialog's preview
    on a scaled copy scales it as any other filter's distance). It is not a generic Filter menu
    row and not a generic filter op: the Looks… dialog and `applyLook` are its own.
  - Names: a late string per look, `look<Id>` in camelCase as the editor's other keys
    (`lookVintageFilm`), and one per group, `lookGroupFilm`, `lookGroupColour`,
    `lookGroupMono`, `lookGroupMood`; the menu row and the undo step use the main dictionary's
    `looks` ("Looks"). English in every language until translated.
- **The looks** (generic names; no other app's names or recipes):

  | Group  | id               | Name              | What it does                                                                      |
  | ------ | ---------------- | ----------------- | --------------------------------------------------------------------------------- |
  | film   | `vintageFilm`    | Vintage film      | warm faded colour, lifted blacks, soft highlights, fine grain, a light vignette   |
  | film   | `faded`          | Faded             | low contrast, lifted blacks, less colour                                          |
  | film   | `instant`        | Instant           | an instant print: creamy highlights, cyan-green shadows, soft contrast, vignette  |
  | film   | `lofi`           | Lo-fi             | a cheap camera: less resolution, softness, heavy grain, overexposed, dark corners |
  | film   | `expiredFilm`    | Expired film      | shifted colour, weak contrast, raised blacks, coarse grain                        |
  | film   | `crossProcessed` | Cross-processed   | hard contrast, yellow-green highlights, blue shadows, strong colour               |
  | film   | `bleachBypass`   | Bleach bypass     | a metallic print: little colour, hard contrast                                    |
  | film   | `twoColorFilm`   | Two-color film    | early colour film of two inks: brick red and blue-green                           |
  | film   | `redscale`       | Redscale          | film exposed from behind: red shadows, orange and yellow light                    |
  | film   | `colorInfrared`  | Color infrared    | infrared colour film: red grass and leaves, turquoise sky                         |
  | colour | `warm`           | Warm              | a warmer white balance                                                            |
  | colour | `cool`           | Cool              | a cooler white balance                                                            |
  | colour | `fresh`          | Fresh             | bright, airy pastels: lifted exposure, soft contrast, lighter colour              |
  | colour | `goldenHour`     | Golden hour       | warm golden light, rich highlights                                                |
  | colour | `tealOrange`     | Teal & orange     | the cinema grade: teal shadows, warm skin tones                                   |
  | colour | `vivid`          | Vivid             | more colour and contrast                                                          |
  | colour | `muted`          | Muted             | quieter colour, gentle contrast                                                   |
  | colour | `food`           | Food              | warm and saturated, a touch brighter                                              |
  | colour | `landscape`      | Landscape         | bluer skies, richer greens, clear contrast                                        |
  | colour | `autumn`         | Autumn            | green leaves and grass turned orange and gold, a paler sky                        |
  | colour | `tropical`       | Tropical          | turquoise sea and sky, brighter                                                   |
  | colour | `cottonCandy`    | Cotton candy      | pale pink and lilac pastels                                                       |
  | mono   | `blackWhite`     | Black & white     | a balanced black-and-white conversion                                             |
  | mono   | `highContrastBw` | High-contrast B&W | deep blacks and bright whites                                                     |
  | mono   | `sepia`          | Sepia             | warm brown monochrome                                                             |
  | mono   | `silver`         | Silver            | cool, silvery monochrome                                                          |
  | mono   | `darkSkyBw`      | Dark sky B&W      | as through a red filter: dark sky and water, light skin                           |
  | mono   | `cyanotype`      | Cyanotype         | a blueprint: Prussian blue on white                                               |
  | mono   | `duotone`        | Duotone           | two inks: violet shadows, pink to cream light                                     |
  | mood   | `night`          | Night             | a darker, blue night grade                                                        |
  | mood   | `dreamy`         | Dreamy            | a soft glow (a blurred copy laid over) and lifted pastel tones                    |
  | mood   | `sunset`         | Sunset            | violet shadows, orange and pink light                                             |
  | mood   | `neon`           | Neon              | a city at night: blue-violet shadows, pink light                                  |
  | mood   | `thriller`       | Thriller          | a cold green film grade: darker, less colour                                      |

  The recipes were tuned on a contact sheet of portraits, landscapes, food and street photos
  from the picture library: each look distinct, no harsh clipping of skin. Thirteen were added on
  2027-01-01 (the last four of film, three of colour, mono and mood), all of adjustments alone, so
  each can be adjustment layers too. Tried and left out: an infrared black and white (too near Dark
  sky B&W), a matte black and white (Faded without colour) and a deep green forest (near Thriller).

- **AI op** `applyLook {look, amount?, asLayer?, layer?}` (filter group): `look` one of the ids above,
  `amount` 0–100 (100), `asLayer` (As adjustment layers); the same `renderLook` on the active layer inside the selection, one
  step "Looks" (in the app it runs in the filter worker). The guide lists every id with its
  one-line description. CLI and MCP run it as any `image_apply` op.

Acceptance (`packages/image-editor/tests/looks.test.ts`):

- `every look names only known adjustments and filters with values in range`
- `the looks have unique ids, every group, a name and a description each`
- `amount 0 leaves the picture as it is`
- `amount 100 is the chained steps`
- `a look of many steps holds two pictures besides the one given, the worker’s result among them`
  (its steps write into two buffers in turn, besides what a filter needs itself; one buffer a step was 2 GB
  for Vintage film at 100 megapixels)
- `amount mixes the result with the original per channel`
- `no look is another one at a different Amount`
- `a look is deterministic and leaves alpha untouched`
- `a look on a thumbnail keeps the mean colour of the full-size result`
- `the look filter imports no Svelte component and not the adjustment registry`
- `the look filter runs in the filter worker by its file`
- `applyLook applies a look inside the selection as one undo step`
- `the app runs applyLook in its filter worker`
- `applyLook refuses an unknown look and an amount out of range`
- (`packages/cli/tests`) the op-parity guard and the API snapshot list `applyLook`

##### The dialog

- **Menu row:** **Looks…** heads the Filter menu, a group of its own before the packs' filters
  (`data-pe-command-looks`, `data-command="image.filter.looks"`), so Search commands finds it
  too. The row is the menu rows' own (`src/editor/menu-rows.ts`), not a pack's command: the
  dialog (`src/looks/LooksDialog.svelte`, `src/looks/open.ts`) and the looks load on first use,
  and the first open grows by nothing (Budgets). It runs as a pack's command does (what is
  under way applied first, on the layer and selection at the click); a locked or empty layer
  says why and opens nothing.
- **The dialog** beside the canvas, in the adjustments' frame (Preview, Reset, Cancel, OK):
  the looks in a grid of thumbnails under their group headings (Film, Colour, Black & white,
  Mood, in `LOOK_GROUPS` order), then **Amount** 0–100 % (100), a slider field. No look is
  chosen when it opens; clicking one chooses it and previews it on the canvas at Amount
  through the filter dialog's session (`filterSession`: on the active layer or its mask,
  inside the selection, weighted by it; a large layer previews on a copy at the zoom, its
  `scale` field scaled with it; the run in the filter worker, the newest values winning). At
  Amount 0 the canvas shows the layer itself, with no run. OK applies the chosen look as one
  undo step "Looks" (nothing chosen, or Amount 0: no step), and Ctrl/⌘+Alt+F repeats it;
  Cancel, Escape and the close button leave the layer as it was, as does a layer locked while
  the dialog is open (OK then only takes the preview away; this holds for every filter
  dialog). Reset drops the choice and the preview and sets Amount back to 100.
- **Thumbnails:** a small copy of the layer, or of the selection's box, 96 px on its long side
  times the device pixel ratio, made once when the dialog opens (the browser's own averaging
  resize, `createImageBitmap`, where it has it); then each look on it at Amount 100 in the
  filter worker with the copy's `scale`, one after another in dialog order, each drawn when it
  comes (a tile is `aria-busy` until then). Closing the dialog stops the run under way and the
  rest. The thumbnails are document content: the same in both themes. Each look's name is
  centred under its thumbnail on up to two balanced lines, never cut with an ellipsis ("High-
  contrast B&W", a longer language's names); every tile keeps two lines' room, so the rows
  stay aligned.
- **Keys and screen readers:** the grid is a `listbox` (the shared `ListboxGrid`, as the brush
  preset picker), each group a `group` named by its heading, each look an `option` named by
  the look's name, the chosen one `aria-selected` and outlined in the accent colour on the
  selected background, visible in both themes. The arrows, Home and End move through the
  looks (up and down by the rendered rows; left and right as the tiles flow, so in a
  right-to-left language ArrowLeft goes to the next look, as in every `ListboxGrid`: the
  brush presets and the 3D browsers too) and the choice follows the focus, so each previews
  in turn; the first look has the focus when the dialog opens (not chosen), so the keys work
  at once; Space chooses the focused look; Enter is OK and Escape Cancel, in the grid as in
  the dialog's fields.
- **Phone** (up to 639 px wide): the dialog is a bottom sheet over the canvas (as Brush
  settings), the looks one strip that scrolls across, each group's heading over its tiles,
  64 px tiles; on a touch screen each tile is at least 44 px.

Acceptance (`packages/image-editor/tests/looks-ui.test.ts`):

- `the Filter menu starts with Looks… and opens the looks in their groups`
- `a chosen look previews, OK applies it as one undo step and Cancel leaves the layer`
- `Amount 0 keeps the original pixels with no step, and a look stays inside the selection`
- `a layer locked while the dialog is open keeps its pixels and loses the preview on OK`
- `the first look has the focus when the dialog opens, and the arrows choose at once`
- `the arrows move through the looks and preview each, Enter applies and Escape cancels`
- `the thumbnails are each look on one small copy, made one after another and stopped on close`
- E2E (`e2e/web/image-editor-looks.spec.ts`): `looks: thumbnails come, a look previews,
Amount 0 is the original, OK is one undo step`, `looks: Cancel restores the picture, the
arrows move through the looks, Enter applies`, `looks: on a phone the dialog is a bottom
sheet with one strip of looks`, `looks: in a right-to-left language ArrowLeft goes to the
next look`, `looks: every caption shows its whole name on up to two lines, the rows aligned`
  (in English and German); `packages/ui/tests/listbox-grid.test.ts`: `left and right follow
the direction: right to left, ArrowLeft goes to the next tile`

##### My looks (Beta, decision 2026-12-31)

- **What is saved:** a built-in look's id and the Amount it is set to (all that the dialog can
  change), under a name of up to 64 characters. Not its steps: a recipe mended later is mended in
  My looks too, and ids never go away.
- **Under the grid:** **Save as my look…** (off while nothing is chosen or Amount is 0) asks for
  the name in place, as Save as my brush… does: Enter saves, Escape leaves the name, neither
  reaches the dialog. The look is chosen at once. While one of My looks is chosen, **Rename…** (the
  same field, holding its name) and **Delete** stand beside it. Delete asks nothing: "Look
  deleted" with **Undo** takes its place until another look is chosen, and the canvas keeps what
  it showed, the built-in look at the same Amount.
- **My looks** is the grid's first group, there only when it holds one, newest first; a tile shows
  its look at its own Amount. Choosing one sets Amount to what was saved, which can be changed for
  this use; a built-in look chosen after it starts at 100 again.
- **Kept** in `localStorage['gladoffice.image.looks']` (`{version: 1, looks: [{id, name, look,
amount}]}`, at most 50; `src/looks/mine.ts` over `src/own-presets.ts`, which My brushes share).
  Entries with an unknown look or an Amount outside 1–100 are left out, a damaged store reads as
  none. **Export settings** carries it under `editors`, with My brushes and Pressure from speed,
  which it had missed (shell.md, Back up).
- **The assistant** gives the name as `applyLook`'s `look`; `amount`, left out, is the saved one.
  A built-in id wins over a look of the same name, and of two with one name the newest is taken.
  The guide's `filter` topic lists them in the app. The CLI and MCP reach them the same way where they
  work on a document open in the app; a run on a file alone has no browser, so there it takes
  `look` with `amount`, which gives the same pixels.

##### As adjustment layers (Beta, decision 2026-12-31)

- **What it does:** **Add as adjustment layers** in the dialog puts the chosen look above the active
  layer, in its group, as one step "Looks": a group named after the look (or my look), one
  adjustment layer in it for each step, the group's opacity the Amount, the selection its mask.
  The group passes through, so the picture shows what the look on the pixels gives (to a level of
  rounding), each step opens in its own dialog, and the pixels stay. As every adjustment layer it
  acts on all layers below, not on the active one alone; the button's tooltip says so.
- **Which looks:** those whose steps are all adjustments (25 of the 34). The nine others (Vintage
  film, Instant, Lo-fi, Expired film, Cross-processed, Golden hour, Landscape, Night and Dreamy)
  blur, sharpen, or add grain or a vignette. Those are filters, which read neighbouring pixels or the place in
  the picture, and no adjustment layer here or in a PSD does. For them the button is off and its
  tooltip says why; no part of a look is left out silently, and no new kind of layer is made.
- **PSD:** nothing new to lose. The group, its opacity and mask and Curves, Hue/Saturation, Color
  Balance, Channel Mixer and Black & White go in as Photoshop's own; Temperature and tint, as
  before, as Levels that show the same.
- **`applyLook {asLayer: true}`** does the same for the assistant, the CLI and MCP, and refuses the
  nine by name. As New adjustment layer, it goes above any layer, a locked one or a group too; the
  dialog, which previews on pixels, does not open on those. Core: `src/looks/layers.ts`, `layered` in `looks.ts`.

Acceptance of both parts (`packages/image-editor/tests/looks-ui.test.ts`, `looks.test.ts`):

- `a look saved under a name comes first, brings its Amount and paints the same`
- `a look of mine is renamed and deleted, and Undo brings it back`
- `My looks holds at most 50, and a damaged store or an unknown look reads as none`
- (`e2e/web/image-editor-looks.spec.ts`) `looks: a look saved under a name is there after a reload,
and is deleted`
- `My looks: a name typed for one look never goes to another, or to one deleted elsewhere`
- `My looks: Undo of a delete drops no other look when another tab filled the list`
- `Add as adjustment layers leaves the pixels and closes; a look with a filter says why not`
- `a look as layers shows what the look on the pixels gives, at any Amount`
- `look layers keep to the selection and stay in the group of the layer below`
- `look layers come back from a PSD as layers that show the same`
- `applyLook asLayer adds the layers, and refuses a look with a filter step`
- `applyLook takes one of My looks by its name, with the Amount it was saved with`
- (`apps/web/tests/settings-transfer.test.ts`) `every stored settings key is exported or excluded`
  finds a `localStorage` name wherever it is written, not only beside a storage call

### Formats

Owner decision, 2026-11-11. Each is a module of its own under `src/formats/`, loaded when
such a file is first opened or saved; the first bytes decide, not the name.

- **TGA** in and out (our own small code): 16-, 24- and 32-bit true colour, 8-bit grey and
  colour-mapped, uncompressed and run-length encoded, either row order, in; 32-bit (24-bit
  without transparency) run-length encoded out. Save and Save As offer it.
  `A 16-bit TGA keeps its declared alpha bit after an edit` (formats2.test.ts).
- **A page of a PDF** in: the repository's existing PDF renderer draws the chosen page as
  the picture (150 dpi, at most the editor's largest side). A PDF with more than one page
  asks for the page first (a small dialog with the page number and its thumbnail). The
  renderer is the one the PDF editor loads, in its own chunks, never in the image editor's.
- **Camera RAW** (DNG, CR2, CR3, NEF, ARW, ORF, RW2, RAF) in, by the embedded JPEG preview
  only: our reader finds the largest JPEG the file carries (TIFF IFDs and their sub-IFDs and
  maker notes; CR3's ISO box file; RAF's header offset) and opens it with its orientation.
  No RAW decoding (the libraries are LGPL, which the project does not ship). The editor
  says once: "This is the camera's preview picture, not the full RAW data." A file without
  a preview does not open and says so.
- **JPEG XL** in, where the browser decodes it (desktop Safari 17, Chrome 155 and Firefox 158
  and newer; caniuse and the browsers' release notes, 2026-11-25; checked in Chrome 156, where
  a `.jxl` opens, and Chrome 151, where it does not): the browser's own decoder; elsewhere the
  file does not open and the message says to open the image in a recent Safari, Chrome or
  Firefox. No decoder is shipped.
- **ICO out:** PNG-in-ICO with the sizes 16, 32, 48 and 256 (each a high-quality resize of
  the flattened picture, fitted into a square). Save As ICO is an **export** (owner-delegated
  decision, 2026-11-12): the file is written and the tab keeps the original picture, its
  name and its format; it is not reopened on the icon (which is at most 256 px). The same
  holds for any Save As target that cannot hold the picture at its size; Export frames is
  an export already. Since 2026-11-13 every Save As in another format than the picture's
  own is written as a copy (owner decision; shell.md, Save as type): the tab keeps its
  layers, undo history, name and format (a never-saved picture takes the file's name).
  Acceptance: `Save As in another format writes a copy and the picture keeps its name and
format`. Acceptance: `Save As ICO writes the icon and leaves the picture and
its tab as they were`. **BMP out:** 32-bit BGRA
  (`BITMAPV5HEADER`, which Safari opens too, unlike version 4 in sRGB), uncompressed. Our own code (`formats/ico.ts`, `formats/bmp.ts`); a BMP
  or ICO file now saves in its own format, an ICO with the sizes it had, and the larger ones a
  picture enlarged since has, up to 256 px (its own drawing for each size is not kept: the notice
  says so). Acceptance: `an icon enlarged since it was opened also gets the sizes it now has`.
- **GIF in as frames:** an animated GIF opens with each frame as a layer (the frames
  composed, so each layer is the full picture at that moment), bottom first, through
  `gifuct-js` (MIT, about 6 KB) in the format worker, in a Frames group (Animation, below),
  each layer with its frame's delay; APNG and animated WebP open the same way. A still GIF
  opens as before.
- **Export frames…** (File menu, Image tab; the row reads **Export layers as images…** since
  the usability review, 2026-11-13): the layers as `frame-001.png` … in one ZIP
  (`fflate`, already in the repository), handed to the shell's export.
  It is a long job (owner rule, 2026-11-12; shell.md, Long actions give immediate,
  visible progress): the canvas notice "Exporting frames…" shows and the editor is busy,
  a painted frame (`nextPaint`) comes before the ZIP is made, and both clear once the ZIP
  is handed over or the export fails. Acceptance: `Export frames paints its notice before
the ZIP is made and clears it after` (`tests/frames-export.test.ts`).
- **Save options** on Save As (owner decision, 2026-11-18; Quality since the usability
  review, 2026-11-13): one small card in the middle of the canvas, where the Save As dialog
  was, shows the options of the chosen format and the size of the file they make, kept up to
  date as they change, before the file is written. It loads on the first such Save As, and
  every encoder it uses loads only when that option is used (Budgets); nothing of it is in
  the first open.
  - **JPEG, WebP and AVIF:** Quality, a slider 1–100 (default 90, AVIF 60).
  - **WebP: Lossless** (off). The browser's canvas writes lossy WebP only (it has no
    lossless mode), and jSquash's WebP encoder is a new dependency with a WebAssembly
    file of about 300 KB; so lossless WebP is our own small VP8L writer (the WebP lossless
    bitstream: subtract-green and predictor transforms, LZ77 back references, one set of
    prefix codes; `src/formats/webp-lossless.ts`) in the format worker. On Lossless the
    quality slider is disabled. A picture opened from a lossless WebP (a `VP8L` chunk, a
    frame's included) starts with Lossless on, for its Save too, so a Save never makes it lossy
    unasked (2026-12-24; `tests/open-notices.test.ts`: `a lossless WebP saves lossless, a lossy
one as the canvas writes it`).
  - **PNG: Colors**, Full color (the default: lossless, as before), 256, 128, 64, 32 or 16,
    and **Dithering** (off, Floyd–Steinberg). PNG and GIF keep exact colors when they fit,
    counting transparency as one GIF entry per frame. Only overflow uses gifenc and optional
    dithering. PNG uses our indexed writer (`src/formats/png-indexed.ts`, PLTE, tRNS
    for the palette's alpha, 1-, 2-, 4- or 8-bit indices, deflate through fflate).
  - **GIF: Colors** 256 (default), 128, 64, 32 or 16 a frame, **Dithering** (off), and for
    an animation the **Frame delay** in ms (default 100). A GIF opened with its frames keeps
    each frame's delay on its layer (`Layer.delay`, which survives edits and undo like the
    layer's name); for such a picture **Use original timing** is on by default and writes
    those delays back (a frame without one takes the Frame delay). A plain Save of such a
    GIF keeps the timing too. A plain Save writes one flat picture unless the picture is an
    animation: it has a Frames group, layers with a GIF's delays, or was saved with a Frame
    delay chosen on the card (which shows it for more than one layer). So a still GIF with a
    second layer stays still (2026-12-24; `tests/save-options.test.ts`: `a still GIF with a
second layer saves as one picture, until a Frame delay is chosen`), an AI's Save As GIF too
    (`tests/save-dialogs.test.ts`).
  - **TIFF: Compression**, None (default, as before), LZW or Deflate, both with the
    horizontal predictor. UTIF.js writes uncompressed TIFF only, so the strips are
    compressed by our own code (LZW in `src/formats/lzw.ts`, Deflate through fflate) with
    the matching Compression (5 or 8) and Predictor (2) tags.
  - Save keeps the options chosen last for that file and type. An AI's save or export
    (agent-rpc.md, No editor dialog on an AI save; owner decision, 2026-11-14, #20) never
    opens the card: it takes the options the card would start at (the ones chosen last for
    that file and type, else the defaults). No AI op takes a save option (`image_apply` and
    the CLI write PNG, PSD, TIFF, TGA and BMP at their defaults), so none is added.
    Acceptance (`tests/save-dialogs.test.ts`): `an AI Save As JPEG takes the last quality
without the dialog`, `the save options are remembered per type and an AI save takes them`;
    (`tests/gif-frames.test.ts`): `GIF keeps exact colors and transparency per frame`;
    (`tests/save-options.test.ts`): `an indexed PNG reads back with at most the chosen number
of colors`, `fewer colors make a smaller PNG and GIF`, `dithering mixes palette colors`,
    `GIF frame delays survive open, save and open`, `a GIF without original timing takes the
frame delay`, `a compressed TIFF reads back identical and is smaller`, `lossless WebP is a
VP8L stream of the picture's size`, `the save options card shows each format's options`;
    E2E (`e2e/web/image-save-options.spec.ts`, Chromium): `Save As PNG with 64 colors writes
an indexed PNG`, `an animated GIF keeps its frame timing through Save As`, `lossless WebP
decodes to the same pixels and a Deflate TIFF opens again`.
- **Flat formats** (usability review, 2026-11-13): after a layered image is saved to any
  format but PSD or `.gladimage` (or as an animation, whose frames are its layers), the notice says once a tab: "Saved as one flat image: only a PSD or .gladimage file keeps
  the layers." A still GIF says it too (`tests/save-dialogs.test.ts`: `a still GIF saved with a
second layer says so too`).
- **Image size…** (Image menu): width and height in pixels, percent, and Keep proportions
  (on). Resizes every layer with high-quality smoothing (`imageSmoothingQuality = 'high'`,
  stepped halving when shrinking below half) through the step that changes the picture's
  size. One undo step. With the proportions kept the text and shape layers keep their sources,
  scaled (Layer model › Shape layers; Tools › Text stays editable): a text's place and sizes, its
  paragraph frame and its path, and every length of its Text options (the stroke's width, the
  shadow's offset and blur; `a text scaled with its picture keeps its lines: frame and path scale
too`), a shape's geometry and stroke. The side typed last is the master (Keep proportions on): its
  factor scales the sources and the other side is rounded from it, so 100 × 300 with the height
  200 is 67 × 200 and still a uniform resize (the factor is the dialog's, never worked out again
  from the rounded side). The factor is a fraction (the side typed over the picture's, or the
  percent over 100) and every side is rounded from it by one expression (`ofRatio`), the
  dialog's, the AI's and the uniform check's, so 640 × 480 with the width 338 is 338 × 254 and
  uniform. A resize is uniform only when its factor gives both sides, rounded:
  a side capped at the largest one (`MAX_SIDE`), or an AI's percent that disagrees with its
  sides, changes the proportions, and the sources are handled as for such a resize. The dialog
  loads on use.
- **Rotate and flip the image** (Image menu, after Image size…; owner decision,
  2026-11-13, usability review finding 1.3): five rows, **Rotate 90° left**, **Rotate 90°
  right**, **Rotate 180°**, **Flip horizontally** and **Flip vertically** (the Move tool's
  own words; in the Image menu they act on the image). Each
  turns or mirrors the whole image: every pixel layer and every layer mask (a group or an
  adjustment layer has no pixels and is left as it is), and a 90° turn swaps the canvas's
  width and height. It is one undo step, named as its row, through the same step that
  changes the picture's size (`resize`, src/doc-steps.ts, as Crop and Image size); undo and redo bring the
  pixels and the size back exactly. The selection turns or mirrors with the image, so it
  still covers the same pixels; undo brings back the selection the step started with. A text
  layer's source goes with its pixels in the same step, as it does through a crop, Fit canvas,
  Canvas size and Rotate by angle…, so its next edit and a saved PSD's type layer stand where the
  picture shows the lettering (`src/size/map-texts.ts`; `tests/map-texts.test.ts`: `… stands in the
saved PSD where the picture shows it`). A
  pending edit (a Move frame, a text box, a crop, a mode) is applied first, as Enter would.
  The turn is lossless (whole pixels moved, no resampling) and loads on use
  (`src/size/turn.ts`); the AI's `flip` and `rotate` ops use the same code (`rotate`'s
  `angle` through Rotate by angle…'s, below). **No keyboard
  shortcut:** Photoshop and Photopea have none for these, and the obvious ones are taken
  (Ctrl+R by the browser's reload, Ctrl+L by Levels and the browser's address bar, R by
  the Blur group).
  Acceptance (`tests/turn.test.ts`): `rotating the image turns every layer and swaps the
canvas sides in one undo step`, `flipping the image mirrors every layer and the
selection`, `rotating 180° turns every layer mask with its layer`, `the Image menu turns
the image after applying a pending transform`; E2E (`e2e/web/image-editor-rotate.spec.ts`):
  `Image › Image rotation › Rotate 90° right makes a landscape image portrait and undo
brings it back`. Since 2026-11-21 the five rows and Rotate by angle… are the Image ›
  Image rotation submenu (Menus beside File).
- **Rotate by angle…** (Image › Image rotation, after Rotate 90° left and before the flips; owner
  decision, 2026-11-20; Photoshop's Image Rotation › Arbitrary): a small dialog beside the
  canvas with one signed **Angle** in degrees, a number field and a slider over the same
  range, −359.9° to 359.9° in steps of 0.1°: a positive angle turns clockwise, a negative
  one counter-clockwise (the dialog says so under the field). OK (or Enter) turns the whole
  image about the canvas centre: every pixel layer and every layer mask, as Rotate does. The
  canvas grows to the turned image's bounding box (whole pixels, rounded up), so nothing is
  cut; the new corners are transparent on the layers and white on the masks, as Canvas size
  fills them. The pixels are resampled once by the free transform's homography and
  bilinear sampling (`transformPixels`, `src/transform.ts`), the image's own box mapped onto
  its turned corners; the image's outer edges stay crisp. An angle that is a multiple of 90°
  takes the lossless turn of the rows above (0° and 360° change nothing and record no
  step). The selection turns with the image, resampled the same way (dropped when nothing
  of it is left); undo brings back the selection the step started with. One undo step named
  as the row, through `resize`; undo and redo bring the pixels, the size and the
  selection back exactly. A pending edit is applied when the row is chosen, as for Rotate.
  Cancel or Escape changes nothing. There is no live preview: the result shows on OK.
  Budgets: the row's label and the dialog's strings are in the late dictionary
  (`src/late/`: the strings of parts that load on use, loaded with them), and the dialog and its maths load when
  the row is chosen, so the image editor's first open does not grow. The history step
  keeps the row's name in the language it was made in (the label is not a key of the main
  dictionary, whose lookup shows it as given). The AI's `rotate` op takes the same angle
  (`angle`, AI › Apply) and runs this code.
  Acceptance (`tests/rotate-angle.test.ts`): `the rotated canvas is the turned image's
bounding box`, `rotating by an angle grows the canvas with transparent corners on the
layers and white corners on the masks`, `rotating by an angle is one undo step that undo
and redo restore exactly`, `multiples of 90° take the lossless turn`, `the selection
turns with the image`, `Image › Rotate by angle… applies a pending transform and rotates
on OK`; E2E (`e2e/web/image-editor-rotate.spec.ts`): `Image › Image rotation › Rotate by angle… 30° grows
the canvas and undo brings it back`.
- **Fit canvas to content** (Image menu, after the five rows above; owner decision,
  2026-11-13): the canvas becomes the smallest box that holds every pixel layer's content
  (each pixel whose alpha is not 0, hidden layers included; masks, groups and adjustment
  layers do not count), its pixels outside the canvas included (Pixels outside the canvas,
  Beta), so it trims the fully transparent edges and grows to what lies past them, never past
  the editor's largest picture (Document). Content is never scaled. Every layer and mask is cut to the box
  as Crop cuts them, one undo step named as the row; the selection is cut with it (dropped
  when nothing of it is left), and undo brings it back. When no layer has content (a fully
  transparent picture) or the content already reaches all four edges, nothing changes and
  no step is recorded. A pending edit is applied first, as for Rotate. No keyboard
  shortcut. Acceptance (`tests/turn.test.ts`): `fitting the canvas trims the transparent
edges of every layer in one undo step`, `fitting the canvas leaves an empty or a full
picture as it is`. **Its place** (owner decision, 2026-11-20): right under Canvas size…,
  in the group of Image size… and Canvas size…; the rotate and flip rows are the Image
  rotation submenu (Menus beside File). Acceptance (`tests/image-size.test.ts`): `the Image
menu reads Adjustments ▸, the sizes, Image rotation ▸, then Remove background… and
Recognize text…`.
- **Reveal All** (Image menu, right under Fit canvas to content; Beta, owner 2026-11-13):
  the canvas grows to show every pixel a layer keeps outside it (Pixels outside the canvas).
- **Smart Upscale & Enhance…** (Image menu, in the group of the sizes right after Image size…;
  owner decision, 2026-11-18, approved for Alpha; named "AI Upscale & Enhance" until the
  owner's decision of 2026-12-02: it runs a model on the device and needs no AI provider, so,
  like Smart fill, it carries neither the AI mark nor "AI" in its name (ai.md, AI mark); the
  undo steps are "Smart Upscale" and "Smart Enhance". Search commands finds the menu row as
  every menu row, and also by its English aliases, AI upscale, AI enhance, super resolution,
  sharpen, HD and the like (`packages/ui/src/command-search/aliases/image/en.ts`); the AI op's
  note lists them with their Chinese equivalents): makes a low-resolution, blocky or JPEG-damaged
  picture larger and sharper with Real-ESRGAN's small general model (realesr-general-x4v3,
  SRVGGNetCompact, 1.2 M parameters, BSD-3-Clause weights; the training data is DF2K and OST,
  DIV2K's terms say "academic research purpose only", accepted by the owner on 2026-11-18 with
  the data disclosed on /licenses, in NOTICE.md and in ASSET-MODIFICATIONS.md). One model, run in
  Remove Background's worker (`@gladoffice/cutout`, `./upscale`: the one-click cut-out and the
  upscaler share that worker and its opened runtime; the AI fill has a worker of its own), on
  WebGPU when the device has a real adapter, else WebAssembly, and WebAssembly when the GPU
  cannot open the model; in the desktop app its native ONNX Runtime first, moving to
  WebAssembly when it cannot open the model or run a tile (native-compute.md, ONNX Runtime,
  The page's side).
  - **Files** (architecture.md, Heavy files on use): the model,
    `realesr-general-x4v3_fp16.onnx` (2.4 MB), is in git beside U²-Net small in
    `packages/cutout/assets/` (it is about U²-Net's size; the AI fill's 14 MB model is a release
    pack instead) and is served from the models' versioned folder (`cutout/<hash>/`,
    `apps/web/config/heavy-files.ts`); the runtime is the build's one onnxruntime-web 1.31.1
    (`ort/<hash>/`, `@gladoffice/heavy-files/ort`), so a runtime Remove background, the AI fill
    or speech downloaded serves the upscaler too. The first use downloads about 5 MB (the
    model and the WebAssembly runtime as they travel compressed; about 7 MB with the WebGPU
    runtime); the offline cache keeps them. The installed full web app keeps the model with
    Remove background's and the WebAssembly runtime (`offline-plan.json`, shell.md, Install;
    `apps/web/config/offline-plan.ts`), so it works offline before its first use there too
    (owner decision, 2026-12-02). The desktop app carries them and downloads
    nothing (`filesInApp`, no first-use note). `packages/cutout/tools/convert-upscale.py`
    records how the weights were converted (provenance; the build does not run it).
  - **Loading** (Budgets): nothing of it is in the editor's first open. The menu row is built
    with the menu rows (`src/editor/menu-rows.ts`); the Crop flyout's row is a few lines of the
    flyout; their strings are late strings (`src/late/`: `upscaleEnhance`, `upscale`,
    `enhance`, `upscaling`). The command (`src/size/upscale-command.ts`), the dialog and its
    strings (`@gladoffice/cutout/upscale-dialog`, the cut-out's dictionaries, which also hold the
    background job's words: `upscaleWorking`, `upscaleProgress`, `upscaleCloseStops`), the
    worker and the model load on first use. The first open carries only the Crop flyout's
    arrow, the editor's yielding of its keys to another package's modal (`aria-modal`), the
    background job's Escape rule and the tab's `onBusy` hand-over. The command, the dialog, its client and the tile maths
    are one chunk, `upscale` (`apps/web/config/shared-helpers.ts`, `upscaleParts`); the step, which
    the AI's `upscale` op takes without the command, is in `image-size`; and the page side it shares with Remove background (the
    cut-out's client and the channel to the worker) is one chunk, `cutout-client`. Acceptance
    (`apps/web/tests/shared-helpers.test.ts`): `its command, dialog, client and tile maths are
one chunk on use; the worker side stays out`.
  - **The dialog** (the shared dialog frame, like Remove background): two modes, **Upscale**
    (**2×** or **4×**) and **Enhance (keep size)** (the same size, sharper and with the blocks
    and JPEG noise cleaned; an option of this dialog rather than a menu row of its own, since
    it is the same model and the same steps), the size before and after ("640 × 480 px →
    1280 × 960 px"), a before/after preview of a 96 px crop at the layer's centre (shown at
    the result's scale, nearest-neighbour for the before half, over a checkerboard), and the
    first-use note with its download size, as Remove background's: "Downloads about 5 MB,
    once": what is not stored yet of the model (about 2.4 MB) and of the runtime of the backend
    that will run it (about 2.6 MB for WebAssembly, 5.2 MB for WebGPU; Remove background, the AI
    fill or speech may have stored it, and a runtime served in pieces counts once every piece
    is stored); none once both are stored or in the desktop app. The
    preview's after half has the alpha the job writes at the chosen scale (bilinear from the
    layer's, as the worker's), so a thin opaque line stays opaque at Keep size. The
    preview runs as soon as the dialog opens (downloading on first use, as Remove background
    does) and is what Apply commits: the crop runs with the 34 px margin of real neighbours a
    tile of the job has (its own part kept), and with the layer's own alpha. A choice whose
    result would be above the editor's largest picture (Document: `MAX_SIDE` 4096 px a side,
    or 8192 px and `MAX_AREA` 50 MP in a Chromium engine on a computer) is disabled with the
    reason ("Too large: at most 4096 px a side", with that number; where the area is the
    tighter limit, "Too large: at most 8192 px a side and 50 megapixels"; `fitsLimits`;
    acceptance: `a choice above the editor's largest area is disabled, though each side fits`). **Cancel**, **Close**, Escape and a click
    outside close it and change nothing (in another editor's Edit image modal too: Escape closes
    this dialog only, and the modal is left as it was); nothing runs yet but the preview. A failed download
    says so ("The model could not be downloaded. Check the connection and try again.") with
    **Try again**, which runs the preview again; a device that cannot run the model says "Upscale
    does not work on this device." The editor gives its keys to the dialog while it is open
    (a key pressed in it, marked `data-upscale`, is never an editor shortcut; the Edit image
    modal that holds the editor keeps every shortcut), and Tab stays in it (wraps at its ends).
    While it loads and is open the editor is busy, as during a long action: no key, paste,
    drop or press edits the picture behind it. The row acts on the layer active when it is
    chosen, whatever is chosen while its code loads.
  - **The estimate** (owner decision, 2026-12-02): once the preview has run, the dialog says
    how long the chosen mode takes here, "About 3 min on this device" (`upscaleEstimate`; the
    time in the UI language's units, `Intl.NumberFormat` minutes, or seconds under a
    minute): the preview's model time per input pixel (the worker reports it) times the input
    pixels the job runs, each tile counted with its margin (`workPixels`,
    `upscale-tiles.ts`). A fresh session's first run (a GPU's shader compile, the session's
    warm-up) is left out: the preview's one tile then runs once more for its time, and a longer
    job's rate is the other tiles'. On WebAssembly a 1024 × 768 photo takes minutes (2026-12-02, 4
    threads under load: about 5 min for 2× or 4×), so the number matters.
  - **Running in the background** (owner decision, 2026-12-02): **Apply** closes the dialog and
    the job runs on while the user keeps working. The editor's notice line shows its
    progress, "Upscaling… 3 of 12, about 2 min left" (`upscaleProgress`: tiles done of tiles,
    the time left from the time the done tiles took, the dialog's estimate before the first),
    with the notice's **Cancel**, which stops the job's tiles and changes nothing (the worker
    goes on with a queued Remove background at once). Escape does not cancel it: Escape belongs
    to the work the user does meanwhile. Choosing the row again while it runs joins it
    (shell.md, Long actions: the notice shows again; nothing new starts), and so does choosing it
    while its dialog loads or is open (one dialog, one job). Another long action
    takes the notice while it runs; the job's progress comes back with its next tile. Closing
    the tab asks first, through the shell's confirm (`EditorContext.onBusy`,
    `upscaleCloseStops`: "Smart Upscale & Enhance is still running. Closing the tab stops it,
    and the picture is not changed."); closing the editor (the tab, or the Edit image modal of
    another editor, which does not ask) stops the dialog and the job. A failure says why in
    the notice for a few seconds (the download, or the device) and changes nothing; nothing
    is ever thrown on the page.
  - **On a picture in Design and Slides:** the picture toolbar has **Smart Upscale** beside Remove
    background (the artboard editors, so Website and Video too). It opens the same dialog, loaded
    on first use through the `imageEditor` host capability (`upscalePicture`), with the same
    limits; a picture above the editor's largest side, which opens scaled down, is left as it is
    and the toast says "Too large: at most 4096 px a side". After Apply a small dialog shows the job's progress over the editor, with **Cancel**:
    here the job does not run in the background, since a slide has no layer to keep the result on
    when its picture changed meanwhile. The result replaces the picture in one undo step and in
    the same box, crop and look (JPEG when an opaque JPEG came in, else PNG); Cancel, ✕ and Escape
    stop the model and change nothing, and a failure says why in a toast. The AI has no op for it yet: the CLI has no upscale
    model, and a new gap between the app and the CLI needs a decision first. Acceptance: `Smart Upscale shows its progress and
replaces the picture in one undo step` (`RemoveBackgroundDialog.test.ts`), `another editor's
picture: the dialog's scale, the progress, the picture back in its own type`
    (`packages/image-editor/tests/upscale-picture.test.ts`).
  - **What it changes:** the active stack layer as it was when the row was chosen (the
    layer's own pixels, never its mask when the mask is the paint target), as Remove
    background does (the model sees that layer only, so a layered picture keeps its other
    layers' own content). The result waits until no edit is under way (a text box, or its
    commit still drawing while its font loads, which then counts as a change of the layer; a pending
    operation, a mode, another long action, an open dialog, a press on the canvas: a stroke or
    a drag goes on to its release) and is then applied in one undo step; an editor closed
    meanwhile is never changed:
    - **The layer and the canvas are as they were:** with 2× or 4× the canvas grows to fit:
      every other pixel layer and every mask is resized as Image size resizes them (the other
      text and shape layers keep their sources, scaled), and the
      layer is replaced by the model's result, in one undo step named "Smart Upscale"
      through the step that changes the picture's size (`resize`). Enhance (keep size)
      changes that layer's pixels only (one undo step, "Smart Enhance"). The result carries
      the layer's own alpha, sampled bilinearly at the new size by the worker (Keep size keeps
      it as it is), so the page never resizes the layer itself and takes the worker's buffer as
      it is (a 1024 px layer at 4× holds one 64 MiB buffer for the result, not three). A
      shape or text layer is rasterized in the same undo step (its source dropped; Undo
      brings it back), so a later text edit cannot redraw it at its old size.
    - **The layer was changed, locked or deleted meanwhile** (its pixels, or a text's or a
      shape's source even when its pixels stayed the same): the result never overwrites it
      (Keep size included), and the notice says why for a few seconds (`upscaleAsNewLayer`:
      "The layer changed, was locked or was deleted while Smart Upscale & Enhance ran, so the
      result is a new layer."). It is
      added as a new layer named after the step ("Smart Upscale"), above the layer and in its
      group, or at the top when the layer is gone, in one undo step; with 2× or 4× the canvas grows first as
      above. Chosen over a question: nothing the user did meanwhile is lost, no dialog
      interrupts their work, and one Undo removes the result.
    - **The canvas changed size meanwhile** (a crop, Image size, a rotation): the result is
      added as a new layer the same way, scaled down to fit and centred as an inserted
      picture is (`fitInto`), and the canvas keeps its size.
      The step names are late strings in the user's language, as Rotate by angle's. A group or
      an adjustment layer as the active layer: the row is disabled; a locked layer refuses with
      the lock's notice. A pending edit is applied first, as for Rotate. The AI's `upscale` op
      runs in its batch and is applied at once (no background job); it resolves the stack layer
      too, its `scale` is the enum 1, 2 or 4 in the schema (3 is refused before the batch runs),
      and stopping the run stops the worker's tiles and commits nothing (the batch rolls back).
      **Busy** (2026-12-03). Each editor runs document commands in one FIFO queue.
      A command captures its intent when requested and applies it in its turn. The next
      command starts after the current command finishes, including its worker, clipboard
      write or rollback. Paste and drop, Cut and Copy, colour and bucket fills, Pen Fill
      Path, content-aware fill, Spot healing, Rasterize, document Undo and Redo, History
      jumps, agent batches and Undo run, and Save all use this order. A History click
      captures the destination once and reaches it in one turn. Undo run checks the actual
      history tail inside its turn and undoes only the steps belonging to that run.
      A different tail leaves the document and the run's undo record intact.
      History destinations use document revisions across eviction. Layer commands, including Repeat
      Filter and Move arrows, keep their requested layer. Masks and Pen paths keep the geometry
      at the gesture and are discarded if the canvas geometry changes. Delete closes an open
      polygon before taking its mask. A command settles open transforms, crops, text boxes and
      polygons on their own layer before changing it. Drop commits an open text box first.

      Every write to an editor document belongs to a queue turn, including edits from tool
      options, layer panels, dialogs and pointer gestures. The model rejects a write outside
      a turn in development and tests. In production it logs and ignores that write.
      Agent requests validate their run before settling a gesture or mode. Inspection and
      reads observe all earlier applies from the run.

      A canvas press during a running command is ignored through its imports and workers.
      Selecting another layer or starting a document mutation ends Free Transform, Crop,
      Liquify, Warp (the Move tool’s mesh), text or polygon editing on its original layer by
      that mode's commit or cancel rule. A selection command closes an open polygon before
      capturing its mask. Successive arrow nudges move from the preceding nudge's result.

      A second PDF import cancels the first unanswered page chooser. Cancelling a new
      adjustment layer's dialog removes that layer by identity. Consecutive text colour
      or size changes render the latest waiting style before the following command.
      Save compares document revisions. Undo to the oldest retained state still includes
      evicted edits and requires encoding when that revision differs from the saved one.
      Every capture carries the revision it was read at, and only the editor's own capture
      can mark that revision saved: a saved file whose bytes the editor did not capture (an
      outside agent's write rebuilt by the shell, a capture its host no longer keeps) marks
      nothing saved. The shell names the capture in every `saved` message it can (a Save,
      a linked tab's Save, `document_mark_saved`).
      A Save or Save As that writes the tab's file first cancels an open dialog, so no
      preview (Layer Style, an adjustment) is ever written; one still open at the Save's turn
      (kept by an agent's batch it waited for, or opened by the command before it) is
      cancelled there, and the Save takes the next turn. A dialog whose answer the turn before
      the Save waits for (a PDF page chooser, Remove Background, Smart Upscale, Denoise,
      Colorize) is cancelled too, open already or opened while the Save waits: the Save never
      waits for an answer, and the picture stays as it was. A capture of bytes for elsewhere
      (an agent's delivery or export, Duplicate, Hidden data) leaves the user's dialog alone
      and answers "not ready" while one is open, or once its turn comes while the preview of
      Layer Style or an adjustment layer is in the document; a recovery copy waits as before. A command requested while a dialog holds the
      turn of an earlier command (a PDF page chooser) replaces that dialog. Menu commands
      that open a dialog (Recognize Text) and the Move options' Rotate by angle settle and
      change the document only in a queue turn. A command requested over a pending crop or
      other pending operation acts on the document that operation leaves, Repeat Filter,
      Alt+Backspace, Delete and Layer via Copy included. Repeat Filter
      closes an open polygon before capturing its mask. Cancelling a new adjustment layer
      removes only that layer, also when a step came after its creation. Undo run
      refuses before settling anything when the run's steps are not the latest. A run
      ended while the agent surface loads stays ended. A second run the surface refuses leaves
      the first one running. A picture search touches no
      document and takes no turn. Opening a layered file starts loading its type layers'
      fonts and waits for them at most 1.5 s, so a transform redraws them in their own
      face; a slow or failing font site never holds the open.
      The Move tool's auto-select does not run inside a mode (Mesh Warp keeps its layer).

      Pointer gestures stay interactive between commands. Before a command needs settled pixels, a held
      press ends through the tool's own release, including rendering a Move drag and
      recording a stroke or selection. Undo inside an open polygonal lasso removes one
      corner immediately, even while Copy is pending. Other tool-local undo adjustments
      also follow the tool. A press while a tool's release or lazy load is running is refused;
      while a tool's code loads the canvas says it is busy (`aria-busy`), as during a long action.
      Fills keep their requested layer or mask, colour, settings and region. A selection
      command includes a pending selection outline in its region. The command checks
      geometry, target existence, lock and editable source when it runs. The existing
      Rasterize question applies to the original target. Undo records the pixels present
      at execution. Every turn releases on completion, failure or cancellation. Closing or
      replacing any requested dialog cancels its unanswered request immediately. File pickers
      and clipboard writes start in the user gesture. Their document effects follow request order.
      Recovery checks for interaction again in its turn. A fill outline releases any later held
      press before painting. Reopening Upscale progress leaves pending edits alone. Stroke Path
      rasterizes and paints in one step. Make Shape retains the path if creation fails. Agent
      reads follow earlier applies. Repeated text-size inputs render the latest style before Save.

      Long actions hold the queue through completion. Named holds keep the editor inert
      during a batch, filter, fill and the foreground Upscale dialog or result application.
      A stopped batch waiting for its turn applies nothing. Apply and Open in a new tab
      read the settled picture. Save waits for earlier edits even on an apparently unchanged
      document. Encoding holds the editor after format options are confirmed. The saved
      history place is the one read for encoding, so an edit during the subsequent write
      stays unsaved. A recovery copy is declined while busy and never ends a held press. It
      copies the layers (pixels and masks) in its queue turn, in one go, and encodes that copy
      after the turn, with no hold. So no control turns inert under the person's click, a
      canvas press meanwhile is taken as always, and no part of a later edit or of a stroke
      under way gets into the copy (`a recovery copy leaves the controls live while it encodes,
and an edit made meanwhile is not in it`, `a stroke pressed during a recovery copy, while its
bytes are made, is kept and is in the next copy only`). The cost is the layers' memory a
      second time while the copy encodes, and a pause while they are copied: about 145 ms for
      one layer of 50 MP and 670 ms for five (Node on a loaded machine, 2026-12-23).

      The newer edits follow the same order: a picture the shell's image library inserts
      (its decode before the turn, its layer in one), Pixel art's pencil, pixel eraser and
      Snap to pixels inside the gesture or transform that owns the turn, Image Size with its
      Resampling, and Content-aware fill's hint when there is nothing to fill (no turn). A
      step that changes no saved bytes (the Pixel art mode) leaves the saved revision as it
      was. The queue's code (`command-queue.svelte.ts`, `prepareCommand`) is in the first
      open; the long actions it runs (`src/editor/long-actions.ts`) stay out of it, fetched
      while idle after it. `inertExcept` comes with them (first-open budget), so a hold taken
      before that chunk has arrived makes the whole editor inert in the same frame, the job's
      notice included, and hands over to `inertExcept` when the chunk arrives; if it never
      does, the editor stays wholly inert until the hold ends (Escape still cancels). Once the
      chunk has loaded, a hold never makes the root inert, which would take the focus from the
      dialog whose Apply took it (review 2026-12-16; `tests/busy-inert.test.ts`:
      `a hold makes the editor inert in the same frame, before the walk that frees the notice has loaded`).
      What turns inert loses the focus, so when the hold ends the focus goes back where it
      was, unless the person moved it meanwhile (Save's encoding while a field has the focus;
      `a hold gives the focus back where it was when it ends`).
      _While held:_
      the whole editor is inert but what is marked `data-busy-exempt` (the job's notice with its
      Cancel, Smart Upscale & Enhance's and Remove Background's dialogs; `inertExcept`), which
      covers every control (menus and Feather, options, mode buttons, Layers column, frame
      strip, canvas), mounted then or later (an agent's `makeAnimation` mounts the frame strip
      during the batch); the keys, which come to the window, are checked first of all, before a
      dialog's Enter (only the view's and Escape work; such a dialog keeps its own), and paste
      and drops are refused. A system Cut or Copy received during a foreground pixel worker
      writes the captured pixels in the gesture. Cut clears them after the worker finishes.

      Additional Busy acceptance in `tests/pen.test.ts`, `tests/upscale.test.ts` and `tests/filters.test.ts`:
      - `Stroke Path rasterizes and paints an editable layer in one undo step`
      - `Make Selection cancels if the canvas turns before its turn`
      - `Make Shape retains a failed path for retry`
      - `viewing running Upscale progress leaves a pending crop open`
      - `Repeat Filter keeps the layer and selection from the request`

      Busy acceptance (`tests/busy.test.ts`):
      - `replacing Save As with Layer Style cancels the save and releases the next edit`
      - `Add picture opens the picker during the click and places the result after Paste`
      - `a paste keeps its requested selection while the file decodes`
      - `queued Undo ends Free Transform before removing its layer`
      - `Delete closes the polygon and changes only its inside`
      - `Invert Colors closes the polygon and changes only its inside`
      - `Cut closes the polygon and changes only its inside`
      - `a Move arrow stays on the layer selected at the keypress`
      - `a History click follows its step when a paste evicts the oldest edit`
      - `queued recovery declines a Move drag started after the request`
      - `agent Read sees the preceding Apply while Paste is decoding`
      - `dropping a picture commits the earlier text underneath it`
      - `A fill outline finishes a Brush stroke started while Copy is pending`
      - `a direct model write outside a turn leaves pixels and history intact`
      - `a brush press during Invert Colors cannot enter its undo snapshot`
      - `selecting another layer ends Liquify on its original layer`
      - `selecting another layer ends Mesh Warp on its original layer`
      - `two queued Move arrows move the selection twice`
      - `a saved file the editor did not capture marks nothing saved`
      - `Save never writes the preview of an open Layer Style`
      - in `tests/save-races.test.ts`: `a Save requested while an agent batch holds the editor never writes the Layer Style preview`, `a Save asked for while a new adjustment layer's dialog loads never writes its preview`, `a recovery copy waits while a dialog's preview is on the picture`, `a Save asked for over Remove Background's open dialog cancels it and saves`, `a Save waiting behind an import cancels the page chooser it opens`, `bytes for elsewhere wait for the page chooser an import opens`
      - `Save As never writes the preview of the Layer Style its options dismiss`
      - `Recognize Text applies a visible Free Transform as its own step first`
      - `cancelling a new adjustment layer after another step removes only that layer`
      - `Repeat Filter closes an open polygon and filters only its inside`
      - `Invert Colors after a pending crop runs on the cropped canvas`
      - `a press in Mesh Warp over another layer keeps warping the selected one`
      - `a refused Undo run leaves the pending crop open`
      - `a run stopped while the agent loads is not accepted afterwards`
      - `a picture search takes no document turn`
      - `opening a PSD loads its type layers' fonts before a transform can redraw them`
      - `Image Size replaces an unanswered PDF page chooser`
      - `bytes for elsewhere leave the user's open dialog alone`
      - `Repeat Filter after a pending crop filters the cropped canvas`
      - `a PSD opens while its type layers' fonts are still loading`
      - `an outside tool's save of a capture hands the editor that capture's own bytes`
        (`apps/web/tests/workspace-saving.test.ts`)
      - `two queued Marquee arrows move the selection twice`
      - `a stale Apply leaves the pending crop open and cancellable`
      - `a displaced adjustment dialog removes only its own layer`
      - `the second PDF page chooser replaces the first and imports its chosen page`
      - `Save at the oldest retained history row encodes the evicted stroke`
      - `a later capture cannot mark an earlier saved file at its revision`
      - `a shape fill changed after Save enters the next save`
      - `requesting Save As again cancels the first options and opens the second`
      - `the text color slider renders only its latest value before capture`
      - `the text size slider renders only its latest value before capture`
      - `closing the tab cancels an unanswered Save As request`
      - `replacing Remove Background closes its modal and releases the next edit`
      - `replacing Layer Style restores its uncommitted preview`
      - `Undo run after a pending paste preserves the paste and the agent edit`
      - `Cut after content-aware fill clears the filled pixels in its own step (before decode)`
      - `Cut after content-aware fill clears the filled pixels in its own step (during the worker)`
      - `a Save requested immediately after an agent batch reads that batch`
      - `a drop after Save cannot enter the saved paste`
      - `cancelling Save As releases the next queued edit`
      - `Colour fill releases a held Move drag before painting`
      - `Undo during Copy removes only the last polygonal lasso corner`
      - `a History click during Copy reaches the clicked position in one turn`
      - `the Edit menu can undo a first paste while it decodes`
      - `Paint bucket fills its original layer after paste and before Save`
      - `Fill with foreground fills its original layer after paste and before Save`
      - `Fill path fills its original layer after paste and before Save`
      - `Content-aware fill fills its original layer after paste and before Save`
      - `Content-aware fill outline fills its original layer after paste and before Save`
      - `Spot healing brush fills its original layer after paste and before Save`
      - `Spot healing cancels after a quarter turn while paste decodes`
      - `a half turn cancels a waiting Rasterize`
      - `removing the requested layer cancels a waiting fill`
      - `Content-aware fill finishes a Brush stroke started while Copy is pending`
      - `Undo waits for Spot healing and preserves the earlier Brush edit`
      - `a waiting colour fill records the pixels of a Brush stroke started during Copy`
      - `a held Spot healing dab queues behind the fill that releases it`
      - `Redo waits for a pending fill before stepping`
      - `Paint bucket asks about its original layer when it becomes editable before the fill`
      - `Paint bucket checks the original layer lock when its click lands`
      - `Unlock issued after a bucket click stays behind that click`
      - `Content-aware fill uses the polygon closed by the command`
      - `Paint bucket keeps its clicked region when the underlying colours change`
      - `Fill keeps its requested selection and colour after deselect`
      - `Fill path keeps the requested triangle when another path starts`
      - `Layer menu Rasterize waits for the font and keeps the restyled text pixels`
      - `Brush confirmation Rasterize waits for the font and keeps the restyled text pixels`
      - `a second Patch press is ignored while Save waits for the first release`
      - `stopping an agent run ends its wait for a held tool's release and the next edit works`
  - **Engine** (`packages/cutout/src/upscale-tiles.ts`, pure): the model is native ×4. The
    picture is cut into tiles of 256 px, each run with a 34 px margin of real neighbours
    (the model's whole receptive field: 34 3×3 convolutions), and only the tile's own part of
    the output is kept, so the result is exactly the whole-picture result: no seams and no
    blending, and the same input always gives the same bytes on one backend. 2× and Keep
    size average each 2×2 or 4×4 block of the ×4 output (an area filter, the supersampled
    result), tile by tile, so memory stays at one tile's ×4 output. A faster 2× (the model
    on a half-size input) was measured and not adopted (2026-12-02, five photos, 256×192 →
    512×384 against the originals): about 4× faster, but 3.2 dB PSNR and 0.125 SSIM below the
    averaged ×4 (25.6 dB / 0.77 against 28.8 dB / 0.89). The model reads colours
    only: before it runs, every fully transparent pixel takes the colour of its nearest visible
    pixel (`bleedColours`, a breadth-first fill), so colours hidden under transparency leave
    no fringe on visible pixels; a picture with no transparent pixel is left as it is, with
    nothing allocated.
  - **The worker** (`src/protocol.ts`, `src/worker.ts`): one request at a time, but a long
    upscale (more than one tile) yields after each tile (coordinator decision, 2026-12-02): a
    turn of the worker's event loop reads the messages that came while the tile ran
    (WebAssembly runs it synchronously; a cancel among them stops the job), then the short
    requests that came meanwhile (a cut-out for Remove background or Select subject, a
    dialog's one-tile preview) run before its next tile, so they never wait for a whole job. The
    page's `cancel` of a request stops its tiles before the next one, so a queued request runs at
    once. WebGPU on a real adapter, else WebAssembly; a GPU that fails a tile (a large tile
    can run out of GPU memory after the small preview ran) has its session released and the
    model moves to WebAssembly for that tile and the rest (`withFallback`). The page ends the
    worker after two minutes with no request (`src/channel.ts`), so the runtime's WebAssembly
    memory goes with it; the next request starts a new one.
  - **What it cannot do** (the dialog's help line says it in one sentence): it makes
    edges and textures look sharp; it does not recover detail that is not in the picture. A
    censoring mosaic stays a mosaic with smoother blocks; a face of a few dozen pixels gets
    plausible but invented, painterly features; text below about 8 px a letter stays
    unreadable. There is no face-specific model (GFPGAN's training data, FFHQ, is CC BY-NC-SA).
  - **Left tool rail:** the Crop group's flyout lists **Smart Upscale & Enhance…** after Crop,
    under a separator: a one-shot command that opens the same dialog (it is not a tool and
    never becomes the group's shown tool). The Crop group shows its flyout arrow for it; a
    press on Crop released on the row runs it, as a release on a tool chooses that tool; the
    flyout names the letter C only (there is no next tool for ⇧C).
    Acceptance (`packages/cutout/tests/upscale-tiles.test.ts`): `tiles with a margin of the
receptive field cover the picture exactly once`, `the area filter halves a 4x tile to 2x and
quarters it to the same size`, `a choice above the largest side is refused`, `the worker
answers with tiles done and the upscaled picture`, `the estimate counts each tile with its
margin`, `durations read in minutes, or seconds under a minute`, `hidden colours leave no
fringe, and the result keeps the picture’s alpha`, `a cancel stops the tiles while another
request waits`, `a GPU that fails a tile moves the model to WebAssembly`, `a cut-out asked
while an upscale runs answers between its tiles`, `a fresh session's first tile is left out of
the estimate (its warm-up)`, `the worker is ended after a while with no request, freeing its
memory`, `a cancelled upscale with another request waiting
tells the worker to stop its tiles`, `a cancelled upscale stops the worker and resolves
nothing`; (`packages/cutout/tests/client.test.ts`) `Smart Upscale & Enhance's first-use note
counts only what is not stored yet`, `the first-use note counts the runtime of the backend that
will run (WebGPU's is larger)`, `a runtime stored in pieces counts once every piece is stored`; (`packages/cutout/tests/upscale-dialog.test.ts`) `the Keep size preview shows the alpha the
job keeps, not the 4x one averaged`, `Tab stays in the dialog: past the last control it wraps to
the first`, `a choice above the largest side is
disabled with the reason`, `Cancel and Escape close it and change nothing`, `Apply closes it
with the scale chosen and the estimate`, `the preview shows the alpha the job keeps`, `a failed
download offers a retry`, `the first-use note keeps its size while the download runs, whatever
the worker counts` (one number, `firstUseMegabytes`; the progress bar is a share of the
    worker's own count); (`packages/cutout/tests/upscale-model.test.ts`, onnxruntime-web
    WebAssembly in Node) `the model upscales a small picture 4x and tiled equals whole` (with
    colours hidden under transparency changing no visible pixel); (`tests/upscale.test.ts`)
    `upscaling 2x resizes every layer and replaces the active one in one undo step`, `keep size
changes only the active layer`, `the row is off on a group and the Crop flyout runs the same
command`, `a press on Crop released on its command row runs it`, `the mask as the paint
target: the layer is upscaled, never its mask`, `the editor leaves its keys to the dialog
while it is open`, `inside a modal that holds the editor (Edit image) its keys still work`, `the job runs in the background with its progress and Cancel, and Escape
does not stop it`, `choosing the row again while it runs joins it`, `choosing the row again
while its dialog loads opens one dialog`, `a layer changed
meanwhile gets the result as a new layer above it in one undo step`, `a layer locked meanwhile
is never written: the result is a new layer, and the notice says why`, `a canvas that changed
size meanwhile gets the result fitted as a new layer`, `closing the tab asks while it runs`, `a
text layer is rasterized in the same undo step`, `a stroke held while the job ends is never cut: the
result waits for its release`, `while a long action runs (an agent's upscale), nothing the
person does changes the picture`, `a tool's code loading during an agent's run never ends its
hold: the canvas stays shut`, `a press held when an agent's edit starts ends as its release would:
a stroke, Blur's, the wand's selection`, `an agent's edit starts after a text commit waiting for
its font: the text never joins it`, `a press held is a reason for a recovery copy to wait: held()
until its release`, `a step taken after undoing back from the saved one is a change, the same number of steps or not`, `marked saved at the point its picture was read: a step after it stays a change` (`core.test.ts`), `Save As encodes under its own hold, after its options are confirmed: nothing changes the picture meanwhile`, `a dialog request replaced before it shows is answered as cancelled at once (a second PDF page chooser)`, `a press while a release is still running is not taken: no half-started press`, `the question's Rasterize acts on the layer it was asked for, whichever is chosen meanwhile` (`shape-layers.test.ts`), `Save with a stroke still held on an unchanged file saves the stroke, not the file as opened`, `Save during an agent's batch waits until it has ended, and saves what is left (stopped: rolled back)`, `the PDF page chooser, replaced by another or closed, answers Cancel: no import waits for it`, `a dialog marked data-busy-exempt that mounts while the editor is busy takes input (Remove Background)`, `Rasterize acts on the layer active at the click, after the edits before it land`, `a Move drag held while a paste decodes is rendered first, then the paste lands (Busy)` (`clipboard.test.ts`), `pressed twice, the second waits for the first: each blurs what the one before left` (Repeat Filter, `filters.test.ts`), `Make shape creates its captured path before the following command reads the layer` (Make shape, `pen.test.ts`), `Apply and Save read the picture only after a text waiting for its font has landed (landed)`, `a run stopped while it waits for another long action applies nothing and holds nothing`, `a Move drag held when a run starts is rendered where it was dragged before its frame is applied`, `a paste still decoding when a run starts lands before it`, `a control mounted while the editor is busy takes no input either`, `Enter never applies a dialog's OK while the editor is busy`, `Repeat Filter reads the pixels left by the preceding command` (Repeat Filter, `filters.test.ts`), `a text commit still drawing (its font loading) when Enhance ends:
the result is a new layer, the text kept`, `while the dialog is open, no key or paste outside it reaches the picture`,
    `a group's layer changed meanwhile gets the result inside its group`, `a text whose source
changed meanwhile, with the same pixels, keeps its source: the result is a new layer`, `the
layer active at the click is the one upscaled, whatever is chosen while the code loads`, `an
editor closed just before the result arrives is never changed`, `upscaling 2x scales the other
text layers' sources with the picture`; (`tests/image-modal-keys.test.ts`) `Escape in a
dialog opened inside Edit image closes that dialog, not the modal`; (`tests/agent.test.ts`) `upscale's scale is 1,
2 or 4 in the schema, and 3 is refused before the batch runs`, `an agent upscale the run
stopped while it ran commits nothing`; (`apps/web/tests/offline-plan.test.ts`) `the full web
app keeps the upscale model`, `the
full web app keeps the models' code: Smart Upscale & Enhance runs offline on first use` (the
    chunks of the cut-out's and the upscale's code with the models worker, `modelCode`, beside
    the models in `offline-plan.json`); E2E (`e2e/web/image-editor-upscale.spec.ts`): `Image › Smart
Upscale & Enhance 2x doubles the picture in the background and one undo restores it`.
- OpenEXR and Radiance HDR come later. Batch convert, resize and compress is the conversions
  work (conversions.md, Batch images), built on these exports.
- The Image kind's file pickers and the system file handlers list the new types (shell.md,
  Files; the manifest).

Acceptance (`tests/formats.test.ts`): `TGA round-trips the pixels, compressed and not, with
and without alpha`, `the first bytes tell TGA, PDF, camera RAW and JPEG XL`, `a camera RAW
opens as its largest embedded JPEG, turned as the file says`, `a RAW without a preview says
so`, `JPEG XL opens where the browser decodes it and says why where it does not`, `a PDF
page opens as a picture at the chosen page`; E2E `image-editor-formats.spec.ts`: `a TGA
and a page of a PDF open in the Image tab and the picture saves as TGA`;
`tools/tests/check-web-build-lazy.test.mjs`: the existing `the picture formats stay out of the
image editor's first open` covers the new modules.

More acceptance, moved from conversions.md (`packages/image-editor/tests/`): `image size
resizes every layer and keeps proportions`, `a resize that keeps the proportions scales the
text and shape sources with the picture, in one step` (the Text options' lengths too), `a
resize that changes the proportions keeps the text source and rasterizes the shapes, as
before`, `Keep proportions with the height typed: the height is the master, the sources still
scale`, `a resize capped at the largest side is not uniform: the sources are handled as for one
that changes the proportions`, `Keep proportions: the check rounds as the dialog does (640 × 480,
width 338 is 338 × 254, uniform)`, `a text stroke scaled up keeps its width when drawn again and in a
PSD (up to 250 px)` (`image-size.test.ts`), `the quality slider
changes the encoded size` (`quality.test.ts`), `ICO holds PNG pictures at 16, 32, 48 and
256` (`ico.test.ts`), `BMP is 32-bit BGRA and reads back` (`bmp.test.ts`), `an animated GIF
opens with one layer per frame` and `Export frames writes one PNG per layer into a ZIP`
(`gif-frames.test.ts`); E2E (`e2e/web/image-convert.spec.ts`): `a picture saves as ICO
and BMP`, `Image size halves a picture`.

### Animation (owner, 2026-11-18)

Animated GIF, APNG and animated WebP are edited as frames: one frame a layer, with its own
delay, a playback preview on the canvas and onion skin. Keep it simple: no keyframes, no
tweening, no per-frame layers of their own; the frame strip is the only new surface.

- **The model: a Frames group.** An animation is a picture with one layer group marked as
  its frames (`Layer.anim`, on a group: `{ loop }`), named "Frames" (shown in the reader's
  language, as Background is) and folded in the Layers panel, so the panel shows no second
  long list. Its direct children are the frames, bottom first in play order; each keeps its
  delay in `Layer.delay` (ms; 100 when absent; 10 to 60,000). The group uses the layer
  model (`src/layers/`, loaded with the animation).
  - **Shared layers:** the layers outside the Frames group are shared by every frame (a
    background below it, a watermark or caption above) and are drawn in every frame, on
    the canvas and in the file.
  - **Skipped frames:** a frame's eye (in the strip and in the Layers panel) means "skip
    this frame": a hidden frame is left out of playback and of the saved file.
  - **Loop:** `anim.loop` is how many times the animation plays: 0 forever (the default),
    1 once (loop off), 2 to 100 that many times.
  - **The canvas while editing** shows the shared layers and the current frame only: the
    frame the active layer is (or is in); while the active layer is a shared one, the frame
    shown last. The other frames are left out for display only; their own visibility is
    untouched. Every tool works on the current frame as on any layer.
  - **Opening** an animated GIF, APNG or WebP makes the Frames group of its frames, each
    the whole picture at that moment (the file's disposal and blending applied), with its
    delay and the file's loop count.
  - **Make animation** (the Animation button in the Layers column's row of layer actions;
    the editor has no Layers menu) puts the pixel layers at the top level into a new Frames
    group, bottom first, as one undo step; a layer can be moved out of it afterwards (Move
    up or down at the group's edge) to become a shared layer. On a picture that is an
    animation already the button shows or hides the frame strip.
  - **Flatten frames to layers** (the strip) dissolves the Frames group, as Ungroup does:
    the frames stay as plain layers (with their delays), the picture is no longer an
    animation and the strip closes. One undo step.
- **The frame strip**, docked under the canvas, shown when the picture is an animation;
  its close button hides it (the Animation button shows it again) and changes nothing.
  `src/animation/` loads it, with playback and onion skin, only when the picture is an
  animation or the Animation button is first pressed (Budgets).
  - **Frames:** one thumbnail a frame in play order (left to right), its number and, under
    it, its delay in ms in a number field (Enter or leaving the field sets it, one undo
    step). A click selects the frame and its layer (the Layers panel follows, and selecting
    a frame's layer in the Layers panel selects it in the strip); Ctrl/⌘+click and
    Shift+click add frames to the strip's selection. Each thumbnail has its eye (skip).
    Dragging a thumbnail to another place reorders the frames (the layers in the group),
    one undo step; Alt+←/→ on a focused thumbnail moves it too.
  - **The transport**, at the strip's left: Play/Pause, Loop (on: forever; off: once) with
    a Times field shown while it is on (0 = forever, 2–100), the preview Speed (0.5×, 1×,
    2×; editor-only, never saved) and Onion skin (on/off).
  - **Actions:** Add frame (duplicates the current frame right after it, with its delay),
    Delete frame (the selected frames; the last frame stays), Set delay (a number field
    and Set: every selected frame takes the delay, one undo step), Flatten frames to
    layers, and Close.
  - **Phone width:** one compact row of thumbnails that scrolls sideways, and above it one
    row with the transport at its left and the actions at its right, which scrolls
    sideways too (eleven 44 px touch targets do not fit in 390 px).
- **Playback** on the canvas: the frames shown in turn, each composed with the shared layers,
  for its delay divided by the speed, as many times as Loop says, skipping hidden frames; a
  frame of under 20 ms (a GIF's 0 or 1 hundredth) plays for 100 ms, as browsers play a
  GIF, while the frame keeps its own delay for the strip and every saved file (acceptance:
  `a frame of under 20 ms plays for 100 ms and is saved with its own delay`; test depth,
  2026-11-19);
  the frame being shown is marked in the strip. It stops (Pause) at the first edit: a
  pointer press on the canvas, a key that runs a command, or any change of the picture; the
  canvas then shows the current frame again. Opening an animation starts playback once the
  picture is shown, unless the reader prefers reduced motion (`prefers-reduced-motion:
reduce`): then nothing plays until Play is pressed. Play composes every frame first
  (busy and a painted frame first for a long animation, shell.md, Long actions).
- **Onion skin** (editor-only, never in a saved file, an export or Apply): the previous and
  next frames, each at 30 % opacity, over the current one on the canvas while editing (not
  while playing).
- **Undo:** each strip action is one undo step (set a delay, set delay for the selection,
  reorder, add, delete, loop or times, skip, Make animation, Flatten frames to layers); the
  delays and the loop live on the layers, so undo and redo bring them back with the rest.
  Play, Pause, Speed, Onion skin, Close and the strip's selection are not steps.
- **Formats in** (each frame with its delay; the loop count where the file has one):
  - GIF: `gifuct-js` in the format worker (as before), in every browser; the loop count
    from the NETSCAPE2.0 extension.
  - APNG and animated WebP: the browser's `ImageDecoder` (WebCodecs) where it has one
    (Chrome and Edge; Firefox 133 on), which gives each composed frame, its duration and the
    repetition count. Where it has none (Safari), our own small container readers
    (`src/animation/apng.ts`, `src/animation/webp-anim.ts`) split the file into one still
    PNG or WebP a frame (APNG: `fcTL` and `fdAT` into a PNG of the frame's own size; WebP:
    each `ANMF` into a still WebP), the browser decodes each still, and the frames are
    composed with the file's offsets, blend and dispose operations. So every browser opens
    all three as frames; what differs is only who decodes. A still PNG or WebP opens as
    before (an APNG is told by its `acTL` chunk before the first `IDAT`; a WebP by the
    animation flag of `VP8X`).
- **Formats out** (an animation; each frame the shared layers with that frame, alone):
  - **GIF** in every browser (gifenc in the format worker, with the save options' colours
    and dithering): each frame's delay (GIF counts in 10 ms; a delay is rounded to it) and
    the loop (0 forever, once: no NETSCAPE extension, n: n − 1 repeats).
  - **APNG** in every browser: Save and Save As PNG of an animation write an APNG (the
    canvas's PNG of each frame, put together by the shared writer), with the delays and
    the loop (`acTL` plays).
  - **Animated WebP** where the browser's canvas writes WebP (not Safari, as for still
    WebP): Save and Save As WebP of an animation write it (the canvas's WebP of each frame
    at the chosen quality, or our lossless writer's with Lossless on),
    with the delays and the loop (`ANIM` loop count).
  - The save options apply as for a still picture: GIF's Colors and Dithering to every
    frame; its Frame delay to a frame without its own delay, and to every frame when Use
    original timing is off. An APNG is always full colour (PNG's Colors is for a still PNG:
    an APNG's frames share one header and palette).
  - Every other format saves the picture as the Layers panel composes it, as before.
  - A picture with several layers and no Frames group saves as an animated GIF only when a
    Save As asks for frames or its layers have a GIF's delays (Save options): a frame for each
    visible layer, each drawn over the ones before, 100 ms or its own delay; the rest of this section is for a picture with a Frames group.
  - The writer of APNG and animated WebP (chunks only; the browser encodes each frame) is
    shared with the artboard's video export: `@gladoffice/platform/animated-image`
    (frames with a delay in ms each, and a loop count). The artboard's export keeps its
    output (forever, its frame rate's durations).
- **AI ops** (`image_apply`, group `frames`): `makeAnimation` (as the button), `setFrameDelay`
  (`frames`: frame numbers from 1, or all; `ms`), `reorderFrames` (`order`: the frame
  numbers in their new order), `addFrame` (`after`: a frame number, duplicated),
  `deleteFrame` (`frame`), `setLoop` (`plays`: 0 forever, 1–100) and `flattenFrames`. Each is
  one undo step of the batch, as the strip's actions. `image_read` lists the frames (number,
  layer name, delay, skipped) and the loop when the picture is an animation. A frames op on a
  picture that is not an animation (all but `makeAnimation`) is rejected, naming
  `makeAnimation`. The command line (CLI and MCP) opens and saves no animation (its formats
  are unchanged: no GIF, APNG or animated WebP), so its catalogue marks the frames ops not
  available headless and `image apply` rejects them, naming `live_connect` (a live Image tab
  runs them).
  (`packages/cli/tests/image.test.ts`: `image apply answers unavailable for the frames ops: the command line
opens and saves no animation`.)

Acceptance (`packages/image-editor/tests/animation.test.ts`): `Make animation puts the
top-level layers into a Frames group in one undo step`, `the canvas shows the shared layers
and the current frame only`, `a layer outside the Frames group appears in every frame of the
GIF`, `a hidden frame is skipped in the saved file`, `set delay for the selected frames is
one undo step`, `reorder frames and undo restores the order`, `add frame duplicates the
current frame with its delay`, `delete frame keeps the last frame`, `loop and times set the
plays`, `flatten frames to layers dissolves the group in one undo step`, `onion skin is
never in the output`; (`tests/animation-formats.test.ts`): `GIF delays and loop survive open,
save and open`, `APNG delays and loop survive open, save and open`, `animated WebP delays and
loop survive open, save and open`, `the APNG reader composes offsets, blend and dispose`,
`the WebP reader composes offsets, blend and dispose`, `a still PNG and a still WebP open as
before`, `an animation's GIF takes the save options' frame delay and colours`; (`packages/platform/tests/animated-image.test.ts`): `APNG chunks carry each frame's
delay and the plays`, `animated WebP chunks carry each frame's duration and the loop count`;
(`tests/agent-ops.test.ts`): `frame ops match the strip's actions`; (`tests/animation-play.test.ts`):
`playback shows each frame for its delay over the speed and stops at the first edit`,
`opening an animation does not play when reduced motion is preferred`.
E2E (`e2e/web/image-editor-animation.spec.ts`, Chromium): `Make animation shows the frame
strip`, `Play shows the frames in turn and Pause stops`, `a delay edited in the strip is saved
in the GIF`, `Add frame duplicates the current frame`, `Delete frame removes it`, `dragging a
frame reorders the layers and undo restores them`, `onion skin shows the next frame on the
canvas only`, `loop off writes a GIF that plays once`, `Set delay sets every selected frame`,
`Flatten frames to layers ends the animation`, `an APNG and an animated WebP open as frames`, `without ImageDecoder an APNG and an animated WebP open as frames through our readers`,
`Close hides the strip and the Animation button shows it again`.

### Budgets

Owner rule, 2026-11-11, for the full editor, the library browser and linked tabs: keep it
simple; keep JavaScript and WASM light (our own small code first, else the smallest library
with a permissive licence); load everything on use.

- **Nothing new in the first open.** The image editor's first open does not grow beyond
  its size at the end of the tools series (the final build of that series records it; the
  check's cap is that size rounded up to the next KiB). Each tool, filter, adjustment and
  dialog of the full editor is a module of its own, loaded when first used; so are the
  library browser and the linked-tab bridge (the host's and the shell's parts load when
  Open in a new tab or Edit in the Music editor is first chosen).
- **The layer model loads on use too:** the first open composites Normal layers only, as
  today. The compositing of blend modes, masks, groups and adjustment layers
  (`src/layers/`) and their parts of the Layers panel load when a document first has one
  (a PSD that brings them, or the first use of the blend select, Add mask, Ctrl/⌘+G or New
  adjustment layer); from then on that one function composites for the canvas, Apply,
  export and the thumbnails.
- **Shape layers load on use** (2026-11-23): the shape model, its layer operations, the
  rasterize question and the PSD mapping (`src/shape/`, `src/formats/psd-shape.ts`) load with
  the shape tools, the Pen's Make shape, Layer › Rasterize layer, or a document that has a
  shape layer; the first open keeps only the hooks (Layer model › Shape layers, Budgets).
- **The animation loads on use** (2026-11-18): the frame strip, playback, onion skin and the
  APNG and WebP frame readers and writers (`src/animation/`, and
  `@gladoffice/platform/animated-image`) load only when the picture is an animation (an
  opened animated file) or the Animation button is first pressed; the first open keeps
  only that button and the strip's place under the canvas. Its budget is the first open's
  93 KiB cap, never raised for it.
- **The status bar's zoom group loads after the first open** (2026-11-20): the shared
  `ZoomGroup` chunk (about 2 KiB Brotli, the one Music and SVG load after their first
  open) is imported when the status bar first shows, so it is not in the first open; the
  status bar's own −, percentage, + and Fit buttons it replaces leave the first open,
  which pays for the shared zoom keys (`@gladoffice/ui/zoom-keys`, in the `FileMenu`
  chunk every editor but Design and Slides opens with).
- **Build-24 tier move** (2026-12-04, after Smart Upscale & Enhance grew the first open):
  Busy's `landed` and `quiesce` joined the long actions (`src/editor/long-actions.ts`, fetched
  while idle, `likelyAfterOpen`; build 25 replaced both with the document queue, Busy), and
  so does the Move options' `transformBy`; the icons only
  parts loaded on use draw (the Layers panel's group chevrons and folder, the Move options'
  flips and turn, the Edit picture modal's Undo and Redo) join `vendor/lucide/late-icons.ts`;
  New adjustment layer's call moves into its menu (`PopupMenus.svelte`), Select › Feather's
  into its row (`FeatherRow.svelte`), and the shortcuts list's sections into
  `src/key-sections.ts` (the list and Help's keyboard page). No chunk is added.
  Second round (2026-12-04, on the integration tip): the shortcuts list's shown keys join
  `src/key-sections.ts` (the command search reads them too), the Ellipse and Feather masks
  leave `src/selection.ts` for `src/selection-shapes.ts` (the Ellipse tool, the Feather row,
  the AI's ops), a frame handle's reach leaves `src/view.ts` for `src/frame-reach.ts` (the Move
  frame's handles, the Crop tool), and all three travel in the long actions' chunk
  (`imageOnUse`, apps/web/config/shared-helpers.ts), fetched while idle; Edit › Cut and Copy's
  call moves into the menu rows, where Save As's card starts into
  `src/formats/save-options.ts` and its asking into `src/formats/ask-options.ts` (in the card's
  own chunk, which now loads beside the options' on a Save As that may ask), and the frame strip's and Batch convert's close icon (X) into
  `vendor/lucide/late-icons.ts`.
- Every web build checks where those rules put the modules in the built graph, not the rules
  alone (`imageChunkErrors`, tools/check-web-build.mjs): `src/editor/context.ts` is in the first
  open, the paste, Remove Background's merge (`src/cutout.ts`), the PDF page picker and
  `src/editor/modal-answer.ts` are in the `long-actions` chunk with the long actions, and each
  late-strings language but English is a chunk of its own (2026-12-12).
- **English of the parts loaded on use** (2026-12-23): of the editor's own dictionary, the first
  open carries only the English it can show itself (`firstOpen`, `src/locales/en.ts`). The words
  only later parts show (tool options, dialog fields, the frame strip, hints) are in
  `src/late/on-use.ts`; each such part, and the command search, imports `src/late/words.ts`,
  which adds them before the part draws. The other languages keep these words in their one file
  in `src/locales/`, checked against the full key set: moved to the late files, a part opened
  before its late file arrived would show English in another language. First open 102,866 → about 101,690 B, cap 102,106 B (102,400 B since 2026-12-24). Tests: `tests/words.test.ts`.
- **The packs' loaders** (2026-12-24, the first open was at its cap): what a pack loads when a tool,
  an option or a command is first chosen is named in `src/packs/on-use.ts`, in the `long-actions`
  chunk, since each dynamic import carries the list of every file its part needs. A tool chosen
  before that chunk has arrived waits for it, then for its own part. The key table's names that
  only the shortcuts list and the command search show, the Layers panel's mask hint and Patch's
  source hint joined `src/late/on-use.ts`, and the retouch brushes' dabs `src/tools/retouch/dabs.ts`.
- **Release-candidate tier move** (2026-12-16, after a refused workbook's Save As and the lazy
  dictionaries' retry grew shared chunks): a Save's encoding with a PNG's Info, carried text
  chunks and paper leaves the tab for `src/codec.ts` (`saveBytes`, which the capture already
  loads; test `save-bytes.test.ts`), and the loaders of Smart Upscale & Enhance, Smart Denoise,
  Colorize, the shortcuts list and the command search move to `src/editor/on-use.ts` in the
  long actions' chunk, so the first open no longer carries the list of files each of them
  loads. No chunk is added.
- **Tab's on-use code leaves the first open** (2026-12-24, after a PSD's kept fields and the
  copied move grew it): Export frames, Batch convert, the notices said once on opening or saving
  and the loaders of a library picture and the two size dialogs join
  `src/editor/on-use.ts`, which one loader reaches (`src/editor/load-on-use.ts`). Save As' options
  card is loaded by the save itself (2026-12-25; shell.md, Idle preload). No
  chunk is added; the moves and transforms stay in the first open, as a drag runs them at once.
- **Layers after first open** (2026-12-27): the editor reserves the desktop column's width
  and requests the Layers column, layer names and blend selector with the long actions at
  mount. The phone toggle keeps its state while they load. Command search waits for the
  column before reading its controls. Acceptance: `the first open defers the Layers column`
  (`tests/busy-lazy.test.ts`).
- **The pixel filters are one chunk** (2026-12-24): `image-filters` (`imageFilters`,
  apps/web/config/shared-helpers.ts), loaded with the first filter chosen; 14 chunks of 0.3 to
  1.4 KB each compress worse apart, 3.5 KB Brotli in all. Test:
  `the pixel filters are one chunk, without what layer styles, looks or the dialog load alone`
  (`apps/web/tests/shared-helpers.test.ts`).
- **The dialogs are two chunks** (2026-12-30): `image-adjust`, the adjustments' dialogs, loaded
  with the first of them opened (7.2 KB Brotli instead of 10.9 KB in 10 chunks), and
  `image-dialogs`, those only the opened editor loads: Image and Canvas Size, Rotate by an angle,
  Warp Text and Layer Style. The readers and writers of animated files are one too
  (`image-animation`). Test: `the adjustment dialogs are one chunk, those only the editor loads
another` (`apps/web/tests/shared-helpers.test.ts`).
- **The small tools and panels are four chunks** (2026-12-31): `image-tools` (painting,
  retouching, shapes, pen), `image-select` (selections, Crop, Liquify, Mesh Warp), `image-panels`
  (Layers, History, the pop-up menus) and `image-looks` (the filter and look dialogs), each
  loaded with the first of its parts used: 29 KB Brotli instead of 41 KB in 35 chunks. The whole
  editor was over its budget by such small chunks, which compress badly apart. What a batch
  recipe or the agent takes without the editor joins none of them. Test: `the image tools and
panels are four chunks, without what a batch recipe takes` (`apps/web/tests/shared-helpers.test.ts`).
  The smallest of those (0.2 to 0.8 KB) are with what loads them since 2027-01-01: the helpers
  several tools share in `image-outside`, and `image-look-run`, `picture-files`, `picture-losses`,
  `image-dialog-parts` and `image-ocr` for the rest. Test: `the small parts that load without the
editor are with what loads them, never a chunk each`.
- **Room in the first open** (2026-12-30; it was 104,141 B, over the cap of 102,400 B). A layer's
  pixels outside the canvas (`src/outside.ts`) had joined `long-actions`; the codec, the sizes
  and the texts import them too, and Batch convert, PDF and XPS load those without the editor, so
  Rollup could no longer count on the editor being there and cut its first open in two. They are a
  chunk of their own now (`image-outside`), which `long-actions` imports, so it is still fetched
  while idle and kept offline. A module that loads without the editor joins no editor chunk and
  imports no `src/late/words.ts`. The image ops that a batch recipe runs did the same again
  (2026-12-31): the stroke engine and the mask helpers they take are `image-paint`, and Smart
  Upscale's step is with `image-size`. Moved out besides, all of it used by later parts alone: a new
  size, a start again and several steps as one (`src/doc-steps.ts`, in the same chunk), the Layers column's icons and
  helpers, Colorize's call, and the English of command, filter, adjustment and history step names:
  the menus, the History panel, the shortcuts list, the command search and the assistant, which
  show them, import `src/late/words.ts`, as does the `long-actions` chunk, which every open loads
  with the Layers column (a Save As needs no further file for its card). `firstOpen` keeps the tools',
  modes' and first-open steps' names. A new filter or adjustment adds only its menu row. Tests:
  `the first open names no on-use word` (`tests/words.test.ts`), `pixels outside the canvas are a
chunk of their own, as parts without the editor load them` (`apps/web/tests/shared-helpers.test.ts`).
- The next feature added to the image editor first moves other code out to a later tier to make
  room: neither budget below is raised for it (owner decision, 2026-12-10, with the last raise).
- The whole editor with every module loaded may reach 287,400 B Brotli (289 KiB + 200 B until
  the image library's locale chunks were counted one, not all 20, and the parts the long
  actions load left a shared chunk for `long-actions`, 2026-12-12, lowered; 289 KiB until
  Remove Scratches & Dust's edge rule, a longer assistant catalog note and the lazy inert-except
  loader, owner-approved 2026-12-11; 272 KiB until the Beta
  photo and Move batch moved into Alpha, owner decision 2026-12-10, all of it on use; 264 KiB until the
  owner-mandated Alpha Auto adjustments, 2026-12-10, whose code loads on use but counts here; 260 KiB until the
  owner-mandated AI parity and OCR for AI, 2026-12-07; the agent code loads only when the
  assistant is used), and the first open
  stays within 100,864 B Brotli (98.5 KiB, owner decision 2026-12-11; 100,700 B until then;
  100,000 B until that batch, whose Text press, Move layer list and
  Filter rows are on the open screen; 99,300 B until the Auto adjustments menu rows, 2026-12-10), measured with a stable stand-in for each chunk hash (architecture.md,
  Compressed sizes; 99,027 B on build 36; 97,500 B for a day on sizes measured with one placeholder
  for every hash, which under-counts, so 99,300 B is a measurement correction, owner 2026-12-08) (92.3 KiB at the end of the tools series; owner decision,
  2026-11-11; 93 KiB until the owner's unified Keyboard shortcuts button, 93.25 KiB until the
  owner's Settings button and AI rotate, 2026-11-20, 93.75 KiB until the shared toast tokens and
  the lazy Patch loader stub, owner OK 2026-11-20, applied 2026-11-21; 94 KiB until command search's button,
  key and command ids, 2026-11-21; 94.75 KiB until the owner round of 2026-11-23, owner: "the
  layers header, lock, thumbnails, Move auto-select, selection-in-history and the healing icons
  are needed at first open"; 96 KiB until the shared Select of the Layers blend mode, which is on
  the open screen, coordinator 2026-12-07, with the time budget 860 → 866 ms, measured on build 35, then 99,300 B until hashes were normalised); `tools/check-web-build.mjs` checks both, and every final report gives both
  sizes. The format modules are counted apart, as before. The whole-editor total counts
  one locale chunk, the largest, since only one loads (owner decision, 2026-11-19), and the
  same for each other string set, the image library's and the late strings'; English is
  counted with the editor's own code.

### Off the page (worker audit, 2026-11-24)

The heavy pixel work leaves the page's thread or its per-pixel JavaScript (the worker audit's
rows I1–I4 and W1). Every new worker and module loads on use, never in the first open.

- **Blend modes on the canvas.** In the layer model's compositing (`src/layers/composite.ts`)
  a pixel layer without a mask or a layer style, and a group with its own blend mode and no
  mask, are drawn on a 2D canvas (`OffscreenCanvas`) with `globalCompositeOperation` set to
  the mode (all 16 have one) and `globalAlpha` to the opacity (`src/layers/native-blend.ts`).
  A run of such layers shares one canvas: the pixels go up once and come back once. Masks,
  layer styles, adjustment layers and a pass-through group's opacity stay on the formulas
  (JavaScript), as does everything where there is no `OffscreenCanvas` (the command line, the
  unit tests). The canvas keeps 8-bit premultiplied colour, so it may differ from the
  formulas (measured in Chromium, 2026-11-24): by at most 2 levels a channel where the result
  is opaque and 5 where it is at least half opaque, more only where it is nearly transparent
  (where the colour barely shows); the alpha by at most 1.
- **The bottom layer is copied.** Flattening Normal layers (`flatten`, `flattenBox` in
  `src/pixels.ts`: the canvas, export, an opened picture) copies the bottom visible layer when
  it is at full opacity instead of blending it over nothing, a pixel at a time; the layers
  above blend as before. Only the colour under a fully clear pixel may differ, which never
  shows. A one-layer photo's open, preview redraws and filter OK no longer spend seconds there
  (measured on an 8000 × 6000 JPEG, 2026-11-25).
- **Filters in a worker.** The Filter dialog's preview and its OK, the rows applied at once
  (Find edges) and Ctrl/⌘+Alt+F run the filter's pixel map (`def.render`, a pure function of
  the pixels) in a filter worker (`src/filters/filter.worker.ts`, one a run,
  `@gladoffice/platform/worker-task`): a copy of the layer (or of the preview's scaled copy)
  is transferred in and the result transferred back. The preview is latest-wins: one run at
  a time; values changed while it runs wait, and only the newest runs next; Preview off,
  Cancel and closing the dialog terminate the run. OK sets the busy state with the notice
  "Applying the filter… 40%" (the share the filter reports; Gaussian blur, Unsharp mask,
  High pass, Median, Motion blur and Reduce noise report it) and the notice's Cancel and
  Escape: the worker is terminated, no step is recorded and the layer is as it was. Where a
  worker cannot start (tests, a worker that fails to load) the filter runs on the page as
  before. The agent's and the command line's filters run on their own thread as before.
- **Opening a large picture.** A picture the browser decodes (PNG, JPEG, WebP, …) of more
  than 4 megapixels goes to the format worker as its decoded bitmap (transferred), which
  draws it at the editor's size (at most `MAX_SIDE` a side) and transfers the pixels back; a
  smaller one is drawn on the page, as a worker's start costs more than it does. A TIFF, PSD
  or animated GIF is scaled to the editor's size in the format worker (`fitToEditor`,
  `fitLayersToEditor`), which also flattens Normal layers; the file's bytes go in and every
  pixel buffer comes back transferred, never copied.
- **Opening an SVG** (2026-12-23). An SVG decodes through an image element only, and drawing
  that element on a canvas renders the whole drawing on the page (4 s for 17,000 paths). It is
  turned into a bitmap first (`createImageBitmap` of the element), which a Chromium engine
  renders off the page's thread with the same pixels. The element is drawn as before for a
  drawing larger than the editor's size (it must be rendered at the smaller size to stay
  sharp) or without a size of its own, and in WebKit (its bitmap has other pixels) and Firefox
  (it renders the bitmap on the page too).
- **Reading and writing a file's bytes** (2026-12-23): the format worker also reads and writes
  a TGA, finds a camera RAW's preview, reads a PNG's Info, paper and profile, and finishes a
  Save (`src/formats/finish.ts`: what the opened file gives, a PNG's Info and paper). What a
  JPEG, WebP, AVIF or TIFF loses is read on the page, so a photo opens without waiting for a
  worker to start.
- **AI fill keeps its model.** The AI fill's worker (`src/ai-fill.worker.ts`) keeps its
  onnxruntime session; the page keeps the worker for 60 s after a fill (the cut-out's pattern,
  `packages/cutout/src/client.ts`), so the Spot healing brush's strokes after the first do
  not open the model again. Cancel still terminates it; the next fill starts a new one.
- **Quick selection per frame.** Its growth keeps its stack in a typed array, and the
  pointer's moves are gathered and painted once a frame; the release paints what is left
  before the stroke ends.

Acceptance:

- `the canvas composites every blend mode as the formulas do, within the browser's rounding`
  (`tests/native-blend.test.ts`, Chromium through Playwright)
- `composite draws plain blended layers on one canvas and keeps masks, styles and adjustments on the formulas`,
  `the bottom layer at full opacity is copied, not blended, and the layers above blend as before` (`tests/native-blend.test.ts`)
- `a filter previews in its worker, newest values winning, and Cancel terminates it`,
  `OK runs the filter in its worker with its share done; Cancel records no step`,
  `a filter without a worker runs on the page` (`tests/filter-worker.test.ts`)
- `the format worker scales a large picture to the editor's size and transfers it`,
  `a small picture is drawn on the page`, `an SVG is drawn from a bitmap of its image element`,
  `an SVG larger than the editor or without a bitmap is drawn from its element`
  (`tests/open-worker.test.ts`)
- `the AI fill reuses its worker for a fill within the idle time and lets it go after`,
  `cancelling an AI fill terminates the kept worker` (`tests/ai-fill.test.ts`)
- `the AI fill worker opens the model once for several fills` (`tests/ai-fill-worker.test.ts`)
- `quick selection paints once a frame and the release paints the rest` (`tests/select2.test.ts`)

### Acceptance (test names)

`packages/image-editor/tests`:

- `blend modes composite by the standard formulas`
- `a layer mask hides the layer and painting on the mask changes it`
- `a group composites its layers alone unless it passes through`
- `an adjustment layer changes what is under it and its values can be edited again`
- `PSD keeps blend modes, masks, groups and adjustment layers`
- `quick selection grows over similar colours and stops at an edge`
- `select subject makes the cut-out's mask the selection`
- `a pen path with smooth points becomes a selection, a fill and a stroke`
- `mesh warp moves the picture with its points and leaves the edges when they stay`
- `liquify pushes, twirls, puckers, bloats and reconstructs`
- `smudge with finger painting starts from the foreground colour`
- `vertical text runs top to bottom in columns from the right`
- `text stroke and shadow are drawn with the text`
- `levels, colour balance, black and white, threshold and gradient map change the colours as set`
- `gaussian blur, unsharp mask, noise, reduce noise and pixelate filter the layer inside the selection`
- `the last filter repeats`

E2E Chromium (one spec a package, `e2e/web/image-editor-<part>.spec.ts`):

- `image-editor-layers.spec.ts`: `a masked layer in a group with a blend mode saves as PSD and opens again the same`
- `image-editor-select2.spec.ts`: `quick selection and a pen path select parts of a picture`
- `image-editor-warp.spec.ts`: `mesh warp and liquify change the picture and each undoes in one step`
- `image-editor-text.spec.ts`: `vertical text with a stroke and a shadow becomes a layer`
- `image-editor-filters.spec.ts`: `levels and a Gaussian blur preview, apply and undo`

## AI (owner-delegated decision, 2026-11-12)

The image editor works with the AI as Docs, Sheets, Slides, PDF and Music do
(agent-editors.md: shared catalogs, guides, the `*_read` / `*_apply` conventions; ai.md).
Every AI control is hidden until a provider is configured; AI edits go through the same
undoable operations as the user's own. Nothing of this is in the editor's first open: the
agent surface (`src/agent/`) loads when the assistant first talks to an Image tab or the
CLI/MCP tool is first called. The first open does not even hold the list of the surface's files:
it imports a small loader (`src/agent/open.ts`) whose chunk lists them for preloading
(2026-11-20: the list had grown to 31 files, about 0.4 KiB Brotli of the first open).

- **Read** (`image_read {section?}` in the app; `{part?}` over MCP and `--part` on the command line, as the viewers name it): the picture as compact text: its size, the layers
  top first (index, name, kind: pixels, text, shape, group, adjustment with its values; visibility,
  opacity, blend mode, mask, `locked`, the active one; a pixel, text or shape layer's content
  box `box [x0, y0, x1, y1]` round its pixels that are not wholly transparent, or `empty`, so
  that an agent can measure what it aligns, fits or crops), the selection (none, or its box and the share
  of the picture it covers), the history (step names, the current position), the
  foreground and background colours. `section: "pixels"` adds a small description made by
  rules (the main colours of the picture and of the selection, the alpha share): no model is
  run to describe it. When the provider's model reads pictures, the surface also hands it a
  preview of the flattened picture (at most 1024 px on the longer side) on request. The
  preview is composited over a light grey checkerboard, so transparency shows even to a
  model whose provider drops the alpha channel (removing a background only lowers alpha:
  the hidden pixels keep their colours), and its text line carries the transparent and
  semi-transparent shares of the picture, as the pixels section does ("transparent 62%,
  semi-transparent 3%", or "opaque").
- **Apply** (`image_apply {ops}`): one batch, one undo step named after the batch's first
  op ("AI: Levels"); a rejected op names its index, reason and usage and nothing of the
  batch is applied. Ops, by group (the guide lists each group's fields):
  - **adjust:** every adjustment of the registry (brightness/contrast, hue/saturation,
    curves, levels, colour balance, black and white, threshold, gradient map, invert,
    desaturate) with its values, on the active layer or as an adjustment layer;
  - **filter:** Gaussian blur, unsharp mask, add noise, reduce noise, pixelate;
  - **size:** crop (a box, with an optional angle), image size (width, height or percent),
    canvas size (width and height about an anchor, the new area transparent or, with
    `fill`, that colour on the bottom layer: Canvas size of the Image menu), flip, rotate
    (`direction` left or right, 90°, or `angle` in degrees, −359.9 to 359.9, clockwise
    positive: Image › Rotate by angle…, the same code, so the canvas grows to the turned
    bounds with transparent corners and white masks, the selection turns with it and a
    multiple of 90° is the lossless turn; give one of the two; owner request, 2026-11-21;
    the step of any other angle is named as the dialog's, `rotateAngle` of the late
    dictionary in the interface language, which the surface loads before it applies;
    English on the command line);
  - **select:** all, none, invert, feather, rectangle, ellipse, by colour (a point or a
    colour, tolerance, contiguous), subject (the cut-out model), and **by description**
    (only when the provider's model reads pictures: the model answers with a box or points
    on the preview, which seed Select subject or Quick selection; without such a model the
    op is rejected with that reason); **lasso** and **polygonal lasso** from a list of
    points, and **quick selection** from seed points (Strokes and outlines, below);
  - **layer:** add, duplicate, delete, rename, reorder, visibility, opacity, blend mode,
    lock (`setLayer {locked}`, the Layers lock button: a lock is undone before the op's other
    changes and set after them), group, add a mask from the selection, merge down, set the
    active layer; align, flip, rasterize and ungroup (Layer tools, below); **move** the
    selection's pixels or the whole layer by `dx`, `dy` picture pixels (the Move tool), and
    **transform** them (the free transform: `scaleX`, `scaleY` in percent, `angle` in
    degrees clockwise, about `center`, by default the middle of the selection's box or of
    the layer's opaque pixels); the selection follows its pixels, as in the app, and a shape or
    text layer keeps its geometry or text by the Move tool's rule (`tests/agent-layer-tools.test.ts`:
    `move and transform keep a shape layer's geometry, as the Move tool does`); **layer
    via copy** and **delete selected** (Layer extras and shape layers, below);
  - **paint:** fill the selection or layer with a colour, gradient, a shape, text (with
    its options). Fill, gradient and shape paint the layer's pixels, never its mask, in
    full colour, also while the user has the mask as the paint target (owner decision,
    2026-11-17); text adds a layer; the guide says so on each of them and on the group;
    **brush**, **eraser** and **smudge** strokes along a list of points (Strokes and
    outlines, below), which paint the layer's pixels too, never its mask; **edit text** of
    an existing text layer and editable **shape layers** of every kind of the shape tools
    (Layer extras and shape layers, below);
  - **picture:** remove background; upscale (`upscale {scale: 1 | 2 | 4, layer?}`, the same
    model and steps as Smart Upscale & Enhance; 1 is Enhance (keep size); a larger result above `MAX_SIDE`
    a side or `MAX_AREA` in all is rejected with that reason, as the dialog does
    (`tests/limits.test.ts`: `the agent refuses an upscale above the largest area, though each side
fits, and its guide names both limits`); like the cut-out it needs its model, which runs in
    the app, so the CLI rejects it with that reason); Smart Denoise (`smartDenoise {keepGrain?,
layer?}`, Smart Denoise above; the CLI runs it when the denoise model is installed); insert a library picture as a layer (a name from the
    existing `picture_search`), or in the app a picture the user attached to the message
    (`insertPicture {name: "attachment:<index>"}`, owner-approved 2026-11-30): a PNG, JPEG
    or WebP checked by its bytes, decoded by the editor's own codec and added as a new
    pixel layer named after the file, scaled down to fit and centred, as a library picture
    is. A Stop while it is read or decoded fails the batch, which rolls back
    (workspace-agent-host.md, Run attachments; `insertPicture adds an attached picture
as a layer`, `insertPicture refuses an attachment that is not a picture`, `a Stop while
an attached picture decodes adds nothing`). On the command line (CLI and MCP, 2026-12-06,
    IM5) `name` is a library picture's id from `design pictures` (`design_pictures`), when
    the image library is there, or else a picture file's path (absolute, or relative to the
    working directory, inside `GLADOFFICE_ALLOWED_ROOTS`), read as `image read` reads it (an
    SVG is refused) and added the same way, named after the file (`image apply inserts a
library picture and a picture file as layers`). Remove
    background reports the layer's transparent share
    afterwards; when the cut-out model leaves every pixel as it was, the op is rejected with
    that reason instead of reporting a change;
  - **frames:** make an animation, a frame's delay, the frames' order, add and delete a
    frame, the loop, flatten frames to layers (Full image editor → Animation); in the app
    only, since the CLI opens and saves no animation;
  - **retouch**: spot healing, healing brush, clone stamp, dodge or burn, blur or
    sharpen brush as strokes along a list of points (Retouch ops, below), and
    **content-aware fill** of the selection (Strokes and outlines, below);
  - **document:** `newImage {width, height (1 px to MAX_SIDE), background? (#rrggbb, default
white), transparent?}`, the start card's Start drawing: a blank picture of one layer,
    only as the first op of a batch and on a picture without history that was not opened
    from a file (a new image); otherwise it is rejected. It is an undo step of the batch, so a rejected batch keeps
    the picture. `image apply` on a file that does not exist yet makes it with this op,
    and refuses it on one that exists (agent-editors.md, New files); and setDocumentInfo, the picture's Info.
- **Retouch ops** (audit P3; no switch: they ship in Alpha (owner decision, 2026-11-19)
  and reach the agent through the existing `image_apply`). Each op is one stroke of the
  tool of the same name (Paint tools, Retouch tools), run by the tool's own pixel code: the
  same dabs a quarter of the size apart along the path, the same falloff, the same per-dab
  change; the agent gives the path instead of the pointer, with no smoothing and full pen
  pressure. The stroke keeps to the selection (weighted by it), paints the active layer's
  pixels (never its mask, as the paint ops) and needs a pixel layer. Fields:
  - `points` (required): the stroke's path, a list of `[x, y]` in picture pixels, 1 to 2000
    points in order; one point is one dab. A path wholly outside the picture is rejected.
    The path is cut to the picture grown by the brush's radius before its dabs are laid
    (`src/agent/path.ts`; Codex review, 2026-12-01: one far point made the dabs unbounded),
    which paints nothing less: where it leaves the grown picture and comes back the pen
    lifts, and a segment crossing the picture with both ends outside paints across it. The
    path inside may be at most 100 × (width + height) px long; a longer one is rejected
    with `out_of_range`, its length and the limit (split it into several ops). The same
    holds for the paint strokes and quick selection below.
  - `size`: the dab's diameter in picture pixels, 1–300, default 16 (the brush's);
    `hardness`: the share of the radius at full strength, 0–100 %, default 70 (spot healing
    has none: its marks are hard, as the tool's are); `layer` as for the other ops.
  - `spotHeal {points, size?}`: the painted area is filled from the pixels round it by the
    content-aware fill, searching only within max(24, size) px of the stroke (the tool's
    margin). In the app the fill runs in the patch worker; the CLI and MCP, which have no
    `Worker`, hand the ops the same `inpaint` to run in-process (`ApplyEnv.fill`,
    `inProcessFill`), so the fill's code never joins the page.
  - `cloneStamp {source, points, size?, hardness?, opacity?, sampleAll?}`: `source` (`[x, y]`,
    required) is where the first point copies from (the Alt-click); every point copies the
    pixel at the same offset, read from the picture as it was before the stroke.
    `opacity` 1–100 %, default 100; `sampleAll` reads the visible picture (Sample: All layers)
    instead of the layer. Pixels whose source lies outside the picture stay as they were.
  - `healingBrush {source, points, size?, hardness?, sampleAll?}`: the clone stamp's stroke,
    then the painted area keeps the source's texture blended into its surroundings (the
    membrane of `src/clone.ts`), as on release of the tool.
  - `tone {mode, points, size?, hardness?, range?, exposure?}`: `mode` `dodge` (lighten) or
    `burn` (darken), required; `range` `shadows`,
    `midtones` (default) or `highlights`; `exposure` 1–100 %, default 50.
  - `focusBrush {mode, points, size?, hardness?, strength?}`: `mode` `blur` or `sharpen`,
    required; `strength` 1–100 %,
    default 50.
  - Each op is a history step named after its tool (Spot healing brush, Clone stamp; `tone` and
    `focusBrush` after their mode: Dodge, Burn, Blur, Sharpen), inside
    the batch's one undo step. The guide's `retouch` group lists the fields; the summary line
    names the op, the layer and the painted box. They run in the CLI and over MCP as in the
    app (nothing of them needs a browser or a model). `contentAwareFill` is in the same
    group but takes no path: it fills the selection (Strokes and outlines, below).
- **Strokes and outlines** (owner-approved, 2026-11-30; AI gaps audit, image items 2–4; no
  switch, through the existing `image_apply`). The brush, eraser and smudge, the lasso, the
  polygonal lasso and quick selection along a list of points, and content-aware fill of the
  selection, each run by the tool's own code with the agent's path in place of the pointer
  (no smoothing, full pen pressure), as the retouch ops are. Each op is a history step named
  after its tool (Brush, Eraser, Smudge, Lasso, Polygonal lasso, Quick selection,
  Content-aware fill) inside the batch's one undo step; a selection op records its step
  even when the batch changes no pixel, so a batch of them alone is one undo step ("AI:
  Lasso") that brings back the selection before it. Nothing of them needs a browser or a
  model: they run in the CLI and over MCP as in the app. While any batch runs the editor is
  busy (the long actions' state: no pointer or key input; `PictureAgentHost.busy`), since
  the batch's step stays open while it awaits a fill or a model and a manual edit then would
  join it and go with the AI's undo (Codex review, 2026-12-01). `expand` is a row pass and a
  column pass of sliding counts, linear in the picture whatever the radius.
  - **Paint strokes** (group `paint`): `points` and `layer` as for the retouch ops (1–2000
    `[x, y]` picture pixels in order, one point one dab; a path wholly outside the picture
    is rejected with `out_of_range`; a layer without pixels is rejected), `size` 1–300 px
    (default 16) and `hardness` 0–100 % (default 70), the brush's defaults. The stroke is the
    Brush tool's (`Stroke`, src/stroke.ts): dabs of its tip a quarter of the size apart, a pixel
    never painted twice over, weighted by the selection, on the layer's pixels, never its
    mask.
    - `brush {points, color?, size?, hardness?, opacity?, tip?, dynamics?, layer?}`: paints
      `color` (`#rrggbb`, foreground or background; default the foreground colour);
      `opacity` 1–100 %, default 100.
    - `eraser {points, size?, hardness?, opacity?, tip?, dynamics?, layer?}`: lowers the
      alpha under the path by `opacity` (default 100: transparent).
    - `smudge {points, size?, hardness?, strength?, tip?, dynamics?, layer?}`: drags the
      colour under the first point along the path, each dab mixing the colour it carries
      with the pixels under it; `strength` 1–100 %, default 60 (the tool's).
    - `tip {shape?, roundness?, angle?, angleFollowsStroke?}` and `dynamics {taperStart?,
taperEnd?}` are the tools' Brush tip and taper (Tools, above), with the same defaults;
      unknown fields in them are rejected, so later fields (pressure, curves, flow, seed,
      scatter, grain, ink load) can join them without changing what an op means today.
      Example: a painterly dab is `{"op":"brush","points":[[40,60],[52,58]],"size":10,
"tip":{"shape":"bristle","roundness":35,"angle":90,"angleFollowsStroke":true},
"dynamics":{"taperStart":3,"taperEnd":6}}`.
  - **Path selections** (group `select`; `mode` replace, add or subtract, default replace,
    as the other select ops):
    - `selectLasso {points, mode?}`: the freehand outline through the points (3–2000), closed
      back to the first point, filled into an antialiased selection by the Lasso tool's code
      (`lassoMask`, src/selection.ts).
    - `selectPolygon {points, mode?}`: the Polygonal lasso: `points` are its corners (3–200),
      the same code. An outline of either that encloses no pixel of the picture is rejected
      with `out_of_range`.
    - `quickSelect {points, size?, sampleAll?, mode?}`: one stroke of Quick selection
      through the seed points (1–2000; one point is one dab): the brushed pixels are selected
      and the selection grows over neighbouring pixels near the mean colour under the brush,
      stopping at edges (its growth, `src/tools/select2/grow.ts`, is the tool's). `size` is
      the brush, 1–300 px, default 16; it samples the active layer, or the visible picture
      with `sampleAll` or when the active layer has no pixels. A path wholly outside the
      picture is rejected with `out_of_range`.
  - **Content-aware fill** (group `retouch`, the Select menu's Content-aware fill):
    `contentAwareFill {expand?, layer?}` fills the selected pixels of the layer from the rest
    of the picture by the editor's fill (`fillSelection`, src/patch.ts: the patch worker in
    the app, or the AI model when the user chose the AI fill; `inProcessFill` on the command
    line), a soft selection mixed in by its value. `expand` 0–50 px (default 0) grows the
    hole first, every pixel within that distance of a selected one filled in full, so the
    soft edge of a cut-out leaves no halo. Without a selection it is rejected with that
    reason and the recipe; the selection stays as it was. To remove an object: `selectSubject`
    or `selectDescription` (or `selectLasso` round it), then `contentAwareFill {expand: 4}`;
    the guide gives this recipe on the op.
- **Layer extras and shape layers** (through the existing `image_apply`). Each op is a
  history step named as the user's own
  command, inside the batch's one undo step.
  - `layerViaCopy {layer?}` (group `layer`; Layer via copy, Ctrl/⌘+J, the same
    `copySelected`): the selected pixels of the layer (all of it without a selection; a soft
    selection scales their alpha) as a new layer above it, named as the editor names a new
    layer; it becomes active. Needs a pixel layer.
  - `deleteSelected {layer?}` (group `layer`; Delete, `clearSelected`): the selected pixels
    of the layer become transparent, a soft selection in part; the selection stays. Without
    a selection it is rejected ("select first; selectAll clears the whole layer"), so a
    batch never empties a layer by accident. `layerViaCopy` then `deleteSelected` on the
    source layer is Layer via cut.
  - **Editing an adjustment layer:** an adjustment op whose `layer` is an adjustment layer
    of the same adjustment changes that layer's values (the fields given over its current
    ones, as the Layers panel's dialog does: `setAdjustment`), one step named after the
    adjustment; `asLayer` still adds a new adjustment layer above. An adjustment layer of
    another adjustment is rejected, naming the one it holds.
  - `editText {layer?, text?, x?, y?, size?, color?, font?, bold?, italic?, underline?,
vertical?, strokeWidth?, strokeColor?, shadow?}` (group `paint`; needs
    the browser's text drawing, as `text`): redraws an existing text layer from its source
    with the fields given (Text stays editable: `editText`, one step "Edit text"); `x`, `y`
    change its text origin. A layer that is not a text
    layer, a locked layer or an op that gives no edit field is rejected. Replacing the text
    uses one run in the current base style with the supplied changes. A style-only edit
    applies the supplied fields to each run and preserves its other style fields.
    `italic` and `underline` are run styles, as `bold`; `vertical`, `strokeWidth`,
    `strokeColor` and `shadow` are the Text options of the whole layer (as `text` takes them;
    the other shadow settings keep their values), so a vertical text reopens vertical in the
    text box. `text` takes `italic` and `underline` too (`edit text sets italic, underline,
vertical, stroke and shadow`, `packages/image-editor/tests/agent-layer-extras.test.ts`).
  - `shapeLayer {shape, x?, y?, width?, height?, from?, to?, fill?, stroke?, strokeWidth?,
radius?, sides?, points?, lineWidth?}` (group `paint`): a new **shape layer** above the
    active one, as a drag of the shape tools makes (Shape layers: `addShapeLayer`, named
    "Rectangle 1"…, a step named after the shape), which stays editable in the app (the
    options bar, Move and free transform keep its geometry). `shape` is `rectangle`,
    `roundedRectangle` (`radius`, default 16), `ellipse`, `polygon` (`sides` 3–12, default
    5), `star` (`points` 3–12, default 5) by the box `x`, `y`, `width`, `height`; or `line`
    and `arrow` from `from` to `to` (`[x, y]`), `lineWidth` 1–100 px (default 4), the arrow's
    head at `to`. `fill` is the colour (default the foreground; a line's colour), `stroke` a
    stroke colour inside the edge (none by default; not for lines) and `strokeWidth` its
    width, 1–100 px (default 4). A box or line with nothing to draw, or a missing box or
    ends, is rejected. The existing `shape` op still paints a rectangle or ellipse into the
    layer's pixels; its note points to `shapeLayer` for an editable shape.
- **Layer tools** (AI parity, 2026-12-07; through the existing `image_apply`, so the app's
  assistant, the CLI and MCP alike, all without a model or a browser). Each op runs the
  editor's own code and is a history step named as the user's command, inside the batch's
  one undo step:
  - `fitCanvas {}` (group `size`; Image › Fit canvas to content, `fitCanvas`): the canvas made
    the box round every pixel layer's content, outside the canvas included; a picture that fits
    already is left as it is and the result says so.
  - `revealAll {}` (group `size`; Image › Reveal All, `revealAll`; Beta): the canvas grown to
    show every pixel the layers keep outside it (Pixels outside the canvas); nothing outside is
    left as it is and the result says so. `crop` takes `deleteCropped` (default false).
  - `alignLayer {align, layer?}` (group `layer`; the Move tool's Align buttons): `align` is
    `left`, `hCenter`, `right`, `top`, `vCenter` or `bottom`; the layer's content box moves by
    whole pixels (`alignOffset`) onto the selection's box, or the canvas without a selection,
    as one Move step; the selection stays. A shape layer keeps its geometry and a text layer
    its text, as a Move keeps them.
  - `distributeLayers {axis, layers}` (group `layer`; the Move tool's Distribute), and
    `layers` in the layer ops: Layer model › Several layers.
  - `flipLayer {direction, layer?}` (group `layer`; the Move tool's Flip horizontally and
    vertically, `flipH`/`flipV` of the free transform's corners): the selection's pixels, or
    the layer's content in its box, mirrored in place, one step Flip horizontal or Flip
    vertical; the selection follows its pixels. `flip` still mirrors the whole picture.
  - `editShape {layer?, fill?, noFill?, stroke?, noStroke?, strokeWidth?, strokeAlign?,
strokeCap?, strokeJoin?, strokeDash?, lineWidth?, radius?, sides?, points?}` (`strokeAlign`: inside, center or outside; `strokeCap`, `strokeJoin`, `strokeDash` in stroke widths; none for lines) (group `paint`; the options bar's Edit shape, `changedShape` and
    `setShape`): changes an existing shape layer, one step Edit shape. `radius` is for a
    rounded rectangle, `sides` a polygon, `points` a star, `lineWidth` a line or an arrow, which
    take no stroke; a field for another kind, a colour given with its removal, no field, a
    layer that is not a shape layer or a locked layer is rejected with that reason.
  - `rasterizeLayer {layer?}` (group `layer`; Layer › Rasterize layer, `dropSource`): a shape
    or text layer keeps its pixels and becomes a plain pixel layer; any other layer is rejected.
  - `ungroupLayer {layer?}` (group `layer`; Ungroup layers, `ungroup`): the group, or the
    group the layer is in, dissolved; its layers stay in place. A layer neither a group nor in
    one is rejected.
  - `selectFromLayer {layer?}` (group `select`; Ctrl/⌘-click on a layer's thumbnail,
    `alphaMask`): the layer's alpha replaces the selection, a step Load selection; the active
    layer stays.
  - `pickColor {point, layer?}` (group `paint`; the Eyedropper as a read): the result line
    gives `#rrggbb` and the alpha (0–255) of the pixel at `point`, of the visible picture or,
    with `layer`, of that layer's own pixels. It changes nothing, so a batch of reads adds no
    history step and the active layer stays. The foreground colour is not set (the
    command line has none); the agent passes the colour on to the next op.
  - `removeColor {color?, tolerance?, fromEdges?, layer?}` (group `picture`; Remove background ›
    By color, `removeBackground` of `@gladoffice/cutout/colour`, no model): the layer's pixels
    within `tolerance` % (default 15, as the dialog) of `color` (default the most common corner
    colour, `cornerColor`) become transparent, only those reached from the picture's edges
    unless `fromEdges` is false, with the dialog's soft edge; one step Remove background. When
    no pixel is near the colour it is rejected ("nothing changed").
- **Pixel art ops** (owner decision, 2026-12-04; Pixel art), group `pixel`, through the
  existing `image_apply`; each paints the active (or given) pixel layer's pixels, never its
  mask, exactly (no anti-aliasing, no blending), keeps to the selection hard (selected at 50 %
  or more) and is a history step of its own inside the batch's one undo step:
  - `pixelArt {on}`: the picture's Pixel art mode, a step of the batch without pixels (so the
    editor hears of it, and a rejected batch or its undo brings the mode back; review,
    2026-12-04). The step changes no saved bytes (`Step.noPixels`): a saved picture stays
    saved, so a Save never re-encodes it for the mode alone. The editor follows the mode
    once the batch has landed, never during it, so a rejected batch leaves the tools'
    settings as they were. `setPixels` and `bucket` keep only the tiles they change for undo,
    and a pixel already of its colour is no change (no step, Redo kept). In the app the editor follows it
    (tools' pixel options, the Pencil, the grid); on the command line it lives for the batch
    only (no file keeps it) and sets the defaults below. `image_read` says `pixel art: on`.
  - `pencil {points, color?, size?, erase?, layer?}`: the Pencil's stroke along `[x, y]`
    points (1–2000), each point the pixel it falls in, joined by straight pixel lines; `color`
    a colour (`#rrggbb`, "foreground" or "background"; default the foreground), `size` 1–64
    whole pixels (default 1), `erase` true clears the pixels to transparent instead. Step
    "Pencil".
  - `setPixels {pixels?, rows?, palette?, x?, y?, layer?}`: exact pixels. `pixels` is a list of
    `{x, y, color}` (up to 65,536); `rows` a list of strings, one character a pixel, from
    (`x`, `y`) (default 0, 0) to the right and down, each character a key of `palette` (an
    object of one-character keys to colours) and `.` or a space leaving the pixel as it is. A
    colour is `#rrggbb`, `#rrggbbaa` or "transparent". A pixel outside the picture is rejected
    with `out_of_range`, a character not in the palette with its row and column; the whole
    op changes nothing then. Step "Set pixels".
  - `bucket {x, y, color?, tolerance?, contiguous?, antiAlias?, layer?}`: the Paint bucket at
    the pixel (`x`, `y`): `tolerance` 0–100 % (default 0 in pixel art mode, else 15),
    `contiguous` (default true), `antiAlias` (default false in pixel art mode, else true).
    A point outside the picture is rejected. Step "Paint bucket".
  - `imageSize` takes `resample`: `smooth` or `nearest` (default `nearest` in pixel art mode,
    else `smooth`), as the dialog's Resampling.
    Acceptance (`tests/agent-pixel.test.ts`): `setPixels writes exact colours from a list and
from rows with a palette`, `setPixels rejects a pixel outside the picture and an unknown
character, changing nothing`, `pencil ops paint and erase exact pixels with no gap`, `bucket
fills exact colour without anti-aliasing`, `imageSize with nearest makes no new colours`,
    `pixelArt sets the defaults of the later ops and image_read shows it`; CLI
    (`packages/cli/tests/image.test.ts`): `image apply draws pixel art in a PNG on disk`.
- **Masks:** a mask is made by `addMask`, from the selection at that moment (white where
  selected, black elsewhere; all white without a selection); a layer with a mask rejects a
  second `addMask`. Since 2026-11-14 (owner decision, #28; AI evaluation proposal 3) the
  AI edits and deletes masks with the same operations as the Layers panel and the brush on
  a mask: **`editMask`** `{layer?, fill?, invert?, enabled?}` paints the mask inside the
  selection (all of it without one) with a grey, `fill` 0–100 (100 shows the layer there, 0
  hides it; a soft selection blends), inverts it there (`invert`), or turns it off and on
  (`enabled`, the panel's Disable/Enable); **`deleteMask`** `{layer?, apply?}` removes the
  mask, after multiplying it into the layer's alpha with `apply` (the panel's Delete mask
  and Apply mask). A layer without a mask rejects both with that reason; the layer's pixels
  never change except by `apply`. The guide says to shape the selection first (select
  subject, by colour, rectangle, ellipse, feather, invert), then `editMask` or `addMask`,
  and gives the vignette recipe addLayer black, selectEllipse, feather, selectInvert,
  addMask, selectNone. An `editMask invert` that a selection limits (one that leaves part
  of the canvas out) still inverts only there, and its result carries the warning
  `mask_invert_in_selection` with the selection's share of the canvas and "run selectNone
  first to invert the whole mask" (capability audit b-6, 2026-11-18).
  The CLI and MCP `image_apply` share these ops (one catalogue). Fill, gradient and shape
  still paint the layer's pixels, never its mask.
- **Guide** (`guide("image", <group>)`): the fields of each group, generated from the same
  op definitions the validator uses (agent-editors.md, Guides and the token budget).
- **In the app:** the assistant's dock lists the Image tab like the other editors; its
  tools are `image_read`, `image_apply` and the existing `picture_search`, and with a provider
  that fills `generative_fill` ([generated-pictures.md](generated-pictures.md)). The Edit image
  modal has no assistant (it is a quick edit).
- **CLI and MCP** (`packages/cli`): `gladoffice image read|apply <file>` and the MCP tools
  `image_read`, `image_apply`, `guide("image", …)` work on a picture file on disk,
  everything local; ops that need a browser or a model the command line lacks (by
  description, upscale, editText) are rejected there with that reason
  unless a live tab is connected (`live_connect`), in which case the same ops run in the tab.
  **Text without the app** (owner decision, Alpha, 2026-12-11): the CLI and MCP run `text` in
  their own process. The editor's own layout (`drawnLines`: the same line boxes and paragraph
  wrapping) places each line piece, `src/text/svg.ts` writes them as an SVG (each piece at its
  baseline in its run's font, size, weight, style and colour; the underline as the app draws
  it; the stroke at twice its width under the fill with round joins; the shadow as a drop
  shadow of text and stroke together; on a path each character where the canvas places it (`alongPath`), so the ones past its end
  are left out (`the SVG of text on a path holds only the characters that fit`); italic in a family without
  italic faces slanted a quarter, as Chromium does), and resvg's WebAssembly build
  (`@resvg/resvg-wasm` 2.6.2, resvg 0.34, shaping with rustybuzz: CJK, and Arabic joined and
  right to left) rasterises it into a new text layer that keeps its source, as the Text tool's commit does;
  a warp then bends the lettering with the editor's warp code. Fonts are GladOffice fonts
  only, never the system's: the hosted fonts the CLI reads (`GLADOFFICE_FONTS_DIR` or the
  checkout's `packages/fonts/hosted`), else the families the package ships beside the bundle
  (fonts.md, Script fallback, The CLI's npm package; its variable Noto Sans draws bold bold,
  `image apply draws bold sans-serif bold without the hosted fonts`). Behind Noto Sans
  comes the package's static Noto Sans Regular (`pdf-fonts/NotoSans-Regular.ttf`), for the
  characters the hosted slices lack, such as ₂ and Kazakh Қ, and in their place when they
  cannot be read (`image apply draws the package Noto Sans Regular characters without the
hosted fonts`). `sans-serif` and
  `system-ui` draw in Noto Sans, `serif` in Source Serif 4, and characters a family lacks in
  the GladOffice fallback for their script (the app's canvas takes a device font there). Each
  piece goes into the SVG as one `<text>` per run of one face, cut also where a script with
  shaping rules of its own (the Indic scripts, Thai, Lao, Tibetan, Myanmar, Khmer) starts or
  ends (a mark or joiner stays with its base), placed by the measure: resvg shapes a text in
  the script of its first letter, so a Devanagari, Bengali or Tamil syllable after another
  word drew its pre-base vowel sign (ि, ি, ெ) after its consonant (`image apply draws a
pre-base vowel sign before its consonant headless`). In such a script each cluster (Unicode
  15.1's, with the one after a virama joined to it, so Tamil க்ஷ stays whole too; `image apply
keeps a conjunct across a virama in one run headless`) is a run of its own: resvg moved the cluster after one
  with a spacing vowel sign (ा, ா, া) back by that sign's advance, over it (`image apply
places a syllable after a spacing vowel sign headless`). A face cut from several slices of
  its family shapes with the tables of the slice for such a script or a right-to-left one, so a
  conjunct, or Arabic, after a Latin word holds too, and it holds the parts a two-part vowel
  sign splits into (கொ is ெ and ா, Thai ำ is ํ and า; `image apply draws a two-part vowel sign
around its consonant headless`). A run of a face without italics is slanted on its own. A
  right-to-left stretch (from a right-to-left letter to the last one, digit or mark before a
  letter of a left-to-right script; a tatweel has none) is one `<text>`, which resvg orders and
  shapes in its script; the stretches and the runs between them keep their order, as in a
  left-to-right line, the app's with an interface in a left-to-right language (`image apply
joins Arabic after a Latin word headless`). A stretch mixing two right-to-left scripts (Hebrew
  and Arabic) stays the app's: resvg drew the second in no face (`image apply leaves text
mixing two right-to-left scripts to the app`). A
  family that is not here is rejected, naming it (`image apply rejects a text font that is
not here`). Vertical text, `editText` and text with a character no GladOffice font here has
  (an emoji) stay the app's (`unavailable`, with `needs: app` and `run_in: live_tab_execute`;
  the refusal names the characters; `image apply leaves vertical text to the app`, `image
apply refuses characters no GladOffice font has`). Against the app's canvas in Chromium, a line of the same GladOffice font lands on
  the same baseline and width within a pixel, the differences being antialiasing; generic
  families differ where the app draws them in a device font (`image apply draws a text layer
headless`, `image apply draws CJK text headless`, `image apply wraps paragraph text with
the stroke and keeps it a text layer`).
  The guide's note of an op whose model runs here says so ("needs the cut-out model, which runs here, on this
  machine"), not where the app runs it (`guide image says the cut-out model runs on this
machine`).
  Select subject and remove background run the cut-out model in the CLI's own process
  (2026-12-07): the same steps as the app's worker (`@gladoffice/cutout/node`: its input,
  U²-Net small fp16 on onnxruntime-web's WebAssembly build, which the CLI already carries for
  speech, and its mask), the model read from `dist/cutout/` beside the bundle or the
  checkout's `packages/cutout/assets/`; nothing is fetched (`image apply removes the
background with the cut-out model`, `packages/cli/tests/image-ml.test.ts`). A PSD opened there
  with masks, blend modes, groups or adjustment layers composites, merges and duplicates
  through the layer model, as in the app, so reading it or saving it to another format shows
  what the app shows. Since 2026-11-18
  (agent Alpha pack, audit P1, P2, P15, b-2, b-3, b-8, b-13, b-25):
  - **In:** PNG, PSD (its layers), TIFF, TGA and GIF (a still one; an animated one opens
    its first frame with the `animation_not_opened` warning, as the command line opens no
    animation) in plain JavaScript; JPEG, WebP (lossy and lossless), BMP and AVIF through
    the browser's own decoder in the local Chrome, Chromium or Edge the `render` path uses
    (formats/diagrams.ts), as the app decodes them. Without such a browser these files are
    refused with `unavailable` (`detail.needs: "browser"`, exit 4) and the next step (install Chrome or set `CHROME_PATH`, or
    open the picture in the app). The first bytes decide, not the name. An APNG (its
    default image, which may be a cover outside its frames), an animated WebP and an AVIF
    image sequence (brand `avis`) open one still picture with the same warning. A batch that
    would write an animation back over itself is refused before anything is written
    (`invalid_argument`, exit 1, naming the animation and that one still picture of it was
    opened; the suggestion: `--out` another file for the edited still picture, or the frames
    in an Image tab), unless it only sets a PNG's Info beside reads and selections, which keeps
    every other byte; this refusal comes before the scaled-down one. A batch of only reads and
    selections (`pickColor`, `autoEnhance` with `analyse`, the select group's ops: no file
    keeps a selection) writes nothing without `--out` (review 2026-12-16; `image apply with
only selection ops writes nothing back, so an animated GIF keeps its frames`, `image apply
refuses to write an edited animation over itself, naming its frames`, `image apply sets an
APNG's Info in place beside selections, keeping its frames`).
  - **Out:** the file's own format, or `--out` by its extension: PNG, JPEG, WebP, GIF,
    TIFF, PSD (the layers), `.gladimage` (the layers; [gladimage.md](gladimage.md)), TGA, BMP, AVIF. AVIF is written without a browser: by the
    desktop app's native encoder (rav1e, all cores) when the CLI's platform package loads
    (`encodeAvif`; native-compute.md, The command line), else by the app's own WebAssembly
    encoder (`avifBytes`, src/formats/avif-encode.ts: jSquash's single-threaded libavif
    build), its `avif_enc.wasm` copied beside the CLI bundle (2026-12-11; `image apply and
convert write AVIF with the app encoder`). The app's save options (Save options above) are flags
    of `image apply` and of `convert`: `--quality 1-100` (JPEG and lossy WebP,
    default 90 as the Save As card starts; AVIF, default 60), `--lossless` (WebP: our own VP8L writer;
    `image apply` keeps a lossless WebP lossless without it, unless `--quality` is given: `image
apply keeps a lossless WebP lossless, unless --quality asks for a lossy one`),
    `--colors 0|2-256` (PNG: a palette of that many colours by our own indexed PNG
    writer, 0 full colour; GIF: the colours a frame, default 256) and `--dither`
    (Floyd–Steinberg, PNG with a palette and GIF). The MCP `image_apply` takes `quality`,
    `lossless`, `colors` and `dither`. JPEG and lossy WebP are written by the
    app's canvas encoder (`canvasEncode`, src/formats/canvas-codec.ts) in the local
    browser; PNG, lossless WebP, GIF, TIFF, PSD, TGA and BMP need no browser. A flag the
    target format does not take is an `invalid_argument` error naming the formats that
    take it.
  - **Only converting:** `image apply <file> --out <other>` with an empty batch (`[]`) or
    without `--ops` writes the picture in the new format (a PSD flattened to PNG, a WebP
    from the library to JPEG); without `--out` an empty batch is refused (nothing to do).
    `gladoffice convert` has the same routes (`exports/image-routes.ts`): png, jpg, jpeg,
    webp, gif, psd, gladimage, tif, tiff, tga, bmp, avif → png, jpg, webp, gif, psd, gladimage, tif,
    tga, bmp, avif, with
    `--quality`, `--colors`, `--dither` and `--lossless`.
  - **Preview:** every `image read` writes the flattened picture as a PNG an agent can
    open (`previewOf` above: at most 1024 px on the longer side, transparency over the
    light checkerboard) to `--preview <path.png>`, or by default to a file in the system's
    temporary folder named after the picture; the text ends with its path and scale, and
    `detail.preview` carries `{ path, width, height, scale }`. `--part preview` (also on
    MCP `image_read`) returns only the preview line, and MCP attaches the PNG as an image
    content block (agent-rpc.md, Images in tool results), as the app's `section:
"preview"` hands it to a model that reads pictures. The `selectDescription` op's note
    names that section.
  - **Descriptions:** the `image_read` and `image_apply` tool descriptions, `gladoffice help
image` and the skill's `image.md` name no other formats or options than these. `convert --to` lists
    the picture routes as one phrase (`png/jpg/webp/gif/psd/gladimage/tif/tga/bmp/avif→each other`, the
    area's `brief`), and sources with the same targets share one entry.
- **Active layer in the file** (decision, 2026-11-18, capability audit b-5): a PSD saved by
  the app or the CLI keeps the active layer as Photoshop's selected layer (image resource
  1069, layer selection ids, with a layer id on every layer), and opening a PSD makes that
  layer active (the bottom one when the file names none). So a batch without `layer` on a
  reopened PSD changes the layer the last batch left active; `image_read` marks it with `*`
  and the op records name the layer they changed (`#n`). The other formats have one layer.

Acceptance (`packages/image-editor/tests/agent.test.ts`, `packages/cli/tests`):

- `image_read lists the size, layers, selection and history`
- `image_apply runs a batch as one undo step and rejects a bad op without changing the picture`
- `every adjustment and filter of the registry is an op with a guide entry`
- `crop, image size, flip and rotate change the picture through the agent`
- `rotate takes any angle as Image › Rotate by angle… does, and a multiple of 90° losslessly` (`tests/agent-ops.test.ts`; owner request, 2026-11-21)
- `rotate is rejected without direction or angle, or with both` (`tests/agent-ops.test.ts`)
- `select by colour and by rectangle set the selection through the agent`
- `select by description is rejected without a model that reads pictures`
- `layer ops add, reorder, group and mask layers`
- `editMask paints, inverts and turns off a mask inside the selection, deleteMask removes or applies it` (owner decision, 2026-11-14, #28)
- `editMask invert inside a selection says so in a warning`
- `the vignette recipe in the guide gives a vignette`
- `the mask ops reject a layer without a mask`
- `a library picture is inserted as a layer by its name`
- `image apply inserts a library picture and a picture file as layers` (`packages/cli/tests`)
- `the preview shows transparency over a checkerboard and says its transparent share`
- `the guide says fill, gradient and shape paint pixels, never the mask`
- `remove background that changes nothing is rejected with that reason`
- `upscale doubles the picture through the agent and rejects a result above the largest side`
- Retouch ops (`packages/image-editor/tests/agent-retouch.test.ts`, CLI
  `packages/cli/tests/image.test.ts`): `the retouch ops paint the same pixels as the tools
for the same stroke`, `clone stamp copies from the source at the first point's offset,
inside the selection`, `healing brush blends the copied texture into its surroundings`,
  `spot heal fills the stroke from the pixels round it without a worker`, `dodge, burn, blur
brush and sharpen brush change only the pixels under the path`, `a retouch op rejects a
path outside the picture and a layer without pixels`, `the retouch ops are one group of the
guide with their fields`; CLI: `image apply heals a spot and clones in a PNG on disk`;
  E2E (`e2e/web/image-editor-agent.spec.ts`): `the assistant clones and dodges a picture
as undoable steps`
- Strokes and outlines (`packages/image-editor/tests/agent-strokes.test.ts`, CLI
  `packages/cli/tests/image.test.ts`): `brush, eraser and smudge paint the same pixels as
the tools for the same stroke`, `brush paints its colour and opacity inside the selection
only`, `eraser makes the path transparent and undo brings it back`, `lasso and polygonal
lasso select the outline as the tools do, with add and subtract`, `quick selection grows
from the seed points as the tool does and stops at the edge`, `a selection op alone is one
undo step named after its tool`, `content-aware fill fills the selection from the rest of
the picture`, `content-aware fill with expand leaves no halo of a soft selection`,
  `content-aware fill after select subject removes the object`, `the new ops reject a path
or outline outside the picture, a fill without a selection and a layer without pixels`,
  `the guide lists the new ops in their groups with the remove-an-object recipe`, `a distant
path point is cut to the picture, so the stroke stays bounded and paints the same`, `a path
too long inside the picture is rejected with its length and the limit`, `expand grows the
hole by a square of the radius, linear in the picture`, `the editor takes no input while a
batch runs, so no manual edit joins the AI step`; CLI:
  `image apply paints, lassos and content-aware fills a PNG on disk`
- Layer extras and shape layers (`packages/image-editor/tests/agent-layer-extras.test.ts`,
  CLI `packages/cli/tests/image.test.ts`): `layer via copy copies the selected pixels to a
new layer above`, `delete selected clears the selection and is rejected without one`, `an
adjustment op on an adjustment layer of the same kind changes its values`, `an adjustment op
on another adjustment's layer is rejected`, `edit text redraws a text layer with the new text
and style`, `edit text keeps unedited run styles when changing the font`,
  `edit text is rejected on a layer that is not text`, `shape layer makes editable
shape layers of every kind, drawn as the shape tools draw them`, `shape layer rejects a
missing box or ends and an empty shape`, `the guide lists the layer extras and shapeLayer`;
  CLI: `image apply copies a layer, deletes a selection and adds a star shape layer to a PSD`,
  `image apply updates the settings of an adjustment layer reopened from PSD`,
  `image apply directs editText to a live Image tab`
- Layer tools (`packages/image-editor/tests/agent-layer-tools.test.ts`, CLI
  `packages/cli/tests/image.test.ts`): `setLayer locks and unlocks a layer, and image_read
shows the lock and each box`, `fitCanvas trims the transparent edges as Fit canvas to content
does`, `alignLayer aligns the layer's content to the canvas or the selection in whole pixels`,
  `flipLayer mirrors the layer's content in its box, or the selection's pixels`, `editShape
changes a shape layer's fill, stroke and geometry as Edit shape does`, `rasterizeLayer drops a
shape layer's source and ungroupLayer dissolves a group`, `selectFromLayer selects a layer's
opaque pixels and keeps the active layer`, `pickColor reads a pixel of the picture or of a
layer and adds no history step`, `removeColor clears the corner colour from the edges as
Remove background by colour does`, `the guide lists the layer tools in their groups`; CLI:
  `image apply runs the layer tools on a PSD without a browser`
- `the agent surface stays out of the image editor's first open` (`tools/tests/check-web-build-lazy.test.mjs`)
- `the assistant offers the image tools only for an Image tab and only with a provider` (`apps/web/tests`)
- `move and transform shift, scale and rotate the pixels of a layer through the agent`
- `canvas size extends about an anchor and fills the new area of the bottom layer`
- CLI: `image read prints the layers of a PSD`, `image apply crops and adjusts a PNG on disk`,
  `a PSD reopened keeps its masks, blend modes and adjustment layers in the composite`,
  `a PSD keeps its active layer, so the next batch changes the same layer`,
  `a PSD saved in place keeps its text layers as type layers, moved and scaled down`
  (and `PSD keeps the active layer, inside a group too`, `formats.test.ts`),
  `image_apply over MCP rejects an op that needs a browser`, `guide image lists the op groups`,
  `image apply answers unavailable for the frames ops: the command line opens and saves no animation`
- CLI (2026-11-18, `packages/cli/tests/image-formats.test.ts`): `image apply writes a
palette PNG with --colors and --dither`, `image apply writes a lossless WebP without a
browser`, `image apply writes a GIF and reads a still GIF back`, `a flag the target
format does not take is refused`, `an empty batch with --out converts and without --out is
refused`, `image read writes a preview PNG and reports its path`, `image_read part
preview attaches the PNG over MCP`, `JPEG and WebP are refused with unavailable and a next
step when no browser is found`, `convert routes pictures between formats`; with a local
  browser: `image apply reads a WebP and writes a JPEG with --quality`, `image apply reads a
JPEG and writes a lossy WebP`
- E2E (`e2e/web/image-editor-agent.spec.ts`, with the test provider the other agent E2E
  use): `the assistant applies levels and a crop to a picture as undoable steps`

## Linked tab (owner, 2026-11-11)

Rule: quick edits happen in the full-screen modal; deep edits in a **linked tab**, whose
Save writes back into the host document (shell.md, Linked tabs).

- **Edit image** in every host (the picture's right-click menu and the modal's head)
  gets **Open in a new tab**: the picture, with the modal's unsaved changes when it comes
  from the modal (the modal then closes without applying), opens in an Image tab linked
  to that picture of that document. The new tab takes the keyboard focus at once (the canvas
  is focusable, `tabindex="-1"`, with no focus ring), so its keys and Ctrl/⌘+S act on the
  image, not on the hidden host (usability review, 2026-11-13).
- In the linked tab **Save** (Ctrl/⌘+S) writes the picture back into the host document
  as one undoable change there (the replacement Apply uses; PNG, or JPEG as Apply
  decides); the tab stays open and is clean. **Save As** saves a file and leaves the link
  as it is. The tab's title is the host document's name with the picture's; a chip beside
  the File row says "Linked to <document>" and goes to the host tab on a click.
- The host tab shows a notice after each save ("Image updated from its editing tab",
  with Undo).
- **The host is closed:** the linked tab says so once ("<document> was closed: Save will
  ask for a file"), drops the link and becomes an ordinary unsaved Image tab. The shell
  tells the editor (`{ type: 'detached' }`, `EditorHandle.detached`), so a picture saved into
  its host just before shows unsaved too and its Save is enabled (decision 2026-12-08;
  `a detached picture is unsaved and its Save is enabled`,
  `packages/image-editor/tests/capture.test.ts`; `closing the host tells its linked tab it is detached`,
  `apps/web/tests/linked-tabs.test.ts`).
- **The picture is gone** (deleted, or its slide or page): Save says "The picture is no
  longer in <document>" and offers Save As; undoing the deletion in the host makes Save
  work again (the link is to the element's id, not its position). Docs pictures have no
  id, so the link follows the picture's place: another picture that comes to that place
  after the deletion is not the linked one, and only the undo that puts the picture back
  makes Save work again.
- **The host was edited meanwhile:** nothing special; Save replaces the picture as it is
  then (same element, its current frame and crop kept), one undo step on top of the host's
  history. Replacing the picture in the host by other means does not break the link.
- **The host is hidden** behind the linked tab when Save writes back; the write-back must
  not depend on the host being shown (Firefox gives a hidden frame no text selection, so
  the hidden Docs editor gives up the focus before the change is applied).
- Closing the host with a linked tab that has unsaved changes asks first, naming the tab.
- Docs and Sheets open the tab through one helper, `openLinkedPicture` in
  `@gladoffice/ui/linked-picture`: `<picture>.jpg` for a JPEG, `<picture>.png` otherwise, a
  data URL read without a fetch; each host passes its own Save. Acceptance: `opens a data URL
picture as a PNG file named after the picture, without fetching it`
  (`packages/ui/tests/linked-picture.test.ts`).
- **Edit in the Music editor** (Design, Website & App, Slides: on a page's background
  music, editors/design-objects.md, Background music) opens the piece in a linked Music tab the same way;
  Save renders the piece and replaces the page's clip in one undo step, keeping the
  element's `music` record and storing the edited score in it (`music.score`, so the next
  Edit in the Music editor, also after reopening the file, starts from the edited score:
  editors/design-objects.md, Background music).

Acceptance (`apps/web/tests/linked-tabs.test.ts`, hosts' tests, E2E
`e2e/web/linked-tabs.spec.ts`):

- `a linked tab's Save calls back into its host and leaves the tab clean`
- `closing the host turns the linked tab into an ordinary unsaved tab`
- `Save in a linked tab whose target is gone offers Save As`
- `closing a host with an unsaved linked tab asks first`
- `Docs, Sheets, Slides, Design and PDF replace the linked picture as one undoable change`
- `Edit in the Music editor replaces the page's clip and keeps its music record`
- `an edited background-music score is stored in the document and used after reopening`
- `saving back the score is one undoable change`
- E2E: `Edit picture opens in a new tab, Save updates the picture in the design, and undo there restores it`
- E2E: `background music edited in a linked Music tab plays the new piece on the page`
- E2E: `reopening the design keeps the edited background-music score`

## Formats

- **In:** what the browser decodes: PNG, JPEG, WebP, GIF (first frame), BMP, ICO, AVIF,
  SVG (drawn at its size); and, from modules loaded on use, TIFF (the largest page), PSD
  (its layers, below) and HEIC. The first bytes decide, not the name.
- **Out:** PNG, JPEG (quality 0.92, on white), WebP (quality 0.92); and, loaded on use,
  AVIF (quality 80), TIFF (RGBA, uncompressed, LZW or Deflate), PSD (below) and GIF
  (below); a PNG with a palette and lossless WebP come from our own writers (Full picture
  editor → Formats, Save options). Apply in the
  modal hands back PNG, or JPEG when the picture came in as JPEG and has no transparency (so
  a photo does not grow tenfold in the document).
- **Hidden colours** (privacy, 2026-12-11, Alpha trial): Remove background and the other
  ops that make pixels transparent keep their colours under alpha 0 while editing (a brush on
  the mask can bring them back), but no written file carries them: every flattened picture
  the app, Batch convert or the CLI writes clears the colour of each fully transparent pixel
  to 0 first (`withoutHiddenColour`, packages/cutout/src/colour.ts; codec.ts `encode` and `encodeLayers`, and
  the CLI's `encodePicture`), so a cut-out's background cannot be recovered from the file. A
  PSD's own layers are the working copy and keep them; its flattened composite does not.
  The PDF editor's Images → PDF (Add files, Batch convert's pictures → PDF) clears them too
  before a picture's pixels become a page (`pictureToImage`, apps/pdf/src/engine/convert/pictures.ts).
  Acceptance: `a written picture keeps no colour under fully transparent pixels`
  (`tests/convert.test.ts`), `image apply writes no colour under fully transparent pixels`
  (`packages/cli/tests/image-trial-fixes.test.ts`), `a picture's page keeps no colour under
fully transparent pixels` (`apps/pdf/tests/engine/convert.test.ts`).
- **What a file holds beside the picture** (2026-12-23): nothing the opened file holds is lost
  without a word.
  - **Carried** (`src/formats/carry.ts`, in the format worker; where that cannot load or
    fails, the save fails, never without the parts): the opened
    file's EXIF goes into a saved JPEG, WebP, PNG or PSD, its XMP into those and a TIFF, its
    IPTC into a JPEG, TIFF or PSD (a PSD's own XMP, our texts and paper, joins the carried
    one), and the text tags and resolution of a TIFF and the resolution of a PSD into their own
    format, the dots per inch of a PNG and of a JPEG into theirs, with a PSD's grid, global light and pixel shape. A PSD's layer colours, partial locks
    and empty layers stay too. Every Save of a tab carries from the file the tab opened, not from what its last
    Save wrote. The picture is saved upright, so the EXIF and XMP orientation is
    set to 1 (the command line turns a PNG as its EXIF says). When orientation 5–8 exchanges
    the axes, the saved TIFF, PNG or JPEG exchanges its horizontal and vertical resolution too
    (`An upright JPEG exchanges JFIF and EXIF resolution together`,
    `an upright TIFF keeps the print size of a rotated scan`, `an upright PNG keeps the print size of a rotated scan`).
    The thumbnails in them are
    removed, since they show the picture before the edit
    (a cropped-out face would stay in the file), and so is what else in the XMP repeats the
    picture's content: the words of Photoshop's type layers (`photoshop:TextLayers`), its log of
    the edits, and the documents and files placed in it (who made the picture and its rights
    stay). So is what the XMP says of a motion
    photo's video and a gain map, which are not in the saved file. The people named or marked
    in the picture go once it was cropped, turned, flipped or given another canvas size
    (`PictureDoc.moved`, which undo takes back), as someone cut out would still be named: every XMP
    field of the one list in `src/formats/people.ts` (the regions of Lightroom, digiKam, Windows, ACDSee and
    IPTC, and the lists of people), and the keywords in XMP, IPTC and EXIF that repeat the name of a
    region. They are compared as the text they say (XML's entities, IPTC in UTF-8 or Windows-1252, IPTC's
    cut at 64 bytes), and a path of keywords by its last part. A name that is only a keyword stays, as nothing says that it is a person's. Scaling
    keeps them all, as the places are shares of the picture. The place of the subject
    (`SubjectArea` and `SubjectLocation`, in the EXIF and the XMP), which is in pixels, goes too, and also
    where the saved picture has the camera's turn in its pixels. The XMP and EXIF that ImageMagick
    writes into a PNG's text chunks (`Raw profile type xmp`, `exif` and `APP1`) are read as the PNG's own,
    and saved as such. Such a chunk that is not read (its `iptc` and `8bim` too, or a damaged one) is carried as it is,
    and left out once the picture was cropped or turned, as it may name people too. Where the browser converted
    the pixels by a profile, the EXIF says sRGB.
  - **Colour profile:** where our reader hands on the samples as stored (TIFF, PSD, and the
    command line's PNG), an RGB profile goes into the saved JPEG, WebP, PNG, TIFF, PSD or `.gladimage` ([gladimage.md](gladimage.md),
    `color`; its samples are handed on as stored too). Where
    the browser decodes, the pixels are already sRGB: the file's own profile on them would
    show wrong colours, so it is never written. A carried profile takes the place of the sRGB
    one that Chromium's and Safari's canvases write into a JPEG and a WebP. A file whose profile reaches outside sRGB (Display P3,
    Adobe RGB) says so as it opens. Its Save goes in place: most phone photos and Mac
    screenshots are such files, and a save dialog on each would teach people to ignore it. The
    same for a photo with an HDR gain map, as most new Android phones take them.
  - **Not kept** (`lossesOf`, `src/formats/losses.ts`; a PSD's from `decodePsd`): the other
    pages of a TIFF (its reduced copies and masks do not count), the other drawings of an ICO, its Photoshop layers, an
    animated AVIF's frames (it opens as a still), more than 8 bits a channel (but see 16 bits a channel, below), CMYK colours,
    the EXIF and XMP of an AVIF, the EXIF of a TIFF, a GeoTIFF's position on the map (a cut or
    turned picture would lie elsewhere), a motion photo's video, and a PSD's smart
    objects, layer effects we do not draw, blend modes we do not have, clipping and vector
    masks (the notice says when clipping was applied to pixels), a vector mask's density and feather,
    the Blend If of a file that is not RGB, what a layer shows outside the
    picture (not a shape layer's, whose outline is kept whole), adjustment and fill layers we do
    not have, alpha channels, saved paths and layer comps. The Image tab names them in its notice as the file
    opens, and its first Save asks where to save (`onSaveAsFirst`, as for a picture scaled
    down), so the original stays as it is until the user chooses to replace it. A linked tab
    says it and saves back into its host. The command line warns (`content_not_kept`, and
    `colors_converted` for the profile), and `image apply` without `--out` refuses such a file,
    except a batch that only sets a PNG's Info. It does not warn of that batch, nor of a
    picture inserted into another.
  - **Kept, not drawn:** a PSD layer's Fill opacity and Blend If and its mask's density and
    feather, a layer's knockout, effects we do not draw, settings of adjustment layers ours have no
    place for, artboards, and the guides with their colours. What holds places is kept only until the picture is cropped, turned,
    flipped or resized: that one step (`resize`) marks it (`moved`), undo takes the mark
    back, and a picture that opens scaled down loses its artboards and guides at once. The guides go from
    the opened file into the saved one (`carry.ts`) while the picture is not `moved` and has the file's size. The notice says so, and
    the command line names them as not kept (`image apply` without `--out` refuses). An effect
    taken off a layer takes every shown one of its kind along, and an adjustment layer whose
    file values would not give what the editor shows is written as ours. The
    picture shows without them, as we do not draw them, and a save as PSD writes
    them back as they were read (`Layer.psdKept`); a layer that another is merged into loses its
    Fill opacity and Blend If, so that the result stays as shown. The notice names them
    (`lossUndrawn`), and the first Save does not ask for them; `image read` warns with the same
    sentence (`content_not_shown`), and `image apply` and `convert` name them among what is not
    kept where they write another format than PSD. The app and the command line take the words from
    one place, the late strings `loss…` in English.
  - Acceptance (`tests/losses.test.ts`): `a multi-page TIFF, an animated AVIF, 16 bits and
AVIF metadata are named`, `a motion photo and an HDR gain map are named`, `a TIFF's reduced copy is no page`, `a PSD names what it loses, and
our own PSD nothing`, `a PSD keeps Fill opacity, Blend If, mask density and feather as they
were`, `a layer merged into one with Fill opacity is saved as it was shown`, `a PSD names the
Blend If and mask edges it cannot keep, and parts outside`, `a GeoTIFF is named`, `an icon of
several drawings is named and its sizes are told`, `a wide-gamut profile is named, sRGB is not`; (`tests/psd-kept.test.ts`): a PSD's effects,
    type layers, structure and adjustment layers `go back as they were read`, and `a changed setting
changes only itself`, `an artboard stays until the picture is turned, flipped or cut, and comes
back on undo`, `the light, the grid, the pixel shape and the guides stay`, `the guides of a picture cut,
turned or at another size are not kept`, `an effect taken off takes every shown one of its kind with it`, `a channel mixer
no longer monochrome is saved as the editor shows it`; (`tests/carry.test.ts`): `a PNG and a JPEG keep their dots per inch`,
    `EXIF and XMP go into JPEG, WebP and PNG upright and without thumbnails`, `a TIFF keeps
its text tags, XMP and RGB profile`, `a PSD keeps its RGB profile`, `a profile the browser
already applied is not written`, `a PSD keeps its resolution, XMP, EXIF and IPTC beside the
editor's own XMP`, `a JPEG keeps its IPTC, without Photoshop's other data`, `a TIFF keeps its
resolution in the saved file's byte order`, `XMP and EXIF say nothing of parts and colours the
saved file has not`, `XMP keeps who made the picture and no words or pictures of its
layers`, `a PNG saved as PNG keeps its other texts and the same of its XMP`, `the browser's own sRGB profile gives way to the carried one`,
    `the place of the subject goes once the picture was cut or turned`;
    (`tests/people.test.ts`): `a JPEG names nobody in it once it was cut or turned` (and a PNG, TIFF and
    PSD), `IPTC and EXIF keywords go only where a region has their name`, `a PNG's XMP and EXIF in
ImageMagick's text chunks are treated as its own`, `a PNG's ImageMagick chunks that are not read here stay as they are
until the picture is cut or turned`, `a keyword is compared as the text it says, and a path by its last part`;
    (`tests/open-notices.test.ts`): `clipped layers take the same base alpha and mask on opening`,
    `a PSD says what it keeps though the picture shows without it, and
saves in place`, `every Save of the tab carries what the opened file held,
not what the last Save wrote` (and `tests/save-bytes.test.ts`: `a save fails where the opened file's EXIF and profile cannot be carried`, `the people marked in a photo go once it is cut or turned, and stay when it is scaled`), `a photo with an HDR gain map says so and saves in place, a
motion photo asks`, `a file with content a save
drops says so and asks where its first Save goes`, `a linked tab says what a save drops and
saves back into its host`, `a wide-gamut photo says its colours are converted and saves in
place`; (`packages/cli/tests/image-losses.test.ts`): `image read says what a PSD keeps though no picture shows
it, as the app does`, `image apply names the artboards a turn takes, and does not turn them in
place`, `image apply does not turn artboards in place when a later op is rejected`, `image apply never writes a multi-page
TIFF or a 16-bit PNG over itself`, `image apply warns of content only where the written file
lacks it`, `image apply keeps a PSD's Fill opacity in place, and warns where another format shows
none`, `image apply turns a PNG as its EXIF says`, `image apply keeps a PNG's colour profile, gamma and EXIF`, `image apply keeps the people marked in a photo until it is turned`.
- **`.gladimage`** (2026-11-24, Beta): the git-friendly layered format, a ZIP or an
  identical folder of one PNG per layer and a JSON layer stack ([gladimage.md](gladimage.md)),
  in Save As, the CLI and MCP.
- **Recovery copies** (2026-12-24, `codec.recoveryBytes`): the shell's recovery copy (quality.md,
  Data safety) holds the picture as it is edited, not as its file's format would flatten it.
  - Where the file's own format holds the picture, the copy is what a Save would write: a `.gladimage`, a PSD
    (unless it has an adjustment or an exact layer opacity PSD cannot store), and one plain layer (visible, at 100 %, nothing outside the canvas, no text, shape, mask, style or blend mode; in a JPEG also
    without transparency). So a photo that was only cropped or painted on gets a copy as small as
    its file.
  - Any other picture's copy is a **PSD** with its layers. It keeps the **name and type of the
    picture's file**: the shell sees no other format, the restored tab has the file's name, and a
    plain Save writes that format and asks nothing. Such bytes are only ever a recovery copy:
    a Save of a restored tab encodes the file anew, also when nothing was edited since. A Save the
    shell marks `ownFormat` (shell.md, Restore) is a plain one too.
  - What a Save writes beside the picture (EXIF, XMP, IPTC, a TIFF's tags, profile and resolution,
    a PNG's text chunks and Info, whether a WebP is lossless) goes with that PSD as one pixel saved
    in the file's own format, in an image resource of ours (4719, from the plug-ins' range; `carry.ts`,
    `withOwnParts`). The restored tab carries from it as from the opened file. The same resource
    keeps what PSD has no place for: the frames' delays and the loop of an animation, and the save
    options chosen for the format (a Frame delay makes frames of a GIF's layers).
  - **Size**: a picture whose layers and masks hold more than **64 megapixels** together (five
    layers of 12 MP still fit) gets what a Save would write, flat unless it is an animation. So does
    a picture whose layered copy the storage has no room for (`EditorSaveOptions.small`), before the
    shell says that no copy could be kept.
  - An older version of GladOffice (the web app put back, or an older desktop app on the same
    profile) opens such a copy as a PSD under the picture's name: the layers are there, but a Save
    with no edit since writes the PSD's bytes under that name.
  - Resource 4719 keeps each layer's exact opacity and, for adjustments a PSD opens as another one (Layer
    model › PSD), the adjustment id and values. For these layers it also keeps the original mask when
    clipping or painting would lose detail in PSD's opaque grey mask. Restore uses the PSD layer ids to recover the original order
    across groups and gives them the adjustment they had; one of a newer
    version, which the editor does not know, stays the PSD's. The selection
    and the history are gone. A PSD that cannot be made
    (its memory) leaves a flat copy, as before.
  - Cost (Node, a loaded machine; the copy, its time, the peak memory against a flat copy's): 109 MB,
    5 s, 0.9 GB against 0.5 for two layers of 12 MP; 182 MB, 7 s, 1.4 GB against 0.7 for four; 255 MB,
    12 s, 1.9 GB against 0.9 for six, which is over the limit. The shell rests after a slow copy
    (quality.md, Recovery copies).
  - Acceptance (`tests/recovery-copy.test.ts`): `shows the layers and saves in the format its name
says, asking nothing`, `a plain Save that names its own format asks nothing and
keeps the spelling of the name`, `reopens Temperature and tint with its saved values`,
    `a grouped Background keeps its pixels under Desaturate` (a new layer joins the group of the
    layer it is made above, so a group's layers always lie together),
    `50% red over white stays white after Desaturate and Threshold at 166`,
    `a PSD recovery copy keeps the exact layer opacity`,
    `recovers a masked adjustment with clipping, blend and opacity without changing PSD export`,
    `an adjustment of a newer version stays the PSD's adjustment layer`, `keeps the layers and the name of a picture never saved`, `keeps texts,
masks, groups, blend modes, opacity, hidden and locked layers, and adjustments`, `a restored
photo's Save keeps its camera data`, `a restored TIFF's Save keeps its text tags and profile, and
nothing is told as lost`, `a restored PNG keeps the picture's Info and paper`, `a restored
lossless WebP is told as one`, `one plain layer stays in the file's format, unless that cannot
hold it`, `an animation's copy keeps its frames, their delays, the loop and the layers over them`,
    `the save options chosen for the format are kept: layers saved as frames stay frames`, `more than
64 megapixels of layers get a flat copy`, `a small copy, asked for when storage is full, is the flat
picture`, `a picture too large for a PSD gets a flat
copy rather than none`, `a PSD of the user's, a cut one too, holds no such parts`; in the browser
    (`e2e/web/save-over-original.spec.ts`): `a layered photo comes back with its layers after a
reload and saves over its file, unasked`, `a restored picture keeps Desaturate as an adjustment layer`.
- **Never a wrong label** (2026-11-12): a format is offered for saving only where it can
  really be written. Safari's canvas cannot encode WebP (it hands back PNG data), so there
  WebP is not offered and a .webp file saves as PNG beside it, counted as unsaved, as for
  the formats that only open; the encoder's real output type is checked, not assumed.
  Acceptance: `WebP is offered and written only where the browser encodes it`.
- **Upright** (2026-11-12): a picture opens the way up its file says. Where our own code
  decodes it, the orientation is applied once: a TIFF's Orientation tag (1–8), a HEIC's
  `irot` and `imir` in the order the file lists them, a camera RAW preview's EXIF
  orientation; where the browser decodes (JPEG, Safari's HEIC) it already does.
  Acceptance: `a TIFF is turned as its Orientation tag says`, `a HEIC is rotated and
mirrored as its irot and imir say, once`.
- **PSD** (ag-psd, MIT) opens as its layers with their names, visibility and opacity, each
  placed at its offset on a layer the size of the picture; a group's layers open in its
  place. Since the full image editor (2026-11-12; Full image editor, Layer model)
  blend modes, layer masks, groups (nested, with their opacity and blend mode) and the
  adjustment layers PSD has (brightness/contrast, hue/saturation, curves, levels, colour
  balance, black and white, threshold, gradient map, invert) are kept both ways; layer
  effects other than ours (Layer styles), smart objects and vector masks are not (the layer's
  pixels are), and the tab says so (What a file holds beside the picture, above). It saves every
  layer the same way, with the flattened picture for programs that read only that.
  Each run clipped to a pixel layer takes that layer's visible alpha, including its enabled
  mask and opacity, on opening. This changes the clipped pixels (the mask pixels for a group,
  adjustment, text or shape), with no live link to the base. Where the base has no pixel
  surface or the required mask is disabled, the tab reports the clipping as lost.
  A light or dark fringe can show at the soft edge of the base because the base and
  the clipped layer are drawn separately.
- **GIF out** (gifenc, MIT): one visible layer makes a still picture, and so does a plain
  Save of more (Full image editor → Formats, Save options); a Save As of more makes an
  animation, a frame for each visible layer from the bottom, each drawn over the frames
  before it, looping, each frame shown for its layer's own delay (a GIF opened with its
  frames) or 100 ms; 256 colours a frame unless the save options say fewer, 1-bit
  transparency (Full image editor → Formats, Save options). A picture with a Frames group
  writes its frames (each whole), delays and loop instead, with the same colours and
  dithering (Full image editor → Animation), and so do APNG and animated WebP.
- **TIFF** with UTIF.js (utif2, MIT, already used by Docs for embedded TIFFs).
  `A greyscale TIFF keeps transparency and grey levels after an edit` (8 and 16 bits)
  and `A TIFF with associated alpha keeps its colours after an edit` (carry.test.ts).
  UTIF.js trusts a file's directories (it loops on a directory chain that points back, reads as
  many values as a tag claims, follows sub-IFDs without end), so a file reaches it only
  after our own check (`tiffWithinLimits`, `src/formats/ifd.ts`; Docs' copy
  `tiffStructureOk` in docx-engine): at most 64 directories reached once each, at most
  1,000 tags a directory, every value inside the file, every page at most 16,384 px a
  side and 150 million pixels; maker notes are not read. Acceptance: `a hostile TIFF is
refused before UTIF.js reads it: directory loops, huge counts, huge sizes` (security
  review 2026-11-13).
- **AVIF out** with jSquash's encoder (Apache-2.0; libavif and libaom, BSD-2-Clause), its
  single-threaded WebAssembly build. The desktop app encodes photos natively on all cores,
  with the WebAssembly encoder as its fallback and for graphics and screenshots of up to 2 megapixels, whose
  files it makes much smaller (native-compute.md, Image encoding). Everywhere it writes a
  graphic or screenshot in 4:4:4, so thin lines keep their colours, and a photo in 4:2:0.
- TIFF, PSD, GIF out and AVIF out run in the format worker (`src/formats/formats.worker.ts`;
  a pool of up to four for a batch, native-compute.md, Multi-core batch), started on the first such file and loading each format on its first use: a large picture
  does not stop the page, and the libraries never share a chunk with an editor that uses
  them too (UTIF.js in Docs), so no editor's first open grows. A PSD's layers are held once
  while it is read: acceptance `a PSD's layers are held once: a full one is not copied, a
smaller one is let go once placed` (`tests/psd-buffers.test.ts`).
- **HEIC in** (iPhone photos): libheif and its HEVC decoder libde265 are LGPL-3.0, and the
  project ships no GPL or LGPL code (music.md, editors.md Video export), so neither is
  used. Safari opens HEIC as an image. Elsewhere our own HEIF reader (Apache-2.0; ISO/IEC
  23008-12: items, grid tiles, `ispe`, `clap`, `irot`, `imir`) hands the HEVC tiles to the
  browser's video decoder (WebCodecs), which Chrome and Edge have on Windows and macOS with
  the system's HEVC support; where it has none (Firefox, most Linux), the file does not
  open and the message says to use Safari, or Chrome or Edge on Windows or macOS.
- Every format module is served from our own origin (architecture.md, no third-party
  requests); licences are in NOTICE.md and the build's third-party notices.
- **From the system:** the Image kind opens .heic, .heif, .tif, .tiff and .psd from the
  installed web app's file handlers (the manifest lists only these pictures: the formats
  the system's own viewers often cannot open). The desktop app registers no picture types.

## Look

Full screen (the modal covers the window; the tab fills the editor area). A grouped tool
rail on the inline-start side with the two colour swatches under it, the tool's options
in a one-row bar above the canvas (the Edit, Select, Image and Filter menus beside File), the layers and
under them the history on the inline-end side, the canvas on a checkerboard, the status
bar below. The notice line over the canvas is a standing `role="status"` live region,
hidden while empty (shell.md, a live region that exists before its first message). Buttons,
flyout rows and menu rows show a pointer cursor, and so does a check box's label.
**Hit sizes** (usability review, 2026-11-13): on a desktop nothing is under 24 px (buttons,
selects and number fields 28 px, sliders and colour swatches 24 px, the flyout arrow
16 px with its 5 px glyph, Swap and Default colours 24 px round icons that stay close together, a check box's row 28 px, the
Levels markers strip 20 px); a frame's handles (crop, Move) take the pointer within 12 px.
On a touch screen (`pointer: coarse`) buttons, menu rows, selects, number fields and
sliders are 44 px, the options bar grows to fit, and the handles take a finger within
22 px; on a frame smaller than three times that on screen, within a third of its shorter
side, so it can still be dragged from inside. Colours from the
theme tokens only; the picture itself never uses chrome tokens. The modal's head has
the title, Undo and Redo, Cancel and Apply; the tab's File row has File and Quick access.
**On a phone** (owner decision, 2026-11-14, #24; usability review I-N3): under 640 px the
Layers and History column is not beside the canvas; a **Layers** button in the status bar
(shown only there) opens it as a sheet over the canvas at the inline end, and a second
press closes it (the button is pressed while the sheet is open). Everything in it works as
in the column. **Brush size** (#24, I-N8; owner decision, 2026-11-23): the Size of the Brush, Eraser,
Smudge, the brush-like tools (blur, sharpen, dodge, burn, clone stamp, healing brushes) and
Quick selection is a slider field (shell.md, Slider field): a number field (1–300 px) shows
the size and takes a typed one, and the slider shows while it has the focus; an empty or half-typed
field changes nothing. **Slider fields everywhere** (owner decision, 2026-11-23): every
slider with a number in the editor is a slider field: the options bar's (Options bar,
above), the adjustment dialogs' (Brightness/Contrast, Hue/Saturation and every adjustment
with sliders, Black & White, Colour balance, Threshold), the filter dialogs', Layer Style's
and Rotate by angle's. The dialogs keep their live preview: the value previews while the
slider moves, as before. The format
Quality dialog and Batch convert keep their own slider. Acceptance
(`tests/slider-fields.test.ts`): `every slider of the editor's dialogs is a slider field`.
**Layers** (owner decision, 2026-11-23, like Photoshop and Photopea): under the Layers
title and above the list, the header holds the blend-mode select (the shared `LazySelect`, its
`Select` loaded while idle; no visible label; its name is Blend mode) on its own full-width
row, and under it the layer opacity: the Opacity label and a slider field
(0–100 %, `data-pe-opacity-field`); typing a value or releasing the slider sets the
active layer's opacity as one undo step (one step a drag, not one a pixel). The column is
224 px wide; the blend row takes all of it, so every mode's name shows in full in all 21 UI
languages, with no smaller font and no wrap (owner decision, 2026-12-06; an ellipsis with the
name as a tooltip only as a fallback). The opacity row keeps its room while its slider field
loads, so nothing moves. E2E (`e2e/web/image-editor-blend-labels.spec.ts`, Chromium):
`every blend mode's name fits the Layers header's blend field in every language`. Under the list
stay the layer buttons. Each row (in the light list and in the full Layers panel) is
about 38 px high with a 32 px thumbnail of the layer (the full panel's thumbnail, also in
the light list) framed by a 1 px `--layer-thumb-border` line, black in the light theme;
the eye and the lock (Layer model, Lock) come before it. Acceptance
(`tests/layers-header.test.ts`): `the layers header row has the blend select without a
label and the opacity field`, `a drag of the opacity slider is one undo step`, `the light
layer list shows a thumbnail of each layer`; E2E (`e2e/web/image-editor-layer-lock.spec.ts`,
Chromium): `the layers header row sets the opacity in one undo step`, `a locked layer
refuses a brush stroke and Delete layer`. Acceptance (`tests/layers-phone.test.ts`): `a
double-click on a layer's name renames it in one undo step and Escape keeps the name`,
`the full Layers panel renames a layer on a double-click`, `the status bar's Layers button
opens the layers and history as a sheet and closes it`, `the brush size field takes a typed
size and its arrow opens the slider`.
**UI consistency** (owner decisions, 2026-11-17; shell.md, UI consistency): the editor root
sets `--accent`, `--accent-dark` and `--on-accent` from the Image kind colour (the Edit
image modal too) and opts into the shared form controls (`gladoffice-form`), as does the
Batch convert dialog, which also opens outside the editor. The canvas around the picture is
`--canvas`; the active layer row, the current History step and a checked flyout tool fill
with `--bg-selected`. The start card's buttons and fields are the editor's (28 px, radius 6,
token border), Start drawing in the kind colour; every dialog primary (OK, Apply, Convert,
the cut-out dialog's Apply) is filled with `--accent`. The editor's dialog card and the
Shortcuts and Remove background dialogs have `--radius-lg` and a 1 px `--border`; Remove
background opens inside the editor so it takes its kind colour. Popup rows (menus, flyouts,
the adjustment-layer menu) are the File menu's: 29 px, `7px 10px`, radius 5. The editor's
blanket button rules are scoped to its own containers and never restyle the File trigger
or the quick-access buttons. Acceptance (`tests/ui-consistency.test.ts`, and
`packages/cutout/tests/look.test.ts`): `the canvas is the shared canvas grey`, `selected
rows fill with --bg-selected`, `the editor and the batch dialog use the shared form
controls`, `the start card gets the editor buttons and fields, its primary in the kind
colour`, `dialog primaries are the kind colour`, `dialogs have the large radius and a 1 px
border`, `popup rows are 29 px, 7px 10px, radius 5`, `no blanket button rule reaches the
File trigger or the quick-access buttons`, `the editor keeps the one shared focus ring`.
Strings live in the package's own dictionaries (21 languages, English source,
`satisfies` against it), switched live like Remove Background's.

## Beyond 8 bits and 50 megapixels (design, 2026-12-30; the first steps of both are built)

What each costs, from `../tmp/image-size-limit/RESULT.md` and the code, before the steps below. The
editor held about six buffers the size of the picture: the layer, the composite canvas, a preview, the two sides of a
whole-layer step in the history (capped at 256 MB) and a working copy.

| Picture           | 8 bits (now)      | 16 bits | 32-bit float |
| ----------------- | ----------------- | ------- | ------------ |
| 24 MP, one layer  | 96 MB             | 192 MB  | 384 MB       |
| 24 MP, six copies | 576 MB            | 1.15 GB | 2.3 GB       |
| 48 MP, one layer  | 192 MB            | 384 MB  | 768 MB       |
| 48 MP, six copies | 1.2 GB (measured) | 2.3 GB  | 4.6 GB       |

**16 bits.** Every tool at 16 bits doubles all of that, leaves two whole-layer steps of history at
24 MP and touches every pixel loop, while the canvas shows 8 bits anyway. So the pixels edited stay
8-bit, and the depth is kept where it matters: in the file written (next section).

### 16 bits a channel (2026-12-31)

- **What stays 16-bit.** A PNG or TIFF of 16 bits a channel opens as before, at 8 bits. A Save, Save
  As, export or conversion to PNG (full colour) or TIFF has 16 bits when the bottom layer still has the pixels
  that were opened and above it lie only hidden layers and adjustment layers at Normal, outside a group, at any
  layer opacity and with or without a mask: all adjustments but Threshold and Gradient map, whose results have few
  levels anyway. The opened file's own samples are read again and go through those adjustments. Any
  other edit gives 8 bits; undoing it gives 16 again.
- **How it is told.** `PictureDoc.deep` is a print (a checksum) of the pixels as opened; a save
  compares it with the bottom layer's. No flag follows the edits, so undo, redo and an
  assistant's edits need nothing of their own. `deepSteps` (`src/formats/deep.ts`) lists the
  layers as steps, without those behind a wholly black mask, and `deepFile` runs each on a row of 64-bit
  floats, so nothing is rounded before the file is written. Only the first ones, while they are of single
  channels (Brightness/Contrast, Levels, Curves, Invert colors, Temperature and tint) and have no
  mask, are joined in a table of 65,536 values a channel, which is exact for the file's own samples; a
  table after another step would round shadows away between two Levels. `DEEP_MAPS`
  (`src/adjust/maps.ts`) holds the adjustments that can do this.
- **One sum for both depths.** An adjustment of single channels is defined by its `tones` (0–255 in and out,
  unrounded), and its 8-bit table is made from the same function. The `apply` of one that mixes channels
  takes 8-bit pixels or rows of 64-bit floats, and rounds for the 8-bit ones only. So canvas and
  file differ by each layer's rounding, and by more only where an adjustment jumps between two
  neighbouring colours, as HSL by colour does at a grey: its colour ranges fade in over the first
  8-bit level of colour, or a grey's noise would show at 16 bits; at 8 bits that changes nothing.
- **Masks** weigh a step a pixel, in 8 bits (`maskValue`), one byte a pixel; everything else is a few rows.
- **The file.** `deepFile` (`src/formats/deep-file.ts`) runs in the formats worker and on the command
  line. PNG is read and written a row at a time (`@gladoffice/platform/png16`, on fflate), so 24 MP is
  never held whole; a TIFF is unpacked whole by UTIF.js. A noisy 24 MP PNG took 39 s and 165 MB on a
  busy computer (load 50, 2026-12-31), about half of it in fflate; the page stays free meanwhile, and the
  save reports every 20 s, so the shell keeps waiting. With another 24 MP PNG (64 MB, Bun, one
  run each, processor time as the computer was busy) Invert took 29 s (27 s before the steps),
  Hue/Saturation 32 s, with a mask 28 s, with Levels after it 42 s, and Invert, Hue/Saturation with a mask
  and Selective Color together 40 s; memory grew by 172 (163 before), 281, 304, 395 and 526 MB, of
  which the file written is 64 to 96 MB. The Save As card shows no size for such a file. The new file is grey where the source is
  and no adjustment tints it, has alpha where the source has, and no colour under transparent pixels. Info, EXIF,
  XMP and a TIFF's profile go with it as in every save.
- **Files that keep 8 bits** and are told as before (What a file holds beside the picture): an
  interlaced PNG, one with a transparent colour, a PNG whose colours the browser converts (a profile that is not
  sRGB, cICP, or gamma and primaries that are not; on the command line, which takes the samples as stored, such a PNG keeps
  16 bits and its profile), a picture turned by its EXIF or Orientation tag, a TIFF in separate planes or
  of signed or floating samples, a picture opened scaled down or since cropped, turned or flipped, PSD and AVIF. If the samples do not
  read to the end or are not what the editor shows (more than 3 levels apart), or the worker fails, the save has 8 bits and the tab asks where first.
- **In the tab.** The notice on opening says which edits keep the 16 bits (`lossDeep`), and the
  first Save does not ask where. The edit that ends them makes the next Save ask (`onSaveAsFirst`; not in a linked tab), and so
  does a tab restored from a recovery copy that has not got them. On such a
  picture those adjustments of the Image menu and Auto Tone and Auto Color go in as an adjustment
  layer above the active layer, a selection as its mask, as on the pixels they would end the 16 bits.
  The dialog works as on the pixels: until OK the picture only shows the layer, which is not in the document,
  so OK is one step, and Cancel changes nothing and keeps Redo (`menuAdjustmentLayer`).
- **CLI and MCP.** `image apply`, `convert` and recipes write 16 bits by the same rule and say `bits: 16` in
  `saved`; the ops keep them with `asLayer: true`. Otherwise `content_not_kept` warns, and
  `image apply` without `--out` refuses and names those ops. `image read` says which edits keep them.
- **Not in it:** colours outside sRGB in the app, HDR gain maps, 16-bit PSD, Batch convert in the app (8 bits, as it says).
- Acceptance (`tests/deep.test.ts`): `a PNG of %i channels reads back sample for sample`, `a TIFF of %i
channels reads back sample for sample`, `a TIFF with its low byte first, white at zero or associated alpha is read
as it looks`, `a PNG cut short is not read to its end`, `without an edit of its pixels keeps every sample, also
from PNG to TIFF`, `takes adjustment layers at 16 bits, and at 8 bits the layer shows the same`, `has 8 bits
after an edit of the pixels, another layer or blend mode, a mask of its own, and 16 again after undo`,
  `a menu adjustment previews without a step: OK is one, Cancel keeps Redo, Preview off shows the picture`, `a menu adjustment goes in as a layer with the
selection as its mask, Threshold on the pixels`, `has 8 bits where the
browser converts the colours, and where the samples are not those shown`, `has 8 bits once turned, also
where no 8-bit pixel changed`, `Auto Tone goes in as a
Levels layer, and on the pixels once they have 8 bits`, `keeps no colour under transparent pixels`; (`tests/open-notices.test.ts`): `a file of 16 bits a channel keeps them under an adjustment, and
an edit that ends them asks where`; (`packages/cli/tests/image-losses.test.ts`): `image apply keeps 16 bits a
channel under adjustment layers, in place and as TIFF`.

(`tests/deep-mix.test.ts`): `%s %j gives an 8-bit picture the same bytes as before` (hashes taken
before 16 bits came in), `%s %j is saved at 16 bits, as the canvas shows it`, `Threshold and Gradient map have 8
bits`, `a grey picture stays grey under them unless one tints it`, `a grey between two 8-bit levels takes a
colour range no more than its colour is worth`, `%s (case %i) at full opacity holds every sample worked out
another way`, `a black mask changes nothing: no shadow is lost between the layers round it, and grey stays grey`,
`a mask partly black keeps those shadows too`, `keep the samples where they are black, and mix by their weight
elsewhere`.

Not worth building: filters (they need neighbours, so strips with margins, and their loops are 8-bit
throughout), crop and turn alone (cheap on rows, but the print then has to follow the geometry), and
strokes or text (real 16-bit layers, the table above).

### Tiled canvas (built without a tile store)

The limit is memory and canvas size, not speed: Chromium painted 48 MP at 17 ms a
frame, its largest canvas is 268 MP (16384²), and WebKit was 23 times slower a brush step at 11 MP.

- **Built:** the composite canvas for the view only, and layers cut to their content's box while
  nobody works on them (both below); and a history step that costs one side of its tiles instead of
  two (`src/history.ts`, about 10 lines; Undo and Redo, above).
- **Not built: layers as sparse 256 × 256 tiles** behind a row reader (2026-12-31). A photo fills
  every tile, so the large picture this is for would save nothing; layers with little on them are
  small at rest already. What is left to gain is a mostly empty layer while it is worked on, for
  about 55 modules that read or write the whole buffer, well over 1,000 lines.
- AI fill, Smart Upscale and Select subject already work on a part or a reduced copy.
- **The limit is still 50 MP** in Chromium; WebKit keeps 4096 px. Measured 2027-01-01 with
  11,648 × 8736 px (102 MP), the limit raised for the test only, headless Chromium 151: every step
  below worked, and the saved JPEG had the full size. The most memory the whole browser took:

  | Step                        | One layer | Four full layers |
  | --------------------------- | --------- | ---------------- |
  | open                        | 1.5 GB    | 1.5 GB           |
  | Gaussian blur, Unsharp mask | 3.5 GB    | 5.8 GB           |
  | Looks (Vintage film)        | 3.8 GB    | 6.3 GB           |
  | undo                        | 4.3 GB    | 5.4 GB           |
  | save as JPEG                | 4.3 GB    | 4.8 GB           |

  Measured before a look worked in two buffers, which saves some of its row. Times say little, as the
  computer was busy (a filter took about three minutes).

- **Measured again 2027-01-02** at the same size, one layer and three equal ones, the limit raised
  for the test only. A brush stroke, Gaussian blur, Content-aware fill, One-click remove, their
  undos, and JPEG and PNG saves work with at most 2.7 GB (one layer) and 6 GB (three). Remove
  Scratches takes 5.6 minutes and 3.8 GB, with three layers 8.3 minutes and 7.9 GB. Smart Upscale
  refuses 2× and 4×, and estimates over three hours for Enhance. Two saves did not fit, and do since
  a save is made in parts (A save in parts, below; three layers that differ, a normal window):
  - `.gladimage` was refused, as the layer's PNG of 284 MB is over the 256 MB an entry may have
    (`DEFAULT_ZIP_LIMITS`). It is 127 MB now: 2.0 GB with one layer, 3.5 GB with three.
  - PSD took 4.6 GB with one layer and 10.6 GB with three (a file of 1.2 GB): now 2.5 and 5.5 GB. In a
    private window Chromium had cancelled the download of three layers; not tried again.

- **Proposed, not decided:** 12,288 px a side and 105 MP in a Chromium engine on a computer whose
  `navigator.deviceMemory` is at least 16 (Chromium 151 says 32 on a computer of 64 GB); 50 MP with
  less memory or where it is not told. To settle first: `.gladimage`,
  whose largest picture (`LARGEST`) would rise on every device, so a version before the change
  refuses such a file, and a phone reads all of it before it scales it down.

### The composite of the view (step one, 2026-12-31)

A picture of more than 4096 × 4096 px (`canvasLimit`, `src/editor/canvas.ts`) has no canvas of its
own size any more. `src/editor/large-view.ts`, loaded with the first such picture (in the
`long-actions` chunk; about 220 lines), keeps two smaller ones:

- the **whole picture reduced** by halvings to at most 2048 × 2048 px (16 MB), always up to date;
- the **part in view**, in whole 256 px tiles, at the last halving that still gives every device
  pixel a pixel of its own, and none while the reduced picture is fine enough, as at the fit of a
  50 MP picture at pixel ratio 1. Measured in Chromium with a 50 MP picture in a 1600 × 1000 view
  (2026-12-31): at most 3584 × 2304 px (33 MB) at pixel ratio 1 and 6656 × 4352 px (116 MB) at
  pixel ratio 2, just above 25 %, where one device pixel shows almost two of the picture's each way;
  50 MB at the fit, 33 MB at 50 % and 10 MB at 100 %. A pan past its edge holds the old and the new
  one until the first is copied. Less would need a halving more, which is softer, or a resampling for
  each zoom. A 50 MP picture's composite took 200 MB.

A change is composited once, in strips of 1024 rows (since 2027-01-02 a large one over several frames: A
change draws only its own part, stage 3), and written into both, so a change of the
whole picture holds no second whole picture. A pan or zoom composites only the tiles that come
into view, for at most about 10 ms a frame; a tile still waiting shows the reduced picture, or the
part shown before, enlarged. Colours are averaged by their alpha. A preview that is not in the
document (an adjustment's or a filter's dialog, the Move tool's live pixels) gives `recomposite`
its `source`, which later tiles are read from too. The eyedropper reads the document. If the
code cannot load (offline), the picture gets a canvas of its size as before.

Smaller pictures, and so every picture in WebKit, Firefox and on phones, keep the one canvas.

Acceptance (`tests/large-view.test.ts`): `a halved picture averages its colours by their alpha`;
`at 100 % the part in view shows the picture pixel for pixel, also after a pan`; `no canvas is
larger than the part in view and the reduced picture`; `a pan composites only the tiles that come
into view`; `a change shows in the part in view and in the reduced picture`; `a tile not yet
composited shows the reduced picture`; `draws it without a canvas of its size, and its changes`;
`a smaller one keeps the canvas of its size`.

### Layers at rest (step two, 2026-12-31)

Every layer had a buffer the size of the picture, an empty one too. A layer nobody works on now
keeps only the box that holds something (`src/rest.ts`, about 120 lines; an empty layer keeps none),
where that frees a quarter of its buffer or more. Its `Pixels` stays the same object, and the first
read of its `data` makes the whole buffer again, every byte as it was, so a tool that knows nothing
of this works as before on a whole copy. What reads layers all the time does it without waking
them (`partIn`, `src/pixels.ts`): the composite with styles, the thumbnails, Auto-select, the
content's box, copies, the history's count and PSD files.

- **In the editor** (`src/editor/rest-layers.ts`, loaded on use): when the layers together have more
  than 64 MP (256 MB; `restFrom`), two seconds after the last change the pixel layers that are
  neither active nor chosen rest, one at a time, and only while there is no press, pending
  operation, dialog, mode or job, as those hold a layer's buffer to write into.
- **Opening** a layered file (PSD, .gladimage, GIF frames): the format worker sends the layers at
  rest, a PSD's layers from the file's own boxes, so the page never holds a small layer's whole
  buffer. The scale a file of many layers opens at does not change (`layersScale`): an edit of the
  whole picture (Crop, Image size, a turn) still makes every layer whole at once.
- Masks and layers of one opaque colour do not rest.

Acceptance (`tests/rest.test.ts`): `keeps every byte, a hidden colour too, in the same object`; `an
empty layer keeps no pixels, and a full one does not rest`; `a spread, a copy and a post to a worker
hold the same pixels`; `is drawn, measured and found without being woken, as when awake`;
`a change of the stack, its undo and its redo do not wake it`; `an edit
made before it rested is undone, and the history counts what it keeps`; `lets a layer rest only
while idle and never the one worked on`; `opens a layer smaller than the picture and an empty one
at rest, and saves them so`.

### A change draws only its own part (stage 1 built, 2027-01-02)

**Where the time goes.** Measured on 2027-01-02 in headless Chromium 151 on the development
server, a 1600 × 1000 window at pixel ratio 1, a synthetic photo as JPEG, one run each; the 50 MP
limit was raised for the 102 MP one in the served script only. "Blocked" is the longest task of the page,
in ms (Chromium reports none under 50); the brush is the default one, at about 100 %.

| Step                                            | Before: 24, 50, 102 MP | With stage 1: 24, 50, 102 MP |
| ----------------------------------------------- | ---------------------- | ---------------------------- |
| open, blocked                                   | 200, 420, 660          | the same                     |
| zoom, pan, brush while it is drawn: blocked     | under 60               | under 50                     |
| brush let go, blocked                           | 190, 460, 640          | under 50                     |
| undo of it, blocked                             | 370, 920, 1,240        | under 50                     |
| brush let go, five full layers, blocked         | 1,690, 3,940, 7,990    | under 50                     |
| undo of it, five full layers, blocked           | 3,400, 7,510, 15,290   | under 50                     |
| the fifth full layer added, blocked             | 1,770, 4,290, 6,930    | the same                     |
| recovery copy of five layers, blocked           | 1,820, 4,290, 8,720    | the same                     |
| memory of the whole browser, one layer, at most | 1.0, 1.4, 2.4 GB       | the same                     |
| the same with five layers                       | 1.8, 3.2, 6.3 GB       | the same                     |

So the part in view (step one above) does what it was made for: zoom, pan and the brush under the
pointer cost the same at every size. What was left was the **end** of each change. The document
only said "changed", and the editor composited the whole picture, every layer of it, for a stroke
of a few tiles; an undo did it twice, as the step and the document each said so. The undo's profile
was that loop (`flattenBox`) and little else.

**The model.** One optional field: `Step.box`, the only part of the picture that a step changes,
in picture pixels. A tile edit knows it: the box round the tiles it touched. A step without one may
have changed anything. `PictureDoc.changed(box)` hands it on, and the editor composites that box.
No tile store, no second document, and no tool knows of it.

**Stages.** Each can be joined by itself and leaves every tool working.

1. **A change names its box** (built; about 75 lines of source). Brush, eraser, smudge,
   retouching, Pencil, nudges of a small layer and an AI batch of such edits, with their undo and redo,
   cost what their box costs, at any size and with any number of layers; a selection's step, a
   Save's mark and a change of paper composite nothing. An edit
   that touches the whole layer (a fill, a filter, a large layer moved) gains nothing yet: stage 3.
2. **The recovery copy no longer blocks the page** (built 2027-01-02; about 25 lines, `src/codec.ts`). The
   page flattened the layers in one go some seconds after an edit. Two cases, with the same bytes as before:
   - A **PSD** (a copy of up to 64 megapixels of layers, and every PSD Save) holds the flattened picture beside its
     layers. The worker that writes the file gets every layer anyway, so it flattens them itself, by the same
     function.
   - A **flat copy** (more layers than that: five of 24 MP) is flattened on the page in parts of some 40 ms, with the
     page answering in between (`oneLayer`). Its layers are the copy's own, so an edit made meanwhile is
     not in it. Sending them to the worker would hold all of them a second time.

   Both are for Normal layers. With a blend mode, a mask, effects or an adjustment layer the page
   still flattens in one go: that compositor comes with the adjustments' dialogs. Measured as
   above, the copy of five layers blocks for 300 ms at 24 MP and 450 ms at 50 (1,840 and 4,050 before): the
   clone of the layers and the canvas that encodes the file. Its memory grows by one picture, at most.

3. **Whole-picture changes show first and finish later** (built 2027-01-02; about 45 lines, most in
   `large-view.ts`). In a picture drawn by the large view, a change of more than 8 megapixels (`canvasLimit.sliced`:
   a new layer, an eye, an opacity, a filter's OK, their undo) is not composited at once. Its 512 px squares wait, and each
   frame composites some of them for about 30 ms, those in view first. The first frame takes up to 100 ms, so
   a change that needs no more shows at once. The undo of a whole-layer edit composites once, no longer
   twice. A square is read from the document when its turn comes, so a second change meanwhile is right
   without more: a small one draws its box at once, a large one makes every square wait again.

   At once, as before: a picture on one canvas (up to 16.8 megapixels), a dialog's preview, the end
   of a Move drag (the canvas lacks the moved pixels until then), and a picture with effects, which cost
   more in small parts.

   | Five full layers, 24 and 50 MP          | Before                                      | In slices                            |
   | --------------------------------------- | ------------------------------------------- | ------------------------------------ |
   | the fifth layer added, blocked          | 2,260, 5,210 ms                             | 180, 340 ms                          |
   | Invert colors, blocked                  | 2,140, 4,720 ms                             | 200, 550 ms (the filter itself)      |
   | undo of it, blocked                     | 3,850, 8,570 ms                             | 110, 160 ms                          |
   | an eye, blocked                         | 1,340, 3,480 ms                             | 110, 120 ms                          |
   | undo of it at 50 MP, seen on the canvas | all after 8.9 s, the page frozen until then | from 0.3 s on, all of it after 4.8 s |
   | memory of the whole browser, at most    | 2.0, 3.6 GB                                 | 2.3, 3.5 GB                          |

   Copying a pixel whose upper layer is opaque instead of blending it was not built: 3.1 s became 1.4 to
   3.1 s in Node, so its gain is not certain.

4. **Tools by tiles: not worth it**, for the reasons under Tiled canvas: a photo fills every tile, and
   no measure above is the cost of a tool.

**What stays as it is.** The layers' buffers, the 64 px tiles of the history, the files, every
export (which flattens the document, never the canvas), and the part in view.

**What could break, and the rule against it.** The canvas now keeps what an earlier call drew, so it
must have shown the document everywhere outside the box:

- After a picture that is **not the document** (a dialog's preview, the picture under a Move drag) the next
  change is composited whole, whatever its box (`EditorState.previewed`).
- A **layer with effects** draws outside its own pixels, and an **animation** shows one frame: with either in the
  picture every change is composited whole, as before.
- An edit that drops a **shape or a text source** may change which compositor draws the picture: no box.
- Every step that is not a tile edit has no box: layers, groups, sizes, adjustment layers, restyled texts.
- The **browser may empty a canvas** (a GPU reset). Each of the picture's canvases hears `contextrestored`,
  and the next frame draws the whole picture once more (`emptied`, `src/editor/canvas.ts`; 2027-01-02, tried
  in Chromium by crashing its GPU process). A dialog's preview shows again at its next change.

Acceptance (`tests/change-box.test.ts`): `a stroke, its undo and its redo composite only the tiles it
touched`; `a selection, a paper and a Save's mark composite nothing`; `a batch composites the box round its
edits, and the whole picture when one of them may change it all`; `layers moved as one
composite the box round all of them`; `after a dialog's preview a small change draws
the whole picture`; `effects and a dropped shape are drawn whole`; `a hundred seeded edits, undos and redos
leave on the canvas what the document holds`; in `tests/large-view.test.ts`, `a canvas the browser
emptied is drawn again`, on one canvas and in the large view; in `tests/psd-hidden-colour.test.ts`, `Normal
layers flattened in parts give the bytes of a PSD flattened in one go` and `the page flattens
layers with a blend mode`; in `tests/recovery-copy.test.ts`, `the flat copy of many layers is made in parts, with
the bytes of a Save`; in `tests/large-view.test.ts`, `a change in slices shows first where the view is, and
everywhere once they are done` and `seeded edits, undos and eyes, each during the slices of the one before,
end on the canvas as the document holds them`; in `tests/move-live.test.ts`, `in a large picture the release
shows the moved pixels in its first frame, not in slices`.

### A save in parts (built 2027-01-02)

A PSD and a `.gladimage` are saved a layer at a time. Before, the page copied every layer to the format
worker at once, and the file was then copied up to four times more: as the writer's buffer grew, for the
page, into a Blob and out of it, and for the download.

- `src/formats/in-parts.ts` posts one layer, waits for it compressed (a PNG, or a PSD's channels), and posts
  the next. The worker then puts the file together from the parts alone. The document does not
  change meanwhile (Busy); a recovery copy works on its own copies.
- **PSD:** `psdPicture` compresses a layer's channels with ag-psd's own code, and ag-psd writes them as they
  are (`rawData`): the file has the same bytes as before. Its writer starts at the file's size. Normal
  layers are flattened on the page in parts of about 40 ms, as a large recovery copy is.
- **`.gladimage`:** each PNG has filtered rows where that is smaller (gladimage.md, Entries).
- A save hands on the bytes it was given, not a Blob of them, and the download makes one copy, not two.

Measured in headless Chromium on the development server, a synthetic photo with noise, every layer
different, on a busy computer; most memory of the whole browser, before → now:

|                               | One layer, 24 MP | Five, 24 MP  | One, 50 MP   | Five, 50 MP      |
| ----------------------------- | ---------------- | ------------ | ------------ | ---------------- |
| PSD, memory                   | 1.2 → 1.0 GB     | 3.9 → 2.1 GB | 2.4 → 1.9 GB | 7.8 → 4.0 GB     |
| PSD, longest stop of the page | 250 → 130 ms     | 740 → 380 ms | 480 → 210 ms | 1,710 → 540 ms   |
| `.gladimage`, memory          | 0.9 → 0.7 GB     | 2.5 → 1.4 GB | 1.8 → 1.2 GB | refused → 2.5 GB |
| `.gladimage`, the file        | 60 → 30 MB       | 301 → 149 MB | 123 → 61 MB  | 615 → 305 MB     |

Five different noisy photos of 50 MP were refused before, as a reader opens at most 512 MB in all. At five
layers of 50 MP the save still takes 2.7 GB (PSD) and 1.2 GB (`.gladimage`) above the open picture. The PSD's
most is no longer in making the file (1.8 GB) but in the download: the page holds the file, 0.9 GB, while
Chromium's own process takes in up to twice as much.

**Not built: less than that.** The file would go to its place part by part: a ZIP writer that takes
stored entries one at a time (the sizes and CRCs are known, so about 60 lines), a PSD's head written with the channels'
lengths before the channels, and a shell that takes a file as a list of parts where it now takes `bytes`, which
every editor, the recovery copies and the desktop app share.

Acceptance (`tests/save-in-parts.test.ts`): `a PSD sends the worker one layer at a time and has the bytes of
one made in one go`; `a .gladimage sends the worker one layer at a time and has the bytes of one made in one
go`; `… keeps every pixel and is no larger than without filters`, for five kinds of picture; `a photo is at
least a quarter smaller than without filters`.

## Budgets

The editor's code at most 120 KB Brotli, the patch worker at most 20 KB Brotli, both
loaded only when used (`tools/check-web-build.mjs`, quality.md, Budgets). The 120 KB cap
stays with the 2026-11-11 tools and counts every chunk of the editor, loaded at once or
later. To keep the first open small, four parts are modules of their own, loaded on
use and absent from the first open: the adjustments (`src/adjust/`), the magnetic lasso
(`src/tools/magnetic.ts`), the Keyboard shortcuts list (`src/ShortcutsDialog.svelte`), a
rail group's flyout with the New adjustment layer menu (`src/editor/PopupMenus.svelte`,
loaded when one first opens; 2026-11-17, for the shared menu bar) and
the library browser (`src/library/`; the templates package's library module stays its own
chunk, outside the editor's budget). Since 2026-11-18 (the first open's 93 KiB cap after
the shared menu bar) three more load on use: the rows of the Edit, Select, Image and Filter
menus (`src/editor/menu-rows.ts` with the Feather row; the four buttons draw at once, the
rows load when the bar is first pointed at or focused, or a menu opens, and a menu opened
before they arrive shows them when they do), the options of the editor's own tools other
than the brush, the eraser and the smudge (`src/editor/ToolOptions.svelte`, when one is
first chosen, the Text tool's font list with them; the brush, the first tool, keeps its
options in the first paint) and the
decoders and encoders (`src/codec.ts`: a new image draws without them; an opened file, a
Save and an export load them, and the idle preload fetches them after the tab mounts,
`likelyAfterOpen`). The save formats' list, the quality defaults and the canvas's WebP
check stay with the tab (`src/save-formats.ts`).
The offline list keeps what a new picture and an animated one need, so both work for the
first time offline once the editor was fetched, with no first-open cost: the start card and
the long press (`likelyAfterOpen`), and, on use, the format sniffer, the frame decoders, the
frame strip, the animation encoder, a layered picture's fit, text fonts and PSD adjustment
layers with their flattening, a PNG's Info, Save As' options card, and the formats Worker
with its GIF, PSD and TIFF readers and writers and Save As' indexed PNG, lossless WebP and AVIF encoders, the AVIF one with its WebAssembly
(`imageOnUse`, `imageWorkerParts` in `apps/web/src/kind-build-rules.ts`; E2E
`offline.spec.ts`: `image: a new picture's start card shows for the first time offline`,
`image: an animated GIF opens with its frame strip for the first time offline`, `image: a PSD
opens for the first time offline`, `image: a TIFF opens for the first time offline`, `image:
Save As AVIF works for the first time offline`).
Recognize text's dialog and its maths (`src/ocr/`) load when its menu row is chosen, its
own dictionary (the row's label included) with the menu rows, and `@gladoffice/ocr` with
tesseract.js and the encoder (`src/codec.ts`) only when Recognize is pressed; the first open
does not grow (2026-11-20).
The other new tools are small pixel loops and load with the editor. The spot healing
brush runs in the patch worker, inside that worker's 20 KB. None of the
format modules (`src/formats/`, ag-psd, utif2, gifenc, jSquash) is in the editor's first
open or the initial shell; the build prints each one's size.
The owner round of 2026-11-23 keeps the first open under its cap the same way: the shared
slider field of the options bar's brush row, the brush size and the Layers header loads right
after the first paint (`src/editor/SliderFieldLazy.svelte`, `lazyPart`; the field draws when
it arrives), and where a pasted picture lands and the view that shows it load on the first
paste (`src/paste.ts`); the Copy's place stays with the tab (`src/clipboard.ts`). The
rail's long press (`@gladoffice/ui/press-menu`), the brush cursor's code
(`src/editor/brush-cursor.ts`; the plain cursor until it arrives) and the light list's
thumbnails (`src/thumb.ts`) are fetched right after the first open, and so is the History
panel's list (`src/HistoryPanelLazy.svelte`); a press on the rail before the long press
arrives is a plain click, or, still held when it arrives, a long press from then on
(2026-12-22; on a slow computer it did nothing however long it was held; `tests/rail-press.test.ts`:
`a long press begun before its code arrives opens the flyout while held, and is a click once
released`). What the open text box asks of the options bar
(`src/editor/text-box.ts`) is fetched when a text box first opens. The text box itself, its runs
and its editing (`src/text/TextBox.svelte`, `src/text/runs.ts`, `src/text/editing.svelte.ts`)
and the Text tool's options (`src/text/TextToolOptions.svelte`) load with the Text tool:
the options when it is first chosen, the box when a box first opens (2026-11-23).
Pixel art (2026-12-04) adds nothing to the first open but a few hundred bytes: the editor's
pixel options state, the size check on opening, the canvas's grid call and the calls from the
pointer, the selection and the transform into `src/pixel/`, which loads when the mode first
turns on, the Pencil is first chosen or a tool with a pixel option is first chosen; its menu
row and labels are late strings, and the Pencil's rail entry its name.

## Acceptance (test names)

`packages/image-editor/tests`:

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
- `content-aware fill keeps the texture energy of a textured surround` (`tests/patch-quality.test.ts`)
- `content-aware fill keeps a smooth gradient smooth`
- `a straight edge continues through the hole`
- `content-aware fill is deterministic`
- `fit and zoom about a point keep the point still`
- `the modal hands back the edited picture on Apply and nothing on Cancel`
- `Escape with edits in the Edit image modal asks before discarding`
- `Escape with no edits closes the Edit image modal at once`
- `Escape in the discard question keeps editing`
- `the cut-out limits the layer alpha at full size`
- `every dictionary has every key`
- `the first bytes tell TIFF, PSD and HEIC from the formats the browser opens`
- `TIFF round-trips the pixels`
- `PSD keeps the layers, their names, visibility and opacity`
- `animated GIF has one frame per visible layer`
- `AVIF export writes an AVIF the decoder reads back`
- `the HEIF reader finds the HEVC picture, and the tiles of a grid in order`

Tool rail, colours and keys (`tests/toolbar.test.ts`, `tests/keys.test.ts`):

- `the rail shows one button a group and the flyout chooses another tool of the group`
- `a group's letter chooses its tool and Shift+letter steps through the group`
- `X swaps and D resets the foreground and background colours`
- `brackets change the brush size and number keys the opacity`
- `Alt+Backspace fills the selection with the foreground and Ctrl+Backspace with the background`
- `arrow keys move the selection by 1 px and by 10 px with Shift`
- `Ctrl+J makes a layer from the selection and Ctrl+E merges it down`
- `Reselect brings back the dropped selection`
- `keys do nothing in a hidden editor or while a text field has the focus`
- `the shortcuts list shows every key of the key table`
- `every tooltip of the rail names its shortcut`
- `the options bar keeps one row for every tool`
- `every undo step has a name`
- `a step that changes the picture's size undoes and redoes`

Selection and crop (`tests/select-tools.test.ts`):

- `ellipse select makes an antialiased ellipse mask and Shift keeps a circle`
- `polygonal lasso closes its corners into the mask and Backspace removes the last corner`
- `magnetic lasso follows an edge between two anchors`
- `crop cuts every layer to the frame as one undo step`
- `crop aspect presets keep the frame's ratio`
- `straighten turns the picture and keeps the frame inside it`
- `an untouched crop frame switches tools silently`

Paint (`tests/paint-tools.test.ts`):

- `paint bucket fills connected pixels within the tolerance inside the selection`
- `gradient draws linear, radial, angle and diamond from foreground to background`
- `shapes draw rectangle, rounded rectangle, ellipse, polygon, star, line and arrow`
- `blur softens and sharpen strengthens an edge under the dab`
- `dodge lightens and burn darkens the chosen tonal range`

Retouch (`tests/retouch-tools.test.ts`):

- `clone stamp copies from the Alt-clicked source at the stroke's offset`
- `clone stamp reads the picture as it was when the stroke began`
- `healing brush keeps the source texture and matches the surrounding colour`
- `spot healing fills the painted area from the pixels round it`

Adjustments and history (`tests/adjust.test.ts`, `tests/history-panel.test.ts`):

- `brightness and contrast map the channels through one table`
- `hue, saturation and lightness shift the colours`
- `curves interpolate the points monotonically, per channel`
- `invert colours and desaturate keep alpha`
- `an adjustment keeps to the selection and is one undo step, Cancel restores the layer`
- `the history panel lists every step and a click jumps back and forward`
- `a change after jumping back drops the undone steps`

Image library (`tests/library.test.ts`):

- `the library browser filters by kind, orientation, colour and transparent background`
- `a subject chip searches that subject`
- `a picture's title is its subject and style in the interface language`
- `with a German interface the picture browser finds pictures for a Chinese and a Spanish word`
  (`packages/templates/src/picture-library.test.ts`)
- `the library browser shows 60 pictures and more as it scrolls`
- `Insert from image library opens the shell's image library to insert here`
- `a library picture sent to the Image tab is a fitted layer, one undo step, Move chosen`
- `the Edit image modal has no Insert from image library`
- `the library new link makes an Image tab with the library template` (`apps/web/tests/new-links.test.ts`)

Hosts (`apps/docs`, `apps/sheets`, `packages/artboard`, `apps/pdf`):

- `Docs picture right-click edits the picture and undo restores it`
- `Sheets picture right-click edits the picture and undo restores it`
- `artboard picture right-click edits the picture as one undoable change`
- `a picture given as a data: URL is read without fetch` (`tests/formats.test.ts`): hosts hand over pasted and template pictures as data: URLs, and the app's Content-Security-Policy does not let the page fetch data: URLs
- `PDF picture right-click edits the picture and undo restores it`

Standalone (`apps/web`, E2E Chromium `e2e/web/image-editor.spec.ts`):

- `Home opens a new Image tab and an image file opens in it`
- `the image editor draws, undoes and saves a PNG`
- `a PSD opens with its layers and saves as TIFF`
- `a HEIC opens where the browser decodes HEVC, and says why where it does not`
- `the tool rail's flyout chooses the ellipse and keys switch tools, colours and zoom`
  (several shortcuts in one test: letters, Shift+letter, X, D, `[`, Ctrl+Alt+1, Alt+Backspace, `?`)
- `image-editor-select.spec.ts`: `crop with an aspect preset changes the picture's size and undo restores it`
- `image-editor-paint.spec.ts`: `a gradient and a shape are drawn and each undoes in one step`
- `image-editor-retouch.spec.ts`: `the clone stamp copies from the Alt-clicked source`
- `image-editor-adjust.spec.ts`: `curves previews live, OK applies, and the history panel jumps back`
- `image-editor-library.spec.ts`: `a library picture is found by a query and a kind and inserted as a layer`, `Home's image count opens the Image editor with the image library`

Usability review, 2026-11-13 (`tests/open-notices.test.ts` and the files named):

- `an image larger than 4096 px opens scaled down, says so and counts as unsaved`
- `a file that is not an image fails with the translated cannot-open message`
- `a PNG cut short opens and says the file is damaged`
- `Ctrl+Z while drawing an outline removes its last corner, like Backspace` (`tests/select-tools.test.ts`; the pen in `tests/pen.test.ts`)
- `the tool rail wraps into a second column when the window is short`, `a flyout near the bottom of the window opens inside it` (`tests/toolbar.test.ts`)
- `a pending Apply stays in sight at the end of a scrolled options bar` (`tests/toolbar.test.ts`)
- `a second finger cancels the stroke under way and pinches to zoom` (`tests/paint-tools.test.ts`)
- `the selection outline joins its edges into closed polylines, so the dashes run along a slanted edge` (`tests/select-tools.test.ts`)
- `every control of the editor is at least 24 px on a desktop`, `on a touch screen the buttons, rows and fields are 44 px` (`tests/hit-sizes.test.ts`)
- `crop handles answer within 12 px, and within 22 px on a touch screen` (`tests/select-tools.test.ts`)
- `arrow-key nudges with the Move tool within a second are one undo step` (`tests/keys.test.ts`)
- `history rows are left-aligned, above the editor's centred buttons` (`tests/history-panel.test.ts`)
- `a long row keeps its keys beside the first line of its name` (`tests/toolbar.test.ts`)
- `the Quality card of a Save As sits in the middle of the canvas`, `a layered image saved to a flat format says the layers are not in the file` (`tests/save-dialogs.test.ts`)
- `the Move tool shows move inside its frame and resize cursors over its handles` (`tests/toolbar.test.ts`)
- `the canvas takes the focus, so a linked tab gets the keys at once` (`tests/toolbar.test.ts`)
- `while a tool's code loads the canvas is busy and refuses a press; once loaded the tool takes it`, `a tool whose code failed to load is tried again by the next press`, `tools chosen in turn while their code loads: the last one starts, once, and the canvas is busy until then`, `a mode asked for twice while its code loads starts once` (`tests/toolbar.test.ts`)
- `the notice is a live region that is there before its first message`, `content-aware fill shows its share done`, `Cancel stops a content-aware fill and leaves the layer and history unchanged`, `Escape stops a content-aware fill and records no step`, `Enter while a content-aware fill runs starts no second fill` (`tests/long-actions.test.ts`), `a cancelled spot heal records no step and leaves the layer` (`tests/retouch-tools.test.ts`)
- `inpaint reports the share done after each pass, up to 1` (`tests/core.test.ts`), `cancelling a fill terminates its worker` (`tests/patch-cancel.test.ts`)
- `remove background says so before its dialog and after Apply` (`tests/long-actions.test.ts`)
- Long actions, round 2 (owner, 2026-11-13): `the Patch tool shows its share done`, `Cancel stops a patch and leaves the layer and history unchanged`, `Escape stops a patch and records no step`, `Cancel stops remove background before its dialog and records no step` (`tests/long-actions.test.ts`); `Select subject shows the model's download share, then finds the subject`, `Cancel stops Select subject and leaves the selection and history unchanged` (`tests/select2.test.ts`); `the patch blend reports the share done after each sweep, up to 1`, `a patch of the cropped area matches the patch of the whole picture`, `cancelling a patch terminates its worker` (`tests/patch-cancel.test.ts`)
- `Enter applies a pending flip while the Flip button has the focus` (`tests/keys.test.ts`)

Pending operations, owner 2026-11-13 (`tests/pending.test.ts`):

- `Ctrl+Z inside a free transform undoes its last adjustment, then cancels it`
- `Ctrl+Shift+Z and Ctrl+Y redo a transform's adjustments`
- `Escape cancels the whole free transform`
- `Ctrl+Z never skips past a pending crop`
- `switching tools commits a pending crop without asking`
- `another action commits a pending transform first`
- `a click outside the transform frame commits it`
- `a Move drag and a run of nudges are one undo step each`
- `a transform resamples once at commit`
- `the Edit menu's Undo and Redo follow a pending operation`
- `the History panel is disabled while an operation is pending`
- `Ctrl+Z and Ctrl+Shift+Z step through a mesh warp's point drags, then cancel it`, `Ctrl+Z steps back a liquify stroke, then cancels liquify` (`tests/warp.test.ts`)
- `Ctrl+Shift+Z puts back an outline's last corner` (`tests/select-tools.test.ts`)
- `Undo does nothing while a content-aware fill runs` (`tests/long-actions.test.ts`)

E2E (`e2e/web/image-editor-pending.spec.ts`, Chromium):

- `free transform: Ctrl+Z steps back, Ctrl+Shift+Z redoes, Escape cancels, a click outside commits`
- `free transform: Enter commits, a tool switch commits without a question, and Ctrl+Z never undoes the step before`
- `crop: Ctrl+Z steps back the frame, then cancels, and never undoes the step before`
- `crop: Escape cancels, Enter commits, and a tool switch commits without a question`
- `content-aware fill: Ctrl+Z and Escape drop the outline being drawn, and the fill is one step`
- `move: a drag and a run of nudges are one undo step each`
- `image content-aware fill shows a percentage and Cancel leaves the picture and its undo history unchanged`
- `image Patch shows a percentage and Cancel leaves the picture and its undo history unchanged`, `image Select subject shows its step and Cancel leaves the selection and its undo history unchanged` (`e2e/web/image-editor-long-actions.spec.ts`)
- `a filter previews a large image on a screen-sized copy and runs on the full image only on OK` (`tests/filters.test.ts`)

`tools/tests/check-web-build-lazy.test.mjs`: `the picture formats stay out of the picture
editor's first open`; `the adjustments, the magnetic lasso and the shortcuts list stay out
of the image editor's first open`; `the library browser stays out of the image editor's
first open`.
