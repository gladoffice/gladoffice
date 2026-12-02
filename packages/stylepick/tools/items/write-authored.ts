// SPDX-License-Identifier: Apache-2.0
// bun tools/items/write-authored.ts — the libraries authored as data (lines, shapes and frames
// with shape-radii.ts, photo treatment). Names are English here; other languages from Codex.
import { DRAWN_DEFAULTS, type StrokeKind } from '@gladoffice/artboard/model'
import { withRadii } from './shape-radii'
import type { LayoutValues } from '../../src/items/layout'
import type { MotionValues } from '../../src/items/motion'
import type { TextureValues } from '../../src/items/texture'
import type {
  ChartValues,
  ColourRole,
  IconValues,
  ItemOption,
  LineValues,
  PhotoFilters,
  PhotoValues,
  ShadowValue,
  ShapeValues,
} from '../../src/items/types'
import { ROOT } from '../lib/data'
import { writeItem } from '../lib/items'

type Temperament = Partial<Record<string, number>>
type Suits = { temperament?: Temperament; categories?: string[]; avoid?: string[] }
const opt = <V>(id: string, en: string, values: V, suits: Suits = {}): ItemOption<V> => ({
  id,
  name: { en },
  suits,
  values,
})

// ── Lines and borders ──────────────────────────────────────────────────────────────
type Params = [wobble: number, pressure: number, grain: number, taper: number, segment: number]
/** A layered kind's own defaults (artboard's DRAWN_DEFAULTS) as a params tuple. */
const realParams = (kind: StrokeKind): Params => {
  const p = DRAWN_DEFAULTS[kind]
  return [p.wobble, p.pressure, p.grain, p.taper, p.segment]
}
const line = (
  id: string,
  en: string,
  style: LineValues['strokeStyle'],
  widths: [number, number, number, number],
  caps: LineValues['caps'],
  more: Partial<LineValues> & { params?: Params } = {},
  suits: Suits = {},
) => {
  const { params, ...rest } = more
  const [divider, border, ornamentLine, connector] = widths
  const values: LineValues = {
    strokeStyle: style,
    width: { divider, border, ornamentLine, connector },
    caps,
    role: 'line',
    ...rest,
  }
  if (params) {
    const [wobble, pressure, grain, taper, segment] = params
    values.strokeParams = { wobble, pressure, grain, taper, segment }
  }
  // hand-drawn and material strokes do not border photographs
  const avoid = rest.strokeKind ? ['photography', ...(suits.avoid ?? [])] : suits.avoid
  return opt(id, en, values, avoid ? { ...suits, avoid } : suits)
}
const stitch = {
  temperament: { nature: -1, era: -1 },
  categories: [
    'crafts-folk/embroidery-lace',
    'crafts-folk/dyed-printed-cloth',
    'crafts-folk/knitting-fibre',
  ],
}
const ink = { temperament: { nature: -2, era: -1 }, categories: ['painting/east-asian-painting'] }

