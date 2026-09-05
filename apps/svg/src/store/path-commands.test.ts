import { beforeEach, describe, expect, it } from 'vitest'
import { parseEditablePath, pathStructureSignature } from '../engine/path-edit'
import { sampleProject } from '../engine/sample'
import { shapeToPathData } from '../engine/to-path'
import { createPath, createRect, createText } from '../model/factories'
import type { AnimTrack, PathNode, Project, SceneNode } from '../model/types'
import { useDocumentStore } from './document'
import { ConvertToPathCommand, NormalizePathCommand } from './path-commands'

function projectWith(nodes: SceneNode[], tracks: AnimTrack[] = []): Project {
  return {
    version: 1,
    id: 'path-commands-project',
    name: 'Path commands test',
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

function signatureOf(d: string): string {
  const path = parseEditablePath(d)
  if (!path) throw new Error(`unparsable path data: ${d}`)
  return pathStructureSignature(path)
}

describe('ConvertToPathCommand', () => {
  it('converts a rect and keeps its identity, styling and tracks', () => {
    const rect = createRect({
      id: 'box',
      name: 'Box',
      width: 40,
      height: 20,
      transform: { x: 30, y: 10 },
      attrs: { 'data-name': 'box' },
      preservedChildren: '<title>Box</title>',
    })
    const track: AnimTrack = {
      id: 'track-x',
      nodeId: 'box',
      property: 'x',
      keyframes: [
        { id: 'k0', time: 0, value: 10, easing: { kind: 'linear' } },
        { id: 'k1', time: 1000, value: 110, easing: { kind: 'linear' } },
      ],
    }
    useDocumentStore.getState().replaceProject(projectWith([rect], [track]), true)

    const command = ConvertToPathCommand(['box'])
    expect(command).not.toBeNull()
    useDocumentStore.getState().execute(command!)

    const project = useDocumentStore.getState().project
    const converted = project.nodes.box as PathNode
    expect(converted.type).toBe('path')
    expect(converted.d).toBe(shapeToPathData(rect))
    expect(converted).not.toHaveProperty('width')
    expect(converted).not.toHaveProperty('height')
    expect(converted).not.toHaveProperty('rx')
    expect(converted.name).toBe('Box')
    expect(converted.transform).toEqual(rect.transform)
    expect(converted.fill).toEqual(rect.fill)
    expect(converted.attrs).toEqual({ 'data-name': 'box' })
    expect(converted.preservedChildren).toBe('<title>Box</title>')
    expect(project.tracks).toEqual([track])
    expect(sampleProject(project, 500).get('box')?.x).toBe(60)
  })

  it('undo restores the original shape', () => {
    const rect = createRect({ id: 'box', width: 40, height: 20 })
    useDocumentStore.getState().replaceProject(projectWith([rect]), true)

    useDocumentStore.getState().execute(ConvertToPathCommand(['box'])!)
    useDocumentStore.getState().undo()

    expect(useDocumentStore.getState().project.nodes.box).toEqual(rect)
  })

  it('converts every convertible node of the selection in one command', () => {
    const rect = createRect({ id: 'box', width: 10, height: 10 })
    const text = createText({ id: 'label', text: 'hi' })
    const path = createPath({ id: 'curve', d: 'M0 0 L10 10' })
    useDocumentStore.getState().replaceProject(projectWith([rect, text, path]), true)

    useDocumentStore.getState().execute(ConvertToPathCommand(['box', 'label', 'curve'])!)

    const project = useDocumentStore.getState().project
    expect(project.nodes.box.type).toBe('path')
    expect(project.nodes.label.type).toBe('text')
    expect((project.nodes.curve as PathNode).d).toBe('M0 0 L10 10')
    expect(useDocumentStore.getState().canUndo()).toBe(true)
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project.nodes.box.type).toBe('rect')
  })

  it('returns null when nothing in the selection is convertible', () => {
    const text = createText({ id: 'label', text: 'hi' })
    const path = createPath({ id: 'curve', d: 'M0 0 L10 10' })
    useDocumentStore.getState().replaceProject(projectWith([text, path]), true)

    expect(ConvertToPathCommand(['label', 'curve', 'missing'])).toBeNull()
    expect(ConvertToPathCommand([])).toBeNull()
  })
})

describe('NormalizePathCommand', () => {
  beforeEach(() => {
    const path = createPath({ id: 'curve', d: 'M10 10 h20 v20 z' })
    const track: AnimTrack = {
      id: 'track-d',
      nodeId: 'curve',
      property: 'pathD',
      keyframes: [
        { id: 'k0', time: 0, value: 'M10 10 h20 v20 z', easing: { kind: 'linear' } },
        { id: 'k1', time: 1000, value: 'M10 10 h30 v30 z', easing: { kind: 'linear' } },
      ],
    }
    useDocumentStore.getState().replaceProject(projectWith([path], [track]), true)
  })

  it('rewrites the base value and every pathD keyframe into absolute commands', () => {
    const command = NormalizePathCommand('curve')
    expect(command).not.toBeNull()
    useDocumentStore.getState().execute(command!)

    const project = useDocumentStore.getState().project
    const base = (project.nodes.curve as PathNode).d
    const values = project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))
    expect(base).toBe('M10 10 L30 10 L30 30 Z')
    expect(values).toEqual(['M10 10 L30 10 L30 30 Z', 'M10 10 L40 10 L40 40 Z'])
    expect(values.every((value) => !/[a-z]/.test(value))).toBe(true)
    expect(new Set([base, ...values].map(signatureOf)).size).toBe(1)
  })

  it('returns null when the base value and every keyframe are already normalized', () => {
    useDocumentStore.getState().execute(NormalizePathCommand('curve')!)

    expect(NormalizePathCommand('curve')).toBeNull()
  })

  it('returns null for a node that is not a path', () => {
    useDocumentStore.getState().replaceProject(projectWith([createRect({ id: 'box' })]), true)

    expect(NormalizePathCommand('box')).toBeNull()
    expect(NormalizePathCommand('missing')).toBeNull()
  })

  it('leaves unparsable data untouched', () => {
    useDocumentStore.getState().replaceProject(
      projectWith([createPath({ id: 'curve', d: 'not path data' })]),
      true,
    )

    expect(NormalizePathCommand('curve')).toBeNull()
    expect((useDocumentStore.getState().project.nodes.curve as PathNode).d).toBe('not path data')
  })

  it('does not create a keyframe at the playhead', () => {
    useDocumentStore.getState().execute(NormalizePathCommand('curve')!)

    expect(useDocumentStore.getState().project.tracks[0].keyframes).toHaveLength(2)
  })
})
