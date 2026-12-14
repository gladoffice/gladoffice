// SPDX-License-Identifier: Apache-2.0
/**
 * The strokes and outlines of `image_apply` (docs/spec/image-editor.md, AI → Strokes and
 * outlines): brush, eraser and smudge along a list of points, lasso, polygonal lasso and
 * quick selection from points, and content-aware fill of the selection, run by the tools'
 * own code with the agent's path in place of the pointer (no smoothing, full pen pressure).
 * Nothing here needs a browser: the fill runs in the patch worker, or in-process where the
 * caller gives `fill` (the command line; `inProcessFill` in ./index.ts).
 */
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { Stroke, TIP_SHAPES, type Dynamics, type Tip } from '../paint'
import { fillSelection, type Fill } from '../patch'
import { bounds, combine, lassoMask, type SelectMode } from '../selection'
import { QuickGrow } from '../tools/select2/grow'
import { strokeRuns } from './path'
import type { OpError } from '@gladoffice/platform/op-catalog'
import type { Field, OpDef } from './catalog'
import { POINT } from './fields'

const points = (min: number, max: number, description: string): Field => ({
  type: 'array',
  items: POINT,
  minItems: min,
  maxItems: max,
  required: true,
  description,
})
const PATH = points(
  1,
  2000,
  'the stroke path, [x, y] picture pixels in order; one point is one dab',
)
const SIZE: Field = {
  type: 'number',
  min: 1,
  max: 300,
  description: 'brush diameter, px; default 16',
}
const HARDNESS: Field = {
  type: 'number',
  min: 0,
  max: 100,
  description: 'percent of the radius at full strength; default 70',
}
const OPACITY: Field = { type: 'number', min: 1, max: 100, description: 'percent; default 100' }
/** Tools › Brush tip and taper; later brushes add fields here and in DYNAMICS, never a new op shape */
const TIP: Field = {
  type: 'object',
  description:
    'the brush tip; default a round tip. A painterly dab: {"shape":"bristle","roundness":35,"angle":90,"angleFollowsStroke":true}',
  fields: {
    shape: {
      type: 'enum',
      values: TIP_SHAPES,
      description:
        'round (circle or ellipse), flat (a chisel: rectangle with rounded corners) or bristle (flat, in streaks along the stroke); default round',
    },
    roundness: {
      type: 'number',
      min: 1,
      max: 100,
      description: "percent, the tip's short axis over its long one; default 100",
    },
    angle: {
      type: 'number',
      min: -180,
      max: 180,
      description: "degrees clockwise from the x axis to the tip's long axis; default 0",
    },
    angleFollowsStroke: {
      type: 'boolean',
      description:
        "angle is measured from the stroke's direction (90: a flat tip's full width along any curve); default false",
    },
  },
}
const DYNAMICS: Field = {
  type: 'object',
  description: 'what changes along the stroke',
  fields: {
    taperStart: {
      type: 'number',
      min: 0,
      max: 1000,
      description: 'px of the way over which the size grows from a point; default 0',
    },
    taperEnd: {
      type: 'number',
      min: 0,
      max: 1000,
      description: 'px of the way over which the size shrinks to a point at the end; default 0',
    },
  },
}
const LAYER: Field = {
  type: 'number',
  min: 0,
  integer: true,
  description: 'layer index from image_read; default the active layer',
}
const MODE: Field = {
  type: 'enum',
  values: ['replace', 'add', 'subtract'],
  description: 'with the current selection (default replace)',
}

