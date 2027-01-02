// SPDX-License-Identifier: Apache-2.0
// The document's steps that only parts loaded on use take (a new size, a start again, several
// steps as one): apart from doc.ts, which is in the first open (docs/spec/image-editor.md, Budgets).
import { buffersOf, makeLayer, type PictureDoc } from './doc'
import { boxOf, weightOf, type Step } from './history'
import type { Key } from './i18n'
import type { Outside } from './outside'
import type { Layer, Pixels } from './pixels'

/**
 * The start card's Start drawing (docs/spec/image-editor.md, Start card): a picture with no
 * history yet starts again at another size, as one layer; the creation, not an undo step.
 * Inside an AI batch (`group`, the newImage op) it is a step, so a rejected batch rolls it
 * back and the batch's undo brings the earlier picture back.
 */
export function restart(doc: PictureDoc, first: Pixels): void {
  if (!doc.mayWrite()) return
  if (doc.history.steps.length) throw new Error('only a picture without history starts again')
  const layers = [makeLayer(first, doc.layers[0]?.name ?? 'Background')]
  const before = { width: doc.width, height: doc.height, layers: doc.layers }
  const set = (to: typeof before, selection: Uint8Array | null) => {
    doc.geometry++
    Object.assign(doc, to)
    doc.active = 0
    doc.target = 'pixels'
    doc.selection = selection
  }
  const start = () => set({ width: first.width, height: first.height, layers }, null)
  if (doc.grouped) {
    const selection = doc.selection
    doc.structural('newImage', start, () => set(before, selection), buffersOf(layers))
    return
  }
  start()
  doc.starts++
  if (doc.filed) doc.history.rebase()
  doc.recordedSelection = null
  doc.changed()
}

/**
 * Every step `change` records, as one step named `label` (shown as "`prefix`: name"): an
 * AI batch (src/agent/). When `change` throws, its steps are undone, the selection and the
 * active layer come back, and the error is thrown on. The selection is not part of the step,
 * as for the editor's own selection tools.
 */
export async function group(
  doc: PictureDoc,
  label: Key,
  change: () => void | Promise<void>,
  prefix?: string,
  commit = (write: () => void) => write(),
): Promise<Step | null> {
  if (!doc.mayWrite()) return null
  if (doc.grouped) throw new Error('one group at a time')
  doc.settle()
  const steps: Step[] = (doc.grouped = [])
  const { selection, active, target, chosen } = doc
  const before = { selection, active, target, chosen }
  try {
    await change()
    doc.grouped = null
    if (!steps.length) return null
    const step: Step = {
      label,
      ...(prefix ? { prefix } : {}),
      ...(steps.every((s) => s.noPixels) ? { noPixels: true } : {}),
      ...weightOf(...steps),
      box: boxOf(...steps),
      undo: () => {
        for (const s of [...steps].reverse()) s.undo()
      },
      redo: () => {
        for (const s of steps) s.redo()
      },
    }
    commit(() => doc.record(step))
    return step
  } catch (error) {
    for (const step of [...steps].reverse()) step.undo()
    Object.assign(doc, before)
    doc.active = Math.min(doc.active, doc.layers.length - 1)
    doc.changed()
    throw error
  } finally {
    doc.grouped = null
  }
}

/**
 * A new picture size as one step named `label` (Crop): `pixels` holds every layer's new
 * pixels, bottom first, each `width` × `height` (a group's or adjustment layer's entry is
 * not used), or is a function that makes the new pixels of every layer and every mask.
 * The selection is dropped, or with `selection` given becomes it (one of the new size, or
 * null: Rotate and flip, Fit canvas) and comes back on undo; undo brings back the size and
 * every layer's pixels. The function may also give a buffer's new outside (Pixels outside
 * the canvas); a buffer it gives none, and every buffer of a list, keeps none.
 * `scaled`: the whole picture at another size, nothing cut or turned.
 */
export function resize(
  doc: PictureDoc,
  width: number,
  height: number,
  pixels:
    | readonly Pixels[]
    | ((p: Pixels, layer: Layer) => Pixels | { pixels: Pixels; outside?: Outside | undefined }),
  label: Key,
  selection?: Uint8Array | null,
  scaled = false,
): void {
  if (!doc.mayWrite()) return
  doc.settle()
  // every buffer of the picture's size: the pixel layers and the masks
  const layers = doc.layers.flatMap((l) => [...(l.kind ? [] : [l]), ...(l.mask ? [l.mask] : [])])
  let next: { pixels: Pixels; outside?: Outside | undefined }[]
  if (typeof pixels === 'function')
    next = layers.map((l) => {
      const made = pixels(l.pixels, l)
      return 'data' in made ? { pixels: made } : made
    })
  else {
    if (pixels.length !== doc.layers.length || doc.layers.some((l) => l.mask))
      throw new Error('resize needs one picture of the new size for every layer')
    next = doc.layers.flatMap((l, i) => (l.kind ? [] : [{ pixels: pixels[i]! }]))
  }
  if (next.some(({ pixels: p }) => p.width !== width || p.height !== height))
    throw new Error('resize needs one picture of the new size for every layer')
  if (selection && selection.length !== width * height)
    throw new Error('resize needs the selection at the new size')
  const before = {
    width: doc.width,
    height: doc.height,
    layers: layers.map(({ pixels, outside }) => ({ pixels, outside })),
    selection: doc.selection,
    moved: doc.moved,
  }
  // the shape layers are rasterized in the step (Layer model › Shape layers), and what a PSD
  // says of places is marked as no longer true (`Layer.psdKept`)
  const were = doc.layers.map((l) => [l, l.shape, l.psdKept] as const)
  const set = (w: number, h: number, list: typeof next, mask: Uint8Array | null) => {
    doc.geometry++
    doc.width = w
    doc.height = h
    layers.forEach((layer, i) => {
      layer.pixels = list[i]!.pixels
      layer.outside = list[i]!.outside
    })
    doc.selection = mask
    const back = list === before.layers
    doc.moved = before.moved || !(back || scaled)
    for (const [l, shape, psdKept] of were) {
      l.shape = back ? shape : undefined
      l.psdKept = back ? psdKept : psdKept && { ...psdKept, moved: true }
    }
  }
  doc.structural(
    label,
    () => set(width, height, next, selection ?? null),
    () =>
      set(
        before.width,
        before.height,
        before.layers,
        selection !== undefined ? before.selection : null,
      ),
    buffersOf([...before.layers, ...next]),
  )
}
