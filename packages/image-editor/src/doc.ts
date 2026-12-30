// SPDX-License-Identifier: Apache-2.0
// The picture being edited (docs/spec/image-editor.md, Document): layers, the active
// one, the selection and the history. Layer objects stay the same across undo and redo,
// so a tile step can always find its buffer.
import type { Decoded } from './codec'
import { History, TileEdit, weightOf, type Step } from './history'
import type { Key } from './i18n'
import {
  beyond,
  blank,
  clone,
  flatten,
  flattenBox,
  isAdvanced,
  over,
  type Layer,
  type Pixels,
} from './pixels'
import type { Quad } from './transform'
import type { Outside } from './outside'
import type { ShapeSource } from './shape/model'
import type { ImageInfo } from './agent/info'
import type { PaperId } from './brush/ids'

/** a place in a picture's history (`PictureDoc.savePoint`) */
export interface SavePoint {
  readonly revision: number
}

interface Brands {
  userAgentData?: { brands?: readonly { brand: string }[]; mobile?: boolean }
}

/** only a Chromium engine names its brands; WebKit, Firefox and Node (the command line) do not */
export const isChromium = (nav = globalThis.navigator as Brands | undefined): boolean =>
  !!nav?.userAgentData?.brands?.some((b) => b.brand === 'Chromium')

/**
 * the largest picture the editor edits here (docs/spec/image-editor.md, Document): larger in a
 * Chromium engine, but a phone keeps 4096 px for its memory (Android Chrome as iOS)
 */
export function editorLimits(nav?: Brands): { side: number; area: number } {
  return nav && isChromium(nav) && !nav.userAgentData?.mobile
    ? { side: 8192, area: 50_000_000 }
    : { side: 4096, area: 4096 * 4096 }
}

const LIMITS = editorLimits(globalThis.navigator as Parameters<typeof editorLimits>[0])
export const MAX_SIDE = LIMITS.side
export const MAX_AREA = LIMITS.area

/** the scale, at most 1, that brings a `width` × `height` picture within `limits` */
export const fitScale = (width: number, height: number, limits = LIMITS): number =>
  Math.min(
    1,
    limits.side / Math.max(width, height, 1),
    Math.sqrt(limits.area / Math.max(width * height, 1)),
  )

/** the buffers of layers' pixels, those outside the canvas too */
const buffersOf = (list: readonly { pixels: Pixels; outside?: Outside | undefined }[]) =>
  list.flatMap(({ pixels, outside }) =>
    [pixels, ...(outside ? [outside.pixels] : [])].map((p) => p.data.buffer),
  )

let nextId = 1

/** a new layer (or mask) with its own id */
export function makeLayer(pixels: Pixels, name: string): Layer {
  return { id: nextId++, name, visible: true, opacity: 1, pixels }
}

/** a box [x0, y0, x1, y1) in picture pixels */
type Box4 = [number, number, number, number]

/**
 * The layer model's compositing and the layer operations that know groups
 * (`src/layers/`, loaded when a document first has a blend mode, a mask, a group or an
 * adjustment layer; docs/spec/image-editor.md, Budgets). Until then the document
 * composites Normal layers only.
 */
export interface FullModel {
  /** the visible picture inside `box`, as a picture the size of the box (`canvas`: as the canvas shows it, e.g. a mask alone) */
  composite(doc: PictureDoc, box: Box4, canvas?: boolean): Pixels
  moveLayer(doc: PictureDoc, from: number, to: number): void
  removeLayer(doc: PictureDoc, i: number): void
  duplicateLayer(doc: PictureDoc, i: number): Layer
  mergeDown(doc: PictureDoc, i: number): void
}

/**
 * Thrown by `begin` on a locked layer (docs/spec/image-editor.md, Layer model › Lock): a tool
 * that would paint asks `lockedLayer` first, so this only stops an edit nothing checked.
 */
/**
 * The shape layers' side of a Move or free transform (docs/spec/image-editor.md, Layer model ›
 * Shape layers): `src/shape/layer.ts` sets it when it loads (here, so that module needs nothing of the editor's); it maps the active shape layer's
 * geometry from `box` onto `quad`, redraws it into the edit and puts the shape into its step.
 */
