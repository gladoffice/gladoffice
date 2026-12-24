// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createGroup, createRect } from '../model/factories'
import { findParentId, getNodeWorldBBox } from '../model/geometry'
import { MAX_LEVELS } from '../model/levels'
import type { Project, SceneNode } from '../model/types'
import {
  AddNodeCommand,
  GroupCommand,
  RemoveNodesCommand,
  ReorderCommand,
  UngroupCommand,
} from './structure-commands'
import { Editor } from './editor.svelte'
import { groupSelection } from './editor-actions'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

function projectWith(nodes: SceneNode[], rootIds: string[]): Project {
  return {
    schema: 1,
    id: 'structure-project',
    name: 'Structure test',
    width: 800,
    height: 600,
    background: '#fff',
    fps: 30,
    duration: 3000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds,
    tracks: [],
  }
}

describe('structure commands', () => {
  let a: ReturnType<typeof createRect>
  let b: ReturnType<typeof createRect>
  let project: Project

  beforeEach(() => {
    a = createRect({ id: 'a', transform: { x: 15, y: 20 } })
    b = createRect({ id: 'b', transform: { x: 180, y: 60 } })
    project = projectWith([a, b], ['a', 'b'])
    editor.document.replaceProject(project, true)
  })

  it('adds, removes, reorders, and undoes', () => {
    const c = createRect({ id: 'c' })
    editor.document.execute(AddNodeCommand(c, null, 1))
    expect(editor.document.project.rootIds).toEqual(['a', 'c', 'b'])

    editor.document.execute(ReorderCommand('c', null, 2))
    expect(editor.document.project.rootIds).toEqual(['a', 'b', 'c'])

    editor.document.execute(RemoveNodesCommand(['b']))
    expect(editor.document.project.nodes.b).toBeUndefined()
    editor.document.undo()
    expect(editor.document.project.nodes.b).toEqual(b)
  })

  it('groups and ungroups without moving children in world space', () => {
    const beforeA = getNodeWorldBBox(project, 'a')
    const beforeB = getNodeWorldBBox(project, 'b')
    const group = createGroup({ id: 'new-group', transform: { x: 40, y: -15 } })
    editor.document.execute(GroupCommand(['a', 'b'], group))
    const grouped = editor.document.project

    expect(grouped.rootIds).toEqual(['new-group'])
    expect(getNodeWorldBBox(grouped, 'a')).toEqual(beforeA)
    expect(getNodeWorldBBox(grouped, 'b')).toEqual(beforeB)

    editor.document.execute(UngroupCommand('new-group'))
    const ungrouped = editor.document.project
    expect(ungrouped.rootIds).toEqual(['a', 'b'])
    expect(getNodeWorldBBox(ungrouped, 'a')).toEqual(beforeA)
    expect(getNodeWorldBBox(ungrouped, 'b')).toEqual(beforeB)
  })

  it('a group past the nesting limit is refused with a sentence, however it is made', () => {
    const toasts = vi.spyOn(editor, 'showToasts')
    editor.selection.select(['a'])
    // the root and the shape are levels too
    for (let made = 0; made < MAX_LEVELS - 2; made += 1) groupSelection(editor)
    expect(toasts).not.toHaveBeenCalled()
    const deepest = editor.document.project
    groupSelection(editor)
    expect(editor.document.project).toBe(deepest)
    // a group beside it is fine, but not inside the innermost one
    editor.document.execute(GroupCommand(['b'], createGroup({ id: 'beside' })))
    const both = editor.document.project
    expect(both.rootIds).toHaveLength(2)
    editor.document.execute(ReorderCommand('beside', findParentId(both, 'a'), 0))
    expect(editor.document.project).toBe(both)
    expect(toasts.mock.calls).toEqual(
      Array(2).fill([[{ key: 'io.svg.nestedTooDeep', vars: { levels: MAX_LEVELS } }], 'error']),
    )
  })

  it('a drawing already past the nesting limit is still edited, only not deepened', () => {
    const groups = Array.from({ length: MAX_LEVELS }, (_, index) =>
      createGroup({ id: `g${index}`, children: [index ? `g${index - 1}` : 'a'] }),
    )
    const top = groups.at(-1)!.id
    editor.document.replaceProject(projectWith([a, b, ...groups], [top, 'b']), true)
    editor.document.execute(GroupCommand([top], createGroup({ id: 'more' })))
    expect(editor.document.canUndo()).toBe(false)
    editor.document.execute(UngroupCommand(top))
    editor.document.execute(GroupCommand(['b'], createGroup({ id: 'beside' })))
    expect(Object.keys(editor.document.project.nodes)).toHaveLength(MAX_LEVELS + 2)
  })

  it('reparents into a transformed group while preserving world bounds', () => {
    const group = createGroup({ id: 'group', transform: { x: 100, y: 30, scaleX: 2, scaleY: 2 } })
    const source = projectWith([a, b, group], ['a', 'b', 'group'])
    const before = getNodeWorldBBox(source, 'a')
    const changed = ReorderCommand('a', 'group', 0).apply(source)

    expect(changed.nodes.group.type === 'group' && changed.nodes.group.children).toEqual(['a'])
    expect(getNodeWorldBBox(changed, 'a').x).toBeCloseTo(before.x)
    expect(getNodeWorldBBox(changed, 'a').y).toBeCloseTo(before.y)
    expect(getNodeWorldBBox(changed, 'a').width).toBeCloseTo(before.width)
  })

  it('ungroups inside a transformed parent without changing child bounds', () => {
    const child = createRect({ id: 'child', width: 30, height: 20, transform: { x: 12, y: 8 } })
    const inner = createGroup({
      id: 'inner',
      children: ['child'],
      transform: { x: 25, y: 15, rotation: 10 },
    })
    const outer = createGroup({
      id: 'outer',
      children: ['inner'],
      transform: { x: 80, y: 40, scaleX: 2, scaleY: 2 },
    })
    const source = projectWith([outer, inner, child], ['outer'])
    const before = getNodeWorldBBox(source, 'child')
    const changed = UngroupCommand('inner').apply(source)

    expect(changed.nodes.outer.type === 'group' && changed.nodes.outer.children).toEqual(['child'])
    expect(changed.nodes.inner).toBeUndefined()
    expect(getNodeWorldBBox(changed, 'child').x).toBeCloseTo(before.x)
    expect(getNodeWorldBBox(changed, 'child').y).toBeCloseTo(before.y)
    expect(getNodeWorldBBox(changed, 'child').width).toBeCloseTo(before.width)
    expect(getNodeWorldBBox(changed, 'child').height).toBeCloseTo(before.height)
  })

  it('leaves the hierarchy untouched under a singular parent transform', () => {
    const child = createRect({ id: 'child' })
    const inner = createGroup({ id: 'inner', children: ['child'] })
    const flat = createGroup({ id: 'flat', children: ['inner'], transform: { scaleX: 0 } })
    const source = projectWith([flat, inner, child, a], ['flat', 'a'])
    expect(ReorderCommand('a', 'flat', 0).apply(source)).toBe(source)
    const ungrouped = UngroupCommand('inner').apply(source)
    expect(ungrouped.rootIds).toEqual(['flat', 'a'])
    expect(ungrouped.nodes).toEqual(source.nodes)
  })

  it('deletes a group subtree and its tracks', () => {
    const group = createGroup({ id: 'group', children: ['a'] })
    const source = {
      ...projectWith([group, a], ['group']),
      tracks: [
        {
          id: 'track',
          nodeId: 'a',
          property: 'x' as const,
          keyframes: [],
        },
      ],
    }
    const changed = RemoveNodesCommand(['group']).apply(source)
    expect(changed.nodes).toEqual({})
    expect(changed.tracks).toEqual([])
  })
})
