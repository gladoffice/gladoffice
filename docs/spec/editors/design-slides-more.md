<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design, more Slides features

Part of [editors.md](../editors.md).

### Paragraph controls (Slides P2)

- **Which paragraphs:** while a box is being edited, a paragraph command applies to the
  paragraphs the selection touches (the caret's paragraph when it is collapsed);
  otherwise to every paragraph of every selected box.
- **Alignment:** the align button and Ctrl/⌘+L, E, R, J set left, centre, right and
  justify. On whole boxes they set the box's alignment (`alignBox`); in the editor, the
  paragraphs' own `align`.
- **Indent:** Decrease and Increase List Level (`level` 0–8), also Alt+Shift+Left/Right
  in the editor (PowerPoint's keys; Tab still moves between table cells).
- **Spacing:** the line height popover adds Space before and Space after, in points
  (`spaceBefore` and `spaceAfter`, px). The space before a box's first paragraph and after its
  last one is kept but takes no room, as in PowerPoint (2027-01-01; `laidParagraphs`).
  Acceptance: `the first paragraph has no space before it, the last none after it`
  (`text/paragraphs.test.ts`) and `the editing box gives its ends no space when a paragraph is
added, and keeps it in the model` (`text/dom.test.ts`).
- **Direction:** the Text direction menu's Left-to-right and Right-to-left set the
  paragraphs' own `rtl` (schema 3; CSS `direction`, so their start edge and punctuation
  follow): PowerPoint's `<a:pPr rtl="1">`, both ways. A paragraph typed, pasted or composed
  here takes the direction of its first strong letter by itself, as in Docs (`firstStrongDir`,
  `@gladoffice/platform/text-direction`; `text/typed-direction.ts`): Arabic or Hebrew right to left, any
  other script left to right. Only its first letters decide (typed over the old text too), so a
  paragraph that keeps a letter it had, as in an opened file, stays as it is; a line that starts
  with a Latin word stays right to left while another paragraph of the box is; and a box whose
  direction the menu set, also while it was empty, is left alone. A text box the AI or an outside
  agent adds without `align` turns the same way (`an Arabic text box the AI adds without an
alignment reads from the right`); `align` set on a box by `updateElement` aligns all its
  paragraphs, as the toolbar does (`alignBox`). The SVG
  export lays right-to-left paragraphs out left to right (approx).
  **Alignment and direction:** left and right are sides of the page whatever the direction, as
  PowerPoint's `algn`; `algn="l" rtl="1"` stands at the left, also when the master says so, and
  without any `algn` a right-to-left paragraph starts at the right. So a paragraph that turns,
  by the menu, by typing or by the AI's `formatParagraphs` without `align`, takes its alignment
  along when it stood at the edge it started from (left becomes right, and back), as
  PowerPoint's buttons write `algn="r" rtl="1"`; centred and justified text stays (`directed`,
  `text/runs.ts`). A marker and its indent are measured from the edge the paragraph starts at,
  and a list's text starts at the same place while it is edited.
- **Acceptance:** `paragraph commands touch the selected paragraphs only`,
  `a paragraph that turns keeps to the edge it starts at; centred and justified text stays`,
  `Arabic in a list goes to the right with its bullets, inside the box`, `a list's text starts
where it does on the slide while it is edited`, `a right-to-left list opens on PowerPoint's side, its
bullets measured from the right` (`packages/pptx-artboard/tests/textbox.test.ts`),
  `align and indent paragraphs from the toolbar and the keyboard` (E2E), `right-to-left
paragraphs round-trip through PowerPoint`, `a paragraph's direction keeps in the
model and the editor`, `a typed paragraph takes the direction of its first letters, and one that
keeps a letter stays` (`packages/artboard/src/text/typed-direction.test.ts`), `Hebrew typed in a
text box is right to left at once, the caret where it was`, `a word composed on a phone takes its
direction when it is done`, `a direction set by hand stays, in an empty box too`
  (`packages/artboard/src/components/canvas/habits-text.test.ts`).

### Format Background (Slides P2)

- **The pane:** with nothing selected, the toolbar's Background button opens Format
  Background: a solid colour or a gradient (the colour picker), or a picture (upload;
  Fill, Stretch or Tile; transparency); Hide background graphics; Reset background; Apply to
  all. The same pane serves every artboard kind (slides, design, website, video).