export const shapeMoves: {
  map?: (doc: PictureDoc, edit: TileEdit, box: Box4, quad: Quad, layer: Layer) => void
  /** the text layers' side (src/text/commit.ts): false when the step must rasterize the text */
  text?: (doc: PictureDoc, edit: TileEdit, box: Box4, quad: Quad, layer: Layer) => boolean
} = {}

export class LockedLayerError extends Error {}

/**
 * `edit`'s step also sets `layer.shape` to `after` (none when undefined) and drops a text
 * layer's source, both back on undo (docs/spec/image-editor.md, Layer model › Shape layers: a
 * pixel edit rasterizes, a move maps; Tools › Text stays editable: a text layer holds only its text).
 */
export function withShape(
  edit: TileEdit,
  layer: Layer,
  after?: ShapeSource,
  text?: Layer['text'],
): void {
  const finish = edit.finish.bind(edit)
  const set = (shape?: ShapeSource, text?: Layer['text']) => {
    if (shape) layer.shape = shape
    else delete layer.shape
    if (text) layer.text = text
    else delete layer.text
  }
  edit.finish = () => {
    const before = [layer.shape, layer.text] as const
    const step = finish()
    if (step) set(after, text)
    return (
      step && {
        ...step,
        undo: () => (step.undo(), set(...before)),
        redo: () => (step.redo(), set(after, text)),
      }
    )
  }
}

export class PictureDoc {
  layers: Layer[] = []
  private _active = 0
  get active() {
    return this._active
  }
  set active(value: number) {
    if (this.mayWrite()) this._active = value
  }
  /**
   * 0–255 a pixel, or null for no selection (everything). A mask is never changed in place:
   * a change sets a new one, so the history's steps can hold the old ones by reference.
   */
  private _selection: Uint8Array | null = null
  get selection() {
    return this._selection
  }
  set selection(value: Uint8Array | null) {
    if (this.mayWrite()) this._selection = value
  }
  /** the selection of the history's current state (the selection is part of each step) */
  recordedSelection: Uint8Array | null = null
  readonly history = new History(undefined, undefined, () => this.mayWrite())
  /** bumps on every change; the view redraws when it moves */
  version = 0
  private savedRevision = 0
  /** a Save has read the picture: starting it again is a change from that file (`restart`) */
  filed = false
  /** Headless documents have one caller. A mounted editor supplies its queue's ownership check. */
  inTurn?: () => boolean
  mayWrite(): boolean {
    if (!this.inTurn || this.inTurn()) return true
    const message = 'Image document mutation outside a queue turn'
    if (import.meta.env?.DEV) throw new Error(message)
    console.error(message)
    return false
  }
  onChange: () => void = () => {}
  /**
   * Applies what the editor has pending (a free transform, a crop) before another step
   * starts, so that step never lands under it (docs/spec/image-editor.md, Pending
   * operations). The editor sets it; it must not start a step that calls it again.
   */
  settle: () => void = () => {}

  /** the layer model, once `src/layers/` is loaded (see FullModel) */
  full: FullModel | null = null
  /**
   * What the tools change on the active layer: its pixels, or its mask (painted in greys).
   * `layer` follows it, so every tool works on the mask unchanged.
   */
  private _target: 'pixels' | 'mask' = 'pixels'
  get target() {
    return this._target
  }
  set target(value: 'pixels' | 'mask') {
    if (this.mayWrite()) this._target = value
  }
  /** the picture's Info, read from and saved into a PNG (formats/png-info.ts; agent/info.ts sets it) */
  info?: ImageInfo
  /**
   * the paper every brush stroke lands on (Brush options UI › Paper is the picture's), saved in
   * a PNG beside the Info and in a PSD's XMP, and read back on opening; changed by `setPaper`
   */
  paper: PaperId = 'smooth'

