<!-- SPDX-License-Identifier: Apache-2.0 -->

# Quality

## Tests

| Level           | Tool                                  | Where                        | Runs                           |
| --------------- | ------------------------------------- | ---------------------------- | ------------------------------ |
| Unit            | Vitest                                | each package's `tests/`      | `bun run test:all`             |
| Engine fidelity | Vitest and fixtures                   | engine packages, `fixtures/` | `bun run test:all`             |
| Browser E2E     | Playwright: Chromium, Firefox, WebKit | `e2e/web/`                   | against a preview on port 4174 |
| Build checks    | Node scripts                          | `tools/check-*.mjs`          | after every web build          |

- **Test-driven.** A behaviour change starts with a failing test named after the spec's
  acceptance line.
- **Shared-package gates.** Root test and typecheck commands include extracted
  shared packages, including `@gladoffice/markdown-docx`; moving code out of an app
  must not remove its checks from the workspace validation path.
- **Fresh-checkout templates.** Template tests generate translation shards before Vite
  transforms their imports, using the same plugin as the web build and dev server.
  Acceptance: `a template opens in the reader’s language from the bundled shards`
  passes without an existing `packages/templates/generated/translations` directory.
- **No weakened tests.** A test that has to change gets a reason in the commit message.
- **First-open downloads.** Slow-connection browser tests enable network throttling
  before navigating to Home, so speculative prefetches cannot fill the browser cache
  at unrestricted speed. Acceptance: `a slow first open shows a download bar that
advances and is gone at mount` (`e2e/web/editor-download.spec.ts`).
- **Clipboard round trips.** Tests use the real clipboard API with supported browser
  permissions; Firefox uses its native async-clipboard testing preference. Clipboard
  methods are never replaced with mocks.
  Acceptance: `a citation in a Docs answer selects the cited paragraph; Copy reply
copies it`, `Docs phone Paste Special applies real clipboard text and undoes it`.
- **Privacy without hosting policy.** Browser privacy tests remove the host document's
  CSP response header and block service workers, so the production preview tests the
  editors' own handling of external content. A control image must reach the local
  external-origin server before paste and document-import checks assert zero requests
  and connections. Acceptance includes `pasting HTML into a document requests nothing
from another origin`, `an opened workbook requests nothing from another origin`, and
  `the HTML preview requests nothing from another origin`.
- **Corpus acceptance.** Word, workbook and PDF corpus runs write their optional report
  before asserting that there are no crashes, timeouts or unedited/edited round-trip
  differences. A failing run names the affected files even without `CORPUS_REPORT`.
  Password-protected PDFs remain a separately counted skip. Regression tests invoke
  the actual corpus suites with real input files and check their process results:
  `docx corpus fails unreadable files after writing the failure report`,
  `workbook corpus fails unreadable files after writing the failure report`,
  `pdf corpus fails unreadable files after writing the failure report`,
  `docx corpus accepts a preserved file and edit`,
  `workbook corpus accepts a preserved file and edit`, and
  `pdf corpus accepts a preserved file and edit`.
- **Worktree isolation.** `lint ignores nested worktrees and still checks authored source`:
  root lint excludes `.claude/worktrees/` and resolves TypeScript configuration from
  its own checkout. Parallel checkouts must not change the result of `bun run lint`.
- **Validator dependencies.** A root `bun install` supplies the JavaScript dependencies
  of `tools/ooxml-validate`; they must not rely on an undeclared transitive dependency.
  The existing `ooxml-schema` and `schema-safe-patches` suites exercise this gate.
- **Dependency security updates.** Toolchain overrides preserve their callers' APIs.
  Acceptance: `lint globs preserve excessive nesting as literal text`,
  `lint globs expand long comma lists without exhausting the stack`,
  `lint globs stop rewriting excessive closing braces`,
  `lint globs still select TypeScript and Svelte source files`,
  `CSS source maps reject excessive indexed offsets before processing mappings`, and
  `PostCSS preserves original source locations when rewriting CSS`.
  KaTeX is shared by the Markdown preview, Tiptap and Mermaid; dependency updates
  preserve local fonts, diagrams and editable Word equations. Acceptance:
  `math rendering ignores inherited trust settings`,
  `markdown formulas render with self-hosted fonts`,
  `mermaid diagrams render as images; a broken one shows its error`, and
  `a Markdown file exports as a Word document with editable equations`.
