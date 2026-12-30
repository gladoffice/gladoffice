// SPDX-License-Identifier: Apache-2.0
/**
 * Layer extras and shape layers of `image_apply` (docs/spec/image-editor.md, AI → Layer extras
 * and shape layers): Layer via copy, Delete, editing a text layer, and a new shape layer of
 * every kind of the shape tools, each run by the editor's own code. Editing an adjustment
 * layer is the adjustment op itself with that layer (./apply.ts).
 */
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { addShapeLayer, numbered } from '../shape/layer'
import { dragGeometry, type ShapeKind, type ShapeSource } from '../shape/model'
import { clearSelected, copySelected } from '../selection'
import { textBoxOf } from '../text/extra'
import { applyStyle, type StylePatch } from '../text/runs'
import type { OpError, OpFailure } from '@gladoffice/platform/op-catalog'
import type { Field, OpDef } from './catalog'
import { COORD, int, LAYER, num, POINT, TEXT_LOOK, WARP, warpOf } from './fields'

const COLOR = (description: string): Field => ({ type: 'color', named: true, description })

/** the shapes of `shapeLayer` as the shape tools' kinds */
const SHAPES: Record<string, ShapeKind> = {
  rectangle: 'shapeRect',
  roundedRectangle: 'shapeRounded',
  ellipse: 'shapeEllipse',
  polygon: 'shapePolygon',
  star: 'shapeStar',
  line: 'shapeLine',
  arrow: 'shapeArrow',
}

export const LAYER_EXTRA_OPS: OpDef[] = [
  {
    op: 'layerViaCopy',
    group: 'layer',
    name: 'layerViaCopy',
    note: "Layer via copy: the selection's pixels of the layer (all of it without one) as a new layer above it, active; then deleteSelected on the source layer is Layer via cut",
    fields: { layer: LAYER },
  },
  {
    op: 'deleteSelected',
    group: 'layer',
    name: 'stepDelete',
    note: 'Delete: the selected pixels of the layer become transparent (a soft selection in part); needs a selection (selectAll for the whole layer)',
    fields: { layer: LAYER },
  },
  {
    op: 'editText',
    group: 'paint',
    name: 'editText',
    note: 'edits the text, origin or style of an existing text layer. New text uses the base style plus the fields given. Style-only edits preserve the other style fields of each run',
    fields: {
      layer: LAYER,
      text: { type: 'string', maxLength: 2000 },
      x: COORD(),
      y: COORD(),
      size: num(4, 1000, 'px'),
      color: COLOR('the text colour'),
      font: { type: 'string', maxLength: 100, description: 'a font family' },
      ...TEXT_LOOK,
      warp: WARP,
    },
    needs: 'browser',
  },
  {
    op: 'shapeLayer',
    group: 'paint',
    name: 'shapes',
    note: 'a new editable shape layer above the active one, as the shape tools make: a box (x, y, width, height) for rectangle, roundedRectangle, ellipse, polygon, star; from and to for line and arrow (the head at to)',
    fields: {
      shape: { type: 'enum', values: Object.keys(SHAPES), required: true },
      x: COORD(),
      y: COORD(),
      width: num(1, undefined, 'px'),
      height: num(1, undefined, 'px'),
      from: POINT,
      to: POINT,
      fill: COLOR("default foreground; a line's colour"),
      stroke: COLOR('a stroke inside the edge (not for lines); default none'),
      strokeWidth: num(1, 100, 'px; default 4'),
      radius: num(0, 1000, 'roundedRectangle corner radius, px; default 16'),
      sides: int(3, 12, 'polygon side count; default 5'),
      points: int(3, 12, 'star point count; default 5'),
      lineWidth: num(1, 100, 'line and arrow width, px; default 4'),
    },
    examples: [
      '{"op":"shapeLayer","shape":"star","x":40,"y":40,"width":120,"height":120,"fill":"#ffcc00"}',
    ],
  },
]
export const LAYER_EXTRA_OP_NAMES: ReadonlySet<string> = new Set(LAYER_EXTRA_OPS.map((d) => d.op))

/** a shapeLayer op's step name: its shape, as the shape tools name theirs (Star) */
export const shapeLabel = (raw: Record<string, unknown>): Key =>
  SHAPES[raw.shape as string] ?? 'shapes'

type Raw = Record<string, unknown>

/** what the ops (and those of ./layer-tools.ts) get from `image_apply` */
export interface ExtraHelpers {
  pick(): number
  needPixels(editing?: boolean): void
  needUnlocked(): void
  /** a colour field's value as `#rrggbb` */
  color(color: string): string
  rgb(color: string): [number, number, number]
  /** a dictionary string in the user's language */
  name(key: Key): string
  /** a late string in the user's language */
  late(key: 'shapeLayerName'): string
  fail(message: string, reason?: OpFailure['reason']): OpError
}