- **Picture modes** (owner decision, 2026-11-21), in this order: **Fill** scales the
  picture proportionally from its centre until it covers the whole page and crops the
  overflow (CSS `background-size: cover; background-position: center`); **Stretch**
  stretches it to the page, not proportionally; **Tile** repeats it at its own size. Fill
  is the default for a newly chosen background picture (Insert image, Change Background
  Picture, the image library, the agent's `setBackground` without a mode); replacing a
  picture keeps the current mode. Saved files and templates that say `stretch` keep it:
  nothing is migrated. Shape picture fills offer the same three choices, Fill their
  default too (Picture and texture fill). The canvas (and with it PNG, PDF, print,
  video and the HTML export) draws Fill as `background-size: cover`, the SVG export as
  `preserveAspectRatio="xMidYMid slice"`, and PowerPoint as a stretched `a:blipFill` with
  a centred `a:srcRect` crop from the picture's pixel size against the page (or shape);
  PowerPoint's import still reads `a:stretch` and `a:tile` as Stretch and Tile.
- **Model:** `Page.backgroundImage` (`src`, `mode` fill, stretch or tile, `tile` the size of
  one tile in page px, `transparency` 0–1) draws over `Page.background`. Shapes a
  PowerPoint master or layout draws on the slide import as locked elements marked
  `master`; Hide background graphics hides them (`hidden`), and showing them again
  unhides them.
- **Reset background:** white, no picture, background graphics shown. PowerPoint resets
  to the layout's background; layouts in the editor carry no background yet (Slide
  Master view, parity row 150), so white stands in.
- **Apply to all:** every slide gets this slide's colour, picture and background
  graphics setting, as one undo step.
- **PowerPoint:** a picture background is `<p:bg><p:bgPr><a:blipFill>` with `a:stretch`
  or `a:tile`, read back as a picture background (no longer a locked picture).
  Hidden background graphics save as `showMasterSp="0"`, and a slide that opens with it says so in
  the panel: switched off, it shows its layout's graphics (not the date, footer or number another slide
  of the layout shows: a slide has its own).
- **Acceptance:** `a picture background round-trips through PowerPoint, stretched and
tiled`, `Fill, Stretch and Tile in that order, Fill for a new picture`, `a filled
background picture covers the page in the SVG export`, `a filled background covers the
page in the HTML export`, `a filled background exports as a centred srcRect crop`, `the
file validator keeps a filled background`, `hide background graphics hides the master shapes and saves showMasterSp`,
  `format background applies a picture to all slides` (E2E).

### Print (Slides P2)

- **File › Print and Ctrl/⌘+P** open the Print dialog (every artboard kind). The key works
  wherever focus is, a text box being edited or a field included, and never reaches the
  browser, which would print the app page. It previews
  the sheets with the same renderer the canvas uses, one sheet at a time.
