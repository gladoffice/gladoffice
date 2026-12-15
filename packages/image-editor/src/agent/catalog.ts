// SPDX-License-Identifier: Apache-2.0
/**
 * The image editor's AI ops (docs/spec/image-editor.md, AI; agent-editors.md, Shared
 * catalogs): one definition per op (its group, fields with types and ranges, usage), from
 * which the validator, the guide and the tool schemas of the app and the CLI are made. The
 * adjustment and filter ops come from the editor's own registries: a new adjustment or
 * filter is an op without a change here.
 */
import { ADJUSTMENTS, type AdjustmentDef } from '../adjust/registry'
import { MAX_DELAY, MAX_PLAYS, MIN_DELAY } from '../animation/frames'
import type { FilterDef } from '../filters/def'
import blurBackground from '../filters/blur-background'
import type { Key } from '../i18n'
import { MAX_SIDE } from '../doc'
import { BLEND_MODES } from '../pixels'
import {
  signatureOf,
  type JsonSchema,
  type OpCatalogBody,
  type OpEntry,
} from '@gladoffice/platform/op-catalog'
import { AUTO_OPS } from './auto'
import { RETOUCH_OPS } from './retouch'
import { STROKE_OPS } from './strokes'
import { LAYER_EXTRA_OPS } from './layer-extras'
import { LAYER_TOOL_OPS } from './layer-tools'
import { LAYER_STYLE_OP } from './layer-style'
import { INFO_OP_DEF } from './info'
import { NEW_IMAGE_OP_DEF } from './new-image'
import { PIXEL_OPS, RESAMPLE } from './pixel'
import { RECOGNIZE_TEXT_OP_DEF } from './ocr'
import { COORD, int, LAYER, num, POINT, req, TEXT_LOOK, WARP } from './fields'
import { colorizeShipped } from '@gladoffice/cutout/folder'

/** a field's type (a small JSON schema the validator, the guide and the tools share) */
type FieldType =
  | { type: 'number'; min?: number; max?: number; integer?: boolean; values?: readonly number[] }
  | { type: 'boolean' }
  | { type: 'string'; maxLength?: number }
  | { type: 'enum'; values: readonly string[] }
  /** `#rrggbb`, or with `named` also "foreground" and "background" */
  | { type: 'color'; named?: boolean }
  | { type: 'array'; items: FieldType; minItems?: number; maxItems?: number }
  | { type: 'object'; fields: Record<string, Field> }
  /** an object of any keys, each value of `values`'s type; `keyLength`: each key that many characters */
  | { type: 'map'; values: FieldType; keyLength?: number }
export type Field = FieldType & { required?: boolean; description?: string }

const GROUPS = [
  'adjust',
  'filter',
  'size',
  'select',
  'layer',
  'paint',
  'pixel',
  'retouch',
  'picture',
  'frames',
  'document',
] as const
export type Group = (typeof GROUPS)[number]

/**
 * What an op needs beyond the picture's pixels: its model (cut-out, upscale, denoise or colorize, in the app's browser),
 * a model that reads pictures, the browser's text drawing, or the text recognizer (OCR).
 */
export type Need = 'model' | 'vision' | 'browser' | 'ocr'

export interface OpDef {
  op: string
  group: Group
  /** the history step's name (also "AI: <name>" for a batch it starts) */
  name: Key
  note: string
  fields: Record<string, Field>
  needs?: Need
  examples?: string[]
  /** alias field → the field it stands for (docs/spec/agent-editors.md, Op aliases) */
  fieldAliases?: Record<string, string>
  /** a shared op's own schema and check, in place of `fields` (setDocumentInfo, agent/info.ts) */
  schema?: JsonSchema
  check?(raw: Record<string, unknown>): string | null
}

const COLORIZE_SUMMARY = 'colorize a black and white photo, '

const GROUP_SUMMARY: Record<Group, string> = {
  adjust: 'apply an adjustment to pixels, add an adjustment layer, or edit its settings',
  filter: 'the Filter menu: blur, sharpen, noise, film grain, vignette, pixelate',
  size: 'crop, image size, canvas size, fit canvas to content, flip, rotate',
  select:
    "the selection: all, none, invert, feather, rectangle, ellipse, by colour, subject, by description, lasso and polygon from points, quick selection from seed points, from a layer's pixels",
  layer:
    'add, duplicate, delete, rename, reorder, visibility, opacity, blend mode, lock, group, ungroup, mask, merge, active, layer style, rasterize; move, align, flip and transform its pixels; layer via copy, delete selected',
  paint:
    "fill, gradient, shape, text; brush, eraser and smudge strokes along points (each point may carry a pen pressure), from a built-in preset (ink: xieyi, flying white, ink wash; oil; watercolour; dry media; pens) and any brush field over it: tip (round, flat, bristle or a bitmap tip), taper, pressure curves, jitter (dynamics), grain on the picture's paper (texture), ink load and running dry (ink); they paint the layer's pixels, never its mask. editText changes a text layer; shapeLayer adds an editable shape layer, editShape changes one; pickColor reads a pixel's colour",
  pixel:
    'pixel art, exact pixels without anti-aliasing: the Pixel art mode, pencil strokes, set pixels from a list or from rows with a palette, the paint bucket',
  retouch:
    'one stroke along points: spot heal, healing brush, clone stamp, dodge, burn, blur and sharpen brushes; content-aware fill of the selection (remove an object)',
  picture: `remove or blur the background, upscale or enhance, smart denoise, ${COLORIZE_SUMMARY}insert a picture as a layer, recognize text (OCR)`,
  frames:
    'an animation (GIF, APNG, WebP): its Frames group, the frames numbered from 1 in play order; make, delay, reorder, add, delete, loop, flatten',
  document:
    "a new blank picture (newImage); the picture's Info (title, authors, description, license, source), saved into a PNG",
}

