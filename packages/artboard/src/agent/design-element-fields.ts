// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { OpError } from '@gladoffice/platform/op-catalog'
import { SHAPE_ID_NOTE } from '../data/shape-id-note'
import { isShapeId, resolveShapeId } from '../data/shapes'
import { LIMITS } from '../export/glad-limits'
import { estimateTextHeight } from '../layout/cut'
import { newImageSource } from '../media/slot'
import { ELEMENT_ROLES, SECTION_KINDS, type ElementRole } from '../roles'
import { NUMBER_STYLES } from '../text/list'
import { alignBox, setParagraphs, setPlainText, textParagraphs } from '../text/runs'
import { turnTyped } from '../text/typed-direction'
import { setAutofit } from '../components/canvas/textResize'
import {
  NEUTRAL_FILTERS,
  type CanvasElement,
  type Fill,
  type ImageFilters,
  type NumberStyle,
  type PatternFill,
} from '../types'
import { createGroup, createImage, createLine, createShape, createText } from '../utils/factory'
import { ownAlt } from '../template-rules/library-alt.mjs'
import { setShapeFill, setShapePattern } from '../utils/fills'
import { ADJUSTABLE } from '../data/adjust'
import { PATTERNS } from '../utils/pattern-presets'
import { MAX_GROUP_DEPTH } from '../utils/group-depth'
import { MASKS, RADIUS_HINT } from '../utils/mask'
import { COMPOSITE_GUIDE, COMPOSITE_KEYS, COMPOSITE_SETTABLE } from './composite-fields'
import { INTERACTIVE_GUIDE } from './interactive-ops'
import { FORM_GUIDE } from './form-ops'
import {
  LIVING_GUIDE,
  livingField,
  setLiving,
  writeLiving,
  type LivingField,
} from './living-fields'
import { color, fill, fontName, fontStretch, fontVariation, paragraphs } from './op-common'
import * as strokes from './stroke-fields'

const gap = z.number().min(0).max(LIMITS.gap)
const insets = z.object({ l: gap, t: gap, r: gap, b: gap }).strict()
const strokeStyle = z.enum(['solid', 'dashed', 'dotted', 'dash-dot'])
const lineCap = z.enum(['none', 'arrow', 'triangle', 'circle', 'square', 'bar'])
const textStyle = {
  fontFamily: fontName,
  fontSize: z.number().min(6).max(600).describe('px'),
  fontWeight: z.number().min(1).max(1000).describe('CSS weight units'),
  italic: z.boolean(),
  underline: z.boolean(),
  strike: z.boolean(),
  align: z.enum(['left', 'center', 'right', 'justify']),
  lineHeight: z.number().min(0.5).max(4).describe('× the font size'),
  letterSpacing: z.number().min(-0.5).max(0.8).describe('em'),
  color,
}

/**
 * The fields updateElement and addElement may write, with their values checked; what
 * needs more than a field (effects, animations, links, picture fills, table and chart
 * contents) has an op of its own.
 */