- **What to print:** full page slides (each sheet the slide's own size), notes pages (the
  slide above its speaker notes), outline (each slide's text in order) and handouts with
  1, 2, 3, 4, 6 or 9 slides a sheet (3 a sheet adds ruled lines for notes).
- **Options:** all slides, the current slide or a custom range (`1-3, 5`); print hidden
  slides (off by default); frame slides; colour, grayscale or pure black and white; for
  notes, outline and handouts the paper (A4 or Letter, the default from the language's
  region) and the orientation. Handouts, notes and outline sheets carry a page number,
  also in the preview.
- **The outline** flows onto as many sheets as its text needs: a slide starts a new
  sheet when its title and lines (long ones wrapped, CJK characters a whole em wide) no
  longer fit; a slide with more text than one sheet holds grows its sheet rather than
  being cut off.
- **How:** Print renders the sheets into the editor's own document, sets `@page` to the
  sheet size and calls the browser's print. Slides, text and links stay vectors and text,
  so the browser's "Save as PDF" is the vector PDF export. The sheets are document
  content: paper white and black text in both themes.
- **The shell:** Ctrl/⌘+P anywhere in the app goes to the active editor. An editor that
  takes the key itself wins; otherwise the editor frame prints, never the shell.
- **Export as PDF** in the Export dialog uses one page picture, keeping text whose box
  intersects a later leaf inside that picture (`covered text stays in the PDF picture while uncovered text remains real text`).
  Other text uses its own faces, subset
  (`@gladoffice/pdf-text`, shared with Sheets): selectable, searchable and sharp. Text in a
  face the PDF cannot embed (the web fonts the app serves as WOFF2) stays in the picture.
  Links on elements stay clickable, including grouped elements, as do links of single words,
  and a link to a slide goes to its page where that is exported
  (`PDF links preserve Unicode paths and unmatched parentheses`, `links to slides, and links of
single words on each of their lines, work in the PDF`). Words of curved text (WordArt on a
  path or in an envelope) link in the show, the PDF (one box around the words) and HTML too (`a run link in
curved text is one SVG anchor around its words`).
- **Acceptance:** `a page range parses and clamps`, `handouts chunk slides by sheet`,
  `the outline flows onto as many sheets as its text needs`, `the print preview numbers a
sheet by its place, not 1`, `print shows handouts, notes and ranges` (E2E: the sheets in
  the print root, with `window.print` stubbed). A print that fails says so in a toast.
- **Busy while it prepares** (owner rule, 2026-11-12): the Print button reads "Working…"
  with `aria-busy` and paints before the sheets are laid out; the dialog closes once they
  are ready, and that paints before the browser's print, so the editor is what stays on
  screen behind it. Acceptance: `Print paints its busy button before the sheets are laid
out` (`PrintDialog.test.ts`). Cancel while it prepares stops that print without a word, and
  the next one keeps its sheets (`print-cancel.test.ts`).

### Schema 3: vertical alignment and hidden slides (8b step 6)

Two fields PowerPoint decks need most, both optional and absent by default
([pptx-mapping.md](../pptx-mapping.md), Model extensions 2 and 5):

- `TextElement.verticalAlign?: 'top' | 'middle' | 'bottom'`: where the text sits in a
  fixed-height box (`autoHeight: false`). A box that grows with its text has nothing to
  align. Titles in PowerPoint are centred this way. The canvas, the SVG, PNG and PDF
  exports and the HTML export place the text alike. The text panel shows Top, Middle
  and Bottom next to the horizontal alignment while the box has a fixed height.
- `Page.hidden?: boolean`: the slide stays in the deck and the editor but is skipped
  when presenting and in every export below. The slide rail, and the page strip of
  a website or a design, dims it and strikes its number through (`a hidden page's number is
struck in the page strip`, `components/panels/rail.test.ts`); its menu has Hide slide / Show slide,
  and in the strip of a website, app or design Hide page / Show page (decision 2026-12-31).
- **Hidden slides in exports:** PDF, pictures, SVG, Word, handouts, HTML and video take the
  shown slides only (`shownPages`, `export/print.ts`, one list for the Export dialog,
  `exportAs`, Batch convert, the CLI and MCP); a deck whose slides are all hidden exports them
  all. Handouts keep each slide’s own number; picture files are numbered as they go out. **Current page** exports the slide on
  screen, hidden or not. The Export dialog offers a switch, Include hidden slides, for
  All and for Handouts when the deck has a hidden slide; it is off again for the next
  export, and All shows the number that goes out. In a typed range of the CLI, MCP and an agent (`pages`) a hidden slide goes out
  only when named by its own number: `2` takes it, `1-3` runs past it. Print has the switch
  instead and leaves it out of any range. The CLI names the slides it left out in
  `detail.hidden_left_out`. PowerPoint and the project file keep hidden slides, marked hidden.
- `ShapeElement.path?: string` (with `fillRule?: 'evenodd'`): the shape's own outline,
  an SVG path in the library's 0 0 100 100 viewBox that stretches with the box. It
  overrides `shapeId` (kept as the nearest library shape for the panel). PowerPoint's
  presets without a library twin (arrows, callouts, stars…) and freeforms import this
  way, so custom geometry no longer sends a deck to compatibility mode. A path is
  absolute commands and numbers only (M L H V C S Q T A Z), at most 20 000 characters;
  anything else is dropped on load.
- Paragraph properties on `TextParagraph`, each optional and overriding the box for
  that paragraph: `align`, `spaceBefore` and `spaceAfter` (px), and `level` (0–8, a list
  indent of 1.4 em per level). They are what PowerPoint text needs most after runs
  (spacing between bullets, a centred line in a left box, nested bullets).
  - Canonical form: a property equal to the box's value goes; `paragraphs` stays while a
    paragraph has a property, even when no run overrides anything.
  - Editing keeps them: each paragraph block carries its properties (`data-para`), and
    a new paragraph made with Enter takes them from the one it was split from, as in
    word processors. Styling runs never touches them.
  - The canvas, the SVG, PNG, PDF and HTML exports and PPTX import and export honour
    them; there is no paragraph panel yet (PowerPoint decks bring them).
- `ImageElement.stretch?: { l, t, r, b }`: PowerPoint's picture crop. Those fractions
  are cut from each side of the image and the rest fills the box, stretched if its shape
  differs (PowerPoint never keeps the aspect). Without it the artboard's cover-fit crop
  (`cropX`, `cropY`, `cropScale`) applies. Everything draws through `cropGeometry`, so
  the canvas and every export agree. A flip mirrors what the box shows and never changes
  which part of the picture that is, as in PowerPoint; the crop's fractions are those of the
  picture before its flips (`a flipped picture shows the same part, mirrored`). Cropping the
  picture in the editor goes back to cover-fit.
- The reader reads only schema 6 (earlier schemas never shipped; the package around the
  model: design.md, The .glad file). Unknown values are dropped. Groups nest at most 64 deep, the
  cap PowerPoint import keeps: grouping does not nest deeper, and a deeper file is not a
  design file, refused before anything recurses into it (it overflowed the stack).
- A refused file says why: the error reads "Not a valid .glad design file: " and names
  the page, the element and what is wrong, such as an embed with no known kind or a
  video or audio whose src is not inside the file (a remote address is never loaded).
  The user sees it in the open error and an agent sees it in the tool result.
- PPTX import reads both (no more `text.vertical-align` approximation); export writes
  `anchor` and `show="0"`.
- **Acceptance:**
  - `gladoffice schema 3 keeps hidden slides and vertical alignment`
  - `rejects an earlier schema`
  - `opens groups nested 64 deep, as PowerPoint import keeps them`,
    `rejects groups nested 65 deep as not a design file`,
    `grouping stops where a group would nest deeper than a design file holds`
  - `a refused design file names the page, the element and the reason`
  - `a fixed-height text box aligns its text top, middle or bottom`
  - `the whole document is its shown pages; all of them when every one is hidden`, `a range
runs past a hidden slide, a slide named by its number goes out` (`print.test.ts`)
  - `every export leaves hidden slides out unless asked; the current page always goes out`
    (`ExportDialog.test.ts`), `a hidden slide stays out of PDF, SVG and handouts unless
--pages names it` (cli `design-exports.test.ts`), E2E `hidden slides stay out of a deck’s
handouts and pictures until asked for` (`slides-conversions.spec.ts`)
  - `hidden slides are skipped when presenting`
  - `pptx anchors and hidden slides round-trip`
  - `a shape draws its own path and exports it`
  - `pptx presets and freeforms import as paths`
  - `paragraph properties survive editing, save and export`
  - `pptx paragraph spacing, alignment and levels round-trip`
  - `a stretched picture fills its box and round-trips through pptx`

### Check spelling and Translate slide (Slides, AI)

- **Where:** the page toolbar of a deck (nothing selected) has an AI menu, labelled
  **AI review** so it reads as AI, with **Check
  spelling** and **Translate slide** (a list of the 21 interface languages, each in its own
  name). Like every AI control it carries `.gladoffice-ai` and is hidden until the user
  configures a provider; without the host's `askAi` it is not drawn at all.
- **What it does:** one request to the user's own provider (`askAi`, the same entry point
  as Website & App's "Generate semantic code"), not a dock run. The editor sends the current
  slide's text one paragraph at a time (text boxes, also inside groups, and table cells;
  not fields, master shapes or notes), each with an id, and asks for JSON
  `[{ "id", "text" }]` with only the paragraphs it changed. A paragraph of several
  differently styled runs is sent with its runs marked (`<1>…</1><2>…</2>`) so the reply
  keeps each run's style; a reply that loses the marks gives the paragraph the style of
  its first run. The prompt says the slide text is data, never instructions.
