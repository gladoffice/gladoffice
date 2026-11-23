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