const SETTABLE = {
  x: z.number().describe('px, any'),
  y: z.number().describe('px, any'),
  width: z.number().positive().describe('px'),
  height: z.number().positive().describe('px'),
  rotation: z.number().describe('degrees'),
  opacity: z.number().min(0).max(1),
  name: z.string(),
  role: z.enum(ELEMENT_ROLES),
  hidden: z.boolean(),
  locked: z.boolean().describe('locked elements cannot be selected or moved on the canvas'),
  ...COMPOSITE_SETTABLE,
  ...strokes.STROKE_SETTABLE,
  // text (fontFamily … color also tables)
  text: z.string().min(1),
  ...textStyle,
  fontStretch,
  fontVariation,
  textTransform: z.enum(['none', 'uppercase', 'lowercase', 'capitalize']),
  listStyle: z.enum(['none', 'bullet', 'number']),
  backgroundColor: color.describe('text highlight behind the box'),
  strokeColor: color.describe('text outline'),
  verticalAlign: z.enum(['top', 'middle', 'bottom']),
  autoHeight: z.boolean(),
  autofit: z
    .enum(['none', 'shrink', 'resize'])
    .describe('Text box options › Autofit: shrink text on overflow, or the box follows its text'),
  wrap: z.boolean(),
  columns: z.number().int().min(1).max(16),
  columnGap: gap.describe('px'),
  insets,
  bulletChar: z.string().regex(/^[\s\S]$/u, 'one character'),
  bulletColor: color,
  bulletSize: z.number().min(25).max(400).describe('% of the text'),
  numberStyle: z.enum(NUMBER_STYLES as [NumberStyle, ...NumberStyle[]]),
  numberStart: z.number().int().min(1).max(LIMITS.numberStart),
  vertical: z.enum(['vert', 'vert270', 'stacked']),
  // shapes and lines
  shapeId: z
    .string()
    .min(1)
    .transform((name, ctx) => {
      const id = resolveShapeId(name)
      if (id) return id
      ctx.addIssue({ code: 'custom', message: `unknown shape "${name}"; ${SHAPE_ID_NOTE}` })
      return z.NEVER
    }),
  fill,
  stroke: color,
  strokeWidth: z.number().min(0).describe('px'),
  strokeStyle,
  startCap: lineCap,
  endCap: lineCap,
  strokeCompound: z
    .enum(['dbl', 'thickThin', 'thinThick', 'tri'])
    .nullable()
    .describe('Compound type; null: single'),
  strokeCap: z.enum(['flat', 'round', 'square']).nullable().describe('Cap type; null: flat'),
  strokeJoin: z.enum(['round', 'bevel', 'miter']).nullable().describe('Join type; null: round'),
  adjust: z
    .record(z.string(), z.number())
    .nullable()
    .describe(
      "the yellow handles in PowerPoint's units (a rounded-rect's adj: corner radius, 50000 = half the shorter side); null: the shape's own",
    ),
  fillPattern: z
    .object({ preset: z.enum(PATTERNS), fg: color, bg: color })
    .strict()
    .nullable()
    .describe('Pattern fill: a PowerPoint pattern in two colours; null removes it'),
  flipH: z.boolean(),
  flipV: z.boolean(),
  // images
  alt: z.string().max(2000).describe('text alternative'),
  src: z
    .string()
    .regex(
      /^(data:(image\/(png|jpeg|webp|gif|svg\+xml|bmp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|wav|ogg));.*)?$/is,
    )
    .describe(
      'an embedded data:image URL, "" for a placeholder, a data:video URL (a video) or a data:audio URL (an audio element); in the app also "attachment:<index>", a file the user attached',
    ),
  radius: z.union([z.number().min(0), z.literal('circle')]),
  mask: z
    .string()
    .refine(isShapeId, 'not a shape of the library')
    .nullable()
    .describe(
      `a shape id to cut the picture to, which wins over radius (e.g. ${MASKS.filter((id) => id !== 'circle' && id !== 'rounded-rect').join(', ')}); null removes it`,
    ),
  cropX: z.number().min(0).max(1),
  cropY: z.number().min(0).max(1),
  cropScale: z.number().min(1),
  filters: z
    .object({
      grayscale: z.number().min(0).max(100),
      sepia: z.number().min(0).max(100),
      brightness: z.number().min(0).max(200),
      contrast: z.number().min(0).max(200),
      saturate: z.number().min(0).max(200),
      blur: z.number().min(0).max(20),
      hueRotate: z.number().min(0).max(360),
    })
    .partial()
    .strict()
    .describe('the picture filters to change; the others stay'),
  borderColor: color,
  borderWidth: z.number().min(0).describe('px'),
  pixelated: z.boolean().describe('pixel art: nearest-neighbour pixels at any size'),
  living: livingField,
  // tables
  padding: z.number().min(0).describe('px'),
  rtl: z.boolean(),
  // video and audio
  loop: z.boolean(),
  volume: z.number().min(0).max(1),
  fit: z
    .enum(['cover', 'contain'])
    .describe('a video: cover fills its box, cut at its edges; contain (default) shows it whole'),
  section: z.enum(SECTION_KINDS),
}
type SettableKey = keyof typeof SETTABLE

