// SPDX-License-Identifier: Apache-2.0
/**
 * The layout library as authored data (docs/spec/stylepick.md 4.2), written by
 * tools/items/write-authored.ts. Names are English here; other languages come later.
 */
import type { LayoutValues } from '../../src/items/layout'
import type { ItemOption } from '../../src/items/types'

const layout = (
  id: string,
  en: string,
  values: LayoutValues,
  temperament: Partial<Record<string, number>>,
  categories?: string[],
): ItemOption<LayoutValues> => ({
  id,
  name: { en },
  suits: { temperament, ...(categories ? { categories } : {}) },
  values,
})

export const LAYOUTS = [
  layout(
    'airy-centred',
    'Airy and centred',
    { density: 'sparse', align: 'center', whitespace: 0.85, grid: 'loose', pictureShare: 0.3 },
    { intensity: -2, maturity: -1 },
  ),
  layout(
    'airy-left',
    'Airy, left-aligned',
    { density: 'sparse', align: 'left', whitespace: 0.8, grid: 'loose', pictureShare: 0.3 },
    { intensity: -1 },
  ),
  layout(
    'balanced',
    'Balanced',
    { density: 'medium', align: 'left', whitespace: 0.5, grid: 'loose', pictureShare: 0.4 },
    {},
  ),
  layout(
    'editorial-grid',
    'Editorial grid',
    { density: 'medium', align: 'left', whitespace: 0.55, grid: 'strict', pictureShare: 0.4 },
    { maturity: -1 },
    ['literature-mood'],
  ),
  layout(
    'magazine',
    'Magazine',
    { density: 'medium', align: 'mixed', whitespace: 0.4, grid: 'loose', pictureShare: 0.55 },
    { intensity: 1 },
  ),
  layout(
    'dense-info',
    'Dense information',
    { density: 'dense', align: 'left', whitespace: 0.2, grid: 'strict', pictureShare: 0.2 },
    { nature: 1, intensity: 1 },
  ),
  layout(
    'gallery',
    'Gallery',
    { density: 'medium', align: 'center', whitespace: 0.5, grid: 'strict', pictureShare: 0.8 },
    { intensity: -1 },
    ['photography', 'art-movements'],
  ),
  layout(
    'picture-led',
    'Image-led',
    { density: 'sparse', align: 'left', whitespace: 0.35, grid: 'free', pictureShare: 0.95 },
    { boldness: 1 },
  ),
  layout(
    'type-led',
    'Type-led',
    { density: 'sparse', align: 'left', whitespace: 0.6, grid: 'loose', pictureShare: 0.05 },
    { boldness: 1, nature: 1 },
    ['graphic-design'],
  ),
  layout(
    'asymmetric',
    'Asymmetric',
    { density: 'medium', align: 'mixed', whitespace: 0.6, grid: 'free', pictureShare: 0.4 },
    { fidelity: 1, era: 1 },
  ),
  layout(
    'strict-grid',
    'Strict grid',
    { density: 'medium', align: 'left', whitespace: 0.45, grid: 'strict', pictureShare: 0.35 },
    { nature: 2, intensity: -1 },
    ['graphic-design/modernist-graphic'],
  ),
  layout(
    'free-collage',
    'Free collage',
    { density: 'dense', align: 'mixed', whitespace: 0.25, grid: 'free', pictureShare: 0.7 },
    { maturity: 2, fidelity: 1 },
    ['crafts-folk/paper-craft'],
  ),
  layout(
    'masonry',
    'Masonry',
    { density: 'medium', align: 'left', whitespace: 0.3, grid: 'loose', pictureShare: 0.7 },
    { intensity: 1, maturity: 1 },
    ['aesthetics-subcultures/cores-cozy', 'aesthetics-subcultures/pop-youth'],
  ),
  // owner, 2026-12-02 (stylepick.md, The Honeycomb layout)
  layout(
    'honeycomb',
    'Honeycomb',
    { density: 'medium', align: 'center', whitespace: 0.3, grid: 'strict', pictureShare: 0.6 },
    { nature: 2, intensity: 1 },
    [
      'digital-internet/generative',
      'aesthetics-subcultures/punk-futures',
      'professions/tech-industry',
    ],
  ),
]
