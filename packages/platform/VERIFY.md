<!-- SPDX-License-Identifier: Apache-2.0 -->

# Platform verification

Verified 2026-10-07 in the Linux task environment.

## Passed

- `npm test` in `packages/platform`: **33 tests passed** across two suites.
- `npm run typecheck`: passed, including `noUncheckedIndexedAccess` to support strict editor consumers.
- Repository ESLint against this package's sources, tests, configuration and audit tool: passed.
- Firefox Playwright suite: **9 tests passed** using the installed matching Firefox build.
  - Binary input/download, recents, recovery and settings after reload.
  - Recovery of a never-saved untitled document.
  - Actual origin-private FileSystemHandle writes, IndexedDB structured cloning, and handle reuse by a new platform instance.
  - A declined browser confirmation remains declined.
  - Cancelled input cleans up and can be reopened.
  - Same-named imports preserve distinct contents and independent deletion.
  - Complete upstream DOCX, XLSX and PPTX fixture bytes survive input and download unchanged.

The three fixture tests exercise platform transport, not editor parse/edit/export roundtrips. Their sources are `fixtures/generated/kitchen-sink.docx`, `apps/shell/build/shell-new/blank.xlsx` and `apps/shell/build/shell-new/blank.pptx`. The native-handle browser test uses OPFS so it does not require automating an operating-system file chooser; OS-picker interaction is not claimed verified by that test.

## Environment-blocked

- Chromium could not launch: the installed system executable aborts at `process_singleton_posix.cc` with `socket() failed: Operation not permitted`, including an approved escalated attempt with a writable temporary home. No Chromium application result is claimed.
- WebKit could not launch: host dependencies `libgtk-4.so.1`, `libgraphene-1.0.so.0`, `libharfbuzz-icu.so.0`, `libmanette-0.2.so.0`, `libhyphen.so.0` and `libGLESv2.so.2` are missing. No WebKit application result is claimed.

The browser configuration includes Chromium, Firefox and WebKit. Use `npm run test:browser` after installing the matching Playwright browsers and their system dependencies. `PLAYWRIGHT_BROWSERS_PATH` selects a shared browser installation. Optional `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, `PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH`, and `PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH` select verified installed executables without changing the test assertions.

## Scope and remaining integration gates

The package is dependency-free at runtime. Its persistence baseline is IndexedDB; production does not require OPFS. The generated inventory records **652 static preload IPC calls**, including subscriptions and repetitions, and does not claim every desktop capability is implemented.

Editor rendering, edited OOXML semantics, cross-tab shell recovery UI, offline service-worker behavior, full-application browser graphs and performance budgets must pass their owning integration suites. Passing this package's tests does not substitute for those gates.
