<!-- SPDX-License-Identifier: Apache-2.0 -->

# Slides compatibility browser bridge preparation

Read-only audit at `cafbb69d` (the root merge containing `next` at `ec33cf6d`),
2026-10-10. No source change, build, test run or browser verification accompanies
this plan. The four compatibility bridge/contract files have no diff between
those commits. The new artboard Slides work has not implemented the twelve
compatibility methods identified by the parity audit.

The actual contract is `SlidesApi` in
[`apps/slides/src/shared/ipc.ts`](../../apps/slides/src/shared/ipc.ts), exposed as
`window.slidesApi`. Slides' `window.desktop` has the smaller `DesktopFilesApi`
attachment contract; Docs' `DesktopApi` is a separate interface.

## Current result: all twelve remain unavailable

[`web/bridge.ts`](../../apps/slides/src/web/bridge.ts) builds a permissively typed
record and casts it to `SlidesApi`. Its method-channel loop installs an alerting,
rejecting `services.unsupported` handler for channels absent from
[`operation-adapters.ts`](../../apps/slides/src/web/operation-adapters.ts).
None of the ten mapped methods below has a registered operation or a later bridge
override. The two presenter event methods are absent from the channel map and
bridge object altogether. The cast prevents TypeScript from detecting them.

In this table, `ElementResult` abbreviates
`{ slide: RenderSlide; sourceIds: string[] }` only for readability; it is not a
proposed new public type.

| Method and exact signature                                                                                           | Current browser behavior | Main consumer and required behavior                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `copyElements(op: CopyElementsOp): Promise<number>`                                                                  | Rejects as unsupported   | `renderer/clipboard-actions.ts` Copy/Cut; return copied count, retain editable element XML and dependency parts. Cut deletes only after a positive result.                                                  |
| `pasteElements(op: PasteElementsOp): Promise<ElementResult \| null>`                                                 | Rejects as unsupported   | `clipboard-actions.ts` Paste; rebuild the whole slide, return new selected IDs, one undo step. Paste at source coordinates on a new page; cascade occupied positions by 16 px. Cut can paste back in place. |
| `duplicateElements(op: DuplicateElementsOp): Promise<ElementResult \| null>`                                         | Rejects as unsupported   | `clipboard-actions.ts` Duplicate / keyboard / drag copy; caller-supplied pixel offset, fresh IDs, one undo step, clipboard unchanged.                                                                       |
| `copySlides(op: CopySlidesOp): Promise<boolean>`                                                                     | Rejects as unsupported   | `clipboard-actions.ts` and `slide-actions.ts`; capture ordered slide bundles including unsaved changes and optional PNGs, usable by another open deck after the source closes.                              |
| `pasteSlide(op: PasteSlideOp): Promise<PasteSlideResult \| null>`                                                    | Rejects as unsupported   | Clipboard actions, thumbnail menus and paste-options floater; destination theme, source formatting and picture modes, selected first pasted slide, correct inserted count, one undo step.                   |
| `editBackground(op: EditBackgroundOp): Promise<RenderSlide[] \| null>`                                               | Rejects as unsupported   | `renderer/style-actions.ts` and Format Background; solid, linear/radial gradient, image, reset and hide graphics; `slideIndex=-1` applies to all.                                                           |
| `editImageFill(op: EditFillImageOp): Promise<RenderSlide \| null>`                                                   | Rejects as unsupported   | `renderer/App.tsx` picture/texture fill; one picker or supplied texture bytes, multiple targets including group children, stretch/tile, one shared media part and one undo step.                            |
| `getMediaData(slideIndex: number, sourceId: string): Promise<{ kind: 'video' \| 'audio'; dataUrl: string } \| null>` | Rejects as unsupported   | App double-click playback and `components/ShowMediaLayer.tsx`; resolve the selected picture's media, return embedded bytes with an audio/video MIME type.                                                   |
| `exportPdf(op: ExportPdfOp): Promise<ExportPdfResult>`                                                               | Rejects as unsupported   | `renderer/file-actions.ts`; write the ordered visible pages with correct aspect ratio, vector text when supplied, embedded fonts and clickable link overlays.                                               |
| `printSlides(op: PrintSlidesOp): Promise<{ ok: boolean; error?: string }>`                                           | Rejects as unsupported   | `components/PrintDialog.tsx`; print the already selected page images using the same full/handout/notes layout as preview.                                                                                   |
| `presenterSync(state: ShowSyncState): void`                                                                          | Undefined                | `components/PresenterView.tsx`; broadcast absolute slide/animation/blank-screen state and retain latest state for an audience that mounts late.                                                             |
| `presenterInk(ev: ShowInkEvent): void`                                                                               | Undefined                | `PresenterView.tsx`; mirror pen, laser and clear events to the audience without changing the document.                                                                                                      |

