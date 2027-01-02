// SPDX-License-Identifier: Apache-2.0
// Several layers chosen at once (docs/spec/image-editor.md, Layer model › Several layers): the
// choice itself, and what acts on all of them as one undo step. The Layers panel, the Move tool
// and `layers` of the assistant's ops, the command line and MCP run it.
import { alignOffset, type Align } from '../align-offset'
import { makeLayer, shapeMoves, withShape, type PictureDoc } from '../doc'
import { boxOf, weightOf, type TileEdit } from '../history'
import type { Key } from '../i18n'
import { contentBounds, moveInEdit } from '../outside'
import { blank, type Layer } from '../pixels'
import { apply, boxQuad, homography, type Box, type Quad } from '../transform'
import { union } from '../whole'
import { copyLayer, inside, install, restructure, shownLayers } from './model'

const within = (doc: PictureDoc, layer: Layer, group: Layer) =>
  layer === group || (group.kind === 'group' && inside(doc.layers, layer, group.id))
/** the one of `layers` that is `layer` or a group round it */
export const holderOf = (doc: PictureDoc, layers: readonly Layer[], layer: Layer) =>
  layers.find((l) => within(doc, layer, l))

/** `layers` bottom first, without those in a group that is one of them */
export const roots = (doc: PictureDoc, layers: readonly Layer[]): Layer[] =>
  doc.layers.filter((l) => layers.includes(l) && !layers.some((g) => g !== l && within(doc, l, g)))
/** the pixel layers of `layers`, a group's among them */
export const pixelLayers = (doc: PictureDoc, layers: readonly Layer[]): Layer[] =>
  doc.layers.filter((l) => !l.kind && l.pixels.width && holderOf(doc, layers, l))

/** those of `layers` that are not locked; says so when some are */
export function unlocked(doc: PictureDoc, layers: readonly Layer[]): Layer[] {
  const free = layers.filter((l) => !doc.isLocked(l))
  if (free.length < layers.length) doc.onLocked()
  return free
}

/** `active` is the active layer, with `layers` chosen */
export function choose(doc: PictureDoc, active: Layer, layers: readonly Layer[]): void {
  doc.active = doc.layers.indexOf(active)
  doc.target = 'pixels'
  doc.chosen =
    layers.length > 1 ? { active: active.id, ids: new Set(layers.map((l) => l.id)) } : null
}

/** Ctrl/⌘-click: `layer` is chosen too, and active, or taken out; the last one stays */
export function toggle(doc: PictureDoc, layer: Layer): void {
  const active = doc.layers[doc.active]!
  const now = doc.several ?? [active]
  if (!now.includes(layer)) return choose(doc, layer, [...now, layer])
  const rest = now.filter((l) => l !== layer)
  if (rest.length) choose(doc, layer === active ? rest.at(-1)! : active, rest)
}

/** Shift-click: the panel's rows from the active layer, which stays active, to `layer` */
export function range(doc: PictureDoc, layer: Layer): void {
  const active = doc.layers[doc.active]!
  const rows = shownLayers(doc.layers)
  // the active layer in a folded group: the group's row stands for it
  const from = holderOf(doc, rows, active)!
  const [a, b] = [rows.indexOf(from), rows.indexOf(layer)]
  choose(doc, from, rows.slice(Math.min(a, b), Math.max(a, b) + 1))
}

/** the eye, the lock, Opacity and Blend mode of `layers` */
export function setLayers(
  doc: PictureDoc,
  layers: readonly Layer[],
  props: Partial<Pick<Layer, 'visible' | 'locked' | 'opacity' | 'blend'>>,
): void {
  const look = props.opacity !== undefined || props.blend !== undefined
  const free = look ? unlocked(doc, layers) : layers
  if (!free.length) return
  if (props.blend) install(doc)
  const label: Key = props.blend
    ? 'blendMode'
    : look
      ? 'stepLayerOpacity'
      : props.visible === undefined
        ? 'stepLayerLock'
        : 'stepLayerVisibility'
  restructure(doc, label, () => {
    for (const layer of free) Object.assign(layer, props)
  })
}

