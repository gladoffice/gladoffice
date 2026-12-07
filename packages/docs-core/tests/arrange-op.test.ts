// SPDX-License-Identifier: Apache-2.0
// arrangeObject (docs/spec/docs-shared-agent.md, Editor commands as tools): the Arrange
// commands on pictures and text boxes addressed by block, the ribbon's own ranks.
import { beforeAll, expect, it } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import type { TextboxDisplay } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { pictureNode, textBoxNode } from '../src/ai/floating-ops'

beforeAll(() => loadMoreOps())

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='

function built<T extends { node: JSONContent } | { error: string }>(result: T): JSONContent {
  if ('error' in result) throw new Error(result.error)
  return result.node
}

/** blocks: 0 text, 1 an inline picture, 2 a floating text box */
function editorWithObjects(): Editor {
  const picture = built(
    pictureNode({ base64: PNG, mime: 'image/png', naturalWidth: 2, naturalHeight: 2 }),
  )
  const box = built(textBoxNode({ text: 'Callout', width: 120, height: 60, x: 0, y: 0 }))
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }, picture, box] },
  })
}
const rankOf = (editor: Editor, index: number) => {
  const attrs = editor.state.doc.child(index).attrs
  const boxes = attrs.textboxes as TextboxDisplay[] | null
  return Number((boxes?.length ? boxes[0]!.z : attrs.imageZOrder) ?? 0)
}

it('arrangeObject brings a picture to the front and sends a text box to the back', () => {
  const editor = editorWithObjects()
  const done = executeOps(editor, [
    { op: 'arrangeObject', target: { blockIndexes: [1] }, order: 'front' },
    { op: 'arrangeObject', target: { blockIndexes: [1] }, order: 'front' },
    { op: 'arrangeObject', target: { blockIndexes: [2] }, order: 'back' },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  expect(editor.state.doc.child(1).attrs.imageWrap).toBe('front')
  // a gap of several ranks: Bring Forward still passes the object above
  expect(rankOf(editor, 1) - rankOf(editor, 2)).toBeGreaterThan(1)
  expect(
    executeOps(editor, [{ op: 'arrangeObject', target: { blockIndexes: [2] }, order: 'forward' }])
      .ok,
  ).toBe(true)
  expect(rankOf(editor, 2)).toBeGreaterThan(rankOf(editor, 1))
  expect(
    executeOps(editor, [{ op: 'arrangeObject', target: { blockIndexes: [2] }, order: 'backward' }])
      .ok,
  ).toBe(true)
  expect(rankOf(editor, 2)).toBeLessThan(rankOf(editor, 1))
  editor.destroy()
})

it('arrangeObject refuses a target without pictures or text boxes and an unknown order', () => {
  const editor = editorWithObjects()
  for (const op of [
    { op: 'arrangeObject', target: { blockIndexes: [0] }, order: 'front' },
    { op: 'arrangeObject', target: { blockIndexes: [1] }, order: 'top' },
  ])
    expect(executeOps(editor, [op]).ok, JSON.stringify(op)).toBe(false)
  editor.destroy()
})
