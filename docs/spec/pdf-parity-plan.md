<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF parity implementation plan

This is a read-only source audit and implementation plan at `1ee1b7c2`.
It covers the 28 additional missing items in [the PDF parity audit](parity/pdf.md)
and the PDF section of `TODO.md`: 24 non-AI items and four phase 9b items.
It does not change the one-time audit, close ledger items, or drop features.
No tests, builds, servers, or browsers were run for this plan. Test references
below identify existing assertions, not newly verified results.

Sources are the current implementation in `apps/pdf` (the owner's PDF editor), the original
import at `cb677b18`, and the GenOffice implementation at `legacy-web-v0`.
Legacy paths in this document are relative to `apps/pdf/src/renderer`, unless
prefixed with `main/`; legacy tests are under `apps/pdf/tests` at that tag.
Current paths beginning with `app/`, `engine/`, or `web/` are relative to
`apps/pdf/src`. Proposed files are explicitly marked **new**.

## Findings and feature boundaries

This table retains the audit snapshot paths. Live PDF UI files now use `.svelte`
and component tests use `.ts` (see the completed rewrite below).

None of the 28 is only a missing test at this snapshot. Four have the principal
operation or detector already present and mainly need an exposed command and
lifecycle integration: PDF-030, PDF-051, PDF-117, and PDF-128. Many others can reuse
existing mutation pipelines, but still need actual interaction or algorithm work.
The separate 18 behavior-test entries in the ledger must not be counted as these
28 missing features.

| ID      | Current evidence and missing behavior                                                                                                                                                                                                                                                                        | Legacy or imported reference; implementation batch                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PDF-030 | `engine/pdfium/create.ts` creates blank PDFs; `app/hooks/useFileActions.ts` exposes `newBlank` only to `WelcomeScreen.tsx`. The current File menu omits it, while shell Home and `new-pdf` palette commands open a picker. An empty PDF tab can display Welcome, but normal shell entry does not create one. | `cb677b18:app/components/ribbon/FileMenu.tsx` calls `newBlank` and displays the platform shortcut. Restore a real new-document route, preserving the current tab. **P01**.                                                           |
| PDF-051 | Regional SC/TC/JP fonts, verified cache, and `setCjkRegion` exist. `web/index.ts` chooses from UI/browser language at mount and on every language change; no explicit selector survives that update.                                                                                                         | Imported File menu exposes SC/TC/JP and persists `gladoffice.pdf.cjkRegion`. `tests/engine/cjk.test.ts` already checks the selected glyph program. Add preference precedence and UI, not another font loader. **P01**.               |
| PDF-055 | `app/components/panels/LeftPanel.tsx` hard-codes widths of 168/240/300 pixels. No resize handle or persisted width.                                                                                                                                                                                          | `view-config.ts`: persisted width, minimum 120, maximum `min(320, 40% of viewport)`, defensive clamping. Adapt to current panel types and narrow viewports. **P02**.                                                                 |
| PDF-057 | `BookmarksPanel.tsx` reads/writes actual bookmarks through `engine/pdfium/navigation.ts`; text extraction exists, but no heading fallback.                                                                                                                                                                   | `heading-outline.ts` and its tests: weighted body size, size tiers, wrapped headings, repeated-header rejection, bounded/cancellable scan. Replace its PDF.js input adapter with PDFium text geometry. **P04**.                      |
| PDF-060 | `PageStage.tsx` virtualizes one page per vertical row; `viewStore.ts` has no spread state.                                                                                                                                                                                                                   | `spread.ts` and tests pair pages 1+2, 3+4, including an odd last page; navigation steps a whole row. **P03**.                                                                                                                        |
| PDF-061 | Shell light/dark theme exists; PDF pages have no independent night display. Theme selection is not this feature.                                                                                                                                                                                             | Legacy page-canvas inversion/hue rotation is display-only. Add a separate view preference; never change exported page content. **P02**.                                                                                              |
| PDF-062 | Stage keeps an in-memory zoom anchor, but no per-file persistent page/fraction/zoom/fit state.                                                                                                                                                                                                               | `view-state.ts` and tests: bounded 100-entry LRU, sanitized storage, fractional row position and fit mode. Replace filesystem path keys with shell file identity. **P03**.                                                           |
| PDF-063 | `useKeyboardShortcuts.ts` handles find, copy, print, undo, zoom and tools, but not the requested page/viewport navigation. Native focused scrolling is incomplete.                                                                                                                                           | `keyNav.ts`, `key-nav.test.ts`: left/right step rows; up/down step in thumbnails and scroll otherwise; Space/PageUp/PageDown/Home/End. Keep editable-control ownership. **P03**.                                                     |
| PDF-064 | `ribbon/Ribbon.tsx` always renders its 92-pixel tab panel; clicking the active tab only selects it.                                                                                                                                                                                                          | Legacy collapse/expand and active-tab behavior. Preserve access to every command and contextual Edit tab. **P02**.                                                                                                                   |
| PDF-077 | `CommentsPanel.tsx` already lists annotations and replies in the left sidebar; `annotationActions.ts` and `annots.ts` persist `/IRT` relationships. No beside-page cards or leader lines.                                                                                                                    | `NoteMargin.tsx`, `note-margin-layout.ts`, `note-threads.ts` and their tests. Reuse the current annotation authority, not the legacy pending-edit store. **P05**.                                                                    |
| PDF-099 | `ImageHandle.tsx` handles object transforms; `ReplaceImageCommand` replaces pixels while preserving matrix, object slot and undo. Existing `CropDialog.tsx` crops pages, not images.                                                                                                                         | `image-bake.ts`, `ImageDialogs.tsx` and tests supply crop behavior. Drag handles, Enter apply, Escape cancel and a changed image footprint still need implementation. **P06**.                                                       |
| PDF-100 | Pixel reading/replacement exists; no cutout command or tolerance UI in PDF.                                                                                                                                                                                                                                  | Legacy `cutout.ts`; the same pure implementation already exists in `packages/ui/src/cutout.ts`. Reuse it through a framework-free import rather than copy another algorithm. **P06**.                                                |
| PDF-101 | No selected-image opacity command. Watermark opacity and annotation opacity are different features. RGBA replacement is available.                                                                                                                                                                           | `image-bake.ts:multiplyAlpha` and tests. Preview from immutable source pixels, then one undoable commit. **P06**.                                                                                                                    |
| PDF-105 | `QuickSignDialog.tsx` accepts an image without cleanup; draw/type/image and saved signatures already exist.                                                                                                                                                                                                  | `SignatureDialog.tsx:toBlackAndWhite`: luminance thresholds turn light paper transparent and keep dark ink, multiplying existing alpha. **P07**.                                                                                     |
| PDF-106 | `/Sig` fields can be created through `formActions.createSignatureField`; `FormLayer.tsx` falls through to a noninteractive div when filling that type. QuickSign always enters free placement.                                                                                                               | `signature-field.ts`, `signature-field.test.ts`, `form-catalog.test.ts`: fit with an 8% inset, retain aspect ratio, associate the visual signature with the field. **P07**.                                                          |
| PDF-113 | Native controls allow local Tab navigation. No document-wide Previous/Next field controls or progress. `allFields` and current field selection exist.                                                                                                                                                        | Legacy `App.tsx:stepFormWidget` wraps and scrolls/focuses the target, including virtualized pages; `form-catalog.ts` defines ordering. **P08**.                                                                                      |
| PDF-114 | Field `required`, `readOnly`, values, checked state and options are read/written, but no Finish validation.                                                                                                                                                                                                  | Legacy `completeForm` checks logical required fields, focuses the first missing field and reports completion. A visual signature never satisfies a required digital signature. **P08**.                                              |
| PDF-116 | Add-text and stamp placement exist, but no check/cross flat-form tools. Creating an AcroForm checkbox would change the requested behavior.                                                                                                                                                                   | `static-form-fill.ts` and tests paint transparent check/cross images for the existing movable placement pipeline. **P08**.                                                                                                           |
| PDF-117 | The legacy `documentRisks.ts:detectSaveRisks` (deleted 2026-10-11) detected XFA types 2/3. No app/web caller presents the warning.                                                                                                                                                                           | Legacy form catalog detects XFA and warns about AcroForm-only support. Adapt the detector to the live `PdfDocument`; the existing helper currently expects `EditorDocument`. **P09**.                                                |
| PDF-128 | `pageActions.reorder` and `engine/pdfdoc/reorder.ts` already apply permutations while retaining page objects. No Reverse command.                                                                                                                                                                            | Legacy reverse-page action. Call the existing permutation path with reversed indices; retain its identity-preservation assertions. **P10**.                                                                                          |
| PDF-130 | Insert/crop/rotate exists; there is no scale-all-pages-to-paper operation. Changing only the page box would clip rather than scale.                                                                                                                                                                          | `main/save-pdf.ts:setPageSizeBytes` scales content and annotations uniformly, centers using the media-box origin, accounts for rotation, and sets media/crop boxes. **P11**.                                                         |
| PDF-132 | `pageActions.combine` merges files; it does not place several source pages on one sheet. No N-up operation.                                                                                                                                                                                                  | `main/save-pdf.ts:mergePagesBytes`: 2–16 pages, horizontal/vertical traversal, separator option, mixed sizes/rotation, blank sources, incomplete last sheet. **P12**.                                                                |
| PDF-133 | `splitByRanges` produces several files from page ranges; it does not cut each page into a grid.                                                                                                                                                                                                              | `main/save-pdf.ts:splitPagesBytes`: 2/4/9 cells in displayed reading order, mapping the crop through `/Rotate`, retaining vector content via page copies. **P13**.                                                                   |
| PDF-137 | `decorations.ts` immediately writes text/image objects for watermarks and headers/footers. No selectable decoration group or explicit Remove command; Undo alone does not preserve later unrelated edits.                                                                                                    | Legacy `App.tsx` selects `stampPreview` and clears the pending stamp configuration. That preview is explicitly unsaved; save acknowledgement clears it. Do not claim legacy recognition of arbitrary historical watermarks. **P14**. |
| PDF-152 | Current PDF app/web entry has no AI panel or injected provider capability.                                                                                                                                                                                                                                   | `ai/AiPanel.tsx`, web AI adapter and selection scope. Reuse the phase 9b BYOK surface. **P15a**, phase 9b.                                                                                                                           |
| PDF-153 | Existing page text selection has no Ask AI popover.                                                                                                                                                                                                                                                          | `AiAskPopover.tsx`; capture selection before composer focus collapses it. **P15b**, phase 9b.                                                                                                                                        |
| PDF-154 | No PDF summary/key-points/review-summary/process-notes/fill-form presets.                                                                                                                                                                                                                                    | Legacy Ribbon preset callbacks. These are explicit user actions, not automatic provider calls. **P15b**, phase 9b.                                                                                                                   |
| PDF-155 | Current manual operations exist across text, annotations, forms, pages, images and metadata, but no PDF agent adapter exposes them.                                                                                                                                                                          | `ai/tools.ts`, `ai-tools.test.ts` and the edit-ops registry. Adapt validated operations to current authorities; do not resurrect Electron IPC or old browser stubs. **P15c**, phase 9b.                                              |

## Reuse and integration contracts

Keep the PDF editor's two mutation authorities. Page/form/annotation/decorations use
`app/document/runDocumentOp.ts` and `runBytesOp`; they flush text edits, operate
on a temporary document, commit bytes, and add history. Selected text/image edits
use `app/editor/editorSession.ts` and the existing command/history model. Image
crop may compose pixel replacement and a matrix change in one command; replacing
pixels alone intentionally preserves the old footprint and cannot implement crop.
Do not add a third legacy overlay/history store.

Each document history entry keeps, with its bytes, the password that opens them, so
Undo and Redo across Protect, a password change or Remove Security reopen each state
with its own password and permissions. Acceptance (`tests/app/protectActions.test.ts`):
`removing security can be undone and redone`, `adding and changing a password can be
undone and redone with their permissions`.

Capture document identity and object/field identity before asynchronous decode,
font loading, scanning, or dialogs. A new document, disposal, canceled operation,
changed permission or missing target prevents a late commit. Use current values
when executing an agent tool. Display preferences never dirty a file or enter
document undo. Ordinary edits must preserve the existing signed-document save
path in `app/document/saveDocument.ts`; visual signatures and certificate signing
remain separate.

The PDF UI uses Svelte 5 and explicit live language/permission/host props. The
root mounts children directly; local Vitest and typechecking compile Svelte.

### React to Svelte rewrite

Completed through B6b: the whole PDF UI uses Svelte 5 with the same
behaviour: features, keyboard handling, focus, aria, i18n, theme, undo, save paths
(signed incremental saves included), AI tools and OCR. The editor still runs in the
shell's editor frame; engine code, workers, the document model and
`saveDocument.ts` keep their logic, only the UI layer and its glue change.

Shared pieces: `web-svelte/reactive.ts` reads the stores (`watch(store).current`)
and the UI language (`t`, `lang`) reactively; the shared `@gladoffice/ui/svelte/Icon.svelte`
draws `lucide` icons; ribbon and sidebar tips use the shared ScreenTips
(`@gladoffice/ui/screentip`). Radix gives way to native elements: `<dialog>` for
modals, top-layer popovers for the busy overlay and toasts so they stay above an
open modal, and small Svelte menus for the ribbon dropdowns, the page context menu
and the font list. A converted component keeps its path with a `.svelte` extension.

Completed batches, leaves first. The temporary component adapter was removed in B6b:

1. B1: shared pieces; toasts, busy overlay, welcome screen, status bar, find bar,
   and the XFA warning host. Busy and toast popovers reset the browser's default
   box styles; toast gaps pass clicks through. Page input follows the current
   page without navigating on unchanged blur. Find retains its 150 ms debounce
   on query, options and document revision, plus focus and keyboard navigation.
   Acceptance: `PDF unchanged page-input blur preserves fractional scroll while changes and Enter navigate`,
   `PDF Find wraps narrow controls and preserves keyboard search navigation`,
   `PDF Find searches real text again after query, option and document changes`,
   `PDF busy progress stays above dialogs and cancels the operation`,
   `PDF welcome actions ask the host to create and open documents`,
   `PDF danger button keeps light text in both themes`,
   `mounted XFA host accepts the current save request and removes its modal`.
2. B2: dialogs (modal chrome, form controls, the dialog host, every dialog,
   password and error dialogs). B2a converts the first 23 dialogs and their shared
   controls; B2b completes the remaining dialog chrome. Native modals
   preserve accessible descriptions, autofocus, launcher focus restoration and
   dismissal on Escape, close-button or backdrop clicks (not padding clicks).
   Password/Error dialogs use the native top layer so they cover an open modal.
   Acceptance: `PDF modal closes on Escape, the close button and a backdrop click but not on its padding`,
   `PDF modal focuses its first control and returns focus to the launcher on close`,
   `PDF insert dialog inserts blank pages and selected file pages with undo`,
   `PDF compare dialog reports real page differences and switches previews`,
   `PDF measure dialog calibrates points and saves an undoable measurement`,
   `PDF batch dialog reorders files and exports processed PDFs`,
   `PDF sign dialog loads an ID with Enter and certifies the document`,
   `PDF password dialog retries an encrypted file and error dialog dismisses its message`.
3. B3: side panels (the left panel and its five panels, the properties panels).
   Keep thumbnail render queues and bitmap release, page selection and reordering,
   bookmark scan cancellation, annotation/form edits and mobile properties focus.
   The page action menu uses an auto popover, viewport-clamped pointer or anchor
   positioning, enabled-item keyboard navigation and focus restoration on close.
   Acceptance: `PDF action menu moves through enabled items with arrow keys and runs the chosen one`,
   `PDF action menu closes on Escape and returns focus to its launcher`.
4. B4: ribbon and toolbar (buttons, menus, File menu, font list, tabs, toolbar hooks).
   Use native popovers for action menus and the font picker, sharing start-aligned,
   viewport-clamped positioning and restoring trigger focus on close. Preserve
   the contextual Edit tab, collapsed command state, selection actions and AI entry.
   Acceptance: `PDF font picker closes on Escape before editor shortcuts and restores trigger focus`,
   `PDF ribbon action menu keeps trigger state and keyboard dismissal`.
5. B5: page stage and its overlays (text, annotation, form, link, find and draw
   layers, page view and stage, the text and image editing overlays, marquee).
   B5a converts the six page layers; B6a removes their temporary wrappers. Form
   drafts keep their field identity, async commit ordering and
   focus registration; selection and stamp guards still reject stale documents.
   Acceptance: `PDF page links preserve zoomed hit boxes and navigate their targets`,
   `PDF find highlights follow the current hit and page zoom`,
   `PDF annotations move, resize and edit with undo through page hit boxes`,
   `PDF drawing previews commit shapes and ink and finish polygons from the keyboard`,
   `PDF form choices and text drafts retain their values through field refreshes`.
   B5b preserves text caret painting, IME commits, repaint masks, wrap timing,
   spellcheck and drag gestures. Image pointer capture replaces `react-rnd`,
   keeping four corner handles, parent bounds and the separate minimum hit area.
   B6a removes the temporary overlay entries; clipboard listeners expose a plain
   cleanup function.
   Acceptance: `PDF text overlay commits IME once and restores real PDF text through undo and redo`,
   `PDF text overlay preserves caret focus and live spellcheck while blocking native formatting and history`,
   `PDF text overlay keeps its typing mask until the painted page catches up`,
   `PDF marquee selects intersecting text and an empty gesture preserves the selection`,
   `PDF annotation outline explains uneditable text at rotated bounds and switches language live`,
   `PDF image cancellation releases capture and restores the uncommitted preview`,
   `PDF text overlay remeasures its width when document fonts finish loading`,
   `PDF text overlay follows the document spellcheck language on a live UI switch`.
6. B6a converts `PageView`, `PageStage` and `CommentedPageStage`, removes the
   temporary layer and editor-overlay entries. Preserve bitmap queue priorities,
   120 ms zoom debounce, repaint counters, virtualization, facing-page geometry,
   reading-position restore, pointer cancellation and comment/decorations guards.
   Native decoration reads retain their document, page index, revision, active,
   editing and tool dependencies; unrelated store updates do not repeat them.
   Existing stage, comment, decoration and reading-control tests mount Svelte.
   Acceptance: `PDF stage wheel zoom keeps the old bitmap until repaint and releases offscreen canvases`,
   `PDF decoration native reads ignore unrelated store updates and follow page revisions`.
7. B6b: `App.svelte` mounts directly from `web/index.ts`. Plain shortcut listeners
   return cleanup functions, installed while the root or editing session is active.
   Stores use `zustand/vanilla`; the adapter and all PDF React dependencies are removed.
   (2026-11-20: the stores keep their `getState`/`setState`/`subscribe` shape but hold
   their state in a `$state.raw` rune, `apps/pdf/src/app/stores/store.svelte.ts`;
   components read `store.current` reactively, and zustand is gone.
   Acceptance: `PDF store merges, replaces and notifies like before`,
   `PDF store current is reactive and getState is not tracked`.)
   Capture-phase keydown and beforeinput still block editing during text-font loads.
   Acceptance: `PDF root blocks keys and beforeinput while text fonts load and resumes afterward`,
   `PDF root installs editing shortcuts only while editing and removes them on disposal`.

All new chrome uses shared theme tokens; page content, signature pixels and
separator strokes retain document colors in both themes. New strings require a
delegated Sol 6.1 high translator with the English source, i18n glossary and
placeholder rules; the coordinating model neither writes nor reviews translations.
No runtime font/CDN requests are added. AI remains hidden until a configured
provider exists and sends no request before an explicit user action.

Copied GenOffice algorithms retain Apache-2.0 and a `Modified by GladOffice.` line;
original GladOffice code is Apache-2.0 too. Existing PDF editor and Stirling MIT notices remain.
Implementation handoffs identify copied assets/code for the integration owner to
record in `ASSET-MODIFICATIONS.md`. No retained upstream engine package needs
modification for this plan.

## File ownership and batches

The owner names below are implementation roles, not assignments already made.
One agent owns each role in its own worktree. Workers can proceed in parallel on
their exclusive files; they supply exact mount/prop patches to the integration
owner. Existing shared files are never edited concurrently.

**Integration owner I** exclusively owns `app/App.svelte`, `web/index.ts`,
`web/platform.ts`, `app/hooks/fileActions.ts`, `app/stores/{viewStore,uiStore}.ts`,
`app/components/dialogs/Dialogs.svelte`, `app/components/ribbon/{Ribbon,FileMenu}.svelte`,
all existing `app/components/ribbon/tabs/*.svelte`, and `app/components/stage/PageView.svelte`.
I also owns the narrow shell changes listed in P01, the PDF Svelte config,
and any package export addition. Existing CSS integration is I's responsibility;
feature workers use separate PDF-local token-based styles. `documentStore.ts`,
`runDocumentOp.ts`, `saveDocument.ts` and `editorSession.ts` remain shared authority:
only I changes them after a feature test demonstrates an indispensable fix.

The following new test paths are under `apps/pdf/tests`; new browser paths are
under `e2e/web`. Existing shared browser specs need not be edited by feature workers.

### P00 — component and host prerequisite, owner I

The root now mounts Svelte directly; the temporary adapter is removed.
`apps/pdf/vitest.config.ts` and PDF typechecking compile/check real Svelte components.
Do not deep-proxy opaque document or PDFium identities. Add a framework-free
`@gladoffice/ui/cutout` subpath in `packages/ui/package.json` for the existing pure
module if no equivalent export has been added by then. Do not import the shared
React barrel just to reach that function.

Acceptance in **new** `app/svelte-feature.test.ts`:

- `PDF feature props preserve raw document identity across live language updates`
- `PDF feature unmount disposes its Svelte instance and pending callbacks`

This prerequisite does not count as one of the 28 features.

### P01 — new PDF and regional glyph preference, owner I

Two sequential commits: PDF-030, then PDF-051. Own the existing File menu, host
entry and file actions listed above. For New, use shell `context.openNew` rather
than the current `openFile` path that exports a generated file when a PDF is
already open. The shell owner changes the PDF branch of
`apps/web/src/components/{Home,CommandPalette}.svelte` and, if needed, the existing
`apps/web/src/lib/workspace.svelte.ts` new-tab route; preserve Open as a separate
command. Create blank bytes with the current engine and ensure the resulting tab
has a usable document and initial Save As behavior. Route Ctrl/Cmd+N through the
host's active-editor command handling where the browser delivers it. A browser
may reserve its New Window shortcut, so the visible File command is mandatory
and desktop shortcut verification remains part of phase 10.

Revision (2026-10-11): File ▸ New, Welcome ▸ New and Ctrl/Cmd+N no longer send
generated bytes through `context.openNew`, which named the tab "Untitled.pdf" and
marked it unsaved. They ask the shell for a new PDF document (the
`gladoffice-new-request` event Docs also uses), so the tab is the same clean
"Untitled PDF" that Home ▸ New PDF opens, and the editor creates its blank page on
mount. `openNew` remains the route for derived output (split, extract, AI output),
which starts unsaved.

For CJK, add **new** `app/preferences/cjk-region.ts` and
`web-svelte/CjkRegionMenu.svelte`. Preserve automatic UI/browser-language choice
when no override exists; an explicit SC/TC/JP override wins until changed and
survives a live UI language switch and reopen. Reuse the existing font cache,
checksum, retry and regional glyph machinery. Do not rewrite already embedded
glyphs merely because the preference changes.

Acceptance in **new** `app/pdf-file-commands.test.ts`,
`app/cjk-preference.test.ts`, and `pdf-file-commands.spec.ts`:

- `PDF New asks the shell for a new document without replacing the dirty source`
- `PDF empty islands initialize editable blank documents`
- `PDF delivered New shortcuts use the same document creation action`
- `PDF explicit CJK preference survives language changes and reinitialization`
- `PDF automatic CJK preference follows UI and browser language`

### P02 — sidebar, night display and ribbon collapse, owner V

Three commits, one owner. Exclusive existing file:
`app/components/panels/LeftPanel.svelte`. Add **new**
`app/preferences/view-preferences.ts`, `web-svelte/SidebarResize.svelte`,
`web-svelte/ViewControls.svelte`, and `web-svelte/view-controls.css`.
I wires store, ribbon and page-canvas classes. Reuse current panel contents.
Provide pointer and keyboard resizing, cancel/cleanup, storage failure handling
and viewport clamping. Night mode applies to page rendering, not chrome, print,
download, text extraction or stored annotation colors. Collapse preserves the
active tab and drafts; choosing another tab exposes its controls.

Acceptance in **new** `app/view-preferences.test.ts`,
`app/svelte-view-controls.test.ts`, and `pdf-view-controls.spec.ts`:

- `PDF sidebar resize is keyboard accessible, clamped and restored after reopen`
- `PDF night display leaves saved bytes and printed page pixels unchanged`
- `PDF active-tab click collapses and restores the ribbon without losing its command state`

### P03 — facing layout, navigation and reading position, owner S

Three dependent commits: row geometry, keyboard routing, then persistence.
Exclusive existing files: `app/components/stage/PageStage.svelte`,
`app/components/panels/PagesPanel.svelte`, `app/hooks/keyboardShortcuts.ts`.
Add **new** `app/view/{spread,keyboard-navigation,reading-position}.ts`.
I wires store and controls. Facing layout measures both page widths and the taller
page per row, updates fit/virtualization/scroll targets, and shares geometry with
persisted positions. Keep PDF-space hit testing local to each page.

Use `OfficeFile.id`, not filename or a temporary PDFium handle, for persisted
reading state; saving/replacing bytes must not reset that identity. Restore only
after document and viewport geometry are ready, clamp after page deletion, flush
on disposal, and bound storage. Shortcuts must ignore editable controls, IME,
modal dialogs and editor-owned keys; never steal Space from a focused button.

Acceptance in **new** `app/spread.test.ts`, `app/pdf-navigation.test.ts`,
`app/reading-position.test.ts`, and `pdf-reading.spec.ts`:

- `PDF facing view shares mixed-size row geometry with fit and page coordinates`
- `PDF navigation steps facing rows and respects form, text editor and dialog focus`
- `PDF facing controls keep second-page rectangle tools and navigation on their own page`
- `PDF reading position restores a stable identity and flushes the final scroll without dirtying content`
- `PDF reading fit mode restores after measurement and survives byte replacement and page deletion`
- `PDF reading state survives save, clamps deleted pages and tolerates corrupt or full storage`

### P04 — generated heading outline, owner O

Exclusive existing file: `app/components/panels/BookmarksPanel.svelte`.
Add **new** `engine/pdfium/heading-lines.ts` and
`app/navigation/heading-outline.ts`. Reuse `withTextPage` and PDFium character/font
geometry; do not instantiate the whole text editor to scan headings. Preserve
actual bookmark CRUD and prefer embedded bookmarks when present. A generated
outline is read-only navigation, does not add bookmarks or dirty the PDF, and is
invalidated after relevant text/page changes. Adapt legacy bounded scans and
heuristics; stop work on document change/disposal.

Acceptance in **new** `engine/heading-lines.test.ts`,
`app/heading-outline.test.ts`, and `pdf-heading-outline.spec.ts`:

- `PDF bookmark fallback navigates to heading geometry without changing document bytes`
- `PDF heading outline ignores repeated headers and ambiguous size distributions`
- `PDF embedded bookmarks win and stale heading scans cannot replace a new outline`

### P05 — beside-page comment threads, owner C

Add **new** `app/annotations/{comment-threads,note-margin-layout}.ts`,
`web-svelte/CommentMargin.svelte`, and `web-svelte/comment-margin.css`.
I mounts the margin from PageView and forwards stage geometry from P03; C supplies
the narrow integration patch. Current CommentsPanel remains a view of the same
annotation records. Use persistent annotation names and `/IRT`, current coordinate
conversion, and `annotationActions`; do not duplicate PDF date or save code.
Keep the active thread/draft anchored while neighboring cards avoid overlap.
Zoom, rotation, facing view, scrolling, language changes and sidebar selection
must preserve draft/focus and leader-line alignment.

Acceptance in **new** `app/comment-margin-layout.test.ts`,
`app/svelte-comment-margin.test.ts`, and `pdf-comment-margin.spec.ts`:

- `PDF comment cards align with page pins and avoid overlap while the active draft stays anchored`
- `PDF margin and sidebar edit the same saved thread with reply and delete undo`
- `PDF comment drafts and leader lines survive zoom, facing view and live language changes`

### P06 — image crop, cutout and opacity, owner M

Three commits sharing one image-session adapter. Exclusive existing files:
`app/editor/hooks/{useSelectionActions,useToolbarController}.ts` and
`app/editor/components/ImageHandle.svelte`. Add **new**
`app/editor/image-edit-session.ts`, `engine/text/util/image-bake.ts`,
`web-svelte/{ImageCrop,ImageCutout,ImageOpacity}.svelte`, and
`web-svelte/image-edits.css`. A necessary composite command belongs to M in a
**new** `engine/text/commands/CropImageCommand.ts`; reuse existing
`ReplaceImageCommand`, matrix operations and `CompositeCommand` where sufficient.
I adds the contextual Edit commands.

Read original pixels once and keep previews reversible. Crop changes both the
kept pixels and placement using the full affine transform, including rotation,
reflection and nested images; the legacy axis-aligned helper alone is insufficient
for the current engine. Cutout uses the shared edge-connected flood fill and
tolerance. Opacity multiplies original alpha, never the previous preview. Capture
the document and image before decoding; accept a commit only for that live target.

Acceptance in **new** `engine/image-bake.test.ts`,
`app/image-edit-session.test.ts`, `app/svelte-image-edits.test.ts`, and
`pdf-image-edits.spec.ts`:

- `PDF crop keeps source pixels under the full affine placement`
- `PDF crop handles and Enter apply one edit while Escape cancels without mutation`
- `PDF cutout removes only edge-connected background at the selected tolerance`
- `PDF opacity previews multiply original alpha without compounding`
- `PDF image pixels and placement survive save and reopen`
- `PDF image tools reject stale selection document source permission and disposal`

Retain `ReplaceImageCommand.test.ts` assertions for z-order, exact matrix, failure
atomicity, detached-object lifetime and redo reuse; add real PDF saved-render
coverage rather than relying only on mocked pointer calls.

### P07 — signature image cleanup and field placement, owner F

First commit cleanup; second targeted field placement. Exclusive existing files:
`app/components/dialogs/QuickSignDialog.svelte` and
`app/components/stage/FormLayer.svelte`. Add **new**
`app/forms/signature-placement.ts`, `engine/pdfium/visual-signatures.ts`,
`web-svelte/SignatureImageOptions.svelte`. F also owns P08 so field rendering and
focus changes cannot race another worker. I wires the target-carrying dialog entry.

Reuse RGBA decode and stamp creation. Fit an image/drawn/typed signature into the
captured empty field, preserving aspect ratio and margin. Associate the visual
stamp with its field across save/reopen so moving a nearby stamp cannot change
which field it belongs to. A signed digital field and a read-only field cannot be
overwritten. Do not create a cryptographic `/V` from a visual mark.

Acceptance in **new** `engine/visual-signatures.test.ts`,
`app/signature-placement.test.ts`, and `pdf-visual-signatures.spec.ts`:

- `PDF signature cleanup removes white paper while preserving transparent dark ink`
- `PDF empty signature field placement fits and preserves its explicit association`
- `PDF visual signatures never overwrite or complete a digital signature`

### P08 — field navigation, completion and flat-form marks, owner F

Three commits after the P07 field contract. Exclusive existing file in addition
to FormLayer: `app/forms/formActions.ts`. Add **new**
`app/forms/{field-navigation,required-fields,static-form-marks}.ts` and
`web-svelte/FormFillControls.svelte`. I wires the Forms ribbon and mark tool.
Read current values through existing field actions, including validation scripts;
commit or reject the focused draft before Finish reports success. Count logical
required fields once, aggregate radio groups, skip read-only/nonfillable fields,
and focus/scroll the first missing widget. Use current certificate information
for digital-signature completion; a visual mark alone remains insufficient.
Flat-form marks use the existing image/stamp placement and selection pipeline.

Acceptance in **new** `app/field-navigation.test.ts`,
`app/required-fields.test.ts`, `engine/static-form-marks.test.ts`, and
`pdf-form-completion.spec.ts`:

- `PDF Previous and Next field wrap through document order and focus a virtualized target with progress`
- `PDF Finish reports each empty required field once and focuses the first missing field`
- `Finish awaits a blur validation and rejects the script-rejected draft without changing history`
- `PDF Finish aggregates radio groups across pages and checks actual selections`
- `visual marks and arbitrary signature values never satisfy required digital signatures`
- `flat-form stamps use ordinary annotation history for exact undo`

### P09 — XFA notice and save warning, owner R

Add **new** `app/forms/xfa-warning.ts` and `web-svelte/XfaWarning.svelte`.
Detection lives in `engine/pdfium/xfa.ts` (`detectXfaForm`); the legacy
`documentRisks.ts` save-risk detector had no caller and was deleted on 2026-10-11. I wires open/save lifecycles
in the real web mount, including user save versus background recovery; warnings
must not spawn dialogs during recovery. Detect through PDFium, not a raw `/XFA`
substring that could occur in page text. Present the translated AcroForm-only
limitation on open and the applicable data-loss warning before user persistence;
keep cancellation and accepted saves in the shell's existing flow.

Acceptance in **new** `app/xfa-warning.test.ts` and `pdf-xfa-warning.spec.ts`:

- `PDF XFA open notice appears once per logical document and survives rewritten bytes`
- `ordinary AcroForms save without a notice`
- `PDF user save requires a current explicit confirmation and cancellation preserves bytes and dirty state`
- `PDF background recovery never opens or waits for an XFA confirmation`

### P10 — reverse page order, owner G

Exclusive existing file: `app/document/pageActions.ts`; G retains it through
P11–P13, in separate commits. Add `reverse` using `reorder`; I wires Layout.
Add **new** `app/reverse-pages.test.ts` and `pdf-reverse-pages.spec.ts`:

- `PDF Reverse reverses every page once while retaining bookmark and link targets`
- `PDF Reverse undo restores the original order and flushed text edits`
- `PDF Reverse works in a protected PDF, whose password, bookmarks and links stay`

The restriction on encrypted documents was lifted in the app on 2026-12-24 (pdf-page-tools.md).
See the compatibility boundary below.

### P11 — scale all pages, owner G

Add **new** `engine/pdfium/page-size.ts`,
`web-svelte/PageSizeDialog.svelte`, `engine/page-size.test.ts`, and
`pdf-page-size.spec.ts`. Reuse PDFium content/annotation transforms and boxes;
port the legacy paper presets and rotation/centering math, not its `pdf-lib`
dependency. I wires the dialog. Validate before mutation and commit one history
entry, preserving editable vector content, widgets, annotations and page links.

- `PDF paper size scales and centers mixed rotated pages including nonzero box origins`
- `PDF paper size transforms widget and annotation geometry with the page content`
- `PDF paper size survives save and reopen with searchable text and exact undo`

### P12 — N-up output, owner G

Add **new** `engine/pdfium/nup.ts`, `web-svelte/NupDialog.svelte`,
`engine/nup.test.ts`, and `pdf-nup.spec.ts`. Reuse page XObject import and matrix
APIs; evaluate `FPDF_ImportNPagesToOne` against the full contract before selecting
it. Legacy allows 2–16 pages, two traversal directions and separators; its 2-up
sheet swaps the first displayed page dimensions. Preserve vector/searchable
content and visible annotation/widget appearances. Use the generated-document
host route from P01 for output, keeping source edits intact. Do not silently
substitute a download for opening the resulting PDF.

- `PDF N-up places 2 through 16 source pages in the selected traversal order`
- `PDF N-up handles blank, mixed-size and rotated pages and a partially filled last sheet`
- `PDF N-up separators survive saving as document vector strokes`

### P13 — split each page into a grid, owner G

Add **new** `engine/pdfium/split-grid.ts`,
`web-svelte/SplitGridDialog.svelte`, `engine/split-grid.test.ts`, and
`pdf-split-grid.spec.ts`. Reuse `importPages`, page boxes and current PDF saving.
Duplicate/crop pages instead of rasterizing them. Keep this command visibly
distinct from the existing range/file Split dialog; output opens through P01.

- `PDF grid split produces 2, 4 or 9 pages per source page in displayed reading order`
- `PDF grid split maps rotated offset crop boxes without losing vector text`
- `PDF grid split opens its result while retaining the edited source document`

### P14 — select and remove applied decorations, owner D

Exclusive existing files: `engine/pdfium/decorations.ts` and
`app/components/dialogs/{WatermarkDialog,HeaderFooterDialog}.svelte`.
Add **new** `engine/pdfium/decoration-groups.ts`,
`app/document/decoration-actions.ts`, and
`web-svelte/DecorationSelection.svelte`. I mounts selection from PageView.
Give inserted watermark/header/footer objects explicit group identity before
generation; PDFium object marks are available in the installed binding. First
prove those marks survive content generation and `replaceBytes`. Use that identity
to remove the selected group while preserving later unrelated text or drawings.
Keep the current vector/CJK decoration output; do not regress to legacy full-page
raster stamps merely to obtain selection.

The parity minimum is selecting/removing the set applied in the current editing
session, as demonstrated by legacy unsaved `stampPreview`. The new engine's
immediate byte commits mean transient object pointers are insufficient even for
that minimum. Persisted marks should also make GladOffice-created groups selectable
after reopen; verify that behavior explicitly. Do not infer that arbitrary
unmarked imported text is a watermark and delete lookalike document content.

Acceptance in **new** `engine/decoration-groups.test.ts`,
`app/decoration-selection.test.ts`, and `pdf-decoration-removal.spec.ts`:

- `PDF applied watermark and header-footer groups can be selected and removed after later edits`
- `PDF decoration removal undo restores only the removed group and preserves unrelated content`
- `PDF saved GladOffice decoration identity survives reopen and cannot match unmarked body text`

### P15 — AI panel, selection actions, presets and tools, phase 9b owner A

Keep four ledger items; split implementation into three commits or smaller:
P15a panel/scope (152), P15b popover/presets (153/154), P15c operations (155).
Add **new** `web-svelte/{AiPanel,AiAskPopover}.svelte` and
`app/ai/{pdf-capabilities,selection-scope,presets,tools}.ts`.
I wires live provider capability and panel slots; phase 9b owns shared provider,
agent surface and runtime. Reuse `packages/{agent-core,ai-provider,ai-web}` where
applicable after their phase 9b contracts are fixed. No new PDF-owned provider
settings store, cloud service or automatic requests.

Map read/search/navigation to existing text/navigation helpers; annotation and
reply tools to `annotationActions`; field tools to `formActions`; page tools to
`pageActions`; text/image tools to the editor command model; decorations/metadata
to their current document operations. Reuse P06/P08/P11–P14 for the newly restored
manual capabilities. Validate tool inputs, permissions and document identity, and
keep atomic undo. Legacy tool code is a behavior/schema reference, not a backend
that can be copied intact: it expects PDF.js, old pending edits and IPC operations.

Acceptance in **new** `app/pdf-ai-tools.test.ts`,
`app/svelte-pdf-ai.test.ts`, and `pdf-ai.spec.ts`, using a fake configured provider:

- `PDF entry gates visibility through the shell AI availability`
- `PDF native selection Ask AI preserves captured text after focus without sending`
- `PDF preset opening prepares nothing remotely and an explicit preset sends once`
- `PDF agent reads and mutates real documents through the manual operations`
- `PDF agent stops a run when the source is replaced`

## Parallel order and acceptance gates

P00 precedes component mounting. P01–P02, P04–P06, P09, P10 and the pure portions
of P07 can proceed on disjoint files once I owns integration. P03 owns stage
geometry; P05 waits for its agreed margin coordinates before mounting. P07 then
P08 share F's field files. G serializes P10–P13. D can develop P14 separately,
then integrates after stage selection contracts stabilize. I integrates one
feature commit at a time; language work runs independently through the required
translator. P15 remains phase 9b and does not delay the other 24 items.

Every implementation starts with its detailed spec and failing behavior tests.
Use pure tests for geometry/state, real component tests for focus/drafts/language,
and browser tests that invoke the actual command and inspect saved PDF output.
Mock clipboard/provider/file-picker boundaries when needed, not the editing
operation being accepted. Engine tests must reopen output and inspect page count,
text, relevant objects, geometry or rendered pixels. Preserve the existing 22
browser flows; a newer feature name is not evidence that an older flow regressed
or that a new gap has closed.

Each batch reports focused test counts, types, lint/format and licensing provenance.
Run one Vitest worker and serial lightweight checks in implementation worktrees.
The integration owner schedules aggregate checks and the shared 4174 browser gate;
no feature worker starts another build/server. Live 21-language coverage must retain
draft values, selection, focus and usable bounded controls. Browser acceptance
starts with one engine and a short failure limit, then covers the other engines.

## Acceptance (2026-10-11)

Browser acceptance of the 28 items through the real shell: open a PDF, act, Save As,
reopen the saved bytes and inspect them with PDFium, plus
Undo and print where the item changes either. Fixtures are generated in the tests.
AI items use a mocked Anthropic endpoint and a fake in-memory key; no request
leaves the machine. New specs are `e2e/web/pdf-acceptance-{view,image,sign,ai,undo}.spec.ts`
with shared readers in `e2e/web/pdf-acceptance-helpers.ts`.

Columns: **Dev** = Chromium on a Vite dev server of this branch; **Prod** = Chromium
on the coordinator's production preview (4174, service worker and hashed assets);
**FF/WK** = Firefox and WebKit on the dev server, new specs only, one worker.
"Proven" means every listed case passes on Prod. A fix made here is in Dev but not
yet in the Prod build; it says so.

| ID      | User-visible behaviour accepted                                                                                         | Browser evidence (`e2e/web/…` › test)                                                                                                                                                                      | Dev | Prod  | FF / WK | Status  |
| ------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- | ------- | ------- |
| PDF-030 | File ▸ New blank PDF opens a clean "Untitled PDF" tab beside a dirty source tab; the page saves and reopens             | `shell-new-pdf` › "New PDF opens a blank page that saves as a PDF"; `pdf-acceptance-view` › "PDF File New opens a blank tab beside a dirty PDF and its saved page reopens"                                 | P   | P     | P / P   | proven  |
| PDF-051 | An explicit SC/TC/JP choice wins over the UI language, embeds that regional font and survives reload                    | `pdf-acceptance-view` › "PDF explicit Japanese glyph forms win over a Chinese UI and survive a reload"; `pdf-mobile` (dialog reachability)                                                                 | P   | P     | P / P   | proven  |
| PDF-055 | Sidebar resizes by keyboard and pointer, clamps, never dirties the file and keeps its width after reload                | `pdf-acceptance-view` › "PDF sidebar resizes by keyboard and pointer, clamps and restores its width after reload"                                                                                          | P   | fail† | P / P   | fixed   |
| PDF-057 | Generated nested heading outline navigates, ignores running headers, writes no bookmarks                                | `pdf-heading-outline` › "PDF generated heading navigation is nested, rejects running headers and leaves saved bookmarks and bytes intact"                                                                  | P   | P     | n/r     | proven  |
| PDF-060 | Facing rows from page one; navigation steps rows                                                                        | `pdf-reading` › "PDF facing rows, safe keyboard navigation and Save As reading restore preserve the source bytes"                                                                                          | P   | P     | n/r     | proven  |
| PDF-061 | Night display inverts the screen only: unchanged saved bytes, white printed paper, persisted preference                 | `pdf-acceptance-view` › "PDF night display inverts only the screen: saved bytes and printed pixels stay unchanged"                                                                                         | P   | P     | P / P   | proven  |
| PDF-062 | Reopen restores page fraction, zoom and facing mode without dirtying                                                    | `pdf-reading` (same case as PDF-060)                                                                                                                                                                       | P   | P     | n/r     | proven  |
| PDF-063 | Arrow keys step pages/rows; editable controls keep their keys                                                           | `pdf-reading` (same case as PDF-060)                                                                                                                                                                       | P   | P     | n/r     | proven  |
| PDF-064 | Active-tab click and toggle collapse the ribbon; tool state kept; another tab expands; persisted                        | `pdf-acceptance-view` › "PDF active-tab click collapses the ribbon, keeps tool state, and the choice survives reload"; `pdf-mobile`                                                                        | P   | P     | P / P   | proven  |
| PDF-077 | Comment cards beside the page, shared thread with the sidebar, reply/delete Undo, drafts survive zoom/facing/language   | `pdf-comment-margin` › all three cases                                                                                                                                                                     | P   | P     | n/r     | proven  |
| PDF-099 | Crop by handles (keyboard), Escape cancels, Apply keeps the region in place, Undo restores, saved and reopened          | `pdf-acceptance-image` › "PDF image crop by keyboard keeps the region in place, Escape cancels and Undo restores"                                                                                          | P   | P     | P / P   | proven‡ |
| PDF-100 | Remove background clears only edge-connected paper; Undo; saved render shows transparency; reopens                      | `pdf-acceptance-image` › "PDF background cutout removes only the edge-connected paper and survives reopen and undo"                                                                                        | P   | P     | P / P   | proven‡ |
| PDF-101 | Image opacity 50 % saves partial alpha, prints faded, Undo restores opaque, reopens                                     | `pdf-acceptance-image` › "PDF image opacity saves partial alpha, prints faded and undoes to opaque"                                                                                                        | P   | P     | P / P   | proven‡ |
| PDF-105 | Black & white makes paper transparent and ink black; saved signature reuse; Undo after Save As; reopens                 | `pdf-acceptance-sign` › "PDF Black & white turns an image signature into transparent black ink that saves, undoes and reopens"                                                                             | P   | P     | P / P   | proven  |
| PDF-106 | Clicking an empty /Sig field fits the signature in the 8 % inset, never sets /V, Undo, association survives reopen      | `pdf-acceptance-sign` › "PDF clicking an empty signature field fits a typed signature inside it without signing it"                                                                                        | P   | P     | P / P   | proven  |
| PDF-113 | Previous/Next wrap through fields with progress, focusing virtualized targets                                           | `pdf-form-completion` › "PDF Previous and Next wrap through virtual fields and Finish saves the committed draft"                                                                                           | P   | P     | n/r     | proven  |
| PDF-114 | Finish focuses the first missing required field, skips read-only, reports completion; values save                       | `pdf-form-completion` (same case as PDF-113)                                                                                                                                                               | P   | P     | n/r     | proven  |
| PDF-116 | Check/cross marks place 24 pt stamps; Undo/Redo; saved; after reopen they move and delete                               | `pdf-form-completion` › "PDF check and cross place ordinary compact stamps that survive save"; `pdf-acceptance-undo` › "PDF check mark undoes, redoes, saves, and after reopening moves and deletes"       | P   | P     | P / P   | proven  |
| PDF-117 | XFA notice on open; user-save warning, cancel keeps the draft, accepted Save As persists it                             | `pdf-xfa-warning` › both cases                                                                                                                                                                             | P   | P     | n/r     | proven  |
| PDF-128 | Reverse saves the reversed document, reopens, Undo restores the order                                                   | `pdf-reverse-pages` › "PDF Reverse saves the reversed whole document and Undo restores its order"                                                                                                          | P   | P     | n/r     | proven  |
| PDF-130 | Paper size scales vector pages, saves searchable, Undo after Save As restores A4                                        | `pdf-page-tools` › "PDF paper dialog saves searchable vector pages at the selected landscape size"; `pdf-acceptance-undo` › "PDF paper size undoes to the original page size after Save As"                | P   | P     | P / P   | proven  |
| PDF-132 | N-up opens vector output in a new tab; the source tab stays clean and unchanged                                         | `pdf-page-tools` › "PDF nup opens vector output in a new tab and retains the source"                                                                                                                       | P   | P     | n/r     | proven  |
| PDF-133 | Grid split opens vector output in a new tab; the source stays                                                           | `pdf-page-tools` › "PDF grid opens vector output in a new tab and retains the source"                                                                                                                      | P   | P     | n/r     | proven  |
| PDF-137 | Applied watermark/header-footer groups select and remove after reopen; Undo restores the same group                     | `pdf-decoration-removal` › all three cases; `pdf-acceptance-undo` › "PDF decoration removal undoes back to the removed group and reopens"                                                                  | P   | P     | P / P   | proven  |
| PDF-152 | No PDF AI control without a provider; it appears live, and disappears live on Forget key                                | `pdf-acceptance-ai` › "PDF suggested prompts are dock chips with a provider, send only on Send and go on Forget"; `agent-dock` › "a PDF chip in the empty dock fills the trusted prompt and Send sends it" | P   | P     | P / P   | proven  |
| PDF-153 | Ask AI on a Select-tool selection; requests carry only the captured text and selection tools after composer focus       | `pdf-acceptance-ai` › "PDF Ask AI on a text selection keeps the captured selection as scope after the composer takes focus"                                                                                | P   | P     | P / P   | proven  |
| PDF-154 | Summarize, Key points, Review summary, Process notes, Fill form send their trusted prompt only on click                 | `pdf-acceptance-ai` (same case as PDF-152); `agent-dock` (Summarize)                                                                                                                                       | P   | P     | P / P   | proven  |
| PDF-155 | Mocked `pdf_notes_add` and `pdf_pages_reverse` edit the document, save, reopen, and Undo run reverts both after Save As | `pdf-acceptance-ai` › "PDF agent tools add a note and reverse pages as undoable edits that save and reopen"                                                                                                | P   | P     | P / P   | proven  |

P = passes; n/r = not run on that engine (existing spec, outside this task's
Firefox/WebKit scope). The production preview served build `c23ffaa26`, which
predates the fix below.

† **PDF-055 fixed in `5fa6f0dda`, pending a rebuild.** An editor frame that mounts
before layout reports `innerWidth` 0; the separator clamped the stored width to
that zero viewport and persisted 0, so a width of 200 px came back as the 120 px
minimum after reload. A zero-width frame is now ignored
(`PDF sidebar keeps the stored width while its frame has no layout width`).
The production run reproduces the bug (expected 200, received 120); Dev,
Firefox and WebKit pass with the fix.

‡ **Undo across Save (decided 2026-10-15; PDF-099/100/101 and every text/image
edit).** Until then Save adopted the written bytes as a new document, which started a
new text/image editor history, so Edit ▸ Undo lost every text and image edit made
before a Save (inherited from the imported PDF editor, `cb677b18:apps/pdf/src/app/hooks/useFileActions.ts`).
Now the saved receipt is handled by whether the document is signed:

- **Unsigned:** while the editor is attached, Save keeps the live document and its
  editor history. `EditorStore.markSaved` marks the save point, the document store
  records the written bytes and name as its file and is clean again. Undo after Save
  reverts the edit in the live document and dirties it; the next Save serialises the
  live document again (a full rewrite, as every unsigned save is). Without the
  editor attached there is no command history, so the saved bytes are adopted as
  before. The screen keeps showing the live document rather than a reopened copy of
  the saved file; both have the same content.
- **Signed:** unchanged. The edits are written as an incremental update (the
  original bytes stay a byte-identical prefix, so the existing signatures still cover
  them), the saved bytes are adopted, and the text/image history starts again. When
  that drops editor steps, an info toast says that text and image edits made before
  the save can no longer be undone (`app.signedSaveUndo`). A save that changed anything
  also says that what was deleted since the signing is still in the file
  (`app.signedSaveKeeps`; `PDF Save of a signed document says that what was deleted stays
in the file, without text history too`; no word of it for an unsigned one: `PDF Save of an
unsigned document says nothing of signed ones, without text history too`). Page, form, annotation,
  decoration and agent operations keep their Undo across Save in both cases.

Replaying commands on a reopened copy, or keeping the original and rebuilding each
save, were rejected: both need a second document and redo work the live document
already holds. Acceptance: `tests/app/save-undo.test.ts` › `PDF Save keeps the text
history of an unsigned document so Undo after Save restores the text and the next
Save writes it`, `PDF Save of a signed document appends an incremental update,
restarts the text history and says so`, `PDF Save of a signed document without text
history shows no notice`; `e2e/web/pdf-acceptance-undo.spec.ts` › `PDF text edit
undoes after Save and the next Save writes the original text`.

Runs on 2026-10-11 (one worker, no retries):

- Chromium, dev server, existing `pdf-*` + `shell-new-pdf` before the new specs:
  60 passed, 1 failed (`pdf-form-scripts`, not one of the 28) while other
  workers' browser jobs loaded the machine; it passes when rerun alone on the dev
  server and passes on Prod.
- Chromium, Prod (`c23ffaa26`), all `pdf-*` (16 new, 59 existing) +
  `shell-new-pdf` (2): 76 passed, 1 failed, 12.1 min. The failure is the PDF-055
  case above (expected 200, received 120). `agent-dock` › "a PDF AI action opens
  the dock and its trusted preset sends" (cited for PDF-152/154) also passes on Prod.
- Chromium and Firefox, dev server, new specs: 32/32 (16 each), 4.6 min.
- WebKit, dev server, new specs: 16/16, 2.8 min.

Observations, not failures: File ▸ New blank PDF names its tab `Untitled.pdf` and
marks it unsaved, while Home ▸ New PDF names it `Untitled PDF`. A check or cross
mark is a Stamp annotation, so the comment margin also lists it as a `(no text)`
card.

## The other 18 ledger entries are evidence work

These are outside the 28-feature implementation count. Audit their actual assertions
before adding tests or updating the separate ledger; do not rebuild working features.

| IDs                | Existing source/test evidence and remaining direct evidence                                                                                                                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 040                | Shell `recovery.ts`, `tests/recovery.test.ts` and capture tests already cover queue ordering. Add actual PDF edited-byte crash recovery and clean/dirty restoration, not another fake recovery queue test.                                                                                         |
| 042                | OS association belongs to desktop/platform phase 10. Browser file opening is not an OS Open-with test. HANDOVER records the desktop-entry rebuild still pending.                                                                                                                                   |
| 047                | Shell Home owns recents/open/drop; PDF Welcome owns New/Open in an empty tab. `pdf-shell-lifecycle.spec.ts` tests recents and tab retention. P01 covers the missing New route; retain a direct drop/welcome flow rather than reinstating a second recents store.                                   |
| 049                | The suite owns the PWA update prompt. Require an actual update lifecycle check with a PDF edit preserved; do not add a second PDF updater.                                                                                                                                                         |
| 059                | `pdf-open.spec.ts` already asserts total count and that clicking the second thumbnail updates the page input to 2. Add direct page-input edits, invalid input, boundaries and page-count updates rather than repeat thumbnail navigation.                                                          |
| 068                | `keyboardShortcuts.ts` implements selected-page-text copy. Add clipboard output and editable-field focus assertions; a find/search test is not copy coverage.                                                                                                                                      |
| 069, 070           | `pdf-convert.spec.ts` explicitly presses Ctrl/Cmd+P, opens Print, invokes print and asserts two page images. PDF-070 already has direct browser evidence in source; no duplicate shortcut test is needed. Extend PDF-069 with current/custom output-page assertions; default all-pages is covered. |
| 079, 080           | `AnnotationProperties.svelte` and current color controls exist; `pdf-review.spec.ts` changes note contents and saves. It does not exhaust stroke/fill/opacity/width/size or the picker choices. Test the resulting annotation values.                                                              |
| 089, 090           | Text move/delete commands and editor interaction exist. Current `pdf-edit.spec.ts` proves replacement/redaction, not these two actions; add saved text/geometry plus undo.                                                                                                                         |
| 093, 094, 095, 098 | Existing insert, image handles, matrix/transform and delete commands are separate from P06's new pixel edits. Add real image-object save/undo routes rather than accepting `ReplaceImageCommand` mock tests as complete UI evidence.                                                               |
| 103, 104           | `pdf-review.spec.ts` already types and places a visual signature and verifies a saved stamp. Draw/image/color plus saved-signature reuse/delete still need direct assertions; combine with P07 fixtures without confusing them with digital signing in `pdf-signatures.spec.ts`.                   |

## Dependencies and genuine unresolved risks

There is no external credential or owner drop decision needed to begin P00–P14.
The following are concrete engineering prerequisites, not reasons to reduce scope:

1. **Blank and generated-file routing.** Current PDF `openFile` deliberately exports
   a generated file when a document is already open; current Home/palette PDF
   actions open a picker. P01 must establish new-tab routing before P12/P13 can
   claim their existing source stays open and their result opens for editing.
2. **Svelte test/type support.** Complete: local tests and typechecking compile
   Svelte components, including the root. Keep config/package edits narrowly owned.
3. **Encrypted reverse boundary.** `engine/pdfdoc/reorder.ts` explicitly rejects
   encrypted PDFs, while other current operations support encrypted files.
   GenOffice's encrypted documents were view-only, so this is not evidence that
   the requested reverse command requires a new encryption engine. P10 must
   retain the existing safe failure and explain the inherited limitation without
   disabling other editing or silently removing security. Extending encrypted
   reorder would require a separately tested page-tree/security implementation;
   it is not a blocker for restoring the legacy reverse command.
4. **PDFium composition fidelity.** The installed `@embedpdf/pdfium` declarations
   expose `FPDFPage_TransFormWithClip`, `FPDFPage_TransformAnnots`, page XObject
   APIs, `FPDF_ImportNPagesToOne` and object marks. Binding availability is not
   evidence of correct widget/annotation appearances, rotated crop handling or
   mark persistence. P11–P14 start with saved-output fixtures before UI work.
   N-up page embedding must not silently omit visible annotations/forms; grid
   splitting and scaling must preserve their applicable geometry and content.
5. **Signature semantics.** Current form inventory exposes field type/value but
   visual association and targeted placement still need design/tests. Preserve
   existing certificate verification and never equate a drawn mark with digital
   signing. The legacy tests provide association and fit cases to adapt.
6. **XFA warning lifecycle.** Detection exists, but the real shell save/recovery
   boundary must be involved. A dialog shown only from the PDF File button would
   miss the shell shortcut and save route. Use the existing background-capture
   distinction and test cancellation through the actual host handle.
7. **Phase 9b runtime.** Four AI items depend on the shared BYOK panel/agent
   capability contract. Their manual operations can be implemented first; no real
   provider calls are needed for acceptance. Legacy stubs do not constitute
   implementation of advertised tools.

Optional OCR in scanned PDF-to-Office conversion and duplicate Noto CJK assets
remain separate work in `TODO.md`. They are neither hidden prerequisites for these
28 items nor completed by restoring the CJK preference.
