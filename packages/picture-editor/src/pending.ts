// SPDX-License-Identifier: Apache-2.0
// Pending operations (docs/spec/picture-editor.md, Pending operations): a free transform, a
// changed crop frame, a warp or an outline shows its result before it is applied. Ctrl/⌘+Z
// steps back its adjustments first and cancels it when none is left; it never undoes a step
// before it.

/** what a tool has pending (`ToolHandler.pending`) */
export interface Pending {
  /** steps back the latest adjustment; with none left, cancels the operation */
  undo(): void
  /** redoes the adjustment stepped back last */
  redo(): void
  /** an adjustment to redo */
  readonly canRedo: boolean
}

/**
 * The adjustments of a pending operation, as the states after each one: `current` is the
 * latest, or `start` before the first. At most `limit` are kept; an older one becomes the
 * start (it can no longer be stepped back, only cancelled with the whole operation).
 */
export class Adjustments<T> {
  private done: T[] = []
  private undone: T[] = []
  constructor(
    private start: T,
    private readonly limit = Infinity,
  ) {}

  get current(): T {
    return this.done.length ? this.done[this.done.length - 1]! : this.start
  }
  get canRedo(): boolean {
    return this.undone.length > 0
  }
  /** a new state; `join` puts it in the place of the latest adjustment (a run of nudges) */
  push(state: T, join = false): void {
    if (join && this.done.length) this.done[this.done.length - 1] = state
    else this.done.push(state)
    this.undone = []
    if (this.done.length > this.limit) this.start = this.done.shift()!
  }
  /** steps back one adjustment: false when none is left (the operation is to be cancelled) */
  undo(): boolean {
    const state = this.done.pop()
    if (state === undefined) return false
    this.undone.push(state)
    return true
  }
  /** redoes one adjustment: false when none is stepped back */
  redo(): boolean {
    const state = this.undone.pop()
    if (state === undefined) return false
    this.done.push(state)
    return true
  }
}
