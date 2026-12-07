// SPDX-License-Identifier: Apache-2.0
// deleteBookmark (docs/spec/docs-shared-agent.md, Editor commands as tools): Insert ›
// Bookmark › Delete, as the bookmark dialog removes a name from its paragraph.
import { beforeAll, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'

beforeAll(() => loadMoreOps())

it('deleteBookmark removes a bookmark and names the others when the name is unknown', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>One</p><p>Two</p>',
  })
  expect(
    executeOps(editor, [
      { op: 'insertBookmark', target: { blockIndexes: [0] }, name: 'Intro' },
      { op: 'insertBookmark', target: { blockIndexes: [1] }, name: 'Results' },
    ]).ok,
  ).toBe(true)
  const done = executeOps(editor, [{ op: 'deleteBookmark', name: 'Intro' }])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  expect(editor.state.doc.child(0).attrs.bookmarks).toBe(null)
  expect(editor.state.doc.child(1).attrs.bookmarks).toEqual(['Results'])
  const unknown = executeOps(editor, [{ op: 'deleteBookmark', name: 'Intro' }])
  expect(unknown.ok).toBe(false)
  expect(unknown.error).toContain('Results')
  editor.destroy()
})
