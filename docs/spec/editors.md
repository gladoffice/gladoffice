<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors

Every editor implements the contract in [architecture.md](architecture.md). It shows the
shared File menu, follows the theme and language live, and hides AI controls until a
provider is configured.

## Document (Docs, `.docx`)

- **Now:** GenOffice Docs, a React island running on Tiptap with `docx-engine`.
- **Phase 6:**
  - The UI (ribbon, panels, dialogs and context menus) is rewritten in Svelte 5 and
    driven by one command registry.
  - The Tiptap editing core, the DOCX import/export and the fidelity tests stay.
  - The rewrite is done when every existing Docs test and E2E case passes on the Svelte
    UI. The React UI is then deleted.
- **Acceptance:**
  - `docx opens, edits and saves; untouched parts stay byte-identical`
  - `docx corpus round-trips`
  - `Docs UI follows language and theme live`

## Spreadsheet (Sheets, `.xlsx`)

- **Now:** GenOffice Sheets, a React island. Univer runs on the Rust XLSX engine,
  compiled to WebAssembly in a worker.
- **Phase 7:**
  - The toolbar, menus, dialogs and status bar move to Svelte. Univer stays as the grid
    engine.
  - xls, ods and csv stay rejected. csv opens in Code & Text.
- **Acceptance:**
  - `xlsx opens, edits and saves`
  - `formulas recalculate`
  - `Sheets chrome follows language and theme live`

### Sheets chrome (phase 7)

- **Scope.** The island stays an iframe and Univer stays the grid. Svelte 5 (runes) owns
  the editor frame: the header (shared `FileMenu.svelte`, quick-access Save, Undo, Redo
  and AutoSave), the ribbon tabs including the contextual Chart Design tab, every ribbon
  menu, the status bar with its statistics menu and zoom, the Go To button in the
  formula bar, and the dialogs the ribbon and the keyboard open.
- **One command registry.** `apps/sheets/src/chrome/commands.ts` lists the tabs, groups,
  buttons and menu options as data. Every entry runs a command string; the ribbon,
  its menus and the keyboard shortcuts all go through the same dispatcher. Strings that
  open a dialog are handled by the chrome; every other string goes to the existing
  dispatcher (`ribbon-actions.ts`), which edits the workbook through Univer's facade
  and command API.
- **Bridge.** `mountEditor` mounts the Svelte frame first, so `#univer-container`
  exists before Univer starts. The React controller (`App.tsx`) then publishes a state
  snapshot to a `$state` store and renders only what stays React into slots of the
  frame.
