// SPDX-License-Identifier: Apache-2.0
/**
 * Layer tools of `image_apply` (docs/spec/image-editor.md, AI → Layer tools): Fit canvas to
 * content, the Move tool's Align and Flip, Edit shape, Rasterize layer, Ungroup, a selection
 * from a layer's pixels, the Eyedropper as a read, and Remove background › By color, each run
 * by the editor's own code.
 */
import { cornerColor, removeBackground } from '@gladoffice/cutout/colour'
import { rgbHex } from '../adjust/maths'
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { install, ungroup } from '../layers/model'
import type { Layer } from '../pixels'
import { alphaMask, bounds } from '../selection'
import { dropSource } from '../shape/drop-source'
import { changedShape, setShape, type ShapeState } from '../shape/layer'
import type { StrokeAlign, StrokeCap, StrokeJoin } from '../shape/model'
import { fitCanvas } from '../size/fit'
import { ALIGNS, alignOffset, type Align } from '../align-offset'
import { contentBounds, moveInEdit } from '../outside'
import { revealAll } from '../size/reframe'
import { boxQuad, flipH, flipV, type Box, type Quad } from '../transform'
import type { Field, OpDef } from './catalog'
import { COORD, int, LAYER, num, POINT, req } from './fields'
import type { ExtraHelpers } from './layer-extras'

const COLOR = (description: string): Field => ({ type: 'color', named: true, description })
const WIDTH = (what: string) => num(1, 100, `${what}, px`)

export const LAYER_TOOL_OPS: OpDef[] = [
  {
    op: 'fitCanvas',
    group: 'size',
    name: 'fitCanvas',
    note: "Fit canvas to content: the canvas made the smallest box holding every pixel layer's opaque pixels, those outside the canvas included (image_read gives each layer's box); nothing changes when it fits already",
    fields: {},
  },
  {
    op: 'revealAll',
    group: 'size',
    name: 'revealAll',
    note: 'Image › Reveal All: the canvas grown to show every pixel layer has outside it (moved past the edge, or cut off by crop or canvasSize), at most 4096 px a side; nothing changes when nothing lies outside',
    fields: {},
  },
  {
    op: 'alignLayer',
    group: 'layer',
    name: 'move',
    note: "the Move tool's Align: the layer's content box (its box in image_read) moved by whole pixels onto the selection's box, or the canvas without a selection; hCenter and vCenter centre it",
    fields: { align: req({ type: 'enum', values: ALIGNS }), layer: LAYER },
    examples: ['[{"op":"alignLayer","align":"hCenter"},{"op":"alignLayer","align":"vCenter"}]'],
  },
  {
    op: 'flipLayer',
    group: 'layer',
    name: 'flipH',
    note: "mirrors the selection's pixels, or the layer's content in its box, in place (the Move tool's Flip); flip mirrors the whole picture instead",
    fields: { direction: req({ type: 'enum', values: ['horizontal', 'vertical'] }), layer: LAYER },
  },
  {
    op: 'editShape',
    group: 'paint',
    name: 'editShape',
    note: "changes a shape layer (image_read: shape <kind>) as the options bar's Edit shape does; radius is for rounded, sides for polygon, points for star, lineWidth for line and arrow, which take no stroke",
    fields: {
      layer: LAYER,
      fill: COLOR('the fill colour'),
      noFill: { type: 'boolean', description: 'true removes the fill' },
      stroke: COLOR('a stroke inside the edge'),
      noStroke: { type: 'boolean', description: 'true removes the stroke' },
      strokeWidth: WIDTH('the stroke width'),
      strokeAlign: {
        type: 'enum',
        values: ['inside', 'center', 'outside'],
        description: 'where the stroke lies against the edge (default inside)',
      },
      strokeCap: {
        type: 'enum',
        values: ['butt', 'round', 'square'],
        description: 'how an open stroke and each dash ends (default round)',
      },
      strokeJoin: {
        type: 'enum',
        values: ['miter', 'round', 'bevel'],
        description: 'how the stroke turns a corner (default round)',
      },
      strokeDash: {
        type: 'array',
        items: num(0, 100, 'a multiple of the stroke width'),
        maxItems: 8,
        description: 'dash and gap lengths in stroke widths, e.g. [2, 1]; [] is solid',
      },
      lineWidth: WIDTH('the line or arrow width'),
      radius: num(0, 1000, 'corner radius, px'),
      sides: int(3, 12, 'polygon side count'),
      points: int(3, 12, 'star point count'),
    },
    examples: [
      '[{"op":"shapeLayer","shape":"star","x":10,"y":10,"width":80,"height":80},{"op":"editShape","fill":"#e63946","stroke":"#1d3557","strokeWidth":6,"points":7}]',
    ],
  },
  {
    op: 'rasterizeLayer',
    group: 'layer',
    name: 'rasterizeLayer',
    note: 'a shape or text layer becomes a plain pixel layer: its pixels stay, it is no longer editable as a shape or text',
    fields: { layer: LAYER },
  },
  {
    op: 'ungroupLayer',
    group: 'layer',
    name: 'ungroupLayers',
    note: 'dissolves the group (or the group the layer is in); its layers stay where they are',
    fields: { layer: LAYER },
  },
  {
    op: 'selectFromLayer',
    group: 'select',
    name: 'loadSelection',
    note: "the layer's opacity as the selection (Ctrl/⌘-click on its thumbnail): opaque pixels selected, semi-transparent ones in part; it replaces the selection and the active layer stays",
    fields: { layer: LAYER },
  },
  {
    op: 'pickColor',
    group: 'paint',
    name: 'picker',
    note: "reads one pixel's colour (the Eyedropper): of the visible picture, or of a layer's own pixels when layer is given; it changes nothing, the result line gives #rrggbb and alpha 0-255",
    fields: {
      point: req({ ...POINT, items: COORD('≥ 0, inside the picture') }),
      layer: { ...LAYER, description: "a layer index from image_read: that layer's own pixel" },
    },
    examples: ['{"op":"pickColor","point":[12,40]}'],
  },
  {
    op: 'removeColor',
    group: 'picture',
    name: 'removeBackground',
    note: "Remove background › By color, without a model: the layer's pixels near the colour become transparent, those reached from the picture's edges (fromEdges, default) or all; the cut edge fades. Rejected when no pixel is near it",
    fields: {
      color: COLOR('default the most common of the four corner colours'),
      tolerance: num(0, 100, 'percent of the largest colour distance, default 15'),
      fromEdges: { type: 'boolean', description: 'default true; false clears every near pixel' },
      layer: LAYER,
    },
    examples: ['{"op":"removeColor","tolerance":20}'],
  },
]
export const LAYER_TOOL_OP_NAMES: ReadonlySet<string> = new Set(LAYER_TOOL_OPS.map((d) => d.op))