  /** lays the picture on `paper` as a history step, so Save writes it and a rejected batch takes it back */
  setPaper(paper: PaperId): void {
    const before = this.paper
    if (before === paper || !this.mayWrite()) return
    this.paper = paper
    this.record({
      label: 'brushSettings',
      bytes: 0,
      undo: () => (this.paper = before),
      redo: () => (this.paper = paper),
    })
  }
  /** Pixel art mode, the picture's own setting for the session (docs/spec/image-editor.md, Pixel art) */
  pixelArt = false
  /** set by a host on a picture opened from a file: its key (name and size, or address), for Pixel art */
  openedAs?: string
  /** the picture came from a file (`docFrom`), so newImage never replaces it */
  fromFile = false
  /** cropped, turned or given another canvas: a Save leaves out the people its file marks by place */
  moved = false

  /** the picture's size; every layer has it (`resize` changes it as one step) */
  width: number
  height: number

  constructor(width: number, height: number, first?: Pixels, name = 'Background') {
    this.width = width
    this.height = height
    this.layers = [makeLayer(first ?? blank(width, height), name)]
  }

  changed = (): void => {
    if (!this.mayWrite()) return
    this.version++
    this.onChange()
  }

  /** what the tools change: the active layer, or its mask when that is the target */
  get layer(): Layer {
    const layer = this.layers[this.active]!
    return this.target === 'mask' && layer.mask ? layer.mask : layer
  }
  private geometryVersion = 0
  get geometry() {
    return this.geometryVersion
  }

  /** Resolves the requested layer or mask while it still belongs to this canvas geometry. */
  captureTarget(layer = this.layer): () => Layer | undefined {
    const geometry = this.geometryVersion
    return () =>
      this.geometryVersion === geometry && this.layers.some((l) => l === layer || l.mask === layer)
        ? layer
        : undefined
  }

  captureSurface() {
    return {
      target: this.captureTarget(),
      selection: this.selection,
      stackLayer: this.layers[this.active]!,
    }
  }

  /**
   * The surface a command requested now acts on in its turn: as captured now, or when
   * `settles` (a pending crop or transform is applied first in that turn) its requested layer
   * and the selection in the document that leaves (image-editor.md, Busy).
   */
  requestSurface(settles: boolean): () => ReturnType<PictureDoc['captureSurface']> {
    const requested = this.layer
    const surface = this.captureSurface()
    return () =>
      settles
        ? {
            selection: this.selection,
            target: this.captureTarget(requested),
            stackLayer: surface.stackLayer,
          }
        : surface
  }

  /** whether the layer model's compositing is needed (see FullModel) */
  get advanced(): boolean {
    return isAdvanced(this.layers)
  }
  get dirty(): boolean {
    // a step that changes no saved bytes (the Pixel art mode) leaves the picture saved
    return this.history.savedRevision !== this.savedRevision
  }
  /** the picture's place in the history now, for `markSaved` once its bytes are written */
  savePoint(): SavePoint {
    return { revision: this.history.savedRevision }
  }
  /** saved at `point` (the place its picture was read at; now by default): a step after it stays a change */
  markSaved(point = this.savePoint()): void {
    if (!this.mayWrite()) return
    this.savedRevision = point.revision
    this.changed()
  }

  /**
   * The start card's Start drawing (docs/spec/image-editor.md, Start card): a picture with no
   * history yet starts again at another size, as one layer; the creation, not an undo step.
   * Inside an AI batch (`group`, the newImage op) it is a step, so a rejected batch rolls it
   * back and the batch's undo brings the earlier picture back.
   */
  restart(first: Pixels): void {
    if (!this.mayWrite()) return
    if (this.history.steps.length) throw new Error('only a picture without history starts again')
    const layers = [makeLayer(first, this.layers[0]?.name ?? 'Background')]
    const before = { width: this.width, height: this.height, layers: this.layers }
    const set = (to: typeof before, selection: Uint8Array | null) => {
      this.geometryVersion++
      Object.assign(this, to)
      this.active = 0
      this.target = 'pixels'
      this.selection = selection
    }
    const start = () => set({ width: first.width, height: first.height, layers }, null)
    if (this.grouped) {
      const selection = this.selection
      this.structural('newImage', start, () => set(before, selection), buffersOf(layers))
      return
    }
    start()
    if (this.filed) this.history.rebase()
    this.recordedSelection = null
    this.changed()
  }

