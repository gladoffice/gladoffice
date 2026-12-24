// SPDX-License-Identifier: Apache-2.0
import type { DocumentEdits } from '@gladoffice/platform/document-edits'
import { withoutGenerated } from '../site/standard'
import { designEdits } from '../store/edit-stamp'
import type { editor } from '../store/editorStore.svelte'

export interface CountedDesign {
  /** the design's changes as the editor's mount tells the shell (`designEdits`) */
  edits?: () => DocumentEdits
}

/** what the gate of the AI's edits asks of the design (docs/spec/agent-rpc.md, Places) */
export const designGate = (store: typeof editor, { edits }: CountedDesign) => ({
  edits: edits ?? designEdits(store, { onDirty() {} }),
  content: () => ({ ...withoutGenerated(store.doc), updatedAt: 0 }),
})
