<!-- SPDX-License-Identifier: Apache-2.0 -->
# Sheets and Slides browser port

The shell mounts the existing editors in a separate same-origin iframe per tab. The web entries export `mountEditor(container, context)`, and `save()` returns an `OfficeFile` without opening a picker or downloading anything. The shell owns persistence and reports completion through `gladoffice-save-complete`.

## Reused engines and editing

- Sheets retains the upstream Univer editor, edit journal, lazy viewport reader, rich cell styling, formulas, charts, pivots, worksheet operations and save planner. Reads and recalculation use the Rust engine in a dedicated worker through `@gladoffice/xlsx-wasm`.
- Browser spreadsheet saves are non-destructive snapshots: the live editor and cumulative journal remain in place, so late edits during worker calls survive. Two-phase temporary worker sessions are released after capture.
- Edited spreadsheet saves run the original complete write planner. Archive assembly copies untouched compressed members through the WASM worker. No-op export returns the original complete ZIP bytes.
- Slides retains the upstream Konva editor and 97 canonical edit operations: text, formatting, geometry, grouping, charts, tables, layout/master editing, speaker notes, comments, animations, sections and history. Edit transactions keep the upstream validation and rollback behavior.
- Slides preserves the original complete ZIP when untouched. Edited saves retain the engine's surgical OOXML patching. Serialization revisions also track undo/redo, including undo back to a historically clean model after a newer save.
- Browser-facing package exports have no native filesystem/process dependencies. Desktop entry points keep their original native API through separate wrappers.

## Fonts and browser differences

Text measurement uses the browser Canvas shaping engine and the renderer's font stack. Embedded presentation fonts are registered with `FontFace`; bundled metric-compatible Latin fonts and the existing Docs CJK/Arabic subsets load on demand. CJK fallback faces retain their existing `unicode-range` declarations. No separate HarfBuzz download or main-thread WASM compilation is needed. Font unavailability uses a local fallback rather than blocking document opening. Original font names and document text remain unchanged in saved OOXML.

The browser cannot reproduce every machine's proprietary installed-font set. Rare characters outside the bundled subsets use the browser's local fallback. Browser text layout still needs visual fidelity comparisons against the upstream reference corpus.

## Explicit limitations

Unsupported native or hosted operations fail visibly rather than pretending success. Current limitations include native multi-monitor presenter windows, native printing/PDF export, TIFF preview transcoding, hosted search/image generation, and slide/element clipboard transport. Ordinary text clipboard and local raster-image insertion use browser APIs. No legacy hosted-account endpoints are used by the web adapters.

For memory safety the browser save adapter refuses to patch a single XML member above 128 MiB. Unchanged archive members remain preserved. Shell autosave/recovery and storage-quota errors remain visible.

## Verification

At the first integration checkpoint:

- Full Sheets/Slides browser bundle built successfully with actual WASM worker assets.
- Existing PPTX engine suite: 1,180 passed, 17 skipped by upstream fixtures/environment guards.
- Existing XLSX gateway suite: 193 passed.
- Browser snapshot regression tests cover delayed same-cell/other-cell edits, repeated saves, failed saves, two-phase failures, and undo to the original ZIP; these plus the legacy save/recovery tests pass (18 tests).
- Four added portable-engine tests passed, including execution in a bundled browser-like realm with no `Buffer` or Node globals.
- New web adapter code passed ESLint.
- Actual Firefox UI testing found two boot errors (a native picture-DPI platform reference and a missing CSV byte import), both fixed in subsequent commits. Full updated UI and cross-browser round-trip results must be established by the integration run; the initial build is not a UI pass.

The native desktop APIs remain in the repository for upstream tests, but must not be reachable from the web build graph. The shell's strict graph check enforces this boundary.