export const LINES = [
  line(
    'hairline',
    'Hairline',
    'solid',
    [0.75, 0.75, 0.5, 0.75],
    'butt',
    {},
    { temperament: { intensity: -2, maturity: -1, fidelity: -1 } },
  ),
  line('fine', 'Fine', 'solid', [1, 1.5, 1, 1], 'butt', {}, { temperament: { intensity: -1 } }),
  line('regular', 'Regular', 'solid', [2, 2, 1.5, 1.5], 'round'),
  line('bold', 'Bold', 'solid', [4, 4, 3, 3], 'butt', {}, { temperament: { boldness: 1 } }),
  line(
    'heavy',
    'Heavy',
    'solid',
    [8, 6, 4, 4],
    'butt',
    {},
    { temperament: { boldness: 2, intensity: 1 } },
  ),
  line(
    'dotted-fine',
    'Fine dots',
    'dotted',
    [1.5, 1.5, 1.5, 1.5],
    'round',
    {},
    { temperament: { intensity: -1, sweetness: -1 } },
  ),
  line(
    'dotted-bold',
    'Bold dots',
    'dotted',
    [4, 3, 3, 3],
    'round',
    {},
    { temperament: { maturity: 1, sweetness: -1 } },
  ),
  line('dashed', 'Dashed', 'dashed', [1.5, 1.5, 1.5, 1.5], 'butt'),
  line(
    'dash-dot',
    'Dash and dot',
    'dash-dot',
    [1.5, 1.5, 1.5, 1.5],
    'butt',
    {},
    { categories: ['drawing/technical-drawing'] },
  ),
  line(
    'double',
    'Double',
    'solid',
    [3, 4, 3, 2],
    'butt',
    { strokeCompound: 'dbl' },
    { temperament: { era: -1, maturity: -1 } },
  ),
  line(
    'thick-thin',
    'Thick and thin',
    'solid',
    [4, 5, 3, 2],
    'butt',
    { strokeCompound: 'thickThin' },
    { temperament: { era: -1 } },
  ),
  line(
    'triple',
    'Triple',
    'solid',
    [5, 6, 4, 2],
    'butt',
    { strokeCompound: 'tri' },
    { temperament: { era: -1, intensity: 1 } },
  ),
  line(
    'hand-light',
    'Hand-drawn, light',
    'solid',
    [1.5, 2, 1.5, 1.5],
    'round',
    { strokeKind: 'hand-drawn', params: [0.3, 0.3, 0.1, 0.2, 0] },
    { temperament: { nature: -1, maturity: 1 } },
  ),
  line(
    'hand-bold',
    'Hand-drawn, bold',
    'solid',
    [3, 4, 3, 3],
    'round',
    { strokeKind: 'hand-drawn', params: [0.5, 0.5, 0.2, 0.3, 0] },
    { temperament: { nature: -1, maturity: 1, boldness: 1 } },
  ),
  line(
    'sketchy',
    'Sketchy',
    'solid',
    [2, 2, 2, 2],
    'round',
    { strokeKind: 'hand-drawn', params: [0.8, 0.4, 0.3, 0.2, 0] },
    { temperament: { fidelity: 1, maturity: 1 }, categories: ['drawing'] },
  ),
  line(
    'marker',
    'Marker',
    'solid',
    [5, 5, 4, 3],
    'round',
    { strokeKind: 'brush', params: [0.2, 0.6, 0.2, 0.2, 0] },
    { temperament: { boldness: 1, maturity: 1 } },
  ),
  line(
    'brush-thin',
    'Thin brush',
    'solid',
    [2, 3, 2, 2],
    'round',
    { strokeKind: 'brush', params: [0.3, 0.7, 0.3, 0.6, 0] },
    ink,
  ),
  line(
    'brush-bold',
    'Bold brush',
    'solid',
    [6, 8, 5, 4],
    'round',
    { strokeKind: 'brush', params: [0.4, 0.9, 0.4, 0.7, 0] },
    { temperament: { boldness: 2, nature: -1 } },
  ),
  line(
    'ink-wash',
    'Ink wash',
    'solid',
    [4, 6, 4, 3],
    'round',
    { strokeKind: 'brush', params: [0.5, 1, 0.6, 0.8, 0] },
    ink,
  ),
  line(
    'chalk',
    'Chalk',
    'solid',
    [3, 3, 3, 2],
    'round',
    { strokeKind: 'chalk', params: [0.3, 0.5, 0.9, 0.2, 0] },
    {
      temperament: { maturity: 1, luminance: -1, era: -1 },
      categories: ['drawing/tonal-drawing'],
    },
  ),
  line(
    'crayon',
    'Crayon',
    'solid',
    [3, 4, 3, 3],
    'round',
    { strokeKind: 'crayon', params: [0.4, 0.6, 0.8, 0.3, 0] },
    {
      temperament: { maturity: 2, sweetness: -1 },
      categories: ['painting/pastel-crayon', 'animation-comics-games/picture-books'],
    },
  ),
  line(
    'pencil',
    'Pencil',
    'solid',
    [1, 1.5, 1, 1],
    'round',
    { strokeKind: 'crayon', params: [0.2, 0.3, 0.6, 0.4, 0] },
    { temperament: { intensity: -1, nature: -1 }, categories: ['drawing'] },
  ),
  line(
    'woodcut',
    'Woodcut',
    'solid',
    [3, 5, 3, 2],
    'butt',
    { strokeKind: 'woodcut', params: [0.3, 0.8, 0.5, 0.7, 0] },
    {
      temperament: { era: -2, boldness: 1 },
      categories: ['printmaking', 'crafts-folk/dyed-printed-cloth'],
    },
  ),
  line(
    'linocut',
    'Linocut',
    'solid',
    [5, 6, 4, 3],
    'butt',
    { strokeKind: 'woodcut', params: [0.5, 0.9, 0.3, 0.5, 0] },
    { temperament: { boldness: 2, era: -1 }, categories: ['printmaking'] },
  ),
  line(
    'stitch-running',
    'Running stitch',
    'solid',
    [2, 2, 2, 2],
    'round',
    { strokeKind: 'stitch', params: [0, 0.2, 0.2, 0, 0.5] },
    stitch,
  ),
  line(
    'stitch-cross',
    'Cross stitch',
    'solid',
    [2.5, 3, 2.5, 2],
    'round',
    { strokeKind: 'stitch', params: [0.1, 0.2, 0.3, 0, 0.3] },
    stitch,
  ),
  line(
    'stitch-blanket',
    'Blanket stitch',
    'solid',
    [2, 3, 2, 2],
    'round',
    { strokeKind: 'stitch', params: [0.1, 0.3, 0.3, 0, 0.8] },
    stitch,
  ),
  line(
    'yarn-fine',
    'Fine yarn',
    'solid',
    [3, 3, 3, 2],
    'round',
    { strokeKind: 'yarn', params: [0.3, 0.4, 0.6, 0, 0] },
    {
      temperament: { nature: -1, era: -1 },
      categories: ['crafts-folk/knitting-fibre', 'crafts-folk/weaving-carpets'],
    },
  ),
  line(
    'yarn-chunky',
    'Chunky yarn',
    'solid',
    [7, 8, 6, 4],
    'round',
    { strokeKind: 'yarn', params: [0.5, 0.6, 0.8, 0, 0] },
    {
      temperament: { nature: -1, maturity: 2, sweetness: -1 },
      categories: ['crafts-folk/knitting-fibre', 'crafts-folk/weaving-carpets'],
    },
  ),
  line(
    'rope',
    'Rope',
    'solid',
    [5, 6, 4, 3],
    'round',
    { strokeKind: 'yarn', params: [0.2, 0.5, 0.9, 0, 0] },
    {
      temperament: { nature: -1, era: -2, maturity: -1 },
      categories: ['aesthetics-subcultures/settings-moods', 'crafts-folk/beads-baskets-stone'],
    },
  ),
  // realistic thread, cord and hardware (layered strokes); widths are the band: thread × footprint
  line(
    'real-machine-stitch',
    'Machine stitch',
    'solid',
    [2, 2, 2, 1.6],
    'round',
    { strokeKind: 'machine-stitch', params: realParams('machine-stitch') },
    {
      temperament: { nature: 0, era: 0, intensity: -1 },
      categories: ['professions/retail-fashion-beauty', 'crafts-folk/embroidery-lace'],
    },
  ),
  line(
    'real-sashiko',
    'Sashiko',
    'solid',
    [4, 4, 4, 3],
    'round',
    { strokeKind: 'sashiko', params: realParams('sashiko') },
    {
      temperament: { nature: -1, era: -1, intensity: -1 },
      categories: [
        'crafts-folk/embroidery-lace',
        'crafts-folk/dyed-printed-cloth',
        'printmaking/japanese-woodblock',
      ],
    },
  ),
  line(
    'real-back-stitch',
    'Backstitch',
    'solid',
    [3.5, 3.5, 3.5, 3],
    'round',
    { strokeKind: 'back-stitch', params: realParams('back-stitch') },
    {
      temperament: { nature: -1, era: -1 },
      categories: [
        'crafts-folk/embroidery-lace',
        'crafts-folk/dyed-printed-cloth',
        'crafts-folk/knitting-fibre',
      ],
    },
  ),
  line(
    'real-darning',
    'Darning',
    'solid',
    [13, 14, 10, 6],
    'round',
    { strokeKind: 'darning', params: realParams('darning') },
    {
      temperament: { nature: -1, era: -1, maturity: 1 },
      categories: [
        'crafts-folk/embroidery-lace',
        'crafts-folk/knitting-fibre',
        'aesthetics-subcultures/cores-cozy',
      ],
    },
  ),
  line(
    'real-topstitch',
    'Denim topstitch',
    'solid',
    [12, 12, 10, 6],
    'round',
    { role: 'accent', strokeKind: 'topstitch', params: realParams('topstitch') },
    {
      temperament: { nature: 0, boldness: 1, era: 0 },
      categories: ['professions/retail-fashion-beauty', 'aesthetics-subcultures/pop-youth'],
    },
  ),
  line(
    'real-saddle-stitch',
    'Saddle stitch',
    'solid',
    [5, 5, 4, 3],
    'round',
    { strokeKind: 'saddle-stitch', params: realParams('saddle-stitch') },
    {
      temperament: { nature: -1, era: -1, maturity: -1 },
      categories: ['professions/retail-fashion-beauty'],
    },
  ),
  line(
    'real-stem-stitch',
    'Stem stitch',
    'solid',
    [4, 4, 4, 3],
    'round',
    { role: 'primary', strokeKind: 'stem-stitch', params: realParams('stem-stitch') },
    {
      temperament: { nature: -2, sweetness: -1, era: -1 },
      categories: [
        'crafts-folk/embroidery-lace',
        'crafts-folk/dyed-printed-cloth',
        'crafts-folk/knitting-fibre',
      ],
    },
  ),
  line(
    'real-cross-stitch',
    'Cross-stitch thread',
    'solid',
    [9, 9, 8, 5],
    'round',
    { role: 'primary', strokeKind: 'cross-stitch', params: realParams('cross-stitch') },
    {
      temperament: { nature: -1, sweetness: -1, maturity: 1 },
      categories: [
        'crafts-folk/embroidery-lace',
        'crafts-folk/toys-play',
        'aesthetics-subcultures/cores-cozy',
      ],
    },
  ),
  line(
    'real-blanket-stitch',
    'Blanket-stitch edge',
    'solid',
    [10, 10, 8, 5],
    'round',
    { strokeKind: 'blanket-stitch', params: realParams('blanket-stitch') },
    {
      temperament: { nature: -1, sweetness: -1, maturity: 1 },
      categories: [
        'crafts-folk/embroidery-lace',
        'crafts-folk/knitting-fibre',
        'animation-comics-games/picture-books',
      ],
    },
  ),
  line(
    'real-jute',
    'Jute rope',
    'solid',
    [10, 10, 8, 6],
    'round',
    { role: 'muted', strokeKind: 'jute', params: realParams('jute') },
    {
      temperament: { nature: -2, era: -1, intensity: -1 },
      categories: [
        'crafts-folk/beads-baskets-stone',
        'crafts-folk/weaving-carpets',
        'aesthetics-subcultures/settings-moods',
      ],
    },
  ),
  line(
    'real-cotton-cord',
    'Cotton cord',
    'solid',
    [9, 9, 7, 5],
    'round',
    { strokeKind: 'cotton-cord', params: realParams('cotton-cord') },
    {
      temperament: { nature: -1, sweetness: -1 },
      categories: [
        'crafts-folk/knitting-fibre',
        'crafts-folk/weaving-carpets',
        'aesthetics-subcultures/cores-cozy',
      ],
    },
  ),
  line(
    'real-braid',
    'Flat braid',
    'solid',
    [8, 8, 6, 5],
    'round',
    { role: 'primary', strokeKind: 'braid', params: realParams('braid') },
    {
      temperament: { era: -1, maturity: -1 },
      categories: [
        'crafts-folk/weaving-carpets',
        'crafts-folk/ornament-patterns',
        'crafts-folk/embroidery-lace',
      ],
    },
  ),
  line(
    'real-wire',
    'Wire',
    'solid',
    [3, 3, 3, 3],
    'round',
    { role: 'text', strokeKind: 'wire', params: realParams('wire') },
    {
      temperament: { nature: 1, intensity: -1, era: 1 },
      categories: ['digital-internet/generative', 'aesthetics-subcultures/punk-futures'],
    },
  ),
  line(
    'real-beads',
    'Beads',
    'solid',
    [8, 8, 6, 5],
    'round',
    { role: 'accent', strokeKind: 'beads', params: realParams('beads') },
    {
      temperament: { sweetness: -1, maturity: 1, nature: -1 },
      categories: [
        'crafts-folk/beads-baskets-stone',
        'aesthetics-subcultures/pop-youth',
        'crafts-folk/toys-play',
      ],
    },
  ),
  line(
    'real-chain',
    'Chain',
    'solid',
    [9, 10, 8, 6],
    'round',
    { role: 'text', strokeKind: 'chain', params: realParams('chain') },
    {
      temperament: { nature: 1, boldness: 1, sweetness: 1 },
      categories: [
        'aesthetics-subcultures/punk-futures',
        'aesthetics-subcultures/dark-gothic',
        'professions/retail-fashion-beauty',
      ],
    },
  ),
  line(
    'real-zipper',
    'Zipper',
    'solid',
    [14, 14, 12, 8],
    'round',
    { role: 'primary', strokeKind: 'zipper', params: realParams('zipper') },
    {
      temperament: { nature: 1, boldness: 1, era: 1 },
      categories: ['aesthetics-subcultures/punk-futures', 'aesthetics-subcultures/pop-youth'],
    },
  ),
  line(
    'neon',
    'Neon',
    'solid',
    [3, 3, 3, 2],
    'round',
    { role: 'primary', glow: true },
    {
      temperament: { nature: 2, luminance: -2, intensity: 2, era: 1 },
      categories: [
        'aesthetics-subcultures/punk-futures',
        'graphic-design/vernacular-signage',
        'digital-internet/internet-aesthetics',
      ],
    },
  ),
  line(
    'pixel',
    'Pixel',
    'dashed',
    [4, 4, 4, 4],
    'butt',
    {},
    {
      temperament: { nature: 1, era: -1 },
      categories: ['digital-internet/pixel-retro-computing', 'animation-comics-games/game-art'],
    },
  ),
  line(
    'tape',
    'Tape',
    'solid',
    [10, 12, 8, 6],
    'butt',
    { role: 'accent' },
    {
      temperament: { maturity: 1, fidelity: 1 },
      categories: ['crafts-folk/paper-craft', 'aesthetics-subcultures/cores-cozy'],
    },
  ),
  line(
    'deco-double',
    'Deco double',
    'solid',
    [2, 3, 2, 1.5],
    'butt',
    { strokeCompound: 'dbl' },
    { temperament: { era: -1, maturity: -1 }, categories: ['graphic-design/ornate-to-deco'] },
  ),
  line(
    'scroll-ornate',
    'Ornate scroll',
    'solid',
    [2, 4, 3, 1.5],
    'round',
    { strokeCompound: 'thinThick' },
    { temperament: { era: -2, intensity: 1 } },
  ),
  line(
    'technical',
    'Technical',
    'dash-dot',
    [0.75, 1, 0.75, 0.75],
    'butt',
    {},
    { temperament: { nature: 1, intensity: -1 }, categories: ['drawing/technical-drawing'] },
  ),
  line('none', 'No lines', 'solid', [0, 0, 0, 0], 'butt', {}, { temperament: { intensity: -2 } }),
]

