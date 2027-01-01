<!-- SPDX-License-Identifier: Apache-2.0 -->

# Browser shell

The GladOffice shell: Home, the tabs, files and their recovery copies, settings, the assistant's
panel, the libraries, Batch convert, the install and update prompts, and the build of the whole
site. Home opens straight into creating and opening files. There is no account, no telemetry and no
file service.

Pages and parts of the shell with a spec of their own: `src/content/` (the articles of a published
website, docs/spec/site-content.md), `src/open-api/` (`/open`, docs/spec/open-api.md) and `src/cloud/`
(Google Drive, not switched on, docs/spec/cloud-storage.md).

## Run and verify

From the repository root, after installing the pinned dependencies and building the spreadsheet WASM package:

- `bun run --filter @gladoffice/web dev` starts the browser development server.
- `bun run --filter @gladoffice/web build` writes the root static `dist/`. Its portable Node wrapper allows a 12 GiB heap for the full office-engine bundle (8 GiB was no longer enough on 2026-12-31); set `GLADOFFICE_BUILD_HEAP_MB` to adjust it.
- `bun run --filter @gladoffice/web preview` serves the built distribution locally.
- `bun run --filter @gladoffice/web test` runs the shell's unit tests: files, saving and recovery, tabs, settings, the site's pages, the build's configuration.
- `bun run --filter @gladoffice/web typecheck` checks the shell and its typed platform/editor boundary.
- `node tools/check-web-build.mjs` verifies the production module graph, every kind's first-open size and time budget, the parts switched off, the service worker, and the 150 KiB initial JavaScript Brotli budget.
- `bunx playwright install --with-deps chromium firefox webkit` installs browser test prerequisites on a supported Ubuntu host.
- `bunx playwright test -c e2e/web/playwright.config.ts` runs the real suite in all three engines against production output.

Final Brotli/gzip reporting can take minutes after Vite prints its build timing; wait
for the process to exit, then run `node tools/check-web-build.mjs` before previewing.

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` only to use an already-installed Chrome/Chromium executable. `PLAYWRIGHT_BROWSERS_PATH` can select a separately provisioned browser cache. For local shell-only development, `GLADOFFICE_TEST_DEV=1` makes the Playwright server run Vite instead of preview. Offline/service-worker tests require production output; do not count a development run as production verification.

The browser test process starts its server as a child. This also works in execution sandboxes where separate command invocations cannot share localhost. `GLADOFFICE_TEST_URL` may point to an already-running server when the environment supports it.

Run Lighthouse with the pinned development dependency, desktop preset, and the production preview server, then `node tools/check-web-performance.mjs lighthouse.json`. The check requires a performance score of at least 95 and rejects WASM requests before first contentful paint. A blocked browser executable or unavailable system library is a verification blocker, not a successful test.

The editors are type-checked and tested by their own workspaces; passing the shell's tests alone says nothing about them.

The save model test plays 40 fixed sequences with the unit tests. After a change to saving, recovery copies, linked tabs or the file lock, run it longer on new seeds; it names the seed of what it finds, and `SAVE_MODEL_RUNS=1` with that seed plays it again:

```bash
(cd apps/web && SAVE_MODEL_RUNS=600 SAVE_MODEL_SEED=1000000 bunx vitest run --project shell tests/save-model.test.ts)
```

## Isolation and file lifetime

A tab's editor runs in one of two ways. Documents, Spreadsheets, Presentations, PDF and the design editors run in a same-origin frame of their own, which keeps their CSS, keyboard handlers and globals apart. Every other editor and all viewers mount in the shell's page (`src/page-editors.ts`). `src/shell-registry.ts` holds the kinds. Hidden tabs stay mounted, so switching keeps the selection, the undo steps and unsaved changes. The frame is no sandbox for content the app did not write: that content shows in sandboxed frames from the content origin (docs/spec/architecture.md, Outside content).

The frame's module accepts one handshake from the shell and gets a private `MessageChannel` (`src/editor-runtime.ts`). The shell sends the file, the theme and the language; the editor reports its title, changes, results and errors. `handle.save()` only serializes: the shell holds the file handle the user chose and writes the file, or starts a download. A download means the browser was asked to save the file, not that it is on disk. When serializing outlasts the browser's user activation, a button asks for one more click; Cancel leaves the document open.

The recovery queue orders in-progress snapshots before file saves and discard operations. Saving during an edit cannot close over a newer unsaved change. Discard waits for the last snapshot before deleting it, preventing a late recovery write from resurrecting discarded content. Browser timestamps are not trusted for recovery detection; files are compared by content. Unmatched recovery copies are offered even if the open-tab session record was interrupted.

The full contract between the shell and an editor is docs/spec/architecture.md, Editor contract; saving, recovery and tabs are docs/spec/shell.md.

## Loading and offline use

The first HTML, CSS and JavaScript hold only the shell. Editors, AI settings and WebAssembly load when needed: after the first paint, on intent and while idle. WebAssembly compiles in a worker of its own. Save-Data and slow connections stop loading ahead. Fonts load with the editor and the characters that need them.

The service worker keeps the built files, and what the user downloads for offline use. Provider requests, user files, keys, addresses with a query and other origins' responses are never cached, apart from our own font, picture and template sites (docs/spec/shell.md). An editor must have loaded once, or been downloaded, before it works offline. An update waits for the user's Reload.

See [static hosting](STATIC-HOSTING.md) for HTTPS, headers, MIME types, compression and subdirectories. The build writes the licence texts and notices under `dist/licenses/`, linked from the Licences & credits page.

Which files open where, and what each saves as: docs/spec/conversions.md and docs/spec/editors.md.
