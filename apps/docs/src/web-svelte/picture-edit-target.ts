// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { imageSizeOf, replacedPictureAttrs } from '@gladoffice/docs-core/editor/image-actions'

export function capturePictureTarget(
  owner: Editor,
  options: { canEdit: () => boolean; currentEditor?: () => Editor },
) {
  const editor = getActiveSubEditor() ?? owner
  const initial = editor.state
  const selection = initial.selection
  const node =
    selection instanceof NodeSelection &&
    selection.node.type.name === 'docProtected' &&
    selection.node.attrs.blockType === 'image'
      ? selection.node
      : null
  const attrs = node?.attrs
  const dataUrl: string | null = typeof attrs?.imageDataUrl === 'string' ? attrs.imageDataUrl : null
  /** an SVG picture's SVG (docs-insert-ui.md, SVG pictures) */
  const svg: string | null = typeof attrs?.imageSvg === 'string' ? attrs.imageSvg : null
  let disposed = false
  let applying = false
  function canApply() {
    return (
      !disposed &&
      options.canEdit() &&
      (!options.currentEditor || options.currentEditor() === owner) &&
      !owner.isDestroyed &&
      owner.isEditable &&
      !editor.isDestroyed &&
      editor.isEditable &&
      (getActiveSubEditor() ?? owner) === editor &&
      node !== null &&
      editor.state.doc === initial.doc &&
      editor.state.selection.eq(selection)
    )
  }
  function update(changes: Record<string, unknown>): boolean {
    if (!canApply() || !attrs) return false
    if (Object.entries(changes).every(([key, value]) => Object.is(attrs[key], value))) return false
    const tr = closeHistory(editor.state.tr).setNodeMarkup(selection.from, undefined, {
      ...attrs,
      ...changes,
    })
    editor.view.dispatch(tr)
    disposed = true
    return true
  }
  return {
    editor,
    update(changes: Record<string, unknown>) {
      return !applying && update(changes)
    },
    dataUrl,
    svg,
    canApply,
    dispose() {
      disposed = true
    },
    async apply(replacement: string): Promise<boolean> {
      if (!canApply() || applying || !attrs) return false
      const match = /^data:(image\/(?:png|jpeg|gif));base64,(.*)$/s.exec(replacement)
      if (!match) return false
      applying = true
      try {
        const natural = await imageSizeOf(replacement)
        if (
          !canApply() ||
          !Number.isFinite(natural.width) ||
          !Number.isFinite(natural.height) ||
          natural.width <= 0 ||
          natural.height <= 0
        )
          return false
        return update(
          replacedPictureAttrs(
            attrs,
            { base64: match[2], mime: match[1] as 'image/png' | 'image/jpeg' | 'image/gif' },
            natural,
          ),
        )
      } catch {
        return false
      } finally {
        applying = false
      }
    },
  }
}