type Raw = Record<string, unknown>

/**
 * the pixels of `box` moved onto `quad` in one step, as the Move tool commits it: without a
 * mask a shape layer keeps its geometry and a text layer its text; returns the moved mask
 */
export async function placeLayer(
  doc: PictureDoc,
  layer: Layer,
  box: Box,
  quad: Quad,
  mask: Uint8Array | null,
  label: Key,
): Promise<Uint8Array | null> {
  if (layer.text && !mask) await import('../text/commit')
  const e = doc.begin(label, layer, !mask)
  if (!e) return null
  e.touchAll()
  const moved = moveInEdit(e, layer, mask, box, quad)
  if (!moved) return null
  if (!mask && layer.shape) shapeMoves.map?.(doc, e, box, quad, layer)
  else if (!mask && layer.text && !shapeMoves.text?.(doc, e, box, quad, layer)) withShape(e, layer)
  doc.commit(e)
  return moved
}

/** the pixel layer `raw.layer` names (the active one without it), never made active: for reads */
function layerOf(doc: PictureDoc, raw: Raw, h: ExtraHelpers): [number, Layer] {
  const i = (raw.layer as number | undefined) ?? doc.active
  const layer = doc.layers[i]
  if (!layer) throw h.fail(`layer #${i} does not exist`, 'target_not_found')
  if (layer.kind || !layer.pixels.width)
    throw h.fail(`layer #${i} has no pixels (a ${layer.kind ?? 'empty'} layer)`)
  return [i, layer]
}

