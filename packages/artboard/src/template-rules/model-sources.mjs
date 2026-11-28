// SPDX-License-Identifier: Apache-2.0
/**
 * Every place a template or document names a 3D model (docs/spec/slides-stage.md, 4.1, Library
 * models in templates): a 3D model element's `src` (in groups at any depth), a model stage's
 * `src` and a space object's `src`, the deck's stage and each page's. A template names a model
 * of our library as `model:<library id>`; a document carries the GLB itself. Pure, no Node
 * APIs: the validator, the render tools, the stage check, the CLI and the editor share it.
 */

/**
 * @typedef {{
 *   field: 'element' | 'stage' | 'object',
 *   holder: { src: string, bounds?: unknown },
 *   page?: number,
 *   remove: () => void,
 * }} ModelSource
 */

/** the prefix of a library model reference */
export const MODEL_REF = 'model:'

/** The library id in a `model:<id>` source, else undefined. */
export const modelRefId = (src) =>
  typeof src === 'string' && src.startsWith(MODEL_REF) ? src.slice(MODEL_REF.length) : undefined

/**
 * Calls `fn` for each model source of `template` (the deck's stage, then pages in order: the
 * page's stage, then its elements depth first). `holder.src` may be reassigned in `fn`;
 * `remove` takes the model out (the element, the space object, or the whole model stage).
 * @param {{ stage?: any, pages?: { stage?: any, elements?: any[] }[] }} template
 * @param {(source: ModelSource) => void} fn
 */
export function forEachModelSource(template, fn) {
  const stage = (holder, page) => {
    const s = holder.stage
    if (!s || typeof s !== 'object') return
    if (s.kind === 'model' && typeof s.src === 'string')
      fn({ field: 'stage', holder: s, page, remove: () => delete holder.stage })
    if (s.kind === 'space' && Array.isArray(s.objects))
      for (const object of [...s.objects])
        if (typeof object?.src === 'string')
          fn({
            field: 'object',
            holder: object,
            page,
            remove: () => {
              s.objects = s.objects.filter((o) => o !== object)
              if (!s.objects.length) delete s.objects
            },
          })
  }
  const visit = (list, page) => {
    for (const el of [...list]) {
      if (el?.type === 'model3d' && typeof el.src === 'string')
        fn({ field: 'element', holder: el, page, remove: () => list.splice(list.indexOf(el), 1) })
      if (el?.type === 'group' && Array.isArray(el.children)) visit(el.children, page)
    }
  }
  stage(template)
  ;(template.pages ?? []).forEach((p, page) => {
    stage(p, page)
    if (Array.isArray(p.elements)) visit(p.elements, page)
  })
}
