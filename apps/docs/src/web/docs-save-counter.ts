// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { createSaveCounter } from '@gladoffice/platform/save-counter'

/**
 * Docs' change counter for the shell (docs/spec/agent-rpc.md, One save contract). Every
 * change comes from the editor's one change path (`DocsHost.onChange`: a body, header or
 * comment transaction, an undo too, or a setting outside the body) and counts one more,
 * a change back to the saved file too. `live`: the editor is open and done loading.
 */
export function createDocsSaveCounter(
  context: Pick<EditorContext, 'onDirty'>,
  live: () => boolean,
) {
  const counter = createSaveCounter((revision) => context.onDirty(true, revision))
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
        if (counter.revision === 0) context.onDirty(true, 0)
      } else if (counter.revision === 0 || !counter.dirty) context.onDirty(false)
    },
    /** the counter and the document read together, at once (snapshot first) */
    capture: counter.capture,
    /** the shell wrote the capture stamped `revision`; `adopt` takes the file */
    saved<T>(file: OfficeFile, revision: number | undefined, adopt: (file: OfficeFile) => T): T {
      counter.saved(file, revision)
      return adopt(file)
    },
  }
}
