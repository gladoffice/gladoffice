<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design, tables, icons, charts, media and embeds

Part of [editors.md](../editors.md).

### Tables (Slides P1, schema 3)

A `table` element: a grid of cells with rich text, shared by Design, Website & App and the
Slides, and a real PowerPoint table on import and export.

- **Model** (`TableElement`): `columns` (widths, px) and `rows` (`{ height, cells }`),
  so the box is their sum. A cell has `text` and optional `paragraphs` (the rich-text
  model of text boxes: runs and paragraph properties), `fill`, `verticalAlign`,
  `colSpan`/`rowSpan` on the top-left cell of a merge and `merged: true` on the cells it
  covers, and `borders` per side (`{ color, width }`, width 0 for none). The table holds
  the base text style of its cells (the text-box style fields), `padding` (px) and a
  default `borderColor`/`borderWidth`.
- **Drawing:** each visible cell is a text box (`cellText`) inside its box: canvas,
  SVG, HTML, PNG and PDF exports draw tables through the same code as text.
- **Editing:**
  - Insert › Table adds a 3 × 3 table.
  - Click selects a cell; double-click, Enter or typing edits its text in place (the
    rich-text editor, so bold, italic and runs work); Tab and Shift+Tab move between
    cells.
  - A new row or column has the fill, borders and text style of the one it goes beside, or of
    the next inner one beside a header or total (`a new row or column looks like the one beside
it, not like the header`).
  - The table toolbar: insert a row above or below, a column left or right; delete a
    row or column; merge cells (the selected cell with its right or lower neighbour) and
    split; cell fill; borders (all, none, colour, width); cell vertical alignment.
    Left and right are the sides seen on the page (`in a right-to-left table left and
right are the sides seen on the page`), for the `tableMerge` op too, and a merged cell counts
    whole (`a merged cell of a right-to-left table goes on merging to the right`, `a column beside
a merged cell leaves it whole, on either side and in either direction`).
  - Resizing the table scales its columns and rows; dragging a column or row border
    resizes one.
  - Table style (gallery): No style, Light grid, Banded blue, Banded gray, Dark blue
    header, Orange header. A style sets the table border and a `look`
    (`{ style, header, banded }`): the header row's fill, white bold text, and band fills
    on alternate body rows, drawn under the cells' own fills. Switches: header row,
    banded rows, right to left (`rtl`: the first column is the rightmost). All borders and
    no borders stay in the toolbar.
  - Right-clicking a cell picks it and opens the same commands (rows, columns, merge,
    split, vertical alignment, clear cell fill) above the element menu.
- **PPTX:** a table imports as a table (no longer a group): column widths and row
  heights from the grid, cell text with runs, the resolved fills and borders (table
  style applied), merges and vertical alignment. Export writes a real table with "No
  Style, No Grid" and the cells' own fills and borders. A table style is saved as the cells'
  fills and text colours; right to left as `rtl="1"`, both ways. Cell bevels and
  vertical cell text are not editable yet (listed on import, kept on save).
- **Acceptance:** `a table draws its cells with their text, fills and borders`,
  `table rows and columns insert, delete, merge and split`, `editing a cell keeps its
runs`, `gladoffice keeps tables and drops malformed cells`, `pptx tables import and export as
tables`, `a table is inserted, edited, saved as pptx and reopened`, `table styles colour the header
and bands under the cells own fills`, `a styled right-to-left table saves its look as cell
fills`, `a cell set back to top vertical alignment loses its old one`, `a table inside a
group scales its columns and rows with its box`.

#### A table as an infographic

Without AI (2026-12-31). A selected table, so also cells pasted from a sheet, becomes one of a
few layouts of native, editable elements, by rules (`agent/table-infographic.ts`).

- **Layouts**, in the order offered; the first that suits is the default:
  - `chart`: columns of numbers with a column of labels, as native charts (`tableCharts`, the
    rules of an outline's table slides); columns of other units get a chart each, side by side,
    three at most. A total row is no category. A currency sign goes into the title or the series'
    name; a column of several units has no chart.
  - `figures`: one column of figures as large numbers with their labels, or one row of figures
    under their column names; eight at most.
  - `timeline`: rows by a date or time, two to six, as the SmartArt process.
  - `cards`: two to eight rows, the first column of words as each card's name and the other
    cells as its lines, five at most.
  - A right-to-left table's figures, timeline and cards run from the right (smartart.md, Model,
    `rtl`).
- **No text is lost:** a layout is offered only when it holds the text of every cell; the name of
  the label column, a total beside a chart and plain row numbers (1, 2, 3…) are the exceptions.
  A layout whose text would not fit, or would be so small that Check design calls it an error, is
  not offered. No layout: the menu says so. Links and formatting of the text inside cells are not
  kept; the op's answer says so in `warnings`.
- **The first row** is a header when the table's options say so, or when a column below it holds
  figures or times and it does not. A label merged over several rows is the label of each.
- **Look:** the page's accent and a text colour that can be read on the page (`readable`), the
  table's font. It stands in the table's place, grows where the table is small, stays on the
  page, and keeps the table's name, lock, rotation, animation, layout and time.
- **UI:** one button in the table's toolbar, Make an infographic, with the layouts drawn from the
  table itself. A pick is one undo step and selects the new element. Its code loads at the first
  opening of the menu.
- **Agent, CLI and MCP:** the op `tableToInfographic {id, layout?}`; a layout that would lose text
  is refused, naming those that suit.
- **Size budget:** 450 source lines for the rules and the op, 120 for the menu.
- **Acceptance** (`agent/table-infographic.test.ts`): `numbers with labels suit a chart, figures
and cards`, `columns of other units get a chart each, side by side`, `rows by date or time suit a
timeline`, `a right-to-left table has its timeline and cards from the right`, `a table of words has cards for all its rows, the first too`, `no layout leaves a cell
out: a large table suits none`, `takes a colour of the page that can be read there, and stays on
the page`, `a layout that would lose text is refused, naming those that suit`, `a chart says the
currency of its numbers, and shows no column of several units`, `a column of codes is never left
out in silence, plain row numbers are`, `a layout whose text would be too small to read is not
offered`, `a label over several rows is the label of each`, `the op says that links and formatting
in cells are not kept`;
  (`components/toolbar/element-controls.test.ts`) `Make an infographic puts the chosen layout in the
place of the table, one undo step`.

