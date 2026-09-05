import { beforeEach, describe, expect, it } from 'vitest'
import { createPath } from '../model/factories'
import type { PathNode, Project, SceneNode } from '../model/types'
import { useDocumentStore } from '../store/document'
import { useNodeEditStore } from '../store/node-edit'
import { usePlaybackStore } from '../store/playback'
import { useSelectionStore } from '../store/selection'
import { useToolStore } from '../store/tool'
import { handleNodeEditKeyDown } from './useNodeEditing'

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
  return (useDocumentStore.getState().project.nodes.curve as PathNode).d
}

describe('handleNodeEditKeyDown', () => {
  beforeEach(() => {
    usePlaybackStore.setState({ currentTime: 0, playing: false })
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'M0 0 L100 0 L100 100' })]),
      true,
    )
    useSelectionStore.getState().select(['curve'])
    useNodeEditStore.getState().clear()
    useToolStore.getState().setTool('node')
  })

  it('ignores every key while another tool is active', () => {
    useToolStore.getState().setTool('select')

    expect(handleNodeEditKeyDown(keyDown('Delete'))).toBe(false)
    expect(handleNodeEditKeyDown(keyDown('ArrowRight'))).toBe(false)
    expect(handleNodeEditKeyDown(keyDown('a', { ctrlKey: true }))).toBe(false)
  })

  it('deletes the selected anchors and never the layer', () => {
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 1 }])

    expect(handleNodeEditKeyDown(keyDown('Delete'))).toBe(true)

    expect(pathData()).toBe('M0 0 L100 100')
    expect(useDocumentStore.getState().project.nodes.curve).toBeDefined()
  })

  it('consumes Delete without an anchor selection so the layer survives', () => {
    expect(handleNodeEditKeyDown(keyDown('Backspace'))).toBe(true)

    expect(useDocumentStore.getState().project.nodes.curve).toBeDefined()
  })

  it('nudges by one unit, ten with Shift', () => {
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 0 }])

    expect(handleNodeEditKeyDown(keyDown('ArrowRight'))).toBe(true)
    expect(pathData()).toBe('M1 0 L100 0 L100 100')

    expect(handleNodeEditKeyDown(keyDown('ArrowDown', { shiftKey: true }))).toBe(true)
    expect(pathData()).toBe('M1 10 L100 0 L100 100')
  })

  it('selects every anchor with Ctrl/Cmd+A', () => {
    expect(handleNodeEditKeyDown(keyDown('a', { metaKey: true }))).toBe(true)

    expect(useNodeEditStore.getState().selected).toHaveLength(3)
  })
})