  /** the steps `group` is collecting, while it runs */
  private grouped: Step[] | null = null
  /** a batch (`group`) is under way: its steps are not landed yet */
  get grouping(): boolean {
    return this.grouped !== null
  }

  /**
   * Records a step done already (a layer operation of `src/layers/`), with the selection
   * before it (the history's) and after it (the current one), which undo and redo bring back
   * (docs/spec/image-editor.md, The selection is part of the history). Returns the step as
   * recorded.
   */
  record(step: Step | null): Step | null {
    if (!this.mayWrite()) return null
    if (!step) return null
    if (this.grouped) {
      this.grouped.push(step)
      this.changed()
      return step
    }
    const recorded = this.withSelection(step, this.recordedSelection, this.selection)
    this.history.push(recorded)
    this.changed()
    return recorded
  }
  /**
   * `step` that also sets the selection back to `before` on undo and to `after` on redo; a
   * step that brings back a selection of its own (a crop, a turn of the image) keeps it
   */
  private withSelection(step: Step, before: Uint8Array | null, after: Uint8Array | null): Step {
    this.recordedSelection = after
    const set = (from: Uint8Array | null, to: Uint8Array | null) => {
      if (this.selection === from) this.selection = to
      this.recordedSelection = this.selection
    }
    return {
      label: step.label,
      layer: this.layer.name,
      ...(step.prefix ? { prefix: step.prefix } : {}),
      ...(step.noPixels ? { noPixels: true } : {}),
      ...weightOf(step),
      bytes: step.bytes + (after && after !== before ? after.byteLength : 0),
      selection: [before, after],
      undo: () => {
        step.undo()
        set(after, before)
      },
      redo: () => {
        step.redo()
        set(before, after)
      },
    }
  }
  /**
   * The selection's change since the last step, as a step of its own named `label` (a
   * selection tool or command); nothing when it did not change. With `join` still the last
   * step, the change joins it instead (a run of outline nudges), keeping its selection from
   * before. Returns the step the change is in.
   */
  selectionStep(label: Key, join?: Step | null): Step | null {
    if (!this.mayWrite()) return null
    const after = this.selection
    if (after === this.recordedSelection) return null
    const none = { label, bytes: 0, undo() {}, redo() {} }
    if (!join?.selection || this.grouped || this.history.last !== join) return this.record(none)
    const joined = this.withSelection(none, join.selection[0], after)
    this.history.replaceLast(joined)
    this.changed()
    return joined
  }
  undo(): void {
    if (!this.mayWrite()) return
    if (this.history.undo()) {
      this.active = Math.min(this.active, this.layers.length - 1)
      this.changed()
    }
  }
  redo(): void {
    if (!this.mayWrite()) return
    if (this.history.redo()) {
      this.active = Math.min(this.active, this.layers.length - 1)
      this.changed()
    }
  }

  /**
   * Every step `change` records, as one step named `label` (shown as "`prefix`: name"): an
   * AI batch (src/agent/). When `change` throws, its steps are undone, the selection and the
   * active layer come back, and the error is thrown on. The selection is not part of the step,
   * as for the editor's own selection tools.
   */
  async group(
    label: Key,
    change: () => void | Promise<void>,
    prefix?: string,
    commit = (write: () => void) => write(),
  ): Promise<Step | null> {
    if (!this.mayWrite()) return null
    if (this.grouped) throw new Error('one group at a time')
    this.settle()
    const steps: Step[] = (this.grouped = [])
    const before = { selection: this.selection, active: this.active, target: this.target }
    try {
      await change()
      this.grouped = null
      if (!steps.length) return null
      const step: Step = {
        label,
        ...(prefix ? { prefix } : {}),
        ...(steps.every((s) => s.noPixels) ? { noPixels: true } : {}),
        ...weightOf(...steps),
        undo: () => {
          for (const s of [...steps].reverse()) s.undo()
        },
        redo: () => {
          for (const s of steps) s.redo()
        },
      }
      commit(() => this.record(step))
      return step
    } catch (error) {
      for (const step of [...steps].reverse()) step.undo()
      Object.assign(this, before)
      this.active = Math.min(this.active, this.layers.length - 1)
      this.changed()
      throw error
    } finally {
      this.grouped = null
    }
  }