- **Parity suite.** The `e2e/web` cases present at tag `legacy-web-v0` are the parity
  suite. They keep passing, with only selector changes, through every phase.
- **Timing under load.** A performance budget in a unit test measures the test process's
  CPU time (`process.cpuUsage()`; Vitest's forks pool runs one file per process), not wall
  time, which other processes stretch. A test waits for every lazy chunk it starts (a
  chart renderer, a dialog body) before it ends, so no load outlives its file's
  environment, and a long sweep is split into one test per step so each step has the
  whole time limit.

## Malformed files

What protects the app when it opens a broken or hostile file (inventory of 2026-10-25).
The shell (`apps/web/src/file-kind.ts`, `editor-runtime.ts`) has no size cap of its own;
an editor's mount error or `onOpenFailed` becomes the tab's failure screen. Docs, Sheets,
PDF, Design and Slides run in same-origin `editor.html` iframes, Code & Text and Music in
the shell page, so a parse on any of their page threads freezes the whole window.

| Kind                                    | Parser (where it runs)                                                                                                                           | Protections                                                                                                                                                                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| docx, docm, dotx                        | `parseDocx` (`@gladoffice/docx-engine`) in a Web Worker (`apps/docs/src/renderer/parse-off-thread.ts`); format check and macro probe on the page | zip-gate's metered inflate (10,000 parts, 512 MiB a part, 1.5 GiB in all); fast-xml-parser's 100-tag nesting cap (100,000 for tables, which model 8 levels); no DTD entities; a crashed worker fails the open with no inline retry; no timeout |
| xlsx, xlsm, xltx                        | the Rust engine (`packages/xlsx-wasm`) in a dedicated worker                                                                                     | 128 MiB input, 64 MiB an entry, 256 MiB expanded, 10,000 entries, actual inflated lengths checked; a 180 s timeout kills the worker; streaming mode past 250,000 cells                                                                         |
| csv, tsv                                | `decodeCsvBuffer` on the page, then the engine's `open_csv` in the worker                                                                        | row and column caps in the engine (`MAX_CSV_ROWS`, `MAX_CSV_COLUMNS`); no size cap before decoding                                                                                                                                             |
| xls, ods, xlsb, doc, odt, rtf, ppt, odp | LibreOffice WASM in a hidden frame (`packages/office-convert`), calamine for xlsb                                                                | a "stopped responding" quiet timeout                                                                                                                                                                                                           |
| pptx, pptm, ppsx, potx                  | `importPptx` (`@gladoffice/pptx-artboard`, over `pptx-engine`) on the Slides page thread                                                         | zip-gate as for docx; groups nest at most 64 deep with a shared descendant budget; no timeout                                                                                                                                                  |
| pdf                                     | PDFium WASM (`apps/pdf/src/engine/pdfium`) on the PDF page thread                                                                                | password and security errors have their own dialogs, others an error dialog; render size capped per page (`MAX_RASTER_PIXELS`); a 200 MiB warning only; no worker, no timeout                                                                  |
| md, html (Docs)                         | `importMarkdownFile` / `importHtml` (Tiptap, marked) on the Docs page thread                                                                     | raw HTML in Markdown refused; HTML parsed detached (no scripts, no requests); no size cap, no timeout                                                                                                                                          |
| md, txt, code (Code & Text)             | `decodeText`, CodeMirror, `marked` + DOMPurify preview on the shell page                                                                         | non-text refused; the preview is a sandboxed frame with a CSP; no size cap                                                                                                                                                                     |
| .glad                                   | `parseGladOfficeFile` (`packages/artboard`) on the Design/Slides page thread                                                                     | hand-written schema check, unknown fields dropped; groups nest at most 64 deep                                                                                                                                                                 |
| .gladmusic, MusicXML, .mxl, MIDI, ABC   | `@gladoffice/music-core` on the shell page                                                                                                       | zod schema and reference checks; MusicXML refuses DTDs and entities, nests at most 100 tags; .mxl through zip-gate; MIDI at most 64 tracks, 4,096 bars and 200,000 notes                                                                       |

The CLI and MCP server use the same engines behind their own zip directory check
(`packages/cli/src/limits.ts`) and upload caps.

**Fuzz smoke run.** `node tools/fuzz-smoke.mjs` mutates small fixtures from the repository
(byte flips, truncation, an empty file, a zeroed block, a garbage tail; for zips a
corrupt entry, forged huge and tiny declared sizes, a broken central directory, 12,000
parts, XML nested 1,000 and 100,000 deep, billion-laughs entities, an honest 400 MB part
and the same part declaring 4 KB; for PDF page-tree loops, a huge `/Count`, nested
arrays and dictionaries, a 400 MB Flate stream, a giant page, an XObject cycle; deep
Markdown, HTML and JSON; very wide, tall and quoted CSV; MIDI with forged headers and
2,000,000 notes). It bundles `tools/fuzz-smoke/open.mjs`, which opens a file with the
web app's parser for its kind (jsdom stands in for the DOM), and runs every case in its
own Node process with a 30 s limit and a 2 GiB RSS limit (RSS is read on Linux only;
elsewhere V8's heap limit applies), four at a time. An Error from the opener is the
expected refusal; a hang, a memory blow-up, a crash, an exception outside the open call
or a thrown non-Error is a finding, a stack overflow or a case over 5 s a warning. About
330 cases take two minutes on 20 cores. Options: `--kinds docx,pdf`, `--random N`
(byte-flip cases per seed, default 6), `--seed`, `--jobs`, `--timeout` (seconds),
`--rss` (MiB), `--report out.json`, `--keep` (keeps the cases under
`node_modules/.cache/gladoffice-fuzz-smoke/`). It is a smoke run for a release, not a CI
gate; the structure-aware campaign is a Beta item.

Fixed after the first run (2026-10-25): docx tables nested 10,000 levels deep took 25 s
(fast-xml-parser built a path string per tag; `jPath: false`), acceptance
`a 20,000-level table opens in well under the time limit`; a .glad file with groups
nested 100,000 deep overflowed the stack; an 8 MB MIDI file with 2,000,000 notes took
over 2 GB. Open findings are in `TODO.md`: Markdown emphasis runs are quadratic in
`marked` (60 KB took 34 s on the page thread), deeply nested lists and 600 KB of
unclosed HTML paragraphs take seconds to tens of seconds and gigabytes, and an honest
400 MB XML part (400 KB zipped) passes zip-gate and exhausts memory or time: in a docx
(the parse worker), a pptx and a .mxl (both on a page thread). Deep HTML only hangs in
jsdom, whose parser has no nesting cap; browsers cap the tree the HTML parser builds.

## CI (`.github/workflows`)

- Linux: unit tests, typecheck, lint, licence and theme checks, the build, and E2E on
  all three engines.
- macOS and Windows: the build, unit tests, and E2E on Chromium plus the platform's own
  engine (WebKit on macOS). The Tauri bundle is built on each OS in phase 10.
- **Status:** these jobs exist but have never run, because the GitHub remote does not
  exist yet. Locally only Linux is tested.

## Budgets

- Initial shell JavaScript: at most 150 KB Brotli. It was 65.6 KiB on 2026-10-15. Record the
  new baseline in `TODO.md` whenever it moves by more than 5 KB.
- No editor, engine, WASM or font request before first contentful paint.
- Sheets first open: the JavaScript and CSS that opening a workbook downloads (the static
  import closure of the Sheets island, `gladoffice-build.json` → `firstOpen.sheets`, without
  the xlsx engine WASM) is at most 1,664 KiB Brotli. On 2026-10-15 the function catalogue
  and AI split reduced it from 1,708.0 to 1,624.0 KiB (84.0 KiB saved); before the
  original 2026-10-12 split it was 2,311 KiB. Chunks reached through `import()` do not
  count; the shell still prefetches them (`editors.sheets`, the same list as
  `editor-preload.json`). Checked by
  `tools/check-web-build.mjs`; acceptance:
  `Sheets first open stays within its Brotli budget`.
- Template catalogue and search data are budgeted **per category** (owner, 2026-10-21), the
  way the browser loads them: a category gallery fetches `catalog/<category>.json` (and the
  reader's names file, `catalog/<category>.<lang>.json`), a search in it adds
  `search/<category>.json` and the lexicon shards the query needs, and each file is
  compressed, cached and reused on its own. The ceilings, Brotli quality 11, each file
  alone (`CATALOGUE_BUDGETS` in `packages/templates/scripts/catalog-files.mjs`): a category
  catalogue or names file below 500 KiB (512,000 bytes), a category search file below
  1,024 KiB, a per-language shard (`search/lexicon.<lang>.json`, `search/looks.<lang>.json`) below
  128 KiB, and the global summary with the Home shelf candidates below 250 KiB together.
  The category ceilings are sized for the planned 2,000 presentations, the largest
  category: about 110 bytes of catalogue and 450 bytes of search data each (owner,
  2026-10-17: the 100 and 512 KiB first set on 2026-10-15 did not allow for the planned
  counts; with 1,108 templates Presentation reached 120 KiB of catalogue and 555 KiB of
  search data, half of it the category's lexicon). Never raise them to fit growth: a
  category that outgrows one is split or its data trimmed. One exception, by the owner
  (2026-10-24): the catalogue ceiling went from 256 KiB to 500 KiB when Dot's package B
  brought Presentation to 2,267 templates and 279 KiB, instead of splitting the file. A
  category catalogue loads only when its gallery opens, the extra ~23 KB cost nothing
  measurable, and the growth expected (about 1,120 more of Dot's templates and about 308
  Codex templates) reaches about 360–380 KB, which 500 KiB leaves room for. There is no
  ceiling over all categories: the earlier 700 KiB for catalogue data and 1,800 KiB for search data were
  dropped on 2026-10-21, when 7,214 templates had brought the search data, measured as
  one merged file the browser never downloads, to 1,799.5 KiB. The global summary holds
  only id, category and available text translations, with a separate small set of Home
  shelf candidates. `tools/check-web-build.mjs` fails a build with a category file over
  its ceiling, prints each category's sizes (Brotli and gzip) and the totals of All, and
  rejects category data bundled as JavaScript and missing category files in either mode.
  Acceptance: `category files cover every template without duplicate metadata`,
  `catalogue payloads stay within their Brotli budgets` (unit), `each category's template
data stays within its Brotli budget` (`tools/tests/check-web-build.test.mjs`).
- **All templates** is the sum of its categories and has no budget of its own: browsing it
  fetches the 31 category catalogues, and a search in it the 31 category search files,
  in parallel, only when the reader chooses All or searches from Home (never on Home's
  load or when the search box takes focus); a category file already fetched for a
  category view is reused, and the template service worker keeps each one for offline
  use. With 7,214 templates (2026-10-21) browsing All fetches 935.8 KiB Brotli
  (1,209.7 KiB gzip) of catalogue, and its first search 2,104.7 KiB Brotli (2,835.3 KiB
  gzip) of search data plus the lexicon shards of the query (69–101 KiB each; none for
  an English word under the English interface, 352.9 KiB for a Chinese one): 3.0 to
  3.3 MiB together. The largest category, Presentation (1,686 templates), is 192.3 KiB
  of catalogue and 467.1 KiB of search data, Whiteboard (54) 8.3 and 19.8 KiB. On the local
  preview (Chromium, no throttling, nothing cached) a first search in All shows results
  1.7 s after Enter for an English word and 2.8 s for a Chinese one, indexing included. Search
  data costs about 300 bytes Brotli per template. Acceptance: `Home search finds posters
across categories`, which checks that an All search fetches each category's own files and
  no combined file (`e2e/web/catalog-split.spec.ts`).
- Search data never repeats what the catalogue already holds: a translated tag equal to
  one of the template's own tags (ignoring case) is left out, since search puts both in
  the same field (2026-10-21: 12,071 tags, 1,831.1 KiB → 1,799.5 KiB of merged search
  data). With the per-category budget they would fit again (+36 KiB over all categories,
  Presentation 467 → 472 KiB) but stay out on their own merits: they change no result
  set, only add a second count of the same word to templates whose French or Chinese tag
  happens to be spelled like the English one, which reordered 29 of 68 recorded queries.
  Acceptance: `search data does not repeat a template's own tags`.
- History: with 4,079 templates (2026-10-15), the previous global catalogue was 404.8 KiB;
  search extras were 884.5 KiB and the lexicon 364.8 KiB. The summary and Home shelf
  candidates then totalled 77.8 KiB. With 5,718 templates (2026-10-19) the summary is
  72.1 KiB; the shelf candidates went from 39.7 KiB (each language's single pick, with
  full metadata) to 56.2 KiB for the daily rotation's pools of 10 per category and
  language (shell.md, Home › Templates › Home strip), 128.3 KiB together, after keeping
  only what a card reads and names only in the languages whose pools hold the template
  (with every field and name the same pools would be 215.5 KiB). Opening Poster then
  added 22.2 KiB of metadata; searching that category added 273.0 KiB, including its
  lexicon. Since 2026-10-19 the categories share the
  lexicon instead of each carrying the concepts it uses (the 31 copies had summed to
  5,400 KiB for a 364.7 KiB union), and it comes in one shard per language,
  `search/lexicon.<lang>.json`, each below 128 KiB: after the lexicon grew to 4,791 tag
  concepts and the 1,108 styles (2026-10-19, Sol 6.1), one file would have been
  1,429 KiB. A search loads the shard of the UI language (none for English, whose
  concepts are the keys), those of the writing systems a query uses (Han and kana: the
  Chinese, Japanese and Korean shards), and, when a Latin word matches nothing, the
  Latin-script ones. Concepts no template can match are left out. With 5,718 templates
  the 26 shards were 55–84 KiB (1,788.5 KiB together), the category search files 1,520.5
  KiB together, Poster's 51.0 KiB and Presentation's 291.7 KiB. Acceptance: `loads the
shards of the query's writing system`.
- Stylepick picker (stylepick.md §7.1, editors.md › Style picker, Design panel): the picker
  entry is code only, its chunk at most 20 KB gzip; per language its data files, served
  beside the template files (`stylepick/<hash>/picker/`), are at most 80 KB gzip for
  `browse-<lang>.json` and 120 KB for `search-<lang>.json` (gzip level 9).
  `tools/check-web-build.mjs` fails a build over any of them, or without the English browse
  file. Neither stylepick nor the picker dialog (`packages/artboard/src/stylepicker/StylePicker.svelte`
  and the modules only it uses: its cards, search, filters, virtual grid and lists) may be
  in the initial JavaScript or in the chunk that holds the template catalogue index.
  Acceptance: `picker chunks stay within their gzip budgets`, `stylepick and the picker
dialog stay out of the shell and the catalogue index`.
- Stylepick prompts (stylepick.md §8.1): the code-only prompt entry loads on the first
  copy or AI tool call through `apps/web/src/stylepick-prompt.ts`, at most **20 KB gzip**.
  Its bucket hash helper is shared outside the engine so prompting does not split or
  load engine code. It stays out of the initial JavaScript and the template catalogue index, covered by
  the same stylepick checks. Acceptance: `prompt chunks stay within their gzip budget`.
- Picture library (editors.md › Library pictures; packages/templates/IMAGES.md §12): the
  browser index is static files beside the template files (`library/index.json` and one shard
  per style group), each at most **48 KB gzip** (level 9), loaded only when Replace picture is
  opened (its Suggested list). The module that loads and ranks them (`packages/templates/src/picture-library.ts`)
  is a chunk of its own: never in the initial JavaScript or the chunk with the template
  catalogue index. `tools/check-web-build.mjs` fails a build over any of these, or without
  `library/index.json`. Acceptance: `picture index shards stay within their gzip budget`,
  `the picture library stays out of the shell and the catalogue index`.
- Stylepick engine chunk (editors.md › Changing design items): `@gladoffice/stylepick/engine` is
  code only (its style data is static files, stylepick.md 5.8.11) and loads on demand as one
  chunk (`apps/web/src/stylepick-engine.ts`) of at most **40 KB gzip**. The preview worker
  imports that same file by the URL the page sends it, so its load is an HTTP cache hit. A
  worker that bundles its own copy, the engine in two chunks, or a chunk over budget fails
  `tools/check-web-build.mjs`. Acceptance: `the engine chunk is one file shared with the
preview worker, within its gzip budget`.
- Sheets opens without the English function-description catalogue or AI planning and
  execution surface. The catalogue loads on first formula editing or browsing Insert
  Function, including editing an existing formula in the grid or formula bar. Loading
  refreshes Univer's registered descriptions and the current autocomplete/help popup.
  Live language changes keep translated descriptions, with English fallback for
  languages without Univer packs.
  AI readers, planning and execution load on the first agent request; shared manual
  editing and undo helpers stay available independently. Acceptance:
  `Sheets first open excludes the function catalogue and AI surface`,
  `formula descriptions load on demand and follow every UI language`,
  `first formula editing loads autocomplete without another keystroke`,
  `first formula editing loads parameter help without another keystroke`,
  `an existing formula opens help from the formula bar after language changes`, and
  `Insert Function loads descriptions before browsing and applies the formula`.
- Static output must fit Cloudflare Pages, per project: no more than 20,000 files and no
  file over 25 MiB, for the main site (`dist`), the template site (`dist-tmpl`), the
  picture sites (`dist-img`, `dist-img<N>`) and the font site (`dist-font`). Checked by `tools/check-web-build.mjs`. The default E2E run
  uses a build that serves the templates and fonts from its own `templates/` and
  `fonts/` folders; the deployed modes are covered by `e2e/web/template-site.spec.ts`
  and `e2e/web/font-site.spec.ts`, and by any suite run against a build with
  `GLADOFFICE_TEMPLATES_URL`, `GLADOFFICE_IMAGES_URL` or `GLADOFFICE_FONTS_URL`
  (`docs/spec/architecture.md`, Templates, Pictures site and Fonts site).
- Lighthouse desktop on `/`: performance 95 or higher, and accessibility 100.
- CI checks the paint and Lighthouse budgets with `tools/check-web-performance.mjs` on
  its Lighthouse report (`tools/tests/check-web-performance.test.mjs`), and the
  initial-shell budget with `tools/check-web-build.mjs` after every web build.

## Code

- **KISS.** One way to do a thing. A file over about 800 lines or a component with many
  unrelated states is a smell; split it while you are working in it.
- **Delete promptly.** `knip` runs in CI to report unused files, exports and
  dependencies.
- **Theme tokens only** in UI chrome: every stylesheet and Svelte `<style>` block under
  `apps/` and `packages/` except the engine packages (`check-theme-colors`, with a short
  list of intended exceptions in the script). In the artboard editor's markup, a class
  from Tailwind's default palette (`bg-red-600`, `text-white`, `bg-black/50`) counts as
  a raw colour: its classes take the tokens of `packages/artboard/src/theme.css`
  (`on-brand`, `scrim`/`on-scrim`, `danger`/`danger-strong`, `warning`, `success`, `note`,
  `show`).
- **English** in code and tracked docs (`check-english-comments`).
- **Licence headers and inventory:** `bun run licenses` and
  `tools/gen-web-notices.mjs`.

## Release checks (manual, before each release)

- Real BYOK CORS check with each provider (needs paid keys).
- Native File System Access save in place in Chrome or Edge.
- Install as a PWA, then open a `.docx` from the OS.
- Desktop bundles install and open files on Windows, macOS and Linux (deb).
- In Cloudflare, every optional statistics feature (Web Analytics, browser performance
  insights) is off for gladoffice.com and its template and font sites, as the Privacy
  page says ([site-pages.md](site-pages.md)).
