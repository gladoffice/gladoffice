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
import {
  BRUSH_FIELDS,
  fieldValue,
  strokeLook,
  strokeMediaIds,
  TOOL_START,
  type BrushField,
  type BrushTool,
} from '../brush/fields'
import { GROUPS } from '../brush/start'
import type { GrayMap } from '../brush/grain'
import { isPaperId, type PaperId, type TipId } from '../brush/ids'
import { BRUSH_PRESETS, toolPresetValues } from '../brush/presets'
import { en as lateEn } from '../late/locales/en'
import { en as mainEn } from '../locales/en'
import { Stroke } from '../stroke'
import { fillSelection, type Fill } from '../patch'
import { bounds, combine, lassoMask, type SelectMode } from '../selection'
import { QuickGrow } from '../tools/select2/grow'
import { strokeRuns } from './path'
import type { OpError } from '@gladoffice/platform/op-catalog'
import type { Field, OpDef } from './catalog'
import { POINT, num } from './fields'

const points = (min: number, max: number, description: string): Field => ({
  type: 'array',
  items: POINT,
  minItems: min,
  maxItems: max,
  required: true,
  description,
})
const PATH: Field = {
  type: 'array',
  items: {
    type: 'array',
    items: num(),
    minItems: 2,
    maxItems: 4,
  },
  minItems: 1,
  maxItems: 2000,
  required: true,
  description:
    "the stroke path in order, each point [x, y] in picture pixels, [x, y, pressure] with a pen pressure 0–1 or [x, y, pressure, time] with the time in milliseconds; one point is one dab. A pressure drives the brush's pressure curves (dynamics.sizeCurve, flowCurve; 1 when missing)",
}
const SIZE: Field = {
  type: 'number',
  min: 1,
  max: 300,
  description: 'brush diameter, px; default 16',
}
/** the objects of BRUSH_FIELDS's dotted paths; later batches add fields to them, never a new op shape */
const GROUP_NOTES: Record<string, string> = {
  tip: 'the brush tip; default a round tip. A painterly dab: {"shape":"bristle","roundness":35,"angle":90,"angleFollowsStroke":true}',
  dynamics: "what changes along the stroke: the tapers, the pen pressure's curves, the jitter",
  texture: "the paper's grain under the stroke",
  ink: 'the ink the stroke starts with and how fast it runs dry',
  wet: 'wet media, brush only: pickup drags the picture\'s wet colour along (oil, gouache); edgeDarkening or granulation above 0 makes the stroke a transparent watercolour wash. A wash: {"edgeDarkening":60,"granulation":40} with opacity 45 on the paper "watercolour"',
}

/** the built-in presets as the guide lists them: id, the app's name, the fields each sets */
const PRESET_NOTE = `a built-in brush (the app's presets), applied first; any field given here changes it. Without one, the brush and eraser paint with round (the eraser at hardness 100) and the smudge with soft-round, as the tools start. ${BRUSH_PRESETS.map(
  (p) => `${p.id} (${lateEn[p.name]}): ${JSON.stringify(p.values)}`,
).join('; ')}`

/** a brush field as an op field: its range, what it is, its default and its label in the app */
function opField(f: BrushField): Field {
  const label = f.section === 'bar' ? mainEn[f.label] : lateEn[f.label]
  const unit = f.type === 'number' ? (f.unit === '°' ? ', degrees' : `, ${f.unit}`) : ''
  const description = `${f.description}${unit}; default ${String(f.default)} (the app's ${label})`
  if (f.type === 'number') return { type: 'number', min: f.min, max: f.max, description }
  if (f.type === 'enum') return { type: 'enum', values: f.values, description }
  return { type: 'boolean', description }
}