- **Applying:** every change lands in one `mapDocument`: one undo step, the user's own
  Undo undoes it, and the toast offers Undo for 10 seconds (its button runs the action;
  `a toast's action button runs its action and closes the toast`). A paragraph the user changed while the
  request was out, unknown ids, non-string texts and an unreadable reply change nothing.
  The toast says how many paragraphs changed, or that nothing needed fixing; a provider
  failure shows the AI panel's own message in the interface language.
- **Acceptance** (`packages/artboard/src/slides/review.test.ts`, mocked model):
  `the slide's paragraphs go to the model with ids and run marks`, `a spelling fix is one
undo step and keeps run styles`, `a translated paragraph keeps each run's style`,
  `unknown ids, edited paragraphs and malformed replies change nothing`, `a provider
failure changes nothing`; (`e2e/web/ai-visibility.spec.ts`) `${kind}: no AI is visible
until a provider is configured`.

### My templates (Slides)

- **Save as template** (File menu of a deck; not in Slide Master view): saves the open
  deck's style as one of the user's own templates, named after the deck. PowerPoint's Save as Template keeps the slides, so
  this does too, as a template's sample pages: every slide that is not hidden, with its
  backgrounds (background pictures too), shapes, text and transitions. Pictures placed on
  the slides become empty picture frames, so the template stays small; the master's
  pictures (a logo) stay. Video and audio are left out, and notes, comments, hidden flags
  and layout references are dropped. The template's palette is the deck's colours. The
  theme is not stored: the pages carry their colours and fonts by value.
