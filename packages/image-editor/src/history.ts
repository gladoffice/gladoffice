// SPDX-License-Identifier: Apache-2.0
// Undo and redo (docs/spec/image-editor.md, Document): pixel edits keep only the 64 × 64
// tiles they touched, before and after; layer changes are steps of their own. At most
// `maxSteps` steps and `maxBytes` of tiles are kept; the oldest go first.
import type { Key } from './i18n'
import type { Pixels } from './pixels'

export const TILE = 64

export interface Step {
  undo(): void
  redo(): void
  /** memory the step holds, in bytes */
  bytes: number
  /** its name, a dictionary key (the tool or command: Brush, Crop, Merge down…) */
  label: Key
  /** the layer it was made on (`PictureDoc.record` adds it) */
  layer?: string
  /** shown before the name, as "AI: Levels" (a step the AI made, `PictureDoc.group`) */
  prefix?: string
  /** changes no saved bytes (the Pixel art mode): it never makes the picture unsaved */
  noPixels?: boolean
  /** the selection before and after the step (`PictureDoc.record` adds it; undo and redo restore it) */
  selection?: readonly [before: Uint8Array | null, after: Uint8Array | null]
}

export class History {
  /** The state before the oldest retained step, without keeping evicted pixel tiles alive. */
  private nextRevision = 0
  baseRevision = 0
  private readonly revisions = new WeakMap<Step, number>()
  get revision(): number {
    return this.revisionOf(this.top)
  }
  revisionOf(step?: Step): number {
    return step ? this.revisions.get(step)! : this.baseRevision
  }
  private done: Step[] = []
  private undone: Step[] = []
  constructor(
    readonly maxSteps = 100,
    readonly maxBytes = 256 * 1024 * 1024,
    private readonly mayWrite = () => true,
  ) {}

  get canUndo(): boolean {
    return this.done.length > 0
  }
  get canRedo(): boolean {
    return this.undone.length > 0
  }
  get size(): number {
    return this.done.length
  }
  get bytes(): number {
    return this.done.reduce((sum, s) => sum + s.bytes, 0)
  }
  /** every step kept, oldest first: the done ones, then the undone ones */
  get steps(): readonly Step[] {
    return [...this.done, ...[...this.undone].reverse()]
  }
  /** how many of `steps` are done (0: the opening state) */
  get position(): number {
    return this.done.length
  }

  /** the last done step, while nothing is undone after it */
  get last(): Step | undefined {
    return this.undone.length ? undefined : this.done.at(-1)
  }
  /** the last done step, undone ones after it or not (undefined: the opening state) */
  get top(): Step | undefined {
    return this.done.at(-1)
  }
  /** the last done step that changes saved bytes (a `noPixels` step is passed over) */
  get savedTop(): Step | undefined {
    for (let i = this.done.length - 1; i >= 0; i--) if (!this.done[i]!.noPixels) return this.done[i]
    return undefined
  }
  /** the revision of the saved bytes now: `revision`, passing over `noPixels` steps (Pixel art) */
  get savedRevision(): number {
    return this.revisionOf(this.savedTop)
  }
  /** the opening state is another picture now: a new revision without a step */
  rebase(): void {
    if (this.mayWrite()) this.baseRevision = ++this.nextRevision
  }
  /** puts `step` in the place of the last done step */
  replaceLast(step: Step): void {
    if (!this.mayWrite()) return
    if (this.done.length) {
      this.revisions.set(step, ++this.nextRevision)
      this.done[this.done.length - 1] = step
      this.trim()
    }
  }

  push(step: Step): void {
    if (!this.mayWrite()) return
    this.revisions.set(step, ++this.nextRevision)
    this.done.push(step)
    this.undone = []
    this.trim()
  }
  private trim(): void {
    let bytes = this.bytes
    while (this.done.length > this.maxSteps || (bytes > this.maxBytes && this.done.length > 1)) {
      const evicted = this.done.shift()!
      bytes -= evicted.bytes
      this.baseRevision = this.revisions.get(evicted)!
    }
  }
  undo(): boolean {
    if (!this.mayWrite()) return false
    const step = this.done.pop()
    if (!step) return false
    step.undo()
    this.undone.push(step)
    return true
  }
  redo(): boolean {
    if (!this.mayWrite()) return false
    const step = this.undone.pop()
    if (!step) return false
    step.redo()
    this.done.push(step)
    return true
  }
  /** Withdraw this exact provisional step only while it is still the history tail. */
  cancelLast(step: Step | undefined): boolean {
    if (!step || this.last !== step || !this.mayWrite()) return false
    this.done.pop()
    step.undo()
    return true
  }
  clear(): void {
    if (!this.mayWrite()) return
    this.baseRevision = this.revision
    this.done = []
    this.undone = []
  }
}