// ── Shapes and frames ──────────────────────────────────────────────────────────────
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

export const SHAPES = withRadii([
  opt<ShapeValues>(
    'square',
    'Square',
    { radius: 0, mask: 'none' },
    { temperament: { intensity: -1, maturity: -1, fidelity: -1 } },
  ),
  opt<ShapeValues>(
    'square-outline',
    'Square with outline',
    {
      radius: 0,
      mask: 'none',
      outline: { width: 1.5, role: 'line' },
      imageBorder: { width: 1.5, role: 'line' },
    },
    { temperament: { intensity: -1 } },
  ),
  opt<ShapeValues>(
    'crisp',
    'Crisp',
    { radius: 0.02, mask: 'none' },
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
    'pill',
    'Pill',
    { radius: 0.5, mask: 'pill' },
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
    { radius: 0.5, mask: 'circle', imageBorder: { width: 3, role: 'surface' } },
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
])

// ── Photo treatment ────────────────────────────────────────────────────────────────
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

// ── Motion ─────────────────────────────────────────────────────────────────────────
type E = MotionValues['entrance']['heading']
const motion = (
  id: string,
  en: string,
  [heading, text, picture, other]: [E, E, E, E],
  [dh, dt, dp, dO]: [number, number, number, number],
  stagger: number,
  emphasis: MotionValues['emphasis'],
  transition: MotionValues['transition'],
  temperament: Temperament,
  categories?: string[],
) =>
  opt<MotionValues>(
    id,
    en,
    {
      entrance: { heading, text, picture, other },
      duration: { heading: dh, text: dt, picture: dp, other: dO },
      stagger,
      emphasis,
      transition,
      reduced: {
        entrance: {
          heading: heading && 'fade',
          text: text && 'fade',
          picture: picture && 'fade',
          other: other && 'fade',
        },
        transition: transition && { effect: 'fade', duration: Math.min(transition.duration, 400) },
      },
    },
    { temperament, ...(categories ? { categories } : {}) },
  )
const all = (e: E): [E, E, E, E] => [e, e, e, e]

export const MOTION = [
  motion('none', 'No motion', all(null), [0, 0, 0, 0], 0, null, null, { intensity: -2 }),
  motion(
    'calm-fade',
    'Calm fade',
    all('fade'),
    [500, 400, 500, 300],
    80,
    null,
    { effect: 'fade', duration: 500 },
    { intensity: -1, boldness: -1 },
  ),
  motion(
    'calm-rise',
    'Calm rise',
    ['fly-up', 'fade', 'fade', 'fade'],
    [600, 400, 500, 300],
    100,
    null,
    { effect: 'fade', duration: 600 },
    { intensity: -1 },
  ),
  motion(
    'smooth-glide',
    'Smooth glide',
    ['fly-up', 'fly-up', 'zoom', 'fade'],
    [600, 500, 700, 400],
    120,
    null,
    { effect: 'push', duration: 600 },
    { nature: 1 },
  ),
  motion(
    'smooth-wipe',
    'Smooth wipe',
    ['wipe', 'fade', 'wipe', 'fade'],
    [700, 500, 700, 400],
    120,
    null,
    { effect: 'wipe', duration: 600 },
    { nature: 1, maturity: -1 },
  ),
  motion(
    'smooth-zoom',
    'Smooth zoom',
    ['zoom', 'fade', 'zoom', 'fade'],
    [600, 400, 700, 400],
    100,
    null,
    { effect: 'zoom', duration: 600 },
    { nature: 1, era: 1 },
  ),
  motion(
    'spring-pop',
    'Springy pop',
    ['zoom', 'fly-up', 'zoom', 'zoom'],
    [450, 400, 500, 350],
    90,
    'pulse',
    { effect: 'cover', duration: 500 },
    { maturity: 2, sweetness: -1 },
  ),
  motion(
    'spring-bounce',
    'Bounce',
    ['fly-up', 'fly-up', 'fly-up', 'zoom'],
    [500, 450, 500, 400],
    80,
    'grow',
    { effect: 'push', duration: 500 },
    { maturity: 2, intensity: 1 },
  ),
  motion(
    'spring-playful',
    'Playful',
    ['zoom', 'fly-left', 'zoom', 'zoom'],
    [450, 400, 500, 400],
    70,
    'teeter',
    { effect: 'split', duration: 500 },
    { maturity: 2, fidelity: 1 },
  ),
  motion(
    'stop-motion',
    'Stop motion',
    all('fade'),
    [200, 200, 200, 200],
    160,
    null,
    { effect: 'dissolve', duration: 300 },
    { era: -1, nature: -1, fidelity: 1, maturity: 1 },
  ),
  motion(
    'stop-motion-type',
    'Typewriter',
    ['typewriter', 'fade', 'fade', 'fade'],
    [900, 200, 200, 200],
    160,
    null,
    { effect: 'dissolve', duration: 300 },
    { era: -2, fidelity: 1, maturity: 1 },
    [
      'literature-mood',
      'animation-comics-games/experimental-animation',
      'printmaking/print-ephemera',
    ],
  ),
  motion(
    'showcase-reveal',
    'Showcase reveal',
    ['wipe', 'fly-up', 'zoom', 'fade'],
    [800, 600, 900, 500],
    140,
    'grow',
    { effect: 'morph', duration: 900 },
    { intensity: 2, boldness: 1 },
  ),
  motion(
    'showcase-spin',
    'Showcase spin',
    ['zoom', 'fly-up', 'zoom', 'fade'],
    [700, 500, 800, 400],
    120,
    'spin',
    { effect: 'circle', duration: 700 },
    { intensity: 2, maturity: 1 },
  ),
  motion(
    'editorial',
    'Editorial',
    ['fly-left', 'fade', 'fade', 'fade'],
    [600, 500, 600, 400],
    100,
    null,
    { effect: 'uncover', duration: 600 },
    { maturity: -1 },
  ),
  motion(
    'cinematic',
    'Cinematic',
    ['fade', 'fade', 'zoom', 'fade'],
    [1000, 700, 1200, 600],
    200,
    null,
    { effect: 'fade', duration: 1000 },
    { luminance: -1, maturity: -2 },
  ),
]

// ── Texture ────────────────────────────────────────────────────────────────────────
const tex = (
  kind: TextureValues['kind'],
  en: string,
  scale: number,
  strength: number,
  temperament: Temperament,
  role: ColourRole = 'text',
  categories?: string[],
) =>
  opt<TextureValues>(
    kind,
    en,
    { kind, scale, strength, role },
    { temperament, ...(categories ? { categories } : {}) },
  )
const natural = { nature: -1 }

export const TEXTURES = [
  tex('none', 'No texture', 1, 0, { intensity: -1, nature: 1, fidelity: -1 }),
  tex('paper', 'Paper', 1, 0.08, { ...natural, era: -1 }),
  tex('paper-fibre', 'Fibrous paper', 1, 0.08, { nature: -2, era: -1 }, 'text', [
    'painting/east-asian-painting',
    'crafts-folk/paper-craft',
  ]),
  tex('kraft', 'Kraft paper', 1, 0.1, { nature: -2, maturity: 1 }),
  tex('canvas', 'Canvas', 1, 0.06, { ...natural, era: -1 }, 'text', [
    'painting/oil-acrylic-tempera',
  ]),
  tex('linen', 'Linen', 1, 0.06, { nature: -1, maturity: -1 }),
  tex('cloth-weave', 'Woven cloth', 1, 0.07, { nature: -2 }, 'text', [
    'crafts-folk/weaving-carpets',
  ]),
  tex('denim', 'Denim', 1, 0.08, { nature: -1, era: -1 }, 'text', [
    'crafts-folk/dyed-printed-cloth',
    'aesthetics-subcultures/pop-youth',
  ]),
  tex('felt', 'Felt', 1, 0.08, { nature: -1, maturity: 1 }, 'text', ['crafts-folk/knitting-fibre']),
  tex('grain-fine', 'Fine grain', 1, 0.06, { fidelity: 1 }),
  tex('grain-heavy', 'Heavy grain', 1, 0.12, { fidelity: 1, era: -1 }, 'text', [
    'photography/film-analog',
  ]),
  tex('noise', 'Digital noise', 1, 0.08, { nature: 1, fidelity: 1 }),
  tex('halftone-fine', 'Fine halftone', 1, 0.1, { era: -1 }, 'text', [
    'printmaking/print-ephemera',
  ]),
  tex('halftone-bold', 'Bold halftone', 1, 0.12, { intensity: 1, era: -1 }, 'primary', [
    'animation-comics-games/western-comics',
  ]),
  tex('riso-dots', 'Risograph dots', 1, 0.12, { maturity: 1, era: -1 }, 'primary', [
    'printmaking/screen-stencil',
  ]),
  tex('screen-lines', 'Screen lines', 1, 0.06, { nature: 1, era: -1 }),
  tex('dot-grid', 'Dot grid', 1, 0.14, { intensity: -1, nature: 1, fidelity: 1 }),
  tex('square-grid', 'Square grid', 1, 0.08, { nature: 1, intensity: -1 }),
  tex('graph-paper', 'Graph paper', 1, 0.1, { nature: 1 }, 'primary', [
    'drawing/technical-drawing',
  ]),
  tex('ruled', 'Ruled paper', 1, 0.12, { maturity: 1 }, 'primary'),
  tex('crosshatch', 'Crosshatch', 1, 0.07, { era: -1 }, 'text', ['printmaking/intaglio']),
  tex('stipple', 'Stipple', 1, 0.1, { era: -1 }),
  tex('watercolour-wash', 'Watercolour wash', 1, 0.08, { nature: -1, boldness: -1 }, 'primary', [
    'painting/watercolour-gouache',
  ]),
  tex('marble', 'Marble', 1, 0.06, { maturity: -2, era: -1, luminance: 1 }, 'text', [
    'architecture-interiors/historic-architecture',
    'graphic-design/ornate-to-deco',
  ]),
  tex('concrete', 'Concrete', 1, 0.1, { nature: 1, intensity: 1 }, 'text', [
    'architecture-interiors/modern-architecture',
  ]),
  tex('cork', 'Cork', 1, 0.1, { nature: -2, maturity: 1 }),
  tex('wood', 'Wood grain', 1, 0.08, { nature: -2 }, 'text', ['crafts-folk/wood-metal-lacquer']),
  tex('stars', 'Little stars', 1, 0.14, { maturity: 2, sweetness: -2 }, 'primary', [
    'animation-comics-games/picture-books',
    'aesthetics-subcultures/pop-youth',
  ]),
  tex('confetti', 'Confetti', 1, 0.14, { maturity: 2, intensity: 1 }, 'accent'),
  tex('scanlines', 'Scanlines', 1, 0.06, { nature: 1, era: -1 }, 'text', [
    'digital-internet/pixel-retro-computing',
  ]),
]

// ── Layout ─────────────────────────────────────────────────────────────────────────
const layout = (
  id: string,
  en: string,
  values: LayoutValues,
  temperament: Temperament,
  categories?: string[],
) => opt<LayoutValues>(id, en, values, { temperament, ...(categories ? { categories } : {}) })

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
    'Picture-led',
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
]