/** editShape's fields and the shape kinds they are for (the others: every kind) */
const ONLY_FOR: Record<string, string[]> = {
  radius: ['rounded'],
  sides: ['polygon'],
  points: ['star'],
  lineWidth: ['line', 'arrow'],
}
const NOT_FOR_LINES = [
  'stroke',
  'noStroke',
  'strokeWidth',
  'strokeAlign',
  'strokeCap',
  'strokeJoin',
  'strokeDash',
]
const SHAPE_DEFAULTS: ShapeState = {
  fill: true,
  fillColor: null,
  stroke: false,
  strokeColor: '#000000',
  width: 4,
  strokeAlign: 'inside',
  strokeCap: 'round',
  strokeJoin: 'round',
  strokeDash: null,
  radius: 16,
  sides: 5,
  points: 5,
}

function editShapeOp(doc: PictureDoc, raw: Raw, h: ExtraHelpers): string {
  const i = h.pick()
  const layer = doc.layers[i]!
  const shape = layer.shape
  if (!shape) throw h.fail(`layer #${i} is not a shape layer (shapeLayer adds one)`)
  const given = Object.keys(raw).filter((k) => k !== 'op' && k !== 'layer')
  if (!given.length) throw h.fail('give a field to change')
  const kind = shape.geometry.kind
  const line = kind === 'line' || kind === 'arrow'
  const wrong = given.find(
    (k) => (ONLY_FOR[k] && !ONLY_FOR[k].includes(kind)) || (line && NOT_FOR_LINES.includes(k)),
  )
  if (wrong) throw h.fail(`${wrong} does not apply to a ${kind} shape`)
  if ((raw.fill && raw.noFill) || (raw.stroke && raw.noStroke))
    throw h.fail('give a colour or remove it, not both')
  h.needUnlocked()
  const width = (raw.lineWidth ?? raw.strokeWidth) as number | undefined
  const change: Partial<ShapeState> = {
    ...(raw.fill === undefined ? {} : { fillColor: h.color(raw.fill as string) }),
    ...(raw.noFill ? { fill: false } : {}),
    ...(raw.stroke === undefined ? {} : { strokeColor: h.color(raw.stroke as string) }),
    ...(raw.noStroke ? { stroke: false } : {}),
    ...(width === undefined ? {} : { width }),
    ...(raw.strokeAlign === undefined ? {} : { strokeAlign: raw.strokeAlign as StrokeAlign }),
    ...(raw.strokeCap === undefined ? {} : { strokeCap: raw.strokeCap as StrokeCap }),
    ...(raw.strokeJoin === undefined ? {} : { strokeJoin: raw.strokeJoin as StrokeJoin }),
    ...(raw.strokeDash === undefined ? {} : { strokeDash: raw.strokeDash as number[] }),
    ...(raw.radius === undefined ? {} : { radius: raw.radius as number }),
    ...(raw.sides === undefined ? {} : { sides: raw.sides as number }),
    ...(raw.points === undefined ? {} : { points: raw.points as number }),
  }
  const next = changedShape(shape, change, SHAPE_DEFAULTS, h.color('foreground'))
  setShape(doc, layer, next, 'editShape')
  return `shape layer #${i} changed`
}