### Icons (stylepick step 2)

A library icon is a picture the editor draws (`ImageElement.generated`, `kind: 'icon'`):
the recipe stays editable and `src` is the SVG it renders to, so every renderer and
export treats it as a picture. Two libraries: Lucide (outlines) and Phosphor (six
weights, filled and duotone among them), for the stylepick icon item (stylepick.md §4.2,
§5.7).

- **Model** (`GeneratedIcon`): `name`, `markup` (the icon's inner SVG, the literal source
  of truth), `color`, `strokeWidth` (Lucide only), `library` (`lucide`, `phosphor`;
  absent = Lucide), `weight` (`thin`, `light`, `regular`, `bold`, `fill`, `duotone`;
  absent = regular), `accent` (the duotone layer's colour) and `viewBox` (absent =
  `0 0 24 24`; Phosphor's is `0 0 256 256`).
- **Paint follows the markup, not `library`.** Markup paints with `currentColor`. Lucide
  markup is strokes: the picture's root strokes them in `color` at `strokeWidth`, round
  caps and joins, no fill. Phosphor markup is filled paths wrapped in
  `<g fill="currentColor" stroke="none">`, so it carries its own paint; the duotone
  layer's elements (Phosphor's `opacity="0.2"` layer) carry `data-accent`. The picture
  writes `color` for `currentColor`, fills the `data-accent` elements with `accent`, or
  with `color` at opacity 0.2 when `accent` is absent, and uses `viewBox`. An icon whose
  markup could not be regenerated therefore still draws right.
- **Names** are the libraries' own file names in kebab case (`arrow-up-right`); the same
  words separated by spaces (`arrow up right`, what the inserter has always written) are
  the same name.
- **Geometry:** `iconMarkup(library, name, weight)` (`packages/artboard/src/icons/library.ts`)
  is the only way the editor gets an icon's geometry: `{ markup, viewBox }`, or null for
  an unknown icon. Lucide comes from `lucide` (its all-icons module, one lazy chunk);
  Phosphor from `@phosphor-icons/core` (MIT, pinned), one lazy chunk per weight. Neither
  is in the initial JavaScript.
- **Regenerating:** `regenerateIcons(doc, ids, load = iconMarkup)` returns a new document
  in which the icons with these ids (on pages, in groups, on masters and layouts) carry
  the markup and viewBox of their `library`, `name` and `weight`, and a fresh `src`; a
  Lucide icon with a `weight` takes its line weight from it (thin 1, light 1.5, regular
  2, bold 2.75 px; fill and duotone 2). The input is never changed; an icon the loader
  does not find keeps its markup. The editor runs it on stylepick's `reicon` list after
  `applyStyle`, in the same undo step.
- **Inserting** (Elements › Icons): under the search box, an icon set menu (Lucide,
  Phosphor) and, for Phosphor, a weight menu (Thin, Light, Regular, Bold, Filled,
  Duotone); only the chosen weight's chunk loads. Search and the featured icons work on
  the chosen set, drawn in the chosen weight; the choice stays while the editor is open.
  A Lucide icon with several names goes by the one in the featured list, else by its first
  (`every featured icon is in the Lucide set under its own name`,
  `packages/artboard/src/icons/library.test.ts`).
  A search finds the icons whose name, in words ("arrow up right"), holds the query, or
  whose name without spaces and hyphens holds it without spaces (`searchIconNames`,
  `packages/artboard/src/icons/search.ts`), the names that start with the query first;
  then the icons the query names come first (libraries.md, 10, Search order: the name is the query, starts with it at a word boundary, or holds every query word as a whole word,
  "art" not inside "chart"), then the rest, each group in that order; the first 120 show. Acceptance
  (`packages/artboard/src/icons/search.test.ts`): `the icon the query names comes first`,
  `names first changes only the order of the icons`.
  An inserted Phosphor icon carries `library`, `weight` and `viewBox`.
- **Toolbar** (a selected icon): its colour; Lucide: line weight; Phosphor: weight
  (regenerates the markup, one undo step) and, for duotone, the accent colour.
- **Recolouring** (document recolour, themes): `accent` follows as `color` does.
- **Files:** `.glad` keeps the fields. When a file is read, a `library` or `weight`
  outside its list, an `accent` that is not a plain colour and a `viewBox` that is not
  four numbers are dropped.
- **Exports:** the canvas, thumbnails, PNG, PDF, SVG and HTML draw `src`. PowerPoint
  gets the picture rasterised to PNG at 2× with the SVG itself as `asvg:svgBlip`
  (pptx-mapping.md, as every SVG picture), so a Phosphor icon and its duotone layer look
  as they do in the editor; import brings back a picture of the icon's SVG.
- **Acceptance:** `a phosphor icon draws filled in its colour with its viewBox`, `the
duotone layer takes the accent colour or the icon colour at 0.2`, `a lucide icon draws
as before`, `iconMarkup returns lucide and phosphor geometry for every weight`,
  `iconMarkup returns null for an unknown icon`, `icon names in words or kebab case are
the same icon`, `regenerateIcons rewrites the listed icons and leaves the input alone`,
  `regenerateIcons keeps an icon the loader does not find`, `a lucide icon takes its line
weight from its weight`, `gladoffice keeps icon fields and drops malformed ones`,
  `recolouring changes an icon's accent`, `the icon picker inserts a phosphor icon in
the chosen weight` (E2E), `a phosphor duotone icon exports to PowerPoint as a picture`
  (E2E).

### Charts (Slides P1, schema 3)

A `chart` element holds its data and options; it is drawn by the same chart layout as
the PowerPoint renderer, so a chart looks the same in the editor, in exports and after a
round trip through PowerPoint. Shared by Slides, Design and Website & App.

