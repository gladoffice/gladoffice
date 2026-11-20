// SPDX-License-Identifier: Apache-2.0
// Opening the Living Photo panel on a picture (docs/spec/living-photo.md, 4.1): the entry
// points (the picture's toolbar, its context menu, the Animate panel's row) call this. Light
// and always bundled; the panel itself loads on first use.
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { editor } from '../../store/editorStore.svelte'
import { ui } from '../uiState.svelte'

export function openLivingPanel(id: string, on = FEATURE_LIVING): void {
  if (!on) return
  if (editor.selection.length !== 1 || editor.selection[0] !== id) editor.select([id])
  ui.living = id
  editor.activePanel = 'living'
}