/** the paint group's strokes, the select group's outlines and the retouch group's fill */
export const STROKE_OPS: OpDef[] = [
  {
    op: 'brush',
    group: 'paint',
    name: 'brush',
    note: "the Brush tool's stroke along the path, inside the selection, on the layer's pixels (never its mask)",
    fields: {
      points: PATH,
      color: { type: 'color', named: true, description: 'default foreground' },
      size: SIZE,
      hardness: HARDNESS,
      opacity: OPACITY,
      tip: TIP,
      dynamics: DYNAMICS,
      layer: LAYER,
    },
    examples: [
      '{"op":"brush","points":[[40,60],[120,64],[200,90]],"color":"#e63946","size":12}',
      '{"op":"brush","points":[[40,60],[52,58]],"color":"#4a7fb5","size":10,"tip":{"shape":"bristle","roundness":35,"angle":90,"angleFollowsStroke":true},"dynamics":{"taperStart":3,"taperEnd":6}}',
    ],
  },
  {
    op: 'eraser',
    group: 'paint',
    name: 'eraser',
    note: 'lowers the alpha under the path by opacity (100: transparent), inside the selection',
    fields: {
      points: PATH,
      size: SIZE,
      hardness: HARDNESS,
      opacity: OPACITY,
      tip: TIP,
      dynamics: DYNAMICS,
      layer: LAYER,
    },
  },
  {
    op: 'smudge',
    group: 'paint',
    name: 'smudge',
    note: 'drags the colour under the first point along the path, inside the selection',
    fields: {
      points: PATH,
      size: SIZE,
      hardness: HARDNESS,
      strength: {
        type: 'number',
        min: 1,
        max: 100,
        description: 'percent of the colour carried along; default 60',
      },
      tip: TIP,
      dynamics: DYNAMICS,
      layer: LAYER,
    },
  },
  {
    op: 'selectLasso',
    group: 'select',
    name: 'lasso',
    note: 'the freehand outline through the points, closed back to the first (the Lasso tool)',
    fields: { points: points(3, 2000, '[x, y] picture pixels along the outline'), mode: MODE },
  },
  {
    op: 'selectPolygon',
    group: 'select',
    name: 'lassoPolygon',
    note: 'the polygon with these corners (the Polygonal lasso)',
    fields: {
      points: points(3, 200, "[x, y] picture pixels, the polygon's corners in order"),
      mode: MODE,
    },
    examples: ['{"op":"selectPolygon","points":[[10,10],[200,20],[120,180]]}'],
  },
  {
    op: 'quickSelect',
    group: 'select',
    name: 'quickSelect',
    note: 'Quick selection brushed through the seed points: selects them and grows over neighbouring pixels of similar colour, stopping at edges; samples the active layer, or the visible picture with sampleAll',
    fields: {
      points: points(1, 2000, '[x, y] picture pixels the brush passes through, in order'),
      size: SIZE,
      sampleAll: {
        type: 'boolean',
        description: 'sample the visible picture instead of the layer',
      },
      mode: MODE,
    },
  },
  {
    op: 'contentAwareFill',
    group: 'retouch',
    name: 'contentAwareFill',
    note: 'fills the selected pixels of the layer from the rest of the picture (the Select menu\'s Content-aware fill); the selection stays. To remove an object: selectSubject or selectDescription (or selectLasso round it), then contentAwareFill {"expand":4}',
    fields: {
      expand: {
        type: 'number',
        min: 0,
        max: 50,
        integer: true,
        description: 'px to grow the hole first, so a soft edge leaves no halo; default 0',
      },
      layer: LAYER,
    },
    examples: [
      '[{"op":"selectLasso","points":[[8,8],[21,8],[21,21],[8,21]]},{"op":"contentAwareFill","expand":4},{"op":"selectNone"}]',
    ],
  },
]
export const STROKE_OP_NAMES: ReadonlySet<string> = new Set(STROKE_OPS.map((d) => d.op))

/** what the ops get from `image_apply`: its layer pick, pixel check, colours and rejection */
interface StrokeHelpers {
  /** makes the op's `layer` the active one; its index */
  pick(): number
  /** rejects a layer without pixels */
  needPixels(): void
  /** a colour field's value as RGB */
  rgb(color: string): [number, number, number]
  fail(message: string, reason?: 'out_of_range'): OpError
  /** the content-aware fill in this thread, where there is no Worker */
  fill?: Fill
}

type Raw = Record<string, unknown>