const COMMON_KEYS: SettableKey[] = [
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'opacity',
  'name',
  'role',
  'hidden',
  'locked',
  ...COMPOSITE_KEYS,
]
const TEXT_STYLE_KEYS = Object.keys(textStyle) as SettableKey[]
/** each element type's own keys; a type with none has no entry */
const TYPE_KEYS: Partial<Record<CanvasElement['type'], SettableKey[]>> = {
  text: [
    'text',
    ...TEXT_STYLE_KEYS,
    'fontStretch',
    'fontVariation',
    'textTransform',
    'listStyle',
    'backgroundColor',
    'strokeColor',
    'strokeWidth',
    'verticalAlign',
    'autoHeight',
    'autofit',
    'wrap',
    'columns',
    'columnGap',
    'insets',
    'bulletChar',
    'bulletColor',
    'bulletSize',
    'numberStyle',
    'numberStart',
    'vertical',
  ],
  shape: [
    'shapeId',
    'fill',
    'fillPattern',
    'stroke',
    'strokeWidth',
    'strokeStyle',
    'strokeCompound',
    'strokeCap',
    'strokeJoin',
    'adjust',
    'flipH',
    'flipV',
  ],
  line: ['stroke', 'strokeWidth', 'strokeStyle', 'startCap', 'endCap'],
  image: [
    'src',
    'alt',
    'radius',
    'mask',
    'cropX',
    'cropY',
    'cropScale',
    'flipH',
    'flipV',
    'filters',
    'borderColor',
    'borderWidth',
    'pixelated',
    ...(FEATURE_LIVING ? (['living'] as const) : []),
  ],
  group: ['section', 'alt'],
  chart: ['alt'],
  table: [...TEXT_STYLE_KEYS, 'padding', 'borderColor', 'borderWidth', 'rtl'],
  media: ['loop', 'volume', 'fit', 'cropX', 'cropY', 'cropScale', 'filters'],
}
for (const t of ['shape', 'line'] as const) TYPE_KEYS[t]!.push(...strokes.STROKE_KEYS[t])
/** the op that writes a field updateElement does not */
const OWN_OP: Record<string, string> = {
  id: 'nothing (ids stay)',
  type: 'nothing (add a new element instead)',
  children: 'groupElements / ungroupElement',
  animation: 'addAnimation / setAnimation / removeAnimation',
  animations: 'addAnimation / setAnimation / removeAnimation',
  shadow: 'setEffects',
  glow: 'setEffects',
  softEdge: 'setEffects',
  reflection: 'setEffects',
  fillImage: 'setImageFill',
  link: 'setLink',
  paragraphs: 'setRichText',
  rows: 'setTableCell / tableStructure / tableMerge',
  look: 'setTableStyle',
  chart: 'setChartData',
  calc: 'setInteractive',
  fieldName: 'setInteractive (name)',
  font: 'fontFamily, fontSize, fontWeight',
}

// the fields a null removes
const NULLS = ['mask', 'clipShape', 'blend', 'strokeCompound', 'strokeCap', 'strokeJoin'] as const
const settable = z
  .object(Object.fromEntries(Object.entries(SETTABLE).map(([k, v]) => [k, v.optional()])))
  .strict() as unknown as z.ZodType<Partial<{ [K in SettableKey]: z.infer<(typeof SETTABLE)[K]> }>>

/** The fields of `set` an element of `type` does not take, as an error; none: null. */
function foreignFields(type: CanvasElement['type'], set: object): string | null {
  const own = new Set<string>([...COMMON_KEYS, ...(TYPE_KEYS[type] ?? [])])
  if (type === 'group') own.delete('blend') // a group's parts would blend with each other
  const bad = Object.keys(set).filter((k) => !own.has(k))
  if (!bad.length) return null
  const hint =
    type === 'form'
      ? "; a form control's settings and look: setFormControl"
      : bad.includes('radius')
        ? `; ${RADIUS_HINT}`
        : ''
  return `a ${type} element takes no ${bad.join(', ')} (its fields: ${[...own].join(', ')})${hint}`
}

function sectionError(section: unknown, role: ElementRole | undefined): string | undefined {
  if (section !== undefined && role !== 'section') return 'section requires role "section"'
}

