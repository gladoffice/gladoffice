// SPDX-License-Identifier: Apache-2.0
// The layer model's operations (docs/spec/image-editor.md, Layer model): groups (put into,
// ungroup, move through their edges, delete, duplicate), blend modes, masks and adjustment
// layers, each one undo step with a name. The stack is flat, bottom first; a group sits right
// above its layers, which name it as `parent` (see `Layer` in `src/pixels.ts`).
import { makeLayer, type FullModel, type PictureDoc } from '../doc'
import { same } from '../formats/psd-effects'
import { weightOf, type Step } from '../history'
import type { Key } from '../i18n'
import { mergeOutside } from '../outside'
import { blank, clone, type BlendMode, type Layer, type LayerStyle, type Pixels } from '../pixels'
import { composite, mergeInto } from './composite'

/** a layer's own fields, to put a structural step back */
type LayerState = Record<string, unknown>
function restoreLayer(layer: Layer, state: LayerState): void {
  const fields = layer as unknown as LayerState
  for (const key of Object.keys(fields)) if (!(key in state)) delete fields[key]
  Object.assign(layer, state)
}

/**
 * A change of the stack (order, groups, blend modes, masks, adjustment values) as one step
 * named `label`: `change` does it and may return the step of a pixel edit made with it,
 * which undoes and redoes together with it.
 * It counts the pixels and masks it adds and those it takes away, which it keeps for undo.
 */
export function restructure(doc: PictureDoc, label: Key, change: () => Step | null | void): void {
  if (!doc.mayWrite()) return
  doc.settle()
  const snapshot = () => ({
    layers: [...doc.layers],
    fields: doc.layers.map((l) => ({ ...l }) as LayerState),
    active: doc.active,
    target: doc.target,
    chosen: doc.chosen,
    // not their `data`: reading it wakes a layer at rest
    held: new Set(doc.layers.flatMap((l) => [l.pixels, ...(l.mask ? [l.mask.pixels] : [])])),
  })
  const restore = (s: ReturnType<typeof snapshot>) => {
    doc.layers = [...s.layers]
    s.layers.forEach((l, i) => restoreLayer(l, s.fields[i]!))
    doc.active = s.active
    doc.target = s.target
    doc.chosen = s.chosen
  }
  const before = snapshot()
  const pixels = change() ?? null
  const after = snapshot()
  const only = (a: typeof before, b: typeof before) =>
    [...a.held].reduce((sum, p) => sum + (b.held.has(p) ? 0 : p.width * p.height * 4), 0)
  doc.record({
    label,
    ...weightOf(pixels),
    bytes: only(before, after) + only(after, before) + (pixels?.bytes ?? 0),
    undo: () => {
      pixels?.undo()
      restore(before)
    },
    redo: () => {
      restore(after)
      pixels?.redo()
    },
  })
}

/** whether `layer` is inside the group `id` (at any depth) */
export function inside(layers: readonly Layer[], layer: Layer, id: number): boolean {
  const byId = new Map(layers.map((l) => [l.id, l]))
  for (let at = layer.parent; at !== undefined; at = byId.get(at)?.parent)
    if (at === id) return true
  return false
}

/** the indices [start, end] of a layer with everything in it (a group's layers lie below it) */
function range(layers: readonly Layer[], i: number): [number, number] {
  const layer = layers[i]!
  let start = i
  if (layer.kind === 'group')
    while (start > 0 && inside(layers, layers[start - 1]!, layer.id)) start--
  return [start, i]
}

/** how deep a layer is in groups (0 at the top level) */
export function depth(layers: readonly Layer[], layer: Layer): number {
  const byId = new Map(layers.map((l) => [l.id, l]))
  let n = 0
  for (let at = layer.parent; at !== undefined && byId.has(at); at = byId.get(at)!.parent) n++
  return n
}

/** the layers with a row in the panel, bottom first: not those in a folded group */
export function shownLayers(layers: readonly Layer[]): Layer[] {
  const folded = layers.filter((l) => l.kind === 'group' && l.folded)
  return layers.filter((l) => !folded.some((g) => inside(layers, l, g.id)))
}

/** the group a layer is in */
const parentOf = (layers: readonly Layer[], layer: Layer) =>
  layer.parent === undefined
    ? undefined
    : layers.find((l) => l.id === layer.parent && l.kind === 'group')

/**
 * Move up (`dir` 1) or down (−1) one place, carrying a layer (or a group with its layers)
 * into a neighbouring group and out of its own at the group's edges.
 */
