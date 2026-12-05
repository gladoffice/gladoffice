// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { createSaveCounter } from '@gladoffice/platform/save-counter'
import { flushSync } from 'svelte'

/** the event every editable island (table cells, headers, text boxes) commits on */
const COMMIT_INPUT = 'ai-docs-commit-tables'

/**
 * Docs' change counter for the shell (docs/spec/agent-rpc.md, One save contract). Every
 * change comes from the editor's one change path (`DocsHost.onChange`: a body, header or
 * comment transaction, an undo too, or a setting outside the body) and counts one more,
 * a change back to the saved file too. `live`: the editor is open and done loading.
 */
export function createDocsSaveCounter(
  context: Pick<EditorContext, 'onDirty'>,
  live: () => boolean,
  /** the document is unsaved or not, as the shell hears it (Quick Access's Save) */
  onUnsaved: (unsaved: boolean) => void = () => {},
) {
  const counter = createSaveCounter((revision) => {
    context.onDirty(true, revision)
    onUnsaved(true)
  })
  return {
    counter,
    /** a change of the document */
    changed(): void {
      if (live()) counter.changed()
    },
    /**
     * The document against its file: unsaved heard only while nothing has changed since it
     * opened, saved only then or while a save holds the latest change (never an undo back
     * to the saved file)
     */
    report(dirty: boolean): void {
      if (dirty) {
        if (counter.revision !== 0) return
        context.onDirty(true, 0)
        onUnsaved(true)
      } else if (counter.revision === 0 || !counter.dirty) {
        context.onDirty(false)
        onUnsaved(false)
      }
    },
    /**
     * The counter and the document read together, at once (snapshot first), after a table
     * cell, header or text box still being typed in is committed: a change counted first.
     * `snapshot` hears whether that commit changed the document.
     */
    capture<S, T extends OfficeFile>(
      snapshot: (committed: boolean) => S,
      encode: (state: S) => T | Promise<T>,
    ) {
      return counter.capture(() => {
        const before = counter.revision
        flushSync(() => window.dispatchEvent(new Event(COMMIT_INPUT)))
        return snapshot(counter.revision !== before)
      }, encode)
    },
    /** the shell wrote the capture stamped `revision`; `adopt` takes the file */
    saved<T>(file: OfficeFile, revision: number | undefined, adopt: (file: OfficeFile) => T): T {
      if (counter.saved(file, revision)) onUnsaved(false)
      return adopt(file)
    },
  }
}