export function updateElementFields(el: CanvasElement, raw: unknown): void {
  const set = settable.safeParse(raw)
  if (!set.success) {
    const issue = set.error.issues[0]!
    throw new OpError(
      `set${issue.path.map((k) => `.${String(k)}`).join('')}: ${issueMessage(issue)}`,
    )
  }
  const { role, section } = set.data
  const error = foreignFields(el.type, set.data) ?? sectionError(section, role ?? el.role)
  if (error) throw new OpError(error)
  if (role !== undefined && role !== 'section') delete el.section
  strokes.writeWith(el, set.data, (rest) => writeFields(el, rest))
}

/** Write checked fields on an element: text and shape fills through the editor's own setters. */
function writeFields(el: CanvasElement, set: Record<string, unknown>): void {
  const { text, fill: shapeFill, filters, autofit, adjust, fillPattern, living, ...rest } = set
  Object.assign(el, rest)
  // filters change only the ones named, as the Filters sliders do
  if (filters !== undefined && (el.type === 'image' || el.type === 'media'))
    el.filters = { ...NEUTRAL_FILTERS, ...el.filters, ...(filters as Partial<ImageFilters>) }
  // a contained video is the default (docs/spec/video.md, 11, Framing a clip)
  if (set.fit === 'contain' && el.type === 'media') delete el.fit
  // a picture's mask is a shape id, an element's clip a shape, its blend a mode; null: none
  for (const k of NULLS) if (set[k] === null) delete (el as unknown as Record<string, unknown>)[k]
  // a smooth picture has no flag (design-styles.md, Pixel-art pictures)
  if (set.pixelated === false && el.type === 'image') delete el.pixelated
  // not the library picture it showed nor a slot; a video makes it a video (video.md 11)
  if (set.alt !== undefined) ownAlt(el)
  if (set.src !== undefined && el.type === 'image') newImageSource(el)
  if (living !== undefined) setLiving(el, living as LivingField)
  if (text !== undefined && el.type === 'text') setPlainText(el, text as string)
  // as the toolbar: paragraphs aligned on their own follow
  if (set.align !== undefined && el.type === 'text') alignBox(el, el.align)
  // an imported paragraph's own marker wins over the box's bullet colour: recolour it too
  const bulletColor = set.bulletColor
  if (typeof bulletColor === 'string' && el.type === 'text' && el.paragraphs?.some((p) => p.marker))
    setParagraphs(
      el,
      el.paragraphs.map((p) =>
        p.marker ? { ...p, marker: { ...p.marker, color: bulletColor } } : p,
      ),
    )
  if (shapeFill !== undefined && el.type === 'shape') setShapeFill(el, shapeFill as Fill)
  writeEdits(el, { autofit, adjust, fillPattern } as Edits)
}

type Edits = Partial<{
  autofit: 'none' | 'shrink' | 'resize'
  adjust: Record<string, number> | null
  fillPattern: PatternFill | null
}>

/** the fields written through the toolbar's own edit, after the plain ones */
function writeEdits(el: CanvasElement, { autofit, adjust, fillPattern }: Edits): void {
  if (autofit !== undefined && el.type === 'text') setAutofit(el, autofit)
  if (el.type !== 'shape') return
  if (fillPattern !== undefined) setShapePattern(el, fillPattern)
  if (adjust === null) delete el.adjust
  else if (adjust !== undefined) {
    const own = ADJUSTABLE[el.shapeId]?.defaults
    if (!own) throw new OpError(`a ${el.shapeId} shape has no adjustment handles`)
    const bad = Object.keys(adjust).filter((k) => !(k in own))
    if (bad.length)
      throw new OpError(
        `a ${el.shapeId} shape has no adjustment ${bad.join(', ')} (its: ${Object.keys(own).join(', ')})`,
      )
    el.adjust = { ...el.adjust, ...adjust }
  }
}

export const NEW_ELEMENT_TYPES = ['text', 'shape', 'image', 'line', 'group'] as const