- **Model** (`ChartElement.chart`): `type` (column, bar, line, area, pie, doughnut,
  scatter, radar, combo: clustered columns and lines, each series on the primary or the
  secondary axis — a series' `plot` (column or line) and `secondary`, set in Edit Data;
  without them the last series is a line on the secondary axis), `grouping` for column
  and bar (clustered, stacked, percent), `threeD` for clustered columns and bars and for
  pies,
  `categories`, `series` (`{ name, values, color?, pointColors?, plot?, secondary? }`,
  `null` for a blank value; `.glad` keeps a combo series' `plot` and `secondary`), `title`, `legend` (none, bottom, top, right, left), `dataLabels`, `gridlines`,
  optional `dataLabelFmt` and `valAxisFmt` (PowerPoint number format strings for labels and value ticks, used on canvas and in exports),
  `axisTitles` (`{ category, value }`), `palette` (office, blue, warm, cool, mono) and the
  text `fontFamily` and `color`. Scatter series take the categories as x values.
- **Style fields** (stylepick step 2, set by the chart style item; stylepick.md §4.2):
  - `lineWidth`: px of the document, 0.5–24; the lines of line, scatter and radar series
    and a combo's lines. Absent: 3 px (1.5 pt), as before.
  - `marker`: `none`, `circle`, `square`, `diamond`; the points of line, scatter and
    radar series and of a combo's lines, the same shape for every series. Absent: circles,
    as before.
  - `barRadius`: 0–0.5, the corner radius as a fraction of a bar's thickness (a column's
    width, a bar's height); 0.5 rounds the ends fully. Columns, bars and a combo's
    columns; not 3-D.
  - `gapWidthPct`: 0–500, the gap between the bars of two categories in percent of a bar's
    thickness (agent trial, 2027-01-01). Columns, bars and a combo's columns. Absent: 150,
    PowerPoint's own, as before. The drawing and every export follow it; PowerPoint export
    writes `c:gapWidth`, and import keeps a value other than 150.
  - `gridColor`: the major gridlines' colour, used only while `gridlines` is on. Absent:
    `#d9d9d9`.
  - `fontSize`: px of the document, 8–120: the chart's body text (axis labels, legend,
    data labels) at the chart's own size, before the canvas zoom; the title is drawn at
    1.2 times it. The chart's text never scales with its box. Absent: 20 px, PowerPoint's
    10 pt.
  - PowerPoint export: `lineWidth` → each such series' `c:spPr/a:ln@w` (px × 6350 EMU;
    absent: the editor's own 1.5 pt); `marker` → each such series' `c:marker` (`c:symbol`,
    and `c:size` 6 for a shape); `gridColor` → the major gridlines' `c:spPr/a:ln` solid
    fill; `fontSize` → the chart space's `c:txPr` default size (px × 50 hundredths of a
    point); `barRadius` is dropped. Import maps them back: the first such series' width
    (px = pt × 2; 3 px stays absent), its symbol (`none` when markers are off; other
    PowerPoint symbols are absent: circles), an explicit major gridline colour and the
    chart space's default text size.
  - `.glad` and the template validator keep them within their ranges and drop anything
    else.
  - Acceptance: `chart style fields draw line widths, markers, rounded bars, grid colour
and text size`, `chart style fields round-trip through PowerPoint`, `gladoffice keeps
chart style fields and drops malformed ones`, `the validator accepts chart style fields
within their ranges`.
- **Drawing:** `@gladoffice/pptx-artboard/chart` maps the data to the engine's `ChartModel`,
  lays it out with `pptx-render`'s `buildChartNode` and writes SVG. The artboard loads it
  on demand (the first chart on a page, or an export) and draws a placeholder until then.
  Every export (pictures, PDF, SVG, print) waits for it, so a chart never exports as its
  placeholder; a load that failed is tried again next time.
