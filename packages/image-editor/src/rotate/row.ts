// SPDX-License-Identifier: Apache-2.0
// Image › Rotate by angle… (docs/spec/image-editor.md, Rotate and flip the image): the menu
// row, in the menu rows' chunk; its dialog and maths load when it is chosen.
import type { EditorState } from '../editor/state.svelte'
import { lateText } from '../late/strings.svelte'

/** a pending edit applied first, as for Rotate, then the dialog beside the canvas */
async function open(ed: EditorState) {
  const { default: dialog } = await import('./RotateAngle.svelte')
  ed.ctx.dialog(dialog, {})
}

/** the Image menu's row, right after Rotate 180° */
export const rotateAngleRow = (ed: EditorState) => ({
  id: 'rotate-angle',
  label: `${lateText(ed.code, 'rotateAngle')}…`,
  run: () => void ed.enqueue(() => open(ed), { finish: true }),
  disabled: ed.busy,
  mark: 'data-pe-rotate-angle',
})
