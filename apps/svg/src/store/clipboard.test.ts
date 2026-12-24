// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Copied layers that reach another drawing (docs/spec/svg-editor.md, Standard commands).
import { beforeEach, expect, it, vi } from 'vitest'
import { group, makeProject, rect } from '../bones/testing'
import type { BoneNode } from '../bones/types'

/** an editor's own modules: what a tab opened now holds */
async function tab(...nodes: BoneNode[]) {
  vi.resetModules()
  const { Editor } = await import('./editor.svelte')
  const clipboard = await import('./clipboard')
  const editor = new Editor()
  editor.document.replaceProject(makeProject({ bones: [], nodes }), true)
  return { editor, ...clipboard, project: () => editor.document.project }
}

beforeEach(() => sessionStorage.clear())

it('layers cut in a drawing that is closed paste into another, 10 units further each time', async () => {
  const first = await tab(rect('a', { x: 10, y: 10 }))
  first.editor.selection.select(['a'])
  first.cutSelection(first.editor)
  expect(first.project().rootIds).toEqual([])
  // closed: it answers no other tab
  vi.stubGlobal('BroadcastChannel', undefined)
  const other = await tab(rect('own', { x: 0, y: 0 }))
  vi.unstubAllGlobals()
  expect(other.hasClipboardContent()).toBe(true)
  other.pasteClipboard(other.editor)
  other.pasteClipboard(other.editor)
  const { rootIds, nodes } = other.project()
  expect(rootIds).toHaveLength(3)
  expect(rootIds.map((id) => nodes[id]!.transform.x)).toEqual([0, 20, 30])
})

it('a layer copied out of a group pastes on top of a drawing without that group', async () => {
  const first = await tab(rect('a', { x: 10, y: 10 }), group('g', ['a'], {}))
  first.editor.selection.select(['a'])
  first.copySelection(first.editor)
  const other = await tab(rect('own', { x: 0, y: 0 }))
  await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
  other.pasteClipboard(other.editor)
  const { rootIds, nodes } = other.project()
  expect(rootIds).toEqual(['own', other.editor.selection.selectedIds[0]])
  expect(Object.keys(nodes)).toHaveLength(2)
})
