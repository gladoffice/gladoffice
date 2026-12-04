// SPDX-License-Identifier: Apache-2.0
/**
 * The one write gate of library inserts (docs/spec/libraries.md, 3, Late completions): the
 * editor prepares the item (slow work, nothing changed) and answers its synchronous step;
 * the step runs only if the shell's file lock says writable at that moment, with no await
 * between the check and the change. In-page editors deliver through `deliverLibraryItem`;
 * an editor frame prepares with `prepareLibraryStep`, asks the shell, and runs the step
 * with `runLibraryStep` in the handler of the shell's answer (the shell decides on its own
 * lock, and its port delivers that answer before any later read-only message).
 */
import type { EditorHandle, LibraryApply, LibraryInsertItem } from './types'

/** The editor's step for `item`, or null when it answers none (refused). */
export async function prepareLibraryStep(
  handle: Pick<EditorHandle, 'insertLibraryItem'>,
  item: LibraryInsertItem,
): Promise<LibraryApply | null> {
  if (!handle.insertLibraryItem) return null
  try {
    const step = await handle.insertLibraryItem(item)
    return typeof step === 'function' ? step : null
  } catch {
    return null
  }
}

/** Run `step`; true when it answered true. A step not run is cancelled (its `cancel`). */
export function runLibraryStep(step: LibraryApply, run: boolean): boolean {
  let taken = false
  if (run)
    try {
      taken = step() === true
    } catch {
      taken = false
    }
  if (!taken) step.cancel?.()
  return taken
}

/**
 * Hand `item` to `handle`; true when it went in. `writable` is the shell's file lock as the
 * caller knows it now (not edited in another window, not read-only, not closing). False
 * (refused, the shell opens the item as a new file) when the tab is not writable before or
 * after the preparation, the editor answers no step, or the step does not answer true.
 */
export async function deliverLibraryItem(
  handle: Pick<EditorHandle, 'insertLibraryItem'>,
  item: LibraryInsertItem,
  writable: () => boolean,
): Promise<boolean> {
  if (!writable()) return false
  const step = await prepareLibraryStep(handle, item)
  return !!step && runLibraryStep(step, writable())
}
