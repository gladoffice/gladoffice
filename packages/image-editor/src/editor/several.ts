// SPDX-License-Identifier: Apache-2.0
// The Move tool on several layers and on groups (docs/spec/image-editor.md, Layer model › Several
// layers): what a press picks, the pixel layers that move, their common frame, and Align and
// Distribute. Loaded with the Move tool (./move-handles, ./align).
import { shapeMoves, type PictureDoc } from '../doc'
import type { Key } from '../i18n'
import {
  boundsOf,
  cutBy,
  duplicateLayers,
  holderOf,
  joined,
  partQuad,
  pixelLayers,
  placeLayers,
  toggle,
  units,
  unlocked,
  type Placement,
} from '../layers/several'
import { contentBounds } from '../outside'
import { Adjustments } from '../pending'
import type { Layer } from '../pixels'
import { bounds } from '../selection'
import { boxQuad, type Box } from '../transform'
import { union } from '../whole'
import { draw } from './canvas'
import { selectLayer } from './commands'
import { askRasterize } from './lock'
import type { EditorState } from './state.svelte'

/** the chosen layers, or the active group; null when the Move tool has one layer (or a mask) */
export function chosenOf(doc: PictureDoc): Layer[] | null {
  const active = doc.layers[doc.active]!
  return doc.several ?? (active.kind === 'group' && doc.layer === active ? [active] : null)
}

/**
 * the layers a Move of several, or of a group, takes: the pixel layers that are not locked; null
 * for one layer. Says why when there are none.
 */
export function movable(ed: EditorState): Layer[] | null {
  const chosen = chosenOf(ed.doc)
  if (!chosen) return null
  const pixels = pixelLayers(ed.doc, chosen)
  if (!pixels.length) ed.notice = ed.t('noPixels')
  return unlocked(ed.doc, pixels)
}

/** the box the Move tool outlines round several layers or a group: of what would move */
export function severalBounds(doc: PictureDoc): Box | null | undefined {
  const chosen = chosenOf(doc)
  if (!chosen) return undefined
  const all = pixelLayers(doc, chosen)
  if (!all.some((l) => l.visible)) return null
  const free = all.filter((l) => !doc.isLocked(l))
  return boundsOf(doc, free.length ? free : all)
}

/**
 * A press on the layer at `hit` with several chosen, with Shift or with Auto-select group. What it returns
 * runs when the press ends without a drag; undefined: an ordinary press.
 */
export function pick(ed: EditorState, hit: number, shift: boolean): (() => void) | undefined {
  const { doc } = ed
  let layer = doc.layers[hit]!
  if (ed.selectGroup) for (let up; (up = doc.layers.find((l) => l.id === layer.parent));) layer = up
  const chosen = doc.several
  const held = holderOf(doc, chosen ?? [doc.layers[doc.active]!], layer)
  const at = (l: Layer) => doc.layers.indexOf(l)
  if (shift) {
    if (held) return () => selectLayer(ed, at(held), 'pixels', toggle)
    selectLayer(ed, at(layer), 'pixels', toggle)
  } else if (chosen && held) return () => selectLayer(ed, at(layer))
  else if (layer.kind) selectLayer(ed, at(layer))
  else return undefined
  return () => {}
}

/** starts moving `layers` in one frame round them all, one undo step (./transform.ts, startTransform) */
export function startSeveral(
  ed: EditorState,
  layers: readonly Layer[],
  label: Key,
  framed: boolean,
  copy: boolean,
  mask: Uint8Array | null,
): EditorState['moving'] {
  const { doc } = ed
  const taken = cutBy(layers, mask)
  const source = mask && taken.find((l) => l.shape || l.text)
  if (source) {
    askRasterize(ed.ctx, doc.captureTarget(source))
    return null
  }
  const parts: NonNullable<NonNullable<EditorState['moving']>['parts']> = []
  for (const layer of taken) {
    const box = mask ? bounds(mask, doc.width, doc.height) : contentBounds(layer)
    const edit = box && doc.begin(label, layer, !mask && (!!layer.text || !!shapeMoves.map))
    if (!edit) continue
    edit.touchAll()
    const base = new Uint8ClampedArray(layer.pixels.data)
    parts.push({ layer, box, base, mask, edit, copy: copy && !!mask })
  }
  if (!parts.length) return null
  const box = parts.map((p) => p.box).reduce(union)
  const quad = boxQuad(box)
  joined(parts.map((p) => p.edit))
  return (ed.moving = {
    ...parts[0]!,
    box,
    quad,
    framed,
    steps: new Adjustments(quad),
    join: null,
    parts,
    at: (to, part) => partQuad(box, to, part),
  })
}

/** Align and Distribute: each chosen layer or group moved to its place, one undo step */
export function placeSeveral(
  ed: EditorState,
  places: (all: ReturnType<typeof units>) => Placement[],
): void {
  void ed.enqueue(async () => {
    const { doc } = ed
    const chosen = chosenOf(doc)
    if (!chosen) return
    unlocked(doc, pixelLayers(doc, chosen))
    const all = units(doc, chosen)
    if (all.length) await placeLayers(doc, places(all), null, 'move')
    draw(ed)
  })
}

/** the Move tool's side for the first-open code (./canvas.ts, `mover`) */
export const several = { movable, pick, startSeveral, duplicateLayers }
