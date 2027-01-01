<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Presentation (Slides)

Part of [editors.md](../editors.md).

## Presentation (Slides)

- **New Slides (phase 8).** A Svelte editor on the `packages/artboard` canvas.
  - The design editor's presentation templates are its starting points. It has its own
    presenter view, transitions and speaker notes.
  - Text has per-run styling: bold, italic, colour, size and font for any span. This
    fills the design editor's missing rich text and changes the document schema (see
    [Rich text](design.md#rich-text-phase-8a) under Design).
  - **PPTX import:** `pptx-engine` maps slides, shapes, text runs, images, tables (as
    groups) and backgrounds into the artboard model (`importPptx` in
    `packages/pptx-artboard`). Anything it cannot represent is listed in an import
    report. Opening a `.pptx` in Slides is step 5.
  - **PPTX export:** maps back through `pptx-engine` (`packages/pptx-artboard`, mapping
    in [pptx-mapping.md](../pptx-mapping.md)); `.glad` stays the lossless format. A deck's
    Export dialog starts on PowerPoint. Export writes the slide size and order,
    backgrounds, text boxes with every run's style, pictures with crop, flips and
    rotation (webp re-encoded as PNG; SVG rasterised by the browser, with the SVG itself
    beside it as `asvg:svgBlip`), library shapes (presets, or custom geometry from the
    shape's path), lines with their arrowheads,
    groups (pptx-mapping.md, Groups), links, entrance animations (typewriter
    becomes a wipe), transitions and speaker notes. Anything it cannot write is
    counted in a notice, never dropped silently.
  - **Remotion project (Beta):** Export › For developers › Remotion project (.zip), and
    `convert deck.glad|deck.pptx --to remotion`, write the deck as a Remotion project: each
    slide a scene for its timing, its builds, transitions, notes (as comments) and sounds
    ([video.md](../video.md), 13, Decks).
- **Resize by kind** (owner decisions, 2026-11-09 and 2026-11-17). Design's Resize (the top
  bar button, File › Resize design and the canvas menu) offers every
  design size, never a video size; in Slides it offers only slide sizes (16:9, 4:3 and a
  custom size); in Video only the video sizes; Website & App have no Resize at all, since
  the width preview shows other screens and a resize would only scale the page. Confirming
  the current size closes Resize without a change or a success notice (`untouched slide settings`,
  `resize offers design sizes in a design, slide sizes in a deck and nothing on a website or app`,
  `a design never offers a video size`).
  "Scale the content to fit" is on: each page is one drawing, as PowerPoint's Ensure Fit (a
  deck since 2026-12-26, a design and a video by decision 2026-12-31): scaled by one factor to
  fit and centred, and only a full-page background picture or box fills the new page; motion
  paths, keyframes and picture tiles scale with it, however the page is resized (`motion, tiles and
pen strokes stay with the drawing`). In a
  design or video, "Re-lay-out elements to fit", off, lays the page out again instead: each
  object keeps its edge or the middle (`Resize scales the page as one drawing, and lays it out
again only when asked`). Switched off, scaling leaves the content where it is. Resized copies of a
  design are laid out again, as their text says. The deck's rule also holds for a resized copy of a deck and a slide pasted into a deck of
  another size (`a deck's slides move as one piece, centred, and only a full-page background
fills the new page`; the deck's masters, layouts and guides move with its slides, on the canvas
  and in the saved file: `a deck's masters, layouts and guides move with its slides`, `a resized
deck saves its master and layouts where its slides have them`; comments stay at what they are on, `a comment
stays at the object it is on`; `a 4:3 slide pastes into a 16:9 deck as one piece, centred`). A template's
  page added to a deck of another size keeps the design rule.
