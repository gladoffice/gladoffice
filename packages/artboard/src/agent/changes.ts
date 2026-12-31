// SPDX-License-Identifier: Apache-2.0
import type { DocumentEdits } from '@gladoffice/platform/document-edits'
import AgentVeil from '../components/canvas/AgentVeil.svelte'
import { withoutGenerated } from '../site/standard'
import { designEdits } from '../store/edit-stamp'
import type { editor } from '../store/editorStore.svelte'
import { batchVeil } from './batch-veil.svelte'

export interface CountedDesign {
  /** the design's changes as the editor's mount tells the shell (`designEdits`) */
  edits?: () => DocumentEdits
}

/** a batch shorter than this shows no veil: it would only flicker */
const VEIL_AFTER_MS = 500

async function veiled<T>(work: () => Promise<T>, stop: () => void): Promise<T> {
  const hide = () => (batchVeil.shown = null)
  const timer = setTimeout(() => {
    batchVeil.shown = {
      view: AgentVeil,
      stop: () => {
        hide()
        stop()
      },
    }
  }, VEIL_AFTER_MS)
  try {
    return await work()
  } finally {
    clearTimeout(timer)
    hide()
  }
}

/** what the gate of the AI's edits asks of the design (docs/spec/agent-rpc.md, Places), and its veil */
export const designGate = (store: typeof editor, { edits }: CountedDesign) => ({
  edits: edits ?? designEdits(store, { onDirty() {} }),
  content: () => ({ ...withoutGenerated(store.doc), updatedAt: 0 }),
  batch: veiled,
})