// ── fields ──────────────────────────────────────────────────────────

const MODE: Field = {
  type: 'enum',
  values: ['replace', 'add', 'subtract'],
  description: 'with the current selection (default replace)',
}
const BOX = {
  x: req(num(undefined, undefined, 'left, picture px, any (clipped to the picture)')),
  y: req(num(undefined, undefined, 'top, picture px, any (clipped to the picture)')),
  width: req(num(1, undefined, 'px')),
  height: req(num(1, undefined, 'px')),
}
const FRAME = int(1, undefined, 'frame number from image_read (1 plays first)')
const FRAMES: Field = {
  type: 'array',
  items: FRAME,
  minItems: 1,
  description: 'frame numbers; default every frame',
}
/** canvasSize's anchors, row by row from the top left (src/size/canvas.ts, 0–8) */
export const ANCHORS = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
] as const
const COLOR = (description?: string): Field => ({
  type: 'color',
  named: true,
  ...(description ? { description } : {}),
})

// ── the adjustments and filters, from their registries ─────────────

/** ranges and choices the registry's slider list does not give, by adjustment and path (`*` an item) */
/** a tone level of an 8-bit channel */
const LEVEL = '8-bit level units'
const SLIDER = 'slider units, 0 unchanged'
const BW = (colour: string) => ({
  min: -200,
  max: 300,
  description: `percent: how light ${colour} turn`,
})
const HINTS: Record<string, Partial<Field>> = {
  'brightnessContrast.brightness': { description: SLIDER },
  'brightnessContrast.contrast': { description: SLIDER },
  'hueSaturation.hue': { description: 'degrees around the colour wheel, 0 unchanged' },
  'hueSaturation.saturation': { description: 'percent, 0 unchanged' },
  'hueSaturation.lightness': { description: 'percent, 0 unchanged' },
  'hslRanges.hue': { description: 'degrees around the colour wheel, 0 unchanged' },
  'hslRanges.saturation': { description: 'percent, 0 unchanged' },
  'hslRanges.lightness': { description: 'percent, 0 unchanged' },
  'photoFilter.density': { description: 'percent of the filter colour' },
  'temperatureTint.temperature': {
    description: 'percent toward warm (+) or cool (-), 0 unchanged',
  },
  'temperatureTint.tint': { description: 'percent toward magenta (+) or green (-), 0 unchanged' },
  'channelMixer.red': { description: 'percent of the source red channel' },
  'channelMixer.green': { description: 'percent of the source green channel' },
  'channelMixer.blue': { description: 'percent of the source blue channel' },
  'channelMixer.constant': { description: 'percent of white added' },
  'selectiveColor.cyan': { description: 'percent of cyan ink, 0 unchanged' },
  'selectiveColor.magenta': { description: 'percent of magenta ink, 0 unchanged' },
  'selectiveColor.yellow': { description: 'percent of yellow ink, 0 unchanged' },
  'selectiveColor.black': { description: 'percent of black ink, 0 unchanged' },
  'emboss.angle': { description: 'degrees, the light direction' },
  'emboss.amount': { description: 'percent strength' },
  'motionBlur.angle': { description: 'degrees, the direction of the motion' },
  'levels.channels': {
    description:
      'RGB, then red, green and blue: given items change those channels; default {black:0,gamma:1,white:255,low:0,high:255}',
  },
  'levels.channels.*.black': {
    min: 0,
    max: 255,
    integer: true,
    description: `input black point, ${LEVEL}`,
  },
  'levels.channels.*.white': {
    min: 0,
    max: 255,
    integer: true,
    description: `input white point, ${LEVEL}`,
  },
  'levels.channels.*.gamma': {
    min: 0.1,
    max: 9.99,
    description: 'midtone gamma, a factor: 1 unchanged, > 1 lighter',
  },
  'levels.channels.*.low': {
    min: 0,
    max: 255,
    integer: true,
    description: `output black, ${LEVEL}`,
  },
  'levels.channels.*.high': {
    min: 0,
    max: 255,
    integer: true,
    description: `output white, ${LEVEL}`,
  },
  'curves.curves': {
    description:
      'RGB, then red, green and blue: given items change those channels; each a list of [input, output] points',
  },
  'curves.curves.*.*.*': { min: 0, max: 255, description: LEVEL },
  'colorBalance.shadows': { description: '[cyan-red, magenta-green, yellow-blue]' },
  'colorBalance.midtones': { description: '[cyan-red, magenta-green, yellow-blue]' },
  'colorBalance.highlights': { description: '[cyan-red, magenta-green, yellow-blue]' },
  'colorBalance.shadows.*': { min: -100, max: 100, description: SLIDER },
  'colorBalance.midtones.*': { min: -100, max: 100, description: SLIDER },
  'colorBalance.highlights.*': { min: -100, max: 100, description: SLIDER },
  'blackAndWhite.reds': BW('reds'),
  'blackAndWhite.yellows': BW('yellows'),
  'blackAndWhite.greens': BW('greens'),
  'blackAndWhite.cyans': BW('cyans'),
  'blackAndWhite.blues': BW('blues'),
  'blackAndWhite.magentas': BW('magentas'),
  'threshold.level': {
    min: 1,
    max: 255,
    integer: true,
    description: `${LEVEL}: pixels whose luma reaches it turn white`,
  },
  'gradientMap.colors': { values: ['foregroundToBackground', 'twoColors'] },
  // the filters' fields that are not distances in px
  'addNoise.amount': { description: 'percent' },
  'filmGrain.amount': { description: 'percent: at 100 a midtone varies by about 24 levels (σ)' },
  'filmGrain.roughness': { description: 'percent: mixes in a finer grain at half the size' },
  'vignette.amount': { description: 'percent: above 0 darkens the edges, below 0 lightens them' },
  'vignette.size': {
    description: 'percent of the centre-to-corner distance where the vignette starts',
  },
  'vignette.feather': {
    description: 'percent of the centre-to-corner distance over which it reaches full strength',
  },
  'vignette.roundness': { description: '0 follows the picture aspect, 100 a circle' },
  'reduceNoise.strength': {
    description: 'steps: how different a colour may be and still count as similar',
  },
  'reduceNoise.preserveDetails': { description: 'percent' },
  'unsharpMask.amount': { description: 'percent' },
  'removeScratches.sensitivity': { description: 'percent: higher finds fainter marks' },
  'unsharpMask.threshold': { description: `${LEVEL}: the least difference sharpened` },
}