- **Editing:**
  - Insert › Chart picks a type and adds a chart with sample data.
  - The chart toolbar: Change chart type, Edit data, chart elements (title, axis titles,
    legend position, data labels, gridlines), colours (palette; a series' or a point's
    own colour in Edit data).
  - Chart styles: nine presets, previewed with the chart's own data; each sets the
    chart area's fill and text colour (`background`, `color`), gridlines, data labels and
    legend (`style` remembers which). PPTX: `c:spPr` and `c:txPr` of the chart space,
    both ways.
  - Edit data opens from the chart toolbar (a labelled button; icon only when the
    toolbar is narrow) or by double-clicking the chart, as in PowerPoint
    (`ui.chartData` names the chart whose dialog is open). Acceptance: `double-clicking
a chart opens Edit data` (`mount.test.ts`).
  - Edit data: a grid of categories by series; add and remove rows and columns, rename
    series and categories, type numbers (blank for none). Changes are one undo step. A change
    of the chart from elsewhere (an agent's) while the dialog is open leaves the draft: `typed
data stays when the chart is changed elsewhere while the dialog is open`
    (`ChartDataDialog.test.ts`).
    A chart holds at most 1,000 categories and 255 series, as the file does: Add category, Add
    series, a larger pasted table and Switch Row/Column of more than 255 categories are refused
    with that sentence. What a chart already has is never cut: `a chart that is full says so,
and keeps what it has over the limit` (`ChartDataDialog.test.ts`).
    Its title, axis titles, categories and series names hold at most 500 characters each, as in
    the file: a longer title is refused with a sentence and the field shows the old one, and
    Apply keeps Edit data open: `a title or name of more than 500 characters is refused, but not
in a PowerPoint deck` (`ChartDataDialog.test.ts`).
    A deck opened from PowerPoint has PowerPoint's limit, which is Excel's: 255 series
    and any number of categories (Microsoft, Excel specifications and limits); saving it as `.glad` says what does not fit.
    The assistant's chart ops take at most 1,000 categories and 255 series, and 500 characters a
    title or name, in such a deck too (`table-ops.ts`).
    "Color single values" opens on when the chart has a point colour and then stays as
    the user sets it while the data is edited.
- **PPTX:** export writes a real chart part (`addChart`: data in the chart caches, so
  PowerPoint draws and restyles it; its Edit Data needs an embedded workbook, a later
  step). Import turns a chart into a chart element when the model covers it: one plot of
  a supported type, one value axis, single-level categories, no 3-D, no pie-of-pie, no
  chartex (funnel, sunburst, waterfall …). Anything else stays a picture and is
  listed as `chart` (not editable yet). An imported chart left unchanged is saved as it
  was, byte for byte; an edited one is rewritten from the model.
- **Acceptance:** `a chart element draws through the PowerPoint chart layout`, `a chart
renderer that failed to load is loaded again on the next use`,
  `chart data edits are one undo step`, `gladoffice keeps charts and drops malformed data`,
  `gladoffice keeps a combo chart's series layout`,
  `pptx charts import and export as charts`, `a chart is inserted, edited and saved as
pptx`, `"Color single values" stays on while the data is edited`, `a page exported before
its chart renderer loaded still has its chart`.

### Video and audio (Slides P1, schema 3)

A `media` element plays a video or an audio clip embedded in the document.

- **HTML export.** A clip is exported as the browser's own `<video>` or `<audio>` player
  with controls, its poster, loop and volume, and the clip and poster are files in the
  zip's `assets/`. In an exported deck a clip stops when its slide is left, and clicks
  and keys on a player work the player, not the slides. Acceptance: `a deck exported as
HTML plays its video and audio` (E2E, real WebM and WAV played from the unzipped files),
  `a video or audio clip is exported as a playable player, not a poster`, `moves embedded
clips and posters into files, each once`.
- **Print and still-image export:** PDF, PNG/JPEG and printed sheets show media posters
  (including the audio icon picture) without playback controls, even while the editor
  plays the clip. Acceptance: `media posters export and print without play buttons while the editor can play`.
- **Screen Recording** (Insert › Video and audio, where the browser can record the
  screen): the browser asks what to share (a screen, a window or a tab, with its sound);
  a bar shows the time and Stop recording. Stopping there, or with the browser's own Stop
  sharing, inserts the recording as a video (WebM; MP4 in Safari), saved into PowerPoint
  as that clip. A recorder that cannot start stops the shared screen. Acceptance:
  `records what is shared until it stops, as a webm file`, `a screen recording saves as
its webm clip and comes back`, `a recorder that cannot start stops the shared screen`.
  In a video the button opens a dialog instead, for the voice, the camera and zooms
  (../video.md, 15).

- **Model** (`MediaElement`): `kind` (video, audio), `src` (the media bytes as a data or
  blob URL), `mimeType`, `poster` (a picture shown while it is not playing; audio shows a
  speaker icon when there is none), `loop`, `volume` (0 to 1). When it plays in a show
  is an animation: Play, Pause and Stop are effects of media elements in the Animate
  panel, with the page or on click (PowerPoint's media animations); the media toolbar's
  "Start automatically in a show" sets a Play with the page. It is on when any of the
  clip's effects is a Play with the page (not only the first), and turning it off
  removes those, keeping the clip's other effects.
- **Players that are drawn.** The editor's `<video>` players (the canvas's player, the
  poster grab on insert, the timeline's frame thumbnails, the video export's frames) load
  a `data:` clip from a `blob:` URL of the same bytes, one per clip for the visit: Safari
  gives a `data:` video an origin of its own, so drawing its frame taints the canvas and
  the poster grab threw, which left the clip out. Acceptance: `plays a data clip from one
blob URL of its bytes, other URLs as they are`, and on macOS WebKit `a video is inserted,
played and saved as pptx` and `a dropped video becomes a clip the scene's length`.
- **Editing:** Insert › Video and Insert › Audio take a file (mp4, webm, mov; mp3, m4a,
  wav, ogg). The same files also go in from the Uploads panel (its file picker and drop
  zone take pictures, video and audio; a clip is listed with its poster or a film or note
  icon and a Video or Audio badge, and a click inserts it) and by dropping or pasting
  them on the canvas (a dropped clip is centred on the drop point), all through
  `mediaFromFile`, so the size and poster are the same as Insert's (owner request,
  2026-11-03). The canvas and the Uploads panel are file drop zones
  ([shell.md](../shell.md), File drop zones): pictures and clips dropped there go into the
  design, and any other file dropped on the canvas goes on to the window, which opens it
  as a document as before. An `.svg` picture (kept as it is, animation and all) and a
  Lottie `.json` go in as [svg-editor.md](../svg-editor.md), Artwork in Design and Video,
  says. Acceptance: `a webm and a wav dropped on the canvas become two media
elements` (E2E), `uploads list a clip with its badge and insert it as media` (E2E). The element shows its poster with a play button: clicking the button selects
  the clip and plays it in place with the browser's controls (it stops when another
  element is selected); clicking elsewhere selects it. Thumbnails (the rail, the sorter,
  galleries) only show the poster, never a second player. The media
  toolbar: play, loop, start automatically, volume, and set the poster from the current
  frame (video).
- **Show and present:** media plays in the show with the browser's controls and its Play,
  Pause and Stop animations; it stops when the slide changes.
- **PPTX:** export embeds the media and its poster (`addMedia`); import turns an embedded
  `a:videoFile`/`a:audioFile` picture into a media element (bytes from the package,
  poster from the picture); Play, Pause and Stop animations are PowerPoint's media
  commands (`playFrom(0.0)`, `togglePause`, `stop`) both ways. A linked (external) media
  file stays a picture and is listed as `media` (not editable yet).
- **Acceptance:** `media elements keep their bytes and options in gladoffice`,
  `pptx video and audio import and export as media`, `a video is inserted, played and
saved as pptx`, `the play button plays a clip that is not selected`, `a thumbnail never
plays the clip the canvas plays`, `Start automatically sees a Play with the page whatever
effect comes first`.

### Background music (Design, Website & App, Slides; owner decision, 2026-11-11)