The operation argument contracts already exist and should remain compatible:

- `CopyElementsOp`: `slideIndex`, `sourceIds`, optional `clipboardToken` and `cut`.
  `PasteElementsOp`: `slideIndex`, `fitWidthPx`. `DuplicateElementsOp` adds
  `sourceIds`, `dxPx`, `dyPx`.
- `CopySlidesOp`: `slideIndexes`, optional `pngs`. `PasteSlideOp`: `afterIndex`
  (`-1` means the front), `fitWidthPx`, optional `mode: 'theme' | 'source' | 'picture'`.
  `PasteSlideResult`: `slides`, `index`, `count`, optional `sourceIds`; picture
  mode inserts zero slides and returns placed picture IDs.
- `EditBackgroundOp`: `slideIndex`, `fitWidthPx`, and one union member:
  solid `{ color }`; gradient `{ from, to, angleDeg?, radial? }`; image
  `{ mode: 'stretch' | 'tile', pick?, sourceSlideIndex? }`; reset; or
  hideGraphics `{ hidden }`. Image `pick=false` reuses an existing background
  media part rather than asking again.
- `EditFillImageOp`: `slideIndex`, `targets: { sourceId; groupId? }[]`,
  `mode: 'stretch' | 'tile'`, optional `source: { base64; ext }`.
- `ExportPdfOp`: `filePath`, `pages: ({ svg: string } | { png: string })[]`,
  `widthPx`, `heightPx`, optional per-page `links: { x; y; w; h; href }[][]` and
  `fontCss`. Result: `{ ok: boolean; path?: string; error?: string }`.
- `PrintSlidesOp`: `pngsBase64`, `widthPx`, `heightPx`, optional
  `layout: 'full' | 'handout2' | 'handout3' | 'handout6' | 'notes'`, `notes`,
  `orientation: 'portrait' | 'landscape'`, and `frame`.
- `ShowSyncState`: `idx`, `played`, `playing`, `fresh`, `ended`, `black`, optional
  `white`. `ShowInkEvent`: laser `{ x, y }`, stroke-start `{ x, y, color }`,
  stroke-move `{ x, y }`, or clear; coordinates are normalized, negative laser x
  hides it.

## Dependencies that the twelve-method count omits

Clipboard restoration also requires `copyElementsImage(token, pngBase64)`,
`repasteSlide({ mode, fitWidthPx })`, `hasSlideClipboard()`, `clipboardProbe()`
and a truthful `clipboardExternal()`. The first two reject, both probes always
return false, and the external clipboard method always reports text. Merely
implementing the five counted clipboard methods leaves ordinary Paste routing
and paste-options incomplete. The delayed PNG writer must not replace a newer
copy or external clipboard data. Copies in separate compatibility iframes cannot
share a module-local variable; cross-deck transport needs a browser clipboard
representation or an explicitly shared browser service.

PDF export first calls `pickExportPdfPath(suggestedName): Promise<string | null>`,
which also rejects. A browser result cannot pretend to be an absolute desktop
path. Route actual export bytes through `EditorContext.exportFile` (fallback
`platform.files.export`), preserving cancel/failure behavior and keeping exports
out of recent documents. `pickExportDir`, `exportImages` and `savePicture` are
additional unsupported export surfaces outside the original twelve.