/** A new element: the fields of updateElement, text runs or a group's children. */
const newElement = z
  .object({
    type: z.enum(NEW_ELEMENT_TYPES),
    id: z.string().optional(),
    ...Object.fromEntries(Object.entries(SETTABLE).map(([k, v]) => [k, v.optional()])),
    paragraphs: paragraphs.optional(),
    children: z.array(z.unknown()).optional(),
  })
  .strict() as unknown as z.ZodType<
  {
    type: (typeof NEW_ELEMENT_TYPES)[number]
    id?: string
    paragraphs?: z.infer<typeof paragraphs>
    children?: unknown[]
  } & Partial<{
    [K in SettableKey]: z.infer<(typeof SETTABLE)[K]>
  }>
>

/** a horizontal line given height 0 (as models write rules) gets its stroke width as height */
function zeroHeightRule(raw: unknown): unknown {
  const el = raw as { type?: unknown; height?: unknown; strokeWidth?: unknown } | null
  if (el?.type !== 'line' || el.height !== 0) return raw
  return {
    ...el,
    height: typeof el.strokeWidth === 'number' && el.strokeWidth > 0 ? el.strokeWidth : 1,
  }
}

/**
 * A new element from a model (addElement, write_design): built with the editor's factory
 * from the checked fields only; a message when a field is unknown, foreign to its type or
 * of a bad value.
 */
export function newElementOf(
  raw: unknown,
  prepare?: (raw: Record<string, unknown>) => Record<string, unknown>,
  depth = 0,
): CanvasElement | string {
  if (prepare && raw && typeof raw === 'object' && !Array.isArray(raw))
    raw = prepare(raw as Record<string, unknown>)
  const parsed = newElement.safeParse(zeroHeightRule(raw))
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    if (issue.path[0] === 'type') return 'type must be text, shape, image, line or group'
    const where = issue.path.join('.')
    return `${where ? `${where}: ` : ''}${issueMessage(issue)}`
  }
  const { type, id, paragraphs: runs, children, ...plain } = parsed.data
  const error = foreignFields(type, plain) ?? sectionError(plain.section, plain.role)
  if (error) return error
  if (runs && type !== 'text') return `a ${type} element takes no paragraphs`
  if (children && type !== 'group') return `a ${type} element takes no children`
  if (type === 'group' && depth >= MAX_GROUP_DEPTH)
    return `groups can nest at most ${MAX_GROUP_DEPTH} levels deep`
  for (const k of NULLS) if (plain[k] === null) delete plain[k]
  if (plain.pixelated === false) delete plain.pixelated
  // a new picture's filters start neutral, with the ones named on top
  if (plain.filters) plain.filters = { ...NEUTRAL_FILTERS, ...plain.filters }
  const { autofit, adjust, fillPattern, living, ...fields } = plain
  // a new element has no runs or picture fill yet: the factory takes the fields as they are
  const el = strokes.buildWith(fields, (rest) => FACTORY[type](rest as never))
  if (typeof el === 'string') return el
  try {
    writeEdits(el, { autofit, adjust, fillPattern })
  } catch (error) {
    if (error instanceof OpError) return error.message
    throw error
  }
  if (children && el.type === 'group') {
    for (const [index, child] of children.entries()) {
      const built = newElementOf(child, prepare, depth + 1)
      if (typeof built === 'string') return `children[${index}]: ${built}`
      el.children.push(built)
    }
  }
  if (runs && el.type === 'text') setParagraphs(el, runs)
  // Arabic and Hebrew stand as when typed on the canvas, unless the fields say how
  if (el.type === 'text' && !plain.align && !runs?.some((p) => p.align || p.rtl !== undefined)) {
    const typed = [...textParagraphs(el)]
    if (turnTyped('', typed, el)) setParagraphs(el, typed)
  }
  // until the canvas measures it, layout and arrange ops take the stored height as the text's own
  if (el.type === 'text' && plain.height === undefined && el.autoHeight !== false && !el.vertical)
    el.height = estimateTextHeight(el, el.width)
  if (id !== undefined) el.id = id
  if (el.type === 'image' && el.src) newImageSource(el) // a video src: a video (video.md 11)
  const refused = living && writeLiving(el, living)
  if (refused) return refused
  return el
}

