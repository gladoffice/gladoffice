<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice re-shell: hand-over (2026-10-09)

Written for the next agent (Codex Astra at xhigh, or any other) taking over the "new shell,
same engines" rebuild. Read this file first, then `AGENTS.md`, then `docs/spec/README.md`.
The Chinese ledger in `TODO.md` mirrors the phase status for the owner.

## 1. Where things stand

- **Branch:** all work is on `next`. Nothing was ever pushed or deployed, and no remote
  exists yet (`https://github.com/gladoffice/gladoffice` is not created).
- **Old state:** tag `legacy-web-v0` is the React-era web shell before the rebuild.
  `main` is the frozen cloud snapshot; do not touch either.
- **Checks on `next`:** takeover baseline verified on 2026-10-09 (after phases 6a, 7 and 8a):
  - Chromium, Firefox and WebKit E2E each 80/80 (`e2e/web`, preview port 4174).
  - Unit tests: docs 3205, sheets 2992 (+220 Rust), artboard 253, gladoffice (CLI) 424, docs-core 7, all green.
  - Initial shell JS: 42.3 KiB Brotli. The budget is 150 KB.
  - Static output: 7,727 files and 450 MB. Cloudflare Pages allows 20,000 files and
    25 MiB per file, and no file comes near that.
  - All unit suites pass, including isolated reruns of two load-sensitive PPTX files.
    The root OOXML validator dependencies and the stale five-editor routing expectation
    were corrected. Lint excludes nested worktrees and anchors its TypeScript parser
    to this checkout, so another agent's checkout cannot contaminate its result.

### Phase status

| Phase | Scope                                                                             | Status                                           |
| ----- | --------------------------------------------------------------------------------- | ------------------------------------------------ |
| 0     | Specs, AGENTS.md, delete Electron, Genspark cloud and dead code                   | Done                                             |
| 1     | Svelte 5 shell: live language switch, command palette, in-page and island hosting | Done                                             |
| 2     | Code & Text (CodeMirror 6) replaces the Markdown and HTML editors                 | Done                                             |
| 3     | gladoffice-pdf replaces the PDF editor; browser PDF→DOCX/PPTX/XLSX; 21 languages      | Done, with test gaps (see 4.3)                   |
| 4     | Design (artboard) in the shell: templates on Home, gallery, `.oab`            | Done, with gaps (see 4.4)                        |
| 5     | Web & App design category                                                         | Not started                                      |
| 6a    | Framework-free Docs core moved to `packages/docs-core`                            | Done                                             |
| 6b    | Docs UI rewritten in Svelte                                                       | Not started                                      |
| 7     | Sheets chrome in Svelte around Univer                                             | Done (some floating panels still React, see 4.7) |
| 8a    | Per-run rich text in the artboard editor                                          | Done                                             |
| 8b+   | New Slides on the artboard canvas with PPTX import/export                         | Not started                                      |
| 9a    | `gladoffice` CLI and MCP server on plain Node                                        | Done                                             |
| 9b    | In-app BYOK agent panels                                                          | Not started                                      |
| 10    | Tauri desktop (nsis, dmg, deb), PWA, cross-platform CI                            | Partly done (see 4.10)                           |

## 2. Decisions you must keep (from the owner)

They are recorded in full in `docs/spec/README.md` → "Decided by the user". In short:

- **Engines.** GenOffice's format engines stay untouched (`docx-engine`, `pptx-*`,
  `xlsx-*`, `pdf2docx`, `html2docx`, `file-parse`, `font-metrics`, `zip-gate`), so
  upstream fixes can still be cherry-picked.
- **Editors.** The shell and every editor UI are Svelte 5 (runes). React remains only
  inside island editors until they are rewritten.
- **PDF** is gladoffice-pdf. **Design** and **Web & App** are artboard. **Slides** is a
  new editor on the artboard canvas; it replaces GenOffice Slides entirely (2026-10-10),
  which stays only as a temporary "compatibility mode" and is deleted once the new
  Slides covers it. **Code & Text** is CodeMirror 6. svg-editor is not merged.
- **Feature parity with Microsoft Office** (2026-10-10): keep every feature, list what
  is not built yet as to-do, and drop only what is impossible or truly pointless, with
  the reason. What may be trimmed is verification overhead (no per-feature behaviour
  test requirement, full three-engine and 21-language runs only at milestones), never
  features. See the feature-standard section of `TODO.md`.