function moveLayer(doc: PictureDoc, from: number, dir: number): void {
  const layers = doc.layers
  const layer = layers[from]!
  const [start, end] = range(layers, from)
  const parent = parentOf(layers, layer)
  const block = () => layers.slice(start, end + 1)
  if (dir > 0) {
    const above = layers[end + 1]
    if (!above) return
    restructure(doc, 'stepMoveLayer', () => {
      if (above === parent) {
        // the top edge of its group: out, above the group
        const moved = block()
        doc.layers.splice(start, moved.length)
        const at = doc.layers.indexOf(parent) + 1
        doc.layers.splice(at, 0, ...moved)
        setParent(layer, parent.parent)
        doc.active = at + moved.length - 1
      } else if (above.parent !== layer.parent || above.kind === 'group') {
        // the bottom of a group above (or an empty one): into it, at its bottom
        let group = above
        while (group.parent !== layer.parent) group = parentOf(layers, group)!
        setParent(layer, group.id)
      } else {
        // past a layer of the same group
        const moved = block()
        doc.layers.splice(start, moved.length)
        doc.layers.splice(start + 1, 0, ...moved)
        doc.active = end + 1
      }
    })
    return
  }
  const below = layers[start - 1]
  const out = parent && (!below || !inside(layers, below, parent.id))
  if (!below && !out) return
  restructure(doc, 'stepMoveLayer', () => {
    if (out) {
      // the bottom edge of its group: out, below the group's other layers
      setParent(layer, parent!.parent)
    } else if (below!.kind === 'group') {
      // a group below: into it, at its top
      const moved = block()
      doc.layers.splice(start, moved.length)
      doc.layers.splice(start - 1, 0, ...moved)
      setParent(layer, below!.id)
      doc.active = end - 1
    } else {
      const moved = block()
      doc.layers.splice(start, moved.length)
      doc.layers.splice(start - 1, 0, ...moved)
      doc.active = end - 1
    }
  })
}

function setParent(layer: Layer, parent: number | undefined): void {
  if (parent === undefined) delete layer.parent
  else layer.parent = parent
}

/** deletes a layer, or a group with its layers (one step); the last pixel layer stays */
function removeLayer(doc: PictureDoc, i: number): void {
  const [start, end] = range(doc.layers, i)
  // a picture without a pixel layer saves a PSD that cannot be opened again
  if (!doc.layers.some((l, j) => (j < start || j > end) && !l.kind)) return
  // a group with a locked layer in it stays, as in Photoshop
  const locked = doc.layers.slice(start, end + 1).find((l) => l.locked)
  if (locked && doc.lockedLayer(locked)) return
  restructure(doc, 'deleteLayer', () => {
    doc.layers.splice(start, end - start + 1)
    doc.active = Math.min(start, doc.layers.length - 1)
    doc.target = 'pixels'
  })
}

/** copies of a layer, or of a group with its layers, bottom first */
export function copyLayer(doc: PictureDoc, i: number): Layer[] {
  const [start, end] = range(doc.layers, i)
  const ids = new Map<number, number>()
  const copies = doc.layers.slice(start, end + 1).map((l) => {
    const copy: Layer = { ...l, ...makeLayer(l.kind ? l.pixels : clone(l.pixels), l.name) }
    Object.assign(copy, { visible: l.visible, opacity: l.opacity })
    // a duplicate is unlocked, as in Photoshop
    delete copy.locked
    if (l.mask) {
      const { visible } = l.mask
      copy.mask = { ...l.mask, ...makeLayer(clone(l.mask.pixels), ''), visible }
    }
    if (l.adjustment) copy.adjustment = structuredClone(l.adjustment)
    ids.set(l.id, copy.id)
    return copy
  })
  for (const copy of copies)
    if (copy.parent !== undefined && ids.has(copy.parent)) copy.parent = ids.get(copy.parent)!
  return copies
}

/** a copy of a layer, or of a group with its layers, above it */
function duplicateLayer(doc: PictureDoc, i: number): Layer {
  const copies = copyLayer(doc, i)
  restructure(doc, 'duplicateLayer', () => {
    doc.layers.splice(i + 1, 0, ...copies)
    doc.active = i + copies.length
  })
  return copies.at(-1)!
}

