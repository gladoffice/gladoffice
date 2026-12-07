// SPDX-License-Identifier: Apache-2.0
// Moving layers by a drag or the arrow keys (docs/spec/svg-bones.md, Attaching parts).
import { describe, expect, it } from 'vitest'
import { bone, boneTrack, expectPoint, makeProject, rect } from '../bones/testing'
import { applyMatrix, getNodeWorldMatrix } from '../model/geometry'
import type { Project } from '../model/types'
import { byNode, SetNodePropsCommand } from './commands'
import { nudgeSelection } from './editor-actions'
import { Editor } from './editor.svelte'
import { enterMode } from './mode'
import { movePatches, transformSnapshots } from './move'

const corner = { x: 0, y: 0 }
const at = (project: Project, id: string) => applyMatrix(getNodeWorldMatrix(project, id), corner)

/** An arm turned 90° at the playhead by its rotation key, with a part on it. */
function posedEditor(): Editor {
  const editor = new Editor()
  editor.document.replaceProject(
    makeProject({
      bones: [bone('arm', null, 100, 100, 0, 50)],
      nodes: [rect('upper', { x: 100, y: 90 }, 'arm')],
      tracks: [boneTrack('arm', 'rotation', [[0, 90]])],
    }),
    true,
  )
  enterMode(editor, 'animate')
  editor.selection.select(['upper'])
  return editor
}

describe('moving layers', () => {
  it('the arrow keys move an attached part as a drag does', () => {
    const editor = posedEditor()
    const start = at(editor.displayProject, 'upper')
    nudgeSelection(editor, { x: 10, y: 0 })
    const nudged = at(editor.displayProject, 'upper')
    expectPoint(nudged, { x: start.x + 10, y: start.y })

    // a drag by the same distance lands on the same place
    const dragged = posedEditor()
    const snapshots = transformSnapshots(dragged.displayProject, ['upper'])
    dragged.document.execute(
      SetNodePropsCommand(['upper'], byNode(movePatches(snapshots, { x: 10, y: 0 }))),
    )
    expectPoint(at(dragged.displayProject, 'upper'), nudged)
    expect(dragged.document.project.nodes.upper.transform).toEqual(
      editor.document.project.nodes.upper.transform,
    )
  })

  it('a layer named __proto__ moves with the others', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({
        bones: [],
        nodes: [rect('__proto__', { x: 0, y: 0 }), rect('b', { x: 50, y: 0 })],
      }),
      true,
    )
    editor.selection.select(['__proto__', 'b'])
    nudgeSelection(editor, { x: 10, y: 0 })
    const nodes = editor.document.project.nodes
    expect([nodes['__proto__']!.transform.x, nodes.b!.transform.x]).toEqual([10, 60])
    // the patches a drag collects name both layers
    const snapshots = transformSnapshots(editor.displayProject, ['__proto__', 'b'])
    expect(Object.keys(movePatches(snapshots, { x: 1, y: 0 }))).toEqual(['__proto__', 'b'])
  })
})

describe('per-layer patches', () => {
  it('a layer whose id is a property name moves like any other', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({
        bones: [],
        nodes: [rect('adjust', { x: 10, y: 10 }), rect('width', { x: 50, y: 10 })],
      }),
      true,
    )
    editor.selection.select(['adjust', 'width'])
    nudgeSelection(editor, { x: 5, y: 0 })
    const nodes = editor.document.project.nodes
    expect(nodes.adjust!.transform.x).toBe(15)
    expect(nodes.width!.transform.x).toBe(55)
    expect(nodes.adjust).not.toHaveProperty('adjust')
  })

  it('a layer named after an inherited key with no patch of its own stays as it is', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({
        bones: [],
        nodes: [rect('a', { x: 10, y: 10 }), rect('constructor', { x: 50, y: 10 })],
      }),
      true,
    )
    const before = editor.document.project.nodes.constructor
    editor.document.execute(
      SetNodePropsCommand(['a', 'constructor'], byNode({ a: { name: 'moved' } })),
    )
    expect(editor.document.project.nodes.a!.name).toBe('moved')
    expect(editor.document.project.nodes.constructor).toEqual(before)
  })
})