**Add background music** (Elements › Video and audio, and Format Background in the
page settings) opens a dialog that gives the page a piece of music to play under it.

- **Dialog frame.** The title row and the actions (Cancel, Apply) stay in place and only
  the content between them scrolls (the artboard `Modal` with a `footer`, as the shell
  dialogs' `.shell-dialog-body`); the library list shrinks on short windows, so the
  whole dialog fits a 1366 × 650 window.
- **Source.** A piece from the music library (`packages/music-library`: search by name,
  style or mood, the library's own ▶ preview, its length and style), or an audio file
  the user uploads (the files Insert › Audio takes; it plays in the dialog with the
  browser's own player).
- **Options.** Start and end (seconds, trimming the piece; end after start), volume
  (0-100 %), fade in and fade out (0-10 s each, together at most the trimmed length) and
  Loop (on by default).
- **Apply** puts the music on the page as one undo step: an audio `media` element named
  after the piece, 64 px square in the page's top right corner, with the volume, Loop and
  a Play effect with the page (Start automatically). Trim and fades are written into the
  clip: a library piece is rendered by the preview's synthesizer (in its Worker) and
  stored as MP3; an upload keeps its own bytes when it is neither trimmed nor faded,
  else it is decoded, cut, faded and stored as MP3. The MP3 comes from the Music
  editor's own encoder (`encodeAudio(…, 'mp3')`, `@gladoffice/music/audio-encode`:
  rusty_mp3 in a short-lived Worker, 192 kbit/s stereo, [music.md](../music.md) Audio),
  loaded only on Apply; a mono file is encoded on both sides. A 4-minute piece is
  about 6 MB (WAV would be about 42 MB). MP3 plays in every browser, in the exported
  site and in PowerPoint. Applying again on a page that has
  background music replaces that clip. The element keeps `music`
  (`{ piece?: string; name: string; score?: string; edited?: true; trim?: MusicTrim }`:
  the library piece's id, or the file's name, the piece's score (stored when the piece is
  applied, the library's file as it was then, [video.md](../video.md), 1, Score snapshot;
  or the edited score below, then `edited`), and for a library piece the trim and fades
  Apply baked in), which marks it as background music. `trim` is
  `{ start, end, fadeIn, fadeOut, length }` in seconds, `length` the whole piece's; volume
  and Loop need no copy there, since they are the element's own `volume` and `loop` and
  nothing re-renders them.
- **Progress** (UX review V-P3; shell.md, Long actions give immediate, visible progress).
  Rendering a library piece or a stored score takes up to half a minute for a long piece.
  While it runs, Apply reads "Rendering…" and is busy, and a status line in the dialog's
  actions row (`role="status"`, there before its first message) reads "Rendering…
  {percent}" with the synthesizer's progress (`PreviewPlayer.render`'s `onProgress`,
  fed by the Worker's `render-progress` replies, music-library.md, Preview), rising
  as the piece renders; an upload, which needs no synthesizer, shows no percentage.
  Acceptance (`components/dialogs/BackgroundMusicDialog.test.ts`): `rendering library
music shows its progress as a percentage`.
- **Reopening the dialog** on a page whose music is a library piece with a stored `trim`
  shows that music chosen, with its trim, fades, volume and Loop; Apply then renders its
  score (the stored one first, as below) with the options as they are now. The chosen
  name reads "{name} (edited)" while the music has an edited score (`edited`); choosing another piece
  or a file shows that one's plain name. Without a stored `trim` (an upload, whose clip
  is already cut, or a clip made before 2026-11-12) the dialog opens with nothing chosen,
  as before. A video's Music lane opens it with nothing chosen too ([video.md](../video.md),
  Audio rows).
- **Playing and export** are the existing audio rules (Video and audio above): it plays
  in Present and the show with the page and stops when the page changes, a website
  export has its `<audio>` player (looping, at its volume), PowerPoint export embeds the
  clip with its Play effect, loop and volume (`p:cMediaNode vol`, 100,000 = 100 %).
  Moving the icon off the page hides it in the show, as in PowerPoint.
- **Edit in the Music editor** (owner decision, 2026-11-12: the edited score is stored
  with the document). The page's music opens in a linked Music tab (image-editor.md,
  Linked tab) when it has a score: a stored one or a library piece. Its Save renders the
  score into the clip through Apply's own render (`renderMusicClip`,
  `media/backgroundMusic.ts`: synthesize, clamp the options to the score's length as for
  a short piece, cut, fade, encode) with the stored `trim`, so only the music changes;
  a clip without a stored `trim` (made before 2026-11-12) is saved back whole, as Apply
  of an untrimmed piece would be. Save writes the clamped `trim` back with the new
  `length`. It stores the score itself in `music.score` (with `edited: true`), a
  `data:application/vnd.gladoffice.music+json;base64,…` URL (the `.gladmusic` file's
  bytes), carried inside the element the way the clip's own bytes are; clip, score and
  `trim` change in one undo step, so Undo brings back all three together.
  - **Precedence.** One resolver, `backgroundMusicScore` (`media/backgroundMusic.ts`), gives
    the score: the stored one when there is one, else the library piece `music.piece`
    names, which then stays only as provenance. Nothing else reads a score: playing,
    Present, the show, the website, video and PowerPoint exports play the clip, which
    Save rendered from the stored score, and never call the synthesizer for the page.
  - **Replacement.** Apply in the dialog (another piece or an upload) makes a new
    element, so the stored score goes with the old clip; deleting the clip deletes it.
    Nothing else in the file points at it.
  - **Files.** `.glad` keeps `music.score` and `music.trim` (optional and additive like
    the other schema 3 fields, so the schema stays 3: older files open unchanged); a
    malformed score is dropped on reading and the music falls back to its library piece,
    a malformed `trim` (not five finite numbers, start before end, end within length,
    fades not negative) is dropped and Save renders whole. `gladoffice design read/apply`
    and `convert` load and save through the same reader and writer, so they keep both.
  - **Limit: PowerPoint keeps only the clip** (owner decision, 2026-11-12). A deck saved
    as `.pptx` keeps the clip, its loop and volume; the `music` record, and with it the
    score and `trim`, are not written to PowerPoint, so after reopening a `.pptx` the
    music is an ordinary audio clip. PPTX is an exchange format; `.glad` keeps the score.
  - **Acceptance:** `an edited background-music score is stored in the document and used
after reopening`, `saving back the score is one undoable change`, `choosing another
piece removes the stored score`, `a malformed stored score is dropped and the library
piece is used`, `export uses the stored score` (the clip Save rendered from it),
    `saving back from the Music tab keeps the clip's trim and fades`, `a clip without
stored settings is saved back whole`, `a score shorter than the stored trim is
clamped as a short piece is`, `the trim settings round-trip through .glad and a
malformed one is dropped`, `the dialog shows the suffixed name when a score is stored
and the plain name otherwise`, `applying the page's own music again renders its edited
score and keeps it`, and E2E `background music edited in a linked Music
tab plays the new piece on the page` (its trim kept) and `reopening the design keeps
the edited background-music score`.
- **Acceptance:** `trim and fades shape the samples`, `fades never overlap and trim stays
inside the piece`, `background music is a looping audio clip that starts with the page`,
  `applying background music again replaces the page's clip in one undo step`,
  `an untouched upload keeps its own bytes`, `a shaped clip goes to the encoder as stereo`,
  `a library piece renders whole for background music`, `a clip's volume exports as its media node's vol`, and E2E `a library piece is
trimmed and applied as background music, and undo removes it` and `a whole library piece
is stored as MP3 of a few megabytes`.

