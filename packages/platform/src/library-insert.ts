// SPDX-License-Identifier: Apache-2.0
/**
 * The one write gate of library inserts (docs/spec/libraries.md, 3, Late completions): the
 * editor prepares the item (slow work, nothing changed) and answers its synchronous step;
 * the step runs only if the tab is still writable at that moment, with no await between the
 * check and the change. The editor frame and the in-page editors both deliver through here.
 */
import type { EditorHandle, LibraryInsertItem } from './types'

/**
 * Hand `item` to `handle`; true when it went in. `writable` is the shell's file lock as the
 * caller knows it now (not edited in another window, not read-only). False (refused, the
 * shell opens the item as a new file) when the tab is not writable before or after the
 * preparation, the editor answers no step, or the step does not answer true.
 */
export async function deliverLibraryItem(
  handle: Pick<EditorHandle, 'insertLibraryItem'>,
  item: LibraryInsertItem,
  writable: () => boolean,
): Promise<boolean> {
  if (!writable() || !handle.insertLibraryItem) return false
  let step: unknown
  try {
    step = await handle.insertLibraryItem(item)
  } catch {
    return false
  }
  if (typeof step !== 'function' || !writable()) return false
  try {
    return (step as () => unknown)() === true
  } catch {
    return false
  }
}
