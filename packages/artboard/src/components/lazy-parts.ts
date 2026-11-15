// SPDX-License-Identifier: Apache-2.0
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

/**
 * The parts of the artboard editor that its opening does not show, each loaded when it is
 * first shown (docs/spec/editors/design.md, First open; `LazyPart.svelte`). The idle
 * preload fetches them for an open tab (`onUseAfterOpen` of `kindBuild` in
 * apps/web/src/shell-registry.ts), so a first use finds them in the cache.
 */
export const lazyParts = {
  export: lazyPart(() => import('./dialogs/ExportDialog.svelte')),
  print: lazyPart(() => import('./print/PrintDialog.svelte')),
  headerFooter: lazyPart(() => import('./dialogs/HeaderFooterDialog.svelte')),
  customShows: lazyPart(() => import('./dialogs/CustomShowsDialog.svelte')),
  zoom: lazyPart(() => import('./dialogs/ZoomDialog.svelte')),
  equation: lazyPart(() => import('./dialogs/EquationDialog.svelte')),
  removeBackground: lazyPart(() => import('./dialogs/RemoveBackgroundDialog.svelte')),
  recording: lazyPart(() => import('./dialogs/RecordingBar.svelte')),
  resize: lazyPart(() => import('./dialogs/ResizeDialog.svelte')),
  bulk: lazyPart(() => import('./dialogs/BulkCreateDialog.svelte')),
  commands: lazyPart(() => import('./dialogs/CommandPalette.svelte')),
  shortcuts: lazyPart(() => import('./dialogs/ShortcutsDialog.svelte')),
  present: lazyPart(() => import('./dialogs/PresentMode.svelte')),
  webPresent: lazyPart(() => import('./dialogs/WebPresent.svelte')),
  presenter: lazyPart(() => import('./dialogs/PresenterView.svelte')),
  sorter: lazyPart(() => import('./canvas/SlideSorter.svelte')),
  outline: lazyPart(() => import('./canvas/OutlineView.svelte')),
  chartData: lazyPart(() => import('./toolbar/ChartDataDialog.svelte')),
  // the side panels but Templates, which Design opens on, and Animate, which stays as it is
  // until the motion work lands
  design: lazyPart(() => import('./panels/DesignPanel.svelte')),
  elements: lazyPart(() => import('./panels/ElementsPanel.svelte')),
  text: lazyPart(() => import('./panels/TextPanel.svelte')),
  uploads: lazyPart(() => import('./panels/UploadsPanel.svelte')),
  draw: lazyPart(() => import('./panels/DrawPanel.svelte')),
  layers: lazyPart(() => import('./panels/LayersPanel.svelte')),
  comments: lazyPart(() => import('./panels/CommentsPanel.svelte')),
}

/** Load every part: for a test that drives the whole editor, as the idle preload does. */
export function loadLazyParts(): Promise<unknown> {
  return Promise.all(Object.values(lazyParts).map((part) => part.load()))
}
