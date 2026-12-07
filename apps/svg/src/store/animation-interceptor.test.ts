// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject, createPath, createRect, DEFAULT_STROKE } from '../model/factories'
import type { AnimTrack, Project, Stroke } from '../model/types'
import { valueOnNode } from './animation-interceptor'
import { forAll, SetNodePropsCommand } from './commands'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

function xTrack(project: Project, nodeId: string): AnimTrack {
  return {
    id: 'x-track',
    nodeId,
    property: 'x',
    keyframes: [
      { id: 'x-a', time: 0, value: 20, easing: { kind: 'linear' } },
      { id: 'x-b', time: 1000, value: 120, easing: { kind: 'linear' } },
    ],
  }
}

describe('animation-aware node property commands', () => {
  beforeEach(() => {
    Object.assign(editor.playback, { currentTime: 0, playing: false, loop: false })
    Object.assign(editor.timeline, { autoKey: false, selectedKeyframeIds: [], expandedNodeIds: [] })
  })

  it('writes animated edits to a keyframe without changing the base value', () => {
    const base = createDefaultProject()
    const nodeId = base.rootIds[0]
    const initial = { ...base, tracks: [xTrack(base, nodeId)] }
    const baseX = initial.nodes[nodeId].transform.x
    editor.document.replaceProject(initial, true)
    editor.playback.seek(500)

    editor.document.execute(SetNodePropsCommand([nodeId], forAll({ transform: { x: 88 } })))

    const result = editor.document.project
    expect(result.nodes[nodeId].transform.x).toBe(baseX)
    expect(result.tracks[0].keyframes).toMatchObject([
      { time: 0, value: 20 },
      { time: 500, value: 88 },
      { time: 1000, value: 120 },
    ])
    editor.document.undo()
    expect(editor.document.project).toBe(initial)
  })

  it('coalesces a continuous animated edit into one undo entry', () => {
    const base = createDefaultProject()
    const nodeId = base.rootIds[0]
    const initial = { ...base, tracks: [xTrack(base, nodeId)] }
    editor.document.replaceProject(initial, true)
    editor.playback.seek(500)
    const first = SetNodePropsCommand([nodeId], forAll({ transform: { x: 80 } }))
    first.mergeKey = 'canvas-move-test'
    const second = SetNodePropsCommand([nodeId], forAll({ transform: { x: 90 } }))
    second.mergeKey = 'canvas-move-test'

    editor.document.execute(first)
    editor.document.execute(second)
    expect(editor.document.project.tracks[0].keyframes[1].value).toBe(90)
    editor.document.undo()
    expect(editor.document.project).toBe(initial)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('creates a track when auto-key is enabled', () => {
    const initial = createDefaultProject()
    const nodeId = initial.rootIds[0]
    editor.document.replaceProject(initial, true)
    editor.playback.seek(250)
    editor.timeline.setAutoKey(true)

    editor.document.execute(SetNodePropsCommand([nodeId], forAll({ opacity: 0.4 })))

    const result = editor.document.project
    expect(result.nodes[nodeId].opacity).toBe(0.4)
    expect(result.tracks).toMatchObject([
      {
        nodeId,
        property: 'opacity',
        keyframes: [
          { time: 0, value: initial.nodes[nodeId].opacity },
          { time: 250, value: 0.4 },
        ],
      },
    ])
    editor.document.undo()
    expect(editor.document.project).toBe(initial)
  })

  it('auto-key writes a start key at 0 with the old value when it creates a track later', () => {
    const initial = createDefaultProject()
    const nodeId = initial.rootIds[0]
    const oldX = initial.nodes[nodeId].transform.x
    editor.document.replaceProject(initial, true)
    editor.timeline.setAutoKey(true)
    editor.playback.seek(600)
    const first = SetNodePropsCommand([nodeId], forAll({ transform: { x: oldX + 40 } }))
    first.mergeKey = 'canvas-move-start-key'
    const second = SetNodePropsCommand([nodeId], forAll({ transform: { x: oldX + 90 } }))
    second.mergeKey = 'canvas-move-start-key'

    editor.document.execute(first)
    editor.document.execute(second)

    const track = editor.document.project.tracks.find((item) => item.property === 'x')!
    expect(track.keyframes.map((key) => [key.time, key.value])).toEqual([
      [0, oldX],
      [600, oldX + 90],
    ])
    editor.playback.seek(0)
    expect(editor.displayProject.nodes[nodeId].transform.x).toBe(oldX)
    editor.document.undo()
    expect(editor.document.project).toBe(initial)
  })

  it('auto-key at time 0 or on an existing track writes no start key', () => {
    const base = createDefaultProject()
    const nodeId = base.rootIds[0]
    editor.document.replaceProject(base, true)
    editor.timeline.setAutoKey(true)

    editor.document.execute(SetNodePropsCommand([nodeId], forAll({ opacity: 0.5 })))
    expect(editor.document.project.tracks[0].keyframes).toMatchObject([{ time: 0, value: 0.5 }])

    const initial = { ...base, tracks: [xTrack(base, nodeId)] }
    editor.document.replaceProject(initial, true)
    editor.playback.seek(500)
    editor.document.execute(SetNodePropsCommand([nodeId], forAll({ transform: { x: 75 } })))
    expect(editor.document.project.tracks[0].keyframes.map((key) => key.time)).toEqual([
      0, 500, 1000,
    ])
  })

  it('does not copy sampled stroke values into the base when editing a static stroke option', () => {
    const initial = createDefaultProject()
    const nodeId = initial.rootIds[0]
    const stroke: Stroke = {
      paint: { kind: 'solid', color: '#112233' },
      width: 2,
      cap: 'round',
      join: 'round',
      dash: [],
      dashOffset: 0,
    }
    const project = {
      ...initial,
      nodes: { ...initial.nodes, [nodeId]: { ...initial.nodes[nodeId], stroke } },
      tracks: [
        {
          id: 'width-track',
          nodeId,
          property: 'strokeWidth' as const,
          keyframes: [{ id: 'width-key', time: 0, value: 8, easing: { kind: 'linear' as const } }],
        },
      ],
    }
    editor.document.replaceProject(project, true)

    editor.document.execute(
      SetNodePropsCommand([nodeId], forAll({ stroke: { ...stroke, width: 8, cap: 'square' } })),
    )

    expect(editor.document.project.nodes[nodeId].stroke).toMatchObject({
      width: 2,
      cap: 'square',
    })
  })
})

describe('valueOnNode', () => {
  const path = createPath({
    transform: { x: -5, y: 7, rotation: 45, scaleX: 0, scaleY: 2 },
    opacity: 0.4,
    fill: { kind: 'solid', color: '#123456' },
    stroke: {
      ...DEFAULT_STROKE,
      paint: { kind: 'solid', color: '#abcdef' },
      width: 3,
      dashOffset: 0,
    },
    d: 'M0 0L5 5',
  })

  it.each([
    ['x', -5],
    ['y', 7],
    ['rotation', 45],
    ['scaleX', 0],
    ['scaleY', 2],
    ['opacity', 0.4],
    ['fillColor', '#123456'],
    ['strokeColor', '#abcdef'],
    ['strokeWidth', 3],
    ['dashOffset', 0],
    ['pathD', 'M0 0L5 5'],
  ] as const)('reads the %s keyframe value', (property, expected) => {
    expect(valueOnNode(path, property)).toBe(expected)
  })

  it('leaves unavailable keyframe values undefined', () => {
    const rect = createRect({ fill: { kind: 'none' } })
    for (const property of [
      'fillColor',
      'strokeColor',
      'strokeWidth',
      'dashOffset',
      'pathD',
    ] as const)
      expect(valueOnNode(rect, property)).toBeUndefined()
  })
})