/** one op of STROKE_OPS, applied as its own named history step inside the batch; its summary line */
export async function strokeOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Raw,
  h: StrokeHelpers,
): Promise<string> {
  const { width: W, height: H } = doc
  const path = raw.points as [number, number][] | undefined
  const size = (raw.size as number | undefined) ?? 16
  // the path cut to the picture grown by the brush, so the dabs' work stays bounded (./path.ts)
  // a flat tip's corner reaches past its radius, at most by √2
  const reach = raw.tip ? (size / 2) * Math.SQRT2 : size / 2
  const runs = () => strokeRuns(path!, W, H, reach, (message) => h.fail(message, 'out_of_range'))
  switch (def.op) {
    case 'selectLasso':
    case 'selectPolygon': {
      const mask = lassoMask(W, H, path!)
      if (!bounds(mask, W, H))
        throw h.fail(`the outline encloses no pixel of the ${W} × ${H} picture`, 'out_of_range')
      return select(doc, def.name, mask, raw.mode, def.op === 'selectLasso' ? 'lasso' : 'polygon')
    }
    case 'quickSelect': {
      const [first, ...rest] = runs()
      const layer = doc.layer.pixels
      const src = raw.sampleAll || !layer.width ? doc.flatten() : layer
      const grow = new QuickGrow(src, size, first![0]![0], first![0]![1])
      for (const [x, y] of first!.slice(1)) grow.to(x, y)
      for (const run of rest) {
        grow.jump(...run[0]!)
        for (const [x, y] of run.slice(1)) grow.to(x, y)
      }
      return select(doc, def.name, grow.grown, raw.mode, 'quick selection')
    }
    case 'contentAwareFill':
      return contentAwareFill(doc, raw, h)
  }
  // brush, eraser, smudge: the Brush tool's stroke (src/editor/pointer.ts)
  h.pick()
  h.needPixels()
  const parts = runs()
  const layer = doc.layers[doc.active]!
  const edit = doc.begin(def.name, layer)
  if (!edit) return ''
  const stroke = new Stroke(layer.pixels, edit, {
    mode: def.op as 'brush' | 'eraser' | 'smudge',
    size,
    opacity: ((raw.opacity as number | undefined) ?? 100) / 100,
    hardness: ((raw.hardness as number | undefined) ?? 70) / 100,
    color: h.rgb((raw.color as string | undefined) ?? 'foreground'),
    strength: ((raw.strength as number | undefined) ?? 60) / 100,
    mask: doc.selection,
    ...strokeLook(raw),
  })
  for (const run of parts) {
    stroke.lift()
    for (const [x, y] of run) stroke.to(x, y, 1)
  }
  stroke.finish()
  doc.commit(edit)
  const box = Number.isFinite(stroke.box[0]) ? stroke.box : null
  return box
    ? `${def.op} on #${doc.active}, box ${box.join(', ')}`
    : `${def.op} on #${doc.active}: no pixel under the path`
}

/** an op's `tip` and `dynamics` in the engine's units (roundness a fraction) */
function strokeLook(raw: Raw): { tip?: Partial<Tip>; dynamics?: Partial<Dynamics> } {
  const tip = raw.tip as (Partial<Tip> & { roundness?: number }) | undefined
  return {
    tip: tip && {
      ...tip,
      ...(tip.roundness === undefined ? {} : { roundness: tip.roundness / 100 }),
    },
    dynamics: raw.dynamics as Partial<Dynamics> | undefined,
  }
}

/** the selection a path op makes, met with the current one, as a step named after its tool */
function select(
  doc: PictureDoc,
  label: Key,
  mask: Uint8Array,
  mode: unknown,
  what: string,
): string {
  const next = combine(doc.selection, mask, (mode as SelectMode | undefined) ?? 'replace')
  doc.selection = bounds(next, doc.width, doc.height) ? next : null
  doc.selectionStep(label)
  return doc.selection ? `${what} selected` : `${what}: nothing left selected`
}

/**
 * every pixel within `r` px (a square) of a selected one, fully selected: the square is a
 * row pass then a column pass, each a sliding count of selected pixels in its window, so the
 * work is linear in the picture whatever `r` is
 */
function expanded(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const rows = new Uint8Array(w * h)
  const out = new Uint8Array(w * h)
  /** `to[at + k·step]` set where `from` has a selected pixel within r of it along the line of n */
  const pass = (from: Uint8Array, to: Uint8Array, at: number, step: number, n: number) => {
    let count = 0
    for (let k = 0; k < Math.min(r, n); k++) if (from[at + k * step]) count++
    for (let k = 0; k < n; k++) {
      if (k + r < n && from[at + (k + r) * step]) count++
      if (k - r - 1 >= 0 && from[at + (k - r - 1) * step]) count--
      if (count) to[at + k * step] = 255
    }
  }
  for (let y = 0; y < h; y++) pass(mask, rows, y * w, 1, w)
  for (let x = 0; x < w; x++) pass(rows, out, x, w, h)
  return out
}

async function contentAwareFill(doc: PictureDoc, raw: Raw, h: StrokeHelpers): Promise<string> {
  h.pick()
  h.needPixels()
  const selection = doc.selection
  if (!selection || !bounds(selection, doc.width, doc.height))
    throw h.fail(
      'there is no selection to fill: select what to remove first (selectSubject, selectDescription, selectLasso, selectRect), then contentAwareFill',
    )
  const expand = (raw.expand as number | undefined) ?? 0
  const hole = expand ? expanded(selection, doc.width, doc.height, expand) : selection
  const box = bounds(hole, doc.width, doc.height)!
  const layer = doc.layers[doc.active]!
  const edit = doc.begin('contentAwareFill', layer)
  if (!edit) return ''
  edit.touch(...box)
  await fillSelection(layer.pixels, hole, h.fill)
  doc.commit(edit)
  return `contentAwareFill on #${doc.active}, box ${box.join(', ')}`
}
