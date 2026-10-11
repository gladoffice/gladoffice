<!-- SPDX-License-Identifier: Apache-2.0 -->

# Browser shell

The homepage is the working office suite. It opens directly into file creation, file import, drag-and-drop, and recent files. No account, telemetry, remote file service or desktop process is involved.

## Run and verify

From the repository root, after installing the pinned dependencies and building the spreadsheet WASM package:

- `bun run --filter @gladoffice/web dev` starts the browser development server.
- `bun run --filter @gladoffice/web build` writes the root static `dist/`. Its portable Node wrapper allocates an 8 GiB heap for the full office-engine bundle; set `GLADOFFICE_BUILD_HEAP_MB` to adjust it.
- `bun run --filter @gladoffice/web preview` serves the built distribution locally.
- `bun run --filter @gladoffice/web test` checks file routing and recovery ordering.
- `bun run --filter @gladoffice/web typecheck` checks the shell and its typed platform/editor boundary.
- `node tools/check-web-build.mjs` verifies the actual production module graph, six lazy editor chunks, service-worker guards, and the 150 KiB initial JavaScript Brotli budget.
- `bunx playwright install --with-deps chromium firefox webkit` installs browser test prerequisites on a supported Ubuntu host.
- `bunx playwright test -c e2e/web/playwright.config.ts` runs the real suite in all three engines against production output.

For constrained builders, `GLADOFFICE_BUILD_LOW_MEMORY=1 GLADOFFICE_BUILD_HEAP_MB=4608 bun run build:web`
uses the explicit low-memory profile. Stop competing tests, typechecks, browsers and
builds first; 4,608 MiB is the JavaScript heap limit, not total RAM needed. The profile
preserves all content, minification and security/artifact/budget checks. It rejects
unsupported source-map and watch settings rather than weakening them. Final sequential
Brotli/gzip reporting can take several minutes after Vite prints its build timing;
wait for process exit and then run `node tools/check-web-build.mjs` before previewing.
Use the native environment-variable syntax on Windows. See the
[build profile contract](../../docs/spec/build-memory-profile.md) for details.

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` only to use an already-installed Chrome/Chromium executable. `PLAYWRIGHT_BROWSERS_PATH` can select a separately provisioned browser cache. For local shell-only development, `GLADOFFICE_TEST_DEV=1` makes the Playwright server run Vite instead of preview. Offline/service-worker tests require production output; do not count a development run as production verification.

The browser test process starts its server as a child. This also works in execution sandboxes where separate command invocations cannot share localhost. `GLADOFFICE_TEST_URL` may point to an already-running server when the environment supports it.

Run Lighthouse with the pinned development dependency, desktop preset, and the production preview server, then `node tools/check-web-performance.mjs lighthouse.json`. The check requires a performance score of at least 95 and rejects WASM requests before first contentful paint. A blocked browser executable or unavailable system library is a verification blocker, not a successful test.

The app-specific browser entrypoints are typechecked and tested separately by their owning apps. The shell's explicit typed `import.meta.glob` list deliberately does not merge their six ambient `Window` namespaces into one TypeScript program. It still compiles to six real dynamic imports. Preserve upstream engine unit tests and round-trip tests; passing the shell suite alone is not a substitute.

## Isolation and file lifetime

Every open tab owns a same-origin editor iframe. This isolates upstream CSS, keyboard handlers, and legacy renderer API globals while retaining the real upstream editor. Hidden frames remain mounted, so switching tabs preserves selection, undo state, and unsaved changes. The iframe is an application-isolation boundary, not a sandbox for arbitrary document JavaScript; HTML preview has its own stricter sandbox.

The frame's module accepts a single owning-parent handshake and establishes a private `MessageChannel`. The shell sends the initial file and theme. The editor reports its title, dirty notifications, completion, and errors. `handle.save()` only serializes. The shell holds the user-selected filesystem handle and performs the actual save or fallback download. A download means the browser was asked to download the file, not that the user has verified a disk copy. If serialization takes long enough to exhaust native picker activation, a continuation button obtains a fresh user gesture before saving; cancel leaves the document open.

The recovery queue orders in-progress snapshots before file saves and discard operations. Saving during an edit cannot close over a newer unsaved change. Discard waits for the last snapshot before deleting it, preventing a late recovery write from resurrecting discarded content. Browser timestamps are not trusted for recovery detection; files are compared by content. Unmatched recovery copies are offered even if the open-tab session record was interrupted.

Editors can ask the parent for toolbar actions using `gladoffice-save-request` (`detail.saveAs`), `gladoffice-open-request`, `gladoffice-home-request`, and `gladoffice-new-request` (`detail.kind`). The frame delivers `gladoffice-save-complete` with `{file, result, clean}` after a shell save. `clean` is false when newer changes exist. Theme changes use the canonical `theme` setting and the `gladoffice-theme-changed` event with `{theme}`.

## Loading and offline use

Initial HTML/CSS/JS contains only the shell and browser platform. Editor code, AI settings, PDF.js and spreadsheet WASM do not execute on the home path. Intent and idle prefetch begin after first paint. WASM precompilation runs in its own worker. Save-Data and slow connections suppress speculative background loads. Fonts remain editor- and glyph-demand loaded.

The versioned service worker caches built application assets only. Provider API requests, user files, credential headers, query-string URLs and cross-origin responses are excluded. An editor must load once online before it can work offline. Updates wait for user consent and retain one prior asset-cache version for other open suite windows. Always save important files before clearing browser storage.

See [static hosting](STATIC-HOSTING.md) for HTTPS, headers, MIME types, compression and subdirectory deployment. The build includes verbatim license, notice, vendor and font attribution under `dist/licenses/`, linked from the suite home. PDF.js scripting is disabled, so QuickJS runtime assets are excluded; image/color codecs remain available.

The browser spreadsheet entry accepts XLSX. Legacy XLS, XLSM macros, CSV/TSV and ODS conversion/save-name flows are not exposed until verified; unsupported extensions are rejected rather than saved with a mismatched format. Slides accepts PPTX.
