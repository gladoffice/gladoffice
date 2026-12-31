// SPDX-License-Identifier: Apache-2.0
// The catalogue's rows of the families' last effects (docs/spec/motion.md, 9.38) and of the
// shader background (9.14).
import type { CatalogueRow } from './catalogue'
import { choice, color, from, percent, range, stagger } from './catalogue-params'

export const FAMILY_ROWS: readonly CatalogueRow[] = [
  {
    id: 'scan',
    group: 'entrance',
    label: 'Scan',
    description: 'Uncovered by the bright bar of a scanner.',
    params: [from(), color('color')],
  },
  {
    id: 'brush-write',
    group: 'text',
    label: 'Brush writing',
    description: 'Written word by word with a dry brush.',
    preview: 'text',
    only: ['text'],
  },
  {
    id: 'contour-rise',
    group: 'material',
    label: 'Contour rise',
    description: 'Contours appear one above another, the lowest first.',
    preview: 'stroke',
    params: [stagger],
  },
  {
    id: 'gate-weave',
    group: 'loop',
    label: 'Gate weave',
    description: 'Weaves and flickers like film in a projector.',
    params: [range('amount', 'Amount', 0, 6, 0.2, 'px')],
  },
  {
    id: 'neon-hum',
    group: 'loop',
    label: 'Neon hum',
    description: 'Glows softly like a lit tube, with a rare flicker.',
    preview: 'text',
    params: [range('glow', 'Glow', 0, 30, 1, 'px')],
  },
]

export const SHADER_ROW: CatalogueRow = {
  id: 'shader-bg',
  group: 'loop',
  label: 'Shader background',
  description: 'A slow generated background: aurora, clouds, stars and more.',
  only: ['shape'],
  params: [
    choice('preset', 'Look', [
      { value: 'aurora', label: 'Aurora' },
      { value: 'mesh-gradient', label: 'Mesh gradient' },
      { value: 'flow-field', label: 'Flow field' },
      { value: 'film-grain', label: 'Film grain' },
      { value: 'liquid-chrome', label: 'Liquid chrome' },
      { value: 'noise-clouds', label: 'Clouds' },
      { value: 'sunset-bands', label: 'Sunset bands' },
      { value: 'starfield', label: 'Starfield' },
      { value: 'caustics', label: 'Caustics' },
      { value: 'plasma-soft', label: 'Soft plasma' },
      { value: 'grid-floor', label: 'Neon grid' },
    ]),
    { key: 'colors', label: 'Colors', control: 'text', placeholder: '#0b1626, #5cf0a6' },
    range('speed', 'Speed', 0.25, 4, 0.25, '×'),
    percent('intensity', 'Intensity', 0, 1, 0.05),
    range('still', 'Still frame at', 0, 20000, 500, 'ms'),
  ],
}
