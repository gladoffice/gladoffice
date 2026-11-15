// SPDX-License-Identifier: Apache-2.0

/**
 * Small shared modules that the shell and every first open load, kept in the `svelte` chunk
 * instead of a tiny chunk of their own (docs/spec/quality.md, Budgets): the gentle scroll,
 * the yield to the main thread, the Trusted Types policy (`svelte-html`), the worker task
 * runner the Audio, Music and Image editors open with (about 1 KB) and the menu placement
 * every right-click menu uses (about 3 KB, the shell's tab menu included), and the design
 * editor's capability registry (about 1 KB, docs/spec/architecture.md, Artboard
 * capabilities), which the Design and Slides island, the template shelf, file thumbnails
 * and the editor's own chunks share, and the editor's id helper (about 0.2 KB): once the
 * chart renderer is imported from the island's entry, where no editor code is loaded yet,
 * it no longer stays in the editor's factory chunk but became a chunk of its own, one more
 * request in Design's and Slides' openings. The reuse helpers that several first opens share
 * join too, each well under 1 KB: markup escaping and base64 (`@gladoffice/platform/escape`,
 * `/base64`), the lazy agent surface, the "does the user type here" check
 * (`@gladoffice/ui/editable-target`) and the viewers' lazy dictionaries
 * (`@gladoffice/i18n/lazy-strings`, whose one import, `@gladoffice/i18n`, is in that chunk
 * already). None takes anything else into that chunk.
 */
export const sharedHelpers =
  /\/packages\/(?:ui\/src\/(?:scroll-into-view|menu-position|editable-target)|platform\/src\/(?:yield-to-main|trusted-types|worker-task|escape|base64|lazy-agent-surface)|i18n\/src\/lazy-strings|artboard\/src\/(?:host\/capabilities|utils\/id))\.ts$/

/**
 * `@gladoffice/ui`'s shape gallery and shape clip paths as one chunk: Sheets opens with both
 * and Docs loads both on use (its Insert tab), so one request instead of two
 * (docs/spec/quality.md, Budgets). Only these two modules: what they import stays where it is.
 */
export const uiShapes = /\/packages\/ui\/src\/shape-(?:clip|library)\.ts$/
