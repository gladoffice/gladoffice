// SPDX-License-Identifier: Apache-2.0
// The picture being edited (docs/spec/picture-editor.md, Document): layers, the active
// one, the selection and the history. Layer objects stay the same across undo and redo,
// so a tile step can always find its buffer.
import type { Decoded } from './codec'
import { History, TileEdit, type Step } from './history'
import type { Key } from './i18n'
import { blank, clone, flatten, over, type Layer, type Pixels } from './pixels'

export const MAX_SIDE = 4096

let nextId = 1

function makeLayer(pixels: Pixels, name: string): Layer {
  return { id: nextId++, name, visible: true, opacity: 1, pixels }
}

export class PictureDoc {
  layers: Layer[] = []
  active = 0
  /** 0–255 a pixel, or null for no selection (everything) */
  selection: Uint8Array | null = null
  readonly history = new History()
  /** bumps on every change; the view redraws when it moves */
  version = 0
  /** history steps since the last save */
  private savedAt = 0
  private stepCount = 0
  onChange: () => void = () => {}

  /** the picture's size; every layer has it (`resize` changes it as one step) */
  width: number
  height: number

  constructor(width: number, height: number, first?: Pixels, name = 'Background') {
    this.width = width
    this.height = height
    this.layers = [makeLayer(first ?? blank(width, height), name)]
  }

  changed = (): void => {
    this.version++
    this.onChange()
  }

  get layer(): Layer {
    return this.layers[this.active]!
  }
  get dirty(): boolean {
    return this.stepCount !== this.savedAt
  }
  markSaved(): void {
    this.savedAt = this.stepCount
    this.changed()
  }

  private record(step: Step | null): void {
    if (!step) return
    this.history.push(step)
    this.stepCount++
    this.changed()
  }
  undo(): void {
    if (this.history.undo()) {
      this.stepCount--
      this.active = Math.min(this.active, this.layers.length - 1)
      this.changed()
    }
  }
  redo(): void {
    if (this.history.redo()) {
      this.stepCount++
      this.active = Math.min(this.active, this.layers.length - 1)
      this.changed()
    }
  }

  /** starts a pixel edit named `label` on a layer (the active one by default) */
  begin(label: Key, layer: Layer = this.layer): TileEdit {
    return new TileEdit(() => layer.pixels, label, this.changed)
  }
  /** the edit as one undo step, named as `begin` named it */
  commit(edit: TileEdit): void {
    this.record(edit.finish())
  }
  /** one edit: `change` runs after the whole layer (or `box`) is saved for undo */
  edit(label: Key, change: (p: Pixels) => void, layer: Layer = this.layer, box?: number[]): void {
    const e = this.begin(label, layer)
    if (box) e.touch(box[0]!, box[1]!, box[2]!, box[3]!)
    else e.touchAll()
    change(layer.pixels)
    this.commit(e)
  }

  /** a structural change as one step: `apply` does it, `revert` undoes it */
  private structural(label: Key, apply: () => void, revert: () => void, bytes = 0): void {
    apply()
    this.record({
      label,
      bytes,
      undo: () => {
        revert()
        this.active = Math.min(this.active, this.layers.length - 1)
      },
      redo: apply,
    })
  }