/** Delete layer: a group with a locked layer in it stays, and so does the last pixel layer */
export function deleteLayers(doc: PictureDoc, layers: readonly Layer[]): void {
  const held = new Set(doc.layers.filter((l) => doc.isLocked(l)))
  const all = roots(doc, layers)
  const gone = all.filter((l) => !doc.layers.some((x) => held.has(x) && within(doc, x, l)))
  if (gone.length < all.length) doc.onLocked()
  const rest = doc.layers.filter((l) => !holderOf(doc, gone, l))
  if (rest.length === doc.layers.length || rest.every((l) => l.kind)) return
  restructure(doc, 'deleteLayer', () => {
    const at = doc.layers.findIndex((l) => !rest.includes(l))
    doc.layers = rest
    doc.active = Math.min(at, rest.length - 1)
    doc.target = 'pixels'
  })
}

/** Duplicate layer: a copy above each, the copies chosen */
export function duplicateLayers(doc: PictureDoc, layers: readonly Layer[]): void {
  const active = doc.layers[doc.active]!
  const from = roots(doc, layers)
  const copies = new Map(from.map((l) => [l, copyLayer(doc, doc.layers.indexOf(l))]))
  restructure(doc, 'duplicateLayer', () => {
    doc.layers = doc.layers.flatMap((l) => [l, ...(copies.get(l) ?? [])])
    const tops = from.map((l) => copies.get(l)!.at(-1)!)
    choose(doc, tops[from.indexOf(holderOf(doc, from, active)!)] ?? tops.at(-1)!, tops)
  })
}

/** Ctrl/⌘+G: all into one new group at the topmost one's place, active */
export function groupLayers(doc: PictureDoc, layers: readonly Layer[], name: string): void {
  const into = roots(doc, unlocked(doc, layers))
  const top = into.at(-1)
  if (!top) return
  const group: Layer = { ...makeLayer(blank(0, 0), name), kind: 'group' }
  if (top.parent !== undefined) group.parent = top.parent
  install(doc)
  restructure(doc, 'groupLayers', () => {
    const moved = doc.layers.filter((l) => holderOf(doc, into, l))
    const at = doc.layers.indexOf(top) + 1
    const below = doc.layers.slice(0, at).filter((l) => !moved.includes(l))
    doc.layers = [...below, ...moved, group, ...doc.layers.slice(at)]
    for (const layer of into) layer.parent = group.id
    doc.active = below.length + moved.length
    doc.target = 'pixels'
  })
}

/** where `box` goes when the frame round all of them goes from `frame` onto `quad` */
export function partQuad(frame: Box, quad: Quad, box: Box): Quad {
  if (box.every((n, i) => n === frame[i])) return quad
  const [o, u, far, v] = quad
  const flat = [0, 1].every((i) => Math.abs(o[i]! + far[i]! - u[i]! - v[i]!) < 1e-9)
  if (!flat) {
    const m = homography(frame, quad)
    return boxQuad(box).map(([x, y]) => apply(m, x, y)) as Quad
  }
  // not the homography: a move by whole pixels must land on whole pixels exactly
  const [w, h] = [frame[2] - frame[0], frame[3] - frame[1]]
  return boxQuad(box).map(([x, y]) =>
    [0, 1].map(
      (i) =>
        o[i]! + ((x - frame[0]) * (u[i]! - o[i]!)) / w + ((y - frame[1]) * (v[i]! - o[i]!)) / h,
    ),
  ) as Quad
}

/** those of `layers` a move with the selection `mask` changes: not a shape or a text it does not touch */
export const cutBy = (layers: readonly Layer[], mask: Uint8Array | null): readonly Layer[] =>
  mask
    ? layers.filter(
        (l) => !(l.shape || l.text) || mask.some((m, i) => m && l.pixels.data[i * 4 + 3]),
      )
    : layers

/** `edits` as one: the first one's step holds the steps of all */
export function joined([first, ...rest]: readonly TileEdit[]): TileEdit {
  const finish = first!.finish.bind(first)
  first!.finish = () => {
    const steps = [finish(), ...rest.map((e) => e.finish())].filter((s) => s !== null)
    if (!steps.length) return null
    return {
      ...steps[0]!,
      ...weightOf(...steps),
      box: boxOf(...steps),
      undo: () => [...steps].reverse().forEach((s) => s.undo()),
      redo: () => steps.forEach((s) => s.redo()),
    }
  }
  return first!
}