- **File formats at Office and LibreOffice parity** (2026-10-10): see
  `docs/spec/architecture.md` → File formats and §4.11 below.
- **Theme:** two states; the first visit follows the system.
- **Language:** 21 UI languages, live switch with no reload, and the menu opens on
  hover or tap. Template text stays in English, French and Chinese.
- **No third-party requests.** Fonts and OCR data are self-hosted.
- **AI:** in-app BYOK agent panel per editor, plus CLI and MCP for outside agents.
- **Packaging:** web/PWA on Cloudflare Pages (gladoffice.org), plus Tauri desktop builds as
  nsis, dmg and deb. No AppImage, no rpm.
- **Process:** spec-driven, test-driven, KISS, delete dead code promptly. Commit
  freely, never push.
- **Translation model:** translations are written by a delegated model: on Codex use
  **Sol 6.1 at high effort**, on Claude Code use Sonnet 5.5 at high effort. Give it the
  English source, `docs/spec/i18n.md` and the placeholder rule, then check keys and
  placeholders mechanically.

## 3. Environment (this Linux machine)

- Repo: `../gladoffice`. Node 24.21 (`.nvmrc` still says 22,
  owner to decide). npm workspaces (not pnpm).
- **Build:** `npm run build:web`.
  - The heap defaults to 8 GiB (`apps/web/scripts/build.mjs`, `GLADOFFICE_BUILD_HEAP_MB`);
    the 2,930 design font files need it.
  - Then run `node tools/check-web-build.mjs`.
- **Generated, gitignored inputs.** A fresh worktree lacks two things:
  - The xlsx WASM: run `npm run build:wasm`, or copy `packages/xlsx-wasm/generated/`
    from the main checkout.
  - The test fixtures: run `npm run fixtures` and `npm run fixtures -w @gladoffice/sheets`.
- **OOXML validation:** `npm install` now provides the root validator's declared
  `@xmldom/xmldom` and `jszip` dependencies. On this machine, `xmllint` is extracted
  under `~/.local/share/gladoffice-sysdeps/root/usr/bin`; prepend that directory to `PATH`
  when running schema tests or `tools/ooxml-validate`.
