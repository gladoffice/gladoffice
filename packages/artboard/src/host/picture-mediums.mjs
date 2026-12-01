// SPDX-License-Identifier: Apache-2.0
/**
 * How a library picture is made (packages/templates/IMAGES.md §12, `medium`): the 13 fine ids
 * the data keeps, in the browser index's order, and the coarse groups the filters offer (the
 * browser's Medium select, the library address's `medium`, `picture_search`'s `medium`), so
 * near-identical media do not hide pictures. Plain JavaScript: the templates package's Node
 * scripts read it too.
 */

/** group id → its fine mediums: the one mapping table (owner decision, 2026-12-01) */
const GROUPS = Object.freeze({
  photo: ['photo'],
  '3d': ['3d-render'],
  painted: ['watercolour', 'gouache-or-painted', 'oil-or-acrylic'],
  drawn: ['ink-or-line-art', 'pencil-or-charcoal'],
  print: ['woodcut-or-linocut', 'risograph-or-screenprint'],
  vector: ['flat-vector', 'pixel-art'],
  collage: ['paper-cut-or-collage'],
  other: ['mixed-or-other'],
})

export const PICTURE_MEDIUMS = Object.freeze([
  'photo',
  '3d-render',
  'watercolour',
  'gouache-or-painted',
  'oil-or-acrylic',
  'ink-or-line-art',
  'pencil-or-charcoal',
  'woodcut-or-linocut',
  'risograph-or-screenprint',
  'flat-vector',
  'paper-cut-or-collage',
  'pixel-art',
  'mixed-or-other',
])

/** The filters' medium groups, in their order. */
export const MEDIUM_GROUPS = Object.freeze(Object.keys(GROUPS))

/**
 * The group of a fine medium; undefined for none.
 * @param {string | undefined} medium
 */
export function mediumGroup(medium) {
  if (!medium) return undefined
  for (const [group, list] of Object.entries(GROUPS)) if (list.includes(medium)) return group
  return undefined
}