### Embeds (Design, Website & App, Slides; owner decision, 2026-11-03)

An `embed` element shows content from another site (a YouTube or Bilibili video, a Google
map, a Spotify player, a post, a Figma file, a CodePen, a GitHub Gist…) from the embed
code that site gives under Share › Embed. It works with any platform: GladOffice never
turns a page address into a player address.

- **Inserting.** Elements › Video and audio › **Embed** opens a dialog with a text box for
  the code, the hint "On the video, map or post page choose Share › Embed and paste the
  code here." and Insert. The code is checked (`parseEmbedCode`,
  `packages/artboard/src/embed/embed.ts`):
  - an `<iframe>`: only the first iframe is kept, rebuilt from its `src` (https only; a
    scheme-relative `//…` is https), `width` and `height` in pixels, `title`, `allow` and
    `allowfullscreen`; everything else in the code, scripts included, is dropped;
  - no iframe but a `<script>` (X/Twitter, Instagram, TikTok, CodePen, Gist…): a
    snippet, kept as pasted (at most 20,000 characters), every script `src` https; a
    scheme-relative script `src` (`//www.instagram.com/embed.js`) is written as https, as
    the frame it runs in has no https address to take the scheme from;
  - anything else is refused with a message: a plain address ("use the platform's
    Share › Embed code"), an http address, a code with neither, an empty or too long one.
- **Size.** The element is inserted at the code's own aspect ratio (its `width` and
  `height`), at its own height when it gives only that (Spotify's `height="352"` with a
  width in percent), else 16:9 for an iframe and a tall box for a snippet.
- **Model** (`EmbedElement`, `.glad` schema 3, additive): `kind` (`iframe`, `snippet`),
  `code` (the code kept), `src` (iframe), `host` (the site, without `www.`), `title`,
  `aspect`. The file reader requires `kind` and a string `code` (the published JSON
  Schema says the same) and makes every other field again from the code, checked as the
  dialog checks it; a code it refuses becomes an empty placeholder (`code: ""`) that
  loads nothing.
- **Never loaded by default.** The editor, its thumbnails, the galleries, the template
  previews, Present's thumbnails and every picture export draw a placeholder box (a frame
  icon, the site, the title or address) and make no request to the embed's site. On the
  canvas the placeholder adds "Embedded content — press Preview to load" and a
  **Preview** button; the embed toolbar has Preview / Stop preview. Preview loads the
  content in place for this session only: selecting another element, leaving the page
  or reloading returns to the placeholder. Preview is bound to the element's id; an
  element whose id is not a non-empty string (a `null` id in a crafted file) has no
  Preview button and never previews, so nothing loads on open whatever the file holds
  (2026-12-16 review; `an embed whose id is not a string loads nothing on open`,
  `packages/artboard/src/embed/embed.test.ts`). The frame: an iframe embed in
  `sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"` (its own
  origin, never the editor's), a snippet in the content origin's `embed` page (the snippet
  sent by `postMessage` once the page says it is ready), sandboxed with only `allow-scripts`
  and popups (an opaque origin on a site of its own: the snippet can never reach the
  editor's storage; the page's own policy lets it load its https scripts and has no COEP,
  where a `srcdoc` frame would take the editor's policy and load nothing), `referrerpolicy="strict-origin-when-cross-origin"` (players
  check the embedding origin), `credentialless`. The editor's page is cross-origin
  isolated (COEP `require-corp`), where another site's frame loads only as a
  `credentialless` frame (Chromium); a browser without it shows "This browser cannot
  preview embedded content in the editor." and the address as a link that opens in a new
  tab. The site's CSP allows `frame-src https:` for this (`apps/web/public/_headers`; the
  desktop app's policy too); nothing loads there before Preview. The desktop app hears of
  every Preview and its end, and its main process refuses another site's frame outside one
  (desktop-electron.md, The guard behind them). An iframe of the app's
  own pages is refused like a code that is no embed code (`gladoffice.com` and its
  subdomains, and the origin the app runs on, a self-hosted copy included): with the
  iframe sandbox above it would keep the app's origin and reach its storage (2026-11-23
  audit; `refuses an iframe of the app's own pages`, `packages/artboard/src/embed/embed.test.ts`).
  The `embed` page keeps an opaque origin however it is opened (its policy's `sandbox`
  directive) and takes a snippet only from the app that framed it
  ([architecture.md](../architecture.md), Outside content).
