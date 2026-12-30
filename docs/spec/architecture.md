<!-- SPDX-License-Identifier: Apache-2.0 -->

# Architecture

## Repository layout (target)

| Path                       | What                                                                                                                                                                                                                                         | License          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `apps/web`                 | Svelte 5 shell, static build, service worker, PWA manifest; the document kinds and Home cards are one data registry (`src/shell-registry.ts`, Shell registry); the build is composed from `config/*.ts`                                      | Apache-2.0       |
| `apps/docs`                | Word editor UI (Svelte). Its core is `packages/docs-core`                                                                                                                                                                                    | Apache-2.0       |
| `apps/sheets`              | Spreadsheet editor. Univer (React) + `xlsx-gateway`/`xlsx-wasm`, with a Svelte chrome                                                                                                                                                        | Apache-2.0       |
| `apps/pdf`                 | The owner's PDF editor, Svelte 5 UI in an editor frame                                                                                                                                                                                       | Apache-2.0       |
| `apps/music`               | Music editor (Svelte 5): VexFlow notation, Worker synthesis, agent surface ([music.md](music.md))                                                                                                                                            | Apache-2.0       |
| `apps/subtitles`           | Subtitle editor (Svelte 5): cues, timing, a linked video or sound ([subtitles.md](subtitles.md), 9)                                                                                                                                          |
| `apps/svg`                 | SVG editor (Svelte 5), behind `FEATURE_SVG` ([svg-editor.md](svg-editor.md))                                                                                                                                                                 | Apache-2.0       |
| `packages/music-core`      | DOM-free score model, `.gladmusic` format, op catalog, arranger, synthesizer, WAV ([music.md](music.md))                                                                                                                                     | Apache-2.0       |
| `packages/sheets-core`     | Grid-free Sheets rules the editor and the CLI share (conditional-format scales and icon sets; outline, subtotal and text to columns; chart axes)                                                                                             | Apache-2.0       |
| `apps/code`                | Code & Text editor, CodeMirror 6                                                                                                                                                                                                             | Apache-2.0       |
| `packages/docs-core`       | Framework-free Docs core: Tiptap schema and extensions, DOCX glue, pagination, the DOCX op catalog, docs strings                                                                                                                             | Apache-2.0       |
| `packages/gladformat`      | Package plumbing the git-friendly formats share (`.gladdoc`, `.gladsheet`): XML reader and canonical writer, deterministic ZIP, OPC relationships, stable JSON, conflict lines                                                               | Apache-2.0       |
| `packages/gladdoc`         | The `.gladdoc` codec: a Word package as git-friendly text and back ([gladdoc.md](gladdoc.md))                                                                                                                                                | Apache-2.0       |
| `packages/gladsheet`       | The `.gladsheet` codec and check: an Excel package as git-friendly text and back ([gladsheet.md](gladsheet.md))                                                                                                                              | Apache-2.0       |
| `packages/artboard`        | The owner's design editor (Svelte 5): Design, Website & App and Slides canvas; one package in three layers (model, runtime, UI; Artboard layers) that reaches templates, PowerPoint, SVG and the image editor only through host capabilities | Apache-2.0       |
| `packages/templates`       | The design editor's template library, validator (its rules live in the artboard model, `src/template-rules/`), search index, JSON Schema (`schema/template.json`)                                                                            | MIT              |
| `packages/stylepick`       | Visual styles: catalogue, item libraries, prompts and DESIGN.md, tokens and style bundles (data subpaths, no artboard), and the engine that applies a style to an artboard document ([stylepick.md](stylepick.md))                           | Apache-2.0       |
| `packages/platform`        | Files, recent list, recovery, settings, dialogs; the only browser boundary; `./mobile` holds share, persistent storage and background work for a phone shell ([mobile.md](mobile.md))                                                        | Apache-2.0       |
| `packages/ui`              | Tokens, shared Svelte components, the File menu used by the React islands                                                                                                                                                                    | Apache-2.0       |
| `packages/i18n`            | Language list, formatting, shortcut notation                                                                                                                                                                                                 | Apache-2.0       |
| `packages/office-convert`  | doc/rtf/odt, ppt/odp, xls/ods to and from OOXML through LibreOffice (WebAssembly, one module per family, loaded on use); `ConverterUnavailableError` until deployed                                                                          | Apache-2.0       |
| `packages/pdf-text`        | Real text in PDFs made from laid-out pages: words read from the DOM, drawn over a page picture in hb-subset fonts (Sheets and Docs Export PDF)                                                                                               | Apache-2.0       |
| `packages/pdf-vector`      | The vector art of a PDF page or an Illustrator `.ai` as SVG the SVG editor imports as shapes, read with PDFium and pdf-lib                                                                                                                   | Apache-2.0       |
| `packages/ocr`             | Text recognition shared by the PDF editor's OCR and the image editor's Recognize text: the tesseract.js driver and its own-origin files, loaded on use                                                                                       | Apache-2.0       |
| `packages/fonts`           | One font system for every editor: GladOffice fonts (files, catalogue, loader), device fonts, `sfntBytes`, the shared `FontPicker` ([fonts.md](fonts.md))                                                                                     | Apache-2.0       |
| `packages/ai-web`          | BYOK provider settings and transport                                                                                                                                                                                                         | Apache-2.0       |
| `packages/agent-core`      | ReAct agent loop                                                                                                                                                                                                                             | Apache-2.0       |
| `packages/cli`             | `gladoffice` npm package and the agent connector: Node CLI, MCP server and browser relay for outside agents ([agent-connector.md](agent-connector.md))                                                                                       | Apache-2.0 + MIT |
| `packages/bridge-protocol` | Browser bridge protocol v1 shared by the page, the extension and the CLI: messages, framing, chunking, endpoint discovery ([browser-bridge.md](browser-bridge.md))                                                                           | Apache-2.0       |
| `packages/markdown-docx`   | Markdown ↔ HTML ↔ Word through a headless Tiptap editor; used by the CLI and Code & Text                                                                                                                                                     | Apache-2.0       |
| Engines                    | `docx-engine`, `pptx-engine`, `pptx-render`, `pptx-ops`, `xlsx-gateway`, `xlsx-wasm`, `pdf2docx`, `html2docx`, `file-parse`, `font-metrics`, `zip-gate`. Upstream code, kept as is                                                           | Apache-2.0       |
| `apps/styles-site`         | The style site gladoffice.com/styles: Astro, static, a page per style in 21 languages ([styles-site.md](styles-site.md))                                                                                                                     | Apache-2.0       |
| `apps/desktop`             | Electron shell around the static build, its Rust through a napi-rs addon ([desktop-electron.md](desktop-electron.md)); the mobile app's Tauri crate                                                                                          | Apache-2.0       |

Removed:

- The Electron shell `apps/shell` and `electron-utils`.
- Every `src/main` and `src/preload`.
- The GenOffice Markdown, HTML and PDF editors.
- `ai-search`, Genspark cloud commands, and the Flatpak, Nix and Docker packaging.
- The imported PDF and design editors' Tauri shells, CI and npm installer.

## Editor contract

Every editor module exports one function. The contract is framework-free and lives in
`@gladoffice/platform`:

```ts
interface EditorModule {
  mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>
}
interface EditorContext {
  file?: OfficeFile // absent for a new document
  platform: Platform
  lang: Lang // current UI language
  theme: 'light' | 'dark'
  ai: boolean // a provider is configured; AI UI is hidden otherwise
  onDirty(dirty: boolean): void
  onTitle(title: string): void
  request(command: 'save' | 'save-as' | 'open' | 'home'): void
  openNew?(file: OfficeFile, options?: { background?: boolean }): void // a derived, unsaved document in a new tab, in its own editor; AI outputs open in the background
  exportFile?(file: OfficeFile): Promise<boolean> // save an export via the shell; false if closed
  blank?: DesignBlank // a new design's canvas (Home's Website & App card)
  onImportReport?(summary: ImportSummary): void // what opening a .pptx found
  front?: FrontSignal // whether the tab is in front; behind, the editor rests (shell.md, Background tabs rest)
  closed?: AbortSignal // aborted when the tab closes, also while the editor mounts: a long opening stops
}
interface FrontSignal {
  readonly front: boolean
  watch(listener: (front: boolean) => void): () => void // each change; returns unwatch
}
interface EditorHandle {
  save(options?: { background?: boolean }): Promise<OfficeFile> // serialize only; the shell writes the file
  saved?(file: OfficeFile): void // the shell wrote it, perhaps under a new name
  dispose(): void
  focus?(): void
  setLang?(lang: Lang): void // live switch, no reload
  setTheme?(theme: 'light' | 'dark'): void
  setAi?(available: boolean): void
  agent?: AgentSurface // see ai.md
}
```

Both iframe and in-page hosts forward the serialization request's `background`
flag to `save`. Only `true` identifies a recovery capture; `false` or omission
identifies a user save. Editors can avoid retaining persistence receipts for
recovery, which must not replace a pending user-save receipt. Existing editors
that implement `save()` without arguments remain compatible. Capturing either
kind does not acknowledge persistence or alter the shell's error handling.

Acceptance criteria:

- `editor capture forwards background recovery without acknowledging persistence`
- `editor capture forwards explicit and omitted user-save purposes`
- `editor capture supports existing zero-argument saves`
- `editor capture preserves serialization failures for the host`

- **Svelte editors** (Code & Text, Design, Website & App, Slides, and later Docs and
  Sheets chrome) mount directly into the shell page. They read `lang` and `theme` from
  shared stores, so a switch reaches them without any messaging.
- **Editor frames** (Docs, Sheets, PDF, Design and Slides) run in a
  same-origin iframe (`editor.html`). The shell talks to the island over one
  `MessageChannel`, using `initialize`, `serialize`, `saved`, `theme`, `lang`, `ai`,
  `focus`, `front`, `exported` and `dispose` (and from the island `new-document`, `export` and
  `import-report`). The island runtime turns these into the `EditorHandle` calls
  above. A Save's `saved` names the capture it wrote instead of sending the bytes back:
  the host keeps its last Save capture's bytes and hands the editor its own array
  (quality.md, Saves and opens off the page). This is how their global CSS and `window.*` desktop bridges are kept away from
  the shell.
- A Slides tab mounts Slides (the design island on a deck) in its frame. A `.pptx`
  reports `import-report` with what it could not show as it is.
- PDF keeps its editor frame after the Svelte rewrite to isolate document CSS and
  frame-scoped engine state.

## Shell registry

Every document kind the shell knows (each `EditorKind`: the editors, the viewers, the 3D
editor and the hex view) and every Home create card is one entry of
`apps/web/src/shell-registry.ts`. It is data only (and `kindsWith`, the kinds a build with
given switches has): no `import()`, no imports but types, so the shell's initial bundle, `apps/web/vite.config.ts` (through Vite) and
`tools/check-web-build.mjs` (plain Node, which strips the types) all read the same file.

- **`kindRegistry`**, one entry per kind in the order of `listEditorKinds`: its extensions
  (`typical`, `saves`, `openOnly`, `aliases`, `imports`, as Home's format bubbles read them), its MIME
  types, whether it is a `viewer`, the feature switch that removes it (`3d`, `svg`;
  [Feature switches](#feature-switches)) and, for a viewer, its new-link types
  (`#/new/<type>`; the hex view has none). Only what the shell reads at run time: it is in
  the initial bundle.
- **`homeCardRegistry`**, Home's create cards in their default order: the card id, the
  kind it opens, the blank it opens on (Website & App and Video are the design editor on a
  site or video), its exports and, for a card on a blank, the fewer formats it opens (its
  Opens, Saves and Exports lists are built from these and `kindRegistry`; shell.md, Format
  bubbles), its new-link types with their formats, and its switch
  (`3d`, `svg`, `video`). A card's label, action and description are the dictionary keys
  `label_<id>`, `action_<id>` and `description_<id>`; its tile is `fileTile(<id>)` in
  `icons.ts`.
- **`kindBuild`**, what the build, its check and the E2E helpers need of each kind: the
  entry module whose chunk is the kind's editor (`editorSources` in
  `apps/web/config/build-env.ts`), where it mounts (`island`: an editor frame, loaded by
  `editor-runtime.ts`; `page`: in the shell page, loaded by `page-editors.ts`), its
  first-open time budget (`firstOpenMs`, read as `FIRST_OPEN_MS`; [quality.md](quality.md), Budgets, First-open time), and for the viewers, Audio, the 3D editor and the hex view
  its own code and first-open Brotli budget (`viewerCode`, `VIEWER_FIRST_OPEN_BROTLI`;
  [quality.md](quality.md), Budgets), and for the editors the lazy parts an opened editor
  fetches while idle and those it loads on first use (`likelyAfterOpen`, `onUseAfterOpen`;
  [shell.md](shell.md), No editor before the first open; written to `editor-preload.json` in
  the order of the entries). The shell never reads it, so the build drops it from the
  initial bundle.

Readers: `file-kind.ts` (`editors`, `listEditorKinds`, `viewerKinds`, `listHomeCategories`,
the MIME table of `fileKind`), `new-links.ts` (the new-link table and its switches),
`home-layout.ts` (the cards a switch takes out), the build (`editorSources` in
`apps/web/config/build-env.ts`, the preload lists in `apps/web/config/editor-preload.ts`),
`tools/check-web-build.mjs` (the budgets, each viewer's own code, the kinds whose bundle and
first-open list must be recorded) and `e2e/web/helpers.ts` (which kinds mount in the page).
The entry lists keep their signatures and switch parameters.

What stays code: the editor loaders, since each must be a literal `import()` (behind its
`if (FEATURE_…)` guard) for the build to split it and fold it away: `page-editors.ts` for
the page kinds, the `import.meta.glob` of `editor-runtime.ts` for the islands. Also the
format choices (`editorChoices` in `file-kind.ts`), which test file names.

To add a kind: add `EditorKind` in `@gladoffice/platform`, then one entry in each of
`kindRegistry` and `kindBuild` (the type requires both), a Home card entry if it makes new
documents, its loader in `page-editors.ts` or `editor-runtime.ts`, its dictionary keys and
its tile. The registry test fails until every reader agrees.

Acceptance criteria:

- `every document kind is one registry entry read by the routes, Home and the build checks`

## File formats (to do; parity with Microsoft Office and LibreOffice)

User decision, 2026-10-10: each editor opens and saves as many formats as Office and
LibreOffice do.

| Editor | Now  | OOXML family (same engine)      | Through the converter | Export                        |
| ------ | ---- | ------------------------------- | --------------------- | ----------------------------- |
| Docs   | docx | docm, dotx, dotm; txt, md, html | doc, odt, rtf         | PDF                           |
| Slides | pptx | pptm, ppsx, potx                | ppt, odp              | PDF (text stays text), images |
| Sheets | xlsx | xlsm, xltx; csv, tsv            | xls, ods              | PDF, print                    |

- **OOXML family:** the same packages with another content type (macros are kept as
  they are and never run). Each editor's engine reads and writes them directly.
  - Done (2026-10-10): pptm and ppsx open in Slides and save as themselves
    (onto the original package, so `vbaProject.bin` stays); xlsm in Sheets.
  - Macro-enabled files (2026-11-25): the same type keeps the VBA project, every type
    without macros drops it with the `macros` notice (one `dropMacros` in
    `@gladoffice/ooxml-repair`), and `.gladdoc` and `.gladsheet` keep it with the
    macro-enabled type ([conversions.md](conversions.md), 11).
  - Templates potx, xltx and xltm open as new documents, as Office does: the shell
    (`apps/web/src/templates.ts`) rewrites the main part's content type, names the copy
    `<stem>.pptx` (`.xlsx`, `.xlsm`) under a new id, and the first save asks where. Docs
    opens dotx and dotm as themselves, as Word's File › Open does: the template keeps its
    identity and content type and saves back as a template (docs-format-entry.md). Acceptance: `templates open as new documents`, `a pptm
keeps its macros and its type when edited`, `a ppsx keeps its slideshow type when edited`,
    `a potx opens as a new presentation`.
    The package passes the engines' zip bomb limits (`@gladoffice/zip-gate`) before it
    is unzipped: `a template whose part inflates past its declared size is refused
before unzipping`. A directory entry carries no data; one that inflates to any byte is refused,
    since an unzip would inflate it outside the gate's count (`refuses a directory name
that carries data, which an unzip would still inflate`, `accepts ordinary empty
directory entries`, `packages/zip-gate/tests/zip-gate.test.ts`).
    The ZIP gate reserves each regular entry's declared uncompressed size before inflation.
    A shorter result still consumes that reservation, and a longer result is refused. The
    CLI package reader and both DOCX readers use the same directory checks, counting
    directories toward the entry limit. The file-backed readers check the directory before
    reading part data and cap each inflate at the entry's declaration. Payload reads use chunks
    of at most 4,096 bytes. CLI preflight checks stored ranges without reading their payloads.
    A DEFLATE entry with both sizes zero is empty. In a stored DEFLATE block, NLEN must be
    the one's complement of LEN. Directory entries must expand to zero bytes. Lazy DOCX
    accepts the ZIP64 layouts resolved by the shared directory reader. Before reading the
    original media, restoration checks the destination declarations and reserves space for
    the restored parts and the output ZIP together. DOCX neutralizes Unicode
    Path fields using checked metadata, then meters the final bytes once. The rewritten
    directory must be separate from the part data retained for an unchanged save.
    XPS, FBZ, legacy .glad routing and external asset imports reserve the archive total
    before extraction, including entries skipped by a filter. Sheets reads Document
    Properties through the workbook engine. Readers that unzip original Office files,
    including inspection and save-time repair, check the same bytes they open. CLI inspection
    reads checked parts once from one open file. Clean inspects and writes the same byte
    snapshot. Failed inspection reports an error. Sheets reads a generated workbook's
    session (a CSV's package) without the Office input limits, but every workbook it writes,
    recovery copies included, must pass the checks a fresh open applies (128 MiB file,
    256 MiB declared expanded, 10,000 parts), checked on its xlsx after repair, macro removal
    and Document Properties, and again on the bytes written for .gladsheet, .ods (the ZIP
    checks) and .xls (its length). A larger one is refused with that reason, never written: a
    recovery capture keeps the previous recovery copy and the tab's notice gives the reason.
    Every original the engine's calamine converter reads that is not an OLE2 .xls (an XLSB,
    and an ODS when LibreOffice is unavailable) passes the same checks, every part decoded once
    to its declaration, before calamine reads it, whatever its first bytes. LibreOffice
    converts an ODS in its own frame and does not apply these checks to the original. Document Properties reads a generated
    workbook's parts with the session's own limits. A DEFLATE file entry with both sizes
    zero is empty, as a directory is. The Kenney importer loads its ZIP reader through tsx,
    so it runs on Node 22.12. A packed package bundles any dependency the monorepo patches (npm cannot apply the
    patch) and ships its licence beside its own. Offline delivery checks
    read from disk and use the split workflow budget for joined deliveries. The Dot importer
    writes and hashes one picture at a time. A delta without navigation changes can complete
    the navigation step on Node 22.12.

    Acceptance tests

    - `charges short deflated entries their full declarations against the total`
    - `the CLI refuses a directory with a nonzero declaration before inflating parts`
    - `meters a document with a Unicode Path field once`
    - `refuses an XPS over the package entry limit`
    - `refuses an FBZ over the package entry limit`
    - `skips legacy routing for a package over its entry limit`
    - `reads workbook properties from the engine's checked parts`
    - `inspects the workbook through one open handle and one payload pass`
    - `inspection reports an unreadable workbook as an error`
    - `Save As and recovery repair a generated CSV workbook above the Office input limit`
    - `reserves the total before extracting a delivery or model kit`
    - `refuses an over-budget package before repairing an original workbook`
    - `checks the package budget before unpacking a template delta`
    - `checks and extracts an on-disk delivery without reading the whole ZIP`
    - `split deliveries reserve the batch total before reading picture payloads`
    - `accepts a payload-free DEFLATE directory`
    - `refuses a DEFLATE block with an invalid length complement`
    - `preflights stored media without reading its payload`
    - `completes the delta nav step without module hooks`
    - `clean inspects and writes one workbook snapshot`
    - `writes and hashes delivery pictures on disk`
    - `Save As and recovery keep edits to a generated CSV workbook`
    - `browser_refuses_to_write_a_workbook_a_fresh_open_would_refuse`
    - `bundles a dependency the monorepo patches, so the packed package keeps the patch`
    - `a patched dependency is bundled only when declared, and named for its licence`
    - `every save checks its final workbook against a fresh open, recovery copies included`
    - `Save As ods checks the converted bytes`
    - `refuses a package above the 10,000-part limit`
    - `a refused capture carries the editor's reason to the shell`
    - `Document Properties reads a generated workbook's parts without the Office input limits`
    - `browser_checks_an_xlsb_before_converting_it`
    - `accepts a payload-free DEFLATE file entry as empty`
    - `opens a Kenney ZIP without module.registerHooks (Node 22.12)`
- **The converter:** LibreOffice built for WebAssembly, served from our own origin,
  loaded in a hidden same-origin frame (not a worker; see below) only when such a file
  is opened or saved. It turns doc, ppt, xls, odt, odp, ods and rtf into OOXML for the
  editors and back on Save and Save As: a file in one of these formats opens as itself
  and saves in its own format (docs-format-entry.md; editors.md, Slides and Sheets). It does not yet list what did not carry over: its result
  has no warnings, and the editor's own import report covers only the OOXML it is
  given. LibreOffice is MPL-2.0; record it
  in NOTICE.md. First step: a spike that measures download size, start time and fidelity
  on the local corpus; if it fails, fall back to per-format libraries (e.g. SheetJS for
  xls and ods).
  **One LibreOffice per module and top-level page** (`packages/office-convert/src/frame.ts`,
  `tools/lo-wasm/runtime`): the first file of a family starts that module in a hidden
  frame; later files go to the same instance, one at a time, each with its own job id
  (its input and output files are named by it, and its document is closed once
  stored). The shell owns the runner and its hidden frames; same-origin editor tabs
  share that runner, so closing an editor does not discard its converter. At start the
  shell sets only a stand-in (`page-runner.ts`) that loads the runner on the first
  conversion, so its initial JavaScript does not carry it; a runner that failed to start
  starts again on the next conversion. Acceptance: `the page runner loads the frame runner
on the first conversion`, `a runner that failed to start is started again on the next
conversion`. Returned bytes use a typed-array view from the calling editor's realm so its file parsers
  recognize them without copying the buffer. Acceptance: `converted bytes belong to
the calling realm`. An instance
  holds a fixed 1 GiB of shared memory, and Firefox keeps it after
  its frame is removed, so a fresh instance per file ran out of memory on the fourth.
  The frame is dropped after an error, a job that stops reporting, a cancellation, or
  ten minutes without work; the next file starts a fresh one. A file waiting behind a
  failed job goes to that fresh frame, and a file cancelled before its turn is dropped
  without touching the frame. Acceptance includes opening and closing fresh Sheets
  tabs while retaining one shell-owned Calc frame: `workbooks opened one after another
in fresh tabs never stall in Converting`. Other acceptance: `files of one family share one converter
frame, one job at a time`, `a failed or cancelled job drops the frame and the next
starts afresh`, `a job queued behind a failed job runs on a fresh frame`, `a queued
job cancelled before its turn keeps the working frame`, `an idle converter frame is
dropped after ten minutes`, and (E2E) `one LibreOffice converts file after file`.
  The frame hands each job to LibreOffice's main thread (a worker) on the message port
  LibreOffice opens to it once its scripts run (`Module.uno_main` in the frame,
  `Module.uno_mainPort` on that thread). A port queues what is posted to it until the
  other end listens, so a job sent while LibreOffice still starts waits for it. A
  BroadcastChannel did the hand-off before, and about one first job in ten never
  reached the worker's channel, opened just before it reported ready (the browser
  had not yet registered it; the worker kept running), so its file sat in
  "Converting" until the quiet timeout (2026-10-14, Calc in fresh tabs). A port also reaches only this frame's LibreOffice, not the
  module's instances in other tabs. Acceptance: `a job sent while LibreOffice starts
reaches it on its message port`, `LibreOffice's main thread converts each job from
its message port` (`packages/office-convert/tests/runner.test.ts`), and (E2E,
  `e2e/web/converter-stress.spec.ts`) `workbooks opened one after another in fresh tabs
never stall in Converting`.
  The runtime calls a C++ `gladoffice_convert` entry that loads with `Hidden=true`,
  stores with the requested `FilterName`, and closes the document before returning
  success or an error. The generated JS-to-UNO bindings are omitted from the build;
  the message port, data files and format filters stay the same. The resulting
  module downloads are 25.68 / 25.51 / 26.69 MB at Brotli quality 11
  (Writer / Impress / Calc), about 3% smaller. `tools/lo-wasm/README.md` records
  the measurements and why further data trimming and code splitting were not kept.
  The packaged release is
  `../convert-release-2026-11-13/convert`; set
  `GLADOFFICE_CONVERT_DIR` to that folder for the web build. The 2026-10-14 package
  remains the baseline for the browser comparison tests.
  Acceptance: `LibreOffice's main thread converts each job from its message port`,
  `a native conversion error reaches the frame and the next job still runs`,
  `the smaller converter preserves the previous release document content`, and
  the existing Docs, Sheets, Slides and converter stress browser tests.
  A job stops reporting after three quiet minutes. While a module downloads, its frame
  reports progress as the bytes arrive (a share of `parts.json`'s `bytes`), not only
  when a part ends, so a slow first download that keeps moving never times out:
  `the converter frame reports download progress as the bytes arrive`. The list of
  deployed modules (`convert/manifest.json`) is read once per page; a missing list
  means not deployed, but a request that failed (offline, a network error) is asked
  again on the next check: `a module list that failed to load is read again`.
  HTTP 404 means the list is absent and can be cached; other unsuccessful HTTP
  responses are retried on the next conversion attempt. Acceptance
  (`packages/office-convert/tests/convert.test.ts`):
  `a transient HTTP failure does not prevent retrying office conversion`.
  **Not downloaded yet.** A list that cannot be read, or a module that cannot download while
  the browser is offline, is not a missing converter: `convert` rejects with
  `ConvertRefusedError` (`converterOffline`), and Docs, Sheets and Slides say "Connect to the
  internet once to download it, then try again." A file with a password is the other refusal
  (`needsPassword`; docs-encrypted-files.md, Old formats). Acceptance
  (`packages/office-convert/tests/refused.test.ts`): `with no connection the converter is not
downloaded yet, not missing from the build`, `a module that cannot download with no
connection says the same`; (E2E, `e2e/web/protected-office-files.spec.ts`) `an old format
with no connection asks to connect once`.
  **No 3-minute hangs** (office-convert review, 2026-12-17). A frame page that loads and
  does not say `ready` within 5 s (a long-lived tab asking for a release's module folder
  that is gone gets a 404 page) fails its job at once, and every failed conversion forgets
  the module list, so the next attempt reads it again. So does one that cannot be reached,
  also in Safari and Firefox, whose frame then fires no event (`a converter page that cannot be reached
fails the job within seconds where its frame says nothing`, `frame-offline.test.ts`; the page is asked for twice, a second apart, for `one broken request
never fails a converter page that loads slowly`; E2E,
  `offline-saves.nightly.spec.ts`, the saves refused with the line gone). The frame fails a job at once when
  LibreOffice's scripts never open their port or a document cannot be written into its
  file system. Acceptance: `a converter page that loads without saying ready fails the job
within seconds` (`frame.test.ts`), `a failed conversion reads the module list again, so
a new release is found` (`convert.test.ts`), `a LibreOffice whose scripts never open
their port fails the job at once`, `a document the frame cannot hand to LibreOffice
fails its job at once` (`runner.test.ts`).
  **A save outlives a slow conversion.** LibreOffice says nothing while it converts, and
  the shell gives up on a save after 120 s without progress, where the converter allows
  180 s (and the desktop app's LibreOffice 180 s before the WebAssembly fallback). While a
  conversion runs, `convert` repeats its last progress every 10 s; the converter's own
  quiet limit and timeout still end a stuck one. Acceptance: `a running conversion repeats
its last progress, so a save waiting on it stays alive` (`convert.test.ts`).
  **What the converter can reach.** Before LibreOffice starts, the frame writes the desktop
  app's profile seed (docs/spec/native-compute.md, LibreOffice, Profiles) into its profile
  (`/instdir/user/registrymodifications.xcu`): macros never run, links from a document to
  other places are not followed (`BlockUntrustedRefererLinks`), linked content is never
  updated, and a request LibreOffice makes all the same (a `.doc`'s or a workbook's linked
  picture) goes to a proxy that is not there, where the policy below refuses it. The modules
  hold no Basic at all, so a document's macro cannot run whatever the settings say.
  Acceptance: `LibreOffice starts with the desktop app's profile seed: no macros,
no outside links` (`runner.test.ts`); in the real converter, `LibreOffice reads the security
settings the converter writes, and a document reaches no address`
  (`e2e/web/convert.spec.ts`, on a build with the converter). The modules are still built
  with curl and WebDAV (dropping them needs a LibreOffice rebuild, Beta line "Converter
  isolation").
  The converter's frames get a second
  `Content-Security-Policy: connect-src 'self'` beside the site's (`/convert/*` in
  `_headers`; both apply), so an exploited importer reaches no other host, the loopback
  addresses the site allows for AI included. The wasm imports embind's global lookup
  (`_emval_get_global`) only to read `location.href` for its startup script; dropping that
  import needs a LibreOffice rebuild, so until then the web build narrows the glue: the
  lookup answers an object holding the address alone, not the page, its `parent`, storage
  or `fetch` (`apps/web/config/convert-files.ts`). Acceptance: `the office converter frames
connect only to their own origin`, `a header two matching rules set is joined with a
comma, as Cloudflare does` (`apps/web/tests/static-headers.test.ts`), `LibreOffice's glue
looks up the page's address and no other global` (`apps/web/tests/convert-files.test.ts`).
  **Deploying the converter** (decided 2026-10-23; the Alpha release ships it, loaded only when
  a doc, odt, rtf, ppt, odp, xls or ods file is opened or saved). It lives on the main
  site, under `convert/`: the frame must be same-origin with the page (it shares the
  page's cross-origin isolation for LibreOffice's `SharedArrayBuffer`, and the page
  talks to it with `postMessage` to its own origin), and a module is about 22 files, so
  the three take about 70 of the app Worker's 99,000 files. `/convert` is the app's alone
  (the Help site's conversion pages are under `/help/conversions`, owner decisions 2026-11-16 and 2026-12-01;
  Build and hosting, Hosting). A separate origin would keep an exploited LibreOffice
  importer away from the app's storage, but needs a cross-origin frame with its own
  isolation, offline cache and desktop scheme. Alpha keeps the frame here with the policy
  and narrowed lookup above; Beta drops the emval imports at the next LibreOffice rebuild
  (startup script through `importScripts`), rebuilds on every LibreOffice security release,
  and moves `convert/` to its own origin once Chromium, Firefox and WebKit all give a
  cross-origin frame `crossOriginIsolated` (owner decision, 2026-12-17; TODO.md, Beta).
  - **Pieces of at most 20 MiB, gzip-packed, at build time.** `bun run build:web` with
    `GLADOFFICE_CONVERT_DIR` (`apps/web/config/convert-files.ts`) reads the package
    (`tools/lo-wasm/package.mjs`), joins each module's wasm parts, cuts the wasm and
    `soffice.data` into pieces of 16 MiB, packs each with gzip and names it by the
    content it unpacks to: `wasm.<n>.<hash>.gz`, `data.<n>.<hash>.gz` (about 6 MB each;
    gzip never grows a 16 MiB piece past 20 MiB). `parts.json` lists them
    (`{ "wasm": [...], "data": [...], "bytes": <packed total> }`). The package's own
    wasm parts and `soffice.data` are not copied; its licence files, `SOURCE.txt`,
    `patches/`, `soffice.js`, the data file's metadata and `convert.js` (whose entry
    name matches its wasm) are, and the build installs this repository's
    `tools/lo-wasm/runtime/runner.html` and `runner.js`, which read that layout. The
    folders keep the package's names (`<module>.<hash>/`, the package version), and
    `convert/manifest.json` lists them as the package does.
  - **A build without the converter** (no `GLADOFFICE_CONVERT_DIR`, or an empty one)
    still writes `convert/manifest.json`, listing no modules (`{ "modules": {} }`): Docs,
    Sheets and Slides ask for it when they open (Save as type), and the answer is
    "nothing deployed", not a 404 in the console.
  - **Why packed.** Cloudflare compresses `application/wasm` on the fly but not
    `application/octet-stream` (the data file, 22 to 25 MB that gzip makes about 2 MB),
    and the service worker keeps what it is served: packed pieces cost about 35 MB of
    download and of offline storage per module instead of 127 MB stored. Packed files
    are plain files to the host, like the OCR language files: Cloudflare does not
    compress `.gz` files again.
  - **The frame unpacks as the bytes arrive.** It fetches every piece of its module
    at once, streams each through `DecompressionStream('gzip')` and joins them in
    order; the data is ready before `soffice.js` loads (Emscripten's
    `getPreloadedPackage` takes it at once), the wasm compiles when LibreOffice asks for
    it. Progress is the share of `bytes` received so far, packed, as before. A host that
    serves a `.gz` file with `Content-Encoding: gzip` (`vite preview` does) has the
    browser unpack it; the frame then takes the bytes as they come.
    Acceptance (`packages/office-convert/tests/runner.test.ts`): `the converter frame
reports download progress as the bytes arrive`, `the converter frame joins its
unpacked pieces in order, the data before LibreOffice starts`, `a piece that fails to
download fails the job`, `a piece the browser already unpacked (Content-Encoding: gzip)
is used as it is`; (`apps/web/tests/convert-files.test.ts`): `splits each module
into packed pieces under 20 MiB that unpack to the package's wasm and data`, `a build
without the converter writes a manifest that lists no modules`, `keeps the
package's folders, licences and convert script and installs the repository's frame`.
  - `check-web-build` fails on any file over 25 MiB (Build and hosting, below) and on a
    converter module whose `parts.json` names a missing piece or a piece over 20 MiB
    (`tools/tests/check-web-build.test.mjs`: `a converter piece that is missing or over
20 MiB fails the build check`).
  - **Offline.** The service worker keeps the converter's files in `gladoffice-convert`
    when they are first used and serves them offline (Service worker, below).
  - **Attribution.** The About page names LibreOffice, its licence and where its source
    is (site-pages.md, Content).
- **What GenOffice had:** only desktop Sheets opened xls, csv and tsv, through calamine
  in the Rust engine (a minimal xlsx: values, formulas and date formats, no styles). That
  conversion is already in the browser engine (`packages/xlsx-wasm` `convertWorkbook`)
  and also reads ods and xlsb, so Sheets wired it first. Sheets now opens xls and ods
  through the converter (styles kept, saved back in their own format) and keeps calamine for xlsb and for pages where
  the converter cannot run (editors.md, Sheets, Through the office converter). GenOffice never opened doc, ppt, ODF or rtf (doc and ppt only gave text to AI
  attachments).
- **Workbook import and recalculation:** chart sheets are identified by their
  workbook relationship type regardless of the package path. They refuse cell edits
  while ordinary worksheets remain editable and the chart parts survive saving.
  The browser bridge maps sheet IDs to the engine's sheet names for recalculation,
  then maps evaluated cells back to the IDs the renderer uses. Converted workbooks
  include the default cell style needed by the same formula engine, so their formulas
  can recalculate after an edit. Acceptance (`apps/sheets/tests/bridge-engine.test.ts`):
  `a chart sheet at a custom package path refuses cell edits and survives saving`,
  `editing a large workbook returns recalculated values to the requested sheet`,
  `an imported ods recalculates formulas after editing a precedent and saves the result`.
- **Later:** bento (`.bento.html`, github.com/nyblnet/bento, MIT): an HTML file with
  the deck as a JSON block; import and export through the Slides model.
- **Corpus round trips** (opt-in, skipped unless `CORPUS_DIRS` lists directories,
  separated by the platform's path delimiter). Each runs real files through the code
  path the browser uses, once saved unedited and once after a small edit, and reports
  counts and problem classes (never content) to `CORPUS_REPORT`; `CORPUS_LIMIT` caps the
  files per format and `CORPUS_PROGRESS` names the file a hang stopped on. A sample may
  link individual files (`a corpus sample follows file symlinks and skips linked directories`). Shared
  helpers: `tools/corpus/corpus.mjs`. Corpora stay outside git (the owner's documents,
  LibreOffice's QA files). The shared real-file corpus (about 10,000 Word and Excel files
  from public test suites and open-data portals) is listed in `fixtures/corpus/MANIFEST.tsv`
  and fetched by `bun run corpus:fetch` into the git-ignored `fixtures/corpus/`;
  `bun run corpus:sweep <docs|sheets|pdf>` runs a sweep over it unless `CORPUS_DIRS` names
  other directories (`fixtures/corpus/README.md`).
  - Word (`apps/docs/tests/corpus-roundtrip.test.ts`, `docx corpus round-trips`):
    parse, Tiptap document, save plan, `saveDocx`; the edit types a marker at the start
    of the first paragraph with text. Saved files must reopen and keep every used part,
    the body text, paragraph, table and drawing counts and the header, footer, note and
    comment text; changed parts must be well-formed with no dangling relationship.
  - Workbooks (`apps/sheets/tests/corpus-roundtrip.test.ts`, acceptance
    `workbook corpus round-trips`): xlsx, xlsm, xls, xlsb, ods, csv and tsv through the
    real WebAssembly engine in a worker thread and the browser's save plan; the edit
    changes one cell of the first worksheet (a workbook of chart sheets alone gets no
    edit). Every other value, formula and sheet name must survive; an
    unedited save keeps every package part byte-identical.
  - Decks (`packages/pptx-artboard/tests/corpus.test.ts`, acceptance
    `pptx corpus imports with a report and no crash` and
    `pptx corpus stays schema-valid after every element moves by 1 px`): the import
    report, byte-identical unedited saves, and after every element moves by 1 px no new
    schema problem and the same elements and text per slide.
  - PDF (`apps/pdf/tests/engine/corpus-roundtrip.test.ts`, acceptance
    `pdf corpus round-trips`): `saveDocument` unedited and after a note is added; page
    count, page text, annotations and intact signatures must survive.
  - The round-trip harness (`tools/roundtrip`, `node tools/roundtrip/run.mjs --format
<docx|xlsx|pptx>`) runs the Word, workbook and deck paths above file by file in
    worker processes with a time limit per file and a memory cap, against this checkout
    or another branch's (`--repo`), and adds edits into a table cell and a content
    control and a typed word in a slide's text box. Besides the checks above it counts
    what an edit must keep (content controls, bookmarks, tracked changes, comments,
    fields; sheets, defined names, validations, conditional formats; slides, shapes,
    connectors), refuses new duplicate revision ids and unpaired bookmarks, and requires
    an unedited save to rewrite no part and an edited one to rewrite only the edited part
    and bookkeeping parts. Results go to `../tmp/roundtrip/<run>/` as JSON lines and a
    summary (`tools/roundtrip/README.md`). Acceptance (`tools/roundtrip/tests/roundtrip.test.mjs`):
    `a Word file round-trips through the Docs code and a broken file is refused`,
    `an edit that drops a content control, a bookmark end or reuses a revision id is reported`.
    Password-protected files are counted apart.
  - Designs (`packages/artboard/src/export/glad-corpus.test.ts`, acceptance
    `every design opens, saves stable, keeps an edit and exports SVG and HTML`, and
    `glad-corpus-pptx.test.ts`, `every design exports PowerPoint that reimports with its
pages and text`): every `.glad`, every `.pptx` as Slides imports it and every `.svg`
    or picture placed as an upload places it. A `.glad` saves the same twice and keeps a
    move and a text edit; every page exports SVG and the HTML export (folder or single
    file) has every page, each text box's first word and no outside request; designs and
    decks export PowerPoint that reimports with one slide per page and the text. Pictures,
    PDF and print need a browser (`gladoffice render`, e2e/web).

### Office compatibility on save

Owner decision, 2026-11-03: every save of a Word, Excel or PowerPoint package (docx,
docm, dotx, dotm; xlsx, xlsm, xltx, xltm; pptx, pptm, potx, ppsx) runs a small repair as
its **last step**, so a file from anywhere (another app, an AI, built by hand) opens in
Word, Excel and PowerPoint after one save in GladOffice, without their repair prompt.

- **Where:** `packages/ooxml-repair` (Apache-2.0): `repairDocx(parts)`, `repairXlsx(parts)`
  and `repairPptx(parts)` take a package's parts (name → bytes) and return only the
  parts they changed; `repairPackage(bytes, kind)` unzips, repairs and rezips, and
  returns the same bytes when nothing needed a fix. Wired, lazy-loaded (never in an
  initial bundle), into Docs `buildDocBytes`, the Sheets save (after the capture, in the
  engine worker: `apps/sheets/src/web/engine-tasks.ts`), the PowerPoint export and the save onto the original deck
  (`packages/artboard/src/island.ts`), and the CLI's document writer (`writeChecked`,
  `packages/cli/src/fs.ts`), which every CLI and MCP save goes through.
- **Deterministic:** a rebuilt package keeps each entry's modification time from the
  package it repaired (never the clock), so saving the same content twice gives the
  same bytes. Acceptance (`packages/ooxml-repair/tests/repair.test.ts`):
  `a rebuilt package keeps each entry's modification time`.
- **Lightweight, KISS:** only rules for problems that make Office refuse a file or
  offer to repair it; a rule is added when a real file needs it. No DOM library and
  no XSD engine in the browser: a small token pass keeps each element's original text
  and rewrites only what a rule changed, so a conformant part stays byte for byte as
  it was (and a conformant package keeps its bytes). The package is about 6 KB gz
  (fflate, already shared, unzips).
- **Large worksheets (2026-11-10):** a row whose cells hold at most a plain `<v>`
  value (no text, formula or child out of order) is one no rule can change, so runs of
  such rows are set aside before the token pass and put back unchanged after it. A CSV
  at Excel's row limit saves a 190 MiB worksheet of such rows; the token pass over it
  was 10 s of the save on the page (Chromium profile of `sheets-large-csv`) and 18-33 s
  in Node, against 3.1-3.8 s with the rows set aside (the rest is unzipping), the
  package unchanged either way. Acceptance (`packages/ooxml-repair/tests/large-sheet.test.ts`):
  `rows of plain values never reach the XML parser`,
  `rows a rule changes are fixed among plain rows, which keep their bytes and order`,
  `a cell whose children are out of order is not taken for a plain row`.
  An XML part of 1 MiB or more is inflated by the platform's own zlib
  (`DecompressionStream`, `RepairOptions.inflate`), smaller parts by fflate as before:
  in Chromium the 190 MiB worksheet inflates in 0.75-0.9 s against fflate's 3.2-9.6 s
  on the shared machine at load 40 (2026-11-17). A part it cannot read is read by
  fflate. The CLI keeps fflate (`inflate: null`): Node's `DecompressionStream` is no
  faster there. Acceptance (`large-sheet.test.ts`): `a large XML part is inflated by
the browser inflater, small parts by fflate`, `a part the browser inflater cannot
read is read by fflate`.
- **Rules:**
  - drawings: a Word drawing without `wp:docPr`, a picture without `pic:nvPicPr`
    (`pic:cNvPr` with its drawing's id and name, `pic:cNvPicPr`) or `pic:spPr`
    (`a:xfrm` from `wp:extent`, a `rect` preset) gets them, as in the file the owner's
    Word accepted; duplicate or missing `wp:docPr` ids are renumbered across the
    document's parts (the first use keeps its id). PowerPoint and Excel shapes without
    `p:cNvPr` / `xdr:cNvPr`, or with a repeated id within their part, get a new id. The first shape keeps its id.
    The slide tree itself is not a shape (`keeps the first shape id even when the slide tree shares it`). A
    shape and its `mc:Fallback` share one id on purpose and keep it (`leaves a shape's
fallback the id of the shape`); a picture without `spPr` gets an empty one.
  - child order of the property containers Office validates strictly (`w:pPr`,
    `w:rPr`, `w:sectPr`, `w:tblPr`, `w:trPr`, `w:tcPr`, `w:tblBorders`, `w:tcBorders`,
    `w:pBdr`, `w:numPr`, `w:lvl`, `wp:inline`, `wp:anchor`, `pic:pic`, `pic:nvPicPr`,
    `a:spPr` and every `*:spPr`, `a:bodyPr`, `a:pPr`/`a:lvlNpPr`, `a:rPr`/`a:defRPr`/
    `a:endParaRPr`, `a:ln`, `a:effectLst`, `a:tcPr`, `p:sp`, `p:pic`, `x:worksheet`, `x:sheetPr`, `x:row`, `x:c`). The
    order table (`src/order.json`, about 3 KB) is generated from the ISO/IEC 29500-4
    Transitional schemas by `packages/ooxml-repair/tools/gen-order.mjs` and committed;
    a child the table does not know (an extension) stays after its predecessor.
  - Word tables: a `w:tbl` without `w:tblGrid` gets one from its cells' widths (an even
    split of the table width when they do not say), and `w:tblPr` when it has none; a
    cell whose last block is a table, or that has none, gets an empty paragraph.
  - package: every part has a content type (an `Override` for the main, styles, sheet,
    slide and similar parts a relationship names, else a `Default` for its extension);
    an `Override` for a missing part is removed; a relationship whose internal target
    does not exist is dropped when its source part does not reference its id; a
    repeated relationship id is renamed. When the manifest is absent and the package
    relationship identifies the main part, the same rules rebuild it on save.
    Acceptance (`packages/ooxml-repair/tests/repair.test.ts`):
    `a save rebuilds a missing content types manifest from surviving relationships`.
  - digital signature (2026-12-24): its parts (`_xmlsignatures/`, or .NET's
    `package/services/digital-signature/`), their relationship and their content types are left
    out, as the signature is over the content before the edit
    ([conversions.md](conversions.md), 11, A signed file). The signature of a VBA project is
    another one and stays with the project. Acceptance
    (`packages/ooxml-repair/tests/signature.test.ts`): `a saved docx keeps no part,
relationship or content type of its signature` (also xlsx and pptx), `a package without a
signature keeps its bytes, and only an Office package has one`.
  - text with leading or trailing spaces (`w:t`, `w:delText`, `w:instrText`, `x:t`)
    gets `xml:space="preserve"`.
  - a cell's text (`x:si`, `x:is`) over 32,767 characters is cut there, as Excel cuts it with a
    repair message; the caller is told (`RepairOptions.textCut`) and tells the person.
    Acceptance (`packages/ooxml-repair/tests/repair.test.ts`): `cuts a cell's text at 32,767
characters, as Excel does with a repair message`.
  - formulas in Excel's file form (2026-11-03; Excel refuses a workbook that stores a
    formula as typed, with no repair offered): in worksheet `x:f` and workbook
    `x:definedName` text, a spill reference `F2#` (also `$F$2#`, `Sheet1!F2#`,
    `'My sheet'!F2#`, `Name#`) becomes `_xlfn.ANCHORARRAY(F2)`; the implicit-intersection
    operator `@A1:A9` / `@INDEX(…)` becomes `_xlfn.SINGLE(A1:A9)` / `_xlfn.SINGLE(INDEX(…))`;
    `LET` and `LAMBDA` get their `_xlfn.` marker, and their parameter names, where they are
    declared and wherever they are used inside the call, get `_xlpm.`
    (`_xlfn.LET(_xlpm.x,1,_xlpm.x+1)`). String literals, quoted sheet names, error values
    (`#N/A`, `#REF!`) and structured references (`[@Qty]`, `Tbl[#Totals]`) stay as they
    are; a formula already in file form is not changed. Sheets shows the friendly form
    (below, editors.md → Formula storage forms), so this rule is where a typed formula
    gets its file form. Acceptance (`packages/ooxml-repair/tests/formulas.test.ts`):
    `a spill reference is stored as ANCHORARRAY`, `the @ operator is stored as SINGLE`,
    `LET and LAMBDA parameters are stored with _xlpm`,
    `strings, errors and structured references are left alone`,
    `a formula in file form is unchanged`; `repair.test.ts` ›
    `stores typed formulas in Excel's file form in sheets and defined names`;
    `apps/sheets/tests/office-fixtures.test.ts` ›
    `a typed spill reference, LET and @ save in Excel's file form and pass the Office schema check`
    (fixtures 12 and 17).
  - pictures (owner decision, 2026-11-10: PDF cannot hold WebP and Office before
    Microsoft 365 cannot open it): a WebP or AVIF media part (named `.webp` / `.avif`)
    becomes a JPEG (`.jpg`, quality 0.92) when it is opaque and lossy, else a PNG; the
    part is renamed, every relationship that targets it follows, and the new extension
    gets its `Default` content type (an `Override` of the old name is dropped). This
    applies to every package saved, including pictures that came in the user's own file.
    The repair decodes through a `ConvertPicture` callback: in the browser the default
    draws with `createImageBitmap` and `OffscreenCanvas`; the CLI passes one that uses
    the local Chrome, Chromium or Edge it already uses for diagrams (`picture-convert.ts`).
    Without a decoder (no browser API, no local browser) the picture stays WebP and the
    CLI says so on stderr. Where a writer's own model holds only PNG, JPEG and GIF, the
    picture is converted as it comes in, with the same decoder: Docs Insert image, paste
    and drop (`insertImageFromDataUrl`), the Code editor's Word export of Markdown, and the
    CLI's picture sources for Word, Excel and slide specs (`readImageSource`, `addImage`,
    Markdown images). A picture the Docs agent inserts (`insert_picture` and
    `insert_image`: the in-app agent, CLI `docs apply`, MCP `docs_apply`) that is wider or
    taller than twice its displayed size in pixels (96 per inch) is drawn at twice that
    size, as a PNG when a pixel is transparent and otherwise as a JPEG of quality 0.85
    (trial 2026-12-11: library WebP pictures went into the Word file 3 to 4 times larger
    and at full size); a smaller one keeps its bytes, and so do a GIF (it may move) and a
    picture no decoder can draw. An opaque PNG stays a PNG unless the JPEG is at most half
    its size (line art and screenshots blur as JPEG). A JPEG with an Exif orientation is
    drawn upright (the turn baked in, since not every reader of the Word file applies it),
    sized by its turned sides, a small one too; so is one the user inserts, pastes or drops
    in Docs (`rasterPictureAttrs`), which is not fitted otherwise. Where nothing can draw it (the CLI without a
    local browser), its Exif orientation is set to upright and the drawing's `a:xfrm` turns
    and flips it instead, so it still shows upright with its turned sides.
    PDF exports already embed only JPEG page pictures and decoded
    bitmaps (Docs, Design, Sheets, the PDF editor's Insert image); exported websites
    keep WebP, which every browser shows. Acceptance
    (`packages/ooxml-repair/tests/pictures.test.ts`): `a WebP picture saves as PNG or
JPEG with its relationships and content types`, `an opaque lossy WebP becomes a JPEG
and a lossless or transparent one a PNG`, `a package without WebP keeps its bytes`,
    `a picture the decoder cannot read stays as it was`, `a picture is fitted only when it is
more than twice its displayed size`; CLI
    (`packages/cli/tests/picture-convert.test.ts`): `a pptx with a WebP library picture
saves it as PNG or JPEG`, `a WebP picture goes into a Word file and a workbook as PNG
or JPEG`, `docs insertPicture draws a large picture at twice its displayed size, a JPEG when
opaque and a PNG when transparent`, `docs insertPicture keeps a picture no larger than twice
its displayed size`, `docs insertPicture turns an Exif-rotated JPEG upright and keeps its shape`,
    `docs insertPicture without a browser turns an Exif-rotated JPEG by its drawing`
    (`packages/cli/tests/picture-exif.test.ts`); `jpegUpright turns each Exif orientation by
its drawing and sets the bytes upright` (`packages/ooxml-repair/tests/jpeg-upright.test.ts`); in-app (`packages/docs-core/tests/picture-exif.test.ts`):
    `insert_picture draws a small Exif-rotated JPEG upright`, `insert_image draws a small
Exif-rotated JPEG upright`, `the user's Insert, paste and drop draw an Exif-rotated JPEG upright`,
    `insert_picture loads the Exif reader for a JPEG only`; in Chromium, with our own JPEGs in
    the eight orientations (`e2e/web/docs-picture-exif.spec.ts`): `a JPEG in each Exif
orientation dropped on a page shows and saves upright`, `a JPEG in each Exif orientation the
agent inserts shows and saves upright`; Docs (`apps/docs/tests/insert-image-session.test.ts`): `a WebP picture goes
into the document as a JPEG or PNG, ready for the Word file`.
- **Not repaired** (no real file needed it yet): attribute values and enums, required
  attributes, charts and themes.
- **Checked by:** the schema gate in `tools/ooxml-validate` (`validateOoxml`; the docx
  and xlsx schemas beside the pptx ones). Acceptance:
  `a saved <file> passes the Office schema check` (every pagination-corpus docx,
  both kitchen-sinks included, opened and saved through `loadFile` → `buildDocBytes`,
  `apps/docs/tests/office-compat-save.test.ts`; `GLADOFFICE_DOCX_CORPUS` adds local
  folders), `<file> passes the Office schema check after the repair` (the repository's
  xlsx, pptx and docx fixtures, `packages/ooxml-repair/tests/fixtures-schema.test.ts`),
  `a saved workbook gets the Office compatibility repair as its last step`
  (`apps/sheets/tests/web-bridge.test.ts`) and the rule tests in
  `packages/ooxml-repair/tests/repair.test.ts`.

### Office test corpora

Owner decision, 2026-11-03: three committed corpora of generated Office files, one
feature area per file, test the open and save paths in the normal test suites:
`fixtures/docs` (32 docx), `fixtures/sheets` (30 xlsx) and `fixtures/slides` (12 pptx).
Each folder's README lists what every file tests, how it was generated (the generator
scripts are not committed), what was verified in Office, and where GladOffice differs from
LibreOffice so that Word, Excel or PowerPoint should decide. The pagination corpus stays
in `apps/docs/tests/pagination-corpus`. The 50 000-row workbook `fixtures/sheets/28` is not committed:
`apps/sheets/tests/helpers/large-sheet.ts` generates it at test time (owner decision,
2026-11-04).

