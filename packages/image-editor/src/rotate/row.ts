// SPDX-License-Identifier: Apache-2.0
// Image › Rotate by angle… (docs/spec/image-editor.md, Rotate and flip the image): the menu
// row, in the menu rows' chunk; its dialog and maths load when it is chosen.
import { finishPending } from '../editor/commands'
import type { EditorState } from '../editor/state.svelte'
import { commitText } from '../editor/text.svelte'
import { lateText } from '../late/strings.svelte'

/** a pending edit applied first, as for Rotate, then the dialog beside the canvas */
async function open(ed: EditorState) {
  if (ed.text) await commitText(ed)
  finishPending(ed)
  const { default: dialog } = await import('./RotateAngle.svelte')
  ed.ctx.dialog(dialog, {})
}

/** the Image menu's row, right after Rotate 180° */
export const rotateAngleRow = (ed: EditorState) => ({
  id: 'rotate-angle',
  label: `${lateText(ed.code, 'rotateAngle')}…`,
  run: () => void open(ed),
  disabled: ed.busy,
  mark: 'data-pe-rotate-angle',
})
