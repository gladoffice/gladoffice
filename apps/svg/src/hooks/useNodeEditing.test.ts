// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { createPath } from '../model/factories'
import type { PathNode, Project, SceneNode } from '../model/types'
import { handleNodeEditKeyDown } from './useNodeEditing'
import { Editor } from '../store/editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

function projectWith(nodes: SceneNode[]): Project {
  return {
    version: 1,
    id: 'node-keys-project',
    name: 'Node keys test',
    width: 800,
    height: 600,
    background: '#ffffff',
    fps: 30,
    duration: 2000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    tracks: [],
  }
}

function keyDown(key: string, modifiers: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, cancelable: true, ...modifiers })
}

function pathData(): string {
  return (editor.document.project.nodes.curve as PathNode).d
}

describe('handleNodeEditKeyDown', () => {
  beforeEach(() => {
    Object.assign(editor.playback, { currentTime: 0, playing: false })
    // edits the drawing itself, not keys (a new tab records in Animate)
    editor.timeline.setAutoKey(false)
    editor.document.replaceProject(
      projectWith([createPath({ id: 'curve', d: 'M0 0 L100 0 L100 100' })]),
      true,
    )
    editor.selection.select(['curve'])
    editor.nodeEdit.clear()
    editor.tool.setTool('node')
  })

  it('ignores every key while another tool is active', () => {
    editor.tool.setTool('select')

    expect(handleNodeEditKeyDown(editor, keyDown('Delete'))).toBe(false)
    expect(handleNodeEditKeyDown(editor, keyDown('ArrowRight'))).toBe(false)
    expect(handleNodeEditKeyDown(editor, keyDown('a', { ctrlKey: true }))).toBe(false)
  })

  it('deletes the selected anchors and never the layer', () => {
    editor.nodeEdit.select([{ nodeId: 'curve', subpath: 0, index: 1 }])

    expect(handleNodeEditKeyDown(editor, keyDown('Delete'))).toBe(true)

    expect(pathData()).toBe('M0 0 L100 100')
    expect(editor.document.project.nodes.curve).toBeDefined()
  })

  it('consumes Delete without an anchor selection so the layer survives', () => {
    expect(handleNodeEditKeyDown(editor, keyDown('Backspace'))).toBe(true)

    expect(editor.document.project.nodes.curve).toBeDefined()
  })

  it('nudges by one unit, ten with Shift', () => {
    editor.nodeEdit.select([{ nodeId: 'curve', subpath: 0, index: 0 }])

    expect(handleNodeEditKeyDown(editor, keyDown('ArrowRight'))).toBe(true)
    expect(pathData()).toBe('M1 0 L100 0 L100 100')

    expect(handleNodeEditKeyDown(editor, keyDown('ArrowDown', { shiftKey: true }))).toBe(true)
    expect(pathData()).toBe('M1 10 L100 0 L100 100')
  })

  it('selects every anchor with Ctrl/Cmd+A', () => {
    expect(handleNodeEditKeyDown(editor, keyDown('a', { metaKey: true }))).toBe(true)

    expect(editor.nodeEdit.selected).toHaveLength(3)
  })
})
