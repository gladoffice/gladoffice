import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import type { AnimTrack, Project, Stroke } from '../model/types'
import { SetNodePropsCommand } from './commands'
import { useDocumentStore } from './document'
import { usePlaybackStore } from './playback'
import { useTimelineStore } from './timeline'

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
    usePlaybackStore.setState({ currentTime: 0, playing: false, loop: false })
    useTimelineStore.setState({ autoKey: false, selectedKeyframeIds: [], expandedNodeIds: [] })
  })

  it('writes animated edits to a keyframe without changing the base value', () => {
    const base = createDefaultProject()
    const nodeId = base.rootIds[0]
    const initial = { ...base, tracks: [xTrack(base, nodeId)] }
    const baseX = initial.nodes[nodeId].transform.x
    useDocumentStore.getState().replaceProject(initial, true)
    usePlaybackStore.getState().seek(500)

    useDocumentStore.getState().execute(SetNodePropsCommand([nodeId], { transform: { x: 88 } }))

    const result = useDocumentStore.getState().project
    expect(result.nodes[nodeId].transform.x).toBe(baseX)
    expect(result.tracks[0].keyframes).toMatchObject([
      { time: 0, value: 20 },
      { time: 500, value: 88 },
      { time: 1000, value: 120 },
    ])
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
  })

  it('coalesces a continuous animated edit into one undo entry', () => {
    const base = createDefaultProject()
    const nodeId = base.rootIds[0]
    const initial = { ...base, tracks: [xTrack(base, nodeId)] }
    useDocumentStore.getState().replaceProject(initial, true)
    usePlaybackStore.getState().seek(500)
    const first = SetNodePropsCommand([nodeId], { transform: { x: 80 } })
    first.mergeKey = 'canvas-move-test'
    const second = SetNodePropsCommand([nodeId], { transform: { x: 90 } })
    second.mergeKey = 'canvas-move-test'

    useDocumentStore.getState().execute(first)
    useDocumentStore.getState().execute(second)
    expect(useDocumentStore.getState().project.tracks[0].keyframes[1].value).toBe(90)
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
    expect(useDocumentStore.getState().canUndo()).toBe(false)
  })

  it('creates a track when auto-key is enabled', () => {
    const initial = createDefaultProject()
    const nodeId = initial.rootIds[0]
    useDocumentStore.getState().replaceProject(initial, true)
    usePlaybackStore.getState().seek(250)
    useTimelineStore.getState().setAutoKey(true)

    useDocumentStore.getState().execute(SetNodePropsCommand([nodeId], { opacity: 0.4 }))

    const result = useDocumentStore.getState().project
    expect(result.nodes[nodeId].opacity).toBe(0.4)
    expect(result.tracks).toMatchObject([{
      nodeId,
      property: 'opacity',
      keyframes: [{ time: 250, value: 0.4 }],
    }])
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
      tracks: [{
        id: 'width-track', nodeId, property: 'strokeWidth' as const,
        keyframes: [{ id: 'width-key', time: 0, value: 8, easing: { kind: 'linear' as const } }],
      }],
    }
    useDocumentStore.getState().replaceProject(project, true)

    useDocumentStore.getState().execute(SetNodePropsCommand([nodeId], {
      stroke: { ...stroke, width: 8, cap: 'square' },
    }))

    expect(useDocumentStore.getState().project.nodes[nodeId].stroke).toMatchObject({
      width: 2,
      cap: 'square',
    })
  })
})