  /** says that an edit was refused because its layer is locked (the editor shows a notice) */
  onLocked: () => void = () => {}
  /**
   * Whether `layer` (a layer, a layer's mask, or a layer inside a locked group) is locked,
   * and if so says it once through `onLocked` (docs/spec/image-editor.md, Layer model › Lock):
   * every refusal of an edit asks here.
   */
  lockedLayer(layer: Layer | undefined = this.layer): boolean {
    if (!this.isLocked(layer)) return false
    this.onLocked()
    return true
  }
  /** `lockedLayer` without saying it: a menu row's disabled state (Auto adjustments) */
  isLocked(layer: Layer | undefined = this.layer): boolean {
    let at = layer && this.layers.find((l) => l === layer || l.mask === layer)
    while (at && !at.locked) {
      const parent = at.parent
      at = parent === undefined ? undefined : this.layers.find((l) => l.id === parent)
    }
    return !!at
  }

  /**
   * starts a pixel edit named `label` on a layer (the active one by default); its step drops
   * a shape layer's shape or a text layer's source (rasterizes it) unless `keep` (the shape's
   * and the text's own redraws, a move)
   */
  begin(label: Key, layer: Layer = this.layer, keep = false): TileEdit | null {
    if (!this.mayWrite()) return null
    if (this.lockedLayer(layer)) throw new LockedLayerError(`layer "${layer.name}" is locked`)
    this.settle()
    const edit = new TileEdit(() => layer.pixels, label, this.changed)
    if ((layer.shape || layer.text) && !keep) withShape(edit, layer)
    return edit
  }
  /** the edit as one undo step, named as `begin` named it */
  commit(edit: TileEdit): void {
    if (!this.mayWrite()) return
    this.record(edit.finish())
  }
  /**
   * the edit joined to `step` as one undo step, when `step` is still the last one and
   * nothing is undone (a run of arrow-key nudges); else a step of its own. Returns the step
   * the edit is now in.
   */
  commitInto(edit: TileEdit, step?: Step | null): Step | null {
    if (!this.mayWrite()) return null
    const next = edit.finish()
    if (!next) return null
    if (!step || this.grouped || this.history.last !== step) return this.record(next)
    const joined = this.withSelection(
      {
        label: step.label,
        ...weightOf(step, next),
        undo: () => {
          next.undo()
          step.undo()
        },
        redo: () => {
          step.redo()
          next.redo()
        },
      },
      step.selection?.[0] ?? null,
      this.selection,
    )
    this.history.replaceLast(joined)
    this.changed()
    return joined
  }
  /** one edit: `change` runs after the whole layer (or `box`) is saved for undo */
  edit(label: Key, change: (p: Pixels) => void, layer: Layer = this.layer, box?: number[]): void {
    if (this.lockedLayer(layer)) return
    const e = this.begin(label, layer)
    if (!e) return
    if (box) e.touch(box[0]!, box[1]!, box[2]!, box[3]!)
    else e.touchAll()
    change(layer.pixels)
    this.commit(e)
  }

  /** a structural change as one step: `apply` does it, `revert` undoes it */
  private structural(
    label: Key,
    apply: () => void,
    revert: () => void,
    holds: Step['holds'] = [],
  ): void {
    if (!this.mayWrite()) return
    this.settle()
    apply()
    this.record({
      label,
      bytes: 0,
      holds,
      undo: () => {
        revert()
        this.active = Math.min(this.active, this.layers.length - 1)
      },
      redo: apply,
    })
  }

