<!-- SPDX-License-Identifier: Apache-2.0 -->

# Developing the gladoffice CLI

This file is for work on `packages/cli` in the GladOffice repository; it is not part of
the npm package. The user documentation is [README.md](README.md); the behaviour is
specified in `docs/spec/ai.md` (Outside agents: CLI and MCP), `docs/spec/agent-connector.md`
(packaging, setup, results and errors, API version) and `docs/spec/agent-editors.md`
(guides, op batches, MCP coverage).

## Building and testing

```bash
bun install
bun run assets:fetch --group fonts  # font metadata for style generation and optional PDF font files
bun run build:wasm                 # the spreadsheet engine (Rust → WASM), once
node packages/cli/bin/gladoffice info file.docx   # builds dist/ on first run and when sources change (under ../tmp/build.lock when that file exists)
bun run --filter gladoffice build     # or build explicitly
bun run --filter gladoffice test
cd packages/cli && bun pm pack --dry-run
```

`build.mjs` bundles the CLI and every workspace engine it uses
(`docx-engine`, `pptx-engine`, `pptx-ops`, `xlsx-gateway`, `pdf2docx`,
`pipelines`, the docs editor's Tiptap modules, the artboard document model)
into ES module chunks in `dist/` and copies the runtime assets beside them. The entry
`dist/gladoffice.mjs` starts `--version`, `bridge-host`, `live`, `skill` and the MCP server's
tool list without loading an engine; every other command loads its engine chunks on first
use, and `dist/mcp-schemas.json` holds the MCP tools' op schemas computed at build time.
The assets are `pdfium.wasm`, the spreadsheet engine `gladoffice_xlsx_wasm_bg.wasm`,
onnxruntime-web's speech runtime (`ort-wasm-simd-threaded.mjs` and `.wasm`), the skill, the design
validator's catalog (`design-catalog.json`), the website runtimes the HTML export writes
(`site-runtimes/`: the fly-through runtimes and the 3D model viewer, one ES module each), the licenses and
`THIRD-PARTY-LICENSES.txt`. jsdom (needed for Word and Markdown) is the only
runtime dependency. Mermaid and WaveDrom fences in Markdown become pictures in Word
(SVG with a PNG fallback): Mermaid needs a browser's text layout and the PNG a canvas, so
they are drawn by `dist/diagram-page.js` in a local Chrome, Chromium or Edge, started
headless over its DevTools pipe with every request sent to a dead proxy (`CHROME_PATH`
picks the browser). Without one they stay code blocks and the result carries the
`diagrams_kept_as_code` warning. `GLADOFFICE_PDFIUM_WASM` and `GLADOFFICE_XLSX_WASM` point at
other engine binaries; `GLADOFFICE_OCR_HELPER` at a native OCR helper built from
`packages/pdf2docx/ocr-helper` for scanned PDFs.

Tests run on Vitest under Node (`bun run --filter gladoffice test`, or
`cd packages/cli && bunx vitest run tests/<file>.test.ts`), never `bun test`. The startup
and dist tests build `dist/` first. `bun run check:skill-version` must pass when a
file of a skill folder (`skills/<name>/`, `SKILL.md` or a reference file beside it) changes
(bump the `metadata.version` in its `SKILL.md`).

`tests/packed-commands.test.ts` packs the package and runs every command from it in an empty
folder: run it after a change to what `build.mjs` leaves out. `GLADOFFICE_PACKED=<folder>` tries
an installed `gladoffice` package instead, with its native part unless `GLADOFFICE_WASM_ONLY=1`.

## In a checkout only

- **Libraries.** The template library (`packages/templates`), the image library and
  the music library come with the checkout after `bun run assets:fetch`; the npm package
  carries none of them. It downloads templates and music from our sites when a command needs
  them (`src/library-site.ts`; `GLADOFFICE_LIBRARY_SITE=off` tries an installation without);
  its MCP server lists no `design_pictures` and `design pictures` answers `unavailable` with
  `detail.needs: "library:pictures"`. `GLADOFFICE_MUSIC_LIBRARY` points at a music library
  elsewhere. The style data is bundled into the package.
- **Speech files.** The CLI reads `packages/tts/files/` after `bun run assets:fetch` in a
  checkout. Set `GLADOFFICE_TTS_DIR` to use files elsewhere. The npm package carries no
  speech files. Each CLI or MCP process keeps one engine per speech folder.
- **`design check`** runs `validateDocument` from
  `packages/templates/scripts/validate-core.mjs`, the validator the template library runs
  in CI, with the catalog `build.mjs` copies to `dist/design-catalog.json`.
- **Word and Excel to PDF** load `office-page.mjs` (the Docs and Sheets editors bundled for
  a headless page; `src/office-page.ts`, `src/exports/office.ts`;
  docs/spec/conversions.md, Word and Excel to PDF).
- **Feature switches.** `GLADOFFICE_FEATURE_3D=on` builds the `model3d` command and tools,
  `GLADOFFICE_FEATURE_BETA_FORMATS=on` the Beta viewers (`paged read`, `cad read`) and their
  export categories (docs/spec/architecture.md, Feature switches).

## Contract

- The envelope, the error codes and their exit codes are in `src/result.ts`; adding a
  code means a row in `EXIT_CODES`, the table in `docs/spec/agent-connector.md` (Results
  and errors) and the skill's error table (`tests/skill-names.test.ts` checks both ways).
- A breaking change bumps `API_VERSION` (`src/api-version.ts`, 2 since 2026-12-24) and adds a "Breaking" line
  to `CHANGELOG.md` (README, Stability).
- The MCP `tools/list` stays under its byte budget (`tests/mcp.test.ts`); never raise it.

## Layout

- `src/cli.ts` — argv parsing, dispatch, output; `runCli()` is embeddable.
- `src/registry.ts` — the `CommandDef` table every entry point (CLI, MCP) dispatches through.
- `src/commands/` — one module per command.
- `src/formats/` — adapters over the engines: `docx.ts` (the docs editor under
  jsdom), `xlsx*.ts` (`@gladoffice/xlsx-gateway` plus the in-process WASM engine in
  `xlsx-engine.ts`), `pptx.ts` / `slide-spec.ts`, `pdf.ts`, `markdown.ts`,
  `design.ts`, `text.ts`.
- `src/mcp/` — the MCP server (`server.ts`), the tool table (`tools.ts` and
  `tools-office.ts`, `tools-design.ts`, `tools-media.ts`), parameter schemas, the MCP
  wording pass (`wording.ts`), the deck tools (`deck.ts`) and the HTTP transport;
  `live.ts` the `live_*` tools.
- `src/live/` — the browser bridge: `relay.ts` (`bridge-host`), `client.ts` (endpoint
  discovery and protocol v1 over the local socket), `ops.ts` (what `live` and
  `live_*` share). `src/native-host.ts` registers the native messaging host.
- `src/resources.ts` — finds the WASM binaries and the skill beside the bundle or in the checkout.
- `src/result.ts` — the result and error envelope, the error code → exit code table
  (`EXIT_CODES`) and `unavailable()`; `src/api-version.ts` the `api` integer and
  `features`; `src/batch.ts` and `src/op-errors.ts` the shared op batch runner and its
  failures.