Presenter setup is also unavailable: `presenterStart()` rejects;
`presenterSwap()` returns false; `presenterEnd()` does nothing;
`audienceReady()` returns null; `audienceNav()` is absent. Event subscriptions
exist but have no publisher. The browser mount in `web/index.ts` always mounts
App; only the old `renderer/main.tsx` recognizes `?mode=audience` and mounts
`AudienceView`. A complete audience session must expose read-only render slides,
animations, transitions, shape keys and media, current-state replay, deck-change
events, reverse navigation and disposal. Two no-op event functions would only
hide the crash.

## Reuse and boundaries

The existing transaction path is the mutation boundary: `applySessionTxn`,
session history/snapshots, operation journals and deck/history notifications in
`web/operation-adapters.ts` and `web/session-state.ts`. The bridge additionally
tracks `opSeq`, metadata revisions and history depth, and calls
`serializer.markChanged()` / `context.onDirty(true)`. New bridge handlers must
use that path; direct engine edits that omit it break save, undo and dirty state.
Async pickers must reject results after session disposal/replacement. Failed or
cancelled operations must not create history steps or clear redo.

Existing reusable implementations:

- `pptx-engine` exports `copyElementData`, `copySlide`, `pasteElements` and
  `pasteSlide`. Their bundles already carry related media/chart/theme parts and
  unsaved XML. `pptx-ops` already registers `pasteElements`, `pasteSlide`,
  `setBackground` and `setImageFill`, including group targets and media reuse.
  No protected engine edit is indicated by this audit.
- Frozen `main:apps/slides/src/main/slides-main.ts` contains the original adapters
  for clipboard, fill and media operations. `main:.../paste-cascade.ts` is portable
  bookkeeping; `main:.../element-clipboard.ts` documents copy-token and delayed-PNG
  ownership. Reuse the algorithms while replacing Electron clipboard/dialog/fs
  services. Ported files remain Apache-2.0 with a Modified by GladOffice annotation.
- `bridge.ts` already uses `platform.files.open`, image bytes and picker
  cancellation for `insertImage` / `pickPictureFile`. Reuse this for image fills.
- Docs' `web/mount.ts` demonstrates browser `ClipboardItem` PNG writes;
  `packages/docs-core/src/editor/paste-actions.ts` reads rich clipboard items with
  text fallback. These are useful browser patterns, not reusable PPTX payload
  codecs. `Platform.clipboard` itself only supports read/write text.
- `shared/print-html.ts` already builds every print layout and validates ranges.
  `apps/pdf/src/app/document/print.ts` demonstrates an isolated iframe, image-load
  wait and browser print request. Adapt this lifecycle locally, adding disposal
  and cleanup; do not import the PDF store/document rendering pipeline.
- `renderer/export-pages.ts`, `export-svg.ts`, `export-fonts.ts` and
  `export-links.ts` already prepare vector/fallback pages, fonts and safe link
  rectangles. Keep those outputs. Artboard's `export/pdf.ts` uses lazy jsPDF and
  rasterizes its own document model; importing it cannot preserve the existing
  compatibility vector-text contract. Docs currently reports automatic PDF
  export unavailable and directs users to Print. No existing browser SVG-to-PDF
  implementation was found in this checkout.
- Artboard's `components/dialogs/PresenterView.svelte` demonstrates a same-origin
  popup, stylesheet/font mirroring and popup cleanup. It is reference only: do
  not import its store or alter protected artboard files. Compatibility
  `AudienceView` assumes its own global window; directly mounting it into another
  document from the opener does not automatically move its keyboard listeners
  or global API references to that window. A compatibility audience entry or an
  explicit window/API injection is required.

Two policy/fidelity decisions need a written contract before their implementation:
automatic remote media playback conflicts with the repository's no-third-party
runtime requests rule (the old desktop handler returned external URLs verbatim);
and a raster-only PDF or a Print dialog is not equivalent to a vector PDF download
with links. Preserve external relationships on round trip while deciding the
allowed local playback behavior. Do not silently label either reduced export or
remote-media behavior as restored parity. Browser popup blocking and automatic
screen placement also need honest fallback semantics.