function readTile(p: Pixels, tx: number, ty: number): Uint8ClampedArray {
  const x0 = tx * TILE
  const y0 = ty * TILE
  const w = Math.min(TILE, p.width - x0)
  const h = Math.min(TILE, p.height - y0)
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * p.width + x0) * 4
    out.set(p.data.subarray(from, from + w * 4), y * w * 4)
  }
  return out
}

function writeTile(p: Pixels, tx: number, ty: number, tile: Uint8ClampedArray): void {
  const x0 = tx * TILE
  const y0 = ty * TILE
  const w = Math.min(TILE, p.width - x0)
  const h = Math.min(TILE, p.height - y0)
  for (let y = 0; y < h; y++)
    p.data.set(tile.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + y) * p.width + x0) * 4)
}

/**
 * One pixel edit on one buffer: `touch` a box before changing it (its tiles are copied
 * once), then `finish` for the step, or null when nothing was touched.
 */
export class TileEdit {
  private before = new Map<number, Uint8ClampedArray>()
  constructor(
    private pixels: () => Pixels,
    /** the step's name (Step.label) */
    readonly label: Key,
    private onChange: () => void = () => {},
  ) {}

  touch(x0: number, y0: number, x1: number, y1: number): void {
    const p = this.pixels()
    const cols = Math.ceil(p.width / TILE)
    const tx0 = Math.max(0, Math.floor(x0 / TILE))
    const ty0 = Math.max(0, Math.floor(y0 / TILE))
    const tx1 = Math.min(cols - 1, Math.floor((x1 - 1) / TILE))
    const ty1 = Math.min(Math.ceil(p.height / TILE) - 1, Math.floor((y1 - 1) / TILE))
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = ty * cols + tx
        if (!this.before.has(key)) this.before.set(key, readTile(p, tx, ty))
      }
  }
  touchAll(): void {
    const p = this.pixels()
    this.touch(0, 0, p.width, p.height)
  }
  get tiles(): number {
    return this.before.size
  }
  /** the pixel at (x, y) as it was before the edit (it must have been touched) */
  original(x: number, y: number, out: Uint8ClampedArray | number[]): void {
    const p = this.pixels()
    const cols = Math.ceil(p.width / TILE)
    const tx = Math.floor(x / TILE)
    const ty = Math.floor(y / TILE)
    const tile = this.before.get(ty * cols + tx)
    if (!tile) {
      const i = (y * p.width + x) * 4
      for (let c = 0; c < 4; c++) out[c] = p.data[i + c]!
      return
    }
    const w = Math.min(TILE, p.width - tx * TILE)
    const i = ((y - ty * TILE) * w + (x - tx * TILE)) * 4
    for (let c = 0; c < 4; c++) out[c] = tile[i + c]!
  }
  /** row `y` from `x0` to `x1` (exclusive) as it was before the edit, into `out` from 0, a tile's run at a time (the wet brushes read whole rows) */
  originalRow(x0: number, x1: number, y: number, out: Uint8ClampedArray): void {
    const p = this.pixels()
    const cols = Math.ceil(p.width / TILE)
    const ty = Math.floor(y / TILE)
    for (let x = x0; x < x1;) {
      const tx = Math.floor(x / TILE)
      const end = Math.min(x1, (tx + 1) * TILE)
      const tile = this.before.get(ty * cols + tx)
      if (tile) {
        const w = Math.min(TILE, p.width - tx * TILE)
        const from = ((y - ty * TILE) * w + (x - tx * TILE)) * 4
        out.set(tile.subarray(from, from + (end - x) * 4), (x - x0) * 4)
      } else out.set(p.data.subarray((y * p.width + x) * 4, (y * p.width + end) * 4), (x - x0) * 4)
      x = end
    }
  }

  finish(): Step | null {
    if (!this.before.size) return null
    const p = this.pixels()
    const cols = Math.ceil(p.width / TILE)
    const tiles = [...this.before].map(([key, before]) => {
      const tx = key % cols
      const ty = Math.floor(key / cols)
      return { tx, ty, before, after: readTile(p, tx, ty) }
    })
    const get = this.pixels
    const changed = this.onChange
    return {
      label: this.label,
      bytes: tiles.reduce((sum, t) => sum + t.before.byteLength * 2, 0),
      undo() {
        for (const t of tiles) writeTile(get(), t.tx, t.ty, t.before)
        changed()
      },
      redo() {
        for (const t of tiles) writeTile(get(), t.tx, t.ty, t.after)
        changed()
      },
    }
  }
}