// ── Icon style ─────────────────────────────────────────────────────────────────────
const icon = (id: string, en: string, values: IconValues, temperament: Temperament) =>
  opt<IconValues>(id, en, values, { temperament })

export const ICONS = [
  icon(
    'line-thin',
    'Thin line',
    { library: 'lucide', weight: 'thin', role: 'text' },
    { intensity: -1, nature: 1, luminance: 1 },
  ),
  icon(
    'line',
    'Line',
    { library: 'lucide', weight: 'regular', role: 'text' },
    { nature: 1, maturity: -1 },
  ),
  icon(
    'line-bold',
    'Bold line',
    { library: 'lucide', weight: 'bold', role: 'text' },
    { boldness: 1, nature: 1, intensity: 1 },
  ),
  icon(
    'ph-thin',
    'Hairline',
    { library: 'phosphor', weight: 'thin', role: 'text' },
    { intensity: -2, maturity: -1, luminance: 1 },
  ),
  icon(
    'ph-light',
    'Light',
    { library: 'phosphor', weight: 'light', role: 'text' },
    { boldness: -1, sweetness: -1, nature: -1 },
  ),
  icon(
    'ph-regular',
    'Regular',
    { library: 'phosphor', weight: 'regular', role: 'text' },
    { fidelity: -1, intensity: -1, era: 1 },
  ),
  icon(
    'ph-bold',
    'Bold',
    { library: 'phosphor', weight: 'bold', role: 'text' },
    { boldness: 2, maturity: 1 },
  ),
  icon(
    'ph-fill',
    'Filled',
    { library: 'phosphor', weight: 'fill', role: 'text' },
    { intensity: 1, luminance: -1, boldness: 1 },
  ),
  icon(
    'ph-duotone',
    'Duotone',
    { library: 'phosphor', weight: 'duotone', role: 'text', accentRole: 'accent' },
    { sweetness: -1, maturity: 1, era: 1 },
  ),
  icon(
    'ph-fill-accent',
    'Filled in colour',
    { library: 'phosphor', weight: 'fill', role: 'primary' },
    { maturity: 2, intensity: 1, nature: 1 },
  ),
]

