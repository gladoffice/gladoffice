// SPDX-License-Identifier: Apache-2.0
// The animation model (docs/spec/image-editor.md, Full image editor → Animation): one
// layer group marked `anim` holds the frames, its direct children, bottom first in play
// order; the layers outside it are shared by every frame. Each frame keeps its delay in
// `Layer.delay`. Every change here is one undo step of the layer model (`restructure`
// snapshots every layer's fields, so delays, the loop and the order come back together).
import { makeLayer, type PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { install, restructure } from '../layers/model'
import { blank, clone, type Layer, type Pixels } from '../pixels'

/** a frame's delay when it has none, in ms */
export const DEFAULT_DELAY = 100
export const MIN_DELAY = 10
export const MAX_DELAY = 60_000
export const MAX_PLAYS = 100

/** the fields the frame helpers read, so they work on the document's layers and on a file's */
type Stacked = Pick<Layer, 'visible'> &
  Partial<Pick<Layer, 'id' | 'parent' | 'kind' | 'anim' | 'delay'>>

/** the animation's Frames group, if the picture is an animation */
export const framesGroup = <L extends Stacked>(layers: readonly L[]): L | undefined =>
  layers.find((l) => l.kind === 'group' && l.anim)

/** whether the picture is an animation */
export const isAnimation = (layers: readonly Stacked[]): boolean => !!framesGroup(layers)

/** the frames (the Frames group's direct children), in play order */
export function framesOf<L extends Stacked>(layers: readonly L[]): L[] {
  const group = framesGroup(layers)
  return group ? layers.filter((l) => l.parent !== undefined && l.parent === group.id) : []
}

/** a frame's delay in ms */
export const delayOf = (frame: Pick<Layer, 'delay'>): number => frame.delay ?? DEFAULT_DELAY

/** a delay kept inside 10 ms to 60 s, in whole ms */
export const clampDelay = (ms: number): number =>
  Math.round(Math.min(MAX_DELAY, Math.max(MIN_DELAY, ms || DEFAULT_DELAY)))

/**
 * the layers as they look with `shown` as the only frame: the shared layers as they are and
 * `shown` visible (whatever its own flag says), every other frame hidden. Display and export
 * only: the copies are new objects, the document's layers are untouched.
 */
export function frameView<L extends Stacked>(layers: readonly L[], shown: L | undefined): L[] {
  const frames = new Set(framesOf(layers))
  return layers.map((l) => (frames.has(l) ? ({ ...l, visible: l === shown } as L) : l))
}

/** the frame `layer` is, or is inside (a frame may be a group); undefined for a shared layer */
export function frameOfLayer<L extends Stacked>(
  layers: readonly L[],
  layer: L | undefined,
): L | undefined {
  const frames = new Set(framesOf(layers))
  const byId = new Map(layers.map((l) => [l.id, l]))
  for (let at = layer; at; at = at.parent === undefined ? undefined : byId.get(at.parent))
    if (frames.has(at)) return at
  return undefined
}

/**
 * The pictures of an animation's frames as they are saved: every frame not skipped (hidden),
 * each the shared layers with that frame alone, with its delay. `compose` is the layer
 * model's compositing (src/layers/composite.ts).
 */
export function framePictures<L extends Stacked>(
  layers: readonly L[],
  compose: (layers: L[]) => Pixels,
  delayFor: (frame: L) => number = delayOf,
): { pixels: Pixels; delay: number }[] {
  return framesOf(layers)
    .filter((f) => f.visible)
    .map((f) => ({ pixels: compose(frameView(layers, f)), delay: clampDelay(delayFor(f)) }))
}

/** the file's frames (each the whole picture) as a Frames group to open: the frames, then the group */
export function asFramesGroup<
  L extends { name: string; visible: boolean; opacity: number; pixels: Pixels; delay?: number },
>(
  frames: L[],
  loop: number,
): (L & {
  parent?: number
  id?: number
  kind?: 'group'
  anim?: { loop: number }
  folded?: boolean
})[] {
  const id = -1
  return [
    ...frames.map((f) => ({ ...f, parent: id })),
    {
      name: 'Frames',
      visible: true,
      opacity: 1,
      pixels: blank(0, 0),
      id,
      kind: 'group' as const,
      anim: { loop },
      folded: true,
    } as unknown as L & {
      id: number
      kind: 'group'
      anim: { loop: number }
      folded: boolean
    },
  ]
}

// ---- the steps (each one undo step) ----

/** the layer model is needed for a group; installs it when the document has none yet */
const ready = (doc: PictureDoc) => {
  if (!doc.full) install(doc)
}

/**
 * Make animation: the pixel layers at the top level into a new Frames group, bottom first;
 * the other top-level layers (groups, adjustment layers) stay above it. Nothing when the
 * picture is an animation already.
 */
export function makeAnimation(doc: PictureDoc, name = 'Frames'): void {
  if (isAnimation(doc.layers)) return
  ready(doc)
  const frames = doc.layers.filter((l) => !l.kind && l.parent === undefined)
  if (!frames.length) return
  const active = doc.layers[doc.active]
  restructure(doc, 'makeAnimation', () => {
    const group: Layer = {
      ...makeLayer(blank(0, 0), name),
      kind: 'group',
      anim: { loop: 0 },
      folded: true,
    }
    for (const f of frames) f.parent = group.id
    const rest = doc.layers.filter((l) => !frames.includes(l))
    doc.layers = [...frames, group, ...rest]
    doc.active = Math.max(0, doc.layers.indexOf(active!))
    doc.target = 'pixels'
  })
}

/** Flatten frames to layers: the Frames group dissolved, its frames kept as layers */
export function flattenFrames(doc: PictureDoc): void {
  const group = framesGroup(doc.layers)
  if (!group) return
  const active = doc.layers[doc.active]
  restructure(doc, 'flattenFrames', () => {
    for (const l of doc.layers)
      if (l.parent === group.id) {
        if (group.parent === undefined) delete l.parent
        else l.parent = group.parent
      }
    doc.layers = doc.layers.filter((l) => l !== group)
    doc.active = Math.max(0, active === group ? doc.layers.length - 1 : doc.layers.indexOf(active!))
  })
}

/** every frame of `frames` takes `ms` (one step, Set delay or one frame's field) */
export function setFrameDelay(doc: PictureDoc, frames: readonly Layer[], ms: number): void {
  const delay = clampDelay(ms)
  const changed = frames.filter((f) => f.delay !== delay)
  if (!changed.length) return
  restructure(doc, 'stepFrameDelay', () => {
    for (const f of changed) f.delay = delay
  })
}

/** how many times the animation plays: 0 forever, 1 once, up to 100 */
export function setLoop(doc: PictureDoc, plays: number): void {
  const group = framesGroup(doc.layers)
  const loop = Math.round(Math.min(MAX_PLAYS, Math.max(0, plays || 0)))
  if (!group || group.anim!.loop === loop) return
  restructure(doc, 'stepLoop', () => {
    group.anim = { loop }
  })
}

/** the frames in a new play order (`order`: every frame once); a frame that is a group moves with its layers */
export function reorderFrames(doc: PictureDoc, order: readonly Layer[]): void {
  const frames = framesOf(doc.layers)
  if (
    order.length !== frames.length ||
    new Set(order).size !== frames.length ||
    order.some((f) => !frames.includes(f))
  )
    throw new Error('reorderFrames needs every frame once')
  if (order.every((f, i) => f === frames[i])) return
  const active = doc.layers[doc.active]
  // each frame's block: the frame with the layers inside it (a frame may be a group)
  const blockOf = (f: Layer) => doc.layers.filter((l) => frameOfLayer(doc.layers, l) === f)
  restructure(doc, 'stepReorderFrames', () => {
    const blocks = order.map(blockOf)
    const inFrames = new Set(blocks.flat())
    const first = doc.layers.findIndex((l) => inFrames.has(l))
    const rest = doc.layers.filter((l) => !inFrames.has(l))
    rest.splice(first, 0, ...blocks.flat())
    doc.layers = rest
    doc.active = Math.max(0, doc.layers.indexOf(active!))
  })
}

/** moves the frame at `from` to `to` (play positions from 0) */
export function moveFrame(doc: PictureDoc, from: number, to: number): void {
  const order = framesOf(doc.layers)
  if (from === to || to < 0 || to >= order.length || !order[from]) return
  const [moved] = order.splice(from, 1)
  order.splice(to, 0, moved!)
  reorderFrames(doc, order)
}

/** Add frame: a copy of `frame` (a pixel frame) right after it, with its delay, which becomes the active layer */
export function addFrame(
  doc: PictureDoc,
  frame: Layer,
  label: Key = 'addFrame',
): Layer | undefined {
  if (!framesOf(doc.layers).includes(frame) || frame.kind) return undefined
  const copy: Layer = { ...frame, ...makeLayer(clone(frame.pixels), frame.name) }
  copy.visible = frame.visible
  copy.opacity = frame.opacity
  if (frame.mask)
    copy.mask = {
      ...frame.mask,
      ...makeLayer(clone(frame.mask.pixels), ''),
      visible: frame.mask.visible,
    }
  restructure(doc, label, () => {
    const at = doc.layers.indexOf(frame) + 1
    doc.layers.splice(at, 0, copy)
    doc.active = at
    doc.target = 'pixels'
  })
  return copy
}

/** Delete frame: `frames` removed (with what is inside them); the last frame stays */
export function deleteFrames(doc: PictureDoc, frames: readonly Layer[]): void {
  const all = framesOf(doc.layers)
  const gone = frames.filter((f) => all.includes(f)).slice(0, all.length - 1)
  if (!gone.length) return
  const removed = new Set(doc.layers.filter((l) => gone.includes(frameOfLayer(doc.layers, l)!)))
  const keep = all.find((f) => !gone.includes(f))!
  restructure(doc, 'deleteFrame', () => {
    const at = doc.layers.indexOf(gone[0]!)
    doc.layers = doc.layers.filter((l) => !removed.has(l))
    const next = framesOf(doc.layers)
    // the frame that took the first deleted one's place, else the last one left
    const after = doc.layers.slice(at).find((l) => next.includes(l)) ?? keep
    doc.active = doc.layers.indexOf(after)
    doc.target = 'pixels'
  })
}