/** merges a pixel layer into the pixel layer right below it in its group, with its mode, opacity and mask */
function mergeDown(doc: PictureDoc, i: number): void {
  const top = doc.layers[i]!
  const below = doc.layers[i - 1]
  if (!below || top.kind || below.kind || below.parent !== top.parent) return
  restructure(doc, 'mergeDown', () => {
    const edit = doc.begin('mergeDown', below)
    if (!edit) return
    edit.touchAll()
    mergeOutside(edit, below, top)
    if (top.visible) mergeInto(below.pixels, top)
    // merged as shown here, so a PSD's Fill opacity or Blend If would change the result
    delete below.psdKept
    doc.layers.splice(i, 1)
    doc.active = i - 1
    doc.target = 'pixels'
    return edit.finish()
  })
}

/** Ctrl/⌘+G: the active layer (or group) into a new group, which becomes active */
export function groupLayer(doc: PictureDoc, name: string, index = doc.active): void {
  const layer = doc.layers[index]!
  const group: Layer = { ...makeLayer(blank(0, 0), name), kind: 'group' }
  if (layer.parent !== undefined) group.parent = layer.parent
  restructure(doc, 'groupLayers', () => {
    doc.layers.splice(index + 1, 0, group)
    layer.parent = group.id
    doc.active = index + 1
    doc.target = 'pixels'
  })
}

/** Ctrl/⌘+Shift+G: the active group (or the group of the active layer) dissolved, its layers kept */
export function ungroup(doc: PictureDoc, layer = doc.layers[doc.active]!): void {
  const group = layer.kind === 'group' ? layer : parentOf(doc.layers, layer)
  if (!group) return
  restructure(doc, 'ungroupLayers', () => {
    for (const l of doc.layers) if (l.parent === group.id) setParent(l, group.parent)
    const at = doc.layers.indexOf(group)
    doc.layers.splice(at, 1)
    doc.active = Math.max(0, layer === group ? at - 1 : doc.layers.indexOf(layer))
    doc.target = 'pixels'
  })
}

/** a pixel layer's new style (or none), one step named Layer style; nothing when it is the same */
export function setStyle(doc: PictureDoc, i: number, style: LayerStyle | undefined): void {
  const layer = doc.layers[i]!
  const empty = (s: LayerStyle | undefined) => !s || !Object.values(s).some(Boolean)
  if (
    doc.lockedLayer(layer) ||
    layer.kind ||
    same(empty(layer.style) ? {} : layer.style, empty(style) ? {} : style)
  )
    return
  restructure(doc, 'layerStyle', () => {
    if (style === undefined || empty(style)) delete layer.style
    else layer.style = style
  })
}

export function setBlend(doc: PictureDoc, i: number, blend: BlendMode | 'passThrough'): void {
  const layer = doc.layers[i]!
  if (
    (layer.blend ?? (layer.kind === 'group' ? 'passThrough' : 'normal')) === blend ||
    doc.lockedLayer(layer)
  )
    return
  restructure(doc, 'blendMode', () => {
    layer.blend = blend
  })
}

/** grey pixels from a 0–255 mask (or all white), the picture's size */
export function greyFrom(width: number, height: number, mask: Uint8Array | null): Pixels {
  const out = blank(width, height)
  for (let p = 0; p < width * height; p++) {
    const v = mask ? mask[p]! : 255
    out.data[p * 4] = out.data[p * 4 + 1] = out.data[p * 4 + 2] = v
    out.data[p * 4 + 3] = 255
  }
  return out
}

/** Add mask: from the selection when there is one, else white; the mask becomes the paint target */
export function addMask(doc: PictureDoc, i = doc.active): void {
  const layer = doc.layers[i]!
  if (layer.mask) return
  const mask = makeLayer(greyFrom(doc.width, doc.height, doc.selection), '')
  restructure(doc, 'addMask', () => {
    layer.mask = mask
    doc.active = i
    doc.target = 'mask'
  })
}

export function deleteMask(doc: PictureDoc, i = doc.active): void {
  const layer = doc.layers[i]!
  if (!layer.mask || doc.lockedLayer(layer)) return
  restructure(doc, 'deleteMask', () => {
    delete layer.mask
    doc.target = 'pixels'
  })
}

/** Shift-click on the mask's thumbnail: off, or on again */
export function toggleMask(doc: PictureDoc, i = doc.active): void {
  const layer = doc.layers[i]!
  const mask = layer.mask
  if (!mask) return
  restructure(doc, mask.visible ? 'disableMask' : 'enableMask', () => {
    layer.mask = { ...mask, visible: !mask.visible }
  })
}

