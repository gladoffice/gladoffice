import { beforeEach, describe, expect, it } from 'vitest'
import { createGroup, createRect } from '../model/factories'
import { getNodeWorldBBox } from '../model/geometry'
import type { Project, SceneNode } from '../model/types'
import { useDocumentStore } from './document'
import {
  AddNodeCommand,
  GroupCommand,
  RemoveNodesCommand,
  ReorderCommand,
  UngroupCommand,
} from './structure-commands'

function projectWith(nodes: SceneNode[], rootIds: string[]): Project {
  return {
    version: 1,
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
    useDocumentStore.getState().replaceProject(project, true)
  })

  it('adds, removes, reorders, and undoes', () => {
    const c = createRect({ id: 'c' })
    useDocumentStore.getState().execute(AddNodeCommand(c, null, 1))
    expect(useDocumentStore.getState().project.rootIds).toEqual(['a', 'c', 'b'])

    useDocumentStore.getState().execute(ReorderCommand('c', null, 2))
    expect(useDocumentStore.getState().project.rootIds).toEqual(['a', 'b', 'c'])

    useDocumentStore.getState().execute(RemoveNodesCommand(['b']))
    expect(useDocumentStore.getState().project.nodes.b).toBeUndefined()
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project.nodes.b).toEqual(b)
  })

  it('groups and ungroups without moving children in world space', () => {
    const beforeA = getNodeWorldBBox(project, 'a')
    const beforeB = getNodeWorldBBox(project, 'b')
    const group = createGroup({ id: 'new-group', transform: { x: 40, y: -15 } })
    useDocumentStore.getState().execute(GroupCommand(['a', 'b'], group))
    const grouped = useDocumentStore.getState().project

    expect(grouped.rootIds).toEqual(['new-group'])
    expect(getNodeWorldBBox(grouped, 'a')).toEqual(beforeA)
    expect(getNodeWorldBBox(grouped, 'b')).toEqual(beforeB)

    useDocumentStore.getState().execute(UngroupCommand('new-group'))
    const ungrouped = useDocumentStore.getState().project
    expect(ungrouped.rootIds).toEqual(['a', 'b'])
    expect(getNodeWorldBBox(ungrouped, 'a')).toEqual(beforeA)
    expect(getNodeWorldBBox(ungrouped, 'b')).toEqual(beforeB)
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
    const inner = createGroup({ id: 'inner', children: ['child'], transform: { x: 25, y: 15, rotation: 10 } })
    const outer = createGroup({ id: 'outer', children: ['inner'], transform: { x: 80, y: 40, scaleX: 2, scaleY: 2 } })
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

  it('deletes a group subtree and its tracks', () => {
    const group = createGroup({ id: 'group', children: ['a'] })
    const source = { ...projectWith([group, a], ['group']), tracks: [{
      id: 'track', nodeId: 'a', property: 'x' as const, keyframes: [],
    }] }
    const changed = RemoveNodesCommand(['group']).apply(source)
    expect(changed.nodes).toEqual({})
    expect(changed.tracks).toEqual([])
  })
})
