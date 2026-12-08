// SPDX-License-Identifier: Apache-2.0
/**
 * The shapes and frames library, authored as data (docs/spec/stylepick.md 4.2; written by
 * write-authored.ts). `radii` gives cards, buttons, inputs, pictures or badges corners of
 * their own (Per-element radius); an option without it gives cards and pictures its `radius`
 * and leaves a template's buttons and badges with their own corners (5.8.5).
 */
import type { RadiusRole, ShadowValue, ShapeValues } from '../../src/items/types'
import { opt, type Suits } from './authored-opt'

const sh = (x: number, y: number, blur: number, alpha: number, inner = false): ShadowValue => ({
  x,
  y,
  blur,
  role: 'text',
  alpha,
  ...(inner ? { inner } : {}),
})
// shapes that turn a photograph into a cut-out
const figurative = ['photography']
const masked = (id: string, en: string, mask: string, suits: Suits) =>
  opt<ShapeValues>(id, en, { radius: 0, mask }, suits)
/** buttons, inputs and badges square too */
const SQUARE_CONTROLS: Partial<Record<RadiusRole, number>> = { button: 0, input: 0, badge: 0 }

export const SHAPES = [
  opt<ShapeValues>(
    'square',
    'Square',
    // Swiss: square everything
    { radius: 0, radii: SQUARE_CONTROLS, mask: 'none' },
    { temperament: { intensity: -1, maturity: -1, fidelity: -1 } },
  ),
  opt<ShapeValues>(
    'square-outline',
    'Square with outline',
    {
      radius: 0,
      radii: SQUARE_CONTROLS,
      mask: 'none',
      outline: { width: 1.5, role: 'line' },
      imageBorder: { width: 1.5, role: 'line' },
    },
    { temperament: { intensity: -1 } },
  ),
  opt<ShapeValues>(
    'crisp',
    'Crisp',
    // near-square cards with pill buttons
    { radius: 0.02, radii: { button: 0.5, input: 0.12, badge: 0.5 }, mask: 'none' },
    { temperament: { maturity: -1, fidelity: -1 } },
  ),
  opt<ShapeValues>(
    'soft',
    'Soft',
    { radius: 0.08, mask: 'rounded-rect', shadow: sh(0, 4, 16, 0.12) },
    { temperament: { boldness: -1, sweetness: -1 } },
  ),
  opt<ShapeValues>(
    'soft-large',
    'Very soft',
    { radius: 0.16, mask: 'rounded-rect', shadow: sh(0, 8, 28, 0.1) },
    { temperament: { boldness: -1, maturity: 1, sweetness: -1 } },
  ),
  opt<ShapeValues>(
    'soft-large-faint',
    'Very soft, faint shadow',
    // soft-utility-ui's definition asks for a 2–6 % card shadow; no suits, so only its
    // override picks it and no other style's shadow moves
    { radius: 0.16, mask: 'rounded-rect', shadow: sh(0, 6, 24, 0.05) },
  ),
  opt<ShapeValues>(
    'pill',
    'Pill',
    // pill controls; cards no longer stadiums
    { radius: 0.5, radii: { card: 0.06, button: 0.5, input: 0.5, badge: 0.5 }, mask: 'pill' },
    { temperament: { maturity: 1, sweetness: -1 } },
  ),
  opt<ShapeValues>(
    'card-shadow',
    'Card with shadow',
    { radius: 0.06, mask: 'rounded-rect', shadow: sh(0, 6, 20, 0.18) },
    { temperament: { nature: 1 } },
  ),
  opt<ShapeValues>(
    'float',
    'Floating',
    { radius: 0.12, mask: 'rounded-rect', shadow: sh(0, 16, 40, 0.14) },
    { temperament: { nature: 1, era: 1 } },
  ),
  opt<ShapeValues>(
    'hard-offset',
    'Hard offset shadow',
    {
      radius: 0,
      radii: SQUARE_CONTROLS,
      mask: 'none',
      shadow: sh(6, 6, 0, 1),
      outline: { width: 2, role: 'text' },
      imageBorder: { width: 2, role: 'text' },
    },
    { temperament: { boldness: 2, maturity: 1 } },
  ),
  opt<ShapeValues>(
    'brutal',
    'Brutal',
    {
      radius: 0,
      radii: SQUARE_CONTROLS,
      mask: 'none',
      shadow: sh(8, 8, 0, 1),
      outline: { width: 3, role: 'text' },
      imageBorder: { width: 3, role: 'text' },
    },
    {
      temperament: { boldness: 2, intensity: 2 },
      categories: ['graphic-design/contemporary-graphic'],
    },
  ),
  opt<ShapeValues>(
    'paper',
    'Paper',
    {
      radius: 0.01,
      mask: 'none',
      shadow: sh(0, 2, 6, 0.15),
      imageBorder: { width: 6, role: 'surface' },
    },
    { temperament: { nature: -1, era: -1 } },
  ),
  opt<ShapeValues>(
    'polaroid',
    'Instant photo',
    {
      radius: 0.01,
      mask: 'none',
      shadow: sh(0, 3, 10, 0.18),
      imageBorder: { width: 14, role: 'surface', bottom: 40 },
    },
    { temperament: { era: -1, maturity: 1 }, categories: ['photography/film-analog'] },
  ),
  opt<ShapeValues>(
    'stamp',
    'Stamp',
    { radius: 0, mask: 'seal', outline: { width: 2, role: 'line', style: 'dashed' } },
    {
      temperament: { era: -1 },
      categories: ['printmaking/print-ephemera', 'printmaking/relief-print'],
    },
  ),
  opt<ShapeValues>(
    'circle-frame',
    'Circle',
    // Bauhaus medallions: round pictures, square cards, pill controls
    {
      radius: 0.5,
      radii: { card: 0, button: 0.5, input: 0.5, badge: 0.5 },
      mask: 'circle',
      imageBorder: { width: 3, role: 'surface' },
    },
    { temperament: { sweetness: -1 } },
  ),
  opt<ShapeValues>(
    'arch',
    'Arch',
    { radius: 0.5, mask: 'arch' },
    {
      temperament: { era: -1, intensity: -1 },
      categories: ['architecture-interiors', 'literature-mood/classical-european'],
    },
  ),
  masked('blob', 'Blob', 'blob-1', {
    temperament: { nature: -1, maturity: 1, fidelity: 1 },
    avoid: figurative,
  }),
  masked('organic', 'Organic', 'blob-2', {
    temperament: { nature: -2, fidelity: 1 },
    avoid: figurative,
  }),
  masked('cloud', 'Cloud', 'cloud', {
    temperament: { maturity: 2, sweetness: -2, fidelity: 1 },
    categories: [
      'animation-comics-games/picture-books',
      'aesthetics-subcultures/pop-youth',
      'aesthetics-subcultures/cores-cozy',
    ],
    avoid: figurative,
  }),
  masked('leaf', 'Leaf', 'leaf', { temperament: { nature: -2, fidelity: 1 }, avoid: figurative }),
  masked('flower', 'Flower', 'flower-8', {
    temperament: { nature: -1, sweetness: -2, fidelity: 1 },
    avoid: figurative,
  }),
  masked('heart', 'Heart', 'heart', {
    temperament: { sweetness: -2, maturity: 1, fidelity: 1 },
    avoid: figurative,
  }),
  masked('star', 'Star', 'star-5', {
    temperament: { maturity: 2, intensity: 1, fidelity: 1 },
    avoid: figurative,
  }),
  masked('hexagon', 'Hexagon', 'hexagon', { temperament: { nature: 1, era: 1 } }),
  masked('diamond', 'Diamond', 'diamond', {
    temperament: { intensity: 1, maturity: -1, fidelity: 1 },
  }),
  masked('droplet', 'Droplet', 'droplet', {
    temperament: { nature: -1, fidelity: 1 },
    avoid: figurative,
  }),
  opt<ShapeValues>(
    'bubble',
    'Speech bubble',
    { radius: 0.1, mask: 'speech-bubble' },
    { temperament: { maturity: 2 }, categories: ['animation-comics-games'] },
  ),
  opt<ShapeValues>(
    'squircle',
    'Squircle',
    { radius: 0.22, mask: 'squircle' },
    { temperament: { nature: 1, sweetness: -1 } },
  ),
  opt<ShapeValues>(
    'glass',
    'Glass',
    {
      radius: 0.14,
      mask: 'rounded-rect',
      shadow: sh(0, 8, 24, 0.08),
      outline: { width: 1, role: 'surface', alpha: 0.4 },
      imageBorder: { width: 1, role: 'surface', alpha: 0.4 },
    },
    {
      temperament: { nature: 2, era: 2, luminance: 1 },
      categories: ['graphic-design/interface-styles', 'digital-internet/internet-aesthetics'],
    },
  ),
  opt<ShapeValues>(
    'neon-frame',
    'Neon frame',
    {
      radius: 0.04,
      mask: 'rounded-rect',
      glow: { role: 'primary', size: 12 },
      outline: { width: 2, role: 'primary' },
      imageBorder: { width: 2, role: 'primary' },
    },
    {
      temperament: { nature: 2, luminance: -2, intensity: 2 },
      categories: [
        'aesthetics-subcultures/punk-futures',
        'graphic-design/vernacular-signage',
        'digital-internet/internet-aesthetics',
      ],
    },
  ),
  opt<ShapeValues>(
    'inset',
    'Inset',
    { radius: 0.04, mask: 'rounded-rect', shadow: sh(0, 2, 6, 0.2, true) },
    { temperament: { intensity: -1, era: -1 } },
  ),
]
