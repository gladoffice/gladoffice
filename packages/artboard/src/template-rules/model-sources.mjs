// SPDX-License-Identifier: Apache-2.0
/**
 * Every place a template or document names a 3D model (docs/spec/fly-through.md, 4.1, Library
 * models in templates): a 3D model element's `src` (in groups at any depth), a model fly-through's
 * `src` and a space object's `src`, the deck's fly-through and each page's. A template names a model
 * of our library as `model:<library id>`; a document carries the GLB itself. Pure, no Node
 * APIs: the validator, the render tools, the fly-through check, the CLI and the editor share it.
 */

/**
 * @typedef {{
 *   field: 'element' | 'flyThrough' | 'object',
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
 * Calls `fn` for each model source of `template` (the deck's fly-through, then pages in order: the
 * page's fly-through, then its elements depth first). `holder.src` may be reassigned in `fn`;
 * `remove` takes the model out (the element, the space object, or the whole model fly-through).
 * @param {{ flyThrough?: any, pages?: { flyThrough?: any, elements?: any[] }[] }} template
 * @param {(source: ModelSource) => void} fn
 */
export function forEachModelSource(template, fn) {
  const flyThrough = (holder, page) => {
    const s = holder.flyThrough
    if (!s || typeof s !== 'object') return
    if (s.kind === 'model' && typeof s.src === 'string')
      fn({ field: 'flyThrough', holder: s, page, remove: () => delete holder.flyThrough })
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
  flyThrough(template)
  ;(template.pages ?? []).forEach((p, page) => {
    flyThrough(p, page)
    if (Array.isArray(p.elements)) visit(p.elements, page)
  })
}