## Small implementation batches, each spec and failing tests first

1. **Local duplicate and fill adapters.** Implement Duplicate independently of
   clipboard, then background variants and image fills, using existing ops and
   picker service. Suggested acceptance names:
   `browser duplicate preserves the clipboard and offsets one undoable copy`;
   `browser background edits preserve every variant and apply-all in one undo`;
   `browser image fill reuses one media part across targets and group children`;
   `cancelled or stale image picks leave history and saved bytes unchanged`.
   Verify reopened PPTX content and undo/redo through the real bridge.
2. **Embedded media reads.** Implement the read-only archive lookup and MIME
   handling; test missing targets, audio/video bytes, document unchanged and
   disposal. Acceptance:
   `browser playback reads embedded audio and video without a network request`.
   This restores playback of existing embedded media; it does not implement
   the separate unsupported `insertMedia` / `addMediaBytes` methods. External
   media behavior remains subject to the policy contract above.
3. **Element clipboard as one usable feature.** Implement Copy/Paste together
   with delayed PNG ownership, probes and external-paste routing. Tests first:
   `browser copy and cut paste editable content across decks after source close`;
   `browser paste preserves dependency parts and occupied-position cascade`;
   `late clipboard PNG cannot overwrite a newer copy`;
   `external image and text replace internal clipboard ownership`.
   Include rich-clipboard denial and bounded/invalid payloads; no unrequested
   persistent document cache. One genuine clipboard integration test is needed
   later in each supported browser, on port 4174.
4. **Slide clipboard and repaste.** Add ordered bundles, PNG fallback and
   destination/source/picture modes on the same browser clipboard boundary.
   Tests: `browser slide paste preserves source formatting across decks`;
   `browser slide paste uses destination theme or picture mode as selected`;
   `browser repaste replaces only the immediately preceding paste`.
   Verify dirty state, saved/reopened media/theme parts, one undo step and
   rejection after intervening edits, undo/redo or document replacement.
5. **Print.** Reuse the existing print HTML and selected PNG order. Tests:
   `browser print uses the preview layout and waits for its images`;
   `browser print disposal releases frames and pending callbacks`.
   A successful browser print request is not proof the user printed or saved a
   file. Exercise full/2/3/6/notes, orientation and framing without changing the
   renderer's existing hidden-slide/range selection logic.
6. **Presenter session.** Complete setup/teardown and audience entry with the
   two fire-and-forget methods together. Tests:
   `browser presenter replays the latest state to a late audience`;
   `browser presenter mirrors animation cursor blanking and ink`;
   `audience navigation returns to its owning presenter only`;
   `closing either presentation window releases the audience session`.
   Follow with real popup-blocking, focus/fullscreen, fonts, media and keyboard
   browser checks; mocked callbacks alone do not prove dual-window playback.
7. **PDF export after the fidelity decision.** Specify the vector/text/font/link
   contract and actual save/cancel behavior before selecting a converter or
   adding a dependency. Tests must inspect produced PDF pages, text and link
   annotations, not just `ok: true`. Reuse the existing page producer and host
   export service; keep print and PDF-download outcomes distinct.

Existing adjacent coverage includes `clipboard-actions.test.ts` (mocked API,
copy tokens and cut ordering), `context-menu-background.test.ts` (menu callbacks),
`clipboard-table-transition.test.ts` and engine media/background tests (OOXML),
`fill-inset-tile.test.ts` (rendering), `media-kinds.test.ts` (classification),
`print-html.test.ts` (ranges/layouts), `export-svg.test.ts`, `export-links.test.ts`,
`export-fonts.test.ts` and `headless-export.test.ts` (page production/orchestration),
and `browser-serialization.test.ts` (serializer). None of the located tests calls
`createSlidesBridge`; `show-menu-click.test.ts` stubs `getMediaData`. Preserve
these tests and add bridge-level behavior rather than treating them as current
browser-method coverage.

No parity table, shared ledger, shell UI, protected artboard source, engine source,
package manifest or translation was changed for this preparation.
