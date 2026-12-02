// SPDX-License-Identifier: Apache-2.0
// A line's two ends, an arc's angles, a stroke's end fade, its drawn kind and passes and a
// shape's hand-drawn fill as updateElement and addElement write them (docs/spec/
// agent-editors.md, Fields; editors/design-formatting.md, Stroke fade, Hand-drawn fills).
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { SKETCH_FILL_STYLES, STROKE_KINDS, type CanvasElement, type LineElement } from '../types'
import { connectorBox, connectorEnds } from '../utils/connectors'

/** the fields, as design-ops' SETTABLE holds them */
export const STROKE_SETTABLE = {
  x1: z.number().describe('px'),
  y1: z.number().describe('px'),
  x2: z.number().describe('px'),
  y2: z.number().describe('px'),
  startAngle: z.number().min(-3600).max(3600).describe('degrees'),
  endAngle: z.number().min(-3600).max(3600).describe('degrees'),
  strokeFade: z.number().min(0).max(1),
  fillSketch: z
    .object({
      style: z.enum(SKETCH_FILL_STYLES),
      angle: z.number().optional(),
      gap: z.number().min(2).max(100).optional(),
      width: z.number().min(0.25).max(20).optional(),
      roughness: z.number().min(0).max(1).optional(),
    })
    .strict()
    .nullable(),
  strokeKind: z.enum(STROKE_KINDS).nullable(),
  strokePasses: z.union([z.literal(1), z.literal(2)]),
}
type Key = keyof typeof STROKE_SETTABLE
type Own = Partial<{ [K in Key]: z.infer<(typeof STROKE_SETTABLE)[K]> }>

const ENDS = ['x1', 'y1', 'x2', 'y2'] as const
const ANGLES = ['startAngle', 'endAngle'] as const
const DRAWN = ['strokeKind', 'strokePasses'] as const
/** the keys a line and a shape take besides design-ops' own */
export const STROKE_KEYS: { line: Key[]; shape: Key[] } = {
  line: [...ENDS, ...DRAWN],
  shape: [...ANGLES, 'strokeFade', 'fillSketch', ...DRAWN],
}

/** the shapes drawn between a start and an end angle: their adjustments adj1 and adj2 */
const ANGLED = ['prst:arc', 'prst:blockArc', 'prst:pie', 'prst:chord']

/** the guide's line for them (designElementFields) */
export const STROKE_GUIDE = `  line x1, y1, x2, y2: its two ends (page px), e.g. a diagonal ray {type: "line", x1: 100, y1: 100, x2: 500, y2: 400}; instead of x, y, width (any one moves that end, the others stay). startAngle, endAngle (an arc, blockArc, pie or chord: degrees clockwise from 3 o'clock, 270 is 12 o'clock; drawn clockwise from start to end): a rainbow band is {type: "shape", shapeId: "arc", startAngle: 180, endAngle: 0, strokeWidth: 24}. strokeFade (a shape, 0..1): its stroke fades out over that share of its length at its end. fillSketch (a shape): a hand-drawn fill in its fill colour, {style: ${SKETCH_FILL_STYLES.join(' | ')}, angle (degrees, default -41), gap (px, 2..100, default 8), width (px, 0.25..20, default 1.5), roughness (0..1, default 0.5)}, e.g. a sketchy blob {fill: "#e4572e", fillSketch: {style: "hachure"}}; null removes it. strokeKind: a drawn line (${STROKE_KINDS.slice(0, 7).join(', ')}, …; null a plain stroke); strokePasses: 2 draws a hand-drawn line twice (the double sketchy outline), 1 once.`

/** `set` parted into the fields here and the rest */
function partStrokeFields(set: Record<string, unknown>): {
  own: Own
  rest: Record<string, unknown>
} {
  const own: Record<string, unknown> = {}
  const rest: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(set))
    if (k in STROKE_SETTABLE) own[k] = v
    else rest[k] = v
  return { own: own as Own, rest }
}

/** a line's ends in page px: a connector's corners, a plain line's segment turned with it */
function endsOf(el: LineElement) {
  if (el.connector) return connectorEnds(el)
  const a = ((el.rotation ?? 0) * Math.PI) / 180
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  const dx = (Math.cos(a) * el.width) / 2
  const dy = (Math.sin(a) * el.width) / 2
  return { start: { x: cx - dx, y: cy - dy }, end: { x: cx + dx, y: cy + dy } }
}