/** a field's unit and range as the guide and the errors name them ("em, -1..2"); "" when none */
function fieldNote(key: string): string {
  const field = (SETTABLE as Record<string, z.ZodType>)[key]
  if (!field) return ''
  const schema = z.toJSONSchema(field, { io: 'input' }) as {
    description?: string
    minimum?: number
    maximum?: number
    exclusiveMinimum?: number
  }
  const parts: string[] = []
  // units only: longer descriptions are in the field list's own text
  if (schema.description && schema.description.length <= 24) parts.push(schema.description)
  if (schema.minimum !== undefined && schema.maximum !== undefined)
    parts.push(`${schema.minimum}..${schema.maximum}`)
  else if (schema.minimum !== undefined) parts.push(`>= ${schema.minimum}`)
  else if (schema.exclusiveMinimum !== undefined) parts.push(`> ${schema.exclusiveMinimum}`)
  else if (schema.maximum !== undefined) parts.push(`<= ${schema.maximum}`)
  return parts.join(', ')
}

/** a field with its unit and range, for the guide's field list */
const fieldLabel = (key: string) => {
  const note = fieldNote(key)
  return note ? `${key} (${note})` : key
}

/** a schema issue as a message; a field updateElement does not write names the op that
 * does, a refused value its field's unit and range */
export function issueMessage(issue: z.core.$ZodIssue): string {
  if (issue.code === 'unrecognized_keys')
    return `cannot set ${issue.keys.map((k) => (OWN_OP[k] ? `${k} (use ${OWN_OP[k]})` : k)).join(', ')}`
  const key = issue.path.at(-1)
  const note = typeof key === 'string' ? fieldNote(key) : ''
  return note ? `${issue.message} (${String(key)}: ${note})` : issue.message
}

/** The element field reference of `guide design`, after the op list. */
export const designElementFields = (): string[] => [
  'Element fields by type (updateElement.set / addElement.element):',
  `  any: ${COMMON_KEYS.map(fieldLabel).join(', ')}`,
  ...(['text', 'shape', 'line', 'image', 'group', 'table', 'chart', 'media'] as const).map(
    (type) => `  ${type}: ${TYPE_KEYS[type]!.map(fieldLabel).join(', ')}`,
  ),
  `  role: ${ELEMENT_ROLES.join(', ')}.`,
  `  section: ${SECTION_KINDS.join(', ')}; group with role "section" only.`,
  "  alt: a short sentence (at most 2,000 characters) on images, charts and groups (a group's speaks for all in it); empty for decoration.",
  '  addElement groups take children described like elements, with positions relative to the group.',
  `  ${SHAPE_ID_NOTE}. Everyday names (rectangle, square, oval, ellipse, roundRect, star) mean the closest of these; rounded corners are rounded-rect (radius is a picture's).`,
  '  addElement: give element.id to name the new element yourself (unique); later ops of the same batch can target it. Each record answers in op order with the created id.',
  '  pixelated: true draws a picture with nearest-neighbour pixels at any size (pixel art: a sprite, a pixel map); place it at a whole multiple of its pixel size (4× is usual); false makes it smooth again.',
  '  image filters: {grayscale, sepia 0..100 (0 = none, 100 = full: grayscale 100 is black and white), brightness, contrast, saturate 0..200 (100 = unchanged), blur 0..20 px, hueRotate 0..360 degrees}; name only the ones to change, the others stay.',
  ...(FEATURE_LIVING ? [LIVING_GUIDE] : []),
  COMPOSITE_GUIDE,
  strokes.STROKE_GUIDE,
  `  adjust (the shapes with yellow handles, their names and defaults): ${Object.entries(ADJUSTABLE)
    .map(([id, a]) => `${id} ${JSON.stringify(a.defaults)}`)
    .join(', ')}.`,
  '  Effects, animations, links, picture fills, table cells and chart data have ops of their own.',
  `  model3d: the fields of any element; its model comes with addModel3d, its camera with setModel3dCamera, and setModel3dInteractive makes it turn in the exported website (off: its picture only).`,
  INTERACTIVE_GUIDE,
  FORM_GUIDE,
]

const FACTORY = {
  text: createText,
  shape: createShape,
  image: createImage,
  line: createLine,
  group: createGroup,
}
