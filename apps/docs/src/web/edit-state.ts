// SPDX-License-Identifier: Apache-2.0
import {
  getActiveSubEditor,
  hasOpenText,
  subscribeSubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'

type EditStateScope = Window & { gladofficeWeb?: Record<string, unknown> }

/**
 * Tell the editor runtime while a header, footer, text box or the text of a
 * caption, nested table, equation or chart is being edited in place. A recovery capture commits and closes that editor, so the runtime defers
 * it until the edit ends; the end of the edit asks the runtime to capture again.
 */
export function installEditState(scope: EditStateScope = window): () => void {
  const previous = scope.gladofficeWeb
  const isEditing = () => getActiveSubEditor() !== null || hasOpenText()
  const web = { ...previous, isEditing }
  scope.gladofficeWeb = web
  let editing = isEditing()
  const stop = subscribeSubEditorState(() => {
    const next = isEditing()
    if (editing && !next) scope.dispatchEvent(new Event('gladoffice-edit-finished'))
    editing = next
  })
  return () => {
    stop()
    if (scope.gladofficeWeb === web) scope.gladofficeWeb = previous
  }
}
