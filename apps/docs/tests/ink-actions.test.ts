// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import type { InkAnnotation } from '@gladoffice/docs-core/editor/ink'
import { addInk, clearInks, removeInks, type ReviewContext } from '../src/renderer/review-actions'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})
const annotation: InkAnnotation = {
  id: 'stroke',
  anchorIndex: 0,
  stroke: { tool: 'pen', color: '123456', width: 2, points: [{ x: 1, y: 2 }] },
}
function setup() {
  const editor = new Editor({
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  editors.push(editor)
  let annotations = [annotation]
  const setAnnotations = vi.fn(
    (update: InkAnnotation[] | ((value: InkAnnotation[]) => InkAnnotation[])) => {
      annotations = typeof update === 'function' ? update(annotations) : update
    },
  )
  const ctx = {
    editor,
    doc: {},
    dirtyRef: { current: false },
    setInkAnnotations: setAnnotations,
    setInksDirty: vi.fn(),
    setStatus: vi.fn(),
  } as unknown as ReviewContext
  return { editor, ctx, setAnnotations, annotations: () => annotations }
}

it.each(['read-only', 'destroyed', 'no document'] as const)(
  'Docs ink actions preserve read-only and destroyed documents: %s',
  (state) => {
    const ui = setup()
    if (state === 'read-only') ui.editor.setEditable(false)
    else if (state === 'destroyed') ui.editor.destroy()
    else ui.ctx.doc = null
    addInk(ui.ctx, annotation)
    removeInks(ui.ctx, ['stroke'])
    clearInks(ui.ctx)
    expect(ui.setAnnotations).not.toHaveBeenCalled()
    expect(ui.ctx.setInksDirty).not.toHaveBeenCalled()
    expect(ui.ctx.dirtyRef.current).toBe(false)
    expect(ui.annotations()).toEqual([annotation])
  },
)

it('Docs ink actions add, remove and clear writable document annotations', () => {
  const ui = setup()
  addInk(ui.ctx, { ...annotation, id: 'second' })
  expect(ui.annotations().map((item) => item.id)).toEqual(['stroke', 'second'])
  removeInks(ui.ctx, ['stroke'])
  expect(ui.annotations().map((item) => item.id)).toEqual(['second'])
  clearInks(ui.ctx)
  expect(ui.annotations()).toEqual([])
  expect(ui.ctx.setInksDirty).toHaveBeenCalledTimes(3)
  expect(ui.ctx.dirtyRef.current).toBe(true)
})