- Docs (`apps/docs/tests/office-compat-save.test.ts`, with the pagination corpus):
  `<file> opens and saves through the Docs editor` (`loadFile` → `buildDocBytes`) and
  `a saved <file> passes the Office schema check`. Docs promises no byte-identical
  package for an unedited save (only untouched parts), so none is tested here.
- Sheets (`apps/sheets/tests/office-fixtures.test.ts`, the real WebAssembly engine in a
  Node worker, the bridge's `workbookMetadata`, the browser save plan):
  `opens through the Sheets bridge and saves unedited with every part kept` (only a
  recalculation on load may be asked for) and `a saved workbook with one cell changed
passes the Office schema check` (after the Office compatibility repair).
- PowerPoint (`packages/pptx-artboard/tests/office-fixtures.test.ts`):
  `imports and saves unedited onto the original with every part unchanged`,
  `a deck saved after every element moves by 1 px passes the Office schema check` and
  `the deck exported as a new pptx passes the Office schema check`, each after the
  Office compatibility repair.
- Schema checks skip without `xmllint`, like the others.

## Build and hosting

**Hosting (owner decisions, 2026-11-11 and 2026-11-13).**

- **gladoffice.com** (the app, the style site, the Help site and the developer docs) is four
  Cloudflare **Workers with static assets only** (no Worker script) on path routes of the one
  domain, all in the one account on the Workers Paid plan ($5 a month per account covers
  every Worker; requests to static assets are free and unlimited). Owner decision,
  2026-11-13: Cloudflare allows 100,000 files per Worker version, and the folders held 72,408
  (`dist/`) and 48,766 (`dist-styles/`) files that day, too many for one Worker (the
  one-project plan of 2026-11-11 is replaced). On 2026-12-01 `dist-help/` held 6,498 files and
  `dist-docs/` 38. Each Worker has its wrangler file at the repository root:

  | Worker                 | Wrangler file          | Folder         | Routes                                                                                           |
  | ---------------------- | ---------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
  | `gladoffice` (the app) | `wrangler.toml`        | `dist/`        | `gladoffice.com/*` (`/convert` and the converter's files under it among them)                    |
  | `gladoffice-styles`    | `wrangler.styles.toml` | `dist-styles/` | `/styles`, `/styles/*`, `/<lang>/styles`, `/<lang>/styles/*` (20 languages), `/sitemap-styles-*` |
  | `gladoffice-help`      | `wrangler.help.toml`   | `dist-help/`   | `/help`, `/help/*`, `/<lang>/help`, `/<lang>/help/*` (20 languages), `/sitemap-help-*`           |
  | `gladoffice-docs`      | `wrangler.docs.toml`   | `dist-docs/`   | `/docs`, `/docs/*`, `/<lang>/docs`, `/<lang>/docs/*` (20 languages), `/sitemap-docs-*`           |

  **The language first** (owner decisions, 2026-12-01). Every multilingual section of the site
  puts the language before the section: English has no segment (`/help`, `/help/apps/pdf`,
  `/styles/ablaq-masonry`), another language its code (`/de/help`, `/zh-TW/help/formats/epub`,
  `/de/styles/ablaq-masonry`); `/docs` likewise once a language is delivered. A section's own
  files are under it (`/styles/_astro/`, `/help/_assets/`, `/docs/_assets/`), and its sitemaps
  are the only files at the root. The routes of a section are generated, not written by hand:
  `sectionRoutes(section, LANGS)` (`apps/web/config/site-workers.ts`) is the list each
  wrangler file holds, which `tools/tests/wrangler-config.test.mjs` checks. They claim nothing
  else: the earlier Help addresses at the root (`/knowledge`, `/apps`, `/formats`,
  `/conversions` and their `/<lang>/…` forms, never published) fall to the app, as do
  `/<lang>/about` and the app's other language pages, which no section's route matches.

  The most specific route wins (a pattern without `*` over any with one, then the longer
  path), so the app's catch-all takes only what the other three leave, `/convert` and the
  converter's files (Deploying the converter, above) among them. A route does not strip its
  path: each folder holds its files at the paths they are requested at
  (`dist-styles/de/styles/…`, `dist-help/de/help/apps/…`, `dist-docs/docs/cli.html`), as they
  are built. `apps/web/config/site-workers.ts` reads the routes from the wrangler files and
  picks the Worker of a path the same way, for the deploy check, the build check and the
  local servers. The app's paths and the other sites' never collide: nothing in `dist/` lies
  at `/styles`, `/help` or `/docs`, at the root or under a language code, and nothing in the
  sections' folders under `/convert`. The app's service worker leaves the three other sites
  alone (Service worker, below). No `workers.dev` address (`workers_dev = false`), no
  `run_worker_first`, no Workers Caching.

  Each wrangler file holds only `name`, `compatibility_date`, `workers_dev`, `routes` and
  `[assets]`: its `directory` and `not_found_handling = "404-page"`, so a missing path gets
  the nearest `404.html` of its own folder (`dist/404.html`, `dist/<lang>/404.html`,
  `dist-styles/styles/404.html`, `dist-styles/<lang>/styles/404.html`, `dist-help/404.html`,
  `dist-docs/404.html`) with status 404. Never `single-page-application`: the
  app routes by hash (`#/home`, `#/new/doc`), and a missing build file must stay a 404 (A
  release removes the previous release's lazy chunks, below). `html_handling` keeps its
  default (`auto-trailing-slash`), which serves the clean URLs as Pages did (`/about` from
  `about.html`, `/styles/woodcut` from `styles/woodcut.html`, `/zh/styles/` from
  `zh/styles/index.html`, `/help/apps/pdf` from `help/apps/pdf.html`). Each Worker reads the
  `_headers` and `_redirects` of its own folder only, the same format as Pages (`! Name`
  detaches a header), so the style, Help and docs sites' header files carry the whole set
  (styles-site.md, Header rules). The host allows at most 100 header rules and 2,000
  characters a line per file. `check-web-build` checks each Worker's folder on its own, never
  combined: at most 99,000 files, 25 MiB a file, the `_headers` limits, and no file at an
  address another Worker's route answers (`tools/tests/check-web-build.test.mjs`: `each
Worker's folder is held to 99,000 files on its own, never combined`, `the main site's
_headers stays within the static-assets limits`; `tools/tests/wrangler-config.test.mjs`:
  `each wrangler file deploys its folder as static assets only, with our 404 pages`, `each
section's routes are its sitemaps, then the section in every language, the language first`,
  `each path of gladoffice.com goes to the Worker whose folder holds it`, `a file another
Worker would answer fails the deploy check`). After launch the Workers metrics must show
  close to zero Worker invocations.

- **Building the four folders.** `bun run build:site` runs `build:web` (`dist/`),
  `build:styles-site` (`dist-styles/`), `build:help-site` (`dist-help/`), `build:docs-site`
  (`dist-docs/`) and `node tools/sitemap-index.mjs`, which rewrites `dist/sitemap.xml` to list
  the app's sitemap and the other sites' per-language sitemaps beside it; nothing is copied
  between the folders (`tools/tests/sitemap-index.test.mjs`: `the sitemap index lists the
sitemaps of the style, Help and docs folders`).
- **The release build** (owner decisions, 2026-11-28) is made by `.github/workflows/release-web.yml`
  on GitHub's runners from the release tag, with the build command and addresses of
  docs/deploy-cloudflare.md step 5, and attested with GitHub artifact attestations; the
  release carries `gladoffice-web-manifest.txt`, the SHA-256 of every file of every
  deployed folder, and `tools/release-manifest.mjs --check` compares it with a live site or
  a local copy (docs/RELEASE.md, The web build's manifest and provenance). The same workflow
  deploys that build to Cloudflare once the owner approves it (owner decision, 2026-11-28: the
  GitHub Environment `production` with the owner as required reviewer and the two Cloudflare
  secrets; a `v*` tag in `main` only; one deploy at a time), then checks the live sites
  against the manifest. Wrangler is locked with its whole dependency tree in
  `tools/deploy/package.json` and `tools/deploy/bun.lock` (not a workspace: its own lockfile),
  installed with `--frozen-lockfile --ignore-scripts`; the workflow and the deploy scripts
  (`bun run wrangler`) run that copy, never `bunx`, which resolves its dependencies fresh.
- **Deploying** is `bun run deploy` only (docs/deploy-cloudflare.md, step 8):
  `node tools/check-deploy.mjs`, then `bun run wrangler deploy -c` the style site's, the
  Help site's, the docs' and the app's wrangler file, in that order. `bun run deploy:app`,
  `deploy:styles`, `deploy:help` and `deploy:docs` deploy one Worker, each after
  `node tools/check-deploy.mjs <site>` for its own folder. The guard refuses the app's
  `dist/` without `gladoffice-build.json`, one marked sparse (Sparse worktrees, below), one
  whose record does not say `"denoise": true` (built without the `denoise` pack, so without
  the Alpha feature Smart Denoise: the build itself only warns, image-editor.md; or built
  for the apps with `GLADOFFICE_MODELS_URL`, which leaves the model's pieces out) and
  one that fails `node tools/check-web-build.mjs`, which it runs on that `dist/`; a
  `dist-styles/`, `dist-help/` or `dist-docs/` that is missing, a `dist-styles/` or
  `dist-help/` built with `--local-assets`, a `dist-styles/` that still holds
  `styles/thumb/` or `styles/preview/`; any of the four not built from the commit checked
  out (HEAD, the one the release gate approved) on a clean tree; and any of the four over its
  Worker's limits or holding a file at another Worker's address. Each build (the app's
  `apps/web/config/static-output.ts` and the style, Help and docs builds in
  `apps/styles-site/scripts/`) takes `{ commit, clean }` from `tools/build-source.mjs` before
  it writes anything (`clean`: `git status --porcelain` prints nothing, so no changed and no
  untracked file outside `.gitignore`; outside a git checkout `commit` is null and `clean`
  false) and records it in its folder's `gladoffice-build.json` (the app's build record; a
  section's holds only these two keys, at its folder's root, which no route of its Worker
  reaches: the address check and the live check of the release manifest,
  `tools/release-manifest.mjs`, pass over it). The guard refuses a folder whose record is
  missing, whose `commit` is not HEAD, or whose `clean` is not `true`, and refuses every
  folder outside a git checkout; it does so before the app's build check. So a local
  `bun run deploy` cannot upload folders of an older commit, or of uncommitted tracked or
  untracked changes, under the gate's approval of HEAD; ignored build inputs (installed
  dependencies, packs, generated WASM) are outside the record. The release workflow builds
  the tag's commit in a clean checkout, and docs/RELEASE.md step 6 checks that build's
  folders in a checkout of the tag. wrangler is not a
  dependency of the repository; `wrangler deploy --dry-run` of each file reads its folder and
  routes without a login (checked 2026-11-13 with wrangler 4.147.0 and no network). Acceptance
  (`tools/tests/check-deploy.test.mjs`): `a sparse dist is never deployed`, `a dist without
its build record is never deployed`, `a dist that fails the build check is never
deployed`, `a style site without its thumbnail or preview site is refused`, `a style or
Help site built for local review is never deployed`, `a file at another Worker's
address is never deployed`, `the deploy script runs the check before wrangler`, `a dist built
without Smart Denoise is never deployed`, `a folder built from another commit is never
deployed`, `a folder built from a tree with changes is never deployed`, `a build records its
commit and whether the tree was clean`; `tools/tests/release-manifest.test.mjs`: `a section
Worker's pages are read on its own routes and its not-found page through a missing path` (a
  section's build record is not looked for); `tools/tests/wrangler-config.test.mjs`: `a 404 page is
no misrouted file` (a section's root build record neither).
- **Local review.** The app's own local servers, the dev server and `vite preview` (the
  production preview on 4179 among them), answer every path a deploy routes to the style,
  Help or docs Worker from `dist-styles/`, `dist-help/` or `dist-docs/` when that build is
  there, with its own header rules and the host's page lookup
  (`apps/web/config/local-sites.ts`; `apps/web/tests/local-sites.test.ts`: `the local servers
answer the style, Help and docs paths from dist-styles, dist-help and dist-docs`). Nothing is merged and nothing is refused: a
  local `dist-styles/` with its thumbnails and previews, or built with `--local-assets`,
  serves there too.
  A rebuild never stops a local server: while a site's `_headers` is missing it has no
  header rules (the folder counts as built again once the file is back), and a page or file
  that vanishes between the lookup and the read is a 404 (`local-sites.test.ts`: `the local
servers answer 404 and keep running when a page or _headers vanishes during a rebuild`).
  `tools/serve-static.mjs` behaves the same and starts without a `_headers` file
  (`tools/tests/serve-static.test.mjs`: `serve-static answers 404 and keeps running when a
file or _headers is missing`).
- **Asset sites** stay on their subdomains (`tmpl0`, `font0`, `font1`, `img0`, `img1`,
  `img2`, `thumb0`, `preview0`), each a free Pages project under 20,000 files; a site that
  grows splits again (`img3`, `font2`, …). `check-web-build` fails a site over its limit and
  warns at 90 % of it (`nearLimitWarnings`, `tools/check-web-build/sites.mjs`; 18,000 files on
  an asset site, 89,100 in a Worker's folder), the time to open the next site
  (`tools/tests/check-web-build.test.mjs`: `a site at 90 % of its file limit warns to open the
next site`). Owner decision, 2026-11-19 (hosting check: `img0` at 19,608 files, 98 %;
  `img1` at 77.7 %, about 80 % with the pending pack; `font0` at 17,156, 85.8 %): `img2`
  opens and takes every new picture and thumbnail, `img0` takes nothing more, and the next
  font family goes to `font1` (Pictures site and Fonts site, below).
- **Large media** (later videos and 3D models): **Cloudflare R2** with a custom domain, which
  serves Range requests (seeking in Safari), has no file-count limit and no egress fees.
  R2 is not free per request, though (R2 pricing,
  https://developers.cloudflare.com/r2/pricing/, read 2026-11-19): each read that reaches the
  bucket is a Class B operation, free for the first 10 million a month and $0.36 a million
  after, each write a Class A operation (1 million free, then $4.50 a million), and storage
  is free for the first 10 GB-month and $0.015 a GB-month after. A custom domain puts the
  bucket behind Cloudflare's cache, but by default only some file types are cached; a
  **Cache Everything** cache rule on the media domain caches every file, so most reads never
  reach R2 (public buckets,
  https://developers.cloudflare.com/r2/buckets/public-buckets/, read 2026-11-19: "To cache
  all files in your bucket, you must set a Cache Everything page rule"). Recommended with
  the bucket: that rule, an edge cache TTL long enough for files whose names change with
  their content, and never the rate-limited `r2.dev` address in production. Video served
  this way is the intended route: Cloudflare's terms ask for video and other large files to
  go through Developer Platform products such as R2, Workers static assets and Pages
  (Service-Specific Terms,
  https://www.cloudflare.com/service-specific-terms-application-services/, updated
  2026-09-28), not through a plain proxied origin.
  Owner decision 2026-11-12: Alpha uses no R2. The music library (1,343 small files, 120 MB)
  stays on the template site `tmpl0` (a build without `GLADOFFICE_MUSIC_URL`), within
  its 20,000-file limit. R2 or another host (for example a separate GitHub repository's
  release assets) is decided when large media arrive in Beta; `GLADOFFICE_MUSIC_URL` stays
  ready for it (music-library.md, Served files).
- **Later** (templates, models, videos or music with pages per language): another
  static-assets Worker in the same account on its own path routes, at no extra cost, as the
  style and Help sites and the docs have (2026-11-13, 2026-12-01). After launch, check in the Workers metrics that
  requests on the path routes stay free (no billed invocations).

- **Sparse worktrees** (2026-11-12). A worktree without the template pictures
  (`packages/templates/assets/img/` and `assets/src/` left out of a sparse checkout) builds
  with `GLADOFFICE_SPARSE_BUILD=1 bun run build:web`. Only the exact value `1` counts. The
  build then skips the pinned template pictures in the packed-files check (the fonts are
  still checked), writes no pictures into the template files or the picture sites, warns
  once, and marks `gladoffice-build.json` with `"sparse": true`. `check-web-build` reads the
  marker, never the variable, so another build's `dist/` cannot be passed off as complete:
  it skips only the template-picture checks (`dist/templates/img/`, `dist-tmpl/img/` or the
  picture sites' folders), names them, and keeps every other check. A marked build is never
  deployed: `bun run deploy` (`tools/check-deploy.mjs`, above) refuses it, the
  desktop and mobile apps' web step (`apps/desktop/scripts/app-web.mjs`) refuses the
  variable. The only CI job that sets it is the per-push E2E build in
  `.github/workflows/web.yml`, which deploys and packages nothing (owner decision,
  2026-11-12; quality.md, CI). Acceptance: `a sparse build skips only the template
pictures, never the fonts` (`apps/web/tests/packed-files.test.ts`), `missing template
pictures fail the build check unless the build is marked sparse` and `only the per-push
E2E build builds sparse` (`tools/tests/check-web-build.test.mjs`), `a sparse dist is never
deployed` (`tools/tests/check-deploy.test.mjs`), `the apps are never built sparse`
  (`apps/desktop/scripts/app-web.test.mjs`).

- **Development watcher.** Template documents, pictures, translation sources and generated
  shards are served on demand without hot reload. Vite ignores those data directories,
  generated distributions and the music library, while watching application source and
  the imported template catalogue. Translation shards are rebuilt when the dev server
  starts; restart it after changing template translation data. Acceptance:
  `bulk library changes leave the dev server responsive and source HMR active`
  checks the complete watch list after the initial scan and waits for the source
  change before requesting the page.

- **Vite 7 builds one static site.** The shell's initial JavaScript stays under
  150 KB Brotli, measured by `tools/check-web-build.mjs`. Every editor, engine, WASM
  file, font and template loads lazily. `gladoffice-build.json` records, per editor, the
  files its first open downloads (`firstOpen`, the static import closure of its entry)
  and the files the shell prefetches for it (`editors`, as in `editor-preload.json`:
  the first-open files plus the lazy parts a first offline use needs).
  `editor-preload.json` also lists the files an editor's opening waits for
  (`opening`: its prefetch list without the parts Sheets imports on first use and the
  likely parts, such as the font subsetter Docs loads on its first PDF export). Its
  `sizes` map covers the opening files, in decoded KiB rounded up, for the shell's download
  progress (docs/spec/shell.md, Opening). An opening reads only its own kind's
  `editor-opening/<kind>.json` (its `opening` files and their `sizes`, precached with the
  shell), never the whole list, which grows with every lazy part and was some 11 KB in Brotli
  on every first open; the idle preload and the installed app's prefetch read
  `editor-preload.json`. `tools/check-web-build.mjs` checks that all
  listed files exist and that `the preload list records the opening files' sizes in KiB`
  and `each kind's opening list holds its opening files and their sizes from the preload list`.
- **The build configuration.** `apps/web/vite.config.ts` only composes: the plugin list
  (its order is part of the build), the aliases, the defines, the worker plugins and the
  Rollup options. What a build is, read once from the environment, is
  `apps/web/config/build-env.ts`: the paths, the asset sites (`GLADOFFICE_TEMPLATES_URL`,
  `…_IMAGES_URL`, `…_FONTS_URL`, `…_MUSIC_URL`), the sparse mark, the feature switches and
  each kind's editor entry (`editorSources`). Each plugin is a module of its own under
  `apps/web/config/`, named after it (`web-boundary.ts`, `own-lucide-icons.ts`,
  `mediabunny-without-node.ts`, `svelte-in-workers.ts`, `draco-gltf-only.ts`, `capture-worker-graph.ts`,
  `retire-service-worker-in-dev.ts`, `production-preview-headers.ts`, `static-output.ts`, …);
  so are the shared-library chunks (`shared-library-chunk.ts`, `output.manualChunks`) and
  the workspace aliases (`workspace-aliases.ts`). A new lazy module joins an existing chunk
  (`apps/web/config/shared-helpers.ts`), with one exception:
  middle-click/in-app-clicks: one lazy chunk loaded after first paint by the shell and
  the editors (coordinator, owner-delegated, 2026-11-20); `tools/check-web-build.mjs` checks
  that it is in no first open (`middleClickOpeningErrors`). Command search is one lazy chunk too
  (`command-search`, `commandSearch` in `shared-helpers.ts`; owner, 2026-11-20): the popover,
  matcher, index, generic adapter and Run, for every editor, on the first click or key; only the
  button and its key handler are in a first open (docs/spec/command-search.md). The `.gladdoc`
  codec (`packages/gladdoc` with the Docs adapter) and the package-folder code
  (`@gladoffice/platform/package-folder`) are lazy chunks of their own, loaded only when a
  `.gladdoc` or a package folder is opened or saved (coordinator, owner-delegated, 2026-11-24,
  like version history); `tools/check-web-build.mjs` checks that the codec is in no first open
  (docs/spec/gladdoc.md). `static-output.ts` runs after the bundle:
  `editor-preload.json` (`editor-preload.ts`), the asset sites and the files written last
  (`asset-sites.ts`), the licences and notices (`licenses-output.ts`), the service worker
  with the build version and `gladoffice-build.json`. Per-kind data (entries, budgets,
  preload rules) is the shell registry's `kindBuild` ([Shell registry](#shell-registry)),
  never a table in the config.
- **A worker's entry chunk is never imported** (2026-12-14). WebKit (Safari) does not
  count a module worker's own script as loaded: a lazy chunk that imports it runs it a
  second time in the same worker, so its top-level code starts a second copy of the worker
  (a second message listener with its own state). The Sheets engine worker answered every
  request twice, once from a copy that held no archive and no session, and a save failed
  with `Spreadsheet archive 2 is no longer held`. `config/worker-entry-alone.ts` puts the
  modules a worker's entry imports into a chunk of their own whenever the worker has lazy
  chunks, so they import that chunk and the entry stays a file nothing imports; the build
  fails if a worker chunk still imports or loads its entry. Wherever a worker script is
  listed (an editor's opening, first open, offline and on-use lists, the full offline
  plan's model code), the chunks it imports statically are listed with it
  (`workerScriptFiles`, `capture-worker-graph.ts`). Acceptance
  (`apps/web/tests/worker-entry-alone.test.ts`): `a lazy chunk imports the worker's
modules, never its entry`, `a worker without lazy chunks stays one file`, `a
self-contained worker is left alone`; (`editor-preload.test.ts`) `a worker's modules
chunk goes wherever its worker goes, its lazy parts too`.
- **Chunk grouping rules** (owner-approved bundle regroup, 2026-11-28). How code is cut into
  chunks and tiers (`apps/web/config/shared-helpers.ts`, `shell-registry.ts`):
  1. Tier by the user's next action. First open is what a blank open paints and edits with;
     `likelyAfterOpen` is what the File menu or the first minute needs (save, export, print);
     `onUseAfterOpen` is tabs, dialogs and panels; everything else loads on use and sits in no
     list, except that a part an offline copy needs is in a list.
  2. A chunk has one tier. A module used by an opening and by lazy parts goes into the
     opening's chunk only if every opening that loads that chunk also imports it, and it
     imports nothing.
  3. A lazy group's cost is its static closure, not its own size: read the group's `imports`
     in `.vite/manifest.json` before adding a module. `docs-print` was 23 KiB Brotli of its
     own and about 185 KiB more through pdf-lib and its helpers, which a chart or a Markdown
     file then waited for. `node tools/check-web-build.mjs` prints the cold cost of the common
     actions (quality.md, Budgets, Common actions).
  4. Parts that always load together share one chunk (`docs-text`, `command-search`,
     `version-history`, `hidden-data`, `file-lock`); parts of one kind stay in that kind's chunk. Docs'
     PDF export with pdf-lib is `docs-print`; the chart drawing, the Markdown, text and HTML
     sessions, readers and writers and the HTML export are `docs-text`, which imports no
     pdf-lib (`docsTextErrors` in `tools/check-web-build/graph.mjs`).
  5. Never merge lazy code into an opening chunk to save a request: 1 KiB Brotli is 4.9 ms
     of first open, and fewer files change the model by at most 2 %.
  6. A tiny chunk shared by two to four openings stays unless a chunk exists that exactly
     those openings load (`export-fonts` for the artboard, `FileMenu` for every editor).
  7. The runtimes of exported sites are self-contained files with their own byte caps, not
     tiers.
  8. Every split logged in `TODO.md` names the chunk, the tier and the cold cost of the action.
  9. Chunks never import each other statically in a cycle. In a cycle, the chunk entered
     second runs first and reads the first one's bindings before they exist: a rule that
     put Code's line diff with CodeMirror's merge view made the code field's chunk and
     `code-diff` import each other, and every Code tab failed to open with "Cannot access
     'Ye' before initialization" (RC of 2026-12-17; build 35 had the same with the 3D
     model's chunks). `chunkCycleErrors` in `tools/check-web-build/graph.mjs` fails a build
     with a cycle in `.vite/manifest.json`'s `imports`; none is exempt. Pinning a module into
     a named chunk can close such a cycle: Docs' menu model, left to Rollup, imported the
     spelling pinned into the menu's chunk, and the artboard's id helper, pinned into
     `export-fonts`, was imported by the editor's core chunk, which `export-fonts` imports.
     The model now joins the menu's chunk and the id helper is left to Rollup. Acceptance
     (`tools/tests/check-web-build.test.mjs`):
     `a static import cycle between chunks fails the build`.
     Inside a package the same holds for the modules a list read at a module's top level
     is built from: Vite's module runner hands a module in an import cycle unfinished to a
     second importer that loads it at the same time (Docs' tests load every lazy part at
     once), so Docs' editor extension list held an undefined extension once on CI.
     Acceptance (`packages/docs-core/tests/extensions-load-order.test.ts`):
     `no module the editor extensions come from sits in an import cycle`.
  10. A chunk an editor can reach, by any chain of imports and import()s, never loads the
      shell's chunk: `apps/web/src/main.ts` would start a second shell inside the editor's
      frame. Rollup 4.62.2 grouped so on 2026-12-24 (Docs' picture tools, the document
      library and Export in Design loaded the shell): it noted an import() only for the first
      importer it met, so a part several editors load kept the promise "already loaded" after
      another importer had broken it, and joined modules of the shell alone.
      `patches/rollup@4.62.2.patch` notes every importer; a new Rollup version needs the patch
      again unless its `analyzeModuleGraph` does so itself. `shellInEditorErrors` in
      `tools/check-web-build/graph.mjs` fails a build that breaks the rule and prints the
      chain. Acceptance (`tools/tests/check-web-build.test.mjs`):
      `no chunk an editor can reach loads the shell's start`.
- **Compressed sizes.** `gladoffice-build.json` records, for every `.js`, `.css`, `.wasm`,
  `.html`, `.json` and `.svg` file the build hashes into its version (not the style site),
  the raw size, the gzip size at level 9 and the Brotli size at quality 11 (`sizes`), which
  the budgets in `tools/check-web-build.mjs` read. Gzip and Brotli are measured with every
  content hash of an emitted file name (the 8 characters after the last `-` of each file
  under `assets/`) replaced where a file refers to it, since identical source gets new hashes
  in every build and those bytes alone moved a chunk's Brotli size by about ±60 B; a size
  budget then moves with code only:
  `measures two bundles that differ only in chunk hashes at the same size`. Each hash gets
  its own stand-in, 8 random-looking characters derived from its file's name without the
  hash (where several files share that name, also from the file's content with the hashes
  replaced, first by one placeholder, then in rounds by the previous round's stand-ins until
  no more files part, so chains of wrappers around different chunks part too), and about 3
  in 4 start with B, C or D, as Rollup's do; one placeholder repeated 834 times compressed build
  36's editor-preload.json to half its served size:
  `measures editor-preload.json within 2% of its served size` (it runs when
  `GLADOFFICE_SIZES_DIST` names a build's output folder). The first-open
  time model reads the same sizes, so hash jitter never decides a time budget either
  (`the time model takes the hash-normalised Brotli sizes of the build report`).
  They are measured only: no `.br` or `.gz`
  file is written, since Cloudflare compresses responses itself and compressed copies would
  double the deployed file count. Other types (pictures, fonts, video, archives) are not
  measured. `config/compressed-sizes.ts` measures in worker threads, the largest files
  first, half the machine's cores at most (`GLADOFFICE_SIZE_JOBS` sets another count, 1 for
  one thread); the report is the same, byte for byte, at any count:
  `sizes only the text, script and WebAssembly files`, `runs no more jobs than its limit`,
  `measures the same sizes in worker threads`.
- **Service worker.** It precaches the shell and the lazy template-shelf script/CSS
  dependencies, so the first visit can reopen Home and its used categories offline
  even when the shelf loaded before the worker took control (`a loaded category can
be searched again offline`). It also precaches its own registration and takeover module
  (`apps/web/src/service-worker.ts`, loaded after first paint): a page whose release was
  replaced while the worker was never cached on use can still take the newest worker over,
  not reload into the old release. What else the shell and an editor frame's bootstrap can load
  late, it precaches too: the build follows their import()s, stops at the editors (their own
  lists hold their parts) and lists the files (`apps/web/config/late-shell.ts`), so the first
  save to a picked file, a file with a password, a toast or Settings works offline without
  having been used online. `LEFT_OUT` there names, each with its reason, what is not
  precached: AI, the libraries, conversions, the package-folder formats, what an editor's
  list holds, and command search, which works offline from the start only in Sheets and Audio. A
  chunk several import()s share is left out only when all of them are. Another language's texts are not either: the worker keeps the ones shown, and
  English stands in. A late part over 40 KB that neither `LEFT_OUT` nor `KEPT_LARGE` names
  fails the build. Acceptance (`apps/web/tests/late-shell.test.ts`):
  `what the shell can load late is precached, up to the editors, other languages and the parts left out`,
  `a large late part that neither list names fails the build`,
  `a chunk several import()s share is left out only when all of them are`; (E2E, `e2e/web/offline.spec.ts`)
  `the first save to a picked file works offline in Docs`. The shelf still executes only after first paint;
  template documents and images remain cached on use. It caches editor chunks after first use (it
  answers with the network response as its bytes arrive and stores the copy meanwhile,
  so the shell's download progress moves: `answers a build file before its cached
copy is stored`; a response cut mid-body is not stored and is not reported as a cache
  failure: `a response cut mid-body is not stored and raises no cache warning`), and
  never caches AI traffic. In Chromium every answer from a cache is made anew from the stored one's blob
  (`whole` in the worker), as Chromium's garbage collection in the worker can end a cached body
  still on its way: the load fails as `ERR_ABORTED` with nothing in the console, and the page
  stays blank or an editor says it could not open. One that cannot be read is asked of the
  network (`every cached answer is whole, and one that cannot be read is asked of the network`,
  `a cached answer without a body, or an opaque one, or outside Chromium, passes as it is`). In
  WebKit a page or an editor could wait for ever for an answer made of a blob (6 of its tests in
  one release run, 1 before), so there the stored answer itself is given. No E2E test holds this,
  as it takes `--js-flags=--expose-gc` and `gc()` in the worker every 25 ms: Chromium 151 and
  Chrome 158 then failed 9 of 51 page loads before and none of 80 after, and none of 80 whose
  files passed through from the network, which still stream (2026-12-25). It redirects a `/new/<type>` navigation to the shell's hash
  route, offline too (docs/spec/shell.md, New links; `redirects /new links to the shell,
offline too`, `apps/web/tests/service-worker-cache.test.ts`). The only cross-origin responses it keeps are the template
  site's, the picture sites' and the font site's (Templates, Pictures site and Fonts
  site, below). A new worker keeps the caches of the release that was active before it
  (recorded at each activation in `gladoffice-release`, so a release whose install failed or
  was superseded before it took over is never kept in its place; a failed install deletes
  its own shell cache), and a window still on that release gets its hashed `assets/` and
  `pdfjs/` files from them, offline too; nothing is stored for another release. A hashed file
  both releases share comes from the kept cache when this release's caches lack it (the
  page's full download counts it as held), and is copied into this release's cache when it is
  served; one the page never asked for is copied at the activation that drops the release
  holding it, so a file three releases share stays offline (`an activation copies the shared
files of a release it drops into this release's cache`). Such a
  window's editor frames name its entry script (`editor.html?shell=<path>`, the web app's
  worker only), and the worker answers with the `editor.html` of the release whose shell
  cache holds that script, this release's first, so an older shell never talks to a newer
  editor. Cloudflare's `html_handling` answers `/index.html`, `/editor.html` and a converter
  frame's `runner.html` with a redirect to the address without `.html`, and a navigation
  refuses a response that went through a redirect: the worker stores and answers such a
  page as a fresh response with the same body and headers (`stores the shell pages without
the host's redirect, so a page load can use them`, `answers and keeps the converter frame
without the host's redirect`, `a failed install leaves no cache of its release behind`,
  `activation keeps the release that was active, not one whose install failed or was
superseded`, `serves a chunk this release shares with the previous one from the kept cache,
offline too`, `a window of the previous release opens the editor of its own release`;
  `apps/web/tests/service-worker.test.ts`: `an editor frame names the shell's entry script
under the web app's worker only`). It never precaches, stores or
  answers anything of the sections deployed beside the app, `/styles`, `/help` and `/docs`,
  at the root or under a language code (`SITE_SECTION`; styles-site.md, help-site.md,
  docs-site.md): those pages always come from the network (`leaves the style site, the Help
site and the docs to the network`); under `convert/` it keeps only the module list and the
  module folders (`<module>.<hash>/`), so any other address there is the network's (`leaves
the Help site's conversion pages and paths beside the converter to the network`)
  (`apps/web/config/service-worker.ts`;
  `apps/web/tests/service-worker-cache.test.ts`: `serves an older window its release's
lazy chunks from the kept cache`, `never stores a chunk of another release, and leaves
documents and queries alone`). "Update ready · Reload" is offered only when a newer worker
  waits behind the one already in control; a first install is never an update, even
  when the browser (WebKit) reports the new worker as both waiting and controlling
  (`apps/web/tests/service-worker.test.ts`). Its Reload on an update another window already
  applied reloads at once: that window's worker controls this page already (`Reload on an
update another window already applied reloads at once`). The worker registers on `load`, or at once
  when the page finished loading before the shell asked (`registers the worker at once
when the page finished loading before the call`). The desktop app registers none; the mobile app
  registers it as `sw.js?sites`, which keeps only the template, picture and font sites'
  files (mobile.md, Templates, pictures and fonts). The PWA manifest makes GladOffice
  installable and registers file handlers for its formats.
- **Heavy files on use: the converter, OCR and Remove Background** (decided 2026-10-23;
  Remove Background 2026-11-02; speech 2026-11-18). The converter's files (`convert/`, about
  35 MB per module), the OCR language files (`pdf/tessdata/`, 26 MB for all 21; the PDF and
  image editors share them through `@gladoffice/ocr`) and the model files (Remove
  Background's `cutout/<hash>/`, the shared runtime `ort/<hash>/` and speech's `tts/<hash>/`) are
  never precached and never in the asset list: the worker stores each one the first time
  a page uses it, in a cache that is not versioned and so survives releases,
  `gladoffice-convert`, `gladoffice-ocr`, `gladoffice-cutout`, `gladoffice-ort` and
  `gladoffice-tts`, and serves it from
  there offline too. A new release re-downloads nothing that did not
  change:
  - Files whose name carries their content's hash, the converter's packed pieces
    (`convert/<module>/*.gz`) and the OCR files (`pdf/tessdata/<hash>/<lang>.traineddata.gz`,
    the folder named by the hash of all of them), answer from the cache without a
    request (cache first). The converter's other files (`manifest.json`, `runner.html`,
    `runner.js`, `parts.json`, `soffice.js`, ...) come from the network first, and from
    the cache offline or when the host answers with an error. As for build files, the
    host's fallback page never takes the place of a missing file; for the converter
    frame (`runner.html`, HTML itself) a page that does not load `runner.js` is that
    fallback.
  - The worker knows the converter folders and the OCR folder of its release; on
    activation it deletes the cached files of any other (a new converter package or
    new OCR data), and keeps the rest. A cached `convert/manifest.json` that names a
    deleted module goes with it, so offline a format is never offered without its files.
  - **One mechanism for model files** (`@gladoffice/heavy-files`, 2026-11-18): the build
    copies a set of files into `<path>/<hash>/` (named by the hash of everything in it;
    `heavyFolder` in `packages/heavy-files/files.ts`, the folders declared in
    `apps/web/config/heavy-files.ts`), in pieces of at most 20 MiB (`name.0.wasm`,
    `name.1.wasm`) because the host serves at most 25 MiB a file, gzipped first
    (`name.gz`, `name.0.gz`) for a folder whose types the host does not compress; `files.json`
    lists each served file's pieces and sizes. A worker joins the pieces, decompresses with
    `DecompressionStream` and counts the downloaded bytes for its progress bar; a host's
    fallback page or an error status is a failure; an aborted signal stops every request. The
    files are written after the build is measured, like the converter; the dev server answers
    `<path>/<any>/<file>` from the sources. Each folder is kept in its own cache,
    `gladoffice-<path>`, cache first, and activation drops another release's folder. A piece
    whose size or hash is not the listed one fails the load and is dropped from every cache,
    so Retry downloads it again for each model (`packages/heavy-files/tests/download.test.ts`:
    `a damaged stored piece`).
    - `ort/<hash>/`: onnxruntime-web 1.31.1, served once for every model: its two builds,
      each a script, its WebAssembly glue and binary, WebAssembly (`ort.wasm.min.mjs`, 15 MB
      raw, about 2.5 MB compressed on the way) and WebGPU (`ort.webgpu.min.mjs` with the
      asyncify binary, 29 MB raw, about 4.3 MB). A page downloads only the build it uses;
      the worker hands the binary to onnxruntime itself (`env.wasm.wasmBinary`).
    - `cutout/<hash>/`: Remove Background's U²-Net small (`u2netp_fp16.onnx`, 2.4 MB) and the
      image editor's AI fill model (MI-GAN 512, `migan_pipeline_fp16.onnx`, 14.2 MB, from the
      `inpaint` release pack, `packages/cutout/inpaint/`; left out, with a warning, when the
      pack is missing; image-editor.md, Content-aware fill, AI mode; added
      2026-11-20) and the image editor's Smart Upscale & Enhance model (Real-ESRGAN general
      x4v3, `realesr-general-x4v3_fp16.onnx`, 2.4 MB, in git beside U²-Net in
      `packages/cutout/assets/`; image-editor.md, Smart Upscale & Enhance; added 2026-12-02),
      its Smart Denoise model (NAFNet-SIDD-width32, `nafnet-sidd-w32_fp16.onnx`, 58.8 MB
      in three pieces, from the `denoise` release pack, `packages/cutout/denoise/`; left out,
      with a warning, when the pack is missing; image-editor.md, Smart Denoise; added
      2026-12-10) and its Colorize model (DDColor tiny, `ddcolor-tiny_fp16.onnx`, 135.5 MB in
      seven pieces, from the `colorize` release pack, `packages/cutout/colorize/`; left out,
      with a warning, when the pack is missing; image-editor.md, Colorize; added 2026-12-10),
      read only by onnxruntime, as data. Each model downloads only when its own tool first
      needs it; all run on the one runtime of `ort/<hash>/`. The last two are not in the
      folder itself but at URLs of their own content, `models/<sha>/`, which the folder's
      `downloads.json` lists with each piece's size and SHA-256; the models worker checks each
      piece and keeps it in its own cache, `gladoffice-models`, which the desktop and mobile
      apps also use (desktop.md, What the app carries); a full or blocked cache only costs the
      next use a download, the checked pieces still run (`packages/heavy-files/tests/download.test.ts`:
      `a verified download still runs when Cache Storage is full`).
      Speech to text's models (docs/spec/stt.md, 3) are listed there and kept the same way, their
      content gzipped in the `stt` pack.
    - `tts/<hash>/` (gzipped): speech's model, voices and G2P data (docs/spec/tts.md, 6);
      absent when the build has none (`packages/tts/files/` empty), and speech then
      reports `missing`.
  - tesseract.js keeps no copy of its own (`cacheMethod: 'none'`), so the language data
    is stored once, packed.
  - The Install dialog's Storage shows how much these caches hold (speech and the shared
    runtime included) as its "Tool files" part, and its **Clear offline downloads** deletes
    them with the other offline downloads (shell.md, Install › Storage); the next use
    downloads again. The browser's own site settings also clear them.
  - The desktop and mobile apps carry all of them in their embedded build, and neither
    service worker keeps them (desktop.md, What the app carries; mobile.md): nothing
    downloads there, and no dialog announces a
    first-use download or shows download progress (`filesInApp`,
    `@gladoffice/heavy-files/in-app`; desktop.md, Web-only features).
  - `_headers` gives the hashed files `Cache-Control: public, max-age=31536000,
immutable` (`/convert/*.gz`, `/pdf/tessdata/*`, `/cutout/*`, `/ort/*`, `/tts/*`), detaching the site-wide `no-cache`
    first (`! Cache-Control`), as for `/assets/*` and `/pdfjs/*`: Cloudflare Pages joins
    the values of every rule that matches a path.
  - Acceptance (`apps/web/tests/service-worker-cache.test.ts`): `keeps the converter's
pieces on first use and serves them offline without a request`, `serves the converter's
other files from the network first and from the cache offline`, `keeps OCR language
files across releases and drops another release's OCR folder and converter modules`, `keeps Remove
Background's files across releases and drops another release's folder`, `keeps speech files
across releases and drops another release's folder`, `stores nothing of a speech file whose
request the page cancelled`, `a cancelled download drops a piece whose cache write was still
pending` (a heavy folder's requests in flight together are one download; tts.md, 6),
    `never caches the host's fallback page in place of a converter piece`, `answers the
converter's other files from the cache when the host answers with an error`, `never
caches the host's fallback page in place of the converter frame`;
    (`apps/web/tests/offline-files.test.ts`) `measures and removes the converter, OCR and
cutout caches`, `measures and removes the speech cache`; (`apps/web/tests/static-headers.test.ts`)
    `hashed converter pieces, OCR, cutout, runtime and speech files are cached for a year`; (E2E, `e2e/web/convert-offline.spec.ts`, Chromium) `a doc
opens offline after the converter was used once`.
- **A release removes the previous release's lazy chunks.** A window opened before the
  release still asks for its own hashed files, and so does a returning visitor's window whose
  worker still answers with its own release. A deploy therefore keeps the hashed files of the
  last ten releases on the site (docs/RELEASE.md, Files of earlier releases). A file that is
  older, or on a host that keeps nothing, is gone from the
  server and not in any cache, so its feature (Present, an export, an editor) cannot
  load. The host answers a missing path with its not-found page (`404.html`, status 404;
  `vite preview` without this repository's plugin and other hosts with a single-page
  fallback answer `index.html`), which the browser rejects as a script.
  - **Reload once.** When a lazy script or style fails to load (Vite's
    `vite:preloadError`, in the shell or an editor frame, or an editor entry that fails
    to import), the shell reloads the page to pick up the new release. Vite sends
    `vite:preloadError` for every failed `import()`, also for a lazy module that loaded and
    then threw while it ran: only a failed load counts (`isStaleChunkError`), since a reload
    brings such an error back and the notice below would then stay after every reload
    (`apps/web/tests/stale-build.test.ts`: `an error a lazy module throws is not a new
release`). Nor does a decorative part's failed load (the AI mark, ai.md): its loader marks
    the error as optional, and the handler checks a task after the event, once the loader has
    seen it (`a failed load of an optional chunk never reloads, a required chunk still does`).
    Before reloading
    it asks the browser for the newest service worker and lets a new one take over
    (`APPLY_UPDATE`): the worker in control answers page loads with its own release's
    shell, so a plain reload would bring back the old page. The page stays editable while
    the worker takes over (up to 10 s), so the recovery copies are written after the
    takeover, an edit made meanwhile turns the automatic reload into the notice below
    (`an edit made while the newest worker takes over shows the notice instead of
reloading`), and the leave-page warning stays on for any edit no recovery copy holds, also
    once a reload was confirmed (`apps/web/tests/workspace-recovery.test.ts`: `the
leave-page warning stays on for an edit no recovery copy holds, also once a reload was
prepared`). A reload is claimed in
    `sessionStorage` per build (the version and the shell's entry script): the same
    build never reloads twice in a tab's session, so a chunk that is really missing
    never loops. Offline, nothing reloads (the editor shows its own error), and neither
    does it when the host cannot be reached although the browser says it is online: the
    shell first asks the host for its app page, `./?release=…` (past the worker, which
    leaves a URL with a query to the network), and treats a failed request as a lost
    connection, not a release (quality.md, Bad networks; `a failed chunk while the host
cannot be reached neither reloads nor offers a reload`). Only a page that no longer loads
    this page's entry script is a new release: when the host still serves this build, the
    failure is the editor's own (a chunk or worker that failed to load or run in this
    browser, as a module worker did in Linux's webview, 2026-12-10), so nothing reloads and
    no "new version" notice shows; the editor's failure panel is the only report (`a failed
chunk of the build the host still serves is no new release`, `the host serves this build
while its page loads this page's entry script`).
    (`apps/web/src/stale-build.ts`; `apps/web/tests/stale-build.test.ts`:
    `a failed chunk reloads once per build and session`, `unsaved work or a reload
already used shows the notice instead`, `offline nothing reloads and nothing is
offered`, `storage that cannot be written never reloads`, `recognises a failed chunk
in each browser's words`; `apps/web/tests/service-worker.test.ts`: `a reload for a new
release lets the newest worker take over first`, `a reload goes on when no newer worker
exists, its install fails or it never takes over`.)
  - **Unsaved work is never reloaded silently.** With unsaved changes, or when the
    build already used its reload, the shell shows a notice that stays: "A new version
    is available. Reload to continue." with **Reload**, which keeps recovery copies and
    asks first when files have unsaved changes, as "Update ready · Reload" does. When
    that offer is already up, it stays instead (one release, one notice; shell.md, Notices).
    **Reload** then lets running saves finish (10 s at most), writes the recovery copies, a
    second time if an edit is still in none, and checks. If a copy could not be made, it asks
    once more, naming the documents ("No recovery copy of the latest changes could be made in:
    …"); Cancel keeps the page and the notice. The reload also brings back a new tab with
    nothing in it that had no recovery copy yet, which the session does not hold otherwise. A
    new tab made from a library item, a file or pictures that has no copy yet counts as unsaved
    work here: the shell offers the reload and never does it by itself
    (`apps/web/tests/workspace-recovery.test.ts`: `a reload whose recovery copy fails stops and
asks, and never leaves unasked`, `an empty new tab without a recovery copy comes back after a
reload`, `Reload copies again what was edited while a copy was made, and asks nothing`,
    `Reload lets a running save finish, and asks nothing`, `a new tab made from a file or from
pictures, with no copy yet, is never reloaded away unasked`, `the empty tab survives a
session save while the reload waits for the new worker`; `e2e/web/stale-chunk.spec.ts`: `Reload with a recovery copy that cannot be made asks,
and the work stays`).
  - **No HTML in place of a build file.** The service worker never stores, and answers
    404 for, an HTML response to a request for a build file that is not HTML (the host's
    fallback page), so no cache keeps a page in place of a chunk
    (`apps/web/tests/service-worker-cache.test.ts`: `answers 404 for the host's fallback
page in place of a missing chunk, and stores nothing`). The production preview
    (`vite preview` with this repository's plugin) answers 404 for a missing file that
    has an extension other than `.html` (`apps/web/tests/static-headers.test.ts`:
    `answers a missing build file with 404, not the single-page fallback`;
    `tools/serve-static.mjs` already does). The deploy answers with its not-found page
    (`not_found_handling = "404-page"`), so the reload above is what recovers the window.
  - **A 404 does not stick.** `_headers` rules match by path alone, so a missing file under
    `/assets/` answers 404 with the one-year `immutable` header of the files there, and only a
    Worker script could tell the two apart (Hosting, above, rules one out). A file comes back
    when a later deploy keeps it again, so the service worker asks for a failed build file once
    more past the browser's cache (`cache: 'reload'`; `asks the host again past a 404 the
browser kept for a hashed file, of either release`).
  - Acceptance (`e2e/web/stale-chunk.spec.ts`, a release simulated by a server in the
    test that renames a chunk): `a chunk gone after a release reloads the page once and
Present then works`, `with unsaved changes a gone chunk shows the reload notice and
does not reload`, `a chunk missing from the build the host still serves neither reloads
nor offers a reload`.
- **Host limits** (Hosting, above): each static-assets Worker's folder (`dist`, `dist-styles`,
  `dist-help`, `dist-docs`) at most 99,000 files on its own (a Worker allows 100,000 a version);
  each template site, picture site, the font site and
  the style site's thumbnail and preview sites, each a Cloudflare Pages project (free plan),
  at most 20,000 files; every file at most 25 MiB.
  - `_headers` at most 100 rules and 2,000 characters a line;
  - `_headers` sets the CSP, COOP/COEP where needed, HSTS, and long cache lifetimes for
    hashed assets. `Strict-Transport-Security: max-age=86400` (one day) starts short so a
    hosting mistake cannot lock visitors out for long; raise it to a year
    (`max-age=31536000`) once the site has run on HTTPS for some weeks after launch (no
    `includeSubDomains` or `preload` until every subdomain is HTTPS-only). The CSP lets no
    page set a base address (`base-uri 'none'`; nothing uses `<base href>`, and the embed
    frames' `<base target>` has no address). The CSP allows no form submissions (`form-action 'none'`) and no code made
    from strings (no `'unsafe-eval'`): zod, which probes for `new Function` before it
    compiles its object parsers, runs `jitless` in the shell and the editor frame, set
    after the Trusted Types default policy, the shell's stored-key migration and the
    connect-src meta (Connections narrowed at startup). Those modules never reach zod
    (`apps/web/src/zod-jitless.ts`;
    `apps/web/tests/zod-jitless.test.ts`: `zod parses without making code from strings`,
    `the shell and editor frame disable zod JIT before loading the app`). It is a header
    only: the desktop app serves the same `dist/` with its own desktop variant of the
    headers ([desktop-electron.md](desktop-electron.md#security-model)), which a second
    policy in a `<meta>` tag would narrow.
    `frame-src` allows `https:` for embeds the user added and previews
    ([editors/design-objects.md](editors/design-objects.md#embeds-design-website--app-slides-owner-decision-2026-11-03)):
    besides the user's AI provider these are the only third-party requests, and only
    after the user presses Preview; nothing in the editor loads them by default.
    One more, in the desktop app only (owner-approved exception, 2026-12-10): the update
    check and download from the project's GitHub releases, as the user's update setting
    allows, and none before the first run's question is answered
    ([desktop-electron.md](desktop-electron.md#updates)).
    The CLI and the MCP server (`packages/cli`) are not the app: they run on the user's
    machine as the user's own command, so a picture's http(s) URL written in a spec or an op
    (`create_pptx` specs, `docs apply`'s `insertImage`, `insertPicture`,
    `replacePicture` and `setWatermark`, `sheet apply`'s `addImage`) is
    downloaded: the user asked for that request, as for an embed they added (owner decision,
    2026-12-16). Every such download goes through one function (`fetchRemoteImage`,
    `packages/cli/src/remote-image.ts`): http and https only, public hosts only, each
    redirect checked again (`safe-remote-url.ts`), at most 50 MB (a workbook's picture 20 MB)
    and 60 s for the requests and the body, the retries included (a host name's lookup keeps
    the system's own limit); a failed download rejects only its op. A web
    address in a `.glad` design stays a reference and is not fetched. Tests
    (`packages/cli/tests/remote-image.test.ts`, `docx-headless-tools.test.ts`):
    `gives up on a server that never answers once the time limit passes`,
    `gives up on a body that stalls once the time limit passes`,
    `replacePicture takes an http(s) URL as insertPicture does, and an unreadable path rejects only that op`.
    The hosts must not add any either (decision 2026-12-21). Cloudflare's Network Error
    Logging sends `NEL` and `Report-To` headers, which make the browser send error reports to
    `a.nel.cloudflare.com` and `b.nel.cloudflare.com`. The zone setting is off, so the Workers
    on gladoffice.com send neither, but Pages adds them on its own, so the `/*` rule of every
    Pages site's `_headers` detaches both (`! NEL`, `! Report-To`; `NO_ERROR_REPORTS` and
    `PUBLIC_SITE_HEADERS`, `apps/web/config/static-headers.ts`;
    [Pages headers, Detach a header](https://developers.cloudflare.com/pages/configuration/headers/)).
    Pages does not honour that (measured 2026-12-23), so the zone's Response Header Transform
    Rule `Remove NEL` removes them.
    The release's live check fails while any deployed site still sends either header
    (`tools/release-manifest.mjs --check`; docs/deploy-cloudflare.md, step 6). Tests:
    `apps/styles-site/tests/pages-headers.test.ts` (`every Pages site is listed here: each
deployed folder not served by gladoffice.com`, `%s's _headers removes NEL and Report-To`),
    `tools/tests/release-manifest.test.mjs` (`a live site that sends NEL or Report-To fails
the check, once for the site`).
  - **Outside content** (owner decision, 2026-11-23; audit of opened files,
    `../tmp/sec-open-files/`). Rule: never insert outside HTML or SVG markup into an app
    page: either parse it into our own model and render from data, or sanitise it with an
    allowlist and show it in a sandboxed frame without same-origin. Where it applies:
    - **The content origin** (owner decision, 2026-11-24). Every frame that shows content
      the app did not write loads its page from a static site of its own, never from the
      app's origin: production `https://usercontent.gladoffice.com` (Cloudflare Pages,
      static only; a self-hosted build sets `GLADOFFICE_USERCONTENT_URL`, else
      `usercontent.<its host>`), a local app's own port + 10 (the dev server 4173 → 4183,
      `vite preview` 4174 → 4184 and 4179 → 4189, started with it), on the app's own scheme
      and host: a local app is one on `localhost` or an IP address, so a preview on the LAN
      (`https://192.168.1.3:4443`) frames `https://192.168.1.3:4453`; the local content
      server speaks HTTPS when its app server does, with the same certificate, listens where
      it listens, and lets the app at the address a request reached it by frame its pages
      (`localAppOrigins`, `apps/web/config/usercontent-site.ts`), and in the desktop and
      mobile app the `gladoffice-content` scheme (`gladoffice-content://localhost`, or
      `http://gladoffice-content.localhost` on Windows and Android). One place names its
      origins, pages and policies: `apps/web/config/usercontent.ts`; the app asks through
      `@gladoffice/ui/content-frame` (`contentUrl`, `contentFrame`, `sendWhenReady`).
      - Pages: `show` (e-mail bodies, HTML and Markdown previews of Code & Text, notebook
        HTML outputs: no script but the page's own), `embed` (a snippet the user added,
        after Preview), `present` (Present for websites and apps), `svg-run` (Run script
        preview), `lottie` (Preview original animation, lottie-web inlined) and
        `measure-hyperframes` (the HyperFrames import's layout and measuring, our measuring
        script bundled in by the build; video.md, 5, An untrusted file), `code` (a code
        element's script on the host's clock, the bootstrap bundled in by the build, the
        script as a `data:` script, messages over a port the app sends; code-layer.md, 2)
        and `html2docx` (Code & Text's Export as Word of an `.html` file, owner decision,
        2026-12-16: html2canvas, then html2docx with its extractor as code and the
        preview's sanitiser, bundled in by the build as two scripts; the sanitised page
        becomes the page's own document; it asks its parent to resize the frame with
        `gladoffice-html2docx-viewport` and answers its parent alone with
        `gladoffice-html2docx` and the .docx bytes; editors/code-text.md, HTML to Word). Each page is
        content-named (`show.<hash>.html`, the hash of its markup and its headers, so a
        changed policy gets a new name; cached for a year: offline it comes from the
        browser's cache, in the desktop app from the binary), and is written into
        `dist-usercontent/` beside `dist/` by the build, with `page-headers.<hash>.json` (named
        by its content), each page's own `_headers` rule, which a deploy carrying the previous
        release's pages over adds back (docs/deploy-cloudflare.md, step 6). The host joins a
        header that two matching rules set, so a page's rule detaches every header of the
        site-wide `/*` rule before it sets its own: each header is sent once
        (`the build writes the pages and host headers that say the same`).
        Cloudflare Pages answers `/show.<hash>.html` with 308 to `/show.<hash>` and gives that
        address only its own rules, so `_headers` has each page's rule twice, for the address
        with `.html` and for the one without: with the first alone, every frame got the `/*`
        policy and the browser refused it (live 2026-12-19 to 2026-12-22). The local content
        servers redirect the same way, so a missing rule blocks the frame there too (`the
preview answers a content page as Cloudflare Pages does: 308, then the policy of the address
without .html`), as does `tools/serve-static.mjs --pages`; and the release's live check
        compares the headers of each page's final answer with `page-headers.<hash>.json`
        (`tools/release-manifest.mjs --check`; `a content page whose final answer lacks its own
headers fails a site's check`).
      - Each page's policy: `default-src 'none'`, its scripts by hash (plus `'unsafe-inline'`
        for `svg-run` and `embed`, `https:` for `embed`, `'unsafe-eval'` for `lottie` only,
        `blob:` and `data:` for `present`, `data:` for `code`),
        nothing loaded but `data:`/`blob:` (an embed: `https:`), `connect-src 'none'` but
        for an embed, `base-uri 'none'`, `frame-ancestors` the app's origin, and `sandbox
allow-scripts` (with popups for `show` and `embed`): an opaque origin however it is
        opened. One named exception (owner decision, 2026-12-16): `html2docx` is sandboxed
        `allow-scripts allow-same-origin`, so it has the content origin itself, never the
        app's. html2canvas draws a page by copying it into a child frame and reading that
        frame's document; in a page without same-origin the child gets another opaque origin,
        every read is refused, and what Word cannot express would come out with no picture.
        The page still runs only its own scripts (by hash), loads nothing but `data:` and
        `blob:`, connects nowhere, is framed by the app only and stays on another origin than
        the app, out of reach of its storage, its windows and the desktop app's IPC (no
        preload in subframes). The app takes its ready and its answers from that frame at the
        content origin, not `null` (`a same-origin content page is answered only from the
content origin`, `packages/ui/tests/content-frame-ready.test.ts`). All but `embed` are
        isolated (COEP `require-corp`, CORP `cross-origin`); an embed loads other sites' scripts and is framed `credentialless` (Chromium). The
        site's `/*` rule refuses everything else (`default-src 'none'; frame-ancestors
'none'`).
      - Messages, checked both ways: the page sends `gladoffice-content-ready` to its
        parent; the app answers that frame only (its `source`, origin `null`) with
        `{ type: 'gladoffice-content', … }`; the page takes it only from its parent, only from
        the app's origins (production, the desktop app's, or a local app on its own scheme and
        host ten ports down), and only once. Just before it shows the content it tells its
        parent so with `gladoffice-content-shown`: new content for a page (an edited
        Markdown preview, a diagram drawn after the first page) loads the page again, and
        the app starts that load only once the page has said it took the last content, since
        `document.open` on a page stops a load of its frame that has started (a WaveDrom
        preview kept the text without the diagram, 2026-12-18). Once the page has said so,
        a later ready from the frame is still answered (a frame that reloads by itself) but
        no longer makes new content wait: what the page shows may post its own ready (an
        embed snippet) and never say shown. Once its content shows, `show` also sends
        `gladoffice-content-leave` when F6 is pressed in it (accessibility.md, No trap): no
        other key, and nothing of the content; the app takes it from a `show` frame only, as an
        embed's own scripts could send it too. A frame whose load finished without a ready (the
        content origin unreachable, an error page) is loaded again on new content. Tests in
        `packages/ui/tests/content-frame-ready.test.ts`:
        `new content waits until the page took the last, then loads the page again`,
        `a ready from what the page shows does not hold back new content`,
        `a frame whose page never said ready is loaded again on new content`. Present
        keeps its own messages with the same checks.
        `measure-hyperframes` answers its parent alone with `gladoffice-measured` (plain
        data), which the app takes only from that frame and checks field by field;
        `html2docx` likewise answers with `gladoffice-html2docx` (the .docx bytes or an
        error), which the app takes only from its own frame (`the HTML-to-Word page runs only
its own scripts and answers only its parent`; `Export as Word takes the document only
from its own content frame and sizes it within bounds`). Tests:
        `the app answers only its own frame’s ready, from the opaque origin, with the content`
        (`packages/ui/tests/content-frame-ready.test.ts`), `a page takes content only from the
app that framed it`, `a page takes content only from its parent window, and only once`
        (`apps/web/tests/usercontent.test.ts`), `a forged ready from another window or another
origin gets no page` (Present, `packages/artboard/src/components/dialogs/WebPresent.test.ts`).
      - The app's CSP frames it: `frame-src … https:` on the web (the preview server adds
        the local content port), `gladoffice-content: http://gladoffice-content.localhost`
        in the desktop app.
      - Left on the app's origin, same-origin and with no script: the frames our own code
        draws into for printing and converting (Code & Text, Sheets and PDF printing, the
        HTML-to-PDF and e-book converters, video layers). They hold sanitised documents
        and run nothing. The AI's picture of the Code & Text preview draws its page again,
        sanitised and with no script, in such a hidden frame, from the top (agent-editors.md,
        Render). E-book pages stay where foliate-js reads them (same-origin `blob:` pages
        without scripts; frames refused, below): moving the reader is a later step.
      - The old pages are gone from the app: `apps/web/public/web-present.html` moved to
        `apps/web/usercontent/present.html`; `embed-frame.html` is the `embed` page.
        Acceptance (`apps/web/tests/usercontent.test.ts`): `every page keeps an opaque origin,
is framed by the app only and runs only its own scripts`, `previews run no script of their
own and load nothing; only an embed reaches other sites`, `a page takes content only from the
app that framed it`, `a local content server is framed by its app at the address it was
reached by`, `the build writes the pages and host headers that say the same`;
        `the app serves no frame of outside content: those are on the content origin`
        (`apps/web/tests/static-headers.test.ts`); the desktop scheme's `serves only the
listed pages, each with its own headers` and `a page may be framed by the app only`
        (`apps/desktop/electron/serve.test.ts`) and `the apps frame no data: page, set no base address and
submit no form` (`apps/desktop/scripts/app-web.test.mjs`); Chromium and Firefox
        `e2e/web/outside-content.spec.ts`.
    - An embed's iframe of the app's own pages is refused (editors/design-objects.md,
      Embeds). An SVG opened in the SVG Vector editor passes an allowlist and loads
      nothing from another site (svg-editor.md, Import safety). An e-book page's frames,
      objects and embeds are renamed and the page carries `frame-src 'none'; child-src
'none'; object-src 'none'` (viewers.md, E-book; `packages/ebook/tests/frames.test.ts`).
    - A HyperFrames composition (video.md, 5, Import) is cleaned of everything active and
      every outside address, then laid out and measured on the content origin's
      `measure-hyperframes` page, as that page's own document, which runs nothing but our
      measuring script (its policy allows scripts only by hash) and starts with `default-src
'none'`; the page sends back plain measurements and the editor builds its own
      elements from them. No frame of it is on the app's origin.
    - The AI key lives only in the shell's module state, never on a window global; editor
      frames send their requests through the shell (ai.md, Keys stay in the shell).
    - Trusted Types do not stop this class: our `svelte-html` policy funnels the sinks and
      passes its input through (the XML and whole-document parses also go through it, so
      it cannot sanitise them all); enforcement stays the Beta line (owner decision, 2026-11-24:
      Report-Only in Alpha; TODO › Beta, Trusted Types enforcement).
  - **Connections narrowed at startup** (owner decision, 2026-11-13; security review).
    `_headers` keeps a broad `connect-src` (`'self' blob: https:` and local http): a static
    file cannot know the hosts a user adds. Every page of the app on the web (the shell
    and each editor frame; not the content origin's pages, which
    have their own policy) inserts a
    `<meta http-equiv="Content-Security-Policy" content="connect-src …">` before any
    request (`apps/web/src/connect-meta.ts`). The shell first migrates stored keys so the
    policy reads the user's current allowed hosts. A second policy can only narrow, so the
    page may then connect only to:
    - `'self'` and `blob:` (the header has no `data:` either);
    - our own sites the build names: the font, template, picture and music sites
      (`GLADOFFICE_FONTS_URL`, `GLADOFFICE_TEMPLATES_URL`, `GLADOFFICE_IMAGES_URL`,
      `GLADOFFICE_MUSIC_URL`), the same variables that add them to `_headers`;
    - the AI providers' API hosts, never their web apps or user-content hosts: Anthropic,
      OpenAI, Google Gemini, DeepSeek, OpenRouter, and the Chinese providers' OpenAI-compatible
      APIs (Alibaba Model Studio/Qwen: the DashScope hosts of Beijing, Singapore and Hong Kong
      and the workspace hosts of every region, `https://*.maas.aliyuncs.com`, a CSP wildcard
      of one or more leading labels that `connectAllows` matches the same way;
      Moonshot/Kimi, Zhipu/GLM, SiliconFlow; hosts checked against the providers' docs on
      2026-11-13), in
      `packages/ai-web/src/connect-hosts.ts`, the one list; a test reads every provider
      address of the AI settings and its client from the source and fails when one is
      missing (`every provider address the app knows is on the list`);
    - `http://localhost:*` and `http://127.0.0.1:*` (a local model server). `http://[::1]`
      is not on it: a CSP source cannot name an IPv6 address, which is also why the AI
      settings refuse `[::1]`;
    - the hosts the user added: the AI settings dialog has one field, "Other hosts the app
      may connect to", one per line, saved in this browser (`localStorage`
      `gladoffice.ai.connectHosts`, read synchronously at startup; HTTPS origins and local
      http only, at most 20; a bare wildcard such as `*` and a host with characters outside a
      host name, such as `;` or an encoded `%3B`, are refused, so an entry can never widen the
      list or add a directive). Because a policy cannot be widened, an added host works after
      a reload, which the field says in one line. A custom AI endpoint whose host the page
      does not allow is answered in the dialog, on Save and on Test connection, with "add
      the host, then reload", not left to fail as an unreachable provider.
    - Not inserted: in the desktop app (its own header CSP; requests go through the app),
      in the mobile app (Tauri: its own CSP, and a meta policy would block its IPC) and on the dev server
      (Vite's own connections).
    - Limits, stated plainly: the meta covers documents only. A same-origin worker or the
      service worker fetches under the policy of its own response, the broad header (none
      of them fetches an address from a document). An allowed API host can still carry
      data out with an attacker's own key, so this is one layer against a document
      fetching a third party, not a guarantee.
    - RFC 3161 timestamp servers are not on the list (owner decision, 2026-11-13; no
      third-party relay as a preset). The common public ones are http only (DigiCert,
      GlobalSign) or send no CORS headers (FreeTSA, Sectigo; probed 2026-11-13), so a page
      cannot use them whatever its policy. On the web a timestamp server must be https and
      send CORS headers, and the user adds its host under "Other hosts"; an http address is
      refused before any request with "The timestamp server must use HTTPS". The desktop app
      sends the request itself (no CORS, no page policy): any https server works there, and
      over http exactly the well-known ones, DigiCert, GlobalSign (`/tsa/r45standard`),
      Sectigo and FreeTSA (`/tsr`), never http in general (owner decision, 2026-11-13;
      [desktop-network.md](desktop-network.md#requests-sent-by-the-app)).
    - Acceptance: `apps/web/tests/connect-meta.test.ts` (`narrows connect-src to our sites,
the providers, local http and the added hosts`, `every source
the meta allows is allowed by _headers`, `inserts nothing in the desktop app or on the
dev server`, `every page entry narrows connections before loading the app`), `packages/ai-web/tests/connect-hosts.test.ts`
      (`every provider address the app knows is on the list`, `reads and keeps only valid
added hosts`, `tells whether an address is allowed by a list of sources`), `packages/ai-web/tests/panel-hosts.test.ts` (`a custom endpoint on a host the
page does not allow says to add it and reload`), Chromium `e2e/web/connect-meta.spec.ts`
      (`the page refuses an unlisted host and still reaches the provider`).
  - **Trusted Types** (2026-11-12; Modern Web Guidance scan, TODO.md › Alpha). The plan has
    four steps: (1) report, (2) collect, (3) one policy and fixed sinks, (4) enforce.
    Steps 1 to 3 are done; step 4 waits for the collected runs.
    - _Header (step 1)._ The `/*` rule of `_headers` sends
      `Content-Security-Policy-Report-Only: require-trusted-types-for 'script'; trusted-types svelte-html svelte-trusted-html dompurify ProseMirrorClipboard default`,
      with no report endpoint: violations show in the console. The names are the policies
      the pages create, each once per document: `svelte-html` (ours, below),
      `svelte-trusted-html` (Svelte 5.61's own, for its compiled templates:
      `node_modules/svelte/src/internal/client/dom/reconciler.js`), `dompurify` (the shared
      default DOMPurify instance of the Code & Text preview and of Mermaid) and
      `ProseMirrorClipboard` (prosemirror-view's clipboard parser, Docs) and `default`
      (step 4, below). No `'allow-duplicates'`. The enforced CSP does not carry the directive yet.
      The present and embed frames (their own CSP) and the style, Help and docs sites (their
      own plan: the style site still writes today's stylesheet with `document.write`,
      styles-site.md) detach it with `! Content-Security-Policy-Report-Only`;
      `check-web-build` asks the merged `/styles/*` rule for that line. The desktop app
      gets nothing in this step: its `app://` headers carry the enforced CSP only; it takes
      the enforced directive in step 4, after the web.
      Acceptance: `reports Trusted Types violations for the named policies without
enforcing them yet` (`apps/web/tests/static-headers.test.ts`).
    - _Collector (step 2)._ `vite preview` applies `_headers`, so E2E consoles show the
      violations as they are. With `GLADOFFICE_TT_REPORT=<absolute file>` the preview also
      adds `report-uri /__tt-report` to every Report-Only policy it sends and appends each
      POSTed report to that file as a JSON line (document, directive, blocked, source file,
      line, column, sample; `apps/web/config/tt-report.ts`, used only by the preview's
      `apps/web/config/production-preview-headers.ts`).
      There is no `'report-sample'`: Chromium rejects it in `require-trusted-types-for` and
      puts the sink and the first 40 characters into every Trusted Types report anyway. The
      report's document address has no `#` route. `node tools/tt-report-summary.mjs
<file> [dist/.vite/manifest.json]` prints the reports counted by sink (`Element
innerHTML`, `DOMParser parseFromString`, `Worker constructor`, `policy <name>`, …)
      and built file, with its source module where Vite's manifest has it. The run:

      ```bash
      bun run build:web
      (cd apps/web && GLADOFFICE_TT_REPORT=$HOME/.cache/gladoffice-e2e-tmp/tt.jsonl \
        bunx vite preview --config vite.config.ts --port 4174 --strictPort &)
      TMPDIR=~/.cache/gladoffice-e2e-tmp GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
        bunx playwright test -c e2e/web/playwright.config.ts --project=chromium
      node tools/tt-report-summary.mjs ~/.cache/gladoffice-e2e-tmp/tt.jsonl dist/.vite/manifest.json
      ```

      Acceptance: `in the preview, adds the endpoint to pages and stores what is POSTed to
it`, `only the preview configuration uses it, so nothing of it reaches the bundle`
      (`apps/web/tests/tt-report.test.ts`), `a collection run is counted by sink and source
file, with sources from the manifest` (`tools/tests/tt-report-summary.test.mjs`).

    - _Policy (step 3)._ `@gladoffice/platform/trusted-types` creates the one named policy
      `svelte-html` on first use (feature-detected; plain strings where the browser has no
      Trusted Types). Rule: every HTML sink in our code goes through `trustedHtml`, every
      script URL through `trustedScriptUrl` (same origin or `blob:`, as `worker-src`
      allows). The HTML rule passes its input through: it funnels the sinks into one
      reviewed name and is not sanitising. Values from documents are escaped or sanitised
      before they get there. Svelte's `{@html}` assigns its value to `innerHTML` as it is
      (Svelte's own policy covers only its templates), so all 97 `{@html}` call sites wrap
      their value in `trustedHtml(…)`. The DOMPurify instances our code makes are given this
      policy (`TRUSTED_TYPES_POLICY`) so they do not each create a `dompurify` policy.
      `DOMParser.parseFromString` is a sink for every type, XML too. Acceptance: `every HTML
sink goes through the one svelte-html policy, created once`, `script URLs pass only
from the page origin or blob:` (`packages/platform/tests/trusted-types.test.ts`). A scan
      of our shipped code (`apps/*/src`, `packages/*/src`; engines, vendored libraries, the
      style site, the CLI, tests and dev harnesses left out) fails on any `{@html}`,
      `innerHTML`, `outerHTML`, `srcdoc`, `insertAdjacentHTML`, `document.write`,
      `parseFromString`, `createContextualFragment` or `setHTMLUnsafe` whose value does not
      start with `trustedHtml(`, and on a service worker registration without
      `trustedScriptUrl` (`every HTML sink in our code goes through the svelte-html
policy`, `packages/platform/tests/trusted-sinks.test.ts`; the one file it skips, the
      exported site's script text in `export/html/shells.ts`, is named there with its reason).
      Our code never sets a script's `text`, `textContent` or `innerText`: these are
      TrustedScript sinks, which WebKit and Chromium report even in an inert `DOMParser`
      document. A script there that the parser did not start (a JSON data script) is checked
      again when its children change, so a new text node is reported too. So Present's
      inlined export pages (a fly-through's runtime from `js/` and its data with the stills
      inline) replace each changed script with a comment and write the script into the
      serialised page in its place (`packages/artboard/src/export/html/present.ts`). The
      one-file download of several pages (`singleHtmlFile`) does the same: each page's
      JavaScript (a script with no type, `text/javascript` or `module`) is wrapped in a
      function of its own and written in place of a comment, as is the theme sync script it
      adds; any other script (a fly-through's JSON data, or one with a `src`) stays as it
      is, in place. No
      policy makes script text trusted. Acceptance:
      `no script text is set through a TrustedScript sink`
      (`packages/platform/tests/trusted-sinks.test.ts`),
      `a presented page changes no script element in place, a Trusted Types sink`
      (`packages/artboard/src/export/html/present.test.ts`),
      `a single file of several pages wraps only JavaScript and changes no script element in place`
      (`packages/artboard/src/export/html/runtime.test.ts`); `e2e/web/web-present.spec.ts`
      (fly-through) in WebKit.
    - _Document data that reaches HTML._ The chart SVG (`chartSvgNow`, pptx-artboard
      `chart-svg.ts`) escapes all text and font names, takes colours only as colour
      syntax and numbers only through arithmetic (`text and colours from the document
cannot add markup to the chart SVG`, `packages/pptx-artboard/tests/chart.test.ts`).
      Docs' split pane (`vm.splitHtml`) is `editor.getHTML()`, a DOM serialisation of the
      schema, re-parsed inertly by `scriptFontHtml`, which adds spans by `textContent`.
      The page preview (`PagePreview.svelte`, `cloneKids`/`html`) is the `outerHTML` of
      the live editor's own blocks plus spacers built from numbers. In each, document text
      arrives escaped by serialisation; WordArt and other colours are six hex digits from
      the engine (`docs-document-runtime.md`, `document-colour-sinks.test.ts`).
    - _Sink inventory (shipped code of the main site; not the style site, the CLI, tests)._

      | Group                             | Sinks | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Done in step 3                                                                                                                                                       |
      | --------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
      | (a) Svelte `{@html}`              | 97    | apps/web 54, apps/sheets 16, packages/artboard 13, apps/docs 8, packages/ui 4, apps/music 1, packages/viewer-notebook 1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | all through `trustedHtml`                                                                                                                                            |
      | (b) our code, HTML                | 62    | packages/docs-core 16 (extensions, hf-dom, margin-annotations, script-fonts, table-handle, protocol, paste-actions, paste-options, paste-text, paste-web-html, sanitize-markdown-html), packages/artboard 16 (export/html render, flow, responsive/emit, scheme, semantic, bundle, present; slides/paste-table), apps/docs 10 (document-controller, html-export, html-import, docs-formats, docx-crypto, save-as), packages/ebook 10 (convert/docx, convert/model, convert/pdf, html-epub, reader), apps/code 3 (CodeEditor print and preview `srcdoc`, convert/xml), packages/viewer-email 2 (EmailView `srcdoc`, sanitize), apps/pdf 1 (convert/html `srcdoc`), apps/sheets 1 (print-pages `srcdoc`), apps/web 1 (html2docx-page), packages/ai-web 1 (panel's shadow root), packages/ui 1 (pasted-html)                                                                                                                                                               | 57 wrapped; 5 removed (`replaceChildren` for an emptied table view and two copied headings, text nodes for two scripts written into Present's inert export document) |
      | (b) our code, DOMPurify instances | 4     | apps/code inert-html, apps/pdf convert/html/sanitize, packages/viewer-email sanitize, packages/markdown-docx diagrams                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | given `svelte-html`                                                                                                                                                  |
      | (b) our code, script URLs         | 20    | `new Worker(new URL(…, import.meta.url))` in apps/pdf 3, apps/music 3, packages/pptx-artboard 2, apps/web 2, packages/image-editor 2, packages/artboard, apps/docs, apps/audio, packages/ai-web, packages/markdown-docx, packages/music-library, packages/cutout 1 each; the service worker registration (apps/web service-worker)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | registration through `trustedScriptUrl`; the workers left (below)                                                                                                    |
      | (c) engines                       | 1     | packages/xlsx-wasm worker                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | left                                                                                                                                                                 |
      | (c) libraries                     | —     | pdf.js (`new Worker(workerSrc)`, DOMParser; no Trusted Types support), tesseract.js (worker, `importScripts`; none), Mermaid (`innerHTML` of its SVG; uses DOMPurify), KaTeX (`innerHTML` in `render`; none, we use `renderToString`), Univer (`innerHTML`, DOMParser, `createContextualFragment`; none), react-dom (`dangerouslySetInnerHTML`; none), prosemirror-view (own policy `ProseMirrorClipboard`), tiptap core (`innerHTML`, DOMParser; none), DOMPurify (own policy `dompurify`, or `TRUSTED_TYPES_POLICY`), Svelte (own policy `svelte-trusted-html`, `{@html}` takes a TrustedHTML), three.js (loaders: DOMParser, workers; none), modern-screenshot and html2canvas (`srcdoc`, `insertAdjacentHTML`, workers; none), onnxruntime-web, mediabunny, @jsquash/avif, ag-psd (workers; none), WaveDrom (`innerHTML`; none), vendored foliate-js (DOMParser for every chapter, `innerHTML`; none), the LibreOffice converter (Emscripten pthread workers; none) | left                                                                                                                                                                 |

      Not sinks: `new Function` in `apps/pdf/src/engine/forms/sandbox.ts` runs inside
      QuickJS-WASM; `shells.ts` and `embed.ts` build markup strings for exported files.

    - _Step 4, enforce._ Preconditions: a collected Chromium run (above) whose remaining
      reports are only the known ones listed here, then E2E consoles clean in all three
      browsers. Known remaining: Vite's worker constructors pass a URL, which the bundler
      writes (wrapping the `new URL(…)` stops Vite from bundling the worker), and the
      libraries in group (c). For their script URLs there is a narrowly scoped `default`
      policy (security review 2026-11-13): `createScriptURL` only, same origin and `blob:`
      as `trustedScriptUrl`, anything else refused; no `createHTML` and no `createScript`,
      so every HTML sink still needs a named policy and no script text is made trusted.
      `installDefaultPolicy` (`@gladoffice/platform/trusted-types`) creates it once per
      document or worker; `@gladoffice/platform/trusted-types-default` is the first import
      of each page entry (`main.ts`, `editor-runtime.ts`) and of the
      PDF office converter's worker, which starts OCR and raster workers of its own, before
      any module can start a worker. Acceptance: `the default policy takes script URLs from the page
origin or blob: only, and no HTML or script` (`packages/platform/tests/trusted-types.test.ts`),
      `each page entry installs the default Trusted Types policy before anything else runs`
      (`apps/web/tests/static-headers.test.ts`). A worker whose code is not ours
      has no default policy: tesseract.js's `importScripts` in its blob worker reports under
      that worker's own copy of the header. tiptap's
      `injectCSS` would write its stylesheet with `innerHTML`: every editor sets
      `injectCSS: false` and Docs loads the same rules as `apps/docs/src/renderer/tiptap.css`
      (`no tiptap editor writes its own stylesheet; Docs ships it as a file`,
      `packages/platform/tests/trusted-sinks.test.ts`). Then the directive moves into the enforced
      CSP (the test above changes visibly) and into the desktop app's CSP; the style site
      and the present and embed frames get their own plans.

  `check-web-build` fails when `dist`, `dist-styles`, `dist-help` or `dist-docs` (99,000 files each), `dist-tmpl`, `dist-img` (and each further
  `dist-img<N>`), `dist-font`, `dist-styles-thumb` or `dist-styles-preview` (20,000 each) exceeds its limit
  (`tools/tests/check-web-build.test.mjs`: `a site over the host's file limits fails the
build check`). A build without the template, picture or font site keeps those files in
  `dist/templates/`, `dist/templates/img/` and `dist/fonts/`; the check then counts each
  of these folders as the site it stands for (a file counts for the deepest of them;
  `dist/templates/img/` as each picture site, split by name as the deploy splits it),
  and `dist` without them as the main site, so a local build checks the same limits a
  deploy meets (`a local build counts its templates, pictures and fonts folders as their
own sites`). The style site's `styles/thumb/` and `styles/preview/`, there when it is built
  without its thumbnail and preview sites, count the same way (styles-site.md, File count).

- **Fonts.** GladOffice fonts are self-hosted and served from our own domain; device
  fonts make no request. One catalogue, loader and picker serve every editor
  ([fonts.md](fonts.md)). A family is loaded when it is first used. Browsers get every
  font as WOFF2: the hosted fonts are WOFF2, and the metric-compatible faces bundled in
  the app (Carlito GO, Caladea, Liberation) draw from WOFF2 siblings of their TrueType
  files, which only the PDF exports fetch (2026-11-10; fonts.md, Bundled
  metric-compatible faces). PDF.js's own standard fonts and the PDF editor's font
  programs stay as PDF.js and the editor read them.
- **Pictures are WebP** (owner decision, 2026-11-10). Every raster picture GladOffice ships
  or serves is WebP: the template and library pictures (and their thumbnails), the style
  site's thumbnails and heroes, the README screenshots; their generators write WebP
  (`packages/templates/tools/images/`, `apps/styles-site/scripts/render.mjs`). Exceptions,
  each listed in `RASTER_EXCEPTIONS` (`tools/check-web-build.mjs`): icons, logos and line
  art are SVG; the app icons stay PNG or ICO (`favicon.ico`, `apple-touch-icon.png`, the
  manifest's `icon-192.png`, `icon-512.png` and `icon-maskable-512.png`, and outside the
  web build the desktop, Android and browser-extension icons); the share pictures that
  link previews read stay JPEG or PNG (`og-image.png`, the style pages'
  `styles/preview/share/*.jpg`); the picture library's pixel pictures stay PNG and APNG at
  their native grid size (`img<N>-pixel-<asset id>.png`; owner decision, 2026-12-04;
  `packages/templates/IMAGES.md`, section 11c). A picture that goes into an exported file becomes JPEG or
  PNG as it is exported (Office compatibility on save, above). The picture sources in
  `packages/templates/assets/src/` stay lossless PNG and are never published. Pictures
  inside a third-party bundle (data URLs in a dependency's code) are not ours to change.
  Checked by `tools/check-web-build.mjs` over `dist` and every site built beside it;
  acceptance: `a raster picture that is not WebP fails the build check, except app icons,
share pictures and pixel pictures` (`tools/tests/check-web-build.test.mjs`).
- **Style site** (owner decisions, 2026-10-28; moved 2026-10-31; its own Worker 2026-11-13).
  `https://gladoffice.com/styles/`, a static-assets Worker of its own on the `/styles` routes
  of the one domain (Hosting, above): `bun run build:styles-site`
  builds it into `dist-styles/styles/` (template thumbnails into `dist-styles-thumb/` for
  `thumb0.gladoffice.com` when `GLADOFFICE_STYLES_THUMBS_URL` is set, the live website
  previews in each of their languages into `dist-styles-preview/` for
  `preview0.gladoffice.com` when `GLADOFFICE_STYLES_PREVIEWS_URL` is set), which deploys
  as it is (`wrangler.styles.toml`); `dist/sitemap.xml` lists its sitemaps
  (`tools/sitemap-index.mjs`, run by `bun run build:site`). `check-web-build` counts
  `dist-styles/` against its own Worker's 99,000 files.
  Cloudflare setup and actual deployment remain with the owner. The app's service
  worker leaves `/styles/` alone. A static page for every style in all 21 languages,
  wearing the main site's top bar, its pictures from the
  picture sites and its fonts from the font site, linking into the app with same-origin deep
  links (shell.md, Deep links). [styles-site.md](styles-site.md).
- **Fonts site** (decided 2026-10-15). The GladOffice fonts are about 12,400 files
  (unicode-range WOFF2 slices, a `faces.json` and a license per family, and
  `manifest.json`). They have a site of their own (decided when the main site was a Pages
  project of 20,000 files, and kept by the hosting decision, above): the deployed build
  serves them from `https://font0.gladoffice.com/`, numbered like the
  template sites (`font.` stays free for a future web page). It works like the
  template site (Templates, below):
  - `bun run build:web` with `GLADOFFICE_FONTS_URL` set writes `packages/fonts/hosted/`
    as it is to `dist-font/` (`<slug>/<file>`, `manifest.json`) with a `_headers` file:
    every file `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy:
cross-origin`; the WOFF2 files, named by their content hash, `Cache-Control: public,
max-age=31536000, immutable`; the JSON, CSS and zip files `no-cache` (revalidated by ETag:
    their names are fixed). CORP was `same-site` until 2026-11-02; a style prompt's
    `font.css` is linked from any site, and a stylesheet link is a no-cors request that
    `same-site` refuses (Chromium: `ERR_BLOCKED_BY_RESPONSE.NotSameSite`). The fonts were
    already public through CORS, so nothing else changes. The rules for
    `Cache-Control` do not overlap, because a host that joins the values of rules
    matching the same path would join them. Font files are public data. The fonts are
    then not in `dist` at all: no `fonts/` folder and no hosted file under `assets/`.
  - Stylesheets and downloads (2026-11-02; stylepick.md 8.1, Fonts). The build adds to
    every family's folder a `font.css`: one `@font-face` per hosted file from `faces.json`
    (`fontFaceRule`, `packages/fonts/src/face-rule.ts`, the loader's own rules: family
    name, weight or weight range, style, stretch, `unicode-range`, `font-display: swap`),
    with absolute URLs on the font site (`GLADOFFICE_FONTS_URL`); and a download per face
    (owner decision, 2026-11-03), `<slug>-<face>.zip`, the face named by its weight or
    weight range and `-italic` for an italic face (`faceKey`, `face-rule.ts`: `400`,
    `100-900`, `400-italic`), holding that face's WOFF2 slices, the licence and a
    `font-<face>.css` with relative URLs (stored, not compressed: WOFF2 is compressed
    already; fixed dates, so a zip is the same every build in every time zone: the desktop
    app's pinned list has its own build's zips). The zips of one family unzip
    into the same folder: each face's stylesheet has its own name, and the licence is the
    same file in each. Until 2026-11-03 a family had one `<slug>.zip`; GladOffice WenKai GB
    (2 weights × 608 slices) made 25,470,419 bytes, 0.7 MB under the 25 MiB file limit,
    so the downloads are per face. Without a font site, `dist/fonts/` gets the relative
    `font.css` only, no zips. On 2026-11-03 that is 17,151 files on the font site for 408
    families (687 zips; under the 20,000 limit); the largest zip, Chiron Hei HK 200–900,
    is 17,971,848 bytes. `check-web-build` checks every family's `font.css`, a zip for
    every face of its `faces.json` and no family zip, and their URLs
    (`fontStylesheetErrors`; `tools/tests/check-web-build.test.mjs`: `every family's
font.css and face zips are on the font site, with URLs under it`). Unit:
    `apps/web/tests/font-site.test.ts` (`writes a family's font.css from its faces,
absolute on the font site or relative`, `zips each face's files, licence and a relative
font-<face>.css, the same every time`, `a zip carries the same date in every time zone`,
    `names a face by its weight or weight range and style`). Chromium (`e2e/web/font-css.spec.ts`, its own servers on
    4651 and 4652, no app): `a page linking the font site's font.css draws in the font`,
    `a page serving a family's unzipped face downloads draws in the font`.
  - Further sites (owner decision, 2026-11-19; `font0` then had 17,156 files, 85.8 %, and one
    CJK family with its weights costs 700 to 1,300). As with pictures, a family's site is
    given by its slug alone (`fontSite`, `packages/fonts/src/sites.mjs`): a slug that starts
    with `font<N>-` (N ≥ 1) is on site N, `font<N>.gladoffice.com`; every other family is on
    `font0`, so no family moves and no table is needed. New families go to `font1`
    (`NEW_FONT_SITE`): `packages/templates/tools/fonts/fetch.mjs` names a family it has not
    hosted before `newFontSlug(<slug>)`, `font1-<slug>`, and `packages/fonts/tools/slice.py`
    does the same (`hosted_slug`); a family already in `manifest.json` keeps its folder.
    `GLADOFFICE_FONTS_URL` lists the sites in order, comma-separated
    (`https://font0.gladoffice.com/,https://font1.gladoffice.com/`); the build writes site N
    to `dist-font<N>/` (site 0 to `dist-font/`, with `manifest.json`), each family's
    `font.css` and zips with URLs on its own site, the same `_headers` on every site, and every
    site to the main site's `font-src` and `connect-src`; a build fails when a family's site is
    not listed (`writeFontSites`, `apps/web/config/font-site.ts`). One entry, such as a
    build's own `fonts/` folder, serves every family. `fontFileUrl(slug, file)` picks the
    family's site, the service worker keeps every font site in its font cache, and the style
    and Help sites fill their `{FONTS}` placeholders per family (`withFontSites`); a style
    prompt names each family's stylesheet and downloads on its own site (`FONT_SITES`,
    `packages/stylepick/src/prompt/style-prompt.ts`). The desktop and mobile apps name both
    sites. The first `font1-` family is Fusion Pixel 12px (`font1-fusionpixel12px`, 2026-11-19;
    fonts.md, The pixel Chinese family).
    When `font1` nears 20,000 files, raise `NEW_FONT_SITE` and open `font2` the same way.
    Acceptance: `a family's slug gives its font site` (`packages/fonts/tests/urls.test.ts`),
    `puts each family on the font site its slug gives` (`apps/web/tests/font-site.test.ts`),
    `keeps every font site in the font cache` (`apps/web/tests/service-worker-cache.test.ts`),
    `every family's font.css and face zips are on the font site, with URLs under it`
    (`tools/tests/check-web-build.test.mjs`, with a second site), and
    `test_a_new_family_goes_on_the_open_font_site` (`packages/fonts/tools/test_slice.py`).
  - Browsers load a cross-origin `@font-face` source only with CORS (Chromium and
    Firefox refuse it without `Access-Control-Allow-Origin`; tested 2026-10-15 in all
    three engines), and `fetch()` of font bytes (PDF subsets, export embedding,
    printing) needs it everywhere. The main site's CSP adds the font origin to
    `font-src` and to `connect-src` (which already allows `https:`).
  - Without the variable (local and CI builds, E2E) the build writes
    the same files to `dist/fonts/` (no `_headers` of its own) and the app loads them
    from there exactly as from the font site, relative to the page. The desktop and
    mobile apps set it and load fonts from the font site on use
    ([desktop.md](desktop.md#what-the-app-carries), owner decision 2026-11-10); the CLI reads
    `packages/fonts/hosted/` from disk. No build turns font files into modules or
    hashed assets: their names are already content hashes, and a table of 12,000
    asset URLs slowed every build and test. Only `manifest.json`, the catalogue, is
    imported. Dev servers and unit tests read the package's own files
    (`packages/fonts/hosted/`, through the dev server's `/@fs/` paths).
    `check-web-build` fails when a chunk holds a hosted font file other than
    `manifest.json`, when a build with the variable has fonts in `dist` or no
    `dist-font/_headers`, and when a build without it has no `dist/fonts/`
    (`tools/tests/check-web-build.test.mjs`: `font files in the main site fail a build
with a font site`, `font files in a chunk fail the build check`).
  - `fontFileUrl(slug, file)` (`packages/fonts/src/urls.ts`) is the one place that
    turns a hosted file into a URL; the loader, the export embedding, `sfntBytes`
    (the PDF editor's and every PDF export's subsets), the picker's previews and
    Sheets printing all go through it (`fonts load from the font base URL`,
    `packages/fonts/tests/urls.test.ts`).
  - The service worker answers font-site requests, and `fonts/` requests on its own
    origin, from an unversioned cache, `gladoffice-fonts`, so a font used once draws
    again offline and across releases. A WOFF2 file never changes, so a cached one
    answers without a request; other files (`faces.json`) come from the network
    first and from the cache offline. Only successful CORS or same-origin responses
    are kept, never opaque ones (`apps/web/tests/service-worker-cache.test.ts`:
    `keeps font-site fonts in the font cache and serves them offline`, `never keeps an
opaque font response`). The files under `dist/fonts/` are not in its precache or
    asset list.
  - The third-party notices list every hosted family the build serves, from either
    site (`tools/web-notices/tests/generator.test.mjs`: `fonts served from the font
site are listed in the notices`).
  - The math font, STIX Two Math, is a hosted family like the others (one whole WOFF2,
    `stixtwomath/`; fonts.md, The math font). Docs declares it only for a document with
    an equation, so it costs nothing elsewhere.
  - Deploy the font site before the main site, with the template sites. A family the
    main site's catalogue names must already be there.
  - Local runs: `node tools/serve-static.mjs dist-font 4176` serves the font site with
    its `_headers`, a third origin of the same site as `127.0.0.1:4174`.
  - Acceptance (`e2e/web/font-site.spec.ts`; with `GLADOFFICE_TEST_FONTS_URL` it checks
    the font site, without it the main site's `fonts/`): `the font site serves fonts to
the main site` (font site only), `a GladOffice font loads from the font site`,
    `a font used once draws again offline`, `a PDF export embeds subsets of fonts from
the font site`. Unit: `apps/web/tests/font-site.test.ts` (`writes the font site with
public headers`, `writes the main site's fonts folder without headers of its own`,
    `allows the font site in the main site's CSP`).
- **Templates** (decided 2026-10-13). Thousands of templates and their pictures would
  push the main site past the file limit, so the deployed build serves them from a
  template site on a subdomain of our own domain, `https://tmpl0.gladoffice.com/`.
  Subdomains of this kind carry a number (`tmpl0`, `tmpl1`, ...) so that `tmpl.` stays
  free for a future web page (decided 2026-10-15):
  - `bun run build:web` with `GLADOFFICE_TEMPLATES_URL` set writes the template site to
    `dist-tmpl/`: every template in its shard, `template/<xxx>.json` (Template shards,
    below), `img/<name>` for every picture (unless
    a picture site serves them, Pictures site below), the template text translations packed per language (`translations/<lang>/<xx>.json`,
    256 shards a language; template-semantics.md, Translations) and a
    `_headers` file (`Access-Control-Allow-Origin: *`, `Cross-Origin-Resource-Policy:
cross-origin`, `Cache-Control: no-cache`). Templates are public data. CORP was `same-site`
    until 2026-11-06 (owner decision): a picture drawn as a CSS `background-image` is a
    no-cors load, which `same-site` refuses between origins that are not one site (locally
    127.0.0.1:4174 and :4175; Chromium: `ERR_BLOCKED_BY_RESPONSE.NotSameSite`), and
    `cross-origin`, as on the font site, also lets pages of other sites show them. The main site's
    CSP adds the template origin to `img-src` when the pictures are there (not with a
    picture site), and the template origin and the music library's to `connect-src`
    (`lets the main site fetch from the template and music origins`), so `connect-src`
    names every site of ours the app fetches from (security review 2026-11-13).
    The template JSON files and pictures are then not in `dist` at all.
  - Without the variable (local and CI builds, E2E) `bun run build:web`
    writes the same files into the main site, `dist/templates/` (no `_headers` of its
    own), and the app fetches them from there exactly as from a template site, relative
    to the page. No build turns templates, pictures or translation shards into modules:
    bundling them as JavaScript peaked at about 11.5 GB of memory. With files, both
    builds peaked at about 6.8 GB under the then default 8 GB heap of
    `apps/web/scripts/build.mjs` (2026-10-15); what the build's memory is made of since,
    and what brought it back under 8 GB, is the next item. A CI runner with 16 GB of memory
    fits it. `check-web-build` fails when a chunk of either build holds template
    content (`tools/tests/check-web-build.test.mjs`: `template content in a chunk fails
the build check`), and when a build without the variable has no `dist/templates/`. Only the deploy build sets the variable. A `dist` without it or
    `GLADOFFICE_FONTS_URL` has about 25,200 files (2026-10-15: 1,174 of the app, 11,674
    templates, 12,360 fonts), over the host's limit and not meant to be deployed; the
    deploy build's `dist` has 1,174, `dist-tmpl` 11,675 and `dist-font` 12,361.
  - Build memory (measured 2026-11-28 with `tools/build-memory`, README there): Rollup keeps
    the syntax tree of every module it loads until the files are written, so the peak is the
    module graph plus what writing adds, and what the build loads is what it costs (about
    5 GiB of live heap for 100 M characters of code). The build of `fix/b39-integration`
    (`a9dc1c4dfc`) loaded 43,192 modules (192 M characters: 5.95 GiB live after loading,
    6.6 GiB of heap in use when rendering ended; the 39 worker bundles are 5,000 more modules,
    held only while each builds) and peaked at 8,753,584 KB resident (8.35 GiB) as it began
    to write the files. Nothing needed bisecting: four things were loaded for nothing or held at
    once, each fixed where the build reads it, and the output is byte for byte the same
    (the version hash and the module lists in `gladoffice-build.json` and the whole of
    `check-web-build`'s output are identical).
    (1) The dev-only template loaders: `picture-library.ts` ended two `if` branches of the
    build constant in a `return`, and esbuild's define pass drops a dead ternary or `else`
    branch but not what follows a `return`, so every build loaded `catalog-bundled.ts` and
    with it the 399 catalog, search and library JSON files as `?raw` modules (55 M
    characters, 0.26 GiB), then dropped them. Acceptance, in
    `packages/templates/src/dev-loaders.test.ts`:
    `a build leaves no import of the dev-only template loaders`.
    (2) `ownLucideIcons` gave each of 12 packages a copy of the whole lucide barrel (1,869 icon
    modules each, 22,500 together) for the 20 to 300 icons it uses: the copy now holds the
    icons the package's sources import by name (a package that imports more than names keeps
    the whole barrel). Acceptance, in `apps/web/tests/own-lucide-icons.test.ts`:
    `keeps exactly the requested icon exports in barrel order and preserves the helpers`,
    `every owner imports only values available in the installed Lucide barrel`.
    (3) The barrel of `@fluentui/react-icons` loads 30 chunks of sized icons (13 M characters)
    that Sheets' icon catalog never imports: `fluentIconsWithoutSizes` leaves them out
    (`apps/web/tests/fluent-icons-without-sizes.test.ts`). Together (2) and (3) are 0.63 GiB.
    (4) Vite's size table gzipped every chunk and asset at once as the files were written
    (about 0.4 GiB more at the peak): `build.reportCompressedSize` is off, and
    `config/static-output.ts` measures the sizes it needs.
    After: 22,602 modules (110 M characters, 5.06 GiB live after loading) and a peak of
    7,304,808 KB resident (6.97 GiB), 1.38 GiB less, at an 8 GiB heap; with its esbuild
    child 7.44 GiB. `GLADOFFICE_BUILD_HEAP_MB` defaults to 8 GiB again (12 GiB from
    2026-11-26 to 2026-11-28). The next such group shows in `modules.json` of a
    `BM_STOP=buildEnd` run of the harness.
  - Dev servers and unit tests have no `dist`: there `loadTemplate` reads the package's
    own files through `import.meta.glob` (`packages/templates/src/bundled.ts`), which
    loads one template at a time. The CLI reads the template folder from disk.
  - **Motion previews** (owner decision, 2026-11-20). Every video template (categories
    `video`, `mobile-video` and `social-story`) has two data files, made by
    `node packages/templates/tools/motion-previews.mjs <id…> | --all` (a new video template
    gets its pair the same way): a poster `<id>.webp` (640 px on the long side, a real frame
    at the film's signature moment) and a 3-second muted looping clip `<id>.mp4` (H.264
    yuv420p, 360 px on the long side, 30 fps, faststart, no audio track, starting at exactly
    the poster's frame; its last five frames blend back into the first, so the loop returns to
    the poster without a jump). The frames are the video export's own (the CLI's `render
--time` and `--around`); ffmpeg encodes them, for the gallery's and Home's video cards (shell.md, Video
    cards). They live in `packages/templates/assets/motion/`, which git ignores; it is a
    packed folder (group `motion`, optional: published, but the push tier's web build does not fetch it; Large files
    outside git, below). A build copies the folder, when present, into the template files'
    `motion/` folder (`dist-tmpl/motion/`, served from tmpl0 in a deploy, or
    `dist/templates/motion/`); dev servers and unit tests read the package's folder, like the
    pictures. `motionPreview` (`packages/templates/src/pictures.ts`, beside `pictureUrl`) is
    the one place that turns an id into these URLs, and the artboard reaches it only through
    `TemplateLibrary.motion`. In a deploy build the main site's CSP adds the template origin
    to `media-src` (and to `img-src`, as for the pictures); the template site's CORS and
    CORP `cross-origin` already let the main site's COEP accept them. The service worker
    leaves the clips to the network (browsers fetch video in ranges, which a cache cannot
    hold) and keeps the posters in the template cache. Not on `thumb0`: the style site's
    build rebuilds that site wholesale. A missing folder, or a missing file, is no error: a
    card without a poster draws its live render. A build (or dev server) whose checkout has no
    poster in the folder asks for none (`GLADOFFICE_MOTION` empty, `hasMotionPreviews` in
    `apps/web/config/template-site.ts`), so a build without the motion pack makes no request
    that would 404 (batch36 E2E, 2026-11-21). The production run keeps its manifest in
    `packages/templates/src/motion-previews.json` (template id → `{ t, source }`: the poster
    time in ms and whether it came from the film's plan, automatically or was checked); the
    app does not read it. Without an entry the tool scores frames every 0.5 s (full: detail
    and coverage; settled: little change from the frames around it; never the opening second
    or the last 3 s) and writes a sheet of the best candidates to `.render/motion-sheets/` for
    a check, which records the chosen moment as `checked`. Tool tests: `the automatic poster is
a full, settled frame, never the opening or the end`, `the clip ends fading into its first
frame, so the loop does not jump` (`packages/templates/tools/motion-previews.test.mjs`). Acceptance: `a motion preview is a video template's poster and clip, beside
the template files in every build mode` (`packages/templates/src/template-site.test.ts`),
    `copies the motion previews beside the template files when there are any`, `lets the
main site play media from the template origin only`
    (`apps/web/tests/template-site.test.ts`), `leaves motion clips to the network and keeps
posters in the template cache` (`apps/web/tests/service-worker-cache.test.ts`).
  - The main site imports only `src/index.json`, a summary of ids, categories and
    available text translations, and `src/shelf.json`, the Home strip's daily rotation
    pools for every interface language, reduced to what a card needs (shell.md, Home ›
    Templates › Home strip). Full metadata
    lives in `catalog/<category>.json`, with the names in Traditional Chinese, Spanish,
    Japanese and Korean in `catalog/<category>.<lang>.json` (the reader's language
    only); descriptions, excerpts and facets live in
    `search/<category>.json` (the text: the build copies its translated tags into
    `search/<category>.tags.json` for the tag filter, and it
    makes the files below). The template-site build (`writeTemplateFiles`) combines the
    catalogue and search JSON into two index files per category,
    `search/<category>.idx` and `search/<category>.cjk` (gzipped by us, since the host
    compresses text types only; the format and the fallback to the text are in
    editors/design.md, Templates › search index › Prebuilt; a search fetches the `.idx` of
    its scope and the `.cjk` only for a query with CJK). Both build modes generate these files
    outside the source tree in 10–20 s of one core. A checkout searches the text. The multilingual
    lexicon is the same for every category and lives in numbered hash buckets, `search/lexicon.<lang>.<n>.json`, with each language's
    bucket count in `lexicon-shards.json`. Generation splits a language until every
    bucket fits its unchanged budget; the browser and CLI load only the buckets needed
    by the query's folded terms, phrases and CJK substrings, reusing each file
    (quality.md, Template catalogue); the Looks filter's names
    in `search/looks.<lang>.json`, fetched when it first opens (template-semantics.md,
    Styles and looks). All are served alongside templates in either build mode and cached
    by the template service worker on use. Acceptance (`apps/web/tests/template-site.test.ts`):
    `writes category catalogues, search data and the picture index in either build mode`.
    Home reads no category catalogue or search data until the user browses or searches.
  - **Summary format.** `src/index.json` and `src/shelf.json` are bundled into the main
    site, so they are stored in columns, not as one object per template (2026-11-23: with
    12,101 templates the two were 248.5 KiB Brotli against their 250 KiB budget; columns
    bring them to about 196 KiB with the same data). Each file is one JSON object, field
    name → column: either an array with one value per row (`null` where the row has none),
    or, for a field whose values repeat, `{ "v": [distinct values], "i": [one index into v
per row] }`. The summary's rows are the catalogue's templates in its order (newest
    first); `category`, `tr` and `occasions` are tables, `id` and `importance` arrays. The
    shelf's rows are Home's cards in summary order; instead of a card's id, category and
    translations, which the summary holds, its `at` column gives its summary position as the
    step from the previous card's (the first card's step from 0); `width`, `height`,
    `author` and `lang` are tables, its names per interface language columns named
    `i18n.<lang>`. Decoding (`decodeSummary`, `decodeShelf` in
    `packages/templates/scripts/summary-core.mjs`, `@gladoffice/templates/summary-core`)
    gives the same objects as before, a `null` left out, the shelf's cards by id; every
    reader goes through it (the shell, the CLI, the style site, `tools/check-web-build.mjs`,
    tests and E2E specs). Acceptance (`packages/templates/src/summary-core.test.ts`): `the
summary decodes to the catalogue's entries in its order`, `repeated summary values are
stored once`, `the shelf decodes to its cards by id, with id, category and translations
from the summary`, `a shelf card outside the summary is an error`.
    A category gallery or editor panel loads only its scope; choosing All explicitly
    loads all categories in that scope. Search resources load only for a nonempty query,
    never on focus. Cross-category search reads each category to preserve tag, body and
    multilingual matches. The CLI uses the same category files and search algorithm.
    Failed loads are reported with a retry action and failed requests can be retried;
    changing category or query cannot install an older result.
    `loadTemplate` fetches
    the template's shard, `<site>template/<xxx>.json`, takes its entry and points `asset:` pictures (images, page backgrounds, picture and
    texture fills; packages/templates/IMAGES.md, Embedded pictures) at `pictureUrl(name)`: the picture
    site, or `<site>img/<name>` without one (Pictures site, below). Opening a
    template inlines its pictures as data URLs (`inlineTemplateImages`), so documents,
    exports and saves never refer to the template site; gallery previews load pictures
    by URL with `crossorigin="anonymous"`.
  - The service worker answers template-site requests, and `templates/` requests on its
    own origin, from an unversioned cache, `gladoffice-templates`, and refreshes it from the
    network (stale-while-revalidate), so a template opened once opens again offline and
    across releases. It keeps only successful CORS or same-origin responses, never
    opaque ones (`apps/web/tests/service-worker-cache.test.ts`: `keeps same-origin
templates in the template cache and serves them offline`). The files under
    `dist/templates/` are not in its precache or asset list. It fetches each URL afresh, with no credentials and none
    of the page's headers, so the request never needs a CORS preflight, which a static
    host does not answer.
  - Deploy the template site before the main site: a new id in the main site's
    catalogue must already exist there. The template site only grows; a template removed
    from the catalogue stays on it for at least one release, for clients still on the
    previous version.
  - **Template shards** (decided 2026-11-17). The site serves the templates packed into a
    fixed set of 4,096 files, `template/<xxx>.json`, so a new template adds no file:
    `<xxx>` is three hex digits of the 32-bit FNV-1a hash of the id modulo 4,096 (the hash
    of the translation shards), and a shard is `{ "<id>": <template>, … }` as compact JSON
    without the `i18n` source hashes. Every shard is written, an empty one as `{}`, so the
    count never changes. `packages/templates/scripts/shards.mjs` (`templateShardFile(id)`,
    exported as `@gladoffice/templates/shards`) is the one resolver: the build that writes
    the shards, `loadTemplate`, `check-web-build` and the E2E specs all name a template's
    file through it. The package's own `templates/<id>.json` stay one file per template:
    authoring tools, the render and critic tools, the CLI and MCP tools and dev servers
    (`bundled.ts`) read those sources, not the site. The template site's first public
    release already has shards, so no client asks for the old `<id>.json` files.
    - Shard count, measured 2026-11-17 over 11,737 templates (1.55 GB as authored, 4.8 KB
      Brotli at the median and 18.6 KB at the 95th percentile per template): with 4,096
      shards (2.9 templates a shard, 240 empty) a shard is 114 KB raw and 12 KB Brotli at
      the median, 365 KB raw and 32 KB Brotli at the 95th percentile, 66 KB Brotli at most;
      the shard a reader opens is 16 KB Brotli at the median and 37 KB at the 95th
      percentile. 2,048 shards gave 51 KB Brotli at the 95th percentile; 8,192 gave 22 KB
      but would take 8,192 of the site's 20,000 files. The site had 19,783 files with
      one file per template and has about 12,150 with shards.
    - The shards are fetched afresh on every open, never kept parsed in memory: an opened
      template is the reader's own copy. The browser and the service worker cache them as
      files, so a template opened once opens again offline, and so does every other
      template of its shard. The worker answers a shard from its cache first, so a shard
      without the id is asked for once more past it and any cache (`?fresh=<time>`): a
      template published since that copy opens at once (`asks the network again for a shard
a cache kept from before the template was published`).
    - The image library's picture index (`library/`) is written into a folder named by the
      content of its files, `library/<hash>/` (`libraryFolder`, apps/web/config/template-site.ts),
      and its head also at `library/index.json` with `rev: "<hash>"`: its shard, sentence, names
      and keyword files point into the head's tables by position, so a page reads every file
      from the folder its head names, never a head a cache kept from one release with a shard
      of the next. A client of any release reads the site's head, so an older app or desktop
      install keeps working after the index changes; a head whose folder the site no longer
      has (a 404 there: the head came from a cache) is read once more past the caches
      (`?fresh=<time>`) and the next read takes it. Activation drops another build's folder
      from the template cache, never the head (`apps/web/tests/template-site.test.ts`:
      `writes the picture index into a folder named by its content`;
      `packages/templates/src/template-site.test.ts`: `reads the picture index from the folder
its head names, and a stale head once more past the caches`;
      `apps/web/tests/service-worker-cache.test.ts`: `drops another release's picture index
from the template cache`).
    - Acceptance (`apps/web/tests/template-site.test.ts`): `a new template adds no file to
the template files`, `writes every template into the shard its id resolves to`;
      (`packages/templates/src/template-site.test.ts`) `loads a template from its shard on
the template site`; (`packages/templates/src/shards.test.ts`) `a template id resolves to
one of a fixed set of shards`; (`tools/tests/check-web-build.test.mjs`) `template files
outside the fixed shards fail the build check`.
  - Each template site is one Cloudflare Pages project and holds at most 20,000 files.
    The template shards are a fixed 4,096 of them, whatever the number of templates; the
    rest are the translation shards, catalogues, search data, the style data, the music
    library and the SVG samples (or, without picture sites, the pictures, about 8,000
    templates' worth). When it is full, the next site
    (`tmpl1.gladoffice.com`, then `tmpl2`...) takes the folders that grew: the catalogue then
    records where they are, and existing files never move.
  - Local runs: `node tools/serve-static.mjs dist-tmpl 4175` serves the template site
    with its `_headers`. The different ports on `127.0.0.1` are different origins;
    [Chromium's CORP `same-site` check](https://chromium.googlesource.com/chromium/src/+/main/services/network/public/cpp/cross_origin_resource_policy.cc)
    excludes IP hosts; with CORP `cross-origin` (since 2026-11-06) a picture loads there
    with CORS (`crossorigin="anonymous"`, as the gallery previews do) or without it (a CSS
    `background-image`), as it does from a Cloudflare preview URL (`*.pages.dev`, another
    site) and from pages of other sites.
  - Acceptance (`e2e/web/template-site.spec.ts`; with `GLADOFFICE_TEST_TEMPLATES_URL` it
    checks the template site, without it the main site's `templates/`):
    `the template site serves templates and pictures to the main site` (template site
    only), `gallery previews and opened templates load their pictures from the picture site`
    (Pictures site, below), `a deck from the template site exports to PowerPoint with its pictures`,
    `a template opened once opens again offline`,
    `a template missing from the template site says it could not open`. Unit:
    `loads a template and its pictures from the template site`,
    `loads a template and its pictures from the build's own templates folder`
    (`packages/templates/src/template-site.test.ts`) and `apps/web/tests/template-site.test.ts`
    (`writes the main site's templates folder without headers of its own`).
  - Category loading acceptance: `Home loads shelf candidates without category catalogues`,
    `a category gallery searches and opens a template without other categories`,
    `a search in All fetches each category's own index file and no combined file`,
    `editor template libraries load only their category scope`,
    `a loaded category can be searched again offline`,
    `a failed category load can be retried`, and
    `CLI category search reads only its category files`.
- **Pictures site** (decided 2026-10-20). The template pictures are about 7,800 files
  (about 15,000 at 11,000 templates), too many to share a site with the templates, so the
  deploy build splits by type: the template site keeps the template JSON, translation
  shards, catalogues and search data, and the pictures go to a picture site,
  `https://img0.gladoffice.com/`, numbered like the template and font sites. It works like
  the font site (Fonts site, above):
  - `bun run build:web` with `GLADOFFICE_IMAGES_URL` set writes every picture of
    `packages/templates/assets/img/` to `dist-img/<name>`, at the site's root, with a
    `_headers` file: every file `Access-Control-Allow-Origin: *`,
    `Cross-Origin-Resource-Policy: cross-origin` (`same-site` until 2026-11-06, as on the
    template site above), `X-Content-Type-Options: nosniff` and `Cache-Control: no-cache`. Picture names are not content hashes (the picture tools
    replace a picture under its name with `--force`, and some were), so a browser
    revalidates each one with its ETag, as on the template site; there is one
    `Cache-Control` rule. The pictures are then neither in `dist` nor in `dist-tmpl`:
    no `img/` folder in either. The deploy build of 2026-10-20 has 1,186 files in
    `dist`, 7,786 in `dist-tmpl`, 7,833 in `dist-img` and 13,247 in `dist-font`.
  - Pictures are fetched as well as shown: gallery previews load them with
    `crossorigin="anonymous"`, and opening a template reads their bytes to inline them
    (`inlineTemplateImages`), which every later export, PowerPoint and PDF, and every
    save then use. Both need CORS. The main site's CSP adds the picture origin to
    `img-src` and to `connect-src` (which already allows `https:`).
  - `pictureUrl(name)` (`packages/templates/src/index.ts`) is the one place a build
    turns a template picture into a URL; `loadTemplate` resolves every `asset:` picture
    through it, so the canvas, gallery cards and previews, the editors' template
    panels, and through the inlined bytes every export and save, use it. Documents
    never refer to a picture site. Dev servers and unit tests read the package's own
    pictures (`bundled.ts`); the CLI reads them from disk.
  - Without the variable (local and CI builds, E2E, and a build that
    sets only `GLADOFFICE_TEMPLATES_URL`) the pictures stay with the template files:
    `dist/templates/img/`, or `img/` on the template site, exactly as before the split,
    so a template-site deploy without a picture site keeps working.
  - Card pictures (2026-12-26). A card of Home's strip draws page 1 live in a box 168 px high,
    so every web build also writes, for each template the strip can show on any day and in any
    language (`src/shelf.json`), the WebP images of its page 1 at twice the size the card
    draws them: `dist/card-pictures/<name>` (about 1,900 files, 30 MB), on the app's own site, as the
    template and picture sites are nearly full. A picture on several cards has the largest size
    needed; one that would not get smaller is copied. The strip's cards read them through
    `TemplateLibrary.cardPage`; the gallery, previews and opened designs keep the full pictures,
    and so do page backgrounds, shape fills and a phone card's later screens. A small picture
    that does not load gives way to its full one, alone. The service worker keeps them in the
    template cache. Offline, a preview has the full pictures only if they were fetched before: a
    card seen on Home alone has left its small ones. Dev servers, sparse builds and the apps' builds (`GLADOFFICE_MODELS_URL`) have none.
    Acceptance: `writes each card picture at twice the size its card draws it`
    (`apps/web/tests/card-pictures.test.ts`), `a card's page has small pictures and leaves the
template alone` (`packages/templates/src/card-page.test.ts`), `only the picture that fails
falls back to the full one` (`packages/artboard/src/gallery/card-pictures.test.ts`), `Home's cards show small
pictures and a preview the full ones`, `a Home card without its small picture shows the full
one` (`e2e/web/template-card-shapes.spec.ts`).
  - Style pictures and thumbnails (2026-10-20). The style pictures of the image library
    (`packages/templates/IMAGES.md`, Style pictures) are template pictures like any
    other: `assets/img/<style>--<theme>.webp`, on `img0`, resolved with `pictureUrl`. A
    picture may have a thumbnail of the same name in `assets/img/thumb/` (the style
    pictures have 600×400 ones, for the style picker's cards). Every build writes that
    folder beside the pictures, the thumbnail on its picture's site (`dist-img/thumb/<name>`,
    `dist-img<N>/thumb/<name>`; without a picture site `dist/templates/img/thumb/` or
    `img/thumb/` on the template site), and `pictureUrl(name, { thumb: true })` gives its
    URL. The style picker's cards, full-size lightbox and Not sure? guide load pictures
    with `crossorigin="anonymous"`, including while the service worker controls the page.
    Otherwise the image makes a `no-cors` request and CORP rejects the cross-origin
    loopback load. The browser also checks CORP on the service worker's response to that
    request, surfacing `net::ERR_FAILED` even though fetching the URL returns 200.
    With the 2,549 style pictures the deploy build's `dist-img` has 12,931 files (2026-10-20). Acceptance:
    `writes each thumbnail to its picture's site` (`apps/web/tests/picture-site.test.ts`),
    `writes picture thumbnails with the template files` (`apps/web/tests/template-site.test.ts`),
    `a picture's thumbnail is served beside it` (`packages/templates/src/template-site.test.ts`)
    and `style pictures and their thumbnails are served beside the template pictures`
    and `the gallery style picker loads thumbnails and guide pictures`
    (`e2e/web/template-site.spec.ts`, with both sites, only the template site, or local files).
  - Further sites. A picture's site is given by its name alone (`pictureSite`,
    `packages/templates/scripts/picture-sites.mjs`): a name that starts with
    `img<N>-` (N ≥ 1) is on site N, `img<N>.gladoffice.com`; every other name is on
    site 0, `img0`. When a site is full, new pictures take the next site's prefix, so
    adding a site never moves an existing picture and needs no table.
    `bun run check:picture-sites` (`tools/check-picture-sites.mjs`, in CI on every push and
    pull request) fails when the working tree's `packages/templates/assets/manifest.json`
    gains a name that `pictureSite` puts below `NEW_PICTURE_SITE`, so a closed site never
    grows. It compares the manifest keys with the base (`next` locally, the push or pull
    request base in CI). Once the manifest is in the `templates` snapshot pack, no base has it:
    `assets:pack --snapshot templates` then compares it with the pack pinned before
    (`--previous`). Updating a record under its existing name or removing it adds no
    picture to the site.
    `GLADOFFICE_IMAGES_URL` then lists the sites in order, comma-separated
    (`https://img0.gladoffice.com/,https://img1.gladoffice.com/`), and the build writes
    site N to `dist-img<N>/` (site 0 to `dist-img/`); a build fails when a picture's site
    is not listed. Each picture site is its own Cloudflare Pages project with at most
    20,000 files (pictures, thumbnails and `_headers`).
  - A published picture never changes under its name: a replacement gets a new name, and the
    templates point to it. The service worker shows its stored copy first and fetches the
    new one behind it, so under the old name the old picture would show once more
    (decision 2026-12-27).
  - `img1` (2026-10-24). Dot's package B would have put `img0` at 20,141 files, so its
    1,819 new pictures (B01–B06) moved to `img1` as `img1-<old name>`:
    `packages/templates/tools/images/move-to-site.mjs --site 1` renames the files, the
    manifest keys, the library records and every template's `asset:` reference, changing
    nothing else, and writes the mapping, old name → new (`--map <file>`; the import
    mappings are kept outside the repository). `img0` keeps 15,727
    pictures and 2,594 thumbnails (18,322 files with `_headers`); `img1` has 1,820. Later
    pictures go to `img1` the same way: the picture tools and the delivery import still
    write plain names, so a new batch is moved with the script before it is committed
    (`IMPORT.md`). The deploy build sets
    `GLADOFFICE_IMAGES_URL=https://img0.gladoffice.com/,https://img1.gladoffice.com/` and
    deploys `dist-img/` to `img0` and `dist-img1/` to `img1`. The 1,030 pictures of the
    package-C templates (Codex, 2026-10-26) moved to `img1` the same way: `img0` then has 17,098 pictures and 2,594
    thumbnails (19,693 files with `_headers`), `img1` 3,188 pictures. The
    967 pictures of the next 197 package-C templates (2026-10-28) went to `img1` too, and the 16 pictures of the last 3 templates of that run after them. The
    1,676 pictures of the first 349 codex-d templates (2026-10-29) moved the same way, and the 113 pictures of the 20 Sonnet-sprint
    templates (2026-10-30) after them. The 995 pictures of the next 135 codex-d templates and
    the showcase replacements (2026-10-31) followed (the 4 of the old g33501 page were
    deleted), then the 111 of 22 more codex-d templates and the 9 of g33848 (2026-10-31)
    and the 361 of the 74 G-row templates (2026-11-01); `img1` now has 9,347 pictures.
  - `img2` (owner decision, 2026-11-19). `img0` had 19,608 files (14,386 pictures, 2,610
    style pictures and their 2,610 thumbnails, `_headers`) and `img1` 15,532, about 15,950
    with the pending typical-picture pack. From now on every new picture and its thumbnail
    goes to `img2`, and `img0` takes no new picture. The picture tools name new pictures for
    the open site themselves, so a forgotten move cannot overflow a full site:
    `NEW_PICTURE_SITE` (2) and `newPictureName` in `scripts/picture-sites.mjs` give
    `img2-<name>` (a name prefixed for a closed site, `img1-…`, gets the new prefix instead);
    `gen.mjs`, `import.mjs`, `art.mjs` and `cutout.mjs` name their picture with it,
    `extract-embedded.mjs` and `move-to-site.mjs` default to `--site 2`, and
    `import-typical-pictures.mjs` names a new typical picture `img2-typical-<id>.webp` (one
    imported before keeps its `img1-` name). `assertNewName` (`tools/images/lib.mjs`), which
    every tool that writes a picture calls, refuses a new picture on a site below
    `NEW_PICTURE_SITE`; replacing a picture (`--force` on an existing name) keeps its name
    and site. When `img2` nears 20,000 files, raise `NEW_PICTURE_SITE` to 3 and open `img3`
    the same way. Style pictures follow the same rule (2026-11-22; until then their names
    were fixed, `<style>--<theme>.webp`, and every new style added two files a picture to
    `img0`, which had 392 left): a row of the stylepick stimuli manifest
    (`packages/stylepick/stimuli/manifest.json`) may carry `site` (N ≥ 1), and its picture
    and thumbnail are then `img<N>-<style>--<theme>.webp` on site N; a row without one is
    `<style>--<theme>.webp` on `img0`, as all 2,610 style pictures imported before stay
    (none is renamed). `stylePictureFile(row)` and `stylePicturesByStyle(rows)`
    (`@gladoffice/stylepick/picker/pictures`) are the one place a style picture's name is
    built from its row: the picker data, the style site and the style bundles list a style's
    pictures through them, the import tool and the validator name the files with them, and
    every other reader takes the name it is given (the picker's browse file lists the names
    of a style whose pictures are not the plain `img0` ones, stylepick.md 7.1; a full-bleed
    slot finds its style's scene by `STYLE_PICTURE_NAME_RE`, which accepts the prefix).
    `import-style-pictures.mjs` gives a row without `site` whose picture is not imported yet
    the open site, `NEW_PICTURE_SITE`, and writes the number back into the stimuli manifest;
    a picture imported before keeps its name. A new picture of a style whose other pictures
    are on `img0` goes to the open site too, so a style's pictures may lie on two sites.
    Acceptance: `a style picture's file name says its picture site` and `lists each style's
pictures by theme, each on its picture site` (`packages/stylepick/tests/picture-names.test.ts`),
    `the browse file keeps the picture names of a style on another picture site` and `the
picture duel shows each style's own still picture` (`packages/stylepick/tests/picker-edges.test.ts`),
    `a new style's pictures go to the open picture site and the row says so` and `validates a
style picture on another picture site` (`packages/templates/src/style-pictures.test.ts`), `a
full-bleed slot takes its style's scene from any picture site` (`src/picture-rank.test.ts`).
    The deploy build sets
    `GLADOFFICE_IMAGES_URL=https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/`
    and deploys `dist-img2/` to `img2` (`docs/deploy-cloudflare.md`); until a template uses
    an `img2-` picture, `dist-img2/` holds only its `_headers` and the smoke test notes the
    site as unused.
    Acceptance:
    `every picture site holds at most 20,000 files` and
    `img0 takes no new pictures, and every picture site stays under 20,000 files` (counted
    from the manifest, in git; 14,386 pictures and 2,610 style pictures, at most), `the
picture tools name new pictures for the open picture site`
    (`packages/templates/src/template-site.test.ts`), `puts a new picture on the open
picture site only` (`src/images-lib.test.ts`), `a typical picture imported before keeps
its img1 name` (`src/typical-pictures.test.ts`),
    `moves pictures to another site, renaming only names` (`src/move-to-site.test.ts`),
    `pictures of a further picture site come from that site`
    (`e2e/web/template-site.spec.ts`, with two picture sites).
    The push gate's tests (`tools/tests/check-picture-sites.test.mjs`) are
    `fails a new picture named for a closed site`,
    `accepts new pictures on the open site and later ones`,
    `a changed or removed record is not a new picture`,
    `an uncommitted new picture counts too`,
    `an unresolvable base compares with HEAD and says so` and
    `--base and FORMAT_BASE_REF choose the base`.
  - The service worker answers picture-site requests from the template cache,
    `gladoffice-templates`, stale-while-revalidate, as it does template-site requests,
    and keeps only successful CORS or same-origin responses: a template opened once
    opens again offline with its pictures (`apps/web/tests/service-worker-cache.test.ts`:
    `keeps picture-site pictures in the template cache and serves them offline`).
  - `check-web-build` counts each picture site (`dist-img`, `dist-img<N>`) on its own,
    and fails when a build with the variable has a site without `_headers`, or pictures
    in `dist/templates/img/` or `dist-tmpl/img/` (`tools/tests/check-web-build.test.mjs`:
    `pictures in the template or main site fail a build with a picture site`).
  - Deploy order: the picture sites, then the template site, then the main site (with
    the font site before the main site). A template's pictures must be on their site
    before the template is. A picture site only grows, like the template site.
  - Local runs: `node tools/serve-static.mjs dist-img 4177` serves the picture site with
    its `_headers`, another origin from `127.0.0.1:4174`; pictures use CORS, as above.
  - Acceptance (`e2e/web/template-site.spec.ts`; with `GLADOFFICE_TEST_IMAGES_URL` it
    checks the picture site, without it the template files' `img/` folder):
    `the picture site serves pictures to the main site` (picture site only),
    `gallery previews and opened templates load their pictures from the picture site`,
    and the template-site tests above, which then run with the pictures on the picture
    site. Unit: `apps/web/tests/picture-site.test.ts` (`writes the picture site with
public headers`, `puts each picture on the site its name gives`, `allows the picture
site in the main site's CSP`), `apps/web/tests/template-site.test.ts` (`writes the
template files without pictures when a picture site serves them`) and
    `packages/templates/src/template-site.test.ts` (`loads a template's pictures from
the picture site`, `a picture's name gives its picture site`).
- **After every deploy: the smoke test** (2026-10-25). Deploy in the order above (the
  picture sites, the template site and the font site, then the main site), then run
  `node tools/smoke-deploy.mjs` from a checkout of the deployed commit (it needs
  `bun install` for Playwright's Chromium). Its defaults are the production sites,
  `https://gladoffice.com/`, `font0`, `tmpl0`, `img0` and `img1`; `--main`, `--font`,
  `--tmpl` and `--img` (or `GLADOFFICE_SMOKE_MAIN`, `_FONT`, `_TMPL`, `_IMG`) point it
  elsewhere, such as a Cloudflare preview. It checks what only the real host can get
  wrong: the headers `_headers` asks for (Cloudflare joins the values of every matching
  rule), `_redirects`, the converter pieces, cross-origin loads under the CSP, and the
  stale-chunk reload; quality.md, Release process, lists the checks. A failure means the
  deploy is not done: fix and deploy again, or roll the main site back to the previous
  deployment. Locally it runs against the multi-server setup (a build with the template,
  picture and font site variables, `vite preview` and `tools/serve-static.mjs` per site,
  `docs/testing/e2e.md`), with the ports the build was made for.
- **Large data.** The template catalogue and search resources are split by category.
  OCR language data uses tessdata `fast` models, fetched on demand from our origin.
- **Large files outside git** (decided 2026-10-18, narrowed 2026-10-29 and 2026-11-07).
  The template pictures (`packages/templates/assets/img/`, about 5 GB) and the hosted
  fonts (`packages/fonts/hosted/`, about 0.4 GB, with their `manifest.json`, `faces.json`
  and licences) would put the repository far past GitHub's 1 GB guideline, so the public
  repository does not hold these two folders: git ignores them, and they live in
  uncompressed tar packs attached to GitHub releases of a separate public repository,
  `gladoffice/assets` (`assets-YYYYMMDD` tags on its `main`, never marked latest; each pack
  under 1.5 GB against the 2 GiB asset cap). The app repository's Releases hold only app
  releases (Releases and version numbers, below), so people who watch them are not flooded
  by build files (owner decision, 2026-12-18). `packs.json` `"repo"` names that repository
  once: `assets:fetch` downloads from it, `assets:upload` creates its releases, and the
  release workflows download the desktop office converter (`apps/desktop/converter.json`,
  also a build file) from it. `packs.json` at the repository root
  pins every file of the two folders to its SHA-256, size and pack, so a commit names the
  exact bytes it builds with. The packs are append-only and deterministic
  (`tools/packs/`: our own ustar writer, sorted entries, zero mtime and owner), so a pack
  lost before upload is rebuilt byte for byte from the files it pins.
  - The model library's GLBs and thumbnails (`packages/model-library/files/`, the Beta 3D
    editor; scene3d.md, Model library) are a third packed folder, group `models`, kept and
    fetched the same way, and served beside the template files in their `models/` folder,
    required. A group in `tools/packs/optional.mjs` is **optional**:
    `assets:fetch` skips its pack with one line (exit code 0; `--from <dir>` takes a local
    copy, `--group <g>` fetches only the named groups), `assets:status` lists its missing
    files apart, and the build warns instead of refusing. Only a pack its source does not
    have (404, no release asset, no local file) is skipped so; a failed or damaged download
    stops the fetch. A group is optional when it is large and the app says or hides what is
    missing (`tts`, `denoise`, `motion`, `music-scores`, `dict`; the list gives each
    reason), or has no pack yet (`colorize`): a checkout and the push tier's build
    (`.github/workflows/web.yml`, which fetches none of them) can do without it, a
    deploy never (`a deploy refuses a build without any one optional pack`, below). Every other
    group is required: a build without its files refuses (`assertPackedFiles`), and the push
    tier fetches it (`the push build fetches every pack group a build refuses to go without, but
the template pictures`, `tools/tests/e2e-ci-specs.test.mjs`).
  - The SVG asset library (`apps/svg/library/`, written by `tools/svg-assets/import.mjs`;
    svg-asset-library.md, 14) is a fourth packed folder, group `svg-library`, served in the
    template files' `svg/library/`, required.
  - The offline speech files (`packages/tts/files/`: the model, its voices and the G2P data;
    tts.md, 6) are a fifth packed folder, group `tts`, optional.
  - The maps' Natural Earth data (`packages/geo/files/`; map-element.md, 1) is a packed
    folder, group `geo`, served in the template files' `geo/`, required (2 MB:
    without it Insert › Map fails when it is used).
  - The video templates' motion previews (`packages/templates/assets/motion/`: posters and
    clips; Templates, Motion previews, above) are a packed folder, group `motion`, optional
    (a build that has them turns the motion previews on).
  - The classical MusicXML scores (`packages/music-library/library/scores/`: a `.mxl` per
    piece and the whole pack's zip; music-library.md, MusicXML pack) are a packed folder,
    group `music-scores`, optional. The build
    copies them with the rest of the music library, so `check-web-build` finds them in the
    library's `scores/` folder (`dist-music/scores/` or the template files' `music/scores/`).
  - The desktop app's spelling dictionaries (`packages/fonts/dict/`, written by
    `tools/spell-dicts.mjs`: Chromium's `.bdic` files and their sources; desktop-electron.md,
    Spelling in the documents editor) are a packed folder, group `dict`, optional.
    A build with font sites copies them into the first one's `dict/`, where `check-web-build` checks them against their pins.
  - The PDF editor's fonts, their licences and the OCR data (`apps/pdf/assets/`, 45 MB) are
    the packed folder `pdf`, required. Until packs.json pins its files they are in git, and
    `assets:pack` leaves them alone unless `--group pdf` names them.
  - **Snapshot packs** (decision 2026-12-22): the template data and the served music library
    are 80,000 small text files, too many for a pin each. Each group is one zstd tar, pinned
    as a whole in packs.json: `"snapshots": {"<group>": {pack, tag, bytes, sha256, files,
commit}}` (`files`: how many it holds; `commit`: the commit of `gladoffice/assets` it was
    made from). A group without a pin is still in git, and nothing here touches it. The paths
    are `SNAPSHOTS` in `tools/packs/snapshots.mjs`:
    - `templates`: `packages/templates/{templates,translations,lexicon}/` and
      `assets/{manifest,library,library-exclude,picture-mediums}.json`, whose git is
      `gladoffice/assets`, and `src/{search,catalog,library}/`, which `build-index.mjs`
      generates and no git holds. The small summaries the code imports (`src/index.json`,
      `shelf.json`, `lexicon-shards.json` and the like) stay in this repository.
    - `music`: `packages/music-library/library/` without `LICENSE-CONTENT` (in git) and
      `scores/` (the group `music-scores`); its git is `gladoffice/assets` too.
    - `assets:fetch` checks the pack's SHA-256, extracts it once into the shared read-only
      store, links the files and writes the pack's name and SHA-256 into `.cache/snapshots/<group>`
      (the name alone in older checkouts, which is taken as it is). A group is complete when that stamp is the pinned pack and its folders hold `files` files.
      The stamp is written last, so a fetch cut short is never taken for a complete one, and
      the next fetch finishes it.
    - A changed pin replaces the group's files. A file that is neither the old pack's nor the
      new one's is a local edit: the fetch names it and changes nothing, unless `--replace`.
      So are the files of an earlier pack of the same name, a tag packed again, as that pack is
      no longer in the store to compare them with.
    - **Editing.** `bun run assets:edit templates` puts writable copies of the files of the
      `gladoffice/assets` clone (`../assets` beside the main checkout, or
      `GLADOFFICE_ASSETS_CLONE`) in place of the links; a fetch then leaves the group alone.
      `bun run assets:save templates` mirrors the sources back into the clone, deletions
      too; it refuses when that would undo a change of the clone (uncommitted, or committed
      since the edit began), or when the clone holds the group and the checkout has no record
      of the commit its edit began from, unless `--replace`. This includes two checkouts
      editing from the pack before either imports the group into the clone
      (`a second edit from the pack cannot overwrite the first import`). After the commit there, `bun run
assets:pack --snapshot templates` refuses unless the clone is clean and equal, rebuilds the index,
      compares the picture names with those of the pack pinned before (Pictures site), writes
      the pack, pins it and replaces the copies with links. `music` is the same; until its first
      `save` the clone holds no file of it, and `edit` copies from the store.
    - The files are read-only links, so a tool that writes one in place fails; the tools that
      add or delete files ask `requireEditable` first, which names `assets:edit`. The template
      tools that read an older version from git read it from the clone (`historyPath`).
    - A web build refuses a group that is missing, incomplete or of another pack, and warns
      about one being edited. Its build record then does not say `clean`, so a deploy refuses it.
    - Tests: `tools/tests/snapshots.test.mjs`, `apps/web/tests/packed-files.test.ts`.
  - Stay in git: the editor-bundled fonts (`apps/docs/src/renderer/fonts/`,
    `packages/ui/src/fonts/` (the metric-compatible Office faces and the two
    sub-kilobyte brand wordmark subsets, shell.md, Brand wordmark) and
    the PDF test fonts (owner decision, 2026-10-29).
  - **Growth.** `bun run check:repo-growth` (`tools/check-repo-growth.mjs`, in CI on every push
    and pull request) refuses a change that adds more than 3 MB to the repository, packed, or
    a new file over 1 MB. The size is that of a thin pack, what a push would send: a changed
    line of an 11 MB packs.json counts as its delta. A deliberate exception is a commit
    trailer `Repo-growth: <MB> <reason>`, which raises both limits for its change. A snapshot
    group still in git does not count. Tests: `tools/tests/check-repo-growth.test.mjs`.
  - Never published: the picture sources in `packages/templates/assets/src/` (PNG
    originals, source zips, code-art sources; about 18 GB). Git ignores the folder; they
    are kept privately (owner decision, 2026-10-29). Nothing that builds or tests reads it.
  - `bun run assets:fetch` brings the pinned files that are missing (and only those:
    files on disk are kept unless `--replace`). The packs stay in the machine's cache
    (`~/.cache/gladoffice/packs` on Linux, `GLADOFFICE_PACKS_CACHE`), shared by its clones
    and worktrees. Each pack is also extracted once, read-only and checked against its pins,
    into `<cache>/extracted/<pack>/`, and the fetched files are hard links to it (a copy where
    linking fails: another volume, a file system without links), so a worktree costs
    directories only instead of 5 GB or more. The files are shared, so they are never edited
    in place; a fetch refuses an existing file with other bytes and `--replace` swaps in a
    fresh link; `--copy`, and CI's `--no-cache` (no pack stays on disk), copy. A failed,
    cut or damaged download is tried three times. A tool that writes into
    these folders (an importer, a thumbnail or translation merge, the font slicer) removes a
    shared link first (`tools/packs/unshared.mjs`), so a re-import replaces the file and never
    reaches the store. `--from <url|dir>` (or
    `GLADOFFICE_ASSET_PACKS`) reads the packs from a mirror: a URL, or a local folder laid
    out like the release downloads (`<dir>/<tag>/<pack>`). `bun install` downloads nothing
    (its postinstall only prints a hint when files are missing, and installs with
    `--ignore-scripts` skip even that). CI fetches after `bun install` and does not cache the
    packs (docs/testing/ci.md, Caches).
  - `bun run assets:pack` packs new and changed files into new packs and pins them;
    `bun run assets:upload` prints (with `--run`, runs) the `gh` commands that upload
    them to `gladoffice/assets` (a tag not there yet is created on its default branch,
    `main`). `bun run assets:status` lists unpacked, changed and unfetched files.
  - The web build refuses to start when a pinned file is missing or has another size
    than its pin, and the template validator refuses a picture on disk that no pack
    holds. Tests: `refuses to build without the packed files fetched` and `refuses to build
without the SVG asset library or the AI fill model`
    (`apps/web/tests/packed-files.test.ts`) and `tools/tests/packs.test.mjs` (the
    `sharing the files between checkouts` suite: a second fetch links, a failed link copies,
    a differing file is refused; `writing into fetched folders`, and a re-import over links in
    `tools/svg-assets/tests/import.test.mjs`, `tools/model-library/tests/translate.test.mjs`,
    `packages/templates/src/images-lib.test.ts` and `packages/fonts/tools/test_slice.py`).
  - `node tools/check-web-build.mjs` checks the built copies against the pins too (coordinator,
    2026-12-06, after build 26 shipped a stale SVG asset library: an optional group's files
    of other bytes only warn at build start, and `fetch` keeps them without `--replace`). Each
    packed folder the build copies as it is has its place in the output: the SVG asset
    library in the template files' `svg/library/`, the model library in their `models/`, the
    motion previews in their `motion/`, the template pictures in their `img/` or the picture
    sites, the hosted fonts in `dist/fonts/` or the font sites (the template files are
    `dist/templates/`, or `dist-tmpl/` with a template site). Every pinned file of such a
    folder must be there with its pinned size, and with its pinned SHA-256 where it is
    hashed: every file of the SVG asset library, the model library and the motion previews
    (about 150 MB) and every JSON file of the other folders (the font manifest); the
    pictures and font files (about 7 GB) are compared by size only. A copy that differs or
    is missing fails the check, naming the files and saying to run
    `node tools/packs/packs.mjs fetch --replace --group <groups>` (with
    `--from $GLADOFFICE_ASSET_PACKS` when set, else a hint to add `--from <dir>` for a local
    copy of the release packs) and rebuild. An optional group is checked as strictly as the
    others once the build wrote its output folder. Skipped: an optional group
    (`tools/packs/optional.mjs`) whose output folder the build did not write at all (its pack
    is not fetched, as in the push tier's build for the groups it does not fetch; the build
    warned already), the
    pictures of a sparse build, and the speech files and the AI
    fill model, which the build renames or gzips into hashed folders. A deploy skips no
    optional group: `check-deploy` runs the check with `--deploy`, which fails when any pinned
    pack, the speech files included, or the office converter is not in the build (`a deploy refuses a build without any
one optional pack`; Smart Denoise's model by the build's `downloads.json`, and its pieces on the
    site by the build record's `denoise`). The desktop release runs the same check on its own
    build (`node tools/check-web-build/packs.mjs dist`; desktop.md, What the app carries). The
    pins are the `packs.json` beside the checked `dist`, else the repository's. Tests
    (`tools/tests/check-web-build-packs.test.mjs`): `a built copy of a pinned file that
differs from its pin fails the build check`, `a pinned file missing from the build fails
the build check`, `an optional packed folder the build left out is not checked`, `a
sparse build skips the pinned pictures`, `pinned files are found on the font and
picture sites`.
  - `bun run check:binaries` (`tools/check-binaries.mjs`, in CI on every push and pull
    request) rejects a commit that adds or changes a file in the packed folders or in
    `assets/src/`, a font file outside the editor-bundled font folders, or a raster picture
    outside the folders that hold the app's own pictures (icons, README screenshots, test
    fixtures); a new such folder is a deliberate change to its list
    (`tools/tests/check-binaries.test.mjs`).
- **Generated build inputs** (coordinator, 2026-12-14, after an Alpha candidate built without
  `packages/trace-wasm/generated/` shipped a Trace that always failed). The WASM that
  `bun run build:wasm` writes (`packages/trace-wasm/generated/trace.wasm`,
  `packages/xlsx-wasm/generated/`) is git-ignored, and code loads it with
  `new URL('../generated/<file>', import.meta.url)`. Vite only warns when such a file is
  missing and leaves the address unchanged, so the built app gets a 404. The web build
  refuses instead: a `new URL(…, import.meta.url)` whose file does not exist fails
  `bun run build:web`, in a worker too, and names the file and `bun run build:wasm`
  (`apps/web/config/build-inputs.ts`; test `a build whose code loads a generated file that is
missing fails`, `apps/web/tests/build-inputs.test.ts`). A missing JS module of a generated
  folder (the xlsx engine's `gladoffice_xlsx_wasm.js`) already fails the build as an
  unresolved import. `node tools/check-web-build.mjs` checks the output as well: a
  relative `new URL(…, import.meta.url)` in `assets/` whose file is not in the build fails
  it (`a bundled file that loads a missing file by address fails the build check`,
  `tools/tests/check-web-build-packs.test.mjs`). Libraries copied as they are outside
  `assets/` (ONNX Runtime) are not checked: they name files they may never load.
- **Site metadata** (for launch, 2026-10-23). Machine-readable files beside the app, for
  search engines and AI agents. Each names GladOffice only and links nothing but our own
  site (the JSON-LD's `@context` is `https://schema.org`):
  - **`llms.txt`** (`apps/web/public/llms.txt`, the llms.txt convention): the name, a
    one-paragraph summary, then links to About and Privacy in each page language, the
    formats each editor opens and writes (as `apps/web/src/file-kind.ts` lists them),
    `agents.md`, the `.glad` schema, how in-app AI works with the user's own key, the
    command line and MCP server (the `gladoffice` npm package), the Help site in every
    language and the docs site, and the licences. Served as `text/plain; charset=utf-8`.
    **`llms-full.txt`** is made by the build from it: `llms.txt`, then `agents.md` in full.
  - **`agents.md`** (`apps/web/public/agents.md`, `text/markdown; charset=utf-8`): a
    guide for an AI that writes a `.glad` file for a user to open: the package (a ZIP with
    a stored `mimetype` first and `document.json`, editors/design.md › The .glad file), the document, page and
    element fields the file reader takes, the defaults it fills, rich text, links,
    animations, GladOffice fonts (the families of the font site's `manifest.json`),
    pictures (data URLs, an SVG drawing where there is no picture; never an empty
    frame, ai.md No empty picture frames, nor a remote address), a complete example
    per kind (design, deck, site, app), the shortest file that opens, and how the user
    opens it. For Word, Excel and PowerPoint it says to write standard Office files.
  - **The `.glad` JSON Schema** of a package's JSON files (`document.json` at its root, a page
    file `pages/<name>.json` at `#/$defs/page`; `schema/glad.json`, and `schema/glad-6.1.json`
    pinned to the format's major version; `application/schema+json`), JSON Schema 2020-12, made
    by `gladSchema()` (`packages/artboard/src/export/glad-schema.ts`) and kept as data in
    `glad-schema.json` (`bun run gen:glad-schema`; a test keeps it current), which the build
    publishes (the schema's code reaches packages Node cannot load with the Vite config), from the
    tables the reader uses: the fields each level may have, the required ones, and the
    types and ranges of the optional ones as the reader accepts them. The reader stays more
    lenient (it resets or drops a malformed optional value and the design check names it;
    editors/design.md, Resets are named).
  - **The `.gladdoc` and `.gladsheet` JSON Schemas** of the envelopes (`document.json`,
    `workbook.json`): `schema/gladdoc.json`, `schema/gladdoc-1.0.json`, `schema/gladsheet.json`,
    `schema/gladsheet-1.0.json` (`application/schema+json`, JSON Schema 2020-12), generated at build time
    by `gladdocSchema()` and `gladsheetSchema()` (`packages/gladdoc/src/schema.ts`,
    `packages/gladsheet/src/schema.ts`, from the tables in each package's `fields.ts`, which has no
    imports so the site build can load it, and the `info` block's schema from
    `@gladoffice/gladformat/metadata`, a module without imports that Node loads as it is). They
    describe the fields of the reader's minor: a field
    a newer minor added is rejected by the schema and still opens, read-only
    (docs/spec/gladdoc.md, one forward-compatibility rule).
  - **The `.gladmusic` JSON Schema** of the envelope: `schema/gladmusic.json` and
    `schema/gladmusic-2.1.json` (`application/schema+json`, JSON Schema 2020-12), made by
    `gladmusicSchema()` (`packages/music-core/src/file-schema.ts`) and kept as data in
    `file-schema.json` (`bun run gen:gladmusic-schema`; a test keeps it current), which the build
    publishes (the schema's code reaches packages Node cannot load with the Vite config; the
    version constants are in `file-version.ts`, which has no imports, docs/spec/music/format-ops.md,
    File format). The build configuration reaches no bare `@gladoffice/*` import through its
    relative imports (`apps/web/tests/config-imports.test.ts`).
  - **JSON-LD** in the home page's head (`index.html` only; the app has one address for
    every language): a `WebApplication` with name, url, description (the app page's,
    Head tags below),
    `applicationCategory: BusinessApplication`, `operatingSystem: "Any (web browser)"`, a
    free offer, `isAccessibleForFree`, the licence, `inLanguage` (the 21 interface
    languages, from `LANGS`), `featureList` and the social image. A `<script
type="application/ld+json">` is data the browser never runs, so the CSP's `script-src`
    is untouched.
  - **`sitemap.xml`**, generated at build time, is a sitemap index (owner decision,
    2026-10-31): `sitemap-app.xml`, the app and every About, Privacy, Licences & credits
    and connector page of every page language, each page with its `hreflang` alternates
    and `x-default`; and, once the style and Help sites and the docs are built beside the app
    (`tools/sitemap-index.mjs` rewrites the index from the sitemaps present), one
    `sitemap-styles-<lang>.xml` per style-site language (styles-site.md, Search engines),
    the Help site's `sitemap-help-<lang>.xml` (help-site.md, Search engines) and the docs'
    `sitemap-docs-<lang>.xml` (docs-site.md),
    each served by its own Worker at the domain's root. Every file stays under 50,000
    URLs and 50 MB. `robots.txt` names only the index.
  - **`llms.txt`** also has a Styles section: the style site's home in each of its
    languages and what a style page offers (colours, fonts, sample pictures, a live
    website, the prompt for an AI and the templates made in the style).
  - **Head tags** (owner decision 2026-10-31), made by one helper, `headTags()`
    (`apps/web/config/site-pages.ts`), for the app page and every static page, never
    written per page by hand. Each page gets: `<meta name="description">`; `<link
rel="canonical">` (the production URL from `GLADOFFICE_SITE_URL`); `og:type`
    (`website`), `og:site_name` (`GladOffice`), `og:title`, `og:description`, `og:url`
    (the canonical URL), `og:locale` (the page language as `htmlLang()` with `_`, e.g.
    `en_US`, `zh_CN`, `zh_TW`, `ja_JP`) and one `og:locale:alternate` per other
    language; `og:image` (the site's `og-image.png`, 1200 x 630, absolute from the site
    URL) with `og:image:width`, `og:image:height` and `og:image:alt` (`GladOffice`: the
    picture is the wordmark, so the text holds in every language); `twitter:card`
    (`summary_large_image`), `twitter:title`, `twitter:description`, `twitter:image`
    and `twitter:image:alt`. Static pages (About, Privacy, Licences & credits,
    Connector) also get their `hreflang` alternates and `x-default`, and title and
    description in the page language; their locale alternates are the other page
    languages. The app page (`index.html`) has one address for every language (hash
    routes), so it has no `hreflang`; its locale is `en_US` with the 21 interface
    languages as alternates, its title is `index.html`'s `<title>`, and its description
    is the app's description in English: the About page's `aboutDescription` of
    `apps/web/site/en.ts`, the source text of every page language's (owner decision,
    2026-12-16: "Privacy-first, open-source office app for web browser and desktop: …";
    translated by Dot, TR57). Each About page carries it in the page language; the app page
    stays English, as its one head serves every language and the language is known only
    once its script runs. The install manifest's `description`
    (`apps/web/public/manifest.webmanifest`, copied into the build as it is; a manifest
    takes one language) and the home page's JSON-LD `description` are the same English
    text (owner decision, 2026-12-18), and so is the desktop packages' `linux.description`
    (`apps/desktop/electron-builder.json`: the `.deb`'s long description and the Linux
    desktop file's `Comment`; test `the Linux packages' description is the app's English
description` in `apps/desktop/scripts/electron-builder.test.mjs`). Their one-line
    `synopsis` (the `.deb`'s summary line, which Debian keeps under 80 characters, and the
    Store package's description) keeps its own shorter text, as the 152-character
    description does not fit. Pages not meant for search say `<meta name="robots"
content="noindex">` and have no canonical or social tags and are in no sitemap: the 404
    pages and every helper page the build emits, that is every HTML entry of the build
    (`vite.config.ts` `rollupOptions.input`) but the app page, every page in `public/`, and
    the converter frame (`tools/lo-wasm/runtime/runner.html`, copied to
    `convert/<module>.<hash>/runner.html`): today the editor frame (`editor.html`) and the
    converter frame (2026-11-16; the HTML-to-Word page moved to the content origin on
    2026-12-16); the content
    origin's pages carry `noindex` too (Outside content). A new helper page is
    covered by the test as soon as it is an entry. The connector page is a public guide and is
    indexed.
    Acceptance (`apps/web/tests/site-meta.test.ts`): `the app page has description,
canonical and social tags`, `every static page has canonical, hreflang, Open Graph and
Twitter tags in its language`, `the app page's description is the English About
description, and every About page has its own language's`, `the install manifest and the
JSON-LD carry the app page's description`, `404 pages are not indexed`, `every helper page of the
build is noindex and in no sitemap`, `the social image is 1200 x 630 and absolute from the site URL`.
  - `apps/web/config/site-meta.ts` makes the JSON-LD, the sitemap and the schema files,
    and the dev server serves them at the same paths. No `window.gladoffice` page API yet
    (it needs a security review first).
  - Acceptance (`apps/web/tests/site-meta.test.ts`): `the home page JSON-LD parses and
describes the app`, `the JSON-LD names no site but schema.org and our own`, `the
sitemap lists the app and every About and Privacy page with its alternates`, `the
sitemap index lists the app's sitemap and the style sitemaps present`,
    `robots.txt names the sitemap`, `serves llms.txt, agents.md and the schema with their
types`, `llms.txt has a title, a summary and links only to pages the site has`, `the
published schema files are the schema, each with its own address`, `the schema accepts
real templates as .glad files, as the reader does` (about 50 templates from across the
    library), `the schema rejects broken files, as the reader does`, `a damaged template
the schema accepts opens with nothing reset` (seeded single-value damage), `every agents.md
example opens, and each full example passes the validator`, `the shortest agents.md
file opens with the defaults it names`, `agents.md names only fonts, shapes, effects
and transitions GladOffice has`.

- **New-document links** (owner decision 2026-10-15, aliases 2026-10-25; to build
  before launch). `gladoffice.com/new/<type>` opens a new document of that type in the
  app; top-level paths stay free for later introduction pages, and `/new` alone goes to
  Home.
  - The static site redirects `/new/<type>` to `/#/new/<type>` with a Cloudflare
    `_redirects` rule, and the app opens the editor from that route. The service worker
    answers `/new/…` offline the same way. `manifest.webmanifest` lists `shortcuts`
    for new documents of the common types.
  - Types and their aliases: `doc` (`docs`, `docx`, `word`, `document`) → Docs;
    `sheet` (`sheets`, `xlsx`, `csv`, `xls`, `excel`, `spreadsheet`) → Sheets; `slides`
    (`slide`, `pptx`, `ppt`, `powerpoint`, `presentation`) → Slides; `pdf` → PDF;
    `design` → Design; `site` (`app`, `website`, `web`, `mobile`) → Website & App;
    `text` (`txt`, `md`, `markdown`, `code`; no `html`) → Code & Text; `music`
    (`sound`, `song`, `score`, `scores`) → Music & Scores.
  - A format alias decides the format of the first save: `pptx`, `ppt` and
    `powerpoint` save `.pptx`; `xlsx`, `xls` and `excel` save `.xlsx`; `docx` and
    `word` save `.docx`; `md` and `markdown` start a Markdown file. `/new/slides` and
    the other type names save the editor's own format (`.glad` for Slides, Design and
    Website & App). The legacy formats (`.ppt`, `.xls`, `.doc`) are reached only
    through Save As.
  - Word, Excel and PowerPoint appear only as URL aliases, to signal compatibility; the
    interface and page titles never show those names.

- **The `gladoffice` npm package** (`packages/cli`) is one esbuild build with the
  workspace engines inside it, split into ES module chunks: a small entry
  (`dist/gladoffice.mjs`, started by `bin/gladoffice`) holds the argument parser, the
  command list with every command's options, `bridge-host`, `live`, `mcp install` and
  `skill`, and loads the MCP server (SDK and tool list) only for `mcp`; each other
  command loads its engines (docx, xlsx and its WASM, pptx, PDFium, pdf2docx, design,
  music, Markdown and jsdom, diagrams) as chunks on first use. The MCP tools' typed op
  schemas are computed from the engines' op catalogs at build time
  (`dist/mcp-schemas.json`), so `tools/list` needs no engine either
  ([agent-connector.md](agent-connector.md#startup)). Its `dependencies` list only what
  the bundle leaves
  external (`jsdom`), never a workspace package, which is private and not on npm
  (`packages/cli/tests/package-manifest.test.ts`: `declares only the runtime
dependencies the bundle leaves external`). Build-time tools stay out of the bundle: the
  design validator's vocabulary readers (`packages/templates/scripts/style-names.mjs`,
  `use-names.mjs`) import the Traditional Chinese converter `tools/zh-tw.mjs` (OpenCC and
  the TypeScript compiler, about 12 MB) for names the CLI never computes, so the build
  replaces that module with a stub that refuses to run (2026-11-14: the package was
  57.9 MB unpacked with it). `packages/cli/tests/dist.test.ts`: `the bundle carries no
TypeScript compiler and no OpenCC`.

### Publishable packages

Owner decision, 2026-11-14: the DOM-free packages that the CLI and outside users would
consume can be published to npm on their own, as ES modules with `.d.ts` files. They are
ESM-only: every `exports` entry has a `types` and an `import` file, and no `require` or
`default` condition (CommonJS callers use `import()`). Inside
the monorepo nothing changes: every package keeps exporting its `src/*.ts` files, and Vite,
Vitest, tsc and the CLI build resolve those as before.

- **Mechanism: a publish-time tool.** `bun run pack:packages [name …]`
  (`tools/pack-packages.mjs`, run from any folder; esbuild and TypeScript are root
  `devDependencies`) writes each listed package to `dist-packages/<folder>/`
  (gitignored; `--out <dir>` for another folder). For each package it
  - bundles every module its `exports` name (a `./*` export: every matching file under
    `src/`, subfolders included, as Node's `*` matches `/` too) with
    esbuild into `dist/` (ES2022, `platform: neutral`, code split into shared chunks); npm
    and `@gladoffice/*` imports stay external; Vite's `?raw` text imports become strings;
    the package's own tsconfig `paths` (which point into other packages' `src/`) are
    ignored;
  - writes the declarations with tsc (`emitDeclarationOnly`) from a generated tsconfig that
    extends the package's own and maps each workspace dependency to its packed `.d.ts`
    files, copies hand-written `.d.ts` files from `src/`, and gives the relative imports in
    the `.d.ts` files their `.js` extension, so consumers type-check with `moduleResolution`
    `bundler` as well as `node16`/`nodenext` (packages whose types name `Buffer` or `NodeJS`
    expect the consumer to have `@types/node`);
  - writes a `package.json`: name, version, description and license as in the workspace,
    `exports` with a `types` and an `import` file for every entry (conditions such as
    `browser` kept), `dependencies` with each `@gladoffice/*` range replaced by that
    package's own version, and no `private`, `scripts` or `devDependencies`;
  - copies the package's README, the licence texts its `license` names (the root `LICENSE`,
    the Apache-2.0 text; for MIT, which only the templates are, the package's own `LICENSE`,
    as `LICENSE-MIT` beside an Apache-2.0 one) and, for Apache-2.0, the root `NOTICE.md`.

  An `exports` entry that names a JSON data file (`ooxml-repair`'s `order.json`, which
  `gladdoc` reads inside the monorepo) is neither bundled as an entry nor published: the
  package's own modules already carry the data in their bundle. Neither is an export the
  tool lists as workspace-only (`WORKSPACE_ONLY`): one that only the apps use and whose output
  needs the app's bundler. `platform`'s `content-digest` is the one such export: a large
  input's hash runs in a worker it loads by asset URL; no publishable package uses it.

  With no names it packs every publishable package; a listed package brings its workspace
  dependencies along, packed first. The alternative, a `source` condition in every
  package's `exports` with `dist` as the default, would touch every package (the engines
  included) and every resolver config, for no gain while only a handful of packages are
  published.

- **Which packages.** The list is `PUBLISHABLE` in `tools/pack-packages.mjs`: `zip-gate`,
  `agent-core`, `bridge-protocol`, `ooxml-repair`, `platform`, `pptx-engine`,
  `pptx-render`, `math-latex`, `diagram-core`, `docx-engine`, `pptx-ops`, `pipelines`, `xlsx-gateway`, `gladformat` and `music-core`.
  `platform` is in it only as a dependency of `xlsx-gateway`, `docx-engine` and `music-core`,
  `math-latex` and `diagram-core` as ones of `docx-engine`,
  and `gladformat` only as a dependency of `music-core`. `music-core`
  needs its synthesizer data (`packages/music-core/models`) only to render sound; the data
  is not in the package, and the caller passes it with `setDataSource`. A package
  joins the list when it and every workspace package it depends on pack cleanly. The tool
  refuses a package that is not in the list or depends on one that is not, that imports
  another package's files by relative path, that imports a package its `dependencies` or
  `peerDependencies` do not declare (Node built-ins aside), or whose output still holds a
  bundler-only feature (`import.meta.glob`, `import.meta.env`, an asset `new URL(…, import.meta.url)`).
  Not publishable yet, and why:
  - `pdf2docx` imports `docx-engine`, `pptx-engine` and `font-metrics` by relative path
    into their `src/` (an upstream engine; fixing it means editing it);
  - `markdown-docx` and `docs-core` need a DOM (Tiptap, Mermaid, DOMPurify; `docs-core`
    also imports `@gladoffice/ui`);
  - `xlsx-wasm`, `stylepick`, `fonts`, `ebook`, the viewers and the editors load assets,
    use Svelte or `import.meta.glob`, or depend on the design editor.

- **Versions.** Nothing is published yet; the owner publishes, by hand, after setting the
  versions in the workspace `package.json` files (they stay `0.1.0` until then;
  Releases and version numbers). An agent never runs `npm publish`, `npm dist-tag` or
  `npm login` on any machine; the one automatic publish is the release workflow's, for the
  `gladoffice` CLI package (Releases and version numbers). Publish from the packed folder: `npm publish dist-packages/<folder> --access public`,
  dependencies first, with a prerelease dist-tag while the product is Alpha or Beta.

`tools/tests/pack-packages.test.mjs` (in `test:web:unit`): `packs a package into dist with
exports that point at existing .js and .d.ts files`, `the packed ES modules import in Node
without TypeScript`, `the packed package names no src/ path and holds no TypeScript sources`,
`a workspace dependency is pinned to the version of that package and the private flag is
dropped`, `a package that is not publishable, or depends on one, is refused`, `a bare import
the package does not declare is refused; Node built-ins are not`, `dependencies are packed
before the packages that use them`, `packs ooxml-repair: its JSON data export is left out and the bundle carries the table`, `a workspace-only export is left out of the published manifest`.

### Feature switches

Owner decisions, 2026-11-13 (`TODO.md`, Alpha scope) and 2026-11-14: there is no `beta`
branch any more. Beta work lands on `next` behind a build-time switch, so the code stays on
the branch, stays lazy, and turning a part on is one flag. A part not yet released is off by
default until it is released. Four switches:

| Switch                 | Environment variable              | Default                | Part                                                             |
| ---------------------- | --------------------------------- | ---------------------- | ---------------------------------------------------------------- |
| `FEATURE_3D`           | `GLADOFFICE_FEATURE_3D`           | off; `on` turns it on  | the 3D editor ([scene3d.md](scene3d.md), Feature switch)         |
| `FEATURE_SVG`          | `GLADOFFICE_FEATURE_SVG`          | on; `off` turns it off | the SVG editor ([svg-editor.md](svg-editor.md), Feature switch)  |
| `FEATURE_VIDEO`        | `GLADOFFICE_FEATURE_VIDEO`        | on; `off` turns it off | new Video documents ([video.md](video.md), Feature switch)       |
| `FEATURE_BETA_FORMATS` | `GLADOFFICE_FEATURE_BETA_FORMATS` | off; `on` turns it on  | the Beta formats in the CLI and MCP server (below, Beta formats) |
| `FEATURE_LIVING`       | `GLADOFFICE_FEATURE_LIVING`       | off; `on` turns it on  | Living Photo ([living-photo.md](living-photo.md), 1)             |

- **Builds.** Alpha (the deploy, `main`): 3D off, SVG on, Video on. The dev
  preview (port 4180) builds `next` with every switch on (`GLADOFFICE_FEATURE_3D=on`; SVG
  and Video on by default).
- **One constant per part.** `@gladoffice/platform/features` exports `FEATURE_3D`,
  `FEATURE_SVG`, `FEATURE_VIDEO` and `FEATURE_LIVING`, each read from a bare identifier
  (`__GLADOFFICE_FEATURE_3D__`, …). The web build (`apps/web/vite.config.ts`) and the CLI
  build (`packages/cli/build.mjs`) define them from the environment variables of the same
  names. Vitest and the dev servers see no value, so each takes its default: 3D and Living
  Photo off, SVG and Video on. A unit test that needs a switch on mocks the module
  (`vi.mock('@gladoffice/platform/features', …)`, as `packages/artboard/src/model3d/controls.test.ts`
  and `packages/artboard/src/animation/living-on.test.ts` do). Living Photo is no kind or Home
  card, so it is not a `FeatureSwitch` and the entry lists take no parameter for it.
- **Workers fold at the import.** Vite emits a worker (`new Worker(new URL(…))`) for every
  module it loads, and it loads the target of an `import()` whose guard is an imported
  constant, even when the guard folds away later. So an `import()` that reaches a worker
  behind a switch also tests the bare identifier in its own module, before the constant
  (`packages/artboard/src/components/lazy-parts.ts`, Living Photo's Detect worker; a unit
  test that opens the panel sets that identifier on `globalThis` as well); the off-build check (`tools/check-web-build.mjs`) fails on a worker that holds the part.
- **Off means invisible and unreachable.** Every entry point checks the constant: Home
  cards, File › New, Open with, Insert menus, linked-tab actions, gallery categories,
  routes, the in-app agent's tools and the MCP tool list. A route or link to a hidden part
  falls back as an unknown one does. Documents that already hold the part's content still
  open, render and export (a 3D element's poster and live view, a 3D clip in a video, SVG
  artwork in a design, an existing video document).
- **Video off hides its template categories.** With `FEATURE_VIDEO` off, every template
  category that opens as a video (`video`, `mobile-video` and `social-story`) leaves the
  gallery, the Home strip, template links and the workspace control's template search
  ([video.md](video.md), Feature switch). Social-story templates are therefore hidden with
  Video, although a story could be a still design (the owner may revisit this).
- **Docs follow the release build.** The agent skill and the CLI README name only what the
  release build has; a CLI built with a switch on adds that part's commands and tools
  ([agent-connector.md](agent-connector.md#the-skill)).
- **Off means not referenced.** Each `import()` of the part sits behind `if (FEATURE_…)`,
  which the build folds to `false`, so the part's chunks are not reachable from the first
  open. `node tools/check-web-build.mjs` proves it on the off build: the build report says
  `feature3d`, `featureSvg` and `featureLiving`, and the check refuses any chunk that holds
  the 3D editor or model library (3D off), the SVG editor's entry, components or samples
  (SVG off), or Living Photo's runtime, analysis, brush or panel (Living Photo off; its
  data model, cleaning and plan stay, so documents that hold it open and save unchanged).
  Shared code that renders existing content (the 3D model viewer, posters, the export
  viewer, the SVG artwork reader `@gladoffice/svg/artwork`) is not behind the switch.
  Video is the design editor on a video document, so its code is shared and nothing is
  left out of an off build; only its entry points go.
- **No Preview label.** SVG Vector and Video ship in Alpha as finished parts, with their
  switches on by default and no "Preview" label anywhere (owner decision, 2026-11-14; the
  label and its `featurePreview` key were removed).
- **Lists take the switches as parameters.** Pure entry lists (`listEditorKinds`,
  `listHomeCategories`, `listHomeCards`, `newRoute`, `editorChoiceFor`, `kindForFile`,
  `linkedKindFor`, the agent's tool lists, `resolveTools` and `defaultRegistry` of the CLI,
  `newKinds` of the workspace control, `designKinds` of the CLI) take `with3d`, `withSvg`
  and `withVideo` arguments, in that order, that default to the constants, so unit tests
  check both states.
- **Beta formats** (owner decision, 2026-11-19, API review before the Alpha freeze).
  `FEATURE_BETA_FORMATS` hides the formats that ship in Beta from the CLI and the MCP
  server (`packages/cli/src/beta-formats.ts`): with it off there is no `paged` or `cad`
  command and no `paged_read` or `cad_read` tool (DjVu, XPS, DXF), `guide viewers` names
  neither, `convert` has no DXF route, and `guide export` and `convert --to
<category>=<format>` list no `paged` or `cad` category and none of the extensions
  `pages`, `numbers`, `key`, `vsdx`, `vsd`, `pub`, `djvu`, `djv`, `xps`, `oxps`, `dxf`.
  The `model` category follows `FEATURE_3D`. Nothing is deleted; `on` brings all of it
  back. The web app's viewers and imports are out of this switch's scope (the web build
  defines the constant so it exists, and nothing there reads it) unless the owner extends
  it. Acceptance (`packages/cli/tests/beta-formats.test.ts`): `is off by default, as in the
Alpha build`, `off: no DjVu, XPS or DXF tool, command, guide line, category or route`,
  `on: the read tools, guide lines, categories and routes come back`;
  `packages/cli/tests/viewers.test.ts` runs with the switch on.
- **E2E.** Specs for a hidden part run only when its switch is on for the test run as for
  the build (`e2e/web/helpers.ts`: `feature3d`, `featureSvg`, `featureVideo`);
  `e2e/web/feature-3d-off.spec.ts` and `e2e/web/feature-off.spec.ts` check the off builds.

## Releases and version numbers

Owner decision, 2026-10-25. GladOffice has three named releases:

- **Alpha release**: the first public launch, the web app and its PWA. Versions
  `1.0.0-alpha.N`, starting at `1.0.0-alpha.1`; before it, the pre-alpha `1.0.0-alpha.0` and
  its builds `1.0.0-alpha.0.dev.N` (owner decision 2026-12-18; [RELEASE.md](../RELEASE.md),
  Versions). It also ships what the user's own AI
  harness needs to reach the web app: the browser extension and the agent connector
  (standalone installers and the npm package; [agent-connector.md](agent-connector.md),
  owner decision 2026-10-28). It also ships the desktop app for Linux, Windows and
  macOS (decisions 2026-11-10 and 2026-12-27; [desktop.md](desktop.md)); the app's connector
  sidecar follows in Beta.
- **Beta release**: the next release, with what was deferred past the launch (for
  example MuseScore `.mscz` and the SVG editor). Versions `1.0.0-beta.N`.
- **Stable**: `1.0.0`, the first stable version.

Versions follow SemVer. The root `package.json` carries the product version, and
`apps/web/package.json` and `packages/cli/package.json` carry the same one; the build
shows it with its commit (`shell.md` → Version), and the Install dialog's title adds the release
name, "Alpha" or "Beta", taken from the prerelease tag. Release names, like GladOffice,
are never translated. The other workspace packages are private and keep `0.1.0`.

Stores and installers that accept only numeric versions use a mapping: Alpha is
`0.1.x`, Beta `0.9.x`, Stable `1.0.0`. This covers the browser extension
(`apps/extension/package.json`, which writes the Chrome and Firefox manifests), the
standalone connector's installers ([agent-connector.md](agent-connector.md#standalone-connector)), the
desktop app (`apps/desktop/package.json`, which electron-builder reads, and
`native/Cargo.toml`), the mobile app (`apps/mobile/src-tauri/tauri.conf.json` and `Cargo.toml`) and
Android's `versionName` and `versionCode`, which Tauri derives from that version.
All of them are `0.1.0` for the Alpha release.

Releases tagged `assets-YYYYMMDD` are not app releases and are not in this repository: they
are releases of `gladoffice/assets` and carry the packs that `packs.json` pins and the
desktop office converter (Build and hosting, Large files outside git), are never marked
latest, and stay up as long as a commit pins them.

The `gladoffice` npm package (`packages/cli`) is published by the release workflow, from
`1.0.0-alpha.0.dev.2` on (decision 2026-12-21; [RELEASE.md](../RELEASE.md), The npm
package): `release-web.yml`'s `npm` job publishes the tarball its `build` job packed and its
`provenance` job attested, only after that tag's web deploy went live and a second approval
(the Environment `npm`), with npm trusted publishing (GitHub's OIDC token; no npm token is
stored; npm adds the provenance). An agent never runs `npm publish`, `npm dist-tag` or
`npm login`. Each version is published under its channel dist-tag (`alpha`, `beta`, or
`stable` for a plain release), and `latest`, which `npx gladoffice` installs, moves to it
only when it is newer by SemVer than the current `latest`, so an Alpha build gets both and a
version published out of order or a rerun never moves `latest` back.
`1.0.0-alpha.0` was published by hand. From `1.0.0-alpha.0.dev.3` the same job first
publishes the six platform packages `@gladoffice/cli-<os>-<arch>` that hold the CLI's native
addon (the four of Linux and Windows when macOS's are not ready), which `gladoffice` lists as
exact-version `optionalDependencies` ([native-compute.md](native-compute.md), The command line).

Format and schema versions (`.glad` schema 6, music schema 1), protocol versions
(bridge protocol v1) and feature generations ("responsive v2", "motion v3") are not
release versions and keep their own numbers.

## Desktop (phase 10)

- `apps/desktop` is an Electron shell (owner decision, 2026-12-10;
  [desktop-electron.md](desktop-electron.md)) that serves the same static build under
  `app://gladoffice`, made with our template, picture and font sites and with the office
  converter ([desktop.md](desktop.md)). The Rust code (`apps/desktop/native/core`) is
  called through the napi-rs addon `gladoffice-desktop-node`; native compute runs in a
  utility process. Alpha ships the web app only; the desktop comes as an Alpha update.
- Native open and save go through `@gladoffice/platform`; the desktop implementation of
  the file API (`desktop.ts`) sits behind the same interface. Sharing, persistent storage
  and background work, for the phone shells, are `@gladoffice/platform/mobile`
  ([mobile.md](mobile.md#mobile-platform-layer)).
- Packages (owner decisions 2026-12-10 and 2026-12-11), built with electron-builder: Linux
  `.deb` and AppImage, Windows NSIS (unsigned at first) and MSIX for the Store, macOS
  `.dmg` (arm64, unsigned at first, decision 2026-12-27; x64 Beta). The `.rpm` and a Flatpak are Beta.
- File associations: every format the shell opens ([desktop.md](desktop.md#native-integration)).
- Updates (owner decision 2026-12-10): electron-updater from the GitHub releases, with our
  own minisign check, for the AppImage, the Windows installer and, once signed, the macOS app;
  the `.deb` through our apt repository at `apt.gladoffice.com`, the Store package through
  the Store ([desktop-electron.md](desktop-electron.md#updates)).
- **Apt site** (`apt.gladoffice.com`): the release workflow's artifact
  `gladoffice-apt-repository` is the static folder `dist-apt` (Release, InRelease,
  Packages, the public key, `_redirects` for the package itself, which stays on GitHub
  Releases); its own Cloudflare Pages project (`gladoffice-apt`, custom domain
  `apt.gladoffice.com`), deployed by the owner after each release with
  `wrangler pages deploy dist-apt --project-name gladoffice-apt --branch main`; a handful of small
  files, far under the Pages limits ([desktop.md](desktop.md#apt-repository)).
- The agent connector ships inside as the sidecar `gladoffice-connector` from Beta;
  `--connector` and `--mcp` forward to it, and the AI settings dialog's Connect AI agents
  runs its setup ([agent-connector.md](agent-connector.md#desktop-app)).

## Dependency rules

- The shell never imports an editor, engine or WASM module statically.
- An engine package never imports UI code or the shell; its use of the DOM follows
  [Environment-free core packages](#environment-free-core-packages).
- `apps/*` never import each other. Shared code moves to a package.
- React remains in the Sheets controller, grid overlays, selection Ask and Univer UI.
  PDF uses Svelte 5 throughout, as do the shell and the shared Svelte controls.
- The Sheets renderer keeps its large modules split by responsibility (2026-11-15):
  `univer-sync.ts` re-exports `univer-sync/`, `WorkbookVisuals.tsx` re-exports
  `workbook-visuals/` (only through it, so the visuals stay a lazy chunk), and the `App`
  controller passes the values its mount effect, listeners and handlers read to the
  functions in `app/` as an explicit deps object, built when the original closure would
  have read them. `op-executor.ts`, `plan-operations.ts` and `ai/tools.ts` re-export
  their parts in `op-executor/`, `plan-operations/` and `ai/tools/` (only through them, so
  the parts stay out of the first Sheets chunk), `ribbon-actions.ts` hands the commands its
  own cases leave to `ribbon-actions/`, and `shared/desktop-api.ts` re-exports its wire
  schemas from `shared/desktop-api/`. Importers and test mocks keep using the old paths.
- `packages/docs-core` imports no UI framework, no app code and only the React-free
  subpaths of `@gladoffice/ui` (Oxlint `no-restricted-imports` and
  `packages/docs-core/tests/boundary.test.ts`).
- A package whose code can reach users (the web build, the style site's pages, the desktop
  app, the CLI) is a `dependency`; a build or test tool is a `devDependency`, even in an
  app that only builds a static site (Astro, Vite and their CSS and image tools run at build
  time and leave none of their code in the output). `bun run licenses`
  (`tools/check-licenses.mjs`) walks only `dependencies`, `optionalDependencies` and
  `peerDependencies` from every workspace, so this split is what keeps a build tool's
  licence (sharp's LGPL libvips, lightningcss's MPL-2.0, both under Astro) out of the
  shipped-code check and a shipped package's licence in it.
  axe-core (MPL-2.0) is a root `devDependency` for the manual accessibility scan only
  (`e2e/a11y/`, accessibility.md, Automated scan; owner approval 2026-11-22): the scan injects
  it into the page under test, and nothing imports it from the build.
- A workspace imports another only through its package exports
  (`@gladoffice/<pkg>/<subpath>`, listed in that package's `exports`; a package without an
  `exports` field is imported by its file path under the package name), never by a relative
  path that leaves its own directory. This covers static, dynamic and re-exporting imports,
  `require()`, `vi.mock()`, `import.meta.glob()` and stylesheet `@import`, with `?raw` and
  `?url` suffixes. `bun run check:imports` (`tools/check-imports.mjs`, in CI) refuses the
  rest; its `ALLOWED` list names each exception with its reason, grouped by what it
  reaches:
  - imports from `packages/artboard` and `apps/pdf`, until the Tailwind merge;
  - into `packages/artboard`, only the template scripts and tools Node runs as they are
    (they import a module file by its path, with its extension) and tests that reach
    artboard modules no export offers (the gallery's components, i18n, the editor store);
    every other workspace uses its exports ([Artboard layers](#artboard-layers));
  - the internals of the upstream engines: their `exports` stay exactly as upstream has
    them, so a file they do not export is reached by relative path;
  - test helpers and fixtures of another workspace (its `tests/` helpers, sample pieces,
    test-only tools): they stay relative and never become package exports;
  - repository-level `tools/` and `fixtures/`, which are not workspaces;
  - the places whose tooling needs a path: the shell's Vite config and the `config/`
    modules it bundles (Node loads a package import there and needs file extensions),
    the patterns of `import.meta.glob()`, which takes relative or root paths only (an
    entry may allow a file's glob patterns and nothing else).

  An entry may cover test files only.

  Acceptance (`tools/tests/check-imports.test.mjs`):
  `a relative import that leaves its workspace is refused`,
  `a package import through exports is accepted`,
  `dynamic imports, mocks, globs and query suffixes are checked`,
  `svelte and astro files are checked`, `an import in a comment is ignored`,
  `a comment marker inside a string hides no import`,
  `a stylesheet @import that leaves its workspace is refused`,
  `an allow-listed import is reported as allowed with its reason`,
  `an allow-listed folder covers an import of the folder itself`,
  `only the glob patterns of a glob-only entry are allowed`,
  `an allow-list entry for tests covers test files only`.

- Packages form no dependency cycles in the code they ship: the value imports (static and
  dynamic, by package name or by an allow-listed relative path) of everything but tests and
  test helpers, `tools/`, `scripts/`, `dev/` and `config/` folders, build configs and other
  files at a workspace's root; a file under `scripts/` or `tools/` that shipped code reaches
  through a package export ships too, with what it imports; a repository-level file no
  workspace owns (`tools/zh-tw.mjs`) ships with each workspace whose shipped code reaches
  it, and its imports count as that workspace's. Imports from tests and tools,
  `import type` and `devDependencies` may point anywhere. `bun run check:cycles`
  (`tools/check-imports.mjs --cycles`) prints every such cycle and fails on one with an edge
  that is not in its `KNOWN_CYCLE_EDGES` list, so a new cycle needs a new edge;
  `--types` adds the cycles that also need type imports and `--manifest` those of the
  `package.json` dependencies, both for information. The list is empty (2026-11-15): the
  artboard inversion removed the edges to pptx-artboard, SVG and the image editor
  (Artboard capabilities), and the template rules artboard imported from the template
  scripts moved into it ([Artboard layers](#artboard-layers)), so `check:cycles` (in CI)
  allows no cycle. Acceptance (`tools/tests/check-imports.test.mjs`):
  `a package cycle is reported`,
  `a cycle only through tests, tools or build configs is not a package cycle`,
  `a cycle only through type imports is reported apart`,
  `a script reached through a package export ships with the code that imports it`,
  `a repository tool reached from shipped code ships with the workspace that reaches it`,
  `shipped source excludes tests, tools, scripts, dev harnesses and configs`,
  `an acyclic package graph has no cycles`,
  `a cycle through known edges only is known, one with a new edge is not`,
  `every elementary cycle of a component is listed once`.

- A web worker reaches no Svelte file. Vite bundles each worker with `worker.plugins`
  (`apps/web/vite.config.ts`), which hold no Svelte plugin, so a `.svelte` file anywhere in a
  worker's graph fails the production build (build 18 failed when the image editor's PSD
  writer imported `layers/composite.ts`, whose adjustment registry globs the adjustments and
  their dialogs; `maskValue` moved to `layers/mask-value.ts`). Code a worker and the UI share
  lives in a module without UI imports. `bun run check:worker-imports`
  (`tools/check-worker-imports.mjs`, in CI) starts from every worker entry in shipped source
  (`new Worker(new URL(…, import.meta.url))`, `new SharedWorker(…)`, `?worker` and
  `?sharedworker` imports), follows the value imports (static, `import()` and
  `import.meta.glob`, with its negated patterns; relative or through a workspace package's
  exports; none with a query such as `?raw` or `?url`) and fails with the chain to the first
  Svelte file a worker reaches. A runes module (`.svelte.ts`, `.svelte.js`) counts as one: the
  worker build leaves its runes uncompiled, so the worker would build and then throw. The
  check reads tracked files, so a new worker or globbed file counts once it is added to git.
  Acceptance (`tools/tests/check-worker-imports.test.mjs`):
  `a worker that reaches a Svelte component is refused with the chain`,
  `a worker reaches a Svelte component through a package export`,
  `an import.meta.glob reaches its files unless a negated pattern drops them`,
  `a runes module and a file under a trailing ** glob count as Svelte`,
  `a ?worker import and a multi-line new Worker are worker entries; comments are not`,
  `type imports, query imports and workers of scripts and tests are not followed`,
  `no web worker in this repository reaches a Svelte file`.

### Artboard capabilities

`@gladoffice/templates`, `@gladoffice/pptx-artboard`, `@gladoffice/svg` and
`@gladoffice/image-editor` depend on `@gladoffice/artboard`, so **artboard never imports
them**, not even their types. What the design editor needs from them it reaches through
`packages/artboard/src/host/capabilities.ts` (`@gladoffice/artboard/capabilities`): one
getter each (`templates()`, `pptx()`, `pptxOpen()`, `pptxEmbeddedFonts()`, `pptxChart()`,
`svgSamples()`, `svgArtwork()`, `imageEditor()`) returning the loaded
module typed by an interface declared there (the parts artboard uses). The composition
root of every realm that runs artboard code calls `registerArtboardCapabilities({...})`
with a literal `import()` per capability before it mounts or renders, so each module
still loads lazily, in its own chunk, at the moment it did before; a getter called before
registration rejects with an error naming the capability. The roots:

- the web build: the Design and Slides island's entry (`apps/web/src/artboard-island.ts`,
  every capability, then `@gladoffice/artboard/island`), and in the shell, which draws
  artboard pages but reaches only charts, the template shelf (`TemplateShelf.svelte`) and
  file thumbnails (`apps/web/src/artboard-thumbnail.ts`) with `pptxChart` alone. The
  registry joins the `export-fonts` chunk, which Design's and Slides' openings load anyway
  (`artboardShared`, `apps/web/config/shared-helpers.ts`), so it adds no request to a first
  open and nothing to the shell's initial JavaScript; artboard's id helper is left to
  Rollup (Chunk grouping rules 9);
- the artboard dev harness (`packages/artboard/dev/src/capabilities.ts`, also the render
  page of the template tools), which artboard's unit tests load as a Vitest setup file;
- the CLI's page renderer (`packages/cli/src/design-page.ts`, the chart and PowerPoint).

The PowerPoint workers (the import, saving onto the original) run in realms of their own,
so their entries live in pptx-artboard (`src/pptxImport.worker.ts`, `src/pptxSave.worker.ts`)
and `pptxOpen()` (`@gladoffice/pptx-artboard/open`) reaches them (`importPptxOffThread`,
`createPptxSaveWorker`), with the loader of the pictures a save or export writes (`loadDataUrl`).
It holds no importer or exporter: the page's own, `pptx()`, comes
while the opened editor is idle (`likelyAfterOpen`), for an export and for when a worker
cannot run; the first open does without it. Test files may import these packages directly (a dev edge);
non-test code may not, and none of the four is in artboard's `dependencies` (they are
`devDependencies`, for the dev harness and the tests). Acceptance (`packages/artboard/tests/capabilities.test.ts`):
`artboard reaches templates, PowerPoint, SVG and the image editor only through registered capabilities`,
`a capability used before registration names itself`,
`a registered capability loads on its first use, not at registration`.

### Artboard layers

`@gladoffice/artboard` is one package in three layers, defined by what its modules import
rather than by folders (no file moves; the shell's chunk rules name artboard paths):

- **model**: the document, its operations and the agent tools without Svelte or a browser
  (`./model`, `./types` and the modules `check:core-env` follows from its model entries,
  [Environment-free core packages](#environment-free-core-packages));
- **runtime**: what draws and exports documents outside the editor: the Svelte page
  renderer (`./PageRenderer.svelte`), thumbnails, HTML, SVG and video export, the
  animation player. It may use Svelte and the DOM, never the editor's state;
- **UI**: the editor. Its roots are `Editor.svelte`, `mount.ts`, `index.ts`, `island.ts`,
  `store/editorStore.svelte.ts`, `components/{uiState,overlays,host}.svelte.ts`,
  `annotate/state.svelte.ts`, `components/responsive/preview.svelte.ts` and
  `components/video/state.svelte.ts`; a module that reaches one of them is UI.

The renderer reads the editor through `components/canvas/host.ts` (`canvasHost`): the
selection, `select`, the document, the zoom, `mapDocument`, the crop and text-edit state
and whether a show is running. The editor store and the UI state provide their parts in
their constructors (never a bare top-level call, which a bundler may drop); until then the
host answers as a fresh editor would (nothing selected, an empty 1080 × 1080 design at
zoom 1, no show), so a thumbnail, an export or the CLI's page renderer draws exactly as
before without loading the editor. The host's catalog and picture-library types
(`TemplateLibrary`, `PictureLibrary`, `TemplateCatalog`, …) live in
`host/catalog-types.ts` and are exported by `./model`.

The template rules the model shares with the template tools live in
`src/template-rules/` as plain JavaScript Node runs as it is: the validator
(`validate-rules.mjs` with `decorative.mjs`, `fill-full-width-core.mjs` and
`no-negative-text-gap-core.mjs`), the decoration inference (`infer-deco-core.mjs`), the
picture sources (`picture-sources.mjs`), the language detection (`detect-lang.mjs`:
`detectLanguage`, `documentLanguage`) and the translation font table
(`translation-fonts.mjs`: `FONT_MAP`, `LATIN_LANGS`, `needsFont`, `mapFont`). They moved
from `packages/templates/scripts/` and `tools/`, whose old paths re-export them, so artboard
never imports the template library and the two packages form no cycle.

The package's `exports` name the lower layers explicitly: single modules (`./model`,
`./types`, `./capabilities`, `./thumbnail`, `./PageRenderer.svelte`, `./video-encoder`,
`./export-fonts`, `./template-search`, `./style-service`, `./style-previews`,
`./motion-showcase`, `./pptx-saver`, `./stylepicker/types`, `./gallery/galleryUrl`, the
plain `.mjs` modules Node scripts import (`./search/lexicon-shards.mjs`,
`./search/stage-core.mjs`, `./search/staged-file.mjs`, `./animation/parallax-rate.mjs`;
the folder patterns map to `.ts` only) and the three stylesheets the CLI's page reads)
and one pattern per lower
folder (`./<folder>/*` → `./src/<folder>/*.ts` for `agent`, `animation`, `chart`, `data`,
`export`, `fonts`, `keep`, `layout`, `media`, `restyle`, `search`, `sound`, `utils`,
`video`). The UI exports are `.`, `./mount`, `./island`, `./gallery`, `./gallery/home`,
`./style-picker` and `./styles.css`, for the shell only.

The consumers (`packages/{templates,pptx-artboard,stylepick,image-editor,cli}`,
`apps/{svg,styles-site}`) import artboard only through lower exports. The CLI never
imports `@gladoffice/web`: what both need lives in a package (stylepick's brief and
prompt readers, `createBriefs` in `@gladoffice/stylepick/picker/brief` and
`createPrompts` in `@gladoffice/stylepick/prompt`).

`bun run check:layers` (`tools/check-imports.mjs --layers`, in CI) holds this. It fails
when an export of the package is in neither layer list (`ARTBOARD_LAYERS`), when the value
imports (static and `import()`, followed inside the package) of a single-module lower
export, or of any module behind a lower folder pattern, reach a UI root (it prints the
chain), when a consumer imports an export that is not lower, when a lower module a consumer imports, by export or by an allow-listed
relative path, reaches a UI root, and on an import `FORBIDDEN_IMPORTS` lists (the CLI's
of `@gladoffice/web`, tests included). A consumer's test may reach UI modules: it is
reported, not refused. A module in a lower folder that uses the editor's state is UI and
listed in `ARTBOARD_LAYERS.uiModules` (today `agent/lazy.ts`, `agent/surface.ts`,
`media/linked.ts`, `media/linkedAudio.ts`, `media/linkedMusic.ts`, `media/svgAssets.ts`,
`video/ops.ts`): no consumer may import it through the pattern, and the check fails on a
listed module that no longer reaches a UI root. A new lower export goes into `exports` and
into `ARTBOARD_LAYERS.lower`; a new UI root into `ARTBOARD_LAYERS.ui`. Acceptance
(`tools/tests/check-imports.test.mjs`):
`a lower export whose value imports reach a UI root is refused with the chain`,
`a consumer imports only lower exports; a test is reported instead`,
`every module behind a lower folder pattern is checked unless listed as UI`,
`an export in no layer and a forbidden package import are refused`,
`the artboard layers and the forbidden imports hold in this repository`.

### Environment-free core packages

The code shared by the web app, the desktop app, the npm packages and the CLI lives in
**core packages**. They run in Node without a browser and without a UI framework:

- `agent-core`, `audio-core`, `bridge-protocol`, `diagram-core`, `docs-core`, `gladdoc`, `gladformat`, `gladsheet`, `i18n`, `markdown-docx`,
  `geo`, `model-library`, `music-core`, `ooxml-repair`, `pipelines`, `scene3d-core`, `sheets-core`, `subtitles-core`;
- the engines: `docx-engine`, `pptx-engine`, `pptx-render`, `pptx-ops`, `xlsx-gateway`,
  `xlsx-wasm`, `pdf2docx`, `html2docx`, `file-parse`, `font-metrics`, `zip-gate`.

Not core: `platform` (the browser boundary), `ui`, `fonts`, `artboard`, `templates`,
`stylepick`, `pptx-artboard` (builds artboard documents), `ai-web` (the AI panel),
`cutout` and `image-editor` (picture editing in the browser), `music-library` (its library
view), `pdf-text` (reads words from the DOM), `office-convert` (LibreOffice in the
browser), `ebook`, `djvu` and the other viewers, `cli` itself and every app.

The rule: a core package's source (its `src/`, without tests, `.d.ts`, `vendor/` and
`generated/` folders) imports no UI framework (Svelte, React, Preact, Vue), no `.svelte` file and no GladOffice package that is not core, except these
environment-free subpaths, whose own module (with the package's own files it imports) is
checked by the same rule:
`@gladoffice/platform/{op-catalog, agent-surface, base64, zip-parts, trusted-types,
timed-worker, features, text, text-legacy, composed-text, escape, part-path}` (base64's `blobToDataUrl`
alone uses the browser's `FileReader`) and the React-free `@gladoffice/ui` subpaths
`font-list`, `pasted-html`, `safe-external-url`, `scroll-into-view`, `shape-clip`, `shape-paths`,
`wordart-presets` and `toast-bus`, and the root of `@gladoffice/living-photo` (Living Photo's
data model: types, clean, plan; its runtime, analyse and brush subpaths stay out). A relative import stays in the package or reaches another core
package. A browser global (`window`, `document`, `navigator`, `localStorage`, `DOMParser`,
`requestAnimationFrame`, `OffscreenCanvas`, `Worker`, …; also as `globalThis.x` or
`self.x`) is used only where a `typeof` test of the bare global says it exists: the branch
of an `if` or `?:` where `typeof x !== 'undefined'` (or `=== 'function'`, or
`'x' in globalThis`) holds, the right side of `&&` or `||` on that condition, or after an
early exit (`return`, `throw`, `break`, `continue`) on `typeof x === 'undefined'` in the
same block. Otherwise the
value is injected, or the allow-list in the check names the file, exactly the globals used
there and a one-line reason. The allowed uses are of three kinds:

- code that needs a standard DOM: the Docs editor's node views, pagination and layout
  probes, the AI protocol's HTML reader, Mermaid in `markdown-docx`. Node gets that DOM
  from jsdom, which the CLI installs first (`packages/cli/src/dom.ts`);
- code that runs only in a browser page or worker: the 3D view and WebGL rendering in
  `scene3d-core` (a later step moves the live view to a subpath outside the core), the
  page-side half of `html2docx` (its browser comes from the injected `BrowserDriver`);
- defaults a host can replace: `xlsx-wasm`'s worker when no `workerFactory` is given.

The model layer of `@gladoffice/artboard` ([Artboard layers](#artboard-layers)) keeps the
same rule from its entries (`src/model.ts`, `src/export/video/encoder.ts`,
`src/agent/{design-ops,tools,critic,validate}.ts`, `src/layout/resolve.ts`,
`src/keep/fit.ts`, `src/video/rows.ts`): every module their value imports reach inside the
package, statically or through `import()`, is checked, and a stylesheet import is refused
too. It may also use `@gladoffice/fonts/{fallback, scripts, hosted/manifest.json}` and
`@gladoffice/platform/yield-to-main`. Its allow-list holds the fonts' script table that
`src/agent/script-fonts.ts` imports by path (`fonts/src/scripts.mjs`, plain JavaScript
shared with the build tools). The scroll module's page half, `artboardScroll` and the
`SCROLL_SOURCE` that embeds it, lives in `animation/scroll-dom.ts`, outside the model layer;
`animation/scroll.ts` keeps the pure `scrollMath` the sampler shares.

`bun run check:core-env` (`tools/check-core-env.mjs`, in CI) parses each core package's
source files with the TypeScript parser, follows no imports (but those of a model layer's
entries), and fails on a use the rule and the allow-list do not permit, and on an allowed
name nothing uses any more.
Acceptance (`tools/tests/check-core-env.test.mjs`):
`core packages use no browser global or UI package outside the allow-list`,
`reports a free browser global but not a local, a property, a type or a guarded use`,
`reports UI framework imports and non-core GladOffice packages, not type-only imports`,
`reports a relative import that leaves the package for a non-core package`,
`accepts a typeof guard only where it holds that the global exists`,
`finds a global reached through globalThis or self and a template-literal import`,
`skips tests, allows listed uses and reports allowed names nobody uses`,
`a model entry is checked with every file its value imports reach in the package`.

### React-free subpaths of `@gladoffice/ui`

The root of `@gladoffice/ui` (`src/index.ts`) exports React components. **Svelte code
imports `@gladoffice/ui/<subpath>`, never the root barrel.** Each subpath below, and
everything it imports, is free of React and of the barrel
(`packages/ui/tests/react-free-subpaths.test.ts`):

| Subpath                                                      | Contents                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `@gladoffice/ui/svelte/Dropdown.svelte`                      | Themed select (`gs-dd` classes, `dropdown.css`)                                       |
| `@gladoffice/ui/svelte/Icon.svelte`                          | A lucide icon from its data (status bars, the PDF, design and image editors)          |
| `@gladoffice/ui/modal`                                       | `modal` action (native modal `<dialog>`: Tab wrap, Escape, focus) and `onBackdrop`    |
| `@gladoffice/ui/show-modal`                                  | `showModalWhen`: a shell `<dialog>` open while wanted (docs/spec/shell.md)            |
| `@gladoffice/ui/svelte/MenuSelect.svelte`                    | Ribbon dropdown anchored below its trigger (`menu-select` classes)                    |
| `@gladoffice/ui/svelte/EditableMenuSelect.svelte`            | Font name and size box; Enter or clicking away commits, Escape reverts                |
| `@gladoffice/ui/svelte/ColorPicker.svelte`                   | Word-style palette (`gcp-` classes, `color-picker.css`); labels and palette are props |
| `@gladoffice/ui/svelte/ColorDropdown.svelte`                 | Colour tool or well with the palette, optionally an Excel split button                |
| `@gladoffice/ui/svelte/HsvPicker.svelte`                     | The colour picker core: saturation square, hue and opacity bars (Colour picker core)  |
| `@gladoffice/ui/svelte/HexField.svelte`                      | The pickers' hex field: #rgb, #rgba, #rrggbb, #rrggbbaa (Colour picker core)          |
| `@gladoffice/ui/svelte/menu`                                 | `MenuOption`, `EditableMenuOption`, the caret SVG, option index helpers               |
| `@gladoffice/ui/svelte/ToastHost.svelte`                     | Every editor's one toast, loaded on the first; Copy error button as `copyError`       |
| `@gladoffice/ui/svelte/lazy-part`                            | `lazyPart`: a component loaded on first use (Docs and the artboard editor dialogs)    |
| `@gladoffice/ui/svelte/reactive-strings`                     | `reactiveStrings`: a lazy dictionary whose labels follow when their language arrives  |
| `@gladoffice/ui/toast-bus`                                   | `showToast` (success, error, info; action, duration), `setToastEmitter`; per frame    |
| `@gladoffice/ui/FileMenu.svelte`                             | The shared File menu                                                                  |
| `@gladoffice/ui/popover-dismiss`                             | `onPressOutside`, `installPopoverDismiss`, `dismissPopover`, `closeOnEscape`          |
| `@gladoffice/ui/color`                                       | The suite's one colour parser (`parseColor`, `formatColor`, CSS names) and the HSV    |
| `@gladoffice/ui/color-palette`                               | The Word palette rows, `swatchGridMove` (its arrow keys), `normalizeSwatchHex`        |
| `@gladoffice/ui/shape-library`                               | `SHAPE_GALLERY_GROUPS`, `shapePreviewPath`, `shapePreviewBox`                         |
| `@gladoffice/ui/shape-clip`                                  | `shapeClipCss`, `resolveDrawRect`, `listenForShapeDraw`                               |
| `@gladoffice/ui/shape-paths`                                 | `round2`, `polygonPathD`, `roundRectPathD`, `arrowHeadD` (shape path builders)        |
| `@gladoffice/ui/linked-picture`                              | `openLinkedPicture`: a Docs or Sheets picture in a linked Image tab                   |
| `@gladoffice/ui/symbol-fonts`                                | `isSymbolFontFamily`                                                                  |
| `@gladoffice/ui/wheel-zoom`                                  | Wheel zoom and paging classifiers                                                     |
| `@gladoffice/ui/font-list`, `@gladoffice/ui/wordart-presets` | Font lists, WordArt presets                                                           |
| `@gladoffice/ui/editable-target`                             | `isEditableTarget`: a target (or text node) where the user types; shortcuts skip it   |
| `@gladoffice/ui/clipboard-target`                            | `clipboardTarget`: a canvas's hidden text area, so WebKit fires its clipboard keys    |

A subpath that `packages/docs-core` imports (`shape-clip`, `shape-paths`, ...) imports no
relative file: what it needs from a sibling it takes by that sibling's subpath name
(`shape-clip` reads `round2` from `@gladoffice/ui/shape-paths`), so the boundary test can read
every module the subpath reaches (`packages/docs-core/tests/boundary.test.ts`).

The Svelte controls carry no strings and no app context: every label comes in as a
prop. `Dropdown` and `ColorPicker` are styled by the shared `@gladoffice/ui/dropdown.css`
and `@gladoffice/ui/color-picker.css`; the `menu-select` and colour-tool styles stay per
app, keyed on the class names.

Escape in an open `Dropdown` or `MenuSelect` list or `ColorDropdown` palette closes
only that popover and returns focus to the button that opened it: a native listener on
the control's root (`closeOnEscape`) stops the key there, so a dialog around it stays
open. (Svelte delegates `onkeydown` attributes to the app root, above the dialog, so
they cannot stop it.) Acceptance (`apps/sheets/tests/popover-escape.test.ts`):
`Escape in an open palette inside a dialog closes only the palette`,
`Escape in an open list inside a dialog closes only the list`,
`Escape in an open ribbon menu inside a dialog closes only the menu`.

A press outside an open popover, menu or panel closes it through one helper,
`onPressOutside(inside, close, options)` from `@gladoffice/ui/popover-dismiss` (it returns
the teardown, so it fits a `$effect` or a React effect); no component writes its own window
listener and `contains` test for it (owner decisions, 2026-11-20 and 2026-12-03). A press is
inside when the event's composed path holds one of the `inside` elements (a target in a
shadow root, or one an earlier handler removed, still counts) or, with `selector`, an
element that matches it (a nested popover rendered elsewhere). Options: `event`
(`pointerdown` by default, `mousedown`, or `both`), `capture` (on by default: the grid and
the canvases stop their own presses), `defer` (listen from the next task, so the press that
opened it does not close it), `escape` (Escape closes it and goes no further, also while
text is being composed, as the callers did before: Video's Caption style closes with its
font picker), `blur`
(window blur closes it: a press inside an iframe never reaches the page and only moves the
focus) and `doc` (the document to listen in, for a popover inside an iframe, such as Docs'
dialogs). A press that starts inside and is dragged outside keeps it open.
`installPopoverDismiss` and `dismissPopover` are built on it. A window Escape closes only the
last `dismissPopover` opened (WebKit leaves the focus outside a clicked menu, so a folded
Sheets ribbon group and its Number format menu both heard it; `dismissPopover › a window
Escape closes only the last popover opened (a folded group and its menu, WebKit)`, E2E
`Sheets phone: Escape closes the Number format menu and leaves its folded group open`). A listener that does more
than close (a press that also selects, or that only closes on some targets) stays its own.
Acceptance (`packages/ui/tests/press-outside.test.ts`):
`a press inside keeps it open and a press outside closes it`,
`a press in a nested popover rendered elsewhere keeps the parent open`,
`a press inside a shadow root in it keeps it open`,
`a press on a target an earlier handler removed still counts as inside`,
`a drag that starts inside and ends outside keeps it open`,
`a press in an iframe closes it through window blur`,
`a popover inside an iframe listens to the iframe's document`,
`a deferred one ignores the press that opened it`,
`mousedown and both listen to those events`,
`Escape closes it only with escape on, and stops there`,
`the teardown removes every listener`.

In an open `MenuSelect` list, ArrowDown and ArrowUp (which also open it from the
trigger, starting at the applied value), Home and End move focus through the entries;
Enter picks the focused one and focus returns to the trigger. The palettes mark the
current colour with `aria-selected` and the automatic entry with `aria-pressed`, not
only by colour. Acceptance (`apps/sheets/tests/shared-controls-a11y.test.ts`):
`arrow keys move through an open ribbon menu and Enter picks`,
`the palette marks the current choice for assistive technology, not only by colour`.

### Colour picker core

One colour model and one picker core serve every editor (owner decision, 2026-11-20).
`@gladoffice/ui/color` reads every CSS colour the editors meet: `#rgb`, `#rgba`, `#rrggbb`,
`#rrggbbaa`, `rgb()`/`rgba()` and `hsl()`/`hsla()` (commas or spaces, an optional `/ alpha`,
numbers or percentages; a channel percentage is of 255, an alpha percentage of 1) and the CSS
colour names, in any case. Channels come out 0-255 and alpha 0-1, clamped, not rounded; null
for anything else, `transparent` and `currentColor` included. `formatColor` writes `#rrggbb`,
or `#rrggbbaa` when translucent. The artboard's colour utilities and the SVG editor's picker,
SVG import, Lottie export and keyframe interpolation are adapters on it, each keeping its own
output form (the import's `rgba()` string, Lottie's 0-1 channels).

`HsvPicker` is the saturation and brightness square with hue and opacity bars. Each is a
`role="slider"` with its name, range and value (the square's value text comes from the
editor, the opacity's is a percentage) and the suite's focus ring. Arrows move one unit (1 %
of saturation, brightness or opacity, 1° of hue), Shift with an arrow and Page Up/Down ten,
Home and End go to the ends; a pointer drags. It keeps its own hue and saturation through
black, white and grey, and takes a colour back from outside only when it is not the one it
just produced. It emits channels rounded and the alpha it was given (in hundredths once the
opacity bar moved); a focus, or a press on a focused control, calls `onStart`, so a drag or
a keyboard session is one undo step. `HexField` is the hex field: valid input applies as it
is typed, other characters are dropped, and a half-typed value shows the colour again on
blur. Both carry no strings; sizes come from `--hsv-bar`, `--hsv-pointer` and
`--hsv-radius`. The editors keep their own shells: the artboard its tabs, document, theme and
default swatches, eyedropper, shades, gradients, patterns and textures; the SVG editor its
paint types, gradient stops and fields, swatch row and alpha readout. The Word-style palette
(`ColorPicker.svelte`) is the one palette of Sheets, Docs' shared controls and the 3D editor,
the Sheets chart editor's React panel included (it mounts the Svelte palette); its More Colors
shows `HsvPicker` without the opacity bar (no opacity label) and `HexField`, and
`ColorDropdown`'s well around it is every editor's plain colour field (shell.md, Colours are
the shared picker).

Acceptance (`packages/ui/tests/color.test.ts`, `packages/ui/tests/hsv-picker.test.ts`,
`apps/svg/src/io/colour-adapters.test.ts`):
`reads rgb() and rgba() with commas, spaces, a slash and percentages`,
`reads hsl() and hsla(), the hue in degrees`,
`refuses everything else, transparent and currentColor included`,
`names each control as a slider with its range and value`,
`the opacity bar steps in hundredths: arrows one, Shift and Page keys ten, Home and End the ends`,
`keeps its hue through black and grey`,
`a pointer press or a focus starts an edit; an unchanged colour emits nothing`,
`without an opacity label it has no opacity bar`,
`applies #rgb, #rgba, #rrggbb and #rrggbbaa as typed and drops other characters`,
`every CSS name, not only the basic ones`.