- **Present.** A deck's show draws the placeholder with its Preview button; clicking it
  loads the content on that slide (the click does not advance the show) until the slide
  changes. The presenter view's audience window shows the placeholder. Website & App
  Present's frame loads nothing: an embed is its placeholder as a link that opens the
  content's address in a new tab.
- **HTML export** (website, app, deck, design; the zip and the single page alike): an
  iframe embed is the iframe with `loading="lazy"`, its title, `allow`,
  `allowfullscreen` and `referrerpolicy="strict-origin-when-cross-origin"`, inside a
  wrapper (`.artboard-embed-frame`) that fills the element's width and keeps its aspect
  ratio (`aspect-ratio`); a snippet is an iframe whose `srcdoc` is the snippet (links
  open in a new tab) with `sandbox="allow-scripts allow-popups"`, sized to the box: an
  opaque origin, as in the editor's preview, because a `srcdoc` frame with
  `allow-same-origin` would run the snippet in the exported page's own origin, where it
  could reach the page and its site (security review 2026-11-13). Exports set no CSP. An exported page loads its embeds as any page
  does (AGENTS.md).
- **Other exports.** PNG, JPG, PDF, SVG and video draw the placeholder. PPTX writes it as
  a grey text box naming the site and the address, linked to the iframe's address (a
  snippet: its first https address).
- **Agents.** The design ops' `addEmbed` (`page`, `code`, optional `id`, `x`, `y`,
  `width`, `height`, `index`) checks the code as the dialog does and refuses the same
  codes with the reason.
- **Acceptance** (unit): `keeps only the iframe of an embed code`,
  `strips scripts from iframe code`, `keeps a script snippet whole`,
  `a snippet's scheme-relative script loads over https`,
  `refuses http and plain addresses`, `the file reader rebuilds an embed from its code`,
  `exports an iframe embed lazily in a responsive wrapper`,
  `exports a snippet in a sandboxed srcdoc frame`,
  `draws the placeholder in svg and picture exports`,
  `web Present shows an embed as its placeholder linked to its address`,
  `loads nothing until Preview, then frames it sandboxed for this session`,
  `writes an embed to pptx as a linked box`, `addEmbed checks the code`,
  `the embed frame runs a previewed snippet with https scripts and no isolation`; `an embed loads nothing until Preview` (E2E,
  every browser: no request to the embed's host until Preview; then in Chromium the frame
  loads, and in Firefox and WebKit the notice shows and still nothing is sent; the exported
  HTML has a lazy iframe in a responsive wrapper); `.glad website: an embed's Preview loads
that embed and nothing else` (`e2e/web/no-third-party-hostile.spec.ts`, the same in a
  file full of outside references).

### Light fields (Slides, Design, Website & App; owner request, 2026-11-25)

The video's light field (docs/spec/video.md, 14: `type: 'lightfield'`, glowing strands, dust
and glows in 3D, data only, drawn on Canvas 2D) as a glowing hero or cover ground in the
other kinds: the same element, the same field, the same drawing. A template, a paste, a
file or the Elements panel (below) brings one; the video ops add one too.

