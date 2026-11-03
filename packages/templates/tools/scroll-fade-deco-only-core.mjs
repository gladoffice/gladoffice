// SPDX-License-Identifier: MIT
/**
 * Scroll fade on decoration only (docs/spec/motion.md, 9.34): takes `scroll-fade` off every
 * element of a template that is not decorative, in the file's own formatting. The element's
 * other effects stay; an `animations` list left empty goes, and so does `scroll-fade` in
 * `motion.palette` when no element keeps it.
 */
import { elementKind, isDecorative } from '../scripts/decorative.mjs'
import { deleteAt } from './lib/json-text-edit.mjs'

const FADE = 'scroll-fade'

/**
 * The template's text without its scroll fades on content, and the fades removed and kept
 * by element kind (`role:title`, `deco:accent`…).
 */
export function scrollFadeDecoOnly(text) {
  const t = JSON.parse(text)
  const removed = {}
  const kept = {}
  const count = (into, el, n) => (into[elementKind(el)] = (into[elementKind(el)] ?? 0) + n)
  // the deletions, element by element; element paths never change (no element is removed)
  const deletions = []
  const walk = (els, path) => {
    for (const [i, el] of (Array.isArray(els) ? els : []).entries()) {
      if (!el || typeof el !== 'object') continue
      const at = [...path, i]
      const list = Array.isArray(el.animations) ? el.animations : []
      const first = el.animation?.effect === FADE ? 1 : 0
      const later = list.flatMap((a, k) => (a?.effect === FADE ? [k] : []))
      const n = first + later.length
      if (n && isDecorative(el)) count(kept, el, n)
      else if (n) {
        count(removed, el, n)
        if (first) deletions.push([...at, 'animation'])
        if (later.length && later.length === list.length) deletions.push([...at, 'animations'])
        else for (const k of later.reverse()) deletions.push([...at, 'animations', k])
      }
      if (el.type === 'group') walk(el.children, [...at, 'children'])
    }
  }
  for (const [p, page] of (t.pages ?? []).entries()) walk(page?.elements, ['pages', p, 'elements'])
  let out = text
  for (const path of deletions) out = deleteAt(out, path)
  // the palette lists what the pages use
  const palette = t.motion?.palette
  const idx = Array.isArray(palette) ? palette.indexOf(FADE) : -1
  if (idx >= 0 && !Object.keys(kept).length) out = deleteAt(out, ['motion', 'palette', idx])
  return { text: out, removed, kept }
}
