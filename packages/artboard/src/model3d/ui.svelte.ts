// SPDX-License-Identifier: Apache-2.0
// Which 3D model the user turns (docs/spec/scene3d-embed.md, On the canvas): one at a time.
import { editor } from '../store/editorStore.svelte'

export const model3dUi = $state({ orbiting: null as string | null })

/** orbit mode on the 3D model `id`: it is selected and its live view replaces the poster */
export function startOrbit(id: string) {
  if (editor.croppingId) editor.stopCrop()
  if (editor.editingTextId) editor.stopTextEdit()
  editor.select([id])
  model3dUi.orbiting = id
}

/** orbit mode ends; the live view commits its camera as it goes */
export function stopOrbit() {
  model3dUi.orbiting = null
}
