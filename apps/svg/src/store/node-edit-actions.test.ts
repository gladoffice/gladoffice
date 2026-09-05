import { beforeEach, describe, expect, it } from 'vitest'
import { createPath } from '../model/factories'
import type { AnimTrack, PathNode, Project, SceneNode } from '../model/types'
import { useDocumentStore } from './document'
import { useNodeEditStore } from './node-edit'
import {
  addNodeBetweenSelectedAnchors,
  deleteSelectedAnchors,
  insertAnchorOnSegment,
  nudgeSelectedAnchors,
  selectAllAnchors,
  setSelectedAnchorKind,
  setSelectedSubpathsClosed,
} from './node-edit-actions'
import { usePlaybackStore } from './playback'
import { useSelectionStore } from './selection'
import { useToastStore } from './toasts'

function projectWith(nodes: SceneNode[], tracks: AnimTrack[] = []): Project {
  return {
    version: 1,
    id: 'node-edit-actions-project',
    name: 'Node edit actions test',
    width: 800,
    height: 600,
    background: '#ffffff',
    fps: 30,
    duration: 2000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    tracks,
  }
}

function pathData(nodeId = 'curve'): string {
  return (useDocumentStore.getState().project.nodes[nodeId] as PathNode).d
}

describe('node edit actions', () => {
  beforeEach(() => {
    usePlaybackStore.setState({ currentTime: 0, playing: false })
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'M0 0 L100 0 L100 100' })]),
      true,
    )
    useSelectionStore.getState().select(['curve'])
    useNodeEditStore.getState().clear()
    useToastStore.setState({ messages: [] })
  })

  it('selects the inserted anchor after a segment insert', () => {
    insertAnchorOnSegment('curve', 0, 1, 0.5)

    expect(pathData()).toBe('M0 0 L100 0 L100 50 L100 100')
    expect(useNodeEditStore.getState().selected).toEqual([{ nodeId: 'curve', subpath: 0, index: 2 }])
  })

  it('deletes the selected anchors and drops them from the selection', () => {
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 1 }])

    deleteSelectedAnchors()

    expect(pathData()).toBe('M0 0 L100 100')
    expect(useNodeEditStore.getState().selected).toEqual([])
  })

  it('removes an emptied path from the document and from the layer selection', () => {
    useNodeEditStore.getState().select([
      { nodeId: 'curve', subpath: 0, index: 0 },
      { nodeId: 'curve', subpath: 0, index: 1 },
      { nodeId: 'curve', subpath: 0, index: 2 },
    ])

    deleteSelectedAnchors()

    expect(useDocumentStore.getState().project.nodes.curve).toBeUndefined()
    expect(useSelectionStore.getState().selectedIds).toEqual([])
    useDocumentStore.getState().undo()
    expect(pathData()).toBe('M0 0 L100 0 L100 100')
  })

  it('adds a midpoint between every pair of adjacent selected anchors, in one entry', () => {
    useNodeEditStore.getState().select([
      { nodeId: 'curve', subpath: 0, index: 0 },
      { nodeId: 'curve', subpath: 0, index: 1 },
      { nodeId: 'curve', subpath: 0, index: 2 },
    ])

    addNodeBetweenSelectedAnchors()

    expect(pathData()).toBe('M0 0 L50 0 L100 0 L100 50 L100 100')
    expect(useNodeEditStore.getState().selected).toEqual([
      { nodeId: 'curve', subpath: 0, index: 3 },
      { nodeId: 'curve', subpath: 0, index: 1 },
    ])
    useDocumentStore.getState().undo()
    expect(pathData()).toBe('M0 0 L100 0 L100 100')
  })

  it('closes and reopens the subpaths that hold a selected anchor', () => {
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 1 }])

    setSelectedSubpathsClosed(true)
    expect(pathData()).toBe('M0 0 L100 0 L100 100 Z')

    setSelectedSubpathsClosed(false)
    expect(pathData()).toBe('M0 0 L100 0 L100 100')
  })

  it('changes the kind of every selected anchor', () => {
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 1 }])

    setSelectedAnchorKind('smooth')

    expect(pathData()).toMatch(/^M0 0 C/)
    expect(useNodeEditStore.getState().selected).toHaveLength(1)
  })

  it('nudges the selected anchors by a document-space delta through the scale', () => {
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({
        id: 'curve',
        d: 'M0 0 L100 0 L100 100',
        transform: { scaleX: 2, scaleY: 2 },
      })]),
      true,
    )
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 0 }])

    nudgeSelectedAnchors({ x: 10, y: 0 })

    // 10 document units on a 2× node are 5 local units.
    expect(pathData()).toBe('M5 0 L100 0 L100 100')
  })

  it('writes a nudge to the keyframe at the playhead on an animated path', () => {
    const track: AnimTrack = {
      id: 'track-d',
      nodeId: 'curve',
      property: 'pathD',
      keyframes: [
        { id: 'k0', time: 0, value: 'M0 0 L100 0 L100 100', easing: { kind: 'linear' } },
        { id: 'k1', time: 1000, value: 'M0 0 L200 0 L200 200', easing: { kind: 'linear' } },
      ],
    }
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'M0 0 L100 0 L100 100' })], [track]),
      true,
    )
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 0 }])

    nudgeSelectedAnchors({ x: 0, y: -1 })

    const project = useDocumentStore.getState().project
    expect(pathData()).toBe('M0 0 L100 0 L100 100')
    expect(String(project.tracks[0].keyframes[0].value)).toBe('M0 -1 L100 0 L100 100')
  })

  it('keeps the anchor selection when nothing could be deleted', () => {
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'not path data' })]),
      true,
    )
    const selection = [{ nodeId: 'curve', subpath: 0, index: 0 }]
    useNodeEditStore.getState().select(selection)

    deleteSelectedAnchors()

    expect(useNodeEditStore.getState().selected).toEqual(selection)
    expect(useSelectionStore.getState().selectedIds).toEqual(['curve'])
  })

  it('names the skipped keyframes in singular or plural', () => {
    const incompatible = (id: string, time: number, value: string) => (
      { id, time, value, easing: { kind: 'linear' as const } }
    )
    const track: AnimTrack = {
      id: 'track-d',
      nodeId: 'curve',
      property: 'pathD',
      keyframes: [
        incompatible('k0', 0, 'M0 0 L100 0 L100 100'),
        incompatible('k1', 1000, 'M0 0 L10 0 L20 0 L30 30'),
      ],
    }
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'M0 0 L100 0 L100 100' })], [track]),
      true,
    )
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 1 }])

    deleteSelectedAnchors()

    expect(useToastStore.getState().messages.map((entry) => entry.message))
      .toEqual([{ key: 'nodeEdit.keyframeSkipped' }])

    useToastStore.setState({ messages: [] })
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'M0 0 L100 0 L100 100' })], [{
        ...track,
        keyframes: [...track.keyframes, incompatible('k2', 2000, 'M0 0 L5 0 L10 0 L15 15')],
      }]),
      true,
    )
    useNodeEditStore.getState().select([{ nodeId: 'curve', subpath: 0, index: 1 }])

    deleteSelectedAnchors()

    expect(useToastStore.getState().messages.map((entry) => entry.message))
      .toEqual([{ key: 'nodeEdit.keyframesSkipped', vars: { count: 2 } }])
  })

  it('selects every anchor of the edited paths', () => {
    selectAllAnchors()

    expect(useNodeEditStore.getState().selected).toEqual([
      { nodeId: 'curve', subpath: 0, index: 0 },
      { nodeId: 'curve', subpath: 0, index: 1 },
      { nodeId: 'curve', subpath: 0, index: 2 },
    ])
  })

  it('leaves locked paths alone', () => {
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'M0 0 L100 0 L100 100', locked: true })]),
      true,
    )

    selectAllAnchors()

    expect(useNodeEditStore.getState().selected).toEqual([])
  })
})