/** a slider's field with the hints for its path (its unit) */
const hinted = (field: Field, path: string): Field => ({ ...field, ...HINTS[path] }) as Field

/** the field a default value stands for (its type from the value, its range from the hints) */
function fieldOf(value: unknown, path: string): Field {
  const hint = HINTS[path] ?? {}
  if (typeof value === 'number') return { type: 'number', ...hint } as Field
  if (typeof value === 'boolean') return { type: 'boolean', ...hint } as Field
  if (typeof value === 'string')
    return (
      /^#[0-9a-f]{6}$/i.test(value)
        ? { type: 'color', ...hint }
        : { type: 'enum', values: [value], ...hint }
    ) as Field
  if (Array.isArray(value)) {
    const first: unknown = value[0] ?? 0
    // numbers make a tuple of that length; a list of [x, y] points may be longer
    const tuple = typeof first === 'number'
    const points = Array.isArray(first) && typeof first[0] === 'number'
    return {
      type: 'array',
      items: fieldOf(first, `${path}.*`),
      ...(tuple ? { minItems: value.length } : {}),
      maxItems: points ? 64 : value.length,
      ...hint,
    } as Field
  }
  return {
    type: 'object',
    fields: Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        fieldOf(v, `${path}.${k}`),
      ]),
    ),
    ...hint,
  } as Field
}

function adjustOp(def: AdjustmentDef): OpDef {
  const defaults = def.defaults() as Record<string, unknown>
  const ranges = new Map(def.sliders?.map((s) => [s.key as string, s]) ?? [])
  const fields: Record<string, Field> = {}
  const parts = new Set<string>(def.parts?.options ?? [])
  for (const [key, value] of Object.entries(defaults)) {
    const slider = ranges.get(key)
    fields[key] = slider
      ? hinted(num(slider.min, slider.max), `${def.id}.${key}`)
      : parts.has(key)
        ? {
            type: 'object',
            fields: Object.fromEntries(
              def.parts!.sliders.map((s) => [
                s.key,
                hinted(num(s.min, s.max), `${def.id}.${s.key}`),
              ]),
            ),
          }
        : fieldOf(value, `${def.id}.${key}`)
  }
  return {
    op: def.id,
    group: 'adjust',
    name: def.name,
    note: 'adjusts pixels inside the selection; asLayer adds an adjustment layer. Target a layer with this adjustment to update its settings, keeping any omitted values',
    fields: {
      ...fields,
      asLayer: {
        type: 'boolean',
        description: 'add an adjustment layer instead of changing pixels',
      },
      layer: LAYER,
    },
    ...(ADJUST_EXAMPLES[def.id] ? { examples: ADJUST_EXAMPLES[def.id] } : {}),
  }
}

