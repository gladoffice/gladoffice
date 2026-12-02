// SPDX-License-Identifier: Apache-2.0
/**
 * How a library picture is made and the Type filter over it (packages/templates/IMAGES.md §12,
 * `medium`, Type filter). A picture has two facts: its `form` (what it is, from the manifest's
 * kind: photo, illustration, texture, the last for a texture or a pattern; none for a graphic)
 * and its `medium` (how it is rendered: one of 13 fine ids, unset when unknown). The one Type
 * filter (the browser's select, the library address's `type`, `picture_search`'s `type`) is
 * derived from both. Plain JavaScript: the templates package's Node scripts read it too.
 */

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

const PAINTED = ['watercolour', 'gouache-or-painted', 'oil-or-acrylic']
const DRAWN = ['ink-or-line-art', 'pencil-or-charcoal']
const PRINT = ['woodcut-or-linocut', 'risograph-or-screenprint']
const VECTOR = ['flat-vector', 'pixel-art']
const COLLAGE = ['paper-cut-or-collage']

/**
 * The Type filter's choices, in the select's order (owner decisions, 2026-12-01): the one
 * mapping table. A picture is of a type when its medium is one of the type's `mediums`, when its
 * form is one of its `forms`, or, with no medium, when its form is the type's `bare` form. So the
 * medium decides where it says something (a photoreal "illustration" whose medium is `photo` is
 * a Photo; a 3D render is only 3D render), and the kind decides where it does not (a photo, an
 * illustration of unknown medium); a texture or a pattern is always Texture & pattern.
 */
const TYPES = Object.freeze({
  photo: { mediums: ['photo'], bare: 'photo' },
  '3d': { mediums: ['3d-render'] },
  illustration: {
    mediums: [...PAINTED, ...DRAWN, ...PRINT, ...VECTOR, ...COLLAGE, 'mixed-or-other'],
    bare: 'illustration',
  },
  painted: { mediums: PAINTED },
  drawn: { mediums: DRAWN },
  print: { mediums: PRINT },
  vector: { mediums: VECTOR },
  collage: { mediums: COLLAGE },
  texture: { forms: ['texture'] },
})

/** The Type filter's ids, in order. */
export const PICTURE_TYPES = Object.freeze(Object.keys(TYPES))

/** the sub-types: two vision labels of one of them agree on the filter */
const SUB_TYPES = Object.freeze(['3d', 'painted', 'drawn', 'print', 'vector', 'collage'])

/** a type's rule */
const ruleOf = (type) =>
  /** @type {Record<string, { mediums?: string[], forms?: string[], bare?: string }>} */ (TYPES)[
    type
  ]

/**
 * Whether a picture of `form` and `medium` is of the Type filter's `type`.
 * @param {string} type
 * @param {string | undefined} form
 * @param {string | undefined} medium
 */
export function ofPictureType(type, form, medium) {
  const rule = ruleOf(type)
  if (!rule) return false
  if (form && rule.forms?.includes(form)) return true
  if (medium) return !!rule.mediums?.includes(medium)
  return !!form && rule.bare === form
}

/**
 * The sub-type a medium belongs to (3d, painted…collage); undefined for a photo, mixed or
 * unknown medium. Two vision labels with the same sub-type agree on the filter.
 * @param {string | undefined} medium
 */
export function mediumType(medium) {
  if (!medium) return undefined
  return SUB_TYPES.find((type) => ruleOf(type)?.mediums?.includes(medium))
}
