// SPDX-License-Identifier: Apache-2.0
/**
 * The CC0 model library (docs/spec/scene3d.md, Model library): the catalogue, loaded on
 * use, search, and the URLs of the models and their thumbnails. No DOM, no dependency.
 */
import type { ModelCatalogue } from './catalogue'

export * from './catalogue'
export { modelFilesBase, modelUrl, thumbUrl } from './files'
export { normalize, search, type ModelQuery } from './search'

let pending: Promise<ModelCatalogue> | null = null

/** The catalogue, imported once on first use (its own chunk in a build). */
export function loadCatalogue(): Promise<ModelCatalogue> {
  pending ??= import('../catalogue.json').then(
    (module) => (module.default ?? module) as unknown as ModelCatalogue,
  )
  pending.catch(() => (pending = null))
  return pending
}