/** the fields of the `brush`, `eraser` and `smudge` ops, from the brush's field table */
function brushOpFields(tool: BrushTool): Record<string, Field> {
  const fields: Record<string, Field> = {
    points: PATH,
    preset: { type: 'enum', values: BRUSH_PRESETS.map((p) => p.id), description: PRESET_NOTE },
  }
  if (tool === 'brush')
    fields.color = { type: 'color', named: true, description: 'default foreground' }
  for (const f of BRUSH_FIELDS) {
    if (!f.tools.includes(tool)) continue
    const [group, name] = f.path.includes('.') ? f.path.split('.') : ['', f.path]
    if (!group) {
      fields[name!] = opField(f)
      continue
    }
    const note = GROUP_NOTES[group]
    const object = (fields[group] ??= {
      type: 'object',
      ...(note === undefined ? {} : { description: note }),
      fields: {},
    }) as Field & { type: 'object' }
    object.fields[name!] = opField(f)
  }
  fields.seed = {
    type: 'number',
    min: 0,
    integer: true,
    description:
      'the seed of the jitter, the splashes and the bristles; the same seed paints the same stroke; default one from the first point',
  }
  fields.pressureFromSpeed = {
    type: 'boolean',
    description:
      "points with times and no pen: the speed gives the pressure (fast is light), as the app's Pressure from speed",
  }
  fields.layer = LAYER
  return fields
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
    fields: brushOpFields('brush'),
    examples: [
      '{"op":"brush","points":[[40,60],[120,64],[200,90]],"color":"#e63946","size":12}',
      '{"op":"brush","points":[[40,60],[52,58]],"color":"#4a7fb5","size":10,"tip":{"shape":"bristle","roundness":35,"angle":90,"angleFollowsStroke":true},"dynamics":{"taperStart":3,"taperEnd":6}}',
      '{"op":"brush","preset":"flying-white","points":[[60,200,0.6],[300,190,1],[620,210,0.8]],"color":"#111111","texture":{"paper":"xuan"}}',
    ],
  },
  {
    op: 'eraser',
    group: 'paint',
    name: 'eraser',
    note: 'lowers the alpha under the path by opacity (100: transparent), inside the selection',
    fields: brushOpFields('eraser'),
  },
  {
    op: 'smudge',
    group: 'paint',
    name: 'smudge',
    note: 'drags the colour under the first point along the path, inside the selection',
    fields: brushOpFields('smudge'),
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
  /** a bitmap tip's or paper's maps where the files cannot be fetched (the command line: drawnBrushMedia) */
  media?: (id: TipId | PaperId) => Promise<readonly GrayMap[]>
}

/** an op's brush: its preset's values with the op's own fields over them, group by group */
function opBrush(raw: Raw, tool: BrushTool = 'brush'): Raw {
  // without a preset, the one the tool starts with in the editor
  const start = TOOL_START[tool] ? tool : 'brush'
  const preset = (toolPresetValues(start, (raw.preset as string) ?? TOOL_START[start].preset) ??
    TOOL_START[start].values) as Raw
  const out: Raw = { ...preset, ...raw }
  for (const group of GROUPS) out[group] = { ...(preset[group] as Raw), ...(raw[group] as Raw) }
  return out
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
  const path = raw.points as [number, number, ...number[]][] | undefined
  const brush = opBrush(raw, def.op as BrushTool)
  const n = (key: string) => fieldValue(brush, key) as number
  const size = n('size')
  // the path cut to the picture grown by the brush, so the dabs' work stays bounded (./path.ts)
  // a flat tip's corner reaches past its radius, at most by √2, and a scattered dab further
  const turned = fieldValue(brush, 'tip.shape') !== 'round' || n('tip.roundness') < 100
  const reach = (turned ? (size / 2) * Math.SQRT2 : size / 2) + (size * n('dynamics.scatter')) / 100
  const runs = () => strokeRuns(path!, W, H, reach, (message) => h.fail(message, 'out_of_range'))
  switch (def.op) {
    case 'selectLasso':
    case 'selectPolygon': {
      const mask = lassoMask(
        W,
        H,
        path!.map(([x, y]) => [x, y] as const),
      )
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
        grow.jump(run[0]![0], run[0]![1])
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
  // the paper is the picture's: a stroke that names one lays the picture on it
  const paper = (brush.texture as Raw).paper
  if (isPaperId(paper)) doc.setPaper(paper)
  const load = h.media ?? (await import('../brush/media')).loadBrushMedia
  const media = new Map<TipId | PaperId, readonly GrayMap[]>()
  for (const id of strokeMediaIds(brush, doc.paper)) media.set(id, await load(id))
  const layer = doc.layers[doc.active]!
  const edit = doc.begin(def.name, layer)
  if (!edit) return ''
  const stroke = new Stroke(layer.pixels, edit, {
    mode: def.op as 'brush' | 'eraser' | 'smudge',
    size,
    opacity: n('opacity') / 100,
    hardness: n('hardness') / 100,
    color: h.rgb((raw.color as string | undefined) ?? 'foreground'),
    strength: n('strength') / 100,
    // the op paints as the CLI's does, whatever the editor's Finger painting box says
    finger: false,
    mask: doc.selection,
    ...strokeLook(brush, doc.paper, (id) => media.get(id)),
    ...(raw.seed !== undefined ? { seed: raw.seed as number } : {}),
    speedPressure: !!raw.pressureFromSpeed,
  })
  for (const run of parts) {
    stroke.lift()
    for (const [x, y, p, t] of run) stroke.to(x, y, p ?? 1, t)
  }
  stroke.finish()
  doc.commit(edit)
  const box = Number.isFinite(stroke.box[0]) ? stroke.box : null
  return box
    ? `${def.op} on #${doc.active}, box ${box.join(', ')}`
    : `${def.op} on #${doc.active}: no pixel under the path`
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