- **E2E:** never use port 4173 (the owner's dev server).
  ```bash
  (cd apps/web && npx vite preview --config vite.config.ts --port 4174 --strictPort &)
  GLADOFFICE_TEST_URL=http://127.0.0.1:4174 npx playwright test -c e2e/web/playwright.config.ts \
    --project=chromium --timeout 60000 --max-failures 3
  ```
  - WebKit needs
    `LD_LIBRARY_PATH=~/.local/share/gladoffice-sysdeps/root/usr/lib/x86_64-linux-gnu`.
  - Stop servers by port (`ss -ltnp | grep ':4174 '`, then kill that pid), never with
    `pkill -f`.
- **Desktop:**
  - Rust 1.94 and the webkit2gtk-4.1 dev libraries are installed.
  - Build with `cd apps/desktop && npx tauri build --bundles deb`. The output goes to
    `apps/desktop/src-tauri/target/release/bundle/deb/` (about 45 MiB).
  - There is no virtual display, so the app has never been launched here.
- **Parallel agents:** use git worktrees and give each its own preview port (4175 and up).
  Worktrees live under `.claude/worktrees/` and are gitignored. `.claude/skills/` is
  tracked.
- **Flaky under load:**
  - Some CPU-heavy unit tests (sheets xlsx-notes, CLI mcp/mcp-http, artboard
    fonts/hosted) can fail when the machine is busy; rerun the file alone before calling
    it a failure.
  - The WebKit E2E "docs: unsaved edits survive a reload" fails intermittently.

## 4. Remaining work, phase by phase

Each item: what, where, how to verify. Spec first (update `docs/spec/*.md`), test first,
then code. Commit at each green step.

### 4.0 First steps after taking over

1. Done: install, all typechecks and unit suites, static checks, build/budget, and
   Chromium/Firefox/WebKit 80/80 each. The web unit suite now checks all six editors,
   including `.oab` routing (48 tests).
2. Still to do: rebuild the deb so the `%F` desktop-entry fix is inside the package (4.10).

### 4.3 PDF (`apps/pdf`, gladoffice-pdf island) — test gaps

- [x] E2E acceptance implemented (Chromium passes; full phase checks in progress):
  - `pdf edits existing text in place and saves`
  - `redaction removes content` (apply a redaction, save, reopen, assert the text is gone
    via the PDF text layer)
- [x] Restore the imported browser flows as 22 tests in `e2e/web/pdf-*.spec.ts`:
      text/selection, forms/flatten/scripts, passwords/signatures, CJK/cache failure,
      page layout, review, Bates/compare, measurement, batch, HTML/images/print, OCR,
      navigation, recent files, tabs and live language. Standalone file/language/tab
      controls now use the shell lifecycle. The original specs and two restored MIT
      fixtures come from `cb677b18:apps/pdf/tests/e2e`; embedded-font fixtures are reused.
      Saved text replacement uses PDF.js instead of the original Poppler subprocess,
      retaining its exact sentence assertion and keeping the tests portable.
- [x] The flattening regression exposed two bugs: the zero-size field default
      appearance omitted its font, and annotation rectangles used PDF array ordering
      in a native `FS_RECTF` buffer. Both are fixed in the PDF app, with three focused
      unit tests covering create/update/flatten and upright moved/resized stamps.
- [ ] Finish the phase verification with the expanded 102-test browser suites.
- [ ] Scanned pages in PDF→Office conversion stay images; wire tesseract (already
      bundled for OCR) into the conversion worker as an option.
- [x] Format the imported PDF sources in a separate commit (305 changed files).
      Prettier, all typechecks, lint and static checks pass. All 718 PDF unit tests
      pass, with the load-sensitive timestamp-signing file rerun alone (3/3).
- [ ] Noto CJK fonts are shipped twice (Docs and PDF). Point both at one copy.

### 4.4 Design (`packages/artboard`, island via `packages/artboard/src/island.ts`)

- [ ] **File menu.** Add the shared Svelte File menu (`packages/ui/src/FileMenu.svelte`)
      to the artboard top bar: Open, Save, Save As, then its exports. Use
      `context.request('save' | 'save-as' | 'open')`, which the island runtime forwards.
      Today only Ctrl/⌘S saves.
  - Test: `new document of each kind opens an editor with a File menu` must include
    design (`e2e/web/file-menu.spec.ts`).
- [ ] **Exports.** PNG, JPG, PDF, SVG and HTML still use direct browser downloads. Route
      them through the shell. Either add an `export` command to the protocol, or save via
      `platform.files.save` with the export bytes; `docs/spec/editors.md` Design says what is
      expected.
- [ ] **AI** (hidden until a provider is configured; see `docs/spec/ai.md` and 4.9):
  - "Describe a design": the provider returns schema-valid `.oab` JSON, validated with
    `packages/templates/scripts/validate-core.mjs` `validateDocument`.
  - "Restyle" and "Fill content" as agent ops.
  - Test with a mocked provider: `AI design generation produces a schema-valid document`.
- [ ] Spec items still missing:
  - Category filters on the Home template strip.
  - zh-TW template text falls back to English (templates exist only in EN/FR/ZH-Hans).
    Acceptable; document it.
  - Shortcut labels in the artboard use Ctrl only. Use `platformShortcuts` from
    `@gladoffice/i18n`.
- [x] CLI rich text: `setText` and `fillFields` use the artboard's `setPlainText` /
      `replaceText`; `design read` exposes `paragraphs`. The typed `setRichText` op
      synchronizes canonical runs and their plain-text mirror. The guide, MCP schema,
      README and bundled agent skill describe the same behavior. Six regression tests
      cover reading, both replacement paths, field filling and atomic validation.

### 4.5 Web & App design (done, Claude)

- Home card, website and app canvases, HTML zip export, "Generate semantic code" with a
  mocked provider in E2E. See `docs/spec/editors.md` → "Web & App design".

### 4.6b Docs UI in Svelte (not started; the biggest phase)

- **Core:** `packages/docs-core`. The Tiptap schema and extensions, DOCX convert/save,
  comments, revisions, fields, page setup and the AI op catalog. It has no React, which
  `tests/boundary.test.ts` and an ESLint rule enforce.
- **Today's UI:** React in `apps/docs/src/renderer`:
  - `App.tsx` is about 7.8k lines.
  - `components/Ribbon.tsx` is very large.
  - `i18n` already has 21 languages.
- **Plan** (do it as 6–10 commits, each green):
  1. **Spec.** Write a "Docs UI" subsection in `docs/spec/editors.md`: command registry,
     ribbon tabs, panels (navigation, comments, revisions, find/replace), dialogs,
     context menus, the status bar, and test names.
  2. **Host interface.** The core reaches the host through `window.desktop`
     (`shared/ipc.ts`). Replace that with an injected interface passed to the Svelte UI,
     so no global is needed.
  3. **Svelte shell.** Build a new Svelte app inside the island: `apps/docs/src/web-svelte/`,
     or rename later. It uses Tiptap core directly (no React bindings), and one command
     registry drives the ribbon, context menu, shortcuts and the shell's Ctrl+K palette.
  4. **Port in order.** Editing surface and page layout → ribbon Home → Insert → Layout →
     References → Review (comments and revisions) → View → dialogs → context menus →
     find/replace → print/export.
  5. **Delete as you go.** Delete the React UI once the parity suite passes. `image-drop.ts`
     and `paste-actions.ts` still depend on the React ribbon; port them.
- **Parity bar:**
  - Every `e2e/web` docs case: corpus byte-identical round trips, an edit rewriting only
    `document.xml`, recovery, context menu, File menu, AI hidden, live language.
  - All `apps/docs` unit tests that are not React-specific.
  - The 21-language strings come from `@gladoffice/docs-core` string tables; reuse them.

### 4.7 Sheets chrome in Svelte (done; follow-ups)

- **Merged** (branch `phase7-sheets-chrome`). The Svelte chrome is in `apps/sheets/src/chrome/`.
  - `commands.ts` is the single command registry for the ribbon, menus and shortcuts.
  - `App.tsx` stays the React controller and publishes a snapshot to Svelte stores.
- **Still React** (port later, ideally after the Svelte colour picker and dropdown move
  to `packages/ui` for Docs 6b to share):
  - AI panel and selection prompt (phase 9b).
  - Find & Replace (it registers with Univer's own services).
  - Watch window; slicer and timeline panels with their field pickers.
  - Chart format pane and Select Data.
  - Grid overlays.
- `AiChatPanel` imports the AI mark from `apps/docs` (a cross-app import; remove it in 9b).
- The Traditional Chinese for "Number format" (key in `apps/sheets/src/chrome`) was flagged by its translator as
  unchecked.

### 4.8b+ New Slides (Claude; replaces GenOffice Slides)

- **Done:** every P1 row of `docs/spec/parity/slides-replacement.md` and most P2 rows
  (2026-10-10): saving onto the original pptx (untouched parts byte-identical), editable
  tables and charts, video and audio, layouts and placeholders, the Slide Sorter, slide
  copy and paste across windows, print and Ctrl/⌘+P, Format Background, paragraph
  controls, emphasis and exit effects with Add Animation, slide show tools (pen, laser,
  black screen) and presenter view, PowerPoint-order context menus, SmartArt and OLE
  through their stored drawings, and chartex charts drawn as pictures. Specs:
  `docs/spec/editors.md` (one section each), `docs/spec/pptx-mapping.md`. The corpus
  sweep (`CORPUS_DIRS`, 23 decks, 776 slides) imports and saves with no error, and since
  2026-10-10 no deck needs compatibility mode (general combo charts, vertical text,
  columns, motion paths and unmodelled presets as their nearest effect).
- **To do:** the parity file (139 rows: 64 done, 21 partial, 54 todo; P1 0, P2 4, P3
  71; nothing dropped). P2 left: Slide Master view (150), master inheritance (243), the
  last context-menu items (229); Export as PDF stays pictures until a text-capable PDF
  writer shared with Sheets lands (36, reason in the spec). Then P3. When the corpus
  sweep sends no deck to compatibility mode and the owner agrees, delete `apps/slides`.

### 4.9b In-app AI agent panels (not started)

- **Spec:** `docs/spec/ai.md`. The pieces:
  - `packages/agent-core` (ReAct loop);
  - `packages/ai-web` (BYOK settings and transport; keys are memory-only unless
    "remember" is ticked);
  - op catalogs: docs → `@gladoffice/docs-core/ai/*`, sheets → `xlsx-gateway` workbook DSL,
    slides → `pptx-ops`/`pipelines`, design → `packages/cli/src/formats/design.ts` ops
    (move them into `packages/artboard` so the CLI and the editor share one
    implementation), text → `packages/cli/src/formats/text.ts`.
- **Plan:**
  1. Add `EditorHandle.agent: AgentSurface` (the interface is in `docs/spec/ai.md`). For
     islands, pass it over the message channel; for in-page editors, call it directly.
  2. One Svelte agent panel in the shell, docked beside the active editor, drives any
     editor's `AgentSurface`. Delete the GenOffice per-app React AI panels
     (`apps/docs|sheets|slides/src/renderer/ai/AiPanel.tsx` and friends) once each editor
     exposes its surface.
  3. Remove the Genspark leftovers in `packages/ai-provider`: `search-settings.ts`,
     `legacyCloud` media entries, `LEGACY_CLOUD_LLM_BASE_URLS`, and `media-protocols.ts`
     if unused.
- **Acceptance** (mocked provider):
  - `agent run applies catalog ops as one undo group`
  - `no request leaves the page without a configured provider`
  - `the MCP server lists the same tools as the in-app catalog`
- **Manual release check:** real CORS against Anthropic, OpenAI and Gemini needs paid
  keys; that is the owner's job.

### 4.10 Desktop, PWA, CI

- **Done:**
  - `apps/desktop` (Tauri 2). Native file read/write goes through path-backed handles in
    `packages/platform/src/tauri.ts`, with saves made atomic in Rust. Files the OS opens
    are passed to the app. The Linux deb builds.
  - The PWA manifest with `file_handlers`.
  - `.github/workflows/cross-platform.yml`: macOS/Windows browser tests, and desktop
    bundles on all three systems.
- **To do:**
  - [ ] Rebuild the deb, then `dpkg-deb -x` it and check that `Exec=gladoffice %F` is in the
        `.desktop` file.
  - [ ] Owner: install the deb, double-click a .docx, edit, save, and confirm it saved in
        place.
  - [ ] CI has never run (no remote). After the owner creates the repo, fix whatever
        fails on macOS and Windows.
  - [ ] Code signing and notarisation (macOS, Windows) are not configured; the owner
        decides.
  - [ ] Lighthouse desktop on `/` should still score 95 or more for performance (last
        measured before the Svelte shell).

### 4.11 File formats (Claude; Docs entry points with Codex after 6b)

Tiered plan (owner decision 2026-10-10; spec: `docs/spec/architecture.md` → File
formats):

1. **Same engine, same family** (cheap): docm/dotx/dotm, pptm/ppsx/potx, xlsm/xltx,
   plus txt/md/html for Docs and csv/tsv for Sheets.
2. **Light per-format converters** where they are good enough: xls, xlsb and ods
   through the calamine converter already in the Sheets WASM engine (values, formulas,
   date formats; done 2026-10-10 together with xlsm, csv and tsv); rtf through rtf.js
   into `html2docx`.
3. **LibreOffice built for WebAssembly** for doc, ppt and high-fidelity odt, odp, ods
   (and xls, ods with styles), served from our origin and downloaded only when such a
   file is opened. Measured (npm `@matbee/libreoffice-converter` 2.7.2, all modules):
   `soffice.wasm` 140.6 MB raw / 37.4 MB brotli, `soffice.data` 95.1 MB / 17.4 MB, about
   55 MB brotli in total. A single filter cannot be split out (filters write into the
   whole application core), but a build per application (`--with-wasm-module=writer`,
   and Impress, Calc) with a trimmed `soffice.data` (fonts, templates, gallery,
   dictionaries) should be far smaller.
   **Writer-only spike (2026-10-10, `tools/lo-wasm/`, Emscripten 4.0.10,
   `--disable-gui --with-wasm-module=writer`, core 6dd1d8df2):** builds in 76 minutes on
   this box. `soffice.wasm` 122 MB raw / 27.2 MB brotli (stripping changes nothing; it
   carries no debug info, and `wasm-opt -Oz` gains only 0.2 MB). `soffice.data` 77 MB / 14.8 MB as built, but 50 MB of it is
   fonts (we serve our own) and the icon theme and gallery are unused: trimmed
   (`tools/lo-wasm/trim-data.mjs`) it is 23 MB raw / **1.1 MB** brotli. So Writer costs
   about **28 MB brotli**, downloaded once, only when such a file is opened. Removing the
   UI descriptions (`soffice.cfg`) as well breaks loading. The build uses pthreads, so
   the page that runs it needs cross-origin isolation (COOP/COEP); in our app that means
   a dedicated converter page or worker origin with those headers.
   **Measured in Chromium** (`tools/lo-wasm/harness`, served locally, a fresh page per
   file): start plus conversion 1.3 s (trimmed data) to 2.5 s (full data); loading a
   document 0.25–1.7 s, saving 0.05–0.6 s. **Fidelity:** 33 files (the 26 Docs
   pagination fixtures and 7 real documents from the owner's disk, up to 830 paragraphs,
   17 tables and 31 drawings) went docx → doc → docx: every file converted, every
   paragraph count, table count and picture came back, and the text matched exactly in
   30 files and at 97.6–99.97 % in the other three. sample.doc, .odt and .rtf → docx
   kept all 17 paragraphs and the table; doc → odt works too. With the trimmed data the
   output was identical.
   **Shrinking the wasm (2026-10-10):** of its 127 MB, 72.5 MB is code and 54 MB data,
   31.6 MB of that ICU's data (9.4 MB brotli). Removing ICU's display names (zone,
   unit, language, currency, region) and most collations with `icupkg` (the trimmed
   `.dat` rebuilt into `libicudata.a`, then a relink) takes the wasm to 24.3 MB brotli,
   about **25.4 MB** with the trimmed data file; the 33 documents convert exactly as
   before. Next: ICU's character-set tables (4.9 MB raw, LibreOffice has its own),
   dropping the JS↔UNO bindings (`unoembind`) for the LibreOfficeKit C API, and lazy
   loading with `wasm-split` (limited with threads, to try). Dropping ICU's
   character-set tables too (LibreOffice converts encodings itself) gives 23.3 MB brotli,
   **about 24.4 MB** with the data file, and the 35 conversions stay identical.
   **Impress and Calc (2026-10-10):** built the same way (67 min each), both about the
   Writer size before trimming (shared core). Impress: four decks (5–33 slides, up to 65
   pictures) went pptx → ppt → pptx and pptx → odp → pptx: slide, picture and table counts
   all kept, text 95.6–100 % alike (runs re-split). Calc: xls and ods → xlsx, xlsx → xls
   and ods → xlsx: every cell value identical, formulas kept (LibreOffice writes shared
   formulas out in full), about 1.6 s from cold. Still to do: the same ICU trim for both,
   and the converter in the app (a lazy worker per module, our fonts mounted into its file
   system; COOP/COEP for the page that runs it).
4. **Exports:** PDF for every editor (text stays text), print for Sheets, images for
   Slides. **Later:** bento (`.bento.html`).

GenOffice itself only opened xls/csv/tsv (desktop Sheets, through calamine); it never
opened doc, ppt, ODF or rtf.

### 4.13 LibreOffice hosting and cross-origin isolation (decided 2026-10-10)

- **Hosting:** the LibreOffice modules are served from Cloudflare Pages as chunks under
  its 25 MiB per-file limit (`soffice.wasm` is about 110 MB raw per module), named by
  content hash, fetched and reassembled in the browser, then compiled. One static
  deploy, no Worker or R2. Cost: no streaming compilation, so a slower first start and
  about twice the memory while it compiles; only files in legacy formats load it. If
  the start proves too slow, move the modules to R2 behind a same-origin route.
- **Cross-origin isolation:** the whole site is served with
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`, because the threaded build needs
  `SharedArrayBuffer` and an isolated page (a frame or a popup cannot get it on its
  own). The site loads nothing from other origins, and AI providers are called with
  CORS, which COEP does not block. Removing the two headers undoes it.
- **Deploying the converter:** the modules are not built in CI (each takes about 75
  minutes and 4 GB). On a build machine: `tools/lo-wasm/build-writer.sh`, then
  `build-module.sh impress|calc`, `trim-icu.sh core|impress|calc`, `trim-data.mjs` and
  `package.mjs` (`tools/lo-wasm/README.md`). Keep the packaged `convert/` folder (about
  330 MB, content-hashed) as a release asset beside the repository, not in git, and
  point `GLADOFFICE_CONVERT_DIR` at it for the deploy build; a deploy without it ships no
  converter, and legacy files say so. Rebuild only for a new LibreOffice or a new patch.
- **Source offer (MPL-2.0):** each module folder carries LibreOffice's licence files,
  `SOURCE.txt` (the LibreOffice commit built) and `patches/`. The About and notices pages
  should also link the LibreOffice source when the converter ships (owner: confirm the
  wording at publish time).

### 4.12 Native speed on the desktop (decided 2026-10-10: WebAssembly; desktop on hold)

The owner's first and full goal is the web app: a static, serverless, account-free,
free office suite (documents, sheets, slides, PDF, text and code) that works straight
from the browser. The desktop app is not planned for now.

The desktop app (Tauri) runs the same `dist` in the system webview: its Rust is 185 lines
(window, dialogs, single instance, file associations), and every engine is the same
WebAssembly as on the web. Measured 2026-10-10 (machine under load, best of several
runs): IronCalc built natively finished a 1,500-row workbook (values, arithmetic,
IF/MOD, running SUM, VLOOKUP; three recalculations) in 3.8 s, the same code as
WebAssembly in V8 in 5.6 s, so WebAssembly takes about 1.3–1.5 times as long as native
code on pure computation. Editing feels the same (small recalculations take
milliseconds); full recalculations of very large sheets and the 4 GB wasm32 memory limit
are where native code would show. Linux's WebKitGTK webview is slower than Chrome for JS
and drawing (Windows uses WebView2, macOS WKWebView).

Decision: when the desktop app resumes, it keeps the WebAssembly engines (one build, one
behaviour, one test run). The one exception worth making then: convert legacy formats
through a locally installed LibreOffice when there is one, falling back to the
WebAssembly converter. Native IronCalc and native PDFium only if users hit the limits.

### 4.x Cross-cutting clean-up

- [ ] **Stale docs.** `SECURITY.md` describes Electron. Root `THIRD-PARTY-NOTICES.txt` is
      the Electron-era list; the web build generates its own, so delete the root file or
      regenerate it. The 19 `docs/i18n/README.*.md` files mention removed tools; translate
      the fix with the delegated model.
- [ ] **Unreachable code.** `packages/project-store` is types only, `agent-core`'s
      `electron-transport.ts` is renderer-side, and `window.desktop*` bridges in
      `apps/*/src/shared` are unreachable on the web. Each goes away as its editor is
      rewritten (6b, 7, 8).
- [x] **CLI.** `sheet apply` refreshes stored formula values across the resulting
      workbook, including dependents on untouched sheets and final coordinates after
      row shifts / sheet renames. Unsupported formulas lose stale caches and keep the
      warning policy. Four tests inspect saved XML values directly. No engine edits:
      empty structural journals let the gateway load sheets needing only cache updates.
      The CLI suite passes 434/434, its typecheck and standalone build pass, and the
      bundled guide exposes `setRichText`.
- [ ] **CLI templates.** The npm package `gladoffice` excludes the 80 MB template library,
      so `design create --template <id>` works only inside the repo. Decide whether to
      publish templates separately; the owner decides on npm publishing anyway.
- [ ] **Unused dependencies:** `fast-xml-parser`, `@univerjs/data-validation` (sheets),
      root `pngjs`. Run `knip`.
- [ ] **Translation review.** All translations are model-written with no native-speaker
      review. List this in the release notes.

## 5. Verification recipe before any merge into `next`

```bash
npm install
npm run typecheck:all          # needs generated WASM: npm run build:wasm
npm run test:all               # long; rerun a timed-out file alone
npm run lint && node tools/check-english-comments.mjs && npm run check:theme-colors && npm run licenses
npm run build:web && node tools/check-web-build.mjs
# E2E: Chromium full, then Firefox and WebKit (see section 3)
```

- **Commits:** coherent commits with a body that states what was verified, with numbers.
- **Never:** `git push`, deployment, weakening a test to make it pass, or bypassing the
  translation rule.
- **TODO.md:** update the ledger at every merge, so the owner can follow along.