const found = import.meta.glob<{ default: FilterDef }>(
  [
    '../filters/*.ts',
    '!../filters/filter.ts',
    '!../filters/def.ts',
    '!../filters/blur.ts',
    '!../filters/load.ts',
    '!../filters/run.ts',
    '!../filters/*.worker.ts',
    // Auto Enhance's map: its op is autoEnhance (agent/auto.ts), with an analysis
    '!../filters/auto-enhance.ts',
    // Blur Background's: its op is blurBackground of the picture group (it needs the cut-out model)
    '!../filters/blur-background.ts',
  ],
  { eager: true },
)
/** every filter of the Filter menu (each `src/filters/<name>.ts` whose default export is a filter) */
export const FILTERS: readonly FilterDef[] = Object.entries(found)
  .map(
    ([path, m]) => m.default && Object.assign(m.default, { file: /([\w-]+)\.ts$/.exec(path)![1] }),
  )
  .filter((def) => typeof def?.render === 'function')

/** examples by op: the adjustments and filters come from the registries */
const ADJUST_EXAMPLES: Record<string, string[]> = {
  brightnessContrast: ['{"op":"brightnessContrast","brightness":15,"contrast":10}'],
  levels: ['{"op":"levels","channels":[{"black":12,"gamma":1.2,"white":240}]}'],
  curves: ['{"op":"curves","curves":[[[0,0],[64,48],[192,208],[255,255]]]}'],
}
const FILTER_EXAMPLES: Record<string, string[]> = {
  gaussianBlur: ['{"op":"gaussianBlur","radius":4}'],
  unsharpMask: ['{"op":"unsharpMask","amount":120,"radius":1.5,"threshold":3}'],
}

function filterOp(def: FilterDef): OpDef {
  const fields: Record<string, Field> = {}
  // a preview-only box (Show the mask) is the dialog's, not the op's
  const own = def.fields.filter((f) => !(f.kind === 'check' && f.preview))
  for (const f of own)
    fields[f.key] =
      f.kind === 'range'
        ? hinted(num(f.min, f.max, f.px ? 'px' : undefined), `${def.name}.${f.key}`)
        : f.kind === 'choice'
          ? { type: 'enum', values: f.options }
          : { type: 'boolean' }
  const defaults = Object.fromEntries(own.map((f) => [f.key, def.defaults()[f.key]]))
  return {
    op: def.name,
    group: 'filter',
    name: def.name,
    note: `defaults ${JSON.stringify(defaults)}; on the active layer inside the selection`,
    fields: { ...fields, layer: LAYER },
    ...(FILTER_EXAMPLES[def.name] ? { examples: FILTER_EXAMPLES[def.name] } : {}),
  }
}

// ── the other ops ───────────────────────────────────────────────────

