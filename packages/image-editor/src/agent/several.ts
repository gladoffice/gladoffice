// SPDX-License-Identifier: Apache-2.0
/**
 * `layers` in the layer ops of `image_apply` (docs/spec/image-editor.md, Layer model › Several
 * layers): Move, transform, Align, Distribute, Duplicate, Delete, Group and setLayer on several
 * layers in one op, by the editor's own code. Move and transform of one layer run here too.
 */
import type { Align } from '../align-offset'
import { bounds } from '../adjust/maths'
import type { PictureDoc } from '../doc'
import {
  alignPlaces,
  boundsOf,
  choose,
  cutBy,
  deleteLayers,
  distributePlaces,
  duplicateLayers,
  groupLayers,
  holderOf,
  partQuad,
  pixelLayers,
  placeLayers,
  units,
} from '../layers/several'
import { contentBounds } from '../outside'
import type { Layer } from '../pixels'
import { boxQuad, rotate, scale, type Box, type Point, type Quad } from '../transform'
import { wholeBox } from '../whole'
import type { OpError, OpFailure } from '@gladoffice/platform/op-catalog'
import type { OpDef } from './catalog'

type Raw = Record<string, unknown>
type Fail = (
  message: string,
  reason?: OpFailure['reason'],
  details?: Record<string, unknown>,
) => OpError

interface SeveralHelpers {
  fail: Fail
  /** a new group's name when the op gives none */
  groupName: () => string
  /** the op run on layer `i` alone; `first`: with its warnings */
  one: (i: number, first: boolean) => Promise<string>
}

/** the frame `box` moved or transformed as the op says */
function targetOf(op: string, raw: Raw, box: Box, fail: Fail): Quad {
  const value = (key: string) => raw[key] as number | undefined
  if (op === 'move') {
    const [dx, dy] = [value('dx') ?? 0, value('dy') ?? 0]
    if (!dx && !dy) throw fail('give dx, dy or both (picture px)')
    return boxQuad(box).map(([x, y]) => [x + dx, y + dy]) as Quad
  }
  const sx = (value('scaleX') ?? value('scaleY') ?? 100) / 100
  const sy = (value('scaleY') ?? value('scaleX') ?? 100) / 100
  const angle = value('angle') ?? 0
  if (sx === 1 && sy === 1 && !(angle % 360))
    throw fail('give scaleX, scaleY or angle: this transform changes nothing')
  const about = (raw.center as Point | undefined) ?? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
  return rotate(scale(boxQuad(box), sx, sy, about), angle, about)
}

/** move and transform of `layers` (pixel layers), about the box round them all; `what` names them */
export async function placeOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Raw,
  layers: readonly Layer[],
  what: string,
  fail: Fail,
): Promise<string> {
  const mask = doc.selection
  const frame = mask ? bounds(mask, doc.width, doc.height) : boundsOf(doc, layers)
  // a move needs no content: an empty layer is moved too, as before
  const box = frame ?? (def.op === 'move' && !mask ? wholeBox(layers[0]!) : null)
  if (!box) throw fail(`${what} has no opaque pixels to ${def.op}`)
  const quad = targetOf(def.op, raw, box as Box, fail)
  const places = layers.flatMap((layer) => {
    const part = mask ? box : def.op === 'move' ? wholeBox(layer) : contentBounds(layer)
    return part ? [{ layer, box: part as Box, quad: partQuad(box as Box, quad, part as Box) }] : []
  })
  const moved = await placeLayers(doc, places, mask, def.name)
  if (!moved) throw fail('too large: too far from the canvas to keep', 'out_of_range')
  if (mask) doc.selection = bounds(moved, doc.width, doc.height) ? moved : null
  const where = mask ? 'the selection' : what
  return def.op === 'move'
    ? `moved ${where} by ${(raw.dx as number | undefined) ?? 0}, ${(raw.dy as number | undefined) ?? 0} px`
    : `transformed ${where}`
}

/** an op with `layers`; its summary line. The last one listed becomes active, the others chosen with it */
export async function severalOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Raw,
  { fail, groupName, one }: SeveralHelpers,
): Promise<string> {
  if (raw.layer !== undefined) throw fail('give layer or layers, not both')
  const indices = [...new Set(raw.layers as number[])]
  const missing = indices.find((i) => i >= doc.layers.length)
  if (missing !== undefined)
    throw fail(`layer #${missing} does not exist`, 'target_not_found', {
      valid_range: [0, doc.layers.length - 1],
    })
  const layers = indices.map((i) => doc.layers[i]!)
  const what = `layers ${indices.map((i) => `#${i}`).join(', ')}`
  choose(doc, layers.at(-1)!, layers)
  if (def.op === 'setLayer') {
    // a group's layers lie below it: locked before it, and unlocked after it
    const order = [...indices].sort((a, b) => (raw.locked ? a - b : b - a))
    for (const [n, i] of order.entries()) await one(i, !n)
    choose(doc, layers.at(-1)!, layers)
    return `${what} set`
  }
  if (def.op === 'duplicateLayer') {
    duplicateLayers(doc, layers)
    const made = doc.several ?? [doc.layers[doc.active]!]
    return `${what} duplicated as ${made.map((l) => `#${doc.layers.indexOf(l)}`).join(', ')}`
  }
  const locked = doc.layers.findIndex(
    (l) =>
      doc.isLocked(l) && (def.op === 'groupLayer' ? layers.includes(l) : holderOf(doc, layers, l)),
  )
  if (locked >= 0) throw fail(`layer #${locked} is locked: unlock it first`)
  if (def.op === 'groupLayer') {
    groupLayers(doc, layers, (raw.name as string | undefined) ?? groupName())
    return `${what} grouped into #${doc.active}`
  }
  if (def.op === 'deleteLayer') {
    const count = doc.layers.length
    deleteLayers(doc, layers)
    if (doc.layers.length === count) throw fail('the last pixel layer stays')
    return `${what} deleted`
  }
  const pixels = pixelLayers(doc, layers)
  if (!pixels.length) throw fail(`${what} have no pixels: choose a pixel layer or a group of them`)
  if (def.op === 'move' || def.op === 'transform') {
    const cut = cutBy(pixels, doc.selection)
    if (!cut.length) throw fail(`the selection holds nothing of ${what}`)
    return placeOp(doc, def, raw, cut, what, fail)
  }
  const all = units(doc, layers)
  const distribute = def.op === 'distributeLayers'
  if (all.length < (distribute ? 3 : 1))
    throw fail(
      distribute
        ? 'distributeLayers needs at least 3 layers or groups with opaque pixels'
        : `${what} have no opaque pixels to align`,
    )
  const places = distribute
    ? distributePlaces(all, raw.axis as 'horizontal' | 'vertical')
    : alignPlaces(
        all,
        raw.align as Align,
        doc.selection
          ? (bounds(doc.selection, doc.width, doc.height) as Box)
          : all.length < 2
            ? [0, 0, doc.width, doc.height]
            : null,
      )
  const done = distribute ? 'distributed' : `aligned ${raw.align as string}`
  if (!places.length) return `${what} are ${done} already`
  if (!(await placeLayers(doc, places, null, 'move')))
    throw fail('too large: too far from the canvas to keep', 'out_of_range')
  return `${what} ${done}`
}