- **Editing** (owner-approved fix, 2026-11-26, after a UX probe found a light field with no
  controls and no way to add one). Selecting a light field (alone) puts a **Light field**
  button (lucide `Orbit`, the icon of its layer row) in the context toolbar, as the 3D
  model's controls sit there; it opens a small popover built from the toolbar's own parts
  (`Popover`, `SliderRow`, native colour inputs as the Animate panel's `color` parameter),
  loaded on first use (`lightfield/LightFieldControls.svelte`, `presets.ts` and `insert.ts` are
  ONE lazy chunk, `lightfield-edit`, in `apps/web/config/shared-helpers.ts`; in no first open,
  which `node tools/check-web-build.mjs` proves):
  - **Presets**, five buttons: Ribbons, Vortex, Tunnel, Orbit, Dust (`lightfield/presets.ts`).
    A preset replaces the field's layers, camera, blend, bloom and keys, and keeps its
    seed, background, `exposure` (Brightness), `speed` and the **two colours**, so a preset
    changes the form and leaves the palette. Each preset stays within the cost caps below
    (at most about 9 000 strand points and 3 000 specks), is its own `sanitizeField` result
    and draws something at its `still` moment. The button of the preset whose layers (kinds
    and forms) the field has is pressed.
  - **Dust on a pale page** (owner decision, 2026-11-26: Dust was nearly invisible on a
    light page). Light adds up, so pale specks vanish on a pale ground. The ground is the
    field's own `background`, else the page's background (a gradient's mean colour; a page
    with a background picture has no known ground and is left alone). It is **pale** when
    white has under 3:1 contrast with it. Applying Dust on a pale ground sets `blend: 'ink'`
    (video.md 14, Ink) and darkens each of the two colours, keeping its hue, until a speck at
    ink's alpha cap reads at least 3:1 against the ground (`INK_CONTRAST`; a colour that
    already does is kept). Applying Dust on any other ground, and every other preset on any
    ground, is unchanged: the colours are kept and the blend is light.
  - **Colours**, two colour inputs (First color, Second color): a layer's `colors` are
    `[first, second]`; read from the first layer (`colors[0]`, `colors[1]` or `colors[0]`,
    else the kind's default), written to every layer (a glow takes the first), so a
    three-colour gradient from a file becomes two when the user picks a colour.
  - **Speed** (`field.speed`, 25–400 %, step 5; video.md 14, Speed) and **Brightness**
    (`field.exposure`, 0–300 %, step 5, 100 % the default).
    Every change is one undo step (a slider's whole drag is one) and the picture on the canvas
    follows (its poster is redrawn without a step of its own, as before). Nothing else is added:
    no per-layer editing; the AI and the CLI keep `setLightField` for that.
- **Insert light field** (Elements panel, its own **Light field** section in every artboard
  editor: `data-insert-lightfield`, command `panel.elements.Light field`, so command search
  finds it): adds a light field the size of the page with the Ribbons preset in two warm and
  cool colours, selects it and so offers the Light field button at once. It is added to the
  **bottom of the page's stack**, as is a pasted or duplicated light field and one the
  Elements panel inserts (`editor.addElements`: light fields go first, in their order, the
  other elements keep going on top): a glow on top of the text covered it.
- **Decorative grounds take no canvas hits.** A light field a template marks `deco: 'ground'`
  (the full-page glow behind a title) is skipped by clicks, drags and the marquee on the
  canvas (`pointer-events: none` on its box; `takesHits`), so the empty slide is empty again;
  it is selected from the Layers list as any element, and its handles and the toolbar then
  work. A light field with no `deco` (one the Elements panel inserted) takes hits as any
  element.
- **Names.** A template gives its light field no `name`; the Layers list shows "Light
  field" in the UI language. (A stored English `name`, "Threshold light" in
  `thessaloniki-shelter-friends-astra150`, stayed English in German and Japanese: a
  template's translations never covered it.)

- **Where it plays.** Live, its clock 0 when the page shows: in Present and the presenter
  view (both windows; `provideLiveLightFields`, given the show's motion level), on the editing
  canvas while the Animate panel's page preview runs (the preview lasts at least until the
  page's light fields have played their keys, at most 8 s), and in the exported HTML deck,
  page, website and app. Everywhere else (the editing canvas otherwise, thumbnails, the
  template gallery, PNG, JPEG, PDF, SVG, print, PPTX) it is its `still` moment, as video.md 14
  Picture says: PowerPoint gets the poster the editor drew, a page drawn without the editor
  draws the still moment itself.
- **The live drawing** (`lightfield/play.ts` `playField`): a canvas over the element, sized
  to the element's box on screen times the device pixel ratio, at most 1280 px a side (a
  full-screen field stays light; its light is soft), drawn with `drawField` at the moment's
  ms on every animation frame after its targets are sampled. A frame that takes over 40 ms
  three times in a row lowers the resolution by a fifth, down to 35 % of it, so a slow
  machine keeps a smooth show instead of a sharp one. The element's picture stays under the
  canvas until the first frame is drawn, then is hidden (a see-through field otherwise shows
  its still moment under every frame). The drawing and the sampler load with `import()` on
  the first live field. Leaving the page, the end of the preview or of the show stops it.
- **Reduced motion.** Under a motion level other than full (the viewer's
  `prefers-reduced-motion`, a website's motion policy) it draws its `still` moment once and
  never animates.
- **The HTML export** (`export/html/`): each light field's node carries its field as
  `data-field` (the field read through `sanitizeField`, written as an attribute value, so a
  file's text never becomes markup or script), and a page that has one carries the light
  field runtime once: `lightfield/runtime.ts` (the drawing, the sampler and `playField`,
  nothing else) bundled into one self-contained script, `lightfield/runtime.gen.js`, made by
  `tools/build-lightfield-runtime.mjs` and checked in. The export loads its text only for a
  document that has a light field (a `?raw` import, lazy). On the page it starts each field
  when its node comes into view (IntersectionObserver) and stops it when it leaves, so a
  deck's slide starts its light when it is shown and every time it is shown again. Under the
  export's reduced motion or a policy that keeps it still (the level is not full; the script
  works it out itself, as a folder and a single file of several pages run each script in a
  function of its own) it draws the still moment once (`a light field keeps to the motion
level`, `export/html/runtime.test.ts`: a page, a single file of several pages and a folder, run
  as exported). The website folder carries it in `js/site.js` with the page's other scripts. No third-party code: the
  runtime is our drawing, about 19 KB gzipped (44 KB minified); the app's font loader is
  left out of it (the export's fonts are its own `@font-face` rules).
- **Cost.** Templates keep a field light for live drawing: strands `count × points` at most
  about 9 000 a field and dust at most about 3 000 specks (AUTHORING.md, 3D moments in
  decks); the validator's caps are the video's (video.md 14, Safety).

Acceptance (`packages/artboard/src/lightfield/play.test.ts`): `a light field plays from its
clock's start at the canvas's size, capped at 1280 px`, `the picture under the canvas is
hidden from the first frame`, `reduced motion draws the still moment once`, `a slow
drawing lowers the resolution`, `stop ends the loop`; (`lightfield/live.test.ts`) `a light
field is live in the show and in the page preview, and its picture on the editing canvas`;
(`components/panels/animate/canvasPreview.test.ts`) `the page preview plays the light fields
on the canvas until their keys have played`; (`export/html/lightfield.test.ts`) `an exported
page with a light field carries its field and the runtime; one without carries neither`,
`a light field's data in the export is sanitized and escaped`, `the runtime starts a field
when it comes into view and draws the still under reduced motion`;
(`tools/tests/lightfield-runtime.test.mjs`) `the runtime is built from the current sources`;
E2E (`e2e/web/slides-lightfield.spec.ts`, Chromium): `a light field
animates in Present and in the exported website`; editing (`lightfield/presets.test.ts`)
`every preset is a safe field within the cost caps and draws at its still moment`, `a preset
keeps the seed, brightness, speed and the two colours`, `colours are read from the first layer
and written to every layer`, `Dust on a pale ground is inked and its colours darkened to 3:1,
on a dark ground and for the other presets nothing changes`; (`lightfield/LightFieldControls.test.ts`)
`a preset, a colour,
speed and brightness are each one undo step`, `the button of the field's preset is pressed`,
`Dust on a light page is inked and darker, and one on a dark page is as before`;
(`store/lightfield-stack.test.ts`) `a new, pasted or duplicated light field goes to the bottom
of the page and other elements to the top`; (`components/canvas/hits.test.ts`) `a light field
marked as a ground takes no canvas hits and one without deco does`; (`components/panels/elements-insert.test.ts`)
`Insert light field adds a page-sized light field at the bottom, selected, in one undo step`;
(`packages/templates/src/lightfield-names.test.ts`) `no template light field carries a
hard-coded name`; E2E (`e2e/web/slides-lightfield-edit.spec.ts`, Chromium): `a light field's
preset, colour, speed and brightness edit and undo, and Insert light field adds one at the
bottom`.