  /** a new layer above the active one (or at `at`), in its group, one step named `label`;
   * one made above a frame of an animation is shared by all frames */
  addLayer(pixels: Pixels, name: string, label: Key = 'newLayer', at = this.active + 1): Layer {
    const layer = makeLayer(pixels, name)
    const parent = this.layers[at - 1]?.parent
    const group = this.layers.findIndex(({ id }) => id === parent)
    if (this.layers[group]?.anim && label !== 'duplicateLayer') at = group + 1
    else if (parent !== undefined) layer.parent = parent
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
      buffersOf([layer]),
    )
    return layer
  }
  duplicateLayer(i = this.active): Layer {
    if (this.full && this.advanced) return this.full.duplicateLayer(this, i)
    const from = this.layers[i]!
    const layer = this.addLayer(clone(from.pixels), from.name, 'duplicateLayer', i + 1)
    layer.opacity = from.opacity
    // a duplicate of a text layer is a text layer (Text stays editable); a GIF frame keeps its delay
    if (from.text) layer.text = from.text
    if (from.shape) layer.shape = from.shape
    if (from.delay !== undefined) layer.delay = from.delay
    layer.outside = from.outside
    if (from.psdKept) layer.psdKept = from.psdKept
    return layer
  }
  removeLayer(i = this.active): void {
    if (this.lockedLayer(this.layers[i])) return
    if (this.full && this.advanced) return this.full.removeLayer(this, i)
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
      buffersOf([layer]),
    )
  }
  moveLayer(from: number, to: number): void {
    if (to < 0 || to >= this.layers.length || from === to) return
    if (this.full && this.advanced) return this.full.moveLayer(this, from, to)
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
  setLayer(
    i: number,
    props: Partial<Pick<Layer, 'visible' | 'opacity' | 'name' | 'locked'>>,
  ): void {
    const layer = this.layers[i]!
    if (props.opacity !== undefined && this.lockedLayer(layer)) return
    const before = {
      visible: layer.visible,
      opacity: layer.opacity,
      name: layer.name,
      locked: layer.locked,
    }
    const label: Key =
      props.name !== undefined
        ? 'stepRename'
        : props.opacity !== undefined
          ? 'stepLayerOpacity'
          : props.locked !== undefined
            ? 'stepLayerLock'
            : 'stepLayerVisibility'
    this.structural(
      label,
      () => Object.assign(layer, props),
      () => Object.assign(layer, before),
    )
  }
  /** merges a layer into the one below it, keeping the look */
  mergeDown(i = this.active): void {
    if (i < 1 || this.lockedLayer(this.layers[i]) || this.lockedLayer(this.layers[i - 1])) return
    if (this.full && this.advanced) return this.full.mergeDown(this, i)
    const top = this.layers[i]!
    const below = this.layers[i - 1]!
    const e = this.begin('mergeDown', below)
    if (!e) return
    e.touchAll()
    if (top.outside) beyond.code!.mergeOutside(e, below, top)
    const step = (() => {
      if (top.visible) over(below.pixels, top.pixels, top.opacity)
      return e.finish()
    })()
    this.layers.splice(i, 1)
    this.active = i - 1
    // as in the layer model's mergeDown (layers/model.ts)
    const { psdKept } = below
    delete below.psdKept
    this.record({
      label: 'mergeDown',
      bytes: step?.bytes ?? 0,
      holds: [...(step?.holds ?? []), ...buffersOf([top])],
      undo: () => {
        step?.undo()
        if (psdKept) below.psdKept = psdKept
        this.layers.splice(i, 0, top)
        this.active = i
      },
      redo: () => {
        step?.redo()
        delete below.psdKept
        this.layers.splice(i, 1)
        this.active = i - 1
      },
    })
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
  resize(
    width: number,
    height: number,
    pixels:
      | readonly Pixels[]
      | ((p: Pixels, layer: Layer) => Pixels | { pixels: Pixels; outside?: Outside | undefined }),
    label: Key,
    selection?: Uint8Array | null,
    scaled = false,
  ): void {
    if (!this.mayWrite()) return
    this.settle()
    // every buffer of the picture's size: the pixel layers and the masks
    const layers = this.layers.flatMap((l) => [...(l.kind ? [] : [l]), ...(l.mask ? [l.mask] : [])])
    let next: { pixels: Pixels; outside?: Outside | undefined }[]
    if (typeof pixels === 'function')
      next = layers.map((l) => {
        const made = pixels(l.pixels, l)
        return 'data' in made ? { pixels: made } : made
      })
    else {
      if (pixels.length !== this.layers.length || this.layers.some((l) => l.mask))
        throw new Error('resize needs one picture of the new size for every layer')
      next = this.layers.flatMap((l, i) => (l.kind ? [] : [{ pixels: pixels[i]! }]))
    }
    if (next.some(({ pixels: p }) => p.width !== width || p.height !== height))
      throw new Error('resize needs one picture of the new size for every layer')
    if (selection && selection.length !== width * height)
      throw new Error('resize needs the selection at the new size')
    const before = {
      width: this.width,
      height: this.height,
      layers: layers.map(({ pixels, outside }) => ({ pixels, outside })),
      selection: this.selection,
      moved: this.moved,
    }
    // the shape layers are rasterized in the step (Layer model › Shape layers), and what a PSD
    // says of places is marked as no longer true (`Layer.psdKept`)
    const were = this.layers.map((l) => [l, l.shape, l.psdKept] as const)
    const set = (w: number, h: number, list: typeof next, mask: Uint8Array | null) => {
      this.geometryVersion++
      this.width = w
      this.height = h
      layers.forEach((layer, i) => {
        layer.pixels = list[i]!.pixels
        layer.outside = list[i]!.outside
      })
      this.selection = mask
      const back = list === before.layers
      this.moved = before.moved || !(back || scaled)
      for (const [l, shape, psdKept] of were) {
        l.shape = back ? shape : undefined
        l.psdKept = back ? psdKept : psdKept && { ...psdKept, moved: true }
      }
    }
    this.structural(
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

  /** the visible picture, flattened */
  flatten(): Pixels {
    if (this.full && this.advanced)
      return this.full.composite(this, [0, 0, this.width, this.height])
    return flatten(this.layers, this.width, this.height)
  }
  /**
   * What the canvas shows instead of the layers as they are: an animation shows the shared
   * layers and the current frame only (src/animation/frames.ts sets it). Display only.
   */
  view: ((layers: readonly Layer[]) => Layer[]) | null = null
  /** the picture inside `box` as the canvas shows it, as a picture the size of the box */
  flattenBox(box: Box4): Pixels {
    const layers = this.view ? this.view(this.layers) : this.layers
    if (this.full && this.advanced)
      return this.full.composite(
        layers === this.layers
          ? this
          : Object.assign(Object.create(this) as PictureDoc, { layers }),
        box,
        true,
      )
    return flattenBox(layers, this.width, box)
  }
}

/** a document from an opened file: its layers (PSD), or one named `background` */
export function docFrom(decoded: Decoded, background: string): PictureDoc {
  const { width, height } = decoded.pixels
  const doc = new PictureDoc(width, height, decoded.pixels, background)
  doc.fromFile = true
  if (decoded.info) doc.info = decoded.info
  if (decoded.paper) doc.paper = decoded.paper
  if (decoded.layers?.length) {
    // the file's group ids become this document's
    const ids = new Map<number, number>()
    doc.layers = decoded.layers.map((layer) => {
      const made = Object.assign(makeLayer(layer.pixels, layer.name || background), {
        visible: layer.visible,
        opacity: layer.opacity,
      })
      if (layer.id !== undefined) ids.set(layer.id, made.id)
      for (const key of [
        'blend',
        'kind',
        'parent',
        'folded',
        'adjustment',
        'delay',
        'anim',
        'style',
        'locked',
        'text',
        'shape',
        'outside',
        'key',
        'psdKept',
      ] as const)
        if (layer[key] !== undefined) Object.assign(made, { [key]: layer[key] })
      if (layer.mask) made.mask = { ...makeLayer(layer.mask.pixels, ''), ...layer.mask }
      return made
    })
    const active = decoded.layers.findIndex((layer) => layer.active)
    if (active >= 0) doc.active = active
    for (const layer of doc.layers) {
      if (layer.parent === undefined) continue
      const parent = ids.get(layer.parent)
      if (parent === undefined) delete layer.parent
      else layer.parent = parent
    }
  }
  return doc
}
