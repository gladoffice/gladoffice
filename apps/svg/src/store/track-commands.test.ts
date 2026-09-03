import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import type { AnimTrack, Keyframe, Project } from '../model/types'
import { useDocumentStore } from './document'
import {
  MoveKeyframesCommand,
  RemoveKeyframesCommand,
  SetKeyframeCommand,
  SetKeyframeEasingCommand,
} from './track-commands'

function keyframe(id: string, time: number, value: number): Keyframe {
  return { id, time, value, easing: { kind: 'linear' } }
}

function withTrack(keyframes: Keyframe[]): Project {
  const project = createDefaultProject()
  const track: AnimTrack = {
    id: 'track', nodeId: project.rootIds[0], property: 'x', keyframes,
  }
  return { ...project, tracks: [track] }
}

describe('track commands', () => {
  let project: Project

  beforeEach(() => {
    project = createDefaultProject()
    useDocumentStore.getState().replaceProject(project, true)
  })

  it('creates a sorted track and updates an existing time without changing its id or easing', () => {
    const nodeId = project.rootIds[0]
    useDocumentStore.getState().execute(SetKeyframeCommand(nodeId, 'x', 200, 20))
    useDocumentStore.getState().execute(SetKeyframeCommand(nodeId, 'x', 100, 10))
    const firstResult = useDocumentStore.getState().project
    expect(firstResult.tracks).toHaveLength(1)
    expect(firstResult.tracks[0].keyframes.map((item) => item.time)).toEqual([100, 200])

    const existing = firstResult.tracks[0].keyframes[0]
    useDocumentStore.getState().execute(SetKeyframeEasingCommand([existing.id], { kind: 'hold' }))
    useDocumentStore.getState().execute(SetKeyframeCommand(nodeId, 'x', 100, 99))
    expect(useDocumentStore.getState().project.tracks[0].keyframes[0]).toEqual({
      ...existing, value: 99, easing: { kind: 'hold' },
    })
  })

  it('removes keyframes, prunes empty tracks, and is undoable', () => {
    const initial = withTrack([keyframe('a', 0, 0), keyframe('b', 100, 10)])
    useDocumentStore.getState().replaceProject(initial, true)
    useDocumentStore.getState().execute(RemoveKeyframesCommand(['a']))
    expect(useDocumentStore.getState().project.tracks[0].keyframes.map((item) => item.id)).toEqual(['b'])
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
    useDocumentStore.getState().execute(RemoveKeyframesCommand(['a', 'b']))
    expect(useDocumentStore.getState().project.tracks).toEqual([])
  })

  it('moves keyframes, clamps at zero, and replaces destination collisions', () => {
    const initial = withTrack([
      keyframe('a', 0, 0), keyframe('b', 50, 5), keyframe('c', 100, 10),
    ])
    const moved = MoveKeyframesCommand(['a', 'b'], 100).apply(initial)
    expect(moved.tracks[0].keyframes).toMatchObject([
      { id: 'a', time: 100, value: 0 },
      { id: 'b', time: 150, value: 5 },
    ])
    const clamped = MoveKeyframesCommand(['a', 'b'], -100).apply(initial)
    expect(clamped.tracks[0].keyframes).toMatchObject([
      { id: 'b', time: 0, value: 5 },
      { id: 'c', time: 100, value: 10 },
    ])

    useDocumentStore.getState().replaceProject(initial, true)
    useDocumentStore.getState().execute(MoveKeyframesCommand(['b'], 25))
    expect(useDocumentStore.getState().project.tracks[0].keyframes[1].time).toBe(75)
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
  })

  it('sets easing across tracks and restores it through undo', () => {
    const initial = withTrack([keyframe('a', 0, 0), keyframe('b', 100, 10)])
    useDocumentStore.getState().replaceProject(initial, true)
    useDocumentStore.getState().execute(SetKeyframeEasingCommand(
      ['a', 'b'],
      { kind: 'bezier', p1: { x: 0.2, y: 0.3 }, p2: { x: 0.7, y: 0.8 } },
    ))
    expect(useDocumentStore.getState().project.tracks[0].keyframes.every((item) => item.easing.kind === 'bezier')).toBe(true)
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
  })

  it('creates keyframes through an undoable command', () => {
    useDocumentStore.getState().execute(SetKeyframeCommand(project.rootIds[0], 'opacity', 0, 1))
    expect(useDocumentStore.getState().project.tracks).toHaveLength(1)
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(project)
  })
})