- **Size presets** (owner decision, 2026-11-17; `data/presets.ts`). One catalogue, each
  size once, filtered by the document's kind (category `video` only in a video,
  `presentation` alone in a deck):
  - **One entry per size.** Two presets never share a size in either orientation; sizes
    that served several uses are one entry with a use hint under it (A4: "Flyer, document,
    menu, certificate"). Pixels are what a document stores, so renaming or merging a
    preset changes no saved file.
  - **Order in a design:** paper first (A3, A4, A5, A6, US Letter, US Legal, Tabloid),
    then print (18 × 24 in poster, 5 × 7 in card, business card), the slide sizes (16:9 and
    4:3 presentation, right after business card; owner decision, 2026-11-18), social
    (Instagram, 4:5 Instagram post, Facebook, X / Twitter, LinkedIn, YouTube, Pinterest) and
    web (web banner, logo, infographic). A deck's order (16:9, 4:3) is unchanged.
  - **Sizes** are CSS px; paper at 96 px to the inch (A4 794 × 1123, A3 1123 × 1587, A5
    559 × 794, A6 397 × 559, US Letter 816 × 1056, US Legal 816 × 1344, Tabloid
    1056 × 1632); slides at PowerPoint's 144 px to the inch (16:9 1920 × 1080, 4:3
    1440 × 1080); social sizes as the networks publish them (Facebook cover 1640 × 624).
  - **Names put the size first** ("A4", "18 × 24 in poster", "16:9 presentation"), in
    every language; a name that holds a size or a ratio takes it as `{size}`, so it turns
    with the orientation (9:16 in portrait).
  - **Orientation.** Every size has a portrait and a landscape form; a square one has
    one. The Resize dialog shows each size once and a Portrait / Landscape switch above
    the list (the editor's `Segmented`); it starts on the document's own orientation
    (portrait for a square one), shows every size in that orientation, and flipping it
    turns the chosen size too. Created copies take the switch's orientation.
  - **Dialog size in a design** (owner decision, 2026-11-18). Design's Resize dialog is
    large, the gallery frame's size (`min(1600px, 100vw − 32px)` by
    `min(1000px, 100vh − 48px)`, [gallery-frame.md](../gallery-frame.md), The frame), so
    most sizes show at once: the sizes fill its columns (as many 13rem columns as fit, one
    at phone width) and scroll between the title bar and the size fields and actions, which
    stay put. Slides (two sizes) and Video (five) keep the small dialog (`Modal`'s `large`; its rule is in the lazy Resize dialog, not in the first-open CSS).
    Acceptance (`data/presets.test.ts`): `no two presets of a kind share a size in either
orientation`, `a design lists paper sizes first`, `every preset turns to the other
orientation and a square one stays`, `a named size turns its size or ratio with the
orientation`, `a design lists the slide sizes right after business card`;
    (`components/dialogs/ResizeDialog.test.ts`) `the orientation switch turns every size and
the chosen one`, `the Design resize dialog is large, Slides and Video keep the small one`;
    (`components/ui/Modal-frame.test.ts`) `the large artboard modal is the gallery frame's
size`.
- **New-document sizes** (owner decision, 2026-11-17). While a new design or video has one
  page and it is empty, the empty page shows a small size chooser under its hints
  (`components/canvas/SizeChooser.svelte`, loaded only then): a design offers A4 portrait
  (chosen in a new design, which opens at 794 × 1123), A4 landscape and Square
  (1080 × 1080); a video 16:9, 9:16 and 1:1 ([video.md](../video.md), 1). Both end in a
  **More** button that opens the Resize dialog, with its sizes for that kind. While the
  chooser shows, the page comes up whole (Fit width & height, as every design and video
  does: design-editing.md, The fit a document comes up with), so the chooser is in view. Website & App and Slides
  have no chooser. Acceptance (`components/canvas/SizeChooser.test.ts`):
  `a new design offers A4 portrait, A4 landscape and Square with A4 portrait chosen`,
  `More opens the Resize dialog`; (`data/presets.test.ts`) `a new design or video offers
its sizes while its one page is empty`; (`e2e/web/new-sizes.spec.ts`) `a new design opens A4
portrait and More opens Resize with design sizes`, `a new video's More opens Resize with
video sizes`.
- **Slides layout (8b step 1).** A deck (a multi-page landscape design, `kind: 'deck'`)
  uses PowerPoint's arrangement inside the artboard editor:
  - a vertical slide rail on the left (numbered thumbnails; click, ↑/↓, drag to
    reorder, duplicate, delete, add a slide) instead of the bottom page strip;
  - the rail is resizable on its inner edge (see Resizable panes below; 120–480 px,
    default 196, "Resize slide thumbnails"), and the thumbnails scale to the width.
    Designs and websites keep their bottom page strip, and phones the strip, with no
    rail handle;
  - the status bar's "Page n / total" button hides and shows the rail as it does the
    strip (owner report, 2026-11-09: it changed state but the rail stayed;
    `the status bar's page button hides and shows the slide rail`);
  - every deck opens or is created with its slides shown: the rail on a wide window, the
    bottom strip on a phone, whatever the window's height and however the last deck was
    left. Folding them holds for the open document only; nothing is saved in the browser.
    Designs, websites and social posts keep their remembered strip
    (`gladoffice.artboard.pagesCollapsed`) and videos their scenes bar
    (`gladoffice.video.scenesCollapsed`); a deck never reads or writes either (owner decision,
    2026-11-21; `a deck opened after the rail was folded shows the rail`,
    `folding the rail holds within the open deck`,
    `a design keeps its remembered page strip after a deck opens`);
  - a speaker-notes pane under the canvas ("Click to add speaker notes"), resizable on its
    top edge (Resizable panes) and collapsible; notes are `Page.notes` (plain text) and
    travel in `.glad`. While a text is typed and at most 560 px of the window's height
    can be seen (a phone with its keyboard open, or on its side) the notes and a phone's slide
    strip, status bar and panel tabs make room for the slide (a design's page strip too), and
    the editor ends where the keyboard begins. iOS and
    Android lay the keyboard over the page without a change of the window's height, so what is
    seen comes from the visual viewport of the page that holds the editor's frame, as the
    frame's own never changes (`components/seen.svelte.ts`; the frame's own where that page is
    of another origin) (`typing on a phone with its keyboard open hides the slide strip and the notes`,
    `packages/artboard/src/components/canvas/habits-text.test.ts`);
  - the asset panels (templates, elements, text…) stay on the far left, closed when a
    deck opens;
  - Present shows the notes in a presenter view: current and next slide, notes, slide
    number and elapsed time in a window of its own, while the editor's page itself shows
    the slides to the audience, full screen (owner request, 2026-12-04; it replaces the
    2026-11-09 arrangement, where the editor's page became the presenter view and the
    slides opened in a pop-up the presenter dragged to the projector and put full screen
    with F):
    - **Starting** (the Present menu's Presenter view, Alt+F5 in the editor or in the
      show, and anything else that starts it, `startPresenter` in `components/actions.ts`):
      the click or key press opens the presenter window (`popup`, 1280 × 720;
      `components/show/presenter-launch.ts`), the one thing that needs that gesture, and the
      page starts the show at once in its window, the slides filling the page, with a clear
      prompt "Click or press F for full screen". The next click or F on the page puts it
      full screen (owner decision, 2026-12-04, after the Claude review). One gesture cannot
      buy both: full screen and `window.open` each use up the transient activation, so with
      the browser's pop-up blocker on, full screen first leaves the pop-up blocked
      (Chromium and Firefox), and the pop-up first leaves full screen refused. Checked with
      Playwright 1.62 with the pop-up blocker on (Chromium without
      `--disable-popup-blocking`, Firefox with `dom.disable_open_during_load`), 2026-12-04:
      the pop-up in the first click and full screen in the second hold in Chromium and
      Firefox (the blocker-on E2E below); WebKit was checked once with a separate probe page,
      and the blocker-on E2E skips it, so this claim is not under test there; a pop-up
      opened while the page is full screen (Alt+F5 from Present, the
      fallback button) keeps full screen in Chromium and leaves it in Firefox and WebKit,
      where the show goes on in the window with the prompt. The browser is not fought.
    - **Starting from Present** (Alt+F5): Present puts the whole page full screen
      (`document.documentElement`), so the hand-off keeps the same full-screen element and
      asks for nothing; the key press opens the presenter window. A custom show goes on in
      presenter view at the slide on show (`Alt+F5 from a custom show starts presenter view
at the slide on show`, `PresenterView.controls.test.ts`).
    - **Two screens** (Window Management API, `window.getScreenDetails`, Chromium): only
      when the desktop spans more than one screen (`screen.isExtended`), on the full-screen
      click on the page (never on the first click, which opens the pop-up), the page asks for
      the screens (the browser's permission prompt, the first time) and goes full screen on
      the other screen (an external one first). Denied, unavailable, or the click's
      activation used up while the prompt was open, it falls back without a word to full
      screen on this screen, or stays in the window with the prompt for the next click. Once
      the browser has listed the screens, a presenter window opened later (the next
      Presenter view, "Open presenter view") opens over the whole of the current screen;
      while the slides are full screen on the other screen (the browser's current screen is
      then theirs) it opens where the presenter window went when they went full screen,
      never over the slides.
      The choice is the pure `placeShow` (screens, current screen), so it is tested without
      screens. The shell's Slides frame (only it) allows `window-management` with
      `fullscreen`. The desktop app gives the same arrangement: its main process allows this
      one pop-up, and places the two windows itself, as Electron ignores the screen the page
      names (desktop.md, Presenter window).
    - **One show, two views:** the page holds the show (`PresenterSession`,
      `components/show/presenter-session.svelte.ts`); the presenter window is drawn by the
      page's code into the pop-up, as the audience window was before, so there is one
      source of truth. The presenter window's buttons, filmstrip, keys and wheel drive the
      show; so do the keys and the wheel on the audience page (arrows, N, P, Space,
      Home, End, B, W, the pen and laser keys, S, H, F for full screen). The audience page
      shows the presenter's ink, laser and blank screen, and the pen and laser work there
      too, with the mouse on the slide: a stroke drawn there shows in the presenter window,
      and a click with the pen or laser draws or points rather than putting the page full
      screen (F still does). As in Present, Advance Slide › After waits while the pen or
      laser is picked, in either window (test: the pen draws on the audience page too, and
      the presenter window shows the ink). The pop-up's `lang` and `dir`
      follow a live language switch. The pop-up's styles follow the page's: only the style
      and stylesheet nodes added or removed (and a style whose text changed) are copied, so
      a font rule arriving later never re-imports the others (`components/show/head-mirror.ts`;
      test: copies only the added or removed head nodes, and a changed style text).
    - **Links** (2026-12-24): a click on a link in the presenter window, or on the audience
      page once it is full screen, does what it does in Present (one handler, `followLink` in
      `components/show/stage.ts`): a chosen slide, hidden or not, the first, last, next or
      previous slide, or a web address in a new tab, opened from the window that was clicked,
      as only that one may open it. A link to a deleted slide does nothing, nor does any link
      while the pen or the laser is up. In its window the page's click still goes full screen
      first (not with the pen or the laser). A click beside a link turns no page here. A zoom with Return to zoom comes back
      to its slide after its target (a section's last shown slide), as in Present; the presenter's
      next-slide preview shows that slide. A followed zoom zooms into its slide in both windows,
      in place of that slide's transition, as in Present. Where no link is, a click on an object
      that starts effects plays them in both windows (design-slide-tools.md, Effects started by a
      click on an object).
    - **Clips** (2026-12-24): a clip's copies in the two windows are one clip (`ShowClips`,
      `components/show/show-clips.ts`, held by the session): play, pause, a jump and the speed in
      either window's player reach the other; a copy that ends leaves the other its own end, and
      one that starts late never moves the other back. While both play, the presenter's silent
      copy is brought back when it has drifted 0.3 s from the audience's (looked at every 5 s);
      the audience's is never moved for that, nor when the presenter's copy of a looping clip
      starts again. A copy the browser pauses because its
      window is minimised or covered (Chromium, a silent clip) stops alone, and catches up with
      the other when it plays again. The
      timeline's Play, Pause and Stop command the audience's copy, which the presenter's
      follows, so a presenter window opened late takes the clip where it is and never starts
      it again. Where the browser refuses the audience's page sound without a click there,
      a clip played from the presenter window starts silent and the next click on that page
      brings its sound.
    - **Focus:** when a show starts (Present or presenter view) a focused editor field
      (speaker notes, a text being edited) is left and the slides page takes the focus, so
      the keys move the show and never type into the document under it. Leaving the text
      edit, or a live language switch, never restarts presenter view: its setup runs once.
      Tab stays on the slides page (`Tab stays in the show and never reaches the editor behind
it`, `Tab on the audience page never reaches the editor behind it`).
    - **Ending:** Esc on the audience page ends the show and closes the presenter window,
      except that with the pen or the laser it first puts the tool down, as in Present.
      Full screen left with the page in front ends the show the same way (the browser keeps
      Esc in full screen; where it lends Escape through Keyboard Lock, a held Esc leaves full
      screen and the show goes on, as in Present: a short Esc ends the show on its release;
      the lock is asked for at once when the page is already full screen, as after Alt+F5
      from Present); with the pen or laser it only puts the
      tool down, with a number field focused it only leaves the field. Full screen left
      while the presenter window has the focus, or within a second of it opening over a page
      that was already full screen, does not end the show; a full screen the page went into
      after the window opened (its click or F) was not left by the window, so Esc ends the
      show however soon it comes. End show or Esc in the presenter window ends the show and
      leaves full screen on the page. Closing the presenter window leaves the show running on the page,
      which the keys still drive.
    - **Presenter view's code fails to load** (offline, a stale chunk): presenter view is
      switched off, its window closed and the page left as the editor, out of full screen
      (Alt+F5 from Present hands over full screen; the editor never stays full screen in
      front of the audience), with the usual error toast; Presenter view can be chosen
      again. While the code loads, the window the gesture opened closes with the page
      (`pagehide`), and a window the presenter closed meanwhile counts as a closed pop-up
      (Open presenter view), never as the presenter window.
    - **Phone remote** (the desktop app only, in Present too): a phone on the same network as remote and notes
      ([phone-remote.md](../phone-remote.md)).
    - **One window per editor:** each Slides frame names its presenter window with a name of
      its own (`gladoffice-presenter-<frame>`), so a second Slides tab never takes over
      another tab's presenter window; a second start in the same frame reuses its window.
    - **Pop-up blocked or closed:** the show still starts, and the audience page shows a
      small "Open presenter view" button in its bottom corner (theme tokens; it fades with
      the prompt and comes back when the pointer moves; focusable, and visible while
      focused) that opens the presenter window with a click; the user is never stuck. While
      no presenter window is open the page plays the sounds as always.
    - the audience page shows "Click or press F for full screen" in its bottom corner when
      the show starts and again for a few seconds whenever the pointer moves, then fades
      out (no fade when the reader asks for reduced motion); never while the page is full
      screen, never in print or exports (it is chrome, not slide content).
    - Acceptance (`components/show/presenter-launch.test.ts`): `Presenter view opens the
presenter window in the gesture and asks for no full screen`, `a blocked pop-up still
starts the show, in the window`, `a click on the slides puts them full screen on this
screen`, `on two screens the click puts the slides full screen on the other screen`, `the
screens are asked for only on an extended desktop`, `a refused screen permission falls
back to this screen without a word`, `once the screens are known the presenter window opens
over the current screen`, `reopened while the slides are full screen on the projector, the
presenter window stays on the laptop`, `placeShow puts the audience on an external screen and the
presenter on the current one`, `leaving full screen ends the show only when the audience
page has the focus`, `full screen asked for after the pop-up opened ends the show however
soon it is left`, `a presenter view that fails to load switches presenter view off and
closes its window`, `a presenter view that fails to load after Alt+F5 from Present leaves
full screen`, `the window the gesture opened closes when the page goes while the code
loads`, `a presenter window closed while the code loads is not taken`, `each frame names
its presenter window on its own and reuses it`; (`PresenterView.controls.test.ts`) `the audience page shows the slides
and the presenter window the notes`, `Esc on the audience page ends the show and closes the
presenter window`, `Esc soon after the slides went full screen in the window ends the
show`, `Esc puts the pen down first, and full screen left with the pen keeps the
show`, `with Keyboard Lock a held Esc leaves full screen and the show goes on`, `a short Esc
under Keyboard Lock ends the show on its release`, `the slides page takes the keys from a
field that had the focus`, `a text being edited when presenter view starts keeps the presenter
window open`, `a language switch keeps the presenter window open`, `closing the
presenter window leaves the show running, and Open presenter view brings it back`, `with
the pop-up blocked the show runs and Open presenter view opens it`, `End show leaves
presenter view on the slide shown` (and full screen), `F in the audience window asks for
full screen there; other keys move the show`, `a click on the slides asks for full screen`,
      `the pen draws on the audience page too, and the presenter window shows the ink`,
      `a link in the presenter window goes to its slide in both windows`, `a link on the audience
page goes to its slide once it is full screen`, `a web link opens from the window clicked`,
      `Return to zoom comes back to the zoom’s slide in both windows, also from the last slide`,
      `a followed zoom zooms into its slide in both windows, a plain link does not`,
      `a section zoom comes back after the section’s last shown slide`;
      (`PresenterView.test.ts`) `play, pause and a jump in the presenter window reach the
audience's clip`, `the audience's player moves the presenter's copy, which never stops it at
its end`, `a presenter window opened late takes the clip as it is`, `a presenter window out of
sight leaves the clip playing and catches up in sight`, `a presenter's copy that starts late never
moves the audience's back`, `a presenter's copy that drifts is brought back to the audience's, which
is never moved`, `a playback speed chosen in one window is taken in the other`, `a clip refused sound
starts without it until a click on the page`; E2E (`e2e/web/presenter-view.spec.ts`), `links in
the presenter window move the show and open the web`, `a clip played in the presenter window plays
on the audience's page`;
      (`PresentMode.controls.test.ts`) `Present puts the whole page full screen and Alt+F5 keeps
it`, `the show takes the keys from a field that had the focus`; (`presenterHints.test.ts`)
      `the audience window hints at F for full screen and then fades it`, `the hint comes back
when the pointer moves`, `full screen shows no hint`, `Open presenter view fades with the
hint and stays in full screen`; E2E (`e2e/web/presenter-view.spec.ts`), `the presenter
window opens and the page shows the slides`, `a blocked pop-up leaves Open presenter view on
the page`; with the browser's pop-up blocker on (`e2e/web/presenter-popup-blocker.spec.ts`,
      Chromium and Firefox): `with the pop-up blocker on the presenter window opens and the next
click puts the slides full screen`, `Alt+F5 from Present with the pop-up blocker on opens
the presenter window`. Untested: a real run on two monitors (the placement is tested as
      data), Safari.
    - the presenter's current slide plays the show as the audience page does, step by
      step with it: the same page transition, automatic steps and click builds from the
      same key, click or Advance Slide › After, on the same timeline and `random` seed
      (each window runs the show's player on its own copy of the slide); going back shows
      the slide finished in both. Morph fades in both windows. Media play commands play
      in both (Clips, above), the presenter's copy always without sound. The
      motion level follows Motion (motion.md, 1.5 and 9.26), read when the show starts.
      The next-slide preview stays still: the slide finished, no transition, no builds,
      clips as posters (TODO.md, 2026-10-23);
    - the transition and effect sounds (sound-effects.md, Playing in Present) play once,
      on the audience page (its `AudioContext`), never in the presenter window, which is
      there or not. The presenter window's toolbar has the show's Mute toggle; its choice
      lasts for the session, shared with Present.
    - Acceptance: `the presenter's slide plays each build with the audience window`,
      `the sounds play once, on the audience page`, `the next-slide preview stays still`
      (unit tests beside the show's code and E2E `e2e/web/presenter-view.spec.ts`).
- **Dragging pages to reorder** (owner, 2026-11-10). The page thumbnails of every artboard
  editor (Design and Website & App's bottom strip, Slides' rail, the Slide Sorter) move
  pages by dragging, as PowerPoint and Figma:
  - While dragging, an **insertion line** (2 px, the brand colour, `data-page-drop`)
    shows where the pages will land: between two thumbnails (in the middle of their gap),
    or before the first or after the last; across the rail in the vertical rail, and
    upright in the horizontal strip and in the sorter's grid. The slot is taken from the
    thumbnail nearest the pointer: its first half drops before it, its second half after
    it (a right-to-left strip runs right to left). No line shows, and a drop does
    nothing, where the drop would change nothing (the page onto its own place), nor in
    Slide Master view, nor for a drag that is not of pages (files from outside).
  - Dragging a chosen page (Shift- or Ctrl/⌘-click) moves **every chosen page**, keeping
    their order, together at the line; dragging a page that is not chosen moves only it
    and chooses it. The move is one undo step, and the moved pages stay chosen with the
    dragged page's slide on show. The Slide Sorter chooses pages with the same clicks.
  - Sections follow as for one slide: a section whose first slide leaves starts at its
    next slide that stays (`moving a section's first slide out keeps the section on its
other slides`).
  - Touch: the browser's own drag (a long press on the thumbnail) drives the same events;
    there is no separate touch code.
  - There is no keyboard reordering of slides (the rail's arrow keys change the slide).
  - Acceptance: `movedOrder moves one page to a slot`, `movedOrder gathers chosen pages,
contiguous or not, at the slot in their order`, `movedOrder moves to the start and to
the end`, `movedOrder is null for a drop that changes nothing`, `dropSlot takes the
nearest thumbnail's half`, `movePages is one undo step and keeps the moved pages
chosen` (unit); `dragging a slide shows the insertion line and moves it there`,
    `dragging a chosen slide moves every chosen slide and Undo restores the order`,
    `the page strip shows the insertion line between pages` (e2e/web/page-drag.spec.ts).
- **Resizable panes.** Every desktop artboard editor (Design, Website & App, Slides) has
  one splitter component (`packages/artboard/src/components/panels/Splitter.svelte`) on
  each resizable pane, so all of them look and work alike:
  - Panes: the side panel that shows the Templates, Design, Elements, Text, Uploads, Draw,
    Animate, Layers and Comments tabs (inner edge; 260–560 px, default 300, "Resize side
    panel"), the slide rail in Slides (inner edge; 120–480 px, default 196, "Resize slide
    thumbnails") and the speaker notes in Slides (top edge; 64–400 px, default 112,
    "Resize speaker notes"). In Slides the side panel and the rail each have their own
    handle. The bottom page strip of designs and websites has none: it is one row of
    fixed-size thumbnails, and it collapses instead.
  - Look: an 8 px band across the edge with the resize cursor and a small centred grip
    line, always faintly shown (`ink-300`); hover tints the band and the grip, keyboard
    focus fills it with the accent.
  - Keyboard and assistive technology: a focusable `role="separator"`
    (`aria-orientation` vertical for an edge between columns, horizontal for the notes)
    with `aria-valuenow`, `aria-valuemin` and `aria-valuemax`. ←/→ step a width by 16 px
    (towards the canvas widens it, also right to left), ↑/↓ step the notes' height by
    16 px (↑ grows), Home and End go to the bounds, a double-click returns to the
    default, and Escape cancels a drag.
  - Each size is kept per pane and per document kind in `localStorage`
    (`gladoffice.artboard.railWidth:<kind>`, `gladoffice.artboard.panelWidth:<kind>`,
    `gladoffice.artboard.notesHeight:<kind>`); a stored value is clamped, and storage that throws
    falls back to the default. A document that changes kind in place (a template of
    another kind) takes that kind's sizes (`a document that changes kind takes that
kind's size, and keeps the old kind's`, `panels/Splitter.test.ts`).
  - The canvas keeps at least 240 px beside the panes and 120 px above the notes: each
    pane shows its chosen size only as far as the window leaves room (the side panel
    before the rail), also when the window shrinks; `aria-valuemax` and End are that
    room, and a kept size larger than the room is shown smaller but not overwritten
    (`the side panel and the rail never take the canvas: each is bounded by the room
left`, `End stops at the room the window leaves, and the handle says so`). The notes'
    room (and the video timeline's, video.md) comes from the canvas's and the pane's
    measured heights and takes effect in the next frame, never inside the frame they were
    measured in: a pane resized there resizes the canvas again before the browser's
    ResizeObserver loop ends, which WebKit reports as an error (`a pane's room takes
effect in the next frame`, `panels/paneSize.test.ts`).
  - The side panel's tile grids (templates, uploads, my templates, shapes, icons, design
    options) fill the width with as many columns as fit, so a wider panel shows more
    tiles per row.
  - Components carry their own scoped styles; the shared reset, theme tokens and editor
    styles (`packages/artboard/src/styles.css`) are scoped under `.gladoffice-artboard`, so
    nothing styles the host page (`src/styles.test.ts`).
  - Acceptance: `the rail width is clamped and remembered per kind`, `the side panel
width and the notes height are clamped and remembered per kind`, `blocked storage falls
back to the default and never throws` (`panels/paneSize.test.ts`); `the rail handle
resizes with the arrow keys and a double-click resets it`, `the notes handle resizes by
drag, arrow keys, Home and End, and a double-click resets it`, `the side panel resizes on
its inner edge and keeps its width per kind` (`panels/deck.test.ts`); the same three
    in the browser, with `the side panel widens towards the canvas, to the left` in Arabic
    (`e2e/web/pane-splitters.spec.ts`).
- **Opening PowerPoint files (8b step 5).**
  - Home's "New Slides" opens Slides on a blank 16:9 deck (1920 × 1080). A new
    deck saves as `.glad`; Export writes PowerPoint. However it was started (Home,
    the shell's command palette), it is named as the shell's tab is, "Untitled presentation" in
    the interface language, so its first save suggests `Untitled presentation.glad`.
    Taking a template whole names a document that still has its untitled name after the
    template, as it does a design. Acceptance: `a new deck saves as Untitled
presentation.glad` (`e2e/web/design.spec.ts`), `a new Slides tab starts a named
16:9 deck` (`apps/web/tests/workspace-tabs.test.ts`), `taking a template renames only
an untitled document` (`packages/artboard/src/utils/take-template.test.ts`).
  - A `.pptx` opens in a Slides tab, in the Slides editor. What the editor cannot edit
    yet (`compatReasons`, [pptx-mapping.md](../pptx-mapping.md), Not yet editable: charts
    it cannot draw, SmartArt without a stored drawing, embedded objects, unknown
    objects, clips the browser cannot play, bevelled or vertical table cells) shows as
    its stored picture or a placeholder, and saving keeps it byte for byte while it is
    left alone. Layout and master placeholders are flattened on import.
  - PowerPoint operations preserve placement and references across structural edits.
    Ungroup composes the group transform and fill with each member (`Ungroup mirrors and turns a scaled member near a quarter turn`).
    Copy and paste use the open deck's size and order. Only the default text style goes
    into the style parser as the slide list grows
    (`copying slides reuses the deck size and order without parsing changing slide lists`).
    A linked slide outside the destination's slide list leaves with its last link
    (`deleting a pasted slide removes its private link target and layout chain`).
    Slide copies keep independent threads (`duplicate points the thread at the copy`),
    merging reviewers by account or, without one, name (`paste merges reviewers and renews thread ids`,
    `paste advances classic indexes by reviewer`). Removed shapes leave their threads on the slide
    (`deleting a group moves member comments to the slide`). Text changes preserve only existing
    paragraph effects (`setText keeps builds only for surviving paragraphs`).
  - The import gives the page back between slides (`yieldToMain`), both while the engine
    parses them (`openPptx`'s `betweenSlides`) and while they become pages, so a large deck
    never holds the window in one long task, and reports each slide done (`importPptx`'s
    `progress(n, count)`). Once it has run 250 ms, the editor shows "Opening slide {n} of
    {count}…" in the conversion progress box (without Cancel: the import cannot stop
    halfway) and tells the shell (`onOpeningProgress`) so its loading screen does not cover
    it; a small deck opens with the loading screen alone. Still on the page thread (a
    Worker is later work: the pictures and metafiles need the page). Acceptance:
    `importPptx gives the main thread back after each slide and reports it`
    (`packages/pptx-artboard/tests/import.test.ts`), `a long PowerPoint import shows the
slide it is on over the loading screen` (`packages/artboard/src/mount.test.ts`).
  - Every slide reads its layout and master again (placeholders, text styles, decoration
    shapes). Within one import, export, save or `openPptx`, the engine parses each such part once
    (`withParseMemo`, `packages/pptx-engine/src/glad/parse-memo.ts`, a GladOffice addition) and
    drops the trees when it ends: the akoka template, whose master carries large custom
    geometry, imported in 23 s and exported in 51 s at load 28, now 6.5 s and 6.1 s at load
    31 (2026-12-09).
    During a full read, slide numbers and internal links use the same presentation order
    (`opening a deck reads slide order once`).
    Acceptance: `a deck's layout and master are parsed once, not once per slide` and `the
memo keeps no tree after the read ends` (`packages/pptx-engine/tests/glad/parse-memo.test.ts`).
  - The shell draws a strip above the editor when the import changed how something
    looks: "Imported from PowerPoint. Some things look a little different." with
    **Details** (the report grouped by kind, with slide numbers; what the editor cannot
    edit yet is under "Charts (now pictures) and unsupported objects") and a close
    button. A deck that imports as it is gets no strip. Details also name the fonts the
    deck uses that the app has no face for ("Fonts shown in a similar font":
    PowerPoint's missing-font notice); Office fonts with a metric-compatible face
    (Calibri, Cambria, Arial, Times New Roman, Courier New) draw in that face and are
    not listed. A file the office converter turned into a presentation from another
    product's format names that product instead: "Imported from Keynote." (a `.key` in
    Slides), "Imported from Visio." (a `.vsdx` or `.vsd`) and "Imported from Publisher."
    (a `.pub`), the last two above the new design in Design ([viewers.md](../viewers.md),
    More formats), each followed by the same second sentence; the product name is not
    translated. The strip's accessible name names it too ("About this Visio file"; "About
    this PowerPoint file" otherwise). Above a design, Details give page numbers ("Pages 1
    and 3"), above a deck slide numbers whatever the source. A `.ppt` or `.odp` keeps the
    PowerPoint wording. Acceptance: `Office fonts
draw in metric-compatible faces; fonts the app lacks are named`
    (e2e/web/slides-import.spec.ts), `the strip names the product a converted file came
from` (`apps/web/tests/import-report.test.ts`), `a Keynote, Visio or Publisher import
reports the product it came from` (`packages/artboard/src/mount.test.ts`), `the region label
names the product a converted file came from`, `a design lists pages, a deck slides,
whatever the source` (`apps/web/tests/import-report.test.ts`), `a design converted from
Visio sends its import report to the shell`
    (`apps/web/tests/editor-runtime-import-report.test.ts`).
  - Opening a deck requests nothing from another origin (checked 2026-10-15 on the dev
    server, without the app's headers): linked pictures (`r:link`, or `r:embed` on an
    external relationship), linked video and audio, and an SVG picture whose own
    references point elsewhere load nothing. Acceptance: `an opened presentation
requests nothing from another origin` (`e2e/web/remote-content-privacy.spec.ts`).
  - **`.ppt` and `.odp`** open through the office converter's Impress module
    (`@gladoffice/office-convert`, [architecture.md](../architecture.md), The converter),
    loaded only when such a file is opened, and stay themselves, as Docs keeps a `.doc`
    (docs-format-entry.md) and as PowerPoint and Impress do: the deck keeps the file's
    id, name and handle, the tab is `x.ppt`, Save writes `x.ppt` (the deck's `.pptx`
    converted back), and Save As preselects `.ppt`. Like every PowerPoint file Slides
    rebuilds, its first save asks where, suggesting the file's own name; later saves
    write there. Keeping the format needs the converter to write it back here (asked
    while the editor mounts, at most 5 s): where it can only read it, the converted
    `.pptx` opens as a new file (`<name>.pptx`, a new id), so its first save asks where
    and the original stays as it was. While it converts, the editor shows the phase
    (downloading the converter with its percentage, starting it, converting) with
    Cancel, and tells the shell (`onOpeningProgress`) so its loading screen does not
    cover them. Cancelling fails the opening with "The presentation conversion was
    cancelled."; without the converter (not deployed, or the page is not cross-origin
    isolated) the opening fails with "Opening .ppt and .odp files needs the office
    converter, which is not available here.", both in the interface language; with no
    connection to download it, or a password on the file, it says that instead
    (architecture.md, The converter). `.key`
    opens the same way, always as a new `.pptx` ([viewers.md](../viewers.md), More formats).
    Recovery copies hold what Save writes (the `.ppt` or `.odp`, converted without the
    progress box), as Docs' recovery copies of a `.doc` do: a recovery copy is a file of
    its own name and format and reopens through the converter like the file itself,
    with every edit the format holds. Acceptance: `a .ppt opens through the converter
and keeps its name, id and format`, `a .ppt the converter cannot write back opens as a
new .pptx`, `a recovery capture of a .ppt is a .ppt that reopens with the edit`, `a
cancelled conversion fails the opening`, `without the converter a .ppt says so in the
interface language` (`packages/artboard/src/mount.test.ts`), and (E2E, with the
    converter, `e2e/web/slides-convert.spec.ts`) `a .ppt opens in Slides through the
converter`, `a .ppt edited and saved stays a .ppt and reopens with the edit`.
  - **Save as type** (a deck opened from a PowerPoint file, [shell.md](../shell.md), Save as
    type): the current PowerPoint package type (`.pptx`, `.pptm` or `.ppsx`), and,
    through the office converter, PowerPoint
    97–2003 Presentation (`.ppt`) and OpenDocument Presentation (`.odp`), with the
    converter caution. The last two are listed only when the converter can write them
    here (asked once while the editor mounts, at most 5 s); a deck saved as `.ppt` or
    `.odp` keeps saving in that format, and so does the tab the shell reopens on the
    saved file. The converter's download and conversion keep the save alive
    (`onProgress`); without the converter the save fails with the same message as
    opening. Save and Save As preserve the package type and extension of macro-enabled
    presentations and slide shows; selecting their native format never labels their
    unchanged package as `.pptx`. A `.pptm` also lists `.pptx`, written without the VBA
    project (`dropMacros`), with the macros notice when the deck holds macros; `.ppt` and
    `.odp` then add the macros caution, and Export › Project file (.glad) says the macros
    are not saved ([conversions.md](../conversions.md), 11). Export › PowerPoint of a slide show
    (`.ppsx`, `.ppsm`) is a presentation: its main part takes the presentation's content type.
    Acceptance: `a PowerPoint tab and Save As keep the
extension of its own file`, `a ppsx keeps its slideshow type when edited`, `a slide show exported
as PowerPoint is a presentation`,
    `Save as type offers .ppt and .odp only when the converter can
write them`, `saving as .ppt converts the deck and later saves keep .ppt`, `a .ppt
saved as .pptx keeps saving .pptx`, `a deck saved as .ppt reopens as a .ppt that keeps saving
.ppt` (`packages/artboard/src/mount.test.ts`).
  - **Saving.** A `.pptx` edited in Slides saves as `.pptx` **onto the original
    file** (pptx-mapping.md, Saving onto the original): untouched slides and elements
    keep their XML byte for byte, so masters, layouts, theme, charts, SmartArt, media and
    embedded objects survive; only what the user changed is rewritten. The first save
    asks where, suggesting the original name, so the original file is never overwritten
    unless the user picks it; later saves write there (user decision, 2026-10-09).
    Export still offers `.glad`, the lossless format.
    The last step of every PowerPoint save and export is the Office compatibility
    repair (architecture.md, Office compatibility on save); a conformant deck keeps its
    bytes.
  - Acceptance: `saving a pptx keeps untouched slides byte-identical`,
    `an unchanged deck saves every part unchanged`, `deleting and moving slides edits the
original deck`, `a changed element keeps its place in the stacking order`.
  - Page transitions are fade, push, zoom, wipe and split, PowerPoint's most used ones
    (split alone covered 304 of 776 slides in the local corpus); other kinds import as
    fade.
  - **One Slides editor** (user decision, 2026-10-10): it replaced GenOffice Slides,
    whose compatibility mode was deleted on 2026-10-11 with the owner's agreement once
    the corpus sweep sent no deck to it (the pptx engines stay). Every
    `parity/slides.md` row lands in this editor (`parity/slides-replacement.md`; parity
    with PowerPoint).
  - Protocol: editors send `{ type: 'import-report', compat, items }` once after
    mounting a `.pptx`.
- **Acceptance:**
  - `a template becomes a deck and exports a valid pptx`
  - `pptx corpus imports with a report and no crash`
  - `complex pptx lists what the editor cannot edit yet`
  - `placeholder-only deck opens in Slides`
  - `a pptx with features the editor cannot edit yet opens in Slides and lists them`
  - `a pptx edited in Slides saves as pptx after asking where`
  - `New Slides opens a blank deck in Slides`
  - `per-run text styles survive save and export`
  - `a deck shows a slide rail and speaker notes, and notes survive save`
  - `a deck exports as PowerPoint`
  - `export uses 6350 EMU per px`

### New slide menu

The New slide menu lists the deck's layouts, after a first group "From this template" that
adds a page of the template the deck was made from (owner decision, 2026-12-05);
design-editing.md, Layouts and placeholders (New slide with a layout, From this template).

### Choose a template (the empty deck)

Owner decision, 2026-12-05. An empty deck offers the template library over the canvas,
since Slides opens with no side panel (design.md, Template library in the editor).

- **When:** only while the deck is empty: one slide holding only empty placeholders (or
  master elements) and nothing else (`isEmptyDeck`, `utils/empty-page.ts`).- **What:** one line, "Or **Choose a template**" (`ChooseTemplatePill.svelte`,
  `components/canvas/`): one string, `'Or {button}'`, with the button `Choose a template`
  in it, so each language puts the button where its grammar wants it. The button opens the
  template library (`data-command="canvas.Choose a template"`). The pill carries
  `data-choose-template="slide"` or `"below"`.
- **Editor chrome, never the slide:** it is drawn over the canvas, never in the slide, so
  it is never in the thumbnails, an export, a print or the show. It never changes fit or
  zoom, follows zoom and scroll, is reachable from the keyboard, and uses theme tokens only.
- **Where** (`choosePlace`, `contentBottom`, `components/canvas/choose-template-place.ts`;
  screen px, so every zoom, scroll and screen size is measured as shown): in the free band
  between the lowest visible element (a turned element by its corners; hidden ones skipped;
  a background picture fills the slide, so it reaches the bottom edge) and the slide's
  bottom edge, when the 32 px pill fits there with a 12 px margin, so it covers no
  placeholder or picture; else in the grey area below the slide, when there is room; else
  nowhere (the rail's Templates button is still there). It is placed again on resize, zoom
  and scroll.
- Acceptance (`packages/artboard/src/components/canvas/choose-template-place.test.ts`):
  `the empty deck's Choose a template button sits over the slide without covering a
placeholder and changes no zoom`, `goes below the slide when the slide has no room, and
nowhere when neither has`, `measures a turned element by its corners and skips hidden
ones`, `counts a background picture as content down to the slide's bottom edge`; (`packages/artboard/src/components/library/TemplateLibrary.test.ts`) `the empty
deck's Or Choose a template shows only while the deck is empty`.

## Interactive slides (Alpha, owner decision, 2026-11-17)

During Present the audience (or the speaker) types a number into an input box on a slide,
and every calculated result that uses it recalculates at once: a price calculator, a
loan, a savings plan, a quick what-if.

- **Two elements, one place to add them.** In a deck, the Elements panel has an
  **Interactive** group with **Number input** and **Calculated result**. Website & App
  get the same **Calculated result** at the end of their Form controls group; their
  existing Number input is the input. Nothing else adds them (no ribbon, menu or toolbar
  button); they select, move, resize, rotate, group, duplicate, delete, undo and redo like
  every element.
- **Number input** is the form-control element (`type: 'form'`, `control: 'number'`,
  [website-app.md](website-app.md), Form controls), enabled in decks for this kind only.
  Its toolbar edits the **name** (`fieldName`: a letter or `_`, then letters, digits or
  `_`; unique among the document's number inputs; a bad or taken name is refused with a
  message and the old one kept), the **label**, the **default value** (`value`, a number;
  empty counts as 0), the **step** (positive, default 1) and optional **min** and
  **max** (`min`, `max`; the stepper stops there and a typed value is clamped to them in
  the calculation). A new input is named `input1`, `input2`, … (the first free one), with
  the default 0 (also the Website & App Number input). A duplicated or pasted number input
  takes the next free name. On a deck it starts with a 24 px font.
- **Calculated result** is a text box with a formula (`TextElement.calc`:
  `{ formula, decimals, prefix, suffix }`). It has a text box's font, size, weight,
  colour, alignment and effects; its text is not typed (double-click does not open text
  editing) but always the formula's value: the prefix, the number with `decimals` digits
  after the point (0–10, default 2) and its thousands grouped with commas, then the
  suffix (`¥`, `%`, ` kg`, …). The result's `text` is kept equal to the value over the
  inputs' defaults in the same undo step as any change to an input or a formula, so every
  still picture of the document (canvas, rail, thumbnails, PNG, JPG, SVG, PDF, print,
  PPTX) shows it without computing anything. A new result's formula is the name of the
  document's first number input, or empty.
  - **Formulas:** numbers, the names of the document's number inputs (on any slide: names
    are scoped per document), `+ - * /` (also typed as `− × ÷`), `%` (remainder),
    parentheses, the comparisons `< <= > >= == !=` (1 or 0), and the functions
    `round(x)` / `round(x, digits)`, `min(…)`, `max(…)`, `sum(…)`, `abs(x)` and
    `if(condition, then, else)`; at most 200 characters. Formulas are parsed by the
    shared safe expression evaluator `@gladoffice/platform/expression` (moved from the 3D
    recipes, which keep using it); nothing is ever executed (no `eval`, no `Function`).
    It loads only when the document has a result (or one is inserted).
  - **Errors:** an empty formula, a syntax mistake, an unknown name or function, a wrong
    argument count or a value that is not a finite number (a division by zero) makes the
    box show a dash (`—`), and the result toolbar shows a clear message under the
    formula field, naming the problem ("Unknown name “qty”", "The formula has a mistake
    near character 7", "The result is not a number").
- **Editing** shows every input with its default and every result computed from the
  defaults, live on the canvas as the toolbar changes them.
- **Present, the presenter view and the audience window:** inputs take typing and their
  stepper; every result on the slide updates on each input event. The typed values belong
  to the show: they start at the defaults whenever a show starts, carry across slides (a
  summary slide can use inputs from earlier slides), and the presenter view and the
  audience window share them (typing in either updates both). The next-slide preview uses
  the same values. While an input has the focus the show's keys (arrows, Space, Page
  keys, B, W, numbers, Home, End, …) do not fire; Escape leaves the input, and the next
  Escape ends the show as usual. A click or tap on an input never advances the slide. With the pen on, the ink layer covers the slide and takes the press, as for every other element.
- **Escape in full screen (Present; owner decision, 2026-11-17):**
  - Where the browser has the Keyboard Lock API (`navigator.keyboard.lock`, Chromium and
    Edge, only in full screen), the show locks Escape while it is full screen and unlocks
    it when it leaves full screen or ends. The page then sees the key: a short press
    while an input has the focus only leaves the input and the show stays full screen; a
    short press with no input focused ends the show, as now and as in PowerPoint (on the
    key's release, so that a held key never ends it). Holding Escape is the browser's own:
    it leaves full screen and the show goes on in the window.
  - Where Keyboard Lock is missing (Firefox, Safari) or the browser refuses
    the lock, Escape in real full screen is the browser's own: it ends the full screen and
    the page never sees the key. While an input has the focus that Escape is still the
    one that leaves the input: the input loses the focus and the show goes on in the
    window; the next Escape ends the show. With no input focused, leaving full screen
    ends the show.
  - The browser may take a moment to go full screen. A show, a video's Play full screen or a
    presenter view ended before that leaves the full screen as soon as it comes, so the editor
    never stays full screen without the shell's tabs (`PresentMode.controls.test.ts`: `a show
ended before the browser put it full screen leaves full screen when it comes`).
  - The lock is feature-detected and a refused lock never throws. The presenter view, the
    audience window and Present for websites and apps keep their own Escape; nothing
    else changes.
  - Only a top-level page may lock keys: the slides editor runs in a same-origin frame of
    the shell and asks through the top window's `navigator.keyboard`.
  - Acceptance:
    - `packages/artboard/src/components/show/escape-lock.test.ts`:
      `Escape in full screen: decisions with and without Keyboard Lock`.
    - `packages/artboard/src/components/show/calc-live.test.ts`:
      `leaving full screen while an input has the focus keeps the show`,
      `with Keyboard Lock a short Escape in an input keeps full screen and the next one ends the show`,
      `with Keyboard Lock holding Escape leaves full screen and keeps the show`,
      `the show unlocks Escape when it ends`,
      `a refused Keyboard Lock keeps the window behaviour`.
    - `e2e/web/interactive-slides.spec.ts`: `typing in Present updates the result` (Firefox
      and WebKit leave full screen on Escape);
      `Present asks for the Escape lock in full screen and releases it when the show ends`
      (Chromium only). A headless browser may grant the lock without holding the key back
      and does not leave full screen on a held key, so the held-key path is covered by the
      unit tests only.
- **Exports:**
  - PNG, JPG, SVG, PDF and print draw the inputs with their defaults and the results'
    stored text: still pictures of the defaults.
  - PPTX writes a number input as a text box with its fill, border, label and default
    value, and a result as its text box (the stored text); nothing is counted as left out.
  - HTML (deck, website, app, design; the zip folder and the single file; Present's
    frame for websites and apps) keeps them live: inputs are native
    `<input type="number">` with their `name`, `value`, `step`, `min` and `max`, and each
    result carries its parsed formula as JSON with its format and the defaults of the
    names it uses (`data-calc`), so a website's page computes without the other pages.
    One small constant inline script (the same text in every export, so the folder
    export moves it to `js/site.js` with the others) walks those trees on every input
    event and writes `textContent`: no `eval`, no `Function`, no HTML sinks, no remote
    loads, nothing that fails the export's CSP or Trusted Types. A page with no result has
    no such script. With JavaScript off the results show their defaults. In the exported
    deck, while an input has the focus the player's keys (arrows, Space, Page keys, Enter,
    Home, End, …) do not turn the slide, Escape leaves the input, and a click or tap on an
    input or its label never advances.
- **AI, CLI and MCP:** the design agent ops add and edit both elements (docs/spec/ai.md,
  Interactive elements), each change one undo step like every op.
- **Acceptance** (unit):
  - `packages/platform/tests/expression.test.ts`: `formulas add, multiply, divide and
group with parentheses`, `formulas call round, min, max, sum, abs and if`, `typed
minus, times and divide signs count as operators`, `a formula never runs code`,
    `errors carry a code and the place or name`.
  - `packages/artboard/src/calc/calc.test.ts`: `a result shows its formula over the
inputs' defaults`, `a result rounds to its decimals, groups thousands and adds its
prefix and suffix`, `a broken formula shows a dash and names the problem`, `results
follow an input's default in the same undo step`, `a typed value is clamped to the
input's min and max`, `input names are unique in a document`, `number inputs and
results save and reopen with their settings`.
  - `packages/artboard/src/components/panels/interactive.test.ts`: `deck Elements has an
Interactive group with Number input and Calculated result`, `website and app Form
controls add a Calculated result`, `design Elements has no interactive items`,
    `inserting an interactive element is one undo step`, `the number input toolbar edits
name, label, default, step, min and max and refuses a taken name`, `the result
toolbar edits the formula, decimals, prefix and suffix and shows the formula's error`,
    `a result's text does not open for typing`.
  - `packages/artboard/src/components/show/calc-live.test.ts`: `in the show an input
takes typing and its results update at once`, `values start at the defaults when a
show starts`, `show keys do not fire while an input has the focus`, `a click on an
input does not advance the slide`, `the presenter view and the audience window share
the typed values`.
  - exports (`packages/artboard/src/export/html/calc.test.ts`,
    `packages/pptx-artboard` tests): `PNG, PDF and SVG draw the defaults`, `PPTX writes a
number input as a text box with its value and a result as its text`, `the HTML export
keeps results live with one constant inline script`, `the live script uses no eval,
Function or HTML sink and loads nothing`, `a website page computes with the defaults of
inputs on other pages`, `a page without a result has no calc script`, `the exported deck's
keys do not fire while an input has the focus`.
  - E2E (Chromium, `e2e/web/interactive-slides.spec.ts`): `inserts a number input and a
calculated result in a deck`, `typing in Present updates the result`, `PDF and PPTX
exports show the defaults`, `the HTML export updates the result as you type`,
    `undo and redo insert and edit interactive elements`.