/** a layer's pixels in `box` going onto `quad` */
export interface Placement {
  layer: Layer
  box: Box
  quad: Quad
}

/**
 * the pixels of each box moved onto its quad in one step, as the Move tool commits them: without a
 * mask a shape layer keeps its geometry and a text layer its text. Returns the moved mask, or
 * null, nothing moved, when a layer would land past what is kept.
 */
export async function placeLayers(
  doc: PictureDoc,
  places: readonly Placement[],
  mask: Uint8Array | null,
  label: Key,
): Promise<Uint8Array | null> {
  if (!mask && places.some((p) => p.layer.text)) await import('../text/commit')
  const edits: TileEdit[] = []
  let moved: Uint8Array | null = null
  for (const { layer, box, quad } of places) {
    const e = doc.begin(label, layer, !mask)
    if (!e) return null
    edits.push(e)
    e.touchAll()
    moved = moveInEdit(e, layer, mask, box, quad)
    if (!moved) {
      for (const edit of edits) edit.finish()?.undo()
      return null
    }
    if (!mask && layer.shape) shapeMoves.map?.(doc, e, box, quad, layer)
    else if (!mask && layer.text && !shapeMoves.text?.(doc, e, box, quad, layer))
      withShape(e, layer)
  }
  if (edits.length) doc.commit(joined(edits))
  return moved
}

/** the box round the content of the pixel layers of `layers`, or null */
export const boundsOf = (doc: PictureDoc, layers: readonly Layer[]): Box | null =>
  pixelLayers(doc, layers).reduce<Box | null>((all, layer) => {
    const box = contentBounds(layer)
    return box && all ? union(all, box) : (box ?? all)
  }, null)

/** each chosen layer or group with something to move: the box and the layers that move as one */
export function units(doc: PictureDoc, layers: readonly Layer[]) {
  return roots(doc, layers).flatMap((root) => {
    const free = pixelLayers(doc, [root]).filter((l) => !doc.isLocked(l))
    const box = boundsOf(doc, free)
    return box ? [{ box, layers: free }] : []
  })
}
type Unit = ReturnType<typeof units>[number]

const shifted = ({ layers }: Unit, dx: number, dy: number): Placement[] =>
  dx || dy
    ? layers.flatMap((layer) => {
        const box = contentBounds(layer)
        return box
          ? [{ layer, box, quad: boxQuad(box).map(([x, y]) => [x + dx, y + dy]) as Quad }]
          : []
      })
    : []

/** Align: each to `to` (the selection's box), else to the box round them all */
export function alignPlaces(all: readonly Unit[], how: Align, to?: Box | null): Placement[] {
  const target = to ?? all.map((u) => u.box).reduce(union)
  return all.flatMap((unit) => shifted(unit, ...alignOffset(how, unit.box, target)))
}

/** Distribute: the first and the last stay, the gaps between become equal */
export function distributePlaces(
  all: readonly Unit[],
  axis: 'horizontal' | 'vertical',
): Placement[] {
  const [from, to] = axis === 'horizontal' ? ([0, 2] as const) : ([1, 3] as const)
  if (all.length < 3) return []
  const sorted = [...all].sort((a, b) => a.box[from] + a.box[to] - b.box[from] - b.box[to])
  const size = (u: Unit) => u.box[to] - u.box[from]
  const between = sorted.slice(1, -1)
  const room = sorted.at(-1)!.box[from] - sorted[0]!.box[to]
  const gap = (room - between.reduce((sum, u) => sum + size(u), 0)) / (sorted.length - 1)
  let at = sorted[0]!.box[to]
  return between.flatMap((unit) => {
    at += gap
    const by = Math.round(at) - unit.box[from]
    at += size(unit)
    return axis === 'horizontal' ? shifted(unit, by, 0) : shifted(unit, 0, by)
  })
}
