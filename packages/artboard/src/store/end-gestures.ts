// SPDX-License-Identifier: Apache-2.0
// One function for every template insertion, the editor's and the agent's alike
// (docs/spec/template-semantics.md, One template page).
import type { editor } from './editorStore.svelte'

/**
 * Ends the open session (a text edit, a crop, Edit Points, the notes) as its own undo step
 * (docs/spec/editors/design.md, Steps and sessions).
 */
export function endGestures(
  store: Pick<typeof editor, 'stopTextEdit' | 'stopCrop' | 'stopEditPoints' | 'stopNotes'>,
): void {
  store.stopTextEdit()
  store.stopCrop()
  store.stopEditPoints()
  store.stopNotes()
}
