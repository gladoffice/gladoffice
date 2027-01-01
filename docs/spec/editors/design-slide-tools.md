<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design, slide features and slide shows

Part of [editors.md](../editors.md).

### Header and Footer (Slides P3)

- **Insert › Header & Footer** (the Text panel): Date and time, updating automatically
  (today, in the Region's format) or fixed (text as typed); Slide number; Footer (text);
  Don't show on title slide. **Apply** sets the current slide, **Apply to All** every
  slide; a box switched off is removed. A slide whose settings already match keeps
  its original boxes, formatting and fields. Each opening starts with Don't show on
  title slide off (`untouched slide settings`).
- **Model:** the three boxes are text elements with `footer` (date, text, number) at
  PowerPoint's bottom row (date left, footer centre, number right). An updating date is
  `field: 'date'` (schema 3), drawn as today's date wherever the slide shows.
- Duplicate and Alt-drag make ordinary boxes. Paste keeps a footer mark only if
  that kind of box is missing on the destination slide. Copying a whole slide
  keeps its footer boxes (`changing the footer leaves a duplicate alone`,
  `changing the footer leaves a pasted copy alone`, `changing the footer updates
a cut box pasted on the same page`, `changing the footer updates a cut box
pasted on another page`, `changing the footer updates a duplicated page`,
  `changing the footer updates a page pasted into another document`).
- **PowerPoint:** an updating date writes `<a:fld type="datetime1">`; datetime fields
  import as `field: 'date'`. A box opened with another format (`datetime2` to
  `datetime13`: a long date, a time) keeps it in `fieldType` and writes it back, so a
  saved time field stays a time (found by the corpus sweep).
- **Colour:** PowerPoint's grey (`#7f7f7f`); where the box lies on one plain dark
  colour (the slide's background, or a shape over it; no gradient, no picture), the theme's text colour that shows on it, with 30 % of
  the background mixed in (`header and footer boxes are
readable on a dark slide, grey on a light one`). Insert › Slide number takes the same.
- **The title slide** is one on a title layout (a subtitle placeholder, or named Title Slide), or
  a template's page whose role is `title`, which the export writes on the layout "Title Slide". One on
  the layout Section Header is none, whatever it has (`a template's section slide with a subtitle keeps
its footer once the deck has masters`).
- **Acceptance:** `header and footer boxes go on every slide but the title`, `a template's title
slide has no footer boxes when they are not on the title slide, before a save and after`, `a date field
round-trips through PowerPoint`, `a date field keeps its PowerPoint format when its box is
saved`.

### Slide timings (Slides P3)

- **Model:** `Page.advanceAfter` (ms): PowerPoint's Advance Slide › After. The Animate
  panel's transition section sets it (empty: on click only).
- **The show:** a slide with a time moves on by itself once its own animations have
  played and the time has passed (to its next click build, else the next slide); a click
  or a key still moves on at once. As in PowerPoint, the time counts from when the slide
  appears, so animations longer than the time only make it wait for them; after a click
  build the slide waits its whole time again.
- **Rehearse Timings:** the Animate panel starts a show with a timer in the corner; each
  slide's time is how long it stayed; at the end "Keep the new slide timings?" saves
  them on every slide shown (one undo step). The show ends the same way, asking once,
  whether it is left with the page's Esc, the end of the show or the browser's own Esc
  out of full screen. Alt+F5 does nothing while rehearsing: a hand-off to presenter view
  would end the rehearsal and open that question over the audience's show (test: Alt+F5
  while rehearsing keeps the rehearsal and asks nothing over the show).
- **PowerPoint:** `<p:transition advTm>` imports and exports as `advanceAfter`.
- **Acceptance:** `slide timings round-trip through PowerPoint`, `a timed slide advances
on its own`, `leaving a rehearsal with the browser's Esc asks about the timings and ends
it`, `leaving with Esc in the page asks about the timings once`.

### Motion paths (Slides P3)

- **Effect `path`** with `ElementAnimation.path`: SVG path data (M, L, C, Z) in page px,
  from the element's own position. The Animate panel's Motion Paths gallery has
  PowerPoint's Lines (right, down, diagonal), Circle and Zigzag.
- **Playing:** the element travels along the path (the browser's own path sampling)
  and stays where the path ends, as in PowerPoint; going back to the slide shows it at
  the end.
- **A path of several pieces** (a map route broken at the map's edge) jumps from one
  piece's end to the next one's start: both are keyframes at the same offset, a cut that
  Web Animations and the sampler (player, HTML export, video) play with no frame between,
  and an `orient` heading is each piece's own on its side of the cut (`pathFrames`,
  animation/effects/path.ts; Route draw's follower rides the same frames). PowerPoint keeps
  the path's move (`M`) between the pieces. An easing CSS cannot write (a spring, elastic)
  plays as keyframes sampled 60 times a second; each cut the eased run passes between two
  samples is kept there as its own pair of keyframes, so it stays a cut, never a slide.
- **PowerPoint:** `motionPath` effects (`<p:animMotion path>`, fractions of the slide)
  import and export as paths, so they no longer send a deck to compatibility mode.
- **Acceptance:** `a motion path plays along its path and stays at its end`,
  `motion paths round-trip through PowerPoint`, `a path of two pieces jumps between them
with no frame between`, `a path of two pieces eased as CSS cannot still jumps between them`
  (`animation/effects/keyframes-extras.test.ts`).

### By Paragraph builds (Slides P3)

- **Model:** `ElementAnimation.byParagraph` on a text box's effect: PowerPoint's Effect
  Options › Sequence › By Paragraph (first-level paragraphs; levels are not grouped).
- **Animate panel:** Sequence (As one object, By paragraph) for an effect of a text box
  with more than one paragraph (not media commands or motion paths).
- **Playing:** each non-empty paragraph plays the effect in turn. On click: the first
  paragraph with the effect's click, every other one on a click of its own after that
  click's group. With the page: one after the other, after the page's other effects.
  The text renders one block per paragraph (`data-para-index`) so the show and the
  exported HTML can play each.
- **PowerPoint:** written as one effect per paragraph (`pgRg`, `bldP build="p"`);
  paragraph builds import as one `byParagraph` effect and no longer send a deck to
  compatibility mode.
- **Acceptance:** `a by-paragraph build plays paragraph by paragraph`, `paragraph builds
round-trip through PowerPoint`.

### Effects started by a click on an object (Slides)

PowerPoint's Trigger › On Click of (2026-12-24): a quiz's answer that shows when its question is
clicked, in any order, while the other clicks go on through the slide.

- **Model:** `ElementAnimation.clickOn`, the id of an element of the same page, on an effect with
  trigger `click`. With another trigger it means nothing. An element that is deleted, hidden or not
  on the page leaves a plain click step, so the effect can still be played; an ungrouped one hands
  it to its largest visible child, the upper of two as large (a button's label may cover it), and
  effects that play with it to its first.
- **Playing** (Present and both windows of presenter view): each such element has click groups of
  its own, by `order` as the slide's are (`Timeline.triggers`). A click on it plays its next
  group, and after the last its first again; it turns no page and uses up no click of the slide.
  Its link, if it has one, wins. What such an effect brings in is hidden until then, and the next
  key never waits for it. A click while the element still leaves shows it again, for good. A
  motion path starts where the paths played so far left the element, in whatever order the
  clicks came. Coming back to a slide shows its own clicks played and these not. In
  presenter view a click in either window plays in both, as a link does (presentation.md, Links).
- **Elsewhere** (the HTML, video, Remotion and HyperFrames exports, thumbnails) nothing can be
  clicked for it, so these effects are left out: what they would bring in is visible.
- **Animations pane:** the page's list names the element after the effect (`On click of
{name}`), after the slide's own steps; a step moves among those of the same element. The
  selection's pane says the same under Starts, and choosing another start drops the element. A new
  one is not made there: a .pptx brings it, or the op below.
- **AI, CLI and MCP:** `clickOn` of `addAnimation` and `setAnimation` (decks only; `null` makes it
  a plain click step); `design read` lists it. The ops on a .pptx (`slides apply`) keep such
  sequences and do not write them.
- **Acceptance:** `a click on its element plays the effect, and the slide's clicks do not wait for
it`, `effects started by a click on an element stay out of every other timeline`
  `a click while the answer still fades out shows it again for good`, `each object's motion path
starts where the shape stands` (`animation/triggers.test.ts`); `effects a click on the group
started start by a click on its largest child, the upper of two` (`utils/ungroup.test.ts`); in a browser,
  `e2e/web/slides-triggers.spec.ts`; `a click on an object plays its effects in turn and turns no
page` (`PresentMode.test.ts`); `a click on an object plays its effect in both windows`
  (`PresenterView.controls.test.ts`); `an effect started by a click on an object is listed with
its name and keeps it until another start is chosen` (`AnimatePanel.test.ts`); `addAnimation and
setAnimation start an effect by a click on another element` (`agent/surface-ops.test.ts`).
  PowerPoint: pptx-mapping.md, Triggers.

### Remove Background (Slides P3)

- **One dialog for every editor** (owner decision, 2026-11-02): `@gladoffice/cutout`
  (`packages/cutout`). An editor calls `openRemoveBackground({ src, lang, signal })` with
  the picture (a URL or its bytes) and a getter for the UI language; it resolves with
  `{ dataUrl, pixels }` (a transparent PNG and its `ImageData`) on Apply and `null` on
  Cancel, Escape, a click outside or the editor's abort. The editor applies the result
  through its own undoable change. The dialog, its strings (21 languages, its own
  dictionaries) and both methods load on first use. The artboard editors, Docs, PDF
  and Sheets use this dialog; the former `@gladoffice/ui/cutout` and Docs-only
  `CutoutDialog.svelte` are retired.
- **Opening it:** Picture Tools › Remove Background (the picture toolbar and its menu)
  and the picture's right-click menu in the artboard editors; the Docs Image tab
  and picture right-click menu; the PDF Edit-mode picture toolbar and right-click
  menu; and the Sheets picture right-click menu. Docs replaces the captured picture
  through its existing picture edit transaction; PDF uses its image replacement
  command; Sheets uses its visual journal and undo stack. Cancel changes nothing.
  Sheets saves the replacement PNG in the selected picture's drawing relationship,
  preserving its anchor, crop, transforms and other pictures sharing the source.
- **Code that cannot load** (offline before its first use), here or for Edit image: a toast
  says so and the editor's keys work again (`Remove background or Edit image whose code cannot
load says so and gives the keys back`, `RemoveBackgroundDialog.test.ts`).
- **The dialog:** a segmented choice at the top, **One-click remove** (the default) and
  **By color**; the original picture on the left and the result on a checkerboard on the
  right; Apply and Cancel. Apply replaces the picture with the transparent PNG (one undo
  step); pictures from other sites that the browser will not let us read say so. The
  dialog works on, and Apply saves, the picture at most 2048 px on its longer side (a
  larger one is scaled down, as PowerPoint compresses pictures), so every change
  previews at once. Opening it moves focus into the dialog once; closing returns focus
  to the opener. Its pixels are kept only while the dialog is open; a picture or a
  result that arrives after it closed is dropped, and closing it (Cancel, Apply, or the
  editor closing: the Image editor passes a signal its teardown aborts) stops the
  one-click model's download and run (`closing the dialog stops the one-click model it
started`, `closing the editor closes an open Remove background dialog`).
- **One-click remove** starts by itself when the dialog opens: U²-Net small (`u2netp`,
  fp16 weights, 2.4 MB) finds the subject and everything else becomes transparent. It
  runs in a Web Worker with onnxruntime-web (1.31.1), on WebGPU when the device has a
  hardware adapter, else WebAssembly (also when WebGPU fails); in the desktop app its native
  ONNX Runtime first, with the same fallbacks (native-compute.md, ONNX Runtime, The page's
  side). The model and the runtime
  download on first use from our own origin (architecture.md, Heavy files on use); the
  first time the dialog says "Downloads about 5 MB, once" (7 MB once the worker reports the
  WebGPU runtime, which is bigger) with a progress bar, then "Finding the subject…". Offline after
  that. The desktop app carries the model and the runtime (desktop.md, What the app
  carries): there `isStored()` is true and the dialog names no download and shows no
  download progress, only "Finding the subject…" (`filesInApp`,
  `@gladoffice/heavy-files/in-app`). Acceptance: `in the desktop app the model is built in:
no first-use note and no download progress` (`packages/cutout/tests/dialog.test.ts`), `the
model counts as stored in the desktop app, which carries it, and in a browser only once
cached` (`packages/cutout/tests/client.test.ts`). Processing: the picture is resized to 320 × 320 (area-averaged), divided by its
  largest value and normalised with ImageNet's mean and deviation (rembg's
  preprocessing); the first output is stretched to 0–1, scaled back to the picture with
  bilinear sampling, feathered by a pixel per 640 px of the longer side, snapped below 2 %
  and above 98 %, and multiplies the picture's alpha. A device where it cannot run says
  so and points to By color. A failed download (offline, a host error, a dropped
  connection; `isDownloadError`) says so instead, with Smart Upscale's words ("The model
  could not be downloaded. Check the connection and try again.") and **Try again**, which
  runs One-click remove again (`a failed download says so, and Try again runs one-click
remove again`). `findSubject(pixels, progress, signal)` (`@gladoffice/cutout/subject`)
  takes an optional signal: aborting it rejects as a cancellation and terminates the
  worker when no other request waits (the next request starts a new one).
- **By color:** the colour to remove (the corners' to start with; a click on either
  picture picks another), a tolerance, and Only Where It Touches The Edges (on: a subject
  in the background colour keeps its inside). Pixels just past the tolerance beside
  removed ones fade, so the cut is not jagged.
- **PowerPoint:** the cut-out picture saves as that PNG (PowerPoint's own background
  removal is not written).
- **Acceptance:** (`packages/cutout/tests`) `clears the background from the edges, keeping
the subject and its inside`, `everywhere clears every close pixel`, `resamples by area when
shrinking and bilinearly when growing`, `feeds the model a 320 × 320 planar tensor
normalised as U²-Net expects`, `turns the saliency map into a mask the size of the
picture, clear background and solid subject`, `feathers by a box blur and leaves a flat
mask alone`, `applies the mask to the picture alpha, keeping colours`, `reports the
download, then answers with a mask the size of the picture`, `reports a failure and opens
again on the next request`, `downloads a file in pieces and joins them, counting bytes`,
  `never takes the host fallback page or an error for a file`, `a picture that loads after
the dialog closed is not read`, `one-click remove is the default and starts at once, then
Apply hands back the cut-out`, `By color removes the corner colour without the model, and
Cancel gives nothing`, `says so when one-click remove cannot run`, `an aborted request terminates the worker and rejects as a cancellation`;
  (`packages/artboard`) `applies the cut-out picture as one undoable change`, `a cancelled
dialog changes nothing, and one the editor closes is aborted`;
  (`apps/docs`) `Docs Picture tab removes the background through the shared dialog and undo restores the picture`,
  `Docs picture right-click removes the background through the shared dialog and undo restores the picture`,
  `Docs cancels background removal when its document closes`;
  (`apps/pdf`) `PDF picture toolbar removes the background through the shared dialog and undo restores the picture`,
  `PDF picture right-click removes the background through the shared dialog and undo restores the picture`,
  `PDF picture right-click waits for release before opening the menu`,
  `PDF cancels background removal without changing the picture`,
  `PDF reports an unreadable picture and tells the user to select it again`;
  (`apps/sheets`) `Sheets picture right-click removes the background and undo restores the picture`;
  (`packages/xlsx-gateway`) `a cut-out replaces only its picture source and preserves the drawing on save`;
  (`packages/pptx-artboard`) `a
cut-out picture saves as its transparent PNG`; (E2E, `e2e/web/remove-background.spec.ts`, Chromium) `one-click
remove makes the background transparent and undo restores the picture`, `remove background
by color makes a transparent picture` (`e2e/web/slides-editing.spec.ts`).

### SmartArt (Slides P3)

- **Insert › SmartArt** (the Elements panel): the ten layouts of
  [smartart.md](../smartart.md) (Beta), each a diagram group of shapes with their own text
  boxes in PowerPoint's default look (Office accents, white text and outlines; Venn
  circles half transparent with dark text), every text "Text" to type over; the node panel
  in the context toolbar adds, removes, promotes, demotes and moves nodes and changes the
  layout.
- **PowerPoint:** saved as SmartArt, and as a group of its shapes where a graphic frame cannot
  hold what the group does; a file's own diagrams keep their parts until they are edited
  ([smartart.md](../smartart.md), SmartArt in opened files).
- **Acceptance:** `every layout is a group of shapes with text in its box`, `inserted
SmartArt round-trips through PowerPoint as a group of its shapes and text`.

### Equations (Slides P3)

- **Model:** an equation is a picture with `ImageElement.equation`, its LaTeX. The
  picture is the formula drawn by the browser's MathML (the same LaTeX → OMML → MathML
  path as Docs and Sheets), black on transparent, at twice its size.
- **Insert › Equation** (the Elements panel): the Equation dialog with PowerPoint's
  common formulas, a LaTeX box and a live preview; Insert puts the formula on the slide.
  Edit Equation (the picture toolbar, or a double-click) opens it again; Update redraws
  the picture where it is. LaTeX the parser rejects shows what is wrong and where
  ("“{” at character 9 is never closed.") in the UI language (the parser's messages are
  English; equations.md 4); a formula
  the browser cannot draw says so in a toast and leaves the dialog open.
- **PowerPoint:** an equation saves as its picture named Equation, its LaTeX the
  picture's alternative text, so it comes back as an equation; OMML is not written
  (PowerPoint shows the picture, not an editable equation). PowerPoint's own equations
  show as their stored picture and are listed as `text-layout` (not editable yet); moved,
  resized, turned, animated or restacked, they stay equations in the saved file, and any
  other change leaves the picture, which the save says (pptx-mapping.md, Saving onto the
  original).
- **Acceptance:** `equations round-trip through PowerPoint as pictures with their LaTeX`,
  `the equation dialog inserts and updates a formula`, `a formula the parser rejects says
so in the UI language, not the parser’s`, `an equation that cannot be drawn says so and
keeps the dialog open`.

### Zoom (Slides P3)

- **Model:** a zoom is a picture of its target with a page link and `ImageElement.zoom`
  (`kind` `slide` or `section`, `section` the section's id, `return` to come back). Its
  picture is the target slide, drawn when it is inserted.
- **Insert › Zoom** (the Elements panel, decks): Slide Zoom picks slides and puts a
  linked picture of each on the current slide; Section Zoom does the same for sections
  (their first slide, Return to Zoom on); Summary Zoom adds a slide before the first
  section with a zoom to every section.
- **Playing:** clicking a zoom in the show zooms into its target. A slide zoom then
  goes on from that slide; with Return to Zoom (and always for a section) the show comes
  back to the zoom's slide after the target slide or the section's last shown slide, in Present and in
  presenter view (presentation.md, Links). The HTML export plays a zoom as a plain link.
- A zoom whose picture cannot be drawn says so and keeps the dialog with its choice: `a zoom
that cannot be drawn keeps the dialog and its choice, and says so` and `a zoom drawn after the dialog closed
leaves the one opened since, with its choice` (`ZoomDialog.test.ts`).
- **PowerPoint:** a zoom saves as its picture linked to the slide, named Slide Zoom or
  Section Zoom (Section Zoom returns). PowerPoint's own slide, section and summary zooms
  (`pslz:sldZm`, `psez:sectionZm`, `psuz:summaryZm`) import from their fallback
  pictures as zooms, with their Return to Zoom; untouched, they save as they were.
- **Acceptance:** `zooms round-trip through PowerPoint as linked pictures`, `a PowerPoint
slide zoom imports as a zoom`, `a slide zoom jumps and returns in the show` (E2E).

### Morph (Slides P3)

- **Model:** `TransitionEffect` `morph`, on the slide Morph moves to (Animate panel, Page
  transition).
- **Matching:** an element of the old slide and one of the new are the same object when
  they have the same name, else the same content (text, picture, shape outline), each at
  most once, as PowerPoint's Morph by object.
- **Playing (the show):** matched elements tween their position, size, rotation,
  opacity and colour (a shape's fill, a text's colour) from the old slide's to the new;
  the new slide's other elements fade in, the old slide's others fade out under it. Coming
  back, and outside the show (exported HTML, thumbnails), Morph is a fade.
- **PowerPoint:** `p159:morph` in its AlternateContent, with its duration, imports and
  exports; it no longer sends a deck to compatibility mode.
- **Saved and templates:** a `.glad` file keeps every transition the editor plays,
  Morph included, and a template may use any of them.
- **Acceptance:** `matches elements by name, then by content, each once`, `a morph slide
tweens what the slides share and fades in the rest of the new one`, `morph round-trips
through PowerPoint`, `every page transition, Morph included, survives saving and
reopening`, `a template may use any page transition the editor plays, Morph included`.

### Present button and its menu (Slides)

Owner request, 2026-12-03 (replaces the separate Presenter view button and the menu's From
Beginning and From Current Slide rows).

- **One split button** right of Resize in a deck's top bar: one rounded rectangle with
  Present on the left and a down arrow on the right, joined, a vertical divider between
  them in the border's colour (theme tokens only). Each half is its own button with a
  pointer cursor and its own keyboard focus ring. The arrow is labelled "Slide show
  options" and says it opens a menu (`aria-haspopup`, `aria-expanded`).
- **Present** starts the normal full-screen show from the current slide (owner decision).
  The keys stay as they were (Starting the show, design-slides-more.md): F5 from the first
  slide, Shift+F5 from the current one, Alt+F5 the presenter view.
- **The arrow's menu**, in order: Normal (the same as Present: the current slide, full
  screen); Presenter view (the notes and the next slide in a new window, the slides on
  this page, full screen on its next click, on the other screen when there are two;
  presentation.md,
  Presenter view; left out below 640 px, quality.md); Record… (Record a talk, below); a divider; then, when the deck has custom shows,
  one row per show (Custom slide shows, below); Custom Slide Show…, which opens the Custom
  Shows dialog; and last a divider and "Loop until Esc", a checkable row
  (`menuitemcheckbox`, checked while the deck loops).
- **The menu's keys** (Codex review, 2026-12-04): the popup is a `role="menu"` of
  `menuitem` rows; opened, its first row takes the focus; Down and Up move round the rows
  shown (Up from the menu box itself goes to the last), Home and End go to the first and
  last. Escape and Tab close it and give the focus back to the arrow (Tab then moves on
  from there), as do Loop until Esc and Custom Slide Show…, which leave the editor in
  front. No key pressed in the menu reaches the editor's shortcuts (an arrow would nudge
  the selection, Enter edit its text), nor one pressed on the arrow while the menu is open
  and still loading (`a key pressed while the present menu loads stays out of the editor`,
  `top-bar.test.ts`). Alt+F5 in the show and the menu itself take any
  document the editor reads as a deck (Slide Master view included).
- **Loop until Esc** (owner request, 2026-12-03; PowerPoint's Set Up Slide Show › Loop
  continuously until 'Esc'): a deck setting, `ArtboardDocument.show.loop` (`true` or
  absent), saved in `.glad` and toggled as an undoable edit. Present, the presenter view
  and its audience window honour it: after the last slide (of the custom show, when one
  plays) the show goes on to the first instead of the black end screen, with that slide's
  transition and timings as usual, so a timed show runs until Esc ends it; the presenter
  view's next-slide preview shows the first slide on the last. A show with no other slide
  to go to (one slide, or a custom show whose other slides are hidden) stays on its slide
  until Esc, never on the end screen and never on a slide outside the custom show.
  Rehearse Timings goes round once (each slide timed once), looping or not. Alt+F5 hands a
  custom show on to the presenter view, which keeps its slides and order. Toggled in Slide
  Master view, it is kept when the view closes. A `.glad` value other than `true` is
  dropped on reading. PowerPoint: `p:showPr loop="1"` in presProps.xml, read on import
  and written on export, and on save only when it changed (the same part as Show without
  animation, motion.md 9.27); the part is edited as an XML tree, so an attribute in
  either quote style is read and replaced (never written twice) and a new `p:showPr` goes
  directly in `p:presentationPr`, before `p:clrMru` and `p:extLst`. A relationship to a
  missing part gets the part written where it points (a target relative to `ppt/`, `./`
  included, or absolute), and its content-type Override is matched in either quote style,
  so neither is written twice; a part in Strict OOXML, not well formed or not UTF-8 is left
  as it is, and the save says so: "PowerPoint leaves out: Loop
  until Esc" (or "No animation"; test: a show setting a presProps part cannot take is named in
  the save notice).
  A looping one-slide show waits on its slide without polling its timer, also while paused
  or blanked (`a looping show of one slide timed at 0 s does not poll while blanked`).
  Agents set it with the `setShowSettings` op (agent-editors.md), which takes any
  document the editor reads as a deck (several landscape pages without a kind too).
- A design keeps its plain Present button and a video its Play full screen button; neither
  has the arrow.
- AI parity: the button and menu are chrome; starting a show has no agent op, and none
  changes. Loop until Esc has `setShowSettings`.
- **Acceptance** (`packages/artboard/src/components/toolbar/top-bar.test.ts`): `the
Present split button starts the show from the current slide`, `the present menu lists
Normal, Presenter view and Record, then custom shows`, `Normal presents from the current slide and
Presenter view opens the presenter view`, `a design has no present menu`, `Loop until Esc
is a checkable row that toggles the deck's loop and undoes`, `Loop until Esc toggled in
Slide Master view is kept when the view closes`, `the present menu is a menu the keys move
through, and the editor gets none of them`; (`PresentMode.controls.test.ts`) `a looping
show goes from the last slide to the first`, `a looping show of one slide stays on it until
Esc`, `Rehearse Timings goes round a looping show once`, `Alt+F5 hands a looping custom show
to the presenter view`; (`PresenterView.controls.test.ts`) `a looping presenter view goes
from the last slide to the first`, `a looping presenter view of one shown slide never says
End of slides`; (`utils/pages.test.ts`) `a looping show goes round its shown slides, and
stays when no other is shown`; (`glad-files.test.ts`) `show loop survives a save, and a
malformed one is dropped`; (`pptx-artboard` `motion.test.ts`) `show loop round-trips
through PowerPoint`, `show loop is read and written in either quote style, once`, `show
loop puts p:showPr directly in p:presentationPr, before clrMru and extLst`;
  (`surface-ops.test.ts`) the `setShowSettings` row and `setShowSettings takes a deck without
a kind and refuses a design`.

### Record a talk (Slides, Beta)

A deck can be presented once and kept as a talk: the voice and what the show did, never a
capture of the screen. The presenter's camera picture can be recorded with it. The talk is made into a video of its slides on demand
(`talkVideo`), so the MP4 is drawn by the video export frame by frame, and changing the talk is
the Video editor's work: no second timeline, no talk editor.

- **Start.** Record… in the Present button's menu, after Presenter view, opens the dialog
  **Record the presentation**: one sentence on what is recorded and where it stays, a
  Presenter view box (left out below 640 px, as the menu's row), and **Record**. Only Record asks for the
  microphone. The row is off in Slide Master view, which shows no slides. The show then starts at the slide the editor is on; the recording starts with the first slide shown.
  Refused, or without a microphone, nothing starts and the dialog says why.
- **While it runs** a mark shows a dot, the time and the voice's level: over the slides in Present,
  in the presenter window in presenter view, never in the video. However the show ends, the
  recording ends with it. A microphone that goes away ends the recording, not the show: the
  mark says so and what was recorded is kept. The tab says it is recording
  (`onBusy`; shell.md, Long actions).
- **What is kept:** `ArtboardDocument.recording` (docs/format/glad.md, A recorded talk; minor 1),
  as one undoable edit; recording again replaces it and keeps where and how the camera picture was shown. All times are ms on the recording's clock:
  the voice, a clip for each slide shown (`talk/takes.ts`; Sound and picture in clips, below), each slide as it came
  on show and how (forward, back shown finished, through a zoom), the clicks that played its
  builds (on a slide with a timeline, when its clock stopped and when a click played on; a step back
  within the slide is not kept), the clicks on elements that start effects of their own, the times of the black and
  white screen (the black end of the show too), each pen stroke with the time it was drawn and
  erased, and where the laser pointed (about 20 times a second). When Resize scales the slides,
  the pen and the laser move with what they marked; on a slide that is one picture, with its crop.
- **Sound and picture in clips.** The voice and the camera picture are each recorded as clips, one for
  each slide on show, so that a slide can be recorded again and what it replaces leaves the file. The next clip starts
  before the one before it stops, and that one is cut where the next begins: no gap. The moment the next clip takes to begin stays in the file
  of the one before, unseen. A slide that comes
  within a fifth of a second shares the clip before it; a clip ends after ten minutes or 40 MB and the next goes on, so none
  comes near the 50 MB a clip may have.
- **Camera picture** (decision 2026-12-31). A **Camera** box in the dialog, off each time it opens. Checking it
  asks for the camera, and only that does; a small preview shows the picture, a list chooses the camera when
  there are several, and a line says what it adds: about 4 MB a minute (640 × 360, 24 pictures a second,
  500 kbit/s). Refused or missing, the box goes off and the dialog says why. Closing the dialog turns the
  camera off. While recording, the picture stands in its corner of the presenter's screen: over the show in
  Present, on the current slide in the presenter window, never on the audience's page there. A camera that goes away, or 200 MB
  of picture in one go (about 50 minutes), ends the picture only: the mark says so, the talk goes on and what was
  recorded is kept.
  - **Kept** in `recording.camera`: its clips, `corner` (bottom right when absent), `place` (2026-12-31: instead of a corner, `[x, y]` as shares of the room
    the slide leaves the picture, so it is whole at every edge), `size` (medium when absent: 15, 22 or 30 % of the slide's width; one that
    is no rectangle is three quarters as wide), `shape` (a rectangle with round
    corners when absent, `round`, `hexagon` or `heart`) and the slides it is `hidden` on, also where such a slide was on show too briefly to be a scene of its own. The dialog shows these with a recording
    that has a picture (Position › **Custom** starts where the picture is and has a slider across and one down), each change one undo step, and **Remove camera picture**, which leaves the talk.
  - **In the video** it is a video element without sound on each scene, in its corner, at the time it was
    recorded; over the slide, the ink and the laser, under a black or white screen. Over a slide transition it
    stands still (video.md, 11, Still). It belongs to its scene, so the Video editor can move, crop or delete it scene by scene.
- **Record slide {n} again**, with a recording that shows the slide the editor is on: the show starts on that slide and ends when it is
  left; what was recorded replaces the first time the slide was on show (for half a second or more), and everything after moves by the
  difference (`talk/retake.ts`). The camera is chosen anew: without it the slide has no picture. One undo step.
  Left within half a second, or without a sound, the slide keeps what it had.
- **Play** in the dialog plays the talk over the whole window with its voice and picture: the video below on the Video
  editor's full-screen stage. An ordinary show stays silent: the person presenting speaks.
- **Playing it back** is `talkVideo(doc)` (`packages/artboard/src/talk/talk-video.ts`, its scenes `talk/scenes.ts`, pure): a
  document of kind `video` with a scene for each time a slide was shown, each with its part of the voice and
  of the camera's picture. The voice is an element of the scene, as a recorded screen's is ([video.md](../video.md),
  15, What lands), so what was said on a deleted or hidden scene is not heard and the rest goes with its scenes
  (decision 2027-01-01). A sentence over a change of slides is whole: where a scene ends within a clip, the
  next plays the same clip on from that millisecond, without a fade. In a scene every step the talk played has its start as `at`; an element whose
  entrance was not clicked in is not there; a slide with a timeline (design-animation.md, Animated
  presentations) plays each segment when the talk did, its clips standing still between, and what a
  click jumped over is there at once; a slide come back to stands finished; the black and
  white screens are rectangles with a time. A pen stroke is an ink shape that draws on (`draw-on`) as long as
  it took, stays on its slide each time that is shown and goes when it was erased; the laser is
  a dot on custom keyframes, 64 to an element. Slide numbers are written out. A slide shown for
  under half a second (the shortest scene) is covered by what was on show before it, and one shown for over ten minutes becomes
  two scenes. As on every video's scene, loops start after the last click's effects
  and the last of the pen and the laser; a clip that plays
  across the ten minutes stops there. In a fly-through a slide's own animations start once the camera
  has arrived, as in the show.
- **A slide deleted since** (decision 2027-01-01) takes with it what was said on it, each time it was shown: that time of
  the talk is not played, and the next slide follows at once. One rule (`visits`, `talk/camera.ts`) says what is played, for Play, the
  video and its captions, the PowerPoint narration and its notice, and the length that the dialog, `design read` and the 30 minutes
  of Open as a video go by. A deck's own website has nothing of the talk, and one made of the talk's video is as the video.
  - Only what is played changes, never the recording: Undo brings the slide back with its words, and they stay in the
    .glad file until the talk is recorded again or deleted.
  - Words belong to the slide on show while they were said: a sentence that ran on over the change is cut there.
    The camera's last picture of a deleted slide does not stand on the next one until its own begins.
  - A hidden slide is not deleted: what was said on it is played in the video, and PowerPoint skips it with its slide.
  - A slide moved keeps its words. One cut and pasted is a new slide with an id of its own, as a copy is, so its
    words do not come back with it; Undo of the cut does bring them.
  - With none of its slides left the talk has nothing to play, and the dialog says so.
- **The dialog with a recording** adds the length of what is played and its size in the file, and these buttons: **Play** (above), **Export video** (the
  Export dialog on `talkVideo(doc)`), **Open as a video** (a new document in the Video editor, where the talk is
  re-timed, cut, captioned and its voice replaced; not over 30 minutes, the longest video
  there. First every scene gets files of its own of the voice and the camera, cut as a long screen recording is
  (`cutAtScenes`; video.md, 15, Longer than a scene), so that what was recorded on a scene deleted later leaves the document and every file
  made of it. What a decoder needs before a cut stays, trimmed: 200 ms of sound or a packet more, and up to a second of the camera,
  which is asked for a key frame every second. A clip that cannot be read or cut stays whole. Half an hour with the camera
  takes a few seconds, and the button says so), **Record slide {n} again** and **Delete**. An export has no such limit (`planVideo`, `longest`).
- **CLI, MCP and the assistant:** `design read` names the length of what is played, how many times a slide is shown in it and how its camera picture is shown,
  `convert talk.glad --to mp4 --recording` (`webm` too) writes its video, `convert talk.glad --to pptx` its narration, with the
  warning `recording_not_in_pptx` for what is left out, and `removeRecording`
  deletes it (`only: "camera"`: its camera picture). `setShowSettings` takes `camera`: `corner` or `place`, `size`,
  `shape` and the slides (`hidden`, page indexes) without the picture. Starting a recording is a person's act and has no op.
- **Privacy:** nothing leaves the device, the camera picture neither. The camera is allowed on GladOffice's own pages only:
  `Permissions-Policy: camera=(self)`, of the editor frames only the Slides one and the Design one, where a video records the screen with the camera picture (`allow`; the others say `camera 'none'`), in the desktop app only
  the app's origin (desktop-electron.md, Permissions).
- **PowerPoint** (2026-12-31): an export or a save as .pptx writes the talk as PowerPoint's own narration
  (`talk/narration.ts` cuts it, `packages/pptx-artboard/src/narration.ts` writes it), as recording a slide show there does.
  Each slide shown in the talk has
  - its **voice**, one M4A (AAC) from the slide's start to its end, under a sound icon in the bottom right corner that no show
    draws (`p:audio isNarration="1"`, `showWhenStopped="0"`), and ended by no click;
  - its **camera picture**, an MP4 (H.264, without sound, not in fragments) for each clip, at its place, cropped and shaped as in the video,
    seen only while it plays. Both are marked `p15:isNarration` ([MS-PPTX]) and start with the slide or at their time by a
    `mediacall` effect; the slide's own automatic effects keep their times beside them, and its clicks stay clicks;
  - the time it goes on by itself (`advTm`), and the **laser**'s trails (`p14:laserTraceLst`). The show plays narrations and timings
    (`showPr`).

  PowerPoint names MP4 with H.264 and AAC, and M4A, as what it plays everywhere; a browser records WebM with Opus, so both are always
  written anew, by the encoders the exports have. Where the browser has no H.264 encoder, or a clip cannot be read, the notice names the
  **Camera picture** or the **Voice recording**. It also names what PowerPoint is not given: **Ink**, a **Black** or **White screen**, the
  **Times of the clicks** (its public documentation does not say where it keeps them; a file recorded in PowerPoint would show it) and the
  **Order of the slides** when the talk went back or jumped (a slide shown twice has both its times one after the other).
  The file is written on every save, so what was converted is kept while the talk stays as it is. The narration is put
  onto the finished file: the open deck keeps its `recording`, not media elements, and a slide the talk shows loses a narration the
  file had, as when it is recorded again in PowerPoint. An opened deck keeps the code for a save offline (its on-use
  parts), except the AAC encoder, which only the installed app keeps ([audio.md](../audio.md), Budgets): without it the save names the
  **Voice recording**. A save as .ppt or .odp leaves the whole recording out and says so.

- **A deck recorded in PowerPoint** opens with its narrations as what they are, sounds and videos that play with their
  slide, and each save keeps them, their marks and their times. They do not become a `recording`: that would lose something
  each time, as an ordinary show of a recording is silent and PowerPoint's plays, and their export as a video has the sounds already.
- **Budget:** 900 lines with tests, no new dependency; the recorder and `talkVideo` load on use. The camera
  picture and recording a slide again: 900 more with tests, nothing in the first open.
- **Acceptance** (`talk/talk-video.test.ts`): `each time a slide was shown is a scene of its length`,
  `what was said on a deleted or hidden scene is not heard, and the rest goes with its scenes`,
  `a sentence over a change of slides is whole`, (`talk/talk-exports.test.ts`) `the deck's own … holds nothing of its talk`,
  (`video/split-recording.test.ts`, a recorded talk opened as a video) `what was recorded on a deleted scene is in no file made of the
video`, `what was recorded on a slide deleted before is in no file made of the video`, `a sentence over a change of slides is whole`, `a clip that cannot be cut stays whole`,
  `the camera's clips stand in their corner at their times, and not on a hidden slide`,
  `a camera picture in a corner is moved from where it is, and a corner takes it back`,
  `a camera clip runs on over a split of its slide`, (`talk/retake.test.ts`) `a slide recorded again replaces its
first time on show and moves what follows`, `nothing of the replaced clips is kept`, (`talk/takes.test.ts`) `each slide is a clip, cut where
the next begins`, `a device that goes away keeps its clips`,
  `a click plays its build when it was clicked`, (a slide with a timeline) `its segments play when
they were clicked on, and stand still between`, `a click that jumped to the pause point shows what
came before it at once`, `come back to, it stands at its end`, (`components/show/slide-clock.test.ts`)
  `a talk hears each stop and each start once, whatever is gone back to`, `a build never clicked in is not there`, `a slide
come back to stands finished`, (a slide deleted since goes with what was said on it) `in the middle`, `the first, shown twice`,
  `the last`, `all but one`, `none is left`, `its last camera picture does not stand on the next slide`, `Undo brings the words back; a slide cut and pasted is a new one, without them`, `a very
short visit is skipped and a very long one is split`, `the pen draws as it was drawn and goes
when it was erased`, `the laser's dot is where it pointed`; (`export/glad-files.test.ts`) `a recorded
talk survives a save and a malformed one is dropped`; (`components/show/talk.test.ts`) `the show's
slides, clicks and black screens are recorded with their times`, `the pen and
the laser are recorded on their slides`, `a microphone that goes away
keeps what was recorded`, `the camera is asked for only when its box is checked, and goes off with
the dialog`, `the camera's picture is shown while recording and kept`, `a slide is recorded again`; (E2E `record-talk.spec.ts`) `a talk is recorded, saved, reopened and
exported as a video`, `a talk with the camera is exported with the picture in its corner, and to PowerPoint as its narration`;
  PowerPoint (`talk/narration.test.ts`): `the voice is cut where the slides change, and each slide goes on when the talk
did`, `the camera's clips are placed on their slides, and stay off a hidden one`, `a slide shown twice has both times one after
another, and what is not kept is named`, `a slide deleted since takes its voice, and what was done on it is not named`, `a second save makes nothing again, but tries again what failed`;
  (`packages/pptx-artboard/tests/narration.test.ts`) `each slide has its voice and pictures as narration, and goes on by
itself`, `the slide's own effects keep their times and their clicks`, `a recording replaces the narration the slide had`,
  `its narration is a sound that plays with the slide, and stays narration on every save`; (`export/pptx-notice.test.ts`)
  `names what of a recording a file has not got: all of it where no narration was written`.

### Custom slide shows (Slides P3)

- **Model:** `ArtboardDocument.customShows` (`id`, `name`, `pages`: page ids in play
  order). A slide that is deleted drops out of every show.
- **Slide show menu** (the Present button's arrow, decks only; Present button and its
  menu, above): after Normal and Presenter view, each custom show by name, and last Custom
  Slide Show…, PowerPoint's Custom Shows dialog: New, Edit, Copy, Remove and Show. Editing
  a show names it and picks its slides from the deck (Add, Remove, Up and Down for the
  order).
- **Playing one:** the show starts on its first slide and moves only through its slides,
  in its order (a slide listed twice plays at its first place; hidden slides stay
  hidden); Home and End go to its first and last slide, and stay on the slide shown when
  the show has no shown slide (all of its slides hidden), never on a slide of the deck
  outside it (`showEnd`; test: Home and End stay put in a custom show whose slides are
  all hidden). Ending the show forgets it.
- **PowerPoint:** `p:custShowLst` in presentation.xml (`p:custShow name id` with
  `p:sldLst` of slide relationships) imports and exports; a deck whose shows did not
  change keeps presentation.xml as it was. A show from the file keeps its `id`
  (hyperlinks to a show use it), a new one takes the lowest free one, and the list is
  written in schema order (after `p:smartTags` and `p:embeddedFontLst`).
- **Acceptance:** `custom shows round-trip through PowerPoint`, `custom shows keep their
ids, and new ones take free ids after smartTags`, `a custom show plays its slides in
its order` (E2E).

### Slide show tools (Slides P2)

- **Pen:** Ctrl/⌘+P or the show toolbar; drag to draw on the slide; E erases the slide's
  ink; Ctrl/⌘+A or Esc puts the pen down. Ink stays on its slide for the show,
  also when Alt+F5 hands the show to the presenter view.
- **Highlighter:** Ctrl/⌘+I or the toolbar; as the pen, a wide yellow stroke the slide shows
  through.
- **Keeping ink:** a show that ends with ink asks "Keep your ink annotations?" (Keep, Don't
  keep), as PowerPoint does, after the question of a rehearsal. Keep adds the strokes to their
  slides as the Draw tab's ink, in one undo step (`components/show/keep-ink.ts`). A recorded
  talk keeps its ink in the recording and does not ask. Tests: `the pen and the highlighter are
kept on their slides in one undo step`, `ink that is not kept, or was erased, leaves the
slides alone`, `the pen draws on the audience page too, and the presenter window shows the
ink`.
- **Laser pointer:** Ctrl/⌘+L or the toolbar; a red dot follows the pointer.
- **Black or white screen:** B or `.`, W or `,`; any key or a click brings the slide back.
- With the pen, the highlighter or the laser a click does not turn the page.
- **Mouse wheel** (owner request, 2026-11-27): in Present, the presenter view and the audience
  window the wheel pages the show as PowerPoint's does: wheel down is Next (the next build, or
  the next slide once the slide has no more), wheel up is Previous. It runs the keys' own
  moves (`next` and `previous` of `showMove`, `components/show/tools.svelte.ts`), so there is
  no second path through the show. One step per wheel gesture (`components/show/wheel.ts`):
  the vertical deltas add up (a line counts 16 px, a page 800 px) and the gesture steps when
  they reach 40 px; every other event is ignored until the wheel has been quiet for 250 ms, so
  a trackpad flick, its momentum or a fast spin never skips slides. Turning the wheel the
  other way starts the sum again. A horizontal-only wheel does nothing, and Ctrl/⌘+wheel (a
  trackpad pinch too) is not paging and stays the browser's zoom. A long web page, and the
  presenter view's notes and filmstrip, keep scrolling with the wheel while they can scroll
  that way; the wheel steps only once the wheel has been quiet at their top or bottom edge, so
  the tail of a scroll that reaches the edge does not change the slide. A step brings a
  blanked screen back first, as any key does; the wheel does nothing over a number field, nor
  while the show's menu or See All Slides grid is open. The exported HTML slide show has its
  own script and keeps its keys, clicks and swipes.
- **Clicks and letter keys** (PowerPoint's; owner rule 2026-11-27, Present in every
  design-based editor, the presenter view too): a left click anywhere on the show goes
  forward (there is no "back" zone); N goes forward and P back like the arrows; S or +
  pauses an automatically advancing show and resumes it (Advance Slide › After waits
  while paused); H goes to the next slide when it is a hidden one (otherwise nothing);
  Alt+F5 in a deck opens the presenter view, from the editor at the current slide and from
  the show at the slide on show. Letter keys with Ctrl, ⌘ or Alt held do nothing here.
  The letters, F too (also in the HTML export), follow the keyboard layout (quality.md,
  Shortcut letters).
  Acceptance (`show/tools.test.ts`): `N, P, S, + and H are show keys only without a
modifier`, `the show’s letters follow the keyboard layout`; (`PresentMode.controls.test.ts`): `a click anywhere moves on`, `S pauses an
automatic show and resumes it`, `H shows the hidden slide after this one`, `Alt+F5 in the
show opens the presenter view at the slide on show`; (`shortcuts.test.ts`): `Alt+F5 opens
the presenter view in a deck and leaves a design alone`; (`PresenterView.test.ts`): `the
presenter view takes N, P and H`.
- **The screen stays on** while Present or the presenter view runs (`@gladoffice/platform/keep-awake`,
  Screen Wake Lock): asked for at the start and again when the page comes back in sight,
  given back at the end; a browser without it, or one that refuses, is no error. Acceptance
  (`PresentMode.test.ts`): `the screen stays on while a show runs, and again when its page is
back in sight`.
- **Moving around:** type a slide number and press Enter; right-click for the show menu
  (Next, Previous, Last Viewed, See All Slides, black or white screen, End Show); after
  the last slide a black screen says the show has ended, and one more click or key leaves.
- **Presenter view:** the same tools on the presenter's slide (in the presenter window);
  the audience page (the editor's page, full screen) shows the ink, the laser and the blank
  screen, and its own keys work as in the show (B, W, the pen and laser keys, Esc ends). Both windows play the builds together, and the
  sounds play once (Presentation › presenter view). The timer pauses, resumes and restarts; the
  time of day shows next to it; a filmstrip of every slide jumps to one. A slide is always shown
  whole, a portrait one too, here, in Present and in the exported HTML; only a design's long page
  fits the width and scrolls. The next slide (at most 260 × 200 px) and the filmstrip's slides (at
  most 96 px a side) stay small in a portrait deck, so the notes keep their room. Acceptance:
  `a portrait slide is shown whole on a landscape screen` (`PresentMode.test.ts`,
  `export/html/runtime.test.ts`), `a portrait deck keeps its next slide and filmstrip small, so the
notes have room` (`PresenterView.test.ts`).
- **Acceptance:** `slide show keys pick the pen, the laser and a blank screen`,
  `the pen draws in the show and B blanks the screen` (E2E), `the show and presenter
view move with the same keys`; the wheel (`components/show/wheel.test.ts`): `a wheel
gesture steps once and is ignored until the wheel has been quiet`, `small deltas add up to
the threshold and then step once`, `a slow wheel does not add up across a quiet pause`,
  `wheel up steps back, and turning the wheel restarts the sum`, `a line or page delta counts
as pixels`, `horizontal wheels and Ctrl or Cmd wheels never step`, `a field under the
wheel keeps it`, `scrolls in the middle and steps only at the edge after a pause`, `wheel up
at the top steps back; further down it scrolls`, `a page that fits does not scroll, so the
wheel steps`; (`dialogs/PresentMode.controls.test.ts`) `wheel down shows the next slide and
wheel up the previous one, a step per gesture`, `wheel down plays a click build before the
next slide, as the keys do`, `a horizontal wheel and Ctrl or Cmd with the wheel do not turn
the slide`, `the wheel brings a blanked screen back before it moves on, and waits while the
menu is open`; (`dialogs/PresenterView.test.ts`) `steps both windows like the keys, from
either window`, `the wheel over the notes scrolls them and does not step`; (E2E,
  `e2e/web/present-wheel.spec.ts`) `the wheel steps through a build and to the next slide, and
back`.
