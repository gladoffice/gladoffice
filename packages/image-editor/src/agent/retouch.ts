// SPDX-License-Identifier: Apache-2.0
/**
 * The retouch ops of `image_apply` (docs/spec/image-editor.md, AI → Retouch ops): one
 * stroke of spot healing, the healing brush, the clone stamp, dodge or burn (`tone`), the blur
 * or sharpen brush (`focusBrush`) along a list of points, run by the tools' own pixel code (no smoothing,
 * full pen pressure). Nothing here needs a browser: spot healing's content-aware fill runs in
 * the patch worker, or in-process where the caller gives `fill` (the command line has no
 * `Worker`; `inProcessFill` in ./index.ts), so the fill's code never joins the page.
 */
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { fillSelection, spotHealMargin, type Fill } from '../patch'
import { bounds } from '../selection'
import { clonePaint, healStroke } from '../tools/retouch/clone-paint'
import { Dabs } from '../tools/retouch/dabs'
import { filterStroke, focusFilter, toneFilter, type ToneRange } from '../tools/paint/filters'
import type { OpError } from '@gladoffice/platform/op-catalog'
import type { Field, OpDef } from './catalog'
import { strokeRuns } from './path'

const POINT: Field = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }
const POINTS: Field = {
  type: 'array',
  items: POINT,
  minItems: 1,
  maxItems: 2000,
  required: true,
  description: 'the stroke path, [x, y] picture pixels (each ≥ 0) in order; one point is one dab',
}
const SIZE: Field = {
  type: 'number',
  min: 1,
  max: 300,
  description: 'dab diameter, px; default 16',
}
const HARDNESS: Field = {
  type: 'number',
  min: 0,
  max: 100,
  description: 'percent of the radius at full strength; default 70',
}
const PERCENT = (what: string): Field => ({
  type: 'number',
  min: 1,
  max: 100,
  description: `${what}, percent; default 50`,
})
const LAYER: Field = {
  type: 'number',
  min: 0,
  integer: true,
  description: 'layer index from image_read; default the active layer',
}
const SOURCE: Field = {
  ...POINT,
  required: true,
  description: '[x, y] the first point copies from (the Alt-click), picture pixels, each ≥ 0',
}
const SAMPLE_ALL: Field = {
  type: 'boolean',
  description: 'copy from the visible picture instead of the layer',
}

const op = (
  name: string,
  label: Key,
  note: string,
  fields: Record<string, Field>,
  example?: string,
): OpDef => ({
  op: name,
  group: 'retouch',
  name: label,
  note,
  fields: { points: POINTS, ...fields, layer: LAYER },
  ...(example ? { examples: [example] } : {}),
})

const TONE: Record<string, Field> = {
  mode: {
    type: 'enum',
    values: ['dodge', 'burn'],
    required: true,
    description: 'dodge lightens, burn darkens',
  },
  size: SIZE,
  hardness: HARDNESS,
  range: {
    type: 'enum',
    values: ['shadows', 'midtones', 'highlights'],
    description: 'default midtones',
  },
  exposure: PERCENT('exposure'),
}
const FOCUS: Record<string, Field> = {
  mode: { type: 'enum', values: ['blur', 'sharpen'], required: true },
  size: SIZE,
  hardness: HARDNESS,
  strength: PERCENT('strength'),
}

/** the retouch group's ops */
export const RETOUCH_OPS: OpDef[] = [
  op(
    'spotHeal',
    'spotHeal',
    'fills the painted area from the pixels round it (content-aware), searching within max(24, size) px of the stroke',
    { size: SIZE },
    '{"op":"spotHeal","points":[[120,80],[128,84]],"size":20}',
  ),
  op(
    'cloneStamp',
    'stamp',
    'every point copies the pixel at the offset source minus the first point, from the picture as it was before the stroke',
    {
      source: SOURCE,
      size: SIZE,
      hardness: HARDNESS,
      opacity: { type: 'number', min: 1, max: 100, description: 'percent; default 100' },
      sampleAll: SAMPLE_ALL,
    },
    '{"op":"cloneStamp","source":[40,40],"points":[[200,40],[240,40]],"size":30}',
  ),
  op(
    'healingBrush',
    'heal',
    "the clone stamp's stroke, then the painted area keeps the source's texture blended into its surroundings",
    { source: SOURCE, size: SIZE, hardness: HARDNESS, sampleAll: SAMPLE_ALL },
  ),
  op(
    'tone',
    'dodge',
    'the dodge (lighten) or burn (darken) brush on the pixels of a tonal range under the path',
    TONE,
    '{"op":"tone","mode":"burn","points":[[50,50],[90,60]],"range":"highlights"}',
  ),
  op('focusBrush', 'blur', 'the blur or sharpen brush on the pixels under the path', FOCUS),
]

