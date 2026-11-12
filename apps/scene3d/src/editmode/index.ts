// SPDX-License-Identifier: Apache-2.0
/**
 * Edit mode (docs/spec/scene3d.md, Phase 2: modelling): the controller imports this module
 * the first time edit mode is entered, so neither it nor `./mesh` is in the editor's first
 * open.
 */
import type { SceneController } from '../controller.svelte'
import EditMode from './EditMode.svelte'
import { EditSession } from './session.svelte'

export { EditMode, EditSession }

const MESH_KINDS = ['primitive', 'recipe', 'model']

/** edit mode on the one selected mesh node, after the notice for a primitive or a recipe */
export async function enterEditMode(c: SceneController): Promise<void> {
  const id = c.selection.length === 1 ? c.selection[0]! : null
  if (!id || !MESH_KINDS.includes(c.find(id)?.kind ?? '')) {
    c.message = c.t('editNotMesh')
    return
  }
  const session = new EditSession(c, id)
  c.editModeUi = EditMode
  c.editMode = session
  await session.open()
}
