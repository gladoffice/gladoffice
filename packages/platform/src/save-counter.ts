// SPDX-License-Identifier: Apache-2.0

/**
 * An editor's change counter (docs/spec/agent-rpc.md, One save contract): it grows by one on
 * every document change, an undo and a change made while the document is already unsaved
 * included, and the shell hears it with the change. A Save clears the tab's unsaved state
 * only while the counter is still the one the editor had reported when the Save asked for
 * its capture. The counter never decides which bytes a Save writes.
 */
export interface SaveCounter {
  /** the counter now */
  readonly revision: number
  /** a document change, called from the editor's one document-change path */
  changed(): void
}

/** `report` hears every change's counter (`EditorContext.onDirty(true, revision)`) */
export function createSaveCounter(report: (revision: number) => void): SaveCounter {
  let revision = 0
  return {
    get revision() {
      return revision
    },
    changed() {
      revision += 1
      report(revision)
    },
  }
}