const OTHER: OpDef[] = [
  {
    op: 'crop',
    group: 'size',
    name: 'crop',
    note: 'keeps the box; angle straightens the picture first (turned about its centre)',
    fields: { ...BOX, angle: num(-45, 45, 'degrees') },
    examples: ['{"op":"crop","x":40,"y":20,"width":800,"height":600}'],
  },
  {
    op: 'imageSize',
    group: 'size',
    name: 'imageSize',
    note: `resamples every layer; one of width or height keeps the proportions; at most ${MAX_SIDE} px a side`,
    fields: {
      width: int(1, MAX_SIDE, 'px; default: from height, keeping the proportions'),
      height: int(1, MAX_SIDE, 'px; default: from width, keeping the proportions'),
      percent: num(1, 1000, 'percent of the current size, both sides'),
      resample: RESAMPLE,
    },
    examples: ['{"op":"imageSize","width":800}'],
  },
  {
    op: 'canvasSize',
    group: 'size',
    name: 'canvasSize',
    note: 'cuts or extends the canvas about an anchor, nothing scaled; the new area is transparent, or fill colours it on the bottom pixel layer',
    fields: {
      width: int(1, MAX_SIDE, 'px; default the current width'),
      height: int(1, MAX_SIDE, 'px; default the current height'),
      anchor: {
        type: 'enum',
        values: ANCHORS,
        description: 'where the picture stays (default center)',
      },
      fill: COLOR('the new area of the bottom pixel layer; default transparent'),
    },
    examples: ['{"op":"canvasSize","width":1200,"height":1200,"anchor":"center","fill":"#ffffff"}'],
  },
  {
    op: 'flip',
    group: 'size',
    name: 'flipH',
    note: 'the whole picture, every layer',
    fields: { direction: req({ type: 'enum', values: ['horizontal', 'vertical'] }) },
  },
  {
    op: 'rotate',
    group: 'size',
    name: 'rotateRight',
    note: 'the whole picture, every layer and mask: direction (90°) or angle; any angle grows the canvas to fit, new corners transparent (masks white), the selection turns too',
    fields: {
      direction: { type: 'enum', values: ['left', 'right'], description: '90°; or give angle' },
      angle: num(-359.9, 359.9, 'degrees, clockwise (negative: counter-clockwise)'),
    },
    examples: ['{"op":"rotate","angle":-12.5}'],
  },
  { op: 'selectAll', group: 'select', name: 'selectAll', note: 'the whole picture', fields: {} },
  {
    op: 'selectNone',
    group: 'select',
    name: 'deselect',
    note: 'no selection (everything is edited)',
    fields: {},
  },
  { op: 'selectInvert', group: 'select', name: 'invert', note: 'what is not selected', fields: {} },
  {
    op: 'feather',
    group: 'select',
    name: 'feather',
    note: 'softens the selection edge',
    fields: { radius: req(num(1, 200, 'px')) },
  },
  {
    op: 'selectRect',
    group: 'select',
    name: 'selectRect',
    note: 'a rectangle',
    fields: { ...BOX, mode: MODE },
  },
  {
    op: 'selectEllipse',
    group: 'select',
    name: 'selectEllipse',
    note: 'the ellipse in the box',
    fields: { ...BOX, mode: MODE },
  },
  {
    op: 'selectColor',
    group: 'select',
    name: 'selectColor',
    note: 'pixels of the active layer near the colour at a point (contiguous: only those connected to it) or near a colour',
    fields: {
      point: { ...POINT, items: COORD('≥ 0, inside the picture') },
      color: { type: 'color', description: 'instead of a point' },
      tolerance: num(0, 100, 'percent, default 32'),
      contiguous: { type: 'boolean', description: 'with a point; default true' },
      mode: MODE,
    },
    examples: ['{"op":"selectColor","point":[10,10],"tolerance":20}'],
  },
  {
    op: 'selectSubject',
    group: 'select',
    name: 'selectSubject',
    note: 'the main subject, found by the cut-out model',
    fields: { mode: MODE },
    needs: 'model',
  },
  {
    op: 'selectDescription',
    group: 'select',
    name: 'selectSubject',
    note: 'the thing you saw in the preview (image_read section "preview"; its coordinates times the scale it states are picture pixels): a box or points around it seed Select subject there',
    fields: {
      box: {
        type: 'array',
        items: COORD(),
        minItems: 4,
        maxItems: 4,
        description: '[x0, y0, x1, y1] picture pixels',
      },
      points: { type: 'array', items: POINT, minItems: 1, maxItems: 32 },
      mode: MODE,
    },
    needs: 'vision',
  },
  {
    op: 'addLayer',
    group: 'layer',
    name: 'newLayer',
    note: 'a new layer above the active one, transparent or filled; it becomes active',
    fields: { name: { type: 'string', maxLength: 255 }, fill: COLOR('fills the layer') },
  },
  {
    op: 'duplicateLayer',
    group: 'layer',
    name: 'duplicateLayer',
    note: 'a copy above it, active',
    fields: { layer: LAYER },
  },
  {
    op: 'deleteLayer',
    group: 'layer',
    name: 'deleteLayer',
    note: 'a group goes with its layers; the last layer stays',
    fields: { layer: LAYER },
  },
  {
    op: 'renameLayer',
    group: 'layer',
    name: 'stepRename',
    note: '',
    fields: { layer: LAYER, name: req({ type: 'string', maxLength: 255 }) },
  },
  {
    op: 'moveLayer',
    group: 'layer',
    name: 'stepMoveLayer',
    note: 'up (by > 0) or down one place at a time, into and out of groups at their edges',
    fields: { layer: LAYER, by: req(int(-100, 100, 'steps up the stack (negative: down)')) },
  },
  {
    op: 'move',
    group: 'layer',
    name: 'move',
    note: "moves the selection's pixels, or the whole layer, by dx and dy (the Move tool); what leaves the picture is cut off; moveLayer changes the stacking order instead",
    fields: {
      dx: num(-MAX_SIDE, MAX_SIDE, 'px to the right (negative: left); default 0'),
      dy: num(-MAX_SIDE, MAX_SIDE, 'px down (negative: up); default 0'),
      layer: LAYER,
    },
    examples: ['{"op":"move","dx":120,"dy":-40}'],
  },
  {
    op: 'transform',
    group: 'layer',
    name: 'freeTransform',
    note: "scales and rotates the selection's pixels, or the layer's opaque pixels, about center (the free transform); the selection follows",
    fields: {
      scaleX: num(1, 1000, 'percent of the width; default 100, or scaleY when only that is given'),
      scaleY: num(1, 1000, 'percent of the height; default scaleX (proportional)'),
      angle: num(-360, 360, 'degrees clockwise; default 0'),
      center: {
        ...POINT,
        description:
          "[x, y] picture px to scale and turn about; default the middle of the selection's box or of the layer's opaque pixels",
      },
      layer: LAYER,
    },
    examples: ['{"op":"transform","scaleX":50,"angle":15}'],
  },
  {
    op: 'setLayer',
    group: 'layer',
    name: 'stepLayerOpacity',
    note: 'visibility, opacity (percent), blend mode (passThrough: groups only) and the lock (a locked layer refuses every edit; image_read marks it locked)',
    fields: {
      layer: LAYER,
      visible: { type: 'boolean' },
      locked: { type: 'boolean' },
      opacity: num(0, 100, 'percent'),
      blend: { type: 'enum', values: [...BLEND_MODES, 'passThrough'] },
    },
    // hidden as the other editors spell it
    fieldAliases: { hidden: '!visible' },
  },
  {
    op: 'groupLayer',
    group: 'layer',
    name: 'groupLayers',
    note: 'puts the layer into a new group, which becomes active',
    fields: { layer: LAYER, name: { type: 'string', maxLength: 255 } },
  },
  {
    op: 'addMask',
    group: 'layer',
    name: 'addMask',
    note: 'a mask from the selection (white where selected, black hides; all white without a selection); the layer keeps its pixels. Shape the selection first (selectSubject, selectColor, selectRect, feather, selectInvert), then addMask; a layer has one mask: change it with editMask (fill, gradient and shape paint pixels, never the mask)',
    fields: { layer: LAYER },
  },
  {
    op: 'editMask',
    group: 'layer',
    name: 'editMask',
    note: 'changes the layer\'s mask inside the selection (all of it without one): fill paints a grey (100 shows the layer, 0 hides it; a soft selection blends), invert inverts it inside the selection only (the whole mask after selectNone; the result warns when a selection limited it), enabled turns the mask off or on; the layer\'s pixels stay. Shape the selection first. A vignette: addLayer {fill:"#000000"}, selectEllipse, feather, selectInvert, addMask, selectNone. Give at least one of fill, invert, enabled',
    fields: {
      layer: LAYER,
      fill: num(0, 100, 'grey to paint: 100 shows the layer, 0 hides it'),
      invert: { type: 'boolean' },
      enabled: { type: 'boolean' },
    },
    examples: [
      '[{"op":"addMask"},{"op":"selectRect","x":0,"y":0,"width":640,"height":960},{"op":"editMask","fill":0}]',
    ],
  },
  {
    op: 'deleteMask',
    group: 'layer',
    name: 'deleteMask',
    note: "removes the layer's mask; with apply, the mask is first multiplied into the layer's alpha (what it hid becomes transparent)",
    fields: { layer: LAYER, apply: { type: 'boolean' } },
  },
  {
    op: 'mergeDown',
    group: 'layer',
    name: 'mergeDown',
    note: 'into the pixel layer below it',
    fields: { layer: LAYER },
  },
  {
    op: 'activeLayer',
    group: 'layer',
    name: 'layers',
    note: 'the layer the next ops change (image_read marks it with *); a PSD keeps it as its selected layer, so a reopened PSD starts on it',
    fields: { layer: req(LAYER) },
  },
  {
    op: 'fill',
    group: 'paint',
    name: 'stepFill',
    note: "paints the pixels of the selection (or the whole layer) with a colour, never the layer's mask",
    fields: { color: req(COLOR()), layer: LAYER },
    examples: ['{"op":"fill","color":"#ffcc00"}'],
  },
  {
    op: 'gradient',
    group: 'paint',
    name: 'gradient',
    note: "paints the layer's pixels from one point to another, inside the selection, never the layer's mask; two opaque colours, default foreground to background",
    fields: {
      from: req(POINT),
      to: req(POINT),
      type: { type: 'enum', values: ['linear', 'radial'] },
      colors: {
        type: 'array',
        items: COLOR(),
        minItems: 2,
        maxItems: 2,
        description: 'exactly 2 opaque colours: [start, end]',
      },
      layer: LAYER,
    },
    examples: ['{"op":"gradient","from":[0,0],"to":[1280,0],"colors":["#1d3557","#f1faee"]}'],
  },
  {
    op: 'shape',
    group: 'paint',
    name: 'shapes',
    note: "a filled rectangle or ellipse painted on the layer's pixels, never the layer's mask; shapeLayer makes an editable shape of any kind instead",
    fields: {
      shape: req({ type: 'enum', values: ['rectangle', 'ellipse'] }),
      ...BOX,
      color: COLOR('default foreground'),
      layer: LAYER,
    },
  },
  {
    op: 'text',
    group: 'paint',
    name: 'text',
    note: 'a new text layer; (x, y) is the top-left corner of the text',
    fields: {
      text: req({ type: 'string', maxLength: 2000 }),
      x: req(COORD()),
      y: req(COORD()),
      size: num(4, 1000, 'px, default 48'),
      color: COLOR('default foreground'),
      font: { type: 'string', maxLength: 100, description: 'a font family, default sans-serif' },
      ...TEXT_LOOK,
      path: {
        type: 'array',
        items: POINT,
        minItems: 2,
        maxItems: 500,
        description:
          'type on a path: [x, y] points of a polyline the text runs along as one line, its baseline on it; characters past its end are not drawn',
      },
      pathOffset: num(0, 100000, 'px along `path` where the text starts, default 0'),
      warp: WARP,
      width: num(
        1,
        100000,
        'paragraph text: the frame width in px the lines wrap at (with height)',
      ),
      height: num(
        1,
        100000,
        'paragraph text: the frame height in px; lines below it are not drawn',
      ),
    },
    needs: 'browser',
  },
  {
    op: 'removeBackground',
    group: 'picture',
    name: 'removeBackground',
    note: 'the cut-out model makes the background of the layer transparent (alpha 0; its colours are kept while editing, and a saved file holds none there); the result says how much is now transparent, and the op is rejected when nothing changed',
    fields: { layer: LAYER },
    needs: 'model',
  },
  {
    // the Filter menu's row, but the cut-out model's op: its fields are the filter's
    ...filterOp(blurBackground),
    group: 'picture',
    note: 'Blur Background (also known as portrait mode, bokeh, background blur, 背景虚化): the cut-out model finds the subject of the layer and a lens blur of radius blur softens the rest; feather softens the edge between them; blurSubject blurs the subject instead. Defaults blur 20, feather 4. Inside the selection; rejected when the model finds no subject',
    needs: 'model',
    fieldAliases: { invert: 'blurSubject' },
  },
  {
    op: 'upscale',
    group: 'picture',
    // the step is named by a late string ("Smart Upscale", "Smart Enhance"; apply.ts, labelOf)
    name: 'imageSize',
    note: `Smart Upscale & Enhance (also known as AI upscale, AI enhance, upscale, enhance, super resolution, sharpen, HD, 放大, 变清晰, 高清, 超分辨率, 去马赛克): the upscale model (Real-ESRGAN) makes the layer 2 or 4 times larger and sharper, the canvas growing with it and every other layer resized; scale 1 enhances it at the same size (sharper, blocks and JPEG noise cleaned). It does not recover detail that is not in the picture. A result above ${MAX_SIDE} px a side is rejected`,
    fields: {
      scale: {
        type: 'number',
        integer: true,
        values: [1, 2, 4],
        description: '1 (enhance, keep size), 2 or 4',
        required: true,
      },
      layer: LAYER,
    },
    needs: 'model',
  },
  {
    op: 'colorize',
    group: 'picture',
    // the step is named by a late string ("Colorize"; apply.ts, labelOf)
    name: 'imageSize',
    note: 'Colorize (also known as AI colorize, colourise, add colour, black and white to colour, old photo, 上色, 黑白照片上色, 老照片上色): the colorize model (DDColor) colours a black and white layer, inside the selection when there is one; the layer keeps its own lightness, detail and alpha, the colours are a guess. The result gives the mean chroma before and after (under 3 is black and white)',
    fields: {
      strength: int(0, 150, 'colour strength, percent; default 100'),
      layer: LAYER,
    },
    needs: 'model',
  },
  {
    op: 'smartDenoise',
    group: 'picture',
    // the step is named by a late string ("Smart Denoise"; apply.ts, labelOf)
    name: 'reduceNoise',
    note: 'Smart Denoise (also known as AI denoise, noise reduction, remove noise, remove grain, 降噪, 去噪, 去噪点, 智能降噪): the denoise model (NAFNet) removes the noise of photos taken in low light or at high ISO, at the same size, inside the selection when there is one, keeping the alpha; keepGrain mixes that share of the layer back. Fine detail may soften. Slow without a GPU (minutes for a photo)',
    fields: {
      keepGrain: num(0, 100, '%, default 0: the share of the layer mixed back'),
      layer: LAYER,
    },
    needs: 'model',
  },
  {
    op: 'insertPicture',
    group: 'picture',
    name: 'libraryInsert',
    note: 'a library picture (a name from picture_search), on the command line also a picture file (its path), in the app also a picture the user attached (name "attachment:<index>"), as a new layer, scaled down to fit and centred',
    fields: { name: req({ type: 'string', maxLength: 255 }) },
    examples: ['{"op":"insertPicture","name":"logo.png"}'],
  },
  {
    op: 'makeAnimation',
    group: 'frames',
    name: 'makeAnimation',
    note: 'the pixel layers at the top level become the frames (bottom first) of a new Frames group; the layers outside it are shared by every frame. Every other frames op needs an animation',
    fields: {},
  },
  {
    op: 'setFrameDelay',
    group: 'frames',
    name: 'stepFrameDelay',
    note: 'how long each frame shows',
    fields: { frames: FRAMES, ms: req(int(MIN_DELAY, MAX_DELAY, 'milliseconds')) },
    examples: ['{"op":"setFrameDelay","frames":[1,3],"ms":250}'],
  },
  {
    op: 'reorderFrames',
    group: 'frames',
    name: 'stepReorderFrames',
    note: 'the frames in a new play order',
    fields: {
      order: req({
        type: 'array',
        items: int(1),
        minItems: 1,
        description: 'every frame number once, in the new order',
      }),
    },
    examples: ['{"op":"reorderFrames","order":[3,1,2]}'],
  },
  {
    op: 'addFrame',
    group: 'frames',
    name: 'addFrame',
    note: 'a copy of the frame (with its delay) right after it; it becomes the active layer, so paint ops change it next',
    fields: { after: req(int(1, undefined, 'frame number, duplicated')) },
  },
  {
    op: 'deleteFrame',
    group: 'frames',
    name: 'deleteFrame',
    note: 'the last frame stays',
    fields: { frame: req(FRAME) },
  },
  {
    op: 'setLoop',
    group: 'frames',
    name: 'stepLoop',
    note: 'how many times the animation plays',
    fields: { plays: req(int(0, MAX_PLAYS, '0 forever, 1 once')) },
  },
  {
    op: 'flattenFrames',
    group: 'frames',
    name: 'flattenFrames',
    note: 'dissolves the Frames group: the frames stay as plain layers and the picture is no longer an animation',
    fields: {},
  },
]

