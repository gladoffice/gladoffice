// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { sameBytes } from '@gladoffice/platform/same-bytes'

/** Coalesces snapshots and orders saves/discards after in-flight local writes. */
export class RecoveryQueue {
  private pending?: Promise<void>
  private paused = false
  private closed = false

  private readonly stop?: () => void

  /** `stop`: asks the editor to end the snapshot a pause would wait for */
  constructor(stop?: () => void) {
    this.stop = stop
  }

  /** a snapshot is being taken: `run` joins it */
  get running(): boolean {
    return !!this.pending
  }

  run(snapshot: () => Promise<void>): Promise<void> {
    if (this.closed || this.paused) return Promise.resolve()
    if (this.pending) return this.pending
    const task = snapshot()
    this.pending = task
    void task
      .finally(() => {
        if (this.pending === task) this.pending = undefined
      })
      .catch(() => {})
    return task
  }

  async pause(): Promise<void> {
    this.paused = true
    if (this.pending) this.stop?.()
    // Snapshot failures are reported by the caller. They must not stop an
    // explicit file save, which may be the only remaining way to preserve data.
    try {
      await this.pending
    } catch {
      /* The explicit operation can proceed. */
    }
  }

  resume(): void {
    if (!this.closed) this.paused = false
  }

  async discard(remove: () => Promise<void>): Promise<void> {
    await this.pause()
    try {
      // paused until the tab goes, or stays open after all (`close`, `resume`)
      await remove()
    } catch (error) {
      this.paused = false
      throw error
    }
  }

  close(): void {
    this.closed = true
    this.paused = true
  }
}

/** A save may succeed while a newer edit is still dirty. Never close that edit. */
export async function saveBeforeClose(
  save: () => Promise<boolean>,
  isDirty: () => boolean,
): Promise<boolean> {
  return (await save()) && !isDirty()
}

function sameContent(first: OfficeFile, second: OfficeFile): boolean {
  return (
    first.name === second.name &&
    first.mimeType === second.mimeType &&
    sameBytes(first.bytes, second.bytes)
  )
}

/** Filesystem clocks can be wrong or in the future; compare bytes, not dates. */
export function hasRecoveryChanges(
  original: OfficeFile | undefined,
  recovery: OfficeFile | undefined,
): boolean {
  return !!recovery && (!original || !sameContent(original, recovery))
}