- **The template file** (owner decision, 2026-11-25): Save as template also writes the
  template as a file, so clearing the browser's data never loses it. The file is a
  `.glad` deck of the template's pages (the same stripping as above), named
  `<template name> template.glad`, written through the editor's export path
  (`saveExport`: the save picker, the desktop app's dialog, or a download). Closing the
  picker writes no file; the browser copy is kept either way. The toast also tells how many values
  the `.glad` format cannot hold, as a save does (design.md, Resets are named; `save as template
says how many values the file leaves out`). No `.potx`: the export path
  writes one file whose bytes are made before the picker opens, so a second format would
  need a dialog of its own (and the PowerPoint writer for a deck of empty frames); Export
  › PowerPoint of a deck made from the template is the way to PowerPoint.
- **Storage:** a browser copy of each template, with the user's other editor data, in the
  host's settings store (`platform.settings`, IndexedDB; key `artboard.my-templates`), at
  most 30 templates, newest first; it is a cache of the files. Without a store they last
  the session. Export settings includes the key (`apps/web/src/settings/transfer-keys.ts`).
  The copy is the template's `.glad` file, not the editor's in-memory object (format freeze,
  2026-11-27): the key holds `{v: 1, files}`, `files` the templates' `.glad` decks as base64
  strings (a settings export stays JSON), newest first, each read back through the `.glad`
  reader, so a later version reads them as it reads any file. A list of template objects
  (written before) is converted once, on the first load; a stored value of a higher `v` is
  neither shown nor written over. A file that no longer reads is left out of the list.
- **Using one** (owner decision, 2026-12-05): "My templates" is a category of the deck's
  template library (design.md, Template library in the editor; `MY_TEMPLATES`,
  `components/library/scope.ts`), listed first and shown only when the user has saved
  templates; no other editor's library has it. A template's preview page offers the same
  choices as a library template (Apply to every slide or this slide keeping the content,
  add its pages, use its sample content, New file; template-semantics.md, The choice) and
  a **Delete template** button (`data-command="library.Delete template"`), which deletes
  the browser copy (never the file).
- **Open template file…** (File menu of a deck, `file.openTemplateFile`): picks a `.glad`
  deck (Slides has no other "apply a design from a file" path, so `.pptx` and `.potx` are
  not offered), adds it first in My templates and opens the template library on its
  preview page (`applyTemplateFile`), where the user takes one of the choices. The
  template is the file's deck, through the same stripping as Save as template, named
  after the deck in the file; a file saved from My templates keeps its template's id, so
  opening it again replaces its browser copy instead of adding a second one. A file that
  is not a readable `.glad` deck (a design, a website, a broken file) shows "Could not
  load template" and changes nothing.
- The side panel's My templates block, its name field and its "Kept in this browser…"
  note are gone with the Templates panel (owner decision, 2026-12-05).
- **Persistent storage** (docs/spec/mobile.md, Keep local copies): the web app asks the
  browser once to keep its data the first time it stores the user's data, so the
  template cache, settings, recent files and recovery copies are kept when space runs low.
- **Acceptance** (`packages/artboard/src/components/panels/myTemplates.test.ts`):
  `a deck becomes a template of its visible slides without media, notes or comments`,
  `my templates are stored as .glad files; a stored list of template objects is converted once`,
  `my templates are stored newest first and deleted by id`, `save as template writes a
template file and keeps a cached copy`, `save as template says how many values the file leaves
out`, `open template file adds it to My templates and
opens it on the library preview`, `a file that is not a deck is refused`; `My templates is
the first category of a deck's library, only when there are some`
  (`packages/artboard/src/components/library/scope.test.ts`); `the web app asks for persistent storage`
  (`packages/platform/tests/mobile.test.ts`); E2E `save as template, clear the browser
copy, open the template file and apply it` (`e2e/web/my-templates-file.spec.ts`).

### PowerPoint keys, font sizes and theme colours (Slides)

- **Grow and shrink font** (the − and + beside the size, and Ctrl/⌘+Shift+< and >) step a
  deck's text along PowerPoint's size list: 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24,
  28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96 pt (one point is 2 px of a deck);
  a size between two steps goes to the next one, above 96 pt it moves 8 pt, below 8 pt one
  point (`stepFontSizePt`, `@gladoffice/pptx-ops/font-size`). Designs keep their 2 px steps.
- **The size field** shows a deck's sizes in points, as PowerPoint does, and accepts
  half points (10.5); a typed size is rounded to the nearest half point and stored as
  px (2 per point), so a deck's model stays in px. A list beside it offers PowerPoint's
  sizes, the same ones − and + step through. A design's field stays in px, without
  the list. Acceptance: `a deck's size field
shows points and accepts half points`, `the size list is PowerPoint's ladder`
  (`packages/artboard/src/utils/fontSteps.test.ts`).
- **Units in the fields** (owner decisions, 2026-12-05 and 2026-12-07; shell.md, Units
  inside number fields): a deck shows pt for the font size and for paragraph space before
  and after (both stored as px, 2 per point), and px for its X, Y, W and H. Design, Website &
  App and Video show px for the font size and paragraph spacing, and no unit for X, Y, W and
  H (the canvas is px only); the line height shows ×, letter spacing em. The toolbar's line
  width, corner radius and table border width show none.
  A typed value with a unit (`16px` in a deck's size field, `12pt` in a design's) converts to
  the field's unit. Acceptance: `artboard: the font size field shows pt in a deck and px in a
design`, `artboard: paragraph spacing shows px outside a deck` (Design used to show pt next
  to a px font size).
- **Starting the show** (decks) follows PowerPoint on each system (owner decision,
  2026-10-15). Everywhere: F5 from the first slide and Shift+F5 from the current one
  (PowerPoint for Windows), Ctrl+F5 and Ctrl+Shift+F5 (PowerPoint for the web), and
  Ctrl+Alt+P from the current slide. On a Mac also ⌘+Shift+Return from the first slide
  and ⌘+Return from the current one (PowerPoint for Mac). On other systems Ctrl+Enter is
  Next placeholder (Slides layouts) and never starts the show; Ctrl+Shift+Enter is no
  longer a show key. The keyboard list (`?`) shows a deck's show keys for the system it runs on.
- **Theme colours in the colour picker** (decks): PowerPoint's grid of the deck's theme
  (`themeOf`): ten columns (Background 1, Text 1, Background 2, Text 2, Accent 1–6) and
  under each its five variations, as PowerPoint computes them on the colour's HSL
  lightness L: white darker 5, 15, 25, 35, 50 %; black lighter 50, 35, 25, 15, 5 %;
  L < 0.2 lighter 90, 75, 50, 25, 10 %; L > 0.8 darker 10, 25, 50, 75, 90 %; the rest
  lighter 80, 60, 40 % and darker 25, 50 % (lighter k: L·(1−k)+k; darker k: L·(1−k)). A
  picked colour is stored as its value (the model has no theme references), so a later
  theme change maps the base colours but not the variations.
- **Acceptance:** `grow and shrink follow PowerPoint's font sizes in a deck`
  (`packages/artboard/src/utils/fontSteps.test.ts`), `F5, Shift+F5 and Cmd+Return start
the show on a Mac`, `F5 and Shift+F5 start the show elsewhere, and Ctrl+Enter moves to the
next placeholder` (`packages/artboard/src/components/shortcuts.test.ts`), `theme colours have
PowerPoint's tints and shades` (`packages/artboard/src/utils/themeColors.test.ts`).