/** what the retouch ops get from `image_apply`: its layer pick, pixel check and rejection */
interface RetouchHelpers {
  /** makes the op's `layer` the active one; its index */
  pick(): number
  /** rejects a layer without pixels */
  needPixels(): void
  fail(message: string, reason?: 'out_of_range'): OpError
  /** the content-aware fill in this thread, where there is no Worker */
  fill?: Fill
}

/** one retouch op, applied as its own history step inside the batch; its summary line */
export async function retouchOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Record<string, unknown>,
  h: RetouchHelpers,
): Promise<string> {
  h.pick()
  h.needPixels()
  // the layer's pixels, never its mask (as the paint ops)
  const layer = doc.layers[doc.active]!
  const pixels = layer.pixels
  const { width: W, height: H } = doc
  const path = raw.points as [number, number][]
  const size = (raw.size as number | undefined) ?? 16
  const hardness = (raw.hardness as number | undefined) ?? 70
  // the path cut to the picture grown by the brush, so the dabs' work stays bounded (./path.ts)
  const runs = strokeRuns(path, W, H, size / 2, (message) => h.fail(message, 'out_of_range'))
  /** every run as its own stroke of the same dabs, the pen lifted between them */
  const follow = (dabs: Dabs) => {
    for (const run of runs) {
      dabs.lift()
      dabs.follow({ points: run.map(([x, y]) => ({ x, y, pressure: 1 })) })
    }
  }
  const brush = { size, hardness, smoothing: 0 }
  // tone and focusBrush: the step is named after the mode (Dodge, Burn, Blur, Sharpen)
  const edit = doc.begin((raw.mode as Key | undefined) ?? def.name, layer)
  if (!edit) return ''
  let box: number[] | null
  switch (def.op) {
    case 'spotHeal': {
      const marks = new Dabs({ doc, brush }, undefined, undefined, 1)
      follow(marks)
      box = bounds(marks.coverage, W, H)
      if (box) {
        edit.touch(box[0]!, box[1]!, box[2]!, box[3]!)
        await fillSelection(pixels, marks.coverage, h.fill, spotHealMargin(size))
      }
      break
    }
    case 'cloneStamp':
    case 'healingBrush': {
      const [sx, sy] = raw.source as [number, number]
      if (sx < 0 || sy < 0 || sx >= W || sy >= H)
        throw h.fail(`the source lies outside the ${W} × ${H} picture`, 'out_of_range')
      const src = raw.sampleAll ? doc.flatten() : null
      const dx = Math.round(sx - path[0]![0])
      const dy = Math.round(sy - path[0]![1])
      const opacity =
        def.op === 'cloneStamp' ? ((raw.opacity as number | undefined) ?? 100) / 100 : 1
      const dabs = new Dabs(
        { doc, brush },
        clonePaint(pixels, edit, src, dx, dy, opacity),
        (x0, y0, x1, y1) => edit.touch(x0, y0, x1, y1),
      )
      follow(dabs)
      if (def.op === 'healingBrush') healStroke(dabs, edit, pixels, src, dx, dy)
      box = dabs.trail.length ? dabs.box : null
      break
    }
    default: {
      const filter =
        def.op === 'tone'
          ? toneFilter(
              pixels,
              {
                range: (raw.range as ToneRange | undefined) ?? 'midtones',
                exposure: (raw.exposure as number | undefined) ?? 50,
              },
              () => raw.mode === 'burn',
            )
          : focusFilter(
              raw.mode === 'sharpen',
              pixels,
              () => (raw.strength as number | undefined) ?? 50,
            )
      const stroke = filterStroke(pixels, edit, size, hardness / 100, doc.selection, filter)
      for (const run of runs) {
        stroke.lift()
        for (const [x, y] of run) stroke.to(x, y, 1)
      }
      box = Number.isFinite(stroke.box[0]) ? stroke.box : null
    }
  }
  doc.commit(edit)
  return box
    ? `${def.op} on #${doc.active}, box ${box.join(', ')}`
    : `${def.op} on #${doc.active}: no pixel under the path`
}
