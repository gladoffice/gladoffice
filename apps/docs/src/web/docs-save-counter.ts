// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { createSaveCounter } from '@gladoffice/platform/save-counter'
import type { DocumentController } from '../renderer/document-controller.svelte'

/**
 * Docs' change counter for the shell (docs/spec/agent-rpc.md, One save contract): an unsaved
 * report, and every edit of the body while the document is unsaved, counts one more. The
 * document's own save receipts still decide its baseline. `live`: the editor is open and
 * done loading.
 */
export function createDocsSaveCounter(
  context: Pick<EditorContext, 'onDirty'>,
  live: () => boolean,
) {
  const counter = createSaveCounter((revision) => context.onDirty(true, revision))
  return {
    counter,
    report(dirty: boolean): void {
      if (dirty) counter.changed()
      else context.onDirty(false)
    },
    /** a capture stamped with the counter as it starts: a change counted later may be in it */
    async capture<T extends OfficeFile>(take: () => Promise<T>): Promise<T & { revision: number }> {
      const { revision } = counter
      return { ...(await take()), revision }
    },
    /** the shell wrote the capture stamped `revision`; `adopt` takes the file */
    saved<T>(file: OfficeFile, revision: number | undefined, adopt: (file: OfficeFile) => T): T {
      counter.saved(file, revision)
      return adopt(file)
    },
    /** counts the body's edits; returns the cleanup */
    watch(controller: DocumentController): () => void {
      const edited = () => {
        if (live() && controller.hasUnsavedChanges) counter.changed()
      }
      controller.editor.on('update', edited)
      return () => void controller.editor.off('update', edited)
    },
  }
}
