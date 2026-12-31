// SPDX-License-Identifier: Apache-2.0
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
import { docsPanels } from './docs-panels'

/**
 * The ribbon tabs other than Home, each loaded on its first use (editors.md, Docs, First
 * open). The idle preload fetches them first for an open Docs tab (`onUseAfterOpen` of
 * `kindBuild` in apps/web/src/shell-registry.ts), so a first click finds them in the cache.
 */
export const ribbonTabs = {
  insert: lazyPart(() => import('./Insert.svelte')),
  // with the ink layer, so the first stroke of a pen chosen there meets it
  draw: lazyPart(
    async () => (await Promise.all([import('./Draw.svelte'), docsPanels.ink.load()]))[0],
  ),
  design: lazyPart(() => import('./Design.svelte')),
  layout: lazyPart(() => import('./Layout.svelte')),
  references: lazyPart(() => import('./References.svelte')),
  review: lazyPart(() => import('./Review.svelte')),
  view: lazyPart(() => import('./View.svelte')),
  headerFooter: lazyPart(() => import('./HeaderFooterTools.svelte')),
  tableDesign: lazyPart(() => import('./TableDesign.svelte')),
  tableLayout: lazyPart(() => import('./TableLayout.svelte')),
  pictureFormat: lazyPart(() => import('./PictureTab.svelte')),
  shapeFormat: lazyPart(() => import('./ShapeFormatTab.svelte')),
  smartArt: lazyPart(() => import('./SmartArtTab.svelte')),
}

/** Load every lazy tab: for a host or a test that needs them all at once. */
export function loadRibbonTabs(): Promise<unknown> {
  return Promise.all(Object.values(ribbonTabs).map((part) => part.load()))
}
