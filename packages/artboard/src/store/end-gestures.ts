// SPDX-License-Identifier: Apache-2.0
// One function for every template insertion, the editor's and the agent's alike
// (docs/spec/template-semantics.md, One template page).
import type { editor } from './editorStore.svelte'

/**
 * Ends a text edit, a crop and Edit Points left open, so the edit that follows is its own
 * undo step: an open gesture holds the history checkpoints back and would swallow it.
 */
export function endGestures(
  store: Pick<typeof editor, 'stopTextEdit' | 'stopCrop' | 'stopEditPoints'>,
): void {
  store.stopTextEdit()
  store.stopCrop()
  store.stopEditPoints()
}