// ── Chart style ────────────────────────────────────────────────────────────────────
const chart = (
  id: string,
  en: string,
  values: ChartValues,
  temperament: Temperament,
  categories?: string[],
) => opt<ChartValues>(id, en, values, { temperament, ...(categories ? { categories } : {}) })
const series3: ColourRole[] = ['primary', 'accent', 'accent2']

export const CHARTS = [
  chart(
    'clean',
    'Clean',
    {
      seriesRoles: series3,
      lineWidth: 2,
      barRadius: 0,
      gridlines: true,
      gridRole: 'line',
      fontRole: 'muted',
      fontSize: 20,
      dataLabels: false,
      marker: 'none',
    },
    { nature: 1, intensity: -1, luminance: 1 },
  ),
  chart(
    'minimal',
    'Minimal',
    {
      seriesRoles: ['primary', 'muted', 'line'],
      lineWidth: 1.5,
      barRadius: 0,
      gridlines: false,
      gridRole: 'line',
      fontRole: 'muted',
      fontSize: 18,
      dataLabels: false,
      marker: 'none',
    },
    { intensity: -2, maturity: -1 },
  ),
  chart(
    'bold',
    'Bold',
    {
      seriesRoles: series3,
      lineWidth: 5,
      barRadius: 0,
      gridlines: false,
      gridRole: 'line',
      fontRole: 'text',
      fontSize: 26,
      dataLabels: true,
      marker: 'square',
    },
    { boldness: 2, intensity: 1, nature: 1 },
  ),
  chart(
    'rounded-bars',
    'Rounded bars',
    {
      seriesRoles: series3,
      lineWidth: 3,
      barRadius: 0.35,
      gridlines: false,
      gridRole: 'line',
      fontRole: 'text',
      fontSize: 22,
      dataLabels: true,
      marker: 'circle',
    },
    { maturity: 2, sweetness: -1, luminance: 1 },
  ),
  chart(
    'thin-lines',
    'Thin lines',
    {
      seriesRoles: ['text', 'primary', 'muted'],
      lineWidth: 1,
      barRadius: 0,
      gridlines: true,
      gridRole: 'line',
      fontRole: 'muted',
      fontSize: 16,
      dataLabels: false,
      marker: 'none',
    },
    { intensity: -1, luminance: 1 },
  ),
  chart(
    'dotted-grid',
    'Dotted grid',
    {
      seriesRoles: series3,
      lineWidth: 2.5,
      barRadius: 0.1,
      gridlines: true,
      gridRole: 'muted',
      fontRole: 'muted',
      fontSize: 18,
      dataLabels: false,
      marker: 'circle',
    },
    { sweetness: -1, nature: -1, maturity: 1 },
  ),
  chart(
    'labelled',
    'Labelled',
    {
      seriesRoles: series3,
      lineWidth: 2.5,
      barRadius: 0.05,
      gridlines: false,
      gridRole: 'line',
      fontRole: 'text',
      fontSize: 20,
      dataLabels: true,
      marker: 'circle',
    },
    { maturity: -1, fidelity: -1 },
  ),
  chart(
    'editorial',
    'Editorial',
    {
      seriesRoles: ['text', 'accent', 'muted'],
      lineWidth: 2,
      barRadius: 0,
      gridlines: true,
      gridRole: 'line',
      fontRole: 'text',
      fontSize: 18,
      dataLabels: true,
      marker: 'none',
    },
    { maturity: -1, era: -1, luminance: 1, intensity: -1 },
    ['literature-mood'],
  ),
  chart(
    'playful',
    'Playful',
    {
      seriesRoles: ['accent', 'primary', 'accent2'],
      lineWidth: 4,
      barRadius: 0.5,
      gridlines: false,
      gridRole: 'line',
      fontRole: 'text',
      fontSize: 24,
      dataLabels: true,
      marker: 'diamond',
    },
    { maturity: 2, intensity: 1, fidelity: 1 },
  ),
  chart(
    'technical',
    'Technical',
    {
      seriesRoles: ['primary', 'text', 'muted'],
      lineWidth: 1.5,
      barRadius: 0,
      gridlines: true,
      gridRole: 'line',
      fontRole: 'muted',
      fontSize: 16,
      dataLabels: false,
      marker: 'square',
    },
    { nature: 2, era: 1 },
    ['drawing/technical-drawing'],
  ),
]

if (import.meta.main) {
  for (const [item, options] of [
    ['lines', LINES],
    ['shapes', SHAPES],
    ['photos', PHOTOS],
    ['motion', MOTION],
    ['texture', TEXTURES],
    ['layout', LAYOUTS],
    ['icons', ICONS],
    ['charts', CHARTS],
  ] as const)
    writeItem(item, options as ItemOption<unknown>[], ROOT)
  console.log('wrote lines, shapes, photos, motion, texture, layout, icons, charts')
}