const ops = new Map<boolean, OpDef[]>()
/**
 * every op, in group order; Colorize only when the build ships it (docs/spec/image-editor.md,
 * Colorize), so a build without it names it nowhere and refuses it as an unknown op
 */
export function imageOps(withColorize = colorizeShipped()): OpDef[] {
  let list = ops.get(withColorize)
  if (list) return list
  list = [
    ...ADJUSTMENTS.map(adjustOp),
    ...AUTO_OPS,
    ...FILTERS.map(filterOp),
    ...OTHER,
    LAYER_STYLE_OP,
    ...RETOUCH_OPS,
    ...STROKE_OPS,
    ...LAYER_EXTRA_OPS,
    ...LAYER_TOOL_OPS,
    INFO_OP_DEF,
    NEW_IMAGE_OP_DEF,
    ...PIXEL_OPS,
    RECOGNIZE_TEXT_OP_DEF,
  ]
    .filter((d) => withColorize || d.op !== 'colorize')
    .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group))
  ops.set(withColorize, list)
  return list
}

// ── schemas ─────────────────────────────────────────────────────────

/** a field as JSON schema (with ranges and descriptions; the tools compact it) */
function fieldSchema(field: Field): JsonSchema {
  const out: JsonSchema = {}
  switch (field.type) {
    case 'number':
      out.type = field.integer ? 'integer' : 'number'
      if (field.min !== undefined) out.minimum = field.min
      if (field.max !== undefined) out.maximum = field.max
      if (field.values) out.enum = [...field.values]
      break
    case 'boolean':
      out.type = 'boolean'
      break
    case 'string':
      out.type = 'string'
      if (field.maxLength) out.maxLength = field.maxLength
      break
    case 'enum':
      out.enum = [...field.values]
      break
    case 'color':
      out.type = 'string'
      out.pattern = field.named ? '^(#[0-9a-fA-F]{6}|foreground|background)$' : '^#[0-9a-fA-F]{6}$'
      break
    case 'array':
      out.type = 'array'
      out.items = fieldSchema(field.items)
      if (field.minItems !== undefined) out.minItems = field.minItems
      if (field.maxItems !== undefined) out.maxItems = field.maxItems
      break
    case 'object':
      Object.assign(out, objectSchema(field.fields))
      break
    case 'map':
      out.type = 'object'
      out.additionalProperties = fieldSchema(field.values)
  }
  // the guide keeps descriptions but not the limits: the range is said in words too
  const range =
    field.type === 'number' && (field.min !== undefined || field.max !== undefined)
      ? `${field.min ?? 'any'} to ${field.max ?? 'any'}`
      : field.type === 'color'
        ? field.named
          ? '#rrggbb, foreground or background'
          : '#rrggbb'
        : undefined
  const description = [field.description, range].filter(Boolean).join('; ')
  if (description) out.description = description
  return out
}

