// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { requestPersistentStorage } from '@gladoffice/platform/mobile'

/** Coalesces snapshots and orders saves/discards after in-flight local writes. */
export class RecoveryQueue {
  private pending?: Promise<void>
  private paused = false
  private closed = false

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
      await remove()
      this.closed = true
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
    first.bytes.byteLength === second.bytes.byteLength &&
    first.bytes.every((byte, index) => byte === second.bytes[index])
  )
}

/** Filesystem clocks can be wrong or in the future; compare bytes, not dates. */
export function hasRecoveryChanges(
  original: OfficeFile | undefined,
  recovery: OfficeFile | undefined,
): boolean {
  return !!recovery && (!original || !sameContent(original, recovery))
}

type PersistentStorage = Pick<StorageManager, 'persisted' | 'persist'>

/**
 * Ask the browser, once, to keep recovery copies and recent files when space runs
 * low. Called after the first recovery copy, so a visitor who edits nothing is
 * never asked (Firefox shows a prompt). Not while something is full screen: Firefox
 * leaves full screen for any permission request, which would end a slide show; a
 * later copy asks instead.
 */
export function persistentStorageRequest(
  storage: PersistentStorage | undefined,
  fullScreen: () => boolean = () => !!globalThis.document?.fullscreenElement,
) {
  let asked = false
  return async (): Promise<void> => {
    if (asked || !storage?.persist || fullScreen()) return
    asked = true
    // Best effort: a refusal leaves storage "best-effort" as before.
    await requestPersistentStorage(storage)
  }
}