  /** a new layer above the active one (or at `at`), one step named `label` */
  addLayer(pixels: Pixels, name: string, label: Key = 'newLayer', at = this.active + 1): Layer {
    const layer = makeLayer(pixels, name)
    const previous = this.active
    this.structural(
      label,
      () => {
        this.layers.splice(at, 0, layer)
        this.active = at
      },
      () => {
        this.layers.splice(this.layers.indexOf(layer), 1)
        this.active = previous
      },
      pixels.data.byteLength,
    )
    return layer
  }
  duplicateLayer(i = this.active): Layer {
    const from = this.layers[i]!
    const layer = this.addLayer(clone(from.pixels), from.name, 'duplicateLayer', i + 1)
    layer.opacity = from.opacity
    return layer
  }
  removeLayer(i = this.active): void {
    if (this.layers.length < 2) return
    const layer = this.layers[i]!
    this.structural(
      'deleteLayer',
      () => {
        this.layers.splice(i, 1)
        this.active = Math.min(i, this.layers.length - 1)
      },
      () => {
        this.layers.splice(i, 0, layer)
        this.active = i
      },
      layer.pixels.data.byteLength,
    )
  }
  moveLayer(from: number, to: number): void {
    if (to < 0 || to >= this.layers.length || from === to) return
    const move = (a: number, b: number) => {
      const [layer] = this.layers.splice(a, 1)
      this.layers.splice(b, 0, layer!)
      this.active = b
    }
    this.structural(
      'stepMoveLayer',
      () => move(from, to),
      () => move(to, from),
    )
  }
  setLayer(i: number, props: Partial<Pick<Layer, 'visible' | 'opacity' | 'name'>>): void {
    const layer = this.layers[i]!
    const before = { visible: layer.visible, opacity: layer.opacity, name: layer.name }
    const label: Key =
      props.name !== undefined ? 'stepRename' : props.opacity !== undefined ? 'stepLayerOpacity' : 'stepLayerVisibility'
    this.structural(
      label,
      () => Object.assign(layer, props),
      () => Object.assign(layer, before),
    )
  }
  /** merges a layer into the one below it, keeping the look */
  mergeDown(i = this.active): void {
    if (i < 1) return
    const top = this.layers[i]!
    const below = this.layers[i - 1]!
    const e = this.begin('mergeDown', below)
    e.touchAll()
    const step = (() => {
      if (top.visible) over(below.pixels, top.pixels, top.opacity)
      return e.finish()
    })()
    this.layers.splice(i, 1)
    this.active = i - 1
    this.record({
      label: 'mergeDown',
      bytes: (step?.bytes ?? 0) + top.pixels.data.byteLength,
      undo: () => {
        step?.undo()
        this.layers.splice(i, 0, top)
        this.active = i
      },
      redo: () => {
        step?.redo()
        this.layers.splice(i, 1)
        this.active = i - 1
      },
    })
  }

  /**
   * A new picture size as one step named `label` (Crop): `pixels` holds every layer's new
   * pixels, bottom first, each `width` × `height`. The selection is dropped; undo brings
   * back the size and every layer's pixels.
   */
  resize(width: number, height: number, pixels: readonly Pixels[], label: Key): void {
    if (pixels.length !== this.layers.length || pixels.some((p) => p.width !== width || p.height !== height))
      throw new Error('resize needs one picture of the new size for every layer')
    const layers = [...this.layers]
    const before = { width: this.width, height: this.height, pixels: layers.map((l) => l.pixels) }
    const set = (w: number, h: number, list: readonly Pixels[]) => {
      this.width = w
      this.height = h
      layers.forEach((layer, i) => (layer.pixels = list[i]!))
      this.selection = null
    }
    this.structural(
      label,
      () => set(width, height, pixels),
      () => set(before.width, before.height, before.pixels),
      [...before.pixels, ...pixels].reduce((sum, p) => sum + p.data.byteLength, 0),
    )
  }

  /** the visible picture, flattened */
  flatten(): Pixels {
    return flatten(this.layers, this.width, this.height)
  }
}

/** a document from an opened file: its layers (PSD), or one named `background` */
export function docFrom(decoded: Decoded, background: string): PictureDoc {
  const { width, height } = decoded.pixels
  const doc = new PictureDoc(width, height, decoded.pixels, background)
  if (decoded.layers?.length)
    doc.layers = decoded.layers.map((layer) =>
      Object.assign(makeLayer(layer.pixels, layer.name || background), {
        visible: layer.visible,
        opacity: layer.opacity,
      }),
    )
  return doc
}
