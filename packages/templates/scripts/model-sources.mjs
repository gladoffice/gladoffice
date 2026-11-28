// SPDX-License-Identifier: MIT
/**
 * The template tools' path of packages/artboard/src/template-rules/model-sources.mjs, and the
 * library models read from disk (docs/spec/fly-through.md, 4.1, Library models in templates):
 * the render tools, the fly-through check and the validator resolve `model:<id>` from the model
 * library's fetched files (`bun run assets:fetch`).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { forEachModelSource, modelRefId } from '../../artboard/src/template-rules/model-sources.mjs'

export * from '../../artboard/src/template-rules/model-sources.mjs'

/** the model library's GLBs (a path, not an import: the files are fetched, not bundled) */
export const MODEL_FILES = fileURLToPath(
  new URL('../../model-library/files/models/', import.meta.url),
)

/** the library's catalogue ids (`packages/model-library/catalogue.json`), read once */
let ids
export function libraryModelIds() {
  if (!ids) {
    const file = fileURLToPath(new URL('../../model-library/catalogue.json', import.meta.url))
    ids = new Set(JSON.parse(readFileSync(file, 'utf8')).models.map((m) => m.id))
  }
  return ids
}

/** the GLB of a library model on disk, or null when the id is not a file name or not fetched */
export function libraryModelFile(id) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return null
  const path = join(MODEL_FILES, `${id}.glb`)
  return existsSync(path) ? path : null
}

/**
 * A copy of `t` whose library models are GLB data URLs read from disk; a model whose file is
 * not there is taken out and its id listed in `missing`
 */
export function inlineModelsFromDisk(t) {
  const copy = JSON.parse(JSON.stringify(t))
  const missing = []
  const read = new Map()
  forEachModelSource(copy, (source) => {
    const id = modelRefId(source.holder.src)
    if (id === undefined) return
    if (!read.has(id)) {
      const path = libraryModelFile(id)
      read.set(
        id,
        path ? `data:model/gltf-binary;base64,${readFileSync(path).toString('base64')}` : '',
      )
    }
    const src = read.get(id)
    if (src) source.holder.src = src
    else {
      missing.push(id)
      source.remove()
    }
  })
  return { template: copy, missing }
}
