// SPDX-License-Identifier: Apache-2.0
// What the in-app agent reads before a batch runs, each part loaded only for a batch that
// needs it: a fly-through preset's or a strip theme's SVGs from the asset library
// (fly-through.md 12.7, 3.1), the maps' data (docs/spec/map-element.md, 5), the letters of a
// text that becomes outlines (docs/spec/editors/design-formatting.md) and the photos addPhotos
// lays out (docs/spec/photo-film.md).
import type { ArtboardDocument } from '../types'
import { hasMapOps } from './map-ops'
import type { OpContext } from './op-common'
import { needsOutlines, outlineContext } from './outline-ops'
import { photoSources } from './photo-ops'

export async function hostData(ops: unknown[], doc: ArtboardDocument): Promise<OpContext> {
  let context: OpContext = {}
  if (
    (ops as { preset?: unknown; kind?: unknown }[]).some(
      (op) => op?.preset !== undefined || op?.kind === 'strip',
    )
  ) {
    const [{ prepareFlyThroughPresets }, { readAsset }] = await Promise.all([
      import('./fly-through-ops'),
      import('../components/fly-through/strip/library'),
    ])
    const flyThroughPresets = await prepareFlyThroughPresets(ops, readAsset)
    if (flyThroughPresets) context = { flyThroughPresets }
  }
  if (hasMapOps(ops)) {
    const { mapContext, fetchGeo } = await import('./map-context')
    context = { ...context, ...(await mapContext(ops, doc, fetchGeo)) }
  }
  if (needsOutlines(ops)) {
    const { pageShapes } = await import('../text/page-shapes')
    context = { ...context, ...(await outlineContext(ops, doc, pageShapes)) }
  }
  const photos = photoSources(ops)
  if (photos.length) {
    const { readPhotos } = await import('./photo-host')
    context = { ...context, photos: await readPhotos(photos) }
  }
  return context
}
