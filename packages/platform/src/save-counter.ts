// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from './types'

/**
 * One save contract for every editor (docs/spec/agent-rpc.md, One save contract): a
 * counter that grows by one on every document change and is reported with it; a capture
 * for a Save carries the counter it was taken at, and the shell's `saved` gives it back.
 * The editor is saved only while its counter is still there.
 */
export interface SaveCounter {
  /** the counter now */
  readonly revision: number
  /** a change no save holds */
  readonly dirty: boolean
  /**
   * A document change: the counter moves on, and the shell hears it. Called from the
   * editor's one document-change path (its store, transaction or history), never from a
   * guess at whether the document differs.
   */
  changed(): void
  /**
   * A capture: `snapshot()` and the counter are read together, at once, before anything is
   * awaited; `encode` works from that snapshot only, so a change made while it runs is never
   * in the bytes under the counter of the capture (snapshot first). `snapshot` first commits
   * input still pending (a field being typed in), counted like any change, and copies the
   * committed document only, never a preview; the counter is read after it.
   */
  capture<S, T extends OfficeFile>(
    snapshot: () => S,
    encode: (state: S) => T | Promise<T>,
  ): Promise<T & { revision: number }>
  /**
   * The shell wrote the capture stamped `revision` as `file`: true, and saved, only if the
   * counter is still there; otherwise the document stays unsaved and the shell hears the
   * counter again.
   */
  saved(file: OfficeFile, revision: number | undefined): boolean
  /**
   * the saved file, while the counter is where that save captured it, or, with `position`,
   * while the document is back at the place in its history that save held (an undo)
   */
  unchanged(): OfficeFile | undefined
}

/**
 * `report` hears every change's counter (`EditorContext.onDirty(true, revision)`). `file`:
 * the opened file, saved unless `unsaved` (a converted file, a copy that exists nowhere).
 * `position`: the document's place in its history, compared item by item (the same items
 * after an undo back to it), so a Save there gives the saved bytes back unchanged.
 */
export function createSaveCounter(
  report: (revision: number) => void,
  options: { file?: OfficeFile; unsaved?: boolean; position?: () => readonly unknown[] } = {},
): SaveCounter {
  const { position } = options
  let revision = 0
  let saved = options.file && !options.unsaved ? options.file : undefined
  let savedAt = saved ? 0 : -1
  let savedPlace = saved ? position?.() : undefined
  const atSavedPlace = () => {
    const now = position?.()
    return !!now && !!savedPlace && now.length === savedPlace.length
      ? now.every((item, i) => item === savedPlace![i])
      : false
  }
  return {
    get revision() {
      return revision
    },
    get dirty() {
      return revision !== savedAt
    },
    changed() {
      revision += 1
      report(revision)
    },
    async capture(snapshot, encode) {
      // read together, before the first await; the counter after the snapshot, which may
      // commit pending input
      const state = snapshot()
      const at = revision
      return { ...(await encode(state)), revision: at }
    },
    saved(file, at) {
      if (at !== revision) {
        report(revision)
        return false
      }
      savedAt = revision
      saved = file
      // nothing changed since the capture: the place now is the one it holds
      savedPlace = position?.()
      return true
    },
    unchanged() {
      return savedAt === revision || atSavedPlace() ? saved : undefined
    },
  }
}
