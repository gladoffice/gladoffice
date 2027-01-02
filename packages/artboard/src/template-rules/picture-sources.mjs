// SPDX-License-Identifier: Apache-2.0
/**
 * Every place a template names a picture (AUTHORING.md, Pictures; IMAGES.md, Hard rules):
 * an image element's `src`, a page's `backgroundImage.src` and a shape's `fillImage.src`
 * (a picture or procedural texture fill), in groups at any depth. Each can be `asset:<file>`,
 * a data URL, or `""` for an image element's empty photo frame. Pure, no Node APIs: the
 * validator, the picture records, the render tools, the loaders and the extraction tool
 * share it.
 */
import { isDecorative } from './decorative.mjs'
import { hasLibraryAlt, setLibraryAlt } from './library-alt.mjs'

/**
 * @typedef {{
 *   field: 'image' | 'background' | 'fill',
 *   holder: { src: string, texture?: unknown },
 *   page: number,
 *   element?: { id?: string, type: string, role?: string, deco?: string },
 * }} PictureSource
 */

/**
 * Calls `fn` for each picture source of `template` (pages in order, then elements in
 * order, depth first). `holder.src` may be reassigned in `fn`.
 * @param {{ pages?: { backgroundImage?: any, elements?: any[] }[] }} template
 * @param {(source: PictureSource) => void} fn
 */
export function forEachPictureSource(template, fn) {
  const visit = (elements, page) => {
    for (const el of elements ?? []) {
      if (el.type === 'image' && typeof el.src === 'string')
        fn({ field: 'image', holder: el, page, element: el })
      if (el.fillImage && typeof el.fillImage.src === 'string')
        fn({ field: 'fill', holder: el.fillImage, page, element: el })
      if (el.type === 'group') visit(el.children, page)
    }
  }
  ;(template.pages ?? []).forEach((p, page) => {
    if (p.backgroundImage && typeof p.backgroundImage.src === 'string')
      fn({ field: 'background', holder: p.backgroundImage, page })
    visit(p.elements, page)
  })
}

/**
 * Gives each picture that shows something and has no `alt` of its own the library's text that
 * `altOf` has for it, or none; returns them with their `texts` keys
 * (docs/spec/document-accessibility.md, Part G).
 * @param {{ pages?: { id?: string, elements?: any[] }[] }} template
 * @param {(name: string, key: string) => string | undefined} altOf
 */
export function describePictures(template, altOf) {
  /** @type {{ key: string, name: string }[]} */
  const wanted = []
  const visit = (elements, page) => {
    for (const el of elements ?? []) {
      if (isDecorative(el)) continue
      if (el.type === 'group') visit(el.children, page)
      if (el.type !== 'image' || !(el.alt === undefined || hasLibraryAlt(el))) continue
      // a template in the editor has its pictures' addresses already, and their names beside them
      const name = assetName(el.src) ?? el.picture ?? ''
      if (!name && el.alt === undefined) continue
      const key = `${page}/${el.id}#alt`
      wanted.push({ key, name })
      setLibraryAlt(el, altOf(name, key))
    }
  }
  for (const page of template.pages ?? []) visit(page.elements, page.id)
  return wanted
}

/** The file name in an `asset:<file>` source, else undefined. */
export const assetName = (src) =>
  typeof src === 'string' && src.startsWith('asset:') ? src.slice('asset:'.length) : undefined
