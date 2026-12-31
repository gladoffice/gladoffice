<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors

Every editor implements the contract in [architecture.md](architecture.md). It shows the
shared File menu, follows the theme and language live, and hides AI controls until a
provider is configured.

The image editor (the standalone Image kind and **Edit image** on any picture's
right-click menu in every editor) is specified in [image-editor.md](image-editor.md).

This spec is split into parts under [editors/](editors/). Every section keeps its
heading and its acceptance test names; the anchors below keep old links to this file working.

- [Editors: Document (Docs)](editors/document.md)
  - <a id="document-docs-docx"></a>[Document (Docs, `.docx`)](editors/document.md#document-docs-docx)
    - <a id="docs-ui-phase-6b"></a>[Docs UI (phase 6b)](editors/document.md#docs-ui-phase-6b)
- [Editors: Spreadsheet (Sheets)](editors/spreadsheet.md)
  - <a id="spreadsheet-sheets-xlsx"></a>[Spreadsheet (Sheets, `.xlsx`)](editors/spreadsheet.md#spreadsheet-sheets-xlsx)
    - <a id="sheets-chrome-phase-7"></a>[Sheets chrome (phase 7)](editors/spreadsheet.md#sheets-chrome-phase-7)
- [Editors: Presentation (Slides)](editors/presentation.md)
  - <a id="presentation-slides"></a>[Presentation (Slides)](editors/presentation.md#presentation-slides)
- [Editors: PDF](editors/pdf.md)
  - <a id="pdf-pdf"></a>[PDF (`.pdf`)](editors/pdf.md#pdf-pdf)
    - <a id="pdf-ribbon-and-adding-pages-owner-decisions-2026-11-02"></a>[PDF ribbon and adding pages (owner decisions, 2026-11-02)](editors/pdf.md#pdf-ribbon-and-adding-pages-owner-decisions-2026-11-02)
    - <a id="pdf-status-bar-zoom-group-owner-request-2026-11-09"></a>[PDF status bar zoom group (owner request, 2026-11-09)](editors/pdf.md#pdf-status-bar-zoom-group-owner-request-2026-11-09)
    - <a id="docs-and-sheets-status-bar-icons-and-zoom-group-owner-request-2026-11-09"></a>[Docs and Sheets status bar icons and zoom group (owner request, 2026-11-09)](editors/pdf.md#docs-and-sheets-status-bar-icons-and-zoom-group-owner-request-2026-11-09)
- [Editors: Design](editors/design.md)
  - <a id="design-glad"></a>[Design (`.glad`)](editors/design.md#design-glad)
    - <a id="rich-text-phase-8a"></a>[Rich text (phase 8a)](editors/design.md#rich-text-phase-8a)
- [Editors: Design, tables, icons, charts, media and embeds](editors/design-objects.md)
  - <a id="tables-slides-p1-schema-3"></a>[Tables (Slides P1, schema 3)](editors/design-objects.md#tables-slides-p1-schema-3)
  - <a id="icons-stylepick-step-2"></a>[Icons (stylepick step 2)](editors/design-objects.md#icons-stylepick-step-2)
  - <a id="charts-slides-p1-schema-3"></a>[Charts (Slides P1, schema 3)](editors/design-objects.md#charts-slides-p1-schema-3)
  - <a id="video-and-audio-slides-p1-schema-3"></a>[Video and audio (Slides P1, schema 3)](editors/design-objects.md#video-and-audio-slides-p1-schema-3)
  - <a id="background-music-design-website--app-slides-owner-decision-2026-11-11"></a>[Background music (Design, Website & App, Slides; owner decision, 2026-11-11)](editors/design-objects.md#background-music-design-website--app-slides-owner-decision-2026-11-11)
  - <a id="embeds-design-website--app-slides-owner-decision-2026-11-03"></a>[Embeds (Design, Website & App, Slides; owner decision, 2026-11-03)](editors/design-objects.md#embeds-design-website--app-slides-owner-decision-2026-11-03)
- [Editors: Design, editing and the canvas](editors/design-editing.md)
  - <a id="editing-additions-slides-p2-2026-10-10"></a>[Editing additions (Slides P2, 2026-10-10)](editors/design-editing.md#editing-additions-slides-p2-2026-10-10)
  - <a id="layouts-and-placeholders-slides-p2"></a>[Layouts and placeholders (Slides P2)](editors/design-editing.md#layouts-and-placeholders-slides-p2)
  - <a id="slide-master-view-slides-p2"></a>[Slide Master view (Slides P2)](editors/design-editing.md#slide-master-view-slides-p2)
    - <a id="masters-derived-from-the-decks-design-owner-request-2026-11-09"></a>[Masters derived from the deck's design (owner request, 2026-11-09)](editors/design-editing.md#masters-derived-from-the-decks-design-owner-request-2026-11-09)
  - <a id="slides-rail-and-views-slides-p2"></a>[Slides rail and views (Slides P2)](editors/design-editing.md#slides-rail-and-views-slides-p2)
  - <a id="bullets-and-numbering-slides-p3"></a>[Bullets and numbering (Slides P3)](editors/design-editing.md#bullets-and-numbering-slides-p3)
  - <a id="text-direction-and-columns-slides-p3"></a>[Text direction and columns (Slides P3)](editors/design-editing.md#text-direction-and-columns-slides-p3)
  - <a id="text-box-options-slides-p3"></a>[Text box options (Slides P3)](editors/design-editing.md#text-box-options-slides-p3)
  - <a id="resizing-a-text-box-design-website--app-slides"></a>[Resizing a text box (Design, Website & App, Slides)](editors/design-editing.md#resizing-a-text-box-design-website--app-slides)
  - <a id="selecting-inside-groups-design-website--app-slides"></a>[Selecting inside groups (Design, Website & App, Slides)](editors/design-editing.md#selecting-inside-groups-design-website--app-slides)
  - <a id="group-and-ungroup-design-website--app-slides"></a>[Group and ungroup (Design, Website & App, Slides)](editors/design-editing.md#group-and-ungroup-design-website--app-slides)
  - <a id="layers-panel-design-website--app-slides"></a>[Layers panel (Design, Website & App, Slides)](editors/design-editing.md#layers-panel-design-website--app-slides)
  - <a id="canvas-performance-design-website--app-slides"></a>[Canvas performance (Design, Website & App, Slides)](editors/design-editing.md#canvas-performance-design-website--app-slides)
  - <a id="the-canvas-stays-where-it-is-design-website--app-slides"></a>[The canvas stays where it is (Design, Website & App, Slides)](editors/design-editing.md#the-canvas-stays-where-it-is-design-website--app-slides)
  - <a id="status-bar-zoom-group-design-website--app-slides"></a>[Status bar zoom group (Design, Website & App, Slides)](editors/design-editing.md#status-bar-zoom-group-design-website--app-slides)
  - <a id="canvas-scrollbars-design-website--app-slides-video"></a>[Canvas scrollbars (Design, Website & App, Slides, Video)](editors/design-editing.md#canvas-scrollbars-design-website--app-slides-video)
  - <a id="canvas-navigation-a-middle-button-drag-pans-and-never-pastes-design-website--app-slides-whiteboard"></a>[Canvas navigation: a middle-button drag pans and never pastes (Design, Website & App, Slides, Whiteboard)](editors/design-editing.md#canvas-navigation-a-middle-button-drag-pans-and-never-pastes-design-website--app-slides-whiteboard)
  - <a id="powerpoint-and-canva-habits-on-the-canvas-design-website--app-slides-video"></a>[PowerPoint and Canva habits on the canvas (Design, Website & App, Slides, Video)](editors/design-editing.md#powerpoint-and-canva-habits-on-the-canvas-design-website--app-slides-video)
  - <a id="draw-tab-design-website--app-slides"></a>[Draw tab (Design, Website & App, Slides)](editors/design-editing.md#draw-tab-design-website--app-slides)
  - <a id="annotate-for-ai-design-website--app-slides"></a>[Annotate for AI (Design, Website & App, Slides)](editors/design-editing.md#annotate-for-ai-design-website--app-slides)
  - <a id="font-width-and-variable-axes-design-website--app-slides"></a>[Font width and variable axes (Design, Website & App, Slides)](editors/design-editing.md#font-width-and-variable-axes-design-website--app-slides)
- [Editors: Design, text and shape formatting](editors/design-formatting.md)
  - <a id="text-highlight-slides-p3"></a>[Text highlight (Slides P3)](editors/design-formatting.md#text-highlight-slides-p3)
  - <a id="comments-slides-p3"></a>[Comments (Slides P3)](editors/design-formatting.md#comments-slides-p3)
  - <a id="find-and-replace-slides-p3"></a>[Find and Replace (Slides P3)](editors/design-formatting.md#find-and-replace-slides-p3)
  - <a id="context-menus-slides-p2"></a>[Context menus (Slides P2)](editors/design-formatting.md#context-menus-slides-p2)
  - <a id="picture-and-texture-fill-slides-p3"></a>[Picture and texture fill (Slides P3)](editors/design-formatting.md#picture-and-texture-fill-slides-p3)
  - <a id="shades-and-procedural-textures-design-website--app-slides"></a>[Shades and procedural textures (Design, Website & App, Slides)](editors/design-formatting.md#shades-and-procedural-textures-design-website--app-slides)
  - <a id="pattern-fill-group-fill-and-bevel-slides-p3"></a>[Pattern fill, group fill and bevel (Slides P3)](editors/design-formatting.md#pattern-fill-group-fill-and-bevel-slides-p3)
  - <a id="themes-slides-p3"></a>[Themes (Slides P3)](editors/design-formatting.md#themes-slides-p3)
  - <a id="wordart-slides-p3"></a>[WordArt (Slides P3)](editors/design-formatting.md#wordart-slides-p3)
  - <a id="shape-styles-slides-p3"></a>[Shape Styles (Slides P3)](editors/design-formatting.md#shape-styles-slides-p3)
  - <a id="gradient-variations-slides-p3"></a>[Gradient variations (Slides P3)](editors/design-formatting.md#gradient-variations-slides-p3)
  - <a id="shape-outline-slides-p3"></a>[Shape outline (Slides P3)](editors/design-formatting.md#shape-outline-slides-p3)
  - <a id="drawn-and-compound-lines-stylepick-step-3"></a>[Drawn and compound lines (stylepick step 3)](editors/design-formatting.md#drawn-and-compound-lines-stylepick-step-3)
- [Editors: Design, styles, colours and pictures](editors/design-styles.md)
  - <a id="changing-design-items-design-and-slides"></a>[Changing design items (Design and Slides)](editors/design-styles.md#changing-design-items-design-and-slides)
  - <a id="start-blank-in-a-style-design-and-slides"></a>[Start blank in a style (Design and Slides)](editors/design-styles.md#start-blank-in-a-style-design-and-slides)
  - <a id="design-panel-design-and-slides"></a>[Design panel (Design and Slides)](editors/design-styles.md#design-panel-design-and-slides)
  - <a id="light-and-dark-colours-design-and-slides-exported-websites-and-apps"></a>[Light and dark colours (Design and Slides; exported websites and apps)](editors/design-styles.md#light-and-dark-colours-design-and-slides-exported-websites-and-apps)
  - <a id="style-picker-template-gallery"></a>[Style picker (template gallery)](editors/design-styles.md#style-picker-template-gallery)
  - <a id="library-pictures-design-and-slides"></a>[Library pictures (Design and Slides)](editors/design-styles.md#library-pictures-design-and-slides)
  - <a id="svg-assets-design-slides-website--app-video"></a>[SVG assets (Design, Slides, Website & App, Video)](editors/design-styles.md#svg-assets-design-slides-website--app-video)
  - <a id="shape-and-picture-effects-slides-p3"></a>[Shape and picture effects (Slides P3)](editors/design-styles.md#shape-and-picture-effects-slides-p3)
  - <a id="picture-filters-design-website--app-slides"></a>[Picture filters (Design, Website & App, Slides)](editors/design-styles.md#picture-filters-design-website--app-slides)
  - <a id="pictures-cut-to-a-shape-design-and-slides"></a>[Pictures cut to a shape (Design and Slides)](editors/design-styles.md#pictures-cut-to-a-shape-design-and-slides)
- [Editors: Design, slide features and slide shows](editors/design-slide-tools.md)
  - <a id="header-and-footer-slides-p3"></a>[Header and Footer (Slides P3)](editors/design-slide-tools.md#header-and-footer-slides-p3)
  - <a id="slide-timings-slides-p3"></a>[Slide timings (Slides P3)](editors/design-slide-tools.md#slide-timings-slides-p3)
  - <a id="motion-paths-slides-p3"></a>[Motion paths (Slides P3)](editors/design-slide-tools.md#motion-paths-slides-p3)
  - <a id="by-paragraph-builds-slides-p3"></a>[By Paragraph builds (Slides P3)](editors/design-slide-tools.md#by-paragraph-builds-slides-p3)
  - <a id="remove-background-slides-p3"></a>[Remove Background (Slides P3)](editors/design-slide-tools.md#remove-background-slides-p3)
  - <a id="smartart-slides-p3"></a>[SmartArt (Slides P3)](editors/design-slide-tools.md#smartart-slides-p3)
  - <a id="equations-slides-p3"></a>[Equations (Slides P3)](editors/design-slide-tools.md#equations-slides-p3)
  - <a id="zoom-slides-p3"></a>[Zoom (Slides P3)](editors/design-slide-tools.md#zoom-slides-p3)
  - <a id="morph-slides-p3"></a>[Morph (Slides P3)](editors/design-slide-tools.md#morph-slides-p3)
  - <a id="present-button-and-its-menu-slides"></a>[Present button and its menu (Slides)](editors/design-slide-tools.md#present-button-and-its-menu-slides)
  - <a id="custom-slide-shows-slides-p3"></a>[Custom slide shows (Slides P3)](editors/design-slide-tools.md#custom-slide-shows-slides-p3)
  - <a id="slide-show-tools-slides-p2"></a>[Slide show tools (Slides P2)](editors/design-slide-tools.md#slide-show-tools-slides-p2)
- [Editors: Design, animation and video export](editors/design-animation.md)
  - <a id="emphasis-and-exit-animations-slides-p2"></a>[Emphasis and exit animations (Slides P2)](editors/design-animation.md#emphasis-and-exit-animations-slides-p2)
  - <a id="animate-panel-design-and-slides"></a>[Animate panel (Design and Slides)](editors/design-animation.md#animate-panel-design-and-slides)
  - <a id="auto-animate-design-and-slides"></a>[Auto-animate (Design and Slides)](editors/design-animation.md#auto-animate-design-and-slides)
  - <a id="count-up-design-and-slides"></a>[Count up (Design and Slides)](editors/design-animation.md#count-up-design-and-slides)
  - <a id="video-and-animated-gif-export-design-and-slides"></a>[Video and animated GIF export (Design and Slides)](editors/design-animation.md#video-and-animated-gif-export-design-and-slides)
- [Editors: Design, more Slides features](editors/design-slides-more.md)
  - <a id="paragraph-controls-slides-p2"></a>[Paragraph controls (Slides P2)](editors/design-slides-more.md#paragraph-controls-slides-p2)
  - <a id="format-background-slides-p2"></a>[Format Background (Slides P2)](editors/design-slides-more.md#format-background-slides-p2)
  - <a id="print-slides-p2"></a>[Print (Slides P2)](editors/design-slides-more.md#print-slides-p2)
  - <a id="schema-3-vertical-alignment-and-hidden-slides-8b-step-6"></a>[Schema 3: vertical alignment and hidden slides (8b step 6)](editors/design-slides-more.md#schema-3-vertical-alignment-and-hidden-slides-8b-step-6)
  - <a id="check-spelling-and-translate-slide-slides-ai"></a>[Check spelling and Translate slide (Slides, AI)](editors/design-slides-more.md#check-spelling-and-translate-slide-slides-ai)
  - <a id="my-templates-slides"></a>[My templates (Slides)](editors/design-slides-more.md#my-templates-slides)
  - <a id="powerpoint-keys-font-sizes-and-theme-colours-slides"></a>[PowerPoint keys, font sizes and theme colours (Slides)](editors/design-slides-more.md#powerpoint-keys-font-sizes-and-theme-colours-slides)
- [Editors: Sheets on screen](editors/spreadsheet-screen.md)
- [Editors: Website & App design](editors/website-app.md)
  - <a id="website--app-design-glad-kind-site-or-app"></a>[Website & App design (`.glad`, kind `site` or `app`)](editors/website-app.md#website--app-design-glad-kind-site-or-app)
    - <a id="auto-layout-and-breakpoints-websites"></a>[Auto layout and breakpoints (websites)](editors/website-app.md#auto-layout-and-breakpoints-websites)
- [Editors: Code & Text](editors/code-text.md)
  - <a id="code--text"></a>[Code & Text](editors/code-text.md#code--text)

## Music (`.gladmusic`)

The music editor (phase 1: notation, chords, a synthesizer, WAV export and AI editing
through the same undoable operations) is specified in [music.md](music.md).

## Zoom keys

Owner request, 2026-11-20. The editors in the shell page with a canvas or a score (Music,
the image editor, SVG) take the zoom keys of the artboard and PDF editors from one
shared module, `@gladoffice/ui/zoom-keys`:

- Ctrl/⌘+= (or +) zooms in, Ctrl/⌘+− zooms out, Ctrl/⌘+0 is Fit width & height,
  Ctrl/⌘+Alt+0 Fit width and Ctrl/⌘+Alt+1 100 % (`zoomKey`). They match the key too and
  the key code (`Equal`, `Minus`, `NumpadAdd`, `NumpadSubtract`, `Digit0`, `Numpad0`,
  `Digit1`, `Numpad1`), so any keyboard layout works; plain keys are never zoom keys.
- The input method keeps its keys during conversion (`Composition leaves zoom unchanged`).
- They work wherever focus is in the editor, or on nothing (the page's body), but not
  while the editor is hidden behind another tab, in a modal dialog or in a field (an
  input, a select, a text area or editable content: the shared `isEditableTarget`), which
  keeps its keys (`editorZoomKey`). An editor reads them on the window's way down
  (capture), so no control that keeps its keys on their way up swallows them, and
  prevents the default, so the browser never zooms the page.
- They load with the zoom group: `ZoomGroup.svelte` re-exports them, and these editors
  import the group after their first open, so no first open grows (quality.md, Budgets);
  for the moment before it is there, no zoom key acts.
- Ctrl/⌘+wheel (a trackpad pinch arrives as Ctrl+wheel) zooms over the canvas or the
  score as each editor's spec says.
- At 100 % the artboard canvas puts the page on whole device pixels (build 25: the 45 px bar
  made the canvas an odd number of pixels tall and centred the page half a pixel off), so it
  draws as sharp as its PNG export (`at 100 % the page sits on whole device pixels, as sharp
as its export`, `packages/artboard/src/store/editorStore.test.ts`; E2E
  `ornament-tiling.spec.ts`).

## Keyboard shortcuts button

Owner request, 2026-11-20. Every editor that lists its keyboard shortcuts opens the list
from one button, in one place, with one look:

- **The button** is `@gladoffice/ui/svelte/ShortcutsButton.svelte`: the lucide Keyboard
  icon, named "Keyboard shortcuts", its tooltip the name and the key that opens the list
  ("Keyboard shortcuts (?)"; Docs, where `?` is typed text, says Ctrl+/ or ⌘/). It is the
  last control before the zoom group's Zoom out (−) in the editor's bottom bar (where an
  editor has the view tools, Hand and Zoom, they come between it and Zoom out): the status
  bar of Design, Website & App, Slides and Video (where Present follows it, so Present is the
  last control before Zoom out; owner request, 2026-11-27), the image editor, Music,
  Docs, Sheets and PDF, and SVG's zoom bar. It carries `data-shortcuts-button`. Where no key
  opens the list (Sheets and PDF: `?` is typed text in a cell or a form field, and Excel and
  Acrobat give the list no key), the tooltip is the name alone. PDF's status bar is 28 px
  high, so there the button takes the bar's own 20 px icon-button size. Audio has its zoom
  group in the toolbar, so there the button is the toolbar's, in its button size, before Zoom
  out (and a More menu row when the group folds), and `?` on the editor opens the list. Code &
  Text has no zoom: the button is the status bar's last control, 20 px as PDF's, with no key
  (`?` is typed text).
- **The list** is `@gladoffice/ui/svelte/ShortcutsDialog.svelte`, the design editor's
  layout: a modal `<dialog>` in the shared dialog frame titled "Keyboard shortcuts", the
  groups in two columns (one on a phone), each group's name small and upper-case, each row
  its name at the start and its keys in key caps at the end, a long name wrapping beside
  its keys; an optional note under the groups (the design editor's "On a Mac, use ⌘ for
  Ctrl and ⌥ for Alt.", which keeps its ⌘ and ⌥ on every system: the Windows key-name
  rewrite skips it) and an
  optional filter field above them (Docs, whose list is long). It carries
  `data-shortcuts-dialog`. Each editor gives only its rows, in its own strings, as before.
- The list loads when first opened, never in an editor's first open; the button is a few
  hundred bytes in the editors' shared `FileMenu` chunk (quality.md, Budgets).
- No menu holds the list any more (Docs' File menu and SVG's Help menu lose their entry);
  each editor's key (`?`, Docs' Ctrl/⌘+/) still opens it, and command search points at
  its button (command-search.md).
- **Sheets and PDF** (owner decision, 2026-11-20) list only the keys they really handle,
  each row checked by a test against the code that binds it: Sheets against its own key
  tables (`global-shortcuts.ts`, `excel-format-shortcuts.ts`, `excel-shortcuts.ts`), the
  shell's keys and Univer's shortcut registrations; PDF against its key handlers
  (`hooks/keyboardShortcuts.ts`, `view/keyboard-navigation.ts`,
  `editor/hooks/editorKeyboardShortcuts.ts`) and the shell's keys. Their rows' names and
  group titles are a dictionary of their own, loaded with the list
  (`apps/sheets/src/chrome/shortcuts/`, `apps/pdf/src/app/shortcuts/`); a name the editor
  already translates is reused. Sheets shows the keys of where it runs: Alt+Page Down / Up
  for the next and previous sheet in a browser tab, Ctrl+Page Down / Up in the app, and the
  keys Excel for Mac adds only on a Mac.
- **F6** (owner request, 2026-11-22): every list has the row "Move between the top bar and
  the editor" with F6 and Ctrl+F6 (⌃F6 on a Mac), the shell's key between the top bar and the
  open editor (`REGION_KEYS`, `@gladoffice/ui/region-keys`; accessibility.md, No trap). It is
  in the editor's own strings, beside its Search commands row.
- **Code & Text and Audio** (owner decision, 2026-12-07) have the list too, so their
  shortcut-only keys are commands in command search (command-search.md). Each keeps one flat
  key table (`apps/code/src/shortcut-rows.ts`, `apps/audio/src/shortcut-rows.ts`; keys in Mac
  notation, a row's `mac` keys where a Mac binds others, as CodeMirror's Redo, Select line and
  Tab focus mode), shown in the dialog's two columns and listed by command search through
  `@gladoffice/ui/shortcut-table`. Code & Text lists a choice of CodeMirror's keys (Find next
  and previous, the line and cursor keys, indent, comment, matching bracket, Tab focus mode),
  Audio every key its editor handles (docs/spec/audio.md, Keys). The names are in each editor's
  own dictionary. Help's keyboard pages list them too (`@gladoffice/code/shortcut-list`,
  `@gladoffice/audio/shortcut-list`; owner decision, 2026-12-08).
- **Subtitles** has it as Audio does: its button is in the toolbar, `?` opens the list too, and
  the key table is `apps/subtitles/src/shortcut-rows.ts`. Help's keyboard page lists it
  (`@gladoffice/subtitles/shortcut-list`). Acceptance: `every Subtitles shortcut row is a key the editor handles`
  (`apps/subtitles/tests/shortcut-rows.test.ts`).
- Editors with no shortcuts list (the 3D editor, the viewers) get no button until the owner
  decides.
- **The same list for Help** (owner decision, 2026-12-01; help-site.md, Guide pages). Each
  editor with a list exports `shortcutList(lang)` from a `shortcut-list` module of its package
  (`@gladoffice/pdf/shortcut-list`, `@gladoffice/artboard/shortcut-list` with the document
  kind, `@gladoffice/image-editor/shortcut-list`, `@gladoffice/svg/shortcut-list`,
  `@gladoffice/music/shortcut-list`; Docs and Sheets, which have no `exports` map,
  `apps/docs/src/shortcut-list.ts` and `apps/sheets/src/chrome/shortcuts/shortcut-list.ts`):
  the groups and rows the dialog shows in that language, on this system, from the same
  tables, dictionaries and key formatter, loading the dictionaries with plain imports so the
  Help data step can run it under Bun (its preload stubs Vite's `import.meta.glob`, which a
  few string modules call at load). SVG's dialog and its list share one function
  (`components/ShortcutsModal/groups.ts`, `shortcutGroups`). Acceptance
  (`apps/styles-site/tests/help-guides.test.ts`): `a shortcuts page lists every row of the
app's own list, with Windows and Linux and Mac keys`, which counts each list's rows against
  the editor's own table.

Acceptance: (`packages/ui/tests/shortcuts.test.ts`) `the shortcuts button names the list
and its key`, `the shortcuts button with no key shows its name alone`, `the shortcuts dialog shows each group's rows with their keys`, `the
shortcuts dialog filters rows by name or keys`, `the shortcuts dialog closes from its close
button and Escape`; (`packages/artboard/src/components/dialogs/shortcuts-note.test.ts`) `the
footer keeps the Mac symbols ⌘ and ⌥ off a Mac`; each editor's status bar test `the shortcuts button is the last control
before Zoom out` (Sheets and PDF: `… and opens the list`; Design, Website & App, Slides and
Video: `Present follows the shortcuts button and is the last control before Zoom out`); (`apps/sheets/tests/shortcut-rows.test.ts`)
`every Sheets shortcut row is a key Sheets binds`, `the Sheets list shows the browser's or the
app's sheet keys`; (`apps/pdf/tests/app/shortcut-rows.test.ts`) `every PDF shortcut row is a key
the PDF editor handles`; (`apps/code/tests/shortcut-rows.test.ts`) `every Code & Text shortcut
row is a key the editor binds`, `the shortcuts button is the status bar’s last control and opens
the list`; (`apps/audio/tests/shortcut-rows.test.ts`) `every Audio shortcut row is a key the
editor handles`, `the shortcuts button is the last control before Zoom out and opens the list`.

Acceptance (`packages/ui/tests/zoom-keys.test.ts`): `zoom keys: Ctrl+=, Ctrl+−, Ctrl+0,
Ctrl+Alt+0 and Ctrl+Alt+1 by key or key code`, `zoom keys: a field keeps them, a button
does not`, `editor zoom keys: inside the editor or on the page's body,
not another part of the page, a hidden editor or a modal dialog`.

## View tools

Owner decision, 2026-11-23 (item 8). The image editor and SVG keep their view tools, Hand
and Zoom, in the bottom bar's zoom group instead of the left tool bar: one shared component,
`@gladoffice/ui/svelte/ViewTools.svelte`, between the Keyboard shortcuts button and Zoom out.

- **Hand** and **Zoom** are icon buttons (`data-view-tool="hand"`, `data-view-tool="zoom"`),
  pressed (`aria-pressed`) while that tool is the current one; a click chooses the tool, as
  its key (H, Z) does. Zoom is also a menu button (`aria-haspopup="menu"`, `aria-expanded`
  while its menu is open; owner decision, 2026-11-23): command search finds not Zoom but its
  menu's **Zoom in** and **Zoom out** (`commands.zoomIn` and `commands.zoomOut`, the rows'
  `data-command`; the image editor's `image.zoomTool.in`/`.out`, SVG's `svg.zoomTool.in`/`.out`),
  whose Run chooses the Zoom tool in that mode and closes the menu (command-search.md, Menu
  buttons' rows). Hand stays a command (`commands.hand`). Their tooltips name the tool and its key. Zoom's accessible name and
  tooltip are **Zoom tool** ("Zoom tool (Z)"), never "Zoom", which is the zoom slider's name
  beside it (accessibility fix, 2026-11-23; the image editor's `zoomToolButton`, SVG's
  `shortcuts.zoomTool`).
- **Zoom's menu:** a press held 350 ms opens a small menu at that moment, from the shared
  press logic (`@gladoffice/ui/press-menu`, as the image editor's rail flyouts): **Zoom
  in** and **Zoom out** (`data-view-zoom-mode`), the Zoom tool's mode; releasing on one
  chooses it, releasing on the button chooses the Zoom tool and keeps the menu open. A
  right-click or ArrowDown on the button opens it too; the arrow keys move in it, Escape
  closes it and gives the focus back. It is the shared menu surface (`gladoffice-menu`),
  placed by the shared menu helper (`menuAt`), so it opens upward from a bottom bar and
  stays in the window. In the Zoom out mode a click with the Zoom tool zooms out (Alt: in)
  and the button shows the zoom-out icon.
- The component knows no editor: the current tool, the mode, the labels, the tooltips and
  the actions come in as props. It loads beside the zoom group, after each editor's first
  open, as a chunk of its own that only the image editor and SVG Vector fetch (the zoom group
  does not re-export it, so the other editors' first opens do not carry it).

Acceptance (`packages/ui/tests/view-tools.test.ts`): `the view tools show Hand and Zoom,
the current one pressed, and a click chooses it`, `a long press on Zoom opens its menu and
a release on Zoom out sets the mode`, `the zoom menu moves with the arrow keys and Escape
closes it and focuses Zoom`.

## Canvas scrollbars

Owner request, 2026-11-24. The editors whose canvas pans by moving the page rather than
by a scrolling box (Design, Website & App, Slides and Video on the artboard canvas, the image
editor and SVG Vector) show a horizontal and a vertical scrollbar over the canvas, as
Photoshop, Figma and Illustrator do. One shared component draws them,
`@gladoffice/ui/svelte/CanvasScrollbars.svelte`, with its arithmetic in
`@gladoffice/ui/canvas-scroll`; it knows no editor: the canvas's size, the page's box on
screen, the margin and a pan callback come in as props. (Docs, Sheets, PDF and Music
scroll a real box and keep the browser's own scrollbars.)

- **The scrollable area**, on each axis: the page on screen (the picture, the artboard,
  the slide or the frame; a website's preview width while it is previewed) with the editor's
  fit margin around it (56 px on the artboard canvas, which is also where the wheel stops a
  long page; 24 px for Video and the image editor; 56 px in SVG Vector), joined with the part
  of the canvas in view, so a page panned far away can always be scrolled back.
- **When a bar shows:** an axis has its bar only while the page is not wholly in view along
  it (zoomed in, or panned partly away); a page fitted whole shows none (a long web page
  fitted by its width only the vertical one). The bars are always drawn while they apply,
  not faded in on scrolling, the same in all six editors and on every system.
- **The thumb** is the view's share of the area (never shorter than 24 px) at the view's
  place in it, and follows every zoom and pan (the wheel, a pinch, the Hand tool, Space-drag,
  a fit, the zoom group). **Dragging it** pans the canvas the area's length for the track's
  length, the area taken as it was at the press, so the thumb stays under the pointer and
  stops at the area's ends. **A click on the track** beside the thumb pages one view (less a
  tenth, so a strip stays in view) towards the pointer, not past the area's end.
- **Where:** the vertical bar along the canvas's inline end (the left in a right-to-left
  language, where a browser puts its own), the horizontal one along its bottom, each a 10 px
  band inside the canvas; where both show, the horizontal one stops short of the vertical one.
  The horizontal thumb keeps the screen's direction in every language: the canvas is never
  mirrored, so its left end is the page's left. The bars sit over the page but under the
  canvas's panels, cards and dialogs (the image editor's dialog cards, SVG Vector's zoom
  widget, which floats 14 px clear of the edges); the artboard's rulers are drawn just outside
  the page and move with it, so a bar never covers them.
- **Look:** a rounded thumb in the theme's tokens (`--text-secondary` mixed with
  transparency; darker on hover and while dragged) on a track that shows faintly on hover,
  both with the pointer cursor; light and dark follow the theme.
- **Touch:** the bars show only where a fine pointer (a mouse or a trackpad) exists
  (`(any-pointer: fine)`); a touch-only device pans with a finger, as its own scrolling does,
  and shows none.
- **Accessibility:** the bars are a mouse affordance: hidden from assistive technology
  (`aria-hidden`) and no tab stop; the keyboard pans as before. A press, click, double-click or
  right-click on a bar never reaches the canvas (no marquee, no deselection, no context menu);
  a middle-button drag and the wheel over a bar still pan the canvas.
- Nothing of them prints, exports or is stored: they are chrome, not the document.
- The component (about 1.5 KB Brotli with its style) is in no first open: each editor imports
  it dynamically where it places it (`{#await}`), so it loads right after the canvas first
  shows and every first open stays within its budget (quality.md, Budgets).

Acceptance (`packages/ui/tests/canvas-scroll.test.ts`): `canvas scroll: no bar on an axis
where the page is wholly in view`, `canvas scroll: the area is the page and its margin
joined with the view`, `canvas scroll: the thumb is the view's share at the view's place,
never shorter than its minimum`, `canvas scroll: a thumb drag pans the area per track
length and stops at its ends`, `canvas scroll: a track click pages a view less a tenth
towards the pointer`; (`packages/ui/tests/canvas-scrollbars.svelte.test.ts`) `canvas scrollbars:
a bar shows only on an axis that overflows`, `canvas scrollbars: dragging a thumb pans the
canvas`, `canvas scrollbars: a click on the track pages`, `canvas scrollbars: a press on a
bar never reaches the canvas`; (`e2e/web/canvas-scrollbars.spec.ts`, Chromium) for each of
Design, Website & App, Slides, Video, Image and SVG Vector: `<editor>: scrollbars show when
zoomed in, a thumb drag pans, and they hide at fit`.
