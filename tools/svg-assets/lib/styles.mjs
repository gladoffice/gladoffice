// SPDX-License-Identifier: Apache-2.0
// The set styles (docs/spec/svg-asset-library.md, 4. Styles, Set styles; owner, 2026-11-21):
// the looks of four outside CC0 illustration sets (Humaaans, Open Peeps, Kenney Toon Characters 1,
// Kenney Shape Characters), whose drawings are re-cut for the rigs. They are not our own styles, so
// the checker's rules that measure our own style (proportion rows, hand and shoulder size, the
// cartoon outline, shaded-game's value spread) do not apply to them; every rule of the format, the
// rig and the joints does.
//   base 'flat-cut': solid fills, no outline strokes round filled shapes, no gradients, at most three stroke widths.
//   gradients: linear gradients are allowed (one bone per gradient, as everywhere); no outline-stroke rule.
// `source` is the set id a delivery's provenance record names; `set`, `author`, `url` and `palette`
// make the credit line (import.mjs, ASSET-MODIFICATIONS.md).

/**
 * The set styles by id: `base` the rule family, `gradients` whether linear gradients are allowed,
 * `bytes` the size limit, and the set's credit.
 */
export const SET_STYLES = {
  humaaans: {
    base: 'flat-cut',
    gradients: false,
    bytes: 40960,
    source: 'humaaans',
    set: 'Humaaans',
    author: 'Pablo Stanley',
    url: 'https://www.humaaans.com/',
  },
  'open-peeps': {
    base: 'flat-cut',
    gradients: false,
    bytes: 81920,
    source: 'open-peeps',
    set: 'Open Peeps',
    author: 'Pablo Stanley',
    url: 'https://www.openpeeps.com/',
    palette: true,
  },
  'kenney-toon': {
    base: null,
    gradients: true,
    bytes: 81920,
    source: 'kenney-toon-characters-1',
    set: 'Toon Characters 1',
    author: 'Kenney',
    url: 'https://kenney.nl/assets/toon-characters-1',
  },
  'kenney-shape': {
    base: null,
    gradients: true,
    bytes: 81920,
    source: 'kenney-shape-characters',
    set: 'Shape Characters',
    author: 'Kenney',
    url: 'https://kenney.nl/assets/shape-characters',
  },
}

/** Whether the style is one of the set styles. */
export const isSetStyle = (style) => Object.hasOwn(SET_STYLES, style)

const WEIGHT_LIMITS = { 'mono-line': [28], 'flat-cut': [14, 8, 4], 'rounded-cartoon': [20] }

/** Style weights in the authored drawing and their maximum thickness in a 1000-unit box. */
export function checkStrokeWidths(style, strokes, longerSide, mayBeBlank, error, warn) {
  const limits = WEIGHT_LIMITS[style]
  const flatSet = SET_STYLES[style]?.base === 'flat-cut'
  if (!limits && !flatSet) return
  const widths = new Set()
  const weights = new Map()
  for (const { width, matrix, object, line } of strokes) {
    if (!Number.isFinite(width) || width < 0) {
      error('stroke-width', 'give stroke-width as a nonnegative number in viewBox units', line)
      continue
    }
    if (object !== undefined) continue
    widths.add(width)
    if (!limits) continue
    let scale = 1
    if (matrix) {
      // Largest stretch of a circle under the part matrix, including shear and reflection.
      const [a, b, c, d] = matrix
      scale = (Math.hypot(a + d, b - c) + Math.hypot(a - d, b + c)) / 2
    }
    const weight = Number(((width * scale * 1000) / longerSide).toFixed(8))
    if (!weights.has(weight)) weights.set(weight, line)
  }
  if (style === 'mono-line') {
    if (widths.size > 1)
      error('style', `mono-line uses one stroke width (${[...widths].join(', ')})`)
    if (!strokes.length && !mayBeBlank)
      error('style', 'mono-line draws with lines, but nothing is stroked')
  } else if (widths.size > 3) {
    error('style', `${style} uses at most three stroke widths (${[...widths].join(', ')})`)
  }
  if (style === 'rounded-cartoon' && widths.size && Math.max(...widths) < 12)
    warn(
      'style',
      `the thickest outline is ${Math.max(...widths)}; rounded-cartoon silhouettes are 14-18`,
    )
  if (!limits) return
  const ranked = [...weights.keys()].sort((a, b) => b - a)
  for (const [index, weight] of ranked.entries()) {
    const limit = limits[Math.min(index, limits.length - 1)]
    if (weight > limit)
      error(
        'stroke-width',
        `${style} stroke width ${weight} exceeds ${limit} on a 1000-unit longer side`,
        weights.get(weight),
      )
  }
}