/** a whole turn's angle in PowerPoint's 1/60000 degree, 0 to under 360° */
const ooxmlAngle = (deg: number) => Math.round((((deg % 360) + 360) % 360) * 60000) % 21600000

/**
 * Write the fields of `own` on `el` (after the rest of `set`); a message when they do not
 * fit it: ends on a line given with its box, angles on a shape without them.
 */
function writeStrokeFields(
  el: CanvasElement,
  own: Own,
  set: Record<string, unknown>,
): string | null {
  const ends = ENDS.filter((k) => own[k] !== undefined)
  if (ends.length && el.type === 'line') {
    const box = ['x', 'y', 'width', 'height'].filter((k) => set[k] !== undefined)
    if (box.length)
      return `a line's ends (x1, y1, x2, y2) cannot come with ${box.join(', ')}: give one or the other`
    const { start, end } = endsOf(el)
    const from = { x: own.x1 ?? start.x, y: own.y1 ?? start.y }
    const to = { x: own.x2 ?? end.x, y: own.y2 ?? end.y }
    const b = connectorBox(from, to)
    const c = {
      ...el.connector,
      kind: el.connector?.kind ?? 'straight',
    } as LineElement['connector'] & object
    if (own.x1 !== undefined || own.y1 !== undefined) delete c.start
    if (own.x2 !== undefined || own.y2 !== undefined) delete c.end
    if (b.flipH) c.flipH = true
    else delete c.flipH
    if (b.flipV) c.flipV = true
    else delete c.flipV
    Object.assign(el, { x: b.x, y: b.y, width: b.width, height: b.height, rotation: 0 })
    el.connector = c
  }
  const angles = ANGLES.filter((k) => own[k] !== undefined)
  if (angles.length) {
    if (el.type !== 'shape' || !ANGLED.includes(el.shapeId))
      return `${angles.join(', ')}: only an arc, blockArc, pie or chord takes angles (shapeId ${ANGLED.join(', ')})`
    el.adjust = {
      ...el.adjust,
      ...(own.startAngle !== undefined ? { adj1: ooxmlAngle(own.startAngle) } : {}),
      ...(own.endAngle !== undefined ? { adj2: ooxmlAngle(own.endAngle) } : {}),
    }
  }
  if (own.strokeFade !== undefined && el.type === 'shape') {
    if (own.strokeFade > 0) el.strokeFade = own.strokeFade
    else delete el.strokeFade
  }
  // a hand-drawn fill replaces a picture or pattern fill; the fill stays its colour
  if (own.fillSketch !== undefined && el.type === 'shape') {
    if (own.fillSketch) {
      el.fillSketch = { ...own.fillSketch }
      delete el.fillPattern
      delete el.fillImage
    } else delete el.fillSketch
  }
  if (el.type === 'shape' || el.type === 'line') {
    // a kind set here draws with its own defaults, as the Line kind list does
    if (own.strokeKind !== undefined) {
      if (own.strokeKind) el.strokeKind = own.strokeKind
      else delete el.strokeKind
      delete el.strokeParams
    }
    if (own.strokePasses === 2) el.strokePasses = 2
    else if (own.strokePasses === 1) delete el.strokePasses
    // only a hand-drawn line has passes
    if (el.strokeKind !== 'hand-drawn') delete el.strokePasses
  }
  return null
}

/** `set` written on `el`: the rest by `write`, then the fields here (an OpError when they do not fit) */
export function writeWith(
  el: CanvasElement,
  set: Record<string, unknown>,
  write: (rest: Record<string, unknown>) => void,
): void {
  const { own, rest } = partStrokeFields(set)
  write(rest)
  const bad = writeStrokeFields(el, own, set)
  if (bad) throw new OpError(bad)
}

/** a new element from `fields`: the rest by `make`, then the fields here; a message when they do not fit */
export function buildWith<E extends CanvasElement>(
  fields: Record<string, unknown>,
  make: (rest: Record<string, unknown>) => E,
): E | string {
  const { own, rest } = partStrokeFields(fields)
  const el = make(rest)
  return writeStrokeFields(el, own, fields) ?? el
}

/** a straight connector's ends as `design_read` shows them */
export function lineEnds(el: LineElement): { x1: number; y1: number; x2: number; y2: number } {
  const { start, end } = connectorEnds(el)
  const r = (v: number) => Math.round(v * 100) / 100
  return { x1: r(start.x), y1: r(start.y), x2: r(end.x), y2: r(end.y) }
}
