// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { insertHfInstrField } from '@gladoffice/docs-core/editor/hf-editor'

/** Route general field insertion through the live, permitted editing target. */
export function insertInlineField(
  owner: Editor | null,
  instruction: string,
  result: string,
  canEdit: () => boolean,
): boolean {
  if (!canEdit() || !owner || owner.isDestroyed || !owner.isEditable) return false
  const target = getActiveSubEditor() ?? owner
  if (target.isDestroyed || !target.isEditable || !target.schema.marks.instrField) return false
  const before = target.state.doc
  insertHfInstrField(target, instruction, result)
  return !target.state.doc.eq(before)
}