/** one op of LAYER_TOOL_OPS, applied as its own named history step inside the batch; its summary line */
export async function layerToolOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Raw,
  h: ExtraHelpers,
): Promise<string> {
  switch (def.op) {
    case 'fitCanvas': {
      const was = `${doc.width} × ${doc.height}`
      fitCanvas(doc)
      const now = `${doc.width} × ${doc.height}`
      return now === was ? `the canvas fits its content already (${now})` : `canvas fitted: ${now}`
    }
    case 'revealAll':
      return revealAll(doc)
        ? `canvas revealed: ${doc.width} × ${doc.height}`
        : `nothing lies outside the canvas (${doc.width} × ${doc.height})`
    case 'alignLayer': {
      const i = h.pick()
      h.needPixels()
      const layer = doc.layers[i]!
      const b = contentBounds(layer)
      if (!b) throw h.fail(`layer #${i} has no opaque pixels to align`)
      const to = (doc.selection && bounds(doc.selection, doc.width, doc.height)) || [
        0,
        0,
        doc.width,
        doc.height,
      ]
      const [dx, dy] = alignOffset(raw.align as Align, b, to as Box)
      if (!dx && !dy) return `layer #${i} is aligned ${raw.align as string} already`
      const quad = boxQuad(b).map(([x, y]) => [x + dx, y + dy]) as Quad
      await placeLayer(doc, layer, b, quad, null, 'move')
      return `layer #${i} aligned ${raw.align as string}: moved by ${dx}, ${dy} px`
    }
    case 'flipLayer': {
      const i = h.pick()
      h.needPixels()
      const layer = doc.layers[i]!
      const mask = doc.selection
      const box = mask ? bounds(mask, doc.width, doc.height) : contentBounds(layer)
      if (!box) throw h.fail(`layer #${i} has no opaque pixels to flip`)
      const vertical = raw.direction === 'vertical'
      const quad = (vertical ? flipV : flipH)(boxQuad(box as Box))
      const moved = await placeLayer(
        doc,
        layer,
        box as Box,
        quad,
        mask,
        vertical ? 'flipV' : 'flipH',
      )
      if (mask) doc.selection = moved && bounds(moved, doc.width, doc.height) ? moved : null
      return `flipped ${mask ? 'the selection' : `layer #${i}`} ${raw.direction as string}`
    }
    case 'editShape':
      return editShapeOp(doc, raw, h)
    case 'rasterizeLayer': {
      const i = h.pick()
      const layer = doc.layers[i]!
      if (!layer.shape && !layer.text)
        throw h.fail(`layer #${i} is not a shape or text layer: it is pixels already`)
      h.needUnlocked()
      dropSource(doc, layer)
      return `layer #${i} rasterized`
    }
    case 'ungroupLayer': {
      const i = h.pick()
      const layer = doc.layers[i]!
      if (layer.kind !== 'group' && layer.parent === undefined)
        throw h.fail(`layer #${i} is neither a group nor in one`)
      install(doc)
      ungroup(doc, layer)
      return `group dissolved, its layers kept; #${doc.active} is active`
    }
    case 'selectFromLayer': {
      const [i, layer] = layerOf(doc, raw, h)
      const mask = alphaMask(layer.pixels)
      // an empty selection would read as "no selection", and the next fill would cover the layer
      if (!bounds(mask, doc.width, doc.height))
        throw h.fail(`layer #${i} is empty: there is nothing to select`)
      doc.selection = mask
      doc.selectionStep('loadSelection')
      return `selection from layer #${i}`
    }
    case 'pickColor': {
      const [x, y] = (raw.point as number[]).map(Math.floor) as [number, number]
      if (x < 0 || y < 0 || x >= doc.width || y >= doc.height)
        throw h.fail(
          `the point lies outside the ${doc.width} × ${doc.height} picture`,
          'out_of_range',
        )
      const of = raw.layer === undefined ? null : layerOf(doc, raw, h)
      const d = of
        ? of[1].pixels.data.subarray((y * doc.width + x) * 4)
        : doc.flattenBox([x, y, x + 1, y + 1]).data
      return `colour at ${x}, ${y}${of ? ` of layer #${of[0]}` : ''}: ${rgbHex([d[0]!, d[1]!, d[2]!])}, alpha ${d[3]!}`
    }
  }
  // removeColor
  const i = h.pick()
  h.needPixels()
  const layer = doc.layers[i]!
  const rgb = raw.color === undefined ? cornerColor(layer.pixels) : h.rgb(raw.color as string)
  const tolerance = (raw.tolerance as number | undefined) ?? 15
  let cleared = 0
  doc.edit(
    'removeBackground',
    (p) => void (cleared = removeBackground(p, rgb, tolerance, raw.fromEdges !== false)),
    layer,
  )
  if (!cleared)
    throw h.fail(
      `no pixel of layer #${i} is within ${tolerance}% of ${rgbHex(rgb)}${raw.fromEdges === false ? '' : ' at the edges'}: nothing changed`,
    )
  return `${rgbHex(rgb)} removed from #${i}: ${Math.round((cleared / (layer.pixels.width * layer.pixels.height)) * 100)}% of it transparent`
}