/** Apply mask: the mask multiplied into the layer's alpha, then gone */
export function applyMask(doc: PictureDoc, i = doc.active): void {
  const layer = doc.layers[i]!
  const mask = layer.mask
  if (doc.lockedLayer(layer)) return
  if (!mask || layer.kind) return deleteMask(doc, i)
  restructure(doc, 'applyMask', () => {
    const edit = doc.begin('applyMask', layer)
    if (!edit) return
    edit.touchAll()
    if (mask.visible) {
      const d = layer.pixels.data
      const m = selectionOf(mask.pixels)
      for (let p = 0; p < m.length; p++) d[p * 4 + 3] = (d[p * 4 + 3]! * m[p]!) / 255
    }
    delete layer.mask
    doc.target = 'pixels'
    return edit.finish()
  })
}

/** a mask's or layer's pixels as a selection (Ctrl/⌘-click on a thumbnail): grey × alpha, or alpha */
export function selectionOf(p: Pixels, alphaOnly = false): Uint8Array {
  const out = new Uint8Array(p.width * p.height)
  const d = p.data
  for (let i = 0; i < out.length; i++) {
    const a = d[i * 4 + 3]!
    out[i] = alphaOnly
      ? a
      : ((0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!) * a) / 255
  }
  return out
}

/** New adjustment layer: above the active layer, in its group, through a mask from the selection */
export function addAdjustmentLayer(
  doc: PictureDoc,
  id: string,
  values: Record<string, unknown>,
  name: string,
  index = doc.active,
  selection = doc.selection,
): Layer {
  const layer = adjustmentLayer(doc, { id, values }, name, doc.layers[index]!, selection)
  insertAdjustment(doc, layer, index)
  return layer
}

/** an adjustment layer for the place above `under`, not in the document yet */
export function adjustmentLayer(
  doc: PictureDoc,
  adjustment: NonNullable<Layer['adjustment']>,
  name: string,
  under: Layer,
  selection: Uint8Array | null,
): Layer {
  const layer: Layer = { ...makeLayer(blank(0, 0), name), kind: 'adjustment', adjustment }
  if (under.parent !== undefined) layer.parent = under.parent
  if (selection) layer.mask = makeLayer(greyFrom(doc.width, doc.height, selection), '')
  return layer
}

/** `layer` above the one at `index`, active, one step */
export function insertAdjustment(doc: PictureDoc, layer: Layer, index: number): void {
  restructure(doc, 'newAdjustmentLayer', () => {
    doc.layers.splice(index + 1, 0, layer)
    doc.active = index + 1
    doc.target = 'pixels'
  })
}

/** an adjustment layer's new values, one step named after the adjustment */
export function setAdjustment(
  doc: PictureDoc,
  layer: Layer,
  values: Record<string, unknown>,
  label: Key,
): void {
  const { id, values: current } = layer.adjustment!
  if (doc.lockedLayer(layer) || same(current, values)) return
  restructure(doc, label, () => {
    layer.adjustment = { id, values }
  })
}

/** folds or unfolds a group in the panel (a view change, not an undo step) */
export function setFolded(doc: PictureDoc, group: Layer, folded: boolean): void {
  if (!doc.mayWrite()) return
  group.folded = folded
  doc.changed()
}

/** the canvas shows a mask alone while it is set (Alt-click on its thumbnail) */
const shown = new WeakMap<PictureDoc, Layer>()
export function showMaskAlone(doc: PictureDoc, layer: Layer | null): void {
  if (!doc.mayWrite()) return
  if (layer?.mask && shown.get(doc) !== layer) shown.set(doc, layer)
  else shown.delete(doc)
  doc.changed()
}
export const maskAlone = (doc: PictureDoc): Layer | undefined => {
  const layer = shown.get(doc)
  return layer?.mask && doc.layers.includes(layer) ? layer : undefined
}

/** the layer model for `doc.full` */
const model: FullModel = {
  composite: (doc, box, canvas) => {
    const alone = canvas ? maskAlone(doc) : undefined
    if (!alone) return composite(doc.layers, doc.width, doc.height, box)
    const [x0, y0, x1, y1] = box
    const out = blank(x1 - x0, y1 - y0)
    const m = alone.mask!.pixels.data
    for (let y = y0; y < y1; y++) {
      const from = (y * doc.width + x0) * 4
      out.data.set(m.subarray(from, from + (x1 - x0) * 4), (y - y0) * (x1 - x0) * 4)
    }
    for (let i = 3; i < out.data.length; i += 4) out.data[i] = 255
    return out
  },
  moveLayer: (doc, from, to) => moveLayer(doc, from, Math.sign(to - from)),
  removeLayer,
  duplicateLayer,
  mergeDown,
}

/** the document composites and changes its layers through the layer model from now on */
export function install(doc: PictureDoc): void {
  doc.full = model
}
