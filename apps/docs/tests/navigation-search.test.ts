// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions, searchPluginKey } from '@gladoffice/docs-core/editor/extensions'
import { SCAN_THRESHOLD } from '@gladoffice/docs-core/editor/find'
import { createNavigationSearch } from '../src/renderer/navigation-search'
const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.useRealTimers()
})
function setup() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'alpha beta alpha' }] }],
    },
  })
  disposers.push(() => editor.destroy())
  const changed = vi.fn()
  const search = createNavigationSearch(editor, changed)
  disposers.push(() => search.dispose())
  return { editor, changed, search }
}
it('Docs Svelte search cancels superseded asynchronous queries and pending work after disposal', async () => {
  vi.useFakeTimers()
  const previous = SCAN_THRESHOLD.nodeSize
  SCAN_THRESHOLD.nodeSize = 0
  try {
    const { editor, changed, search } = setup()
    search.schedule('alpha')
    search.flush()
    expect(search.state.scanning).toBe(true)
    search.schedule('beta')
    search.flush()
    await Promise.resolve()
    expect(search.state.matches.map((match) => match.text)).toEqual(['beta'])
    expect(searchPluginKey.getState(editor.state)?.find()).toHaveLength(1)
    search.schedule('alpha')
    search.flush()
    search.dispose()
    const calls = changed.mock.calls.length
    await Promise.resolve()
    await vi.runAllTimersAsync()
    expect(changed).toHaveBeenCalledTimes(calls)
    expect(searchPluginKey.getState(editor.state)?.find()).toHaveLength(0)
  } finally {
    SCAN_THRESHOLD.nodeSize = previous
  }
})
it('Docs Svelte search preserves another open panel decorations when the old owner closes', () => {
  const { editor, search } = setup()
  search.schedule('alpha')
  search.flush()
  const other = createNavigationSearch(editor, () => {})
  disposers.push(() => other.dispose())
  other.schedule('beta')
  other.flush()
  search.dispose()
  expect(
    searchPluginKey
      .getState(editor.state)
      ?.find()
      .map((range) => [range.from, range.to]),
  ).toEqual([[7, 11]])
  other.dispose()
  expect(searchPluginKey.getState(editor.state)?.find()).toHaveLength(0)
})
it('Docs Svelte search keeps the current result through an edit and flushes a new query on Enter', () => {
  const { editor, search } = setup()
  search.schedule('alpha')
  expect(search.step(1)?.from).toBe(1)
  expect(search.step(1)?.from).toBe(12)
  editor.commands.insertContentAt(1, 'prefix ')
  expect(search.step(1)?.from).toBe(8)
  search.schedule('beta')
  expect(search.step(-1)?.text).toBe('beta')
})

it('Docs Svelte search never navigates a stale result after the document shrinks', () => {
  const { editor, search } = setup()
  search.schedule('alpha')
  search.flush()
  editor.commands.setContent({
    type: 'doc',
    content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'beta' }] }],
  })
  expect(search.go(1)).toBeNull()
  expect(search.state.matches).toHaveLength(0)
})