function objectSchema(fields: Record<string, Field>): JsonSchema {
  const required = Object.keys(fields).filter((k) => fields[k]!.required)
  return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, fieldSchema(f)])),
    ...(required.length ? { required } : {}),
  }
}

/** an op's input schema, with its `op` */
function opSchema(def: OpDef): JsonSchema {
  if (def.schema) return def.schema
  const schema = objectSchema(def.fields)
  return {
    ...schema,
    properties: { op: { const: def.op }, ...schema.properties },
    required: ['op', ...(schema.required ?? [])],
  }
}

const NEEDS: Record<Need, string> = {
  model:
    'needs its model (the cut-out, upscale, denoise or colorize model), which runs in the GladOffice app',
  vision: 'needs a model that reads pictures',
  browser: "needs the browser's text drawing (the GladOffice app)",
  ocr: 'needs the text recognizer and its language files, which run in the GladOffice app',
}
export const needText = (need: Need, withColorize = colorizeShipped()): string =>
  withColorize ? NEEDS[need] : NEEDS[need].replace('denoise or colorize', 'or denoise')

const bodies = new Map<boolean, OpCatalogBody>()
/** the catalogue as the guide and the CLI read it */
export function imageOpCatalogBody(withColorize = colorizeShipped()): OpCatalogBody {
  let body = bodies.get(withColorize)
  if (body) return body
  body = {
    domain: 'image',
    groups: GROUPS.map((name) => ({
      name,
      summary: withColorize
        ? GROUP_SUMMARY[name]
        : GROUP_SUMMARY[name].replace(COLORIZE_SUMMARY, ''),
      ops: imageOps(withColorize)
        .filter((d) => d.group === name)
        .map((d) => d.op),
    })),
    ops: imageOps(withColorize).map((def): OpEntry => {
      const schema = opSchema(def)
      const note = [def.note, def.needs ? needText(def.needs, withColorize) : '']
        .filter(Boolean)
        .join('; ')
      return {
        op: def.op,
        group: def.group,
        signature: signatureOf(schema),
        ...(note ? { note } : {}),
        schema,
        ...(def.examples ? { examples: def.examples } : {}),
        ...(def.fieldAliases ? { fieldAliases: def.fieldAliases } : {}),
      }
    }),
  }
  bodies.set(withColorize, body)
  return body
}

export const usageOf = (def: OpDef): string =>
  `Usage: ${def.op} ${signatureOf(opSchema(def))} (fields: guide image ${def.group})`
