// SPDX-License-Identifier: Apache-2.0

/**
 * Small shared modules that the shell and every first open load, kept in the `svelte` chunk
 * instead of a tiny chunk of their own (docs/spec/quality.md, Budgets): the gentle scroll,
 * the yield to the main thread, the Trusted Types policy (`svelte-html`), the worker task
 * runner the Audio, Music and Image editors open with (about 1 KB) and the menu placement
 * every right-click menu uses (about 3 KB, the shell's tab menu included). Each has no
 * imports, so it takes nothing else into that chunk. No editor code: that chunk is in the
 * shell's initial JavaScript.
 */
export const sharedHelpers =
  /\/packages\/(?:ui\/src\/(?:scroll-into-view|menu-position)|platform\/src\/(?:yield-to-main|trusted-types|worker-task))\.ts$/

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
