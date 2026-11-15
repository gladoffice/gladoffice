// SPDX-License-Identifier: Apache-2.0

/**
 * Small shared modules that the shell and every first open load, kept in the `svelte` chunk
 * instead of a tiny chunk of their own (docs/spec/quality.md, Budgets): the gentle scroll,
 * the yield to the main thread, the Trusted Types policy (`svelte-html`), the worker task
 * runner the Audio, Music and Image editors open with (about 1 KB) and the menu placement
 * every right-click menu uses (about 3 KB, the shell's tab menu included). Each has no
 * imports, so it takes nothing else into that chunk. No editor code, and nothing the shell
 * does not need at once: that chunk is in the shell's initial JavaScript.
 */
export const sharedHelpers =
  /\/packages\/(?:ui\/src\/(?:scroll-into-view|menu-position)|platform\/src\/(?:yield-to-main|trusted-types|worker-task))\.ts$/

/**
 * The reuse helpers that the editors' openings share, each well under 1 KB: markup escaping
 * and base64 (`@gladoffice/platform/escape`, `/base64`), the lazy agent surface, the "does
 * the user type here" check (`@gladoffice/ui/editable-target`), the viewers' lazy
 * dictionaries (`@gladoffice/i18n/lazy-strings`), and the loader of parts used on first
 * use (`@gladoffice/ui/svelte/lazy-part`, Docs and the artboard editor) with the toast bus
 * it reports to (`@gladoffice/ui/toast-bus`, which Docs and Sheets open with), and the
 * preset shape path data (`@gladoffice/ui/shape-path`) that Docs' shapes and the Sheets
 * shape gallery share, and the linked-tab opener of Docs' and Sheets' pictures
 * (`@gladoffice/ui/linked-picture`, on use), and the Roman and letter numbering
 * (`@gladoffice/i18n/numbering`) that Docs and the design editor open with, and the modal
 * dialog action (`@gladoffice/ui/modal`, with the Tab wrap it uses) every editor's
 * dialogs share, the hex and HSL colour helpers (`@gladoffice/ui/color`), and the face
 * loader from font bytes (`@gladoffice/fonts/face`, Docs and the PDF editor). Each was, or would be, a tiny chunk of its own (one request more in many
 * first opens); in the `svelte` chunk they cost the shell's first load 0.7 KB Brotli it
 * does not use. They join the `FileMenu` chunk, which every first open but
 * Design's and Slides' loads anyway and the shell does not (config/shared-library-chunk.ts).
 * Design and Slides load the chunk too since the loader of first-use parts joined. None
 * imports anything but Svelte, `@gladoffice/i18n`, the toast bus and the Tab wrap.
 */
export const editorHelpers =
  /\/packages\/(?:ui\/src\/(?:editable-target|toast-bus|shape-path|linked-picture|modal|dialog-tab|color|svelte\/lazy-part\.svelte)|platform\/src\/(?:escape|base64|lazy-agent-surface)|i18n\/src\/(?:lazy-strings|numbering)|fonts\/src\/face)\.ts$/

/**
 * The design editor's capability registry (about 1 KB, docs/spec/architecture.md, Artboard
 * capabilities) and its id helper (about 0.2 KB), kept in the `export-fonts` chunk, which
 * Design's and Slides' openings load anyway, instead of a tiny chunk of their own: the
 * island's entry, the template shelf, file thumbnails and the editor's own chunks share
 * the registry, and the id helper leaves the editor's factory chunk once the chart renderer
 * is imported from the island's entry, where no editor code is loaded yet. Neither imports
 * anything (types only), so they take nothing else into that chunk; never the `svelte`
 * chunk, which would put editor code in the shell's initial JavaScript.
 */
export const artboardShared = /\/packages\/artboard\/src\/(?:host\/capabilities|utils\/id)\.ts$/

/**
 * `@gladoffice/ui`'s shape gallery and shape clip paths as one chunk: Sheets opens with both
 * and Docs loads both on use (its Insert tab), so one request instead of two
 * (docs/spec/quality.md, Budgets). Only these two modules: what they import stays where it is.
 */
export const uiShapes = /\/packages\/ui\/src\/shape-(?:clip|library)\.ts$/