- **Stays React, for now:** the AI panel and selection prompt (phase 9b), the
  find-and-replace panel (it registers with Univer's layout and find services), the
  watch window, the slicer and timeline panels with their field pickers, and the chart
  format panes (floating grid layers that edit workbook objects), and the grid overlays
  (charts, pictures, cross-highlight, trace arrows, validation lists).
- **Strings.** The chrome reuses the Sheets dictionaries (`zh` defines the key set, 21
  languages). A string the dictionaries lack goes into `src/chrome/strings.ts` (English
  source) with one shard per language under `src/chrome/i18n/`.
- **Language and theme.** The chrome reads the language from its store; the island
  runtime's `gladoffice-lang-changed` event updates it in the same frame as the React
  dictionaries. Colours come from the tokens, so the theme switch needs no code.
  AI controls keep the `ai-entry` and `gladoffice-ai` classes that hide them until a
  provider is configured.
- **Acceptance:**
  - `Sheets chrome follows language and theme live`
  - `the ribbon renders every tab from the command registry`
  - `every registry command is handled by the chrome or the dispatcher`
  - `Sheets dialogs: aria-modal, Escape closes, Tab stays inside`
  - `ribbon header z-order lift` (a ribbon popover lifts the header; a dialog's does not)
  - `every chrome dictionary has every English key with the same placeholders`
  - The existing Sheets E2E: corpus round trips, cell edit keeps other ZIP members,
    context menu, phone width, File menu on Linux and macOS, AI visibility.

## Presentation (Slides)

- **New Slides (phase 8).** A Svelte editor on the `packages/artboard` canvas.
  - Artboard's presentation templates are its starting points. It has its own
    presenter view, transitions and speaker notes.
  - Text has per-run styling: bold, italic, colour, size and font for any span. This
    fills artboard's missing rich text and changes the document schema.
  - **PPTX import:** `pptx-engine` maps slides, shapes, text runs, images, tables (as
    groups) and backgrounds into the artboard model. Anything it cannot represent is
    listed in an import report.
  - **PPTX export:** maps back through `pptx-engine`. It is native `.oab` that
    round-trips losslessly.
- **Compatibility mode.** GenOffice Slides (React island) opens a PPTX when the import
  report says the file needs features the new editor lacks: masters with placeholders,
  charts, SmartArt or complex tables. The user can also choose it explicitly. It is
  removed once the new editor's import covers the PPTX corpus.
- **Acceptance:**
  - `a template becomes a deck and exports a valid pptx`
  - `pptx corpus imports with a report and no crash`
  - `complex pptx offers compatibility mode`
  - `per-run text styles survive save and export`

## PDF (`.pdf`)

- **Source:** gladoffice-pdf (React island), with its Tauri and LibreOffice desktop paths
  removed.
- **It gains from GenOffice:**
  - Browser-only conversion to Word, PowerPoint and Excel through `pdf2docx`
    (`rebuild`, `rebuild-pptx`, `rebuild-xlsx`). This replaces gladoffice-pdf's
    LibreOffice-only path.
  - One PDFium WASM file, shared with `pdf2docx`.
- **One document per editor.** The shell owns tabs, recent files and New, Open and Save.
  A PDF made from the open one (combined, from images, from HTML) is saved as a new
  file; it never replaces the open document.
- **Conversion in the browser** runs in a worker. It cannot read system fonts, so the
  converter skips line fitting and assumes the common Windows/macOS families. Scanned
  pages stay images (OCR first for editable text).
- **OCR:** tesseract with English bundled. Other languages are fetched on demand from
  our origin (tessdata `fast`, the 21 UI languages).
- **Languages:** the UI is translated from 4 languages to 21.
- **Acceptance:**
  - `pdf opens, annotates, edits text and saves`
  - `pdf converts to docx, pptx and xlsx in the browser`
  - `redaction removes content`
  - `PDF UI follows language and theme live`

## Design (`.oab`)

- **Source:** artboard's editor, as `packages/artboard`. Its home, gallery and
  document manager are folded into the GladOffice shell.
- **Storage:** documents are files (`.oab`), with recovery like every other editor.
  artboard's own IndexedDB "My designs" store is removed.
- **Exports:** PNG, JPG, SVG, PDF and HTML.
- **Templates:** 3,369 templates in 31 categories, searchable from Home and inside the
  editor.
- **Mounting** (`@gladoffice/artboard/mount`): `mountEditor(container, context)` takes the
  shared `EditorContext` plus `theme`, `request`, `templates` (the `templateLibrary` of
  `@gladoffice/templates`), and, when there is no `file`, either `template` (a template id)
  or `blank` (size, name, kind). One artboard editor is mounted at a time; mounting a
  second one disposes the first. Its CSS is scoped under `.gladoffice-artboard`.
- **Gallery** (`@gladoffice/artboard/gallery`): `TemplateStrip`, `TemplateGallery`,
  `TemplateCard` and `DocThumb` take the template library and an `onOpen` callback; the
  shell decides how a template opens.
- **Fonts:** the families templates use are self-hosted in `packages/artboard/fonts`
  (written by `packages/templates/tools/fonts/fetch.mjs`) and are the only ones the font
  picker offers. Static CJK families ship one whole file per weight, limited to their
  most used regular and bold weight; other weights render with the nearest one. Emoji
  use the system font. HTML exports carry their font files; SVG exports embed them.
- **AI (with a key):**
  - "Describe a design" creates a document that follows the template JSON schema, and
    it is validated before it opens.
  - "Restyle" and "Fill content" are agent operations on the open design.
- **Acceptance:**
  - `a template opens as a design and saves as oab`
  - `design exports png and pdf`
  - `fonts load only from our origin`
  - `AI design generation produces a schema-valid document (mocked provider)`

## Web & App design (`.oab`, kind `web` or `app`)

- **Editor:** the same artboard editor, with website and mobile-app frames, templates
  and components.
- **Export:**
  - Pixel-accurate HTML (absolute layout, scaled pages) as a zip.
  - With an AI key: "Generate semantic code" sends the design's structured description
    and a rendered image to the provider. It produces responsive HTML and CSS that open
    in Code & Text.
- **Acceptance:**
  - `web design exports a zip with index.html and assets`
  - `semantic export opens the generated code in Code & Text (mocked provider)`

## Code & Text

- **Editor:** CodeMirror 6, with syntax modes for common languages, search, line
  numbers, soft wrap and the theme tokens.
- **Preview:** Markdown, HTML and SVG get a split preview, which can be turned off.
  HTML previews run in a sandboxed iframe with scripts disabled. SVG is sanitised before
  display.
- **Fallback:** this editor opens any text file that no other editor claims. Encoding is
  detected (UTF-8, UTF-16 with BOM). A file that is not text is refused.
- **Acceptance:**
  - `a text file opens, edits and saves byte-identically when unchanged`
  - `markdown preview renders and can be turned off`
  - `html preview cannot run scripts`
  - `svg preview is sanitised`
  - `binary files are refused`