/** one op of LAYER_EXTRA_OPS, applied as its own named history step inside the batch; its summary line */
export async function layerExtraOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Raw,
  h: ExtraHelpers,
): Promise<string> {
  switch (def.op) {
    case 'layerViaCopy': {
      const from = h.pick()
      h.needPixels(false)
      const label = h.name('layerName').replace('{n}', String(doc.layers.length + 1))
      const source = doc.layers[from]!
      const copy = doc.addLayer(copySelected(source.pixels, doc.selection), label, 'layerViaCopy')
      // no selection: the whole layer, as the editor's Ctrl/⌘+J (Pixels outside the canvas)
      if (!doc.selection && source.outside) copy.outside = source.outside
      doc.target = 'pixels'
      return `layer via copy: #${doc.active} from #${from}`
    }
    case 'deleteSelected': {
      h.pick()
      h.needPixels()
      const selection = doc.selection
      if (!selection)
        throw h.fail(
          'there is no selection to delete: select first; selectAll clears the whole layer',
        )
      doc.edit('stepDelete', (p) => clearSelected(p, selection), doc.layers[doc.active]!)
      return `selection cleared on #${doc.active}`
    }
    case 'editText':
      return editTextOp(doc, raw, h)
  }
  return shapeLayerOp(doc, raw, h)
}

/** the Text options of the whole layer, kept in its text box */
const BOX_OPTIONS = ['vertical', 'strokeWidth', 'strokeColor', 'shadow'] as const

async function editTextOp(doc: PictureDoc, raw: Raw, h: ExtraHelpers): Promise<string> {
  const i = h.pick()
  const layer = doc.layers[i]!
  if (!layer.text) throw h.fail(`layer #${i} is not a text layer (the text op adds one)`)
  const edits = Object.keys(raw).filter((key) => key !== 'op' && key !== 'layer')
  if (!edits.length) throw h.fail('give text, x, y or a style field')
  h.needUnlocked()
  const { editText, textAt } = await import('../text/commit')
  const { runs, warp: was, ...now } = textAt(layer)
  const warp = raw.warp === undefined ? was : warpOf(raw.warp)
  const value = (raw.text as string | undefined) ?? now.value
  if (!value.trim()) throw h.fail('the text is empty: deleteLayer removes a text layer')
  const style: StylePatch = {
    ...(raw.size === undefined ? {} : { size: raw.size as number }),
    ...(raw.color === undefined ? {} : { color: h.color(raw.color as string) }),
    ...(raw.font === undefined ? {} : { font: raw.font as string }),
    ...(raw.bold === undefined ? {} : { bold: raw.bold as boolean }),
    ...(raw.italic === undefined ? {} : { italic: raw.italic as boolean }),
    ...(raw.underline === undefined ? {} : { underline: raw.underline as boolean }),
  }
  const options = Object.fromEntries(
    BOX_OPTIONS.filter((key) => raw[key] !== undefined).map((key) => [
      key,
      key === 'strokeColor' ? h.color(raw[key] as string) : raw[key],
    ]),
  )
  const loses = await editText({ doc }, layer, {
    ...now,
    ...style,
    value,
    box: textBoxOf({ ...now.box.extra, ...options }),
    x: (raw.x as number | undefined) ?? now.x,
    y: (raw.y as number | undefined) ?? now.y,
    ...(raw.text === undefined && runs ? { runs: applyStyle(runs, 0, value.length, style) } : {}),
    ...(warp ? { warp } : {}),
  })
  const lost = loses
    ? ', without its Photoshop settings this editor does not have (tracking, leading, justification, caps…): tell the user'
    : ''
  return `text layer #${i} redrawn${lost}`
}

function shapeLayerOp(doc: PictureDoc, raw: Raw, h: ExtraHelpers): string {
  const kind = SHAPES[raw.shape as string]!
  const line = kind === 'shapeLine' || kind === 'shapeArrow'
  let a: [number, number]
  let b: [number, number]
  if (line) {
    if (!raw.from || !raw.to) throw h.fail(`a ${raw.shape as string} takes from and to`)
    a = raw.from as [number, number]
    b = raw.to as [number, number]
  } else {
    if ([raw.x, raw.y, raw.width, raw.height].some((v) => v === undefined))
      throw h.fail(`a ${raw.shape as string} takes x, y, width and height`)
    a = [raw.x as number, raw.y as number]
    b = [(raw.x as number) + (raw.width as number), (raw.y as number) + (raw.height as number)]
  }
  const geometry = dragGeometry(
    kind,
    {
      width: (raw.lineWidth as number | undefined) ?? 4,
      radius: (raw.radius as number | undefined) ?? 16,
      sides: (raw.sides as number | undefined) ?? 5,
      points: (raw.points as number | undefined) ?? 5,
    },
    a,
    b,
  )
  if (!geometry) throw h.fail(`the ${raw.shape as string} has nothing to draw: give it a size`)
  const source: ShapeSource = {
    geometry,
    fill: h.color((raw.fill as string | undefined) ?? 'foreground'),
    stroke:
      raw.stroke !== undefined && !line
        ? {
            color: h.color(raw.stroke as string),
            width: (raw.strokeWidth as number | undefined) ?? 4,
          }
        : null,
  }
  const shape = h.name(kind)
  const pattern = h.late('shapeLayerName')
  const name = numbered(doc, (n) => pattern.replace('{shape}', shape).replace('{n}', String(n)))
  addShapeLayer(doc, source, name, kind)
  doc.target = 'pixels'
  return `shape layer ${JSON.stringify(name)} added as #${doc.active}`
}
