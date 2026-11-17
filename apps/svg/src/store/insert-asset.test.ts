// SPDX-License-Identifier: Apache-2.0
// Assets in insert mode (docs/spec/svg-editor.md, SVG assets): the picked asset's shapes
// join the drawing as one group, centred, selected, one undo step.
import { describe, expect, it } from 'vitest'
import { makeProject, rect } from '../bones/testing'
import type { GroupNode } from '../model/types'
import { Editor, type EditorHost } from './editor.svelte'
import { insertAssetFromPicker } from './insert-asset'
import { enterMode } from './mode'

const STAR = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50">' +
    '<rect id="a" x="0" y="0" width="40" height="50" fill="#ff0000"/>' +
    '<circle cx="75" cy="25" r="25" fill="#00ff00"/></svg>',
)

function editorWith(host: Partial<EditorHost> = {}) {
  const editor = new Editor({
    host: {
      request: () => undefined,
      exportFile: async () => false,
      pickFile: async () => null,
      ...host,
    },
  })
  // a drawing that already has a layer whose id the asset also uses
  editor.document.replaceProject(makeProject({ bones: [], nodes: [rect('a', {})] }), true)
  enterMode(editor, 'design')
  return editor
}

describe('insert an SVG asset', () => {
  it('an asset is inserted as one centred, selected group of editable shapes', async () => {
    const editor = editorWith({ pickAsset: async () => ({ name: 'Star.svg', bytes: STAR }) })
    const before = editor.document.project
    await insertAssetFromPicker(editor)
    const project = editor.document.project
    expect(project.rootIds).toHaveLength(before.rootIds.length + 1)
    const group = project.nodes[project.rootIds.at(-1)!] as GroupNode
    expect(group.type).toBe('group')
    expect(group.name).toBe('Star')
    expect(editor.selection.selectedIds).toEqual([group.id])
    // the shapes, under new ids (the drawing's own layer "a" is untouched)
    expect(group.children).toHaveLength(2)
    expect(group.children).not.toContain('a')
    expect(group.children.map((id) => project.nodes[id]!.type)).toEqual(['rect', 'ellipse'])
    expect(project.nodes.a).toBe(before.nodes.a)
    // centred on the artboard
    expect(group.transform.x + 50).toBeCloseTo(project.width / 2)
    expect(group.transform.y + 25).toBeCloseTo(project.height / 2)
    // one undo step takes it out again
    editor.document.undo()
    expect(editor.document.project.rootIds).toEqual(before.rootIds)
  })

  it('a cancelled pick or a host without assets changes nothing', async () => {
    const cancelled = editorWith({ pickAsset: async () => null })
    const before = cancelled.document.project
    await insertAssetFromPicker(cancelled)
    expect(cancelled.document.project).toBe(before)
    const none = editorWith()
    await insertAssetFromPicker(none)
    expect(none.document.canUndo()).toBe(false)
  })
})
