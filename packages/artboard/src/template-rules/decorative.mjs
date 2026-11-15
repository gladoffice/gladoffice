// SPDX-License-Identifier: Apache-2.0
/**
 * Which elements are decoration (docs/spec/motion.md, 9.34): plain JavaScript, run by
 * Node (the template validator and tools) and bundled by the editor (the choreographer).
 */

/**
 * An element with a decoration kind (`deco`); else one without a `role` that is not a
 * text (an untagged shape, line or picture); a group only when every child is
 * decorative. Anything with a role, and a text without one, is content.
 */
export function isDecorative(el) {
  if (!el || typeof el !== 'object') return false
  if (el.deco) return true
  if (el.role || el.type === 'text') return false
  if (el.type === 'group')
    return Array.isArray(el.children) && el.children.every((c) => isDecorative(c))
  return true
}

/** what an element is, for reports and messages: `deco:<kind>`, `role:<role>` or `none:<type>` */
export function elementKind(el) {
  if (el?.deco) return `deco:${el.deco}`
  if (el?.role) return `role:${el.role}`
  if (el?.type === 'group') return isDecorative(el) ? 'none:group' : 'none:group with content'
  return `none:${el?.type ?? 'unknown'}`
}
