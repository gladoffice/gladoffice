// SPDX-License-Identifier: Apache-2.0
/**
 * The photo treatment library, authored as data (docs/spec/stylepick.md; written by
 * write-authored.ts): filters and palette recolours for pictures.
 */
import type { ColourRole, PhotoFilters, PhotoValues } from '../../src/items/types'
import { opt, type Temperament } from './authored-opt'

const f = (
  brightness: number,
  contrast: number,
  saturate: number,
  more: PhotoFilters = {},
): PhotoFilters => ({
  brightness,
  contrast,
  saturate,
  ...more,
})
const photo = (id: string, en: string, values: PhotoValues, temperament: Temperament = {}) =>
  opt(id, en, values, { temperament })
const duo = (dark: ColourRole, light: ColourRole) => ({
  kind: 'duotone-from-palette' as const,
  dark,
  light,
})

export const PHOTOS = [
  photo('natural', 'Natural', {}),
  photo('bright', 'Bright', { filters: f(108, 100, 105) }, { luminance: 1 }),
  photo('soft', 'Soft', { filters: f(104, 92, 90) }, { boldness: -1 }),
  photo('crisp', 'Crisp', { filters: f(100, 115, 105) }, { intensity: 1 }),
  photo('muted', 'Muted', { filters: f(100, 95, 70) }, { intensity: -1 }),
  photo('vivid', 'Vivid', { filters: f(102, 108, 135) }, { intensity: 2 }),
  photo('warm', 'Warm', { filters: f(102, 100, 105, { sepia: 15 }) }, { nature: -1 }),
  photo('cool', 'Cool', { filters: f(100, 102, 95, { hueRotate: -8 }) }, { nature: 1 }),
  photo('vintage', 'Vintage', { filters: f(98, 90, 80, { sepia: 35 }) }, { era: -2 }),
  photo('faded', 'Faded', { filters: f(108, 82, 75) }, { era: -1, intensity: -1 }),
  photo('film', 'Film', { filters: f(100, 105, 90, { sepia: 10 }) }, { era: -1 }),
  photo(
    'noir',
    'Noir',
    { filters: f(100, 125, 100, { grayscale: 100 }) },
    { luminance: -2, intensity: 1 },
  ),
  photo(
    'mono-soft',
    'Soft black and white',
    { filters: f(104, 92, 100, { grayscale: 100 }) },
    { intensity: -1, maturity: -1 },
  ),
  photo('sepia', 'Sepia', { filters: f(100, 100, 100, { sepia: 80 }) }, { era: -2 }),
  photo('duotone', 'Duotone', { recolor: duo('text', 'primary') }, { intensity: 1, fidelity: 1 }),
  photo(
    'duotone-accent',
    'Duotone accent',
    { recolor: duo('primary', 'ground') },
    { intensity: 1, fidelity: 1 },
  ),
  photo(
    'bi-level',
    'Two-tone print',
    { recolor: { kind: 'biLevel', threshold: 50 } },
    { boldness: 2, fidelity: 2 },
  ),
  photo('high-key', 'High key', { filters: f(118, 90, 90) }, { luminance: 2 }),
  photo('low-key', 'Low key', { filters: f(88, 118, 100) }, { luminance: -2 }),
  photo('pastel', 'Pastel', { filters: f(110, 85, 80) }, { sweetness: -2, luminance: 1 }),
  photo('dramatic', 'Dramatic', { filters: f(95, 130, 110) }, { intensity: 2, boldness: 1 }),
  photo('matte', 'Matte', { filters: f(104, 88, 92) }, { intensity: -1 }),
  photo(
    'golden',
    'Golden',
    { filters: f(104, 100, 110, { sepia: 20, hueRotate: -5 }) },
    { nature: -1, luminance: 1 },
  ),
  photo(
    'cyan-shift',
    'Cyan shift',
    { filters: f(100, 105, 100, { hueRotate: 15 }) },
    { nature: 1, era: 1, fidelity: 1 },
  ),
  photo(
    'magenta-shift',
    'Magenta shift',
    { filters: f(100, 105, 105, { hueRotate: -20 }) },
    { nature: 1, intensity: 1 },
  ),
  photo(
    'dreamy',
    'Dreamy',
    { filters: f(106, 90, 95, { blur: 0.6 }) },
    { fidelity: 1, sweetness: -1 },
  ),
  photo(
    'xerox',
    'Photocopy',
    { filters: f(105, 160, 100, { grayscale: 100 }) },
    { fidelity: 2, intensity: 2 },
  ),
  photo(
    'risograph',
    'Risograph',
    { recolor: duo('primary', 'accent') },
    { fidelity: 1, maturity: 1 },
  ),
  photo('print-cmyk', 'Print colour', { filters: f(100, 112, 120) }, { intensity: 1, era: -1 }),
  photo('frame-only', 'Frame only', {}, {}),
]
