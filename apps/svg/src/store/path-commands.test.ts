// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { parseEditablePath, pathStructureSignature } from '../engine/path-edit'
import { sampleProject } from '../engine/sample'
import { shapeToPathData } from '../engine/to-path'
import { createPath, createRect, createShape, createText } from '../model/factories'
import type { AnimTrack, PathNode, Project, SceneNode, ShapeNode } from '../model/types'
import {
  ApplyPathStructureCommand,
  ConvertToPathCommand,
  NormalizePathCommand,
} from './path-commands'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

function projectWith(nodes: SceneNode[], tracks: AnimTrack[] = []): Project {
  return {
    schema: 1,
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
    editor.document.replaceProject(projectWith([rect], [track]), true)

    const command = ConvertToPathCommand(editor.document.project, ['box'])
    expect(command).not.toBeNull()
    editor.document.execute(command!)

    const project = editor.document.project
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

  it('keeps effects, blend, markers and the bone a gallery shape had', () => {
    const star: ShapeNode = {
      ...createShape({ id: 'star', shapeId: 'star-5', width: 10, height: 10, d: 'M0 0H10V10Z' }),
      boneId: 'arm',
      blur: 2,
      shadow: { x: 1, y: 2, blur: 3, color: '#000000', opacity: 0.5 },
      blend: 'multiply',
      markerEnd: 'arrow',
    }
    editor.document.replaceProject(projectWith([star]), true)
    editor.document.execute(ConvertToPathCommand(editor.document.project, ['star'])!)
    const converted = editor.document.project.nodes.star!
    const { shapeId: _id, width: _w, height: _h, adjust: _a, type: _t, ...kept } = star
    expect(converted).toEqual({ ...kept, type: 'path', d: star.d })
  })

  it('undo restores the original shape', () => {
    const rect = createRect({ id: 'box', width: 40, height: 20 })
    editor.document.replaceProject(projectWith([rect]), true)

    editor.document.execute(ConvertToPathCommand(editor.document.project, ['box'])!)
    editor.document.undo()

    expect(editor.document.project.nodes.box).toEqual(rect)
  })

  it('converts every convertible node of the selection in one command', () => {
    const rect = createRect({ id: 'box', width: 10, height: 10 })
    const text = createText({ id: 'label', text: 'hi' })
    const path = createPath({ id: 'curve', d: 'M0 0 L10 10' })
    editor.document.replaceProject(projectWith([rect, text, path]), true)

    editor.document.execute(
      ConvertToPathCommand(editor.document.project, ['box', 'label', 'curve'])!,
    )

    const project = editor.document.project
    expect(project.nodes.box.type).toBe('path')
    expect(project.nodes.label.type).toBe('text')
    expect((project.nodes.curve as PathNode).d).toBe('M0 0 L10 10')
    expect(editor.document.canUndo()).toBe(true)
    editor.document.undo()
    expect(editor.document.project.nodes.box.type).toBe('rect')
  })

  it('returns null when nothing in the selection is convertible', () => {
    const text = createText({ id: 'label', text: 'hi' })
    const path = createPath({ id: 'curve', d: 'M0 0 L10 10' })
    editor.document.replaceProject(projectWith([text, path]), true)

    expect(ConvertToPathCommand(editor.document.project, ['label', 'curve', 'missing'])).toBeNull()
    expect(ConvertToPathCommand(editor.document.project, [])).toBeNull()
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
    editor.document.replaceProject(projectWith([path], [track]), true)
  })

  it('rewrites the base value and every pathD keyframe into absolute commands', () => {
    const command = NormalizePathCommand(editor.document.project, 'curve')
    expect(command).not.toBeNull()
    editor.document.execute(command!)

    const project = editor.document.project
    const base = (project.nodes.curve as PathNode).d
    const values = project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))
    expect(base).toBe('M10 10 L30 10 L30 30 Z')
    expect(values).toEqual(['M10 10 L30 10 L30 30 Z', 'M10 10 L40 10 L40 40 Z'])
    expect(values.every((value) => !/[a-z]/.test(value))).toBe(true)
    expect(new Set([base, ...values].map(signatureOf)).size).toBe(1)
  })

  it('returns null when the base value and every keyframe are already normalized', () => {
    editor.document.execute(NormalizePathCommand(editor.document.project, 'curve')!)

    expect(NormalizePathCommand(editor.document.project, 'curve')).toBeNull()
  })

  it('returns null for a node that is not a path', () => {
    editor.document.replaceProject(projectWith([createRect({ id: 'box' })]), true)

    expect(NormalizePathCommand(editor.document.project, 'box')).toBeNull()
    expect(NormalizePathCommand(editor.document.project, 'missing')).toBeNull()
  })

  it('leaves unparsable data untouched', () => {
    editor.document.replaceProject(
      projectWith([createPath({ id: 'curve', d: 'not path data' })]),
      true,
    )

    expect(NormalizePathCommand(editor.document.project, 'curve')).toBeNull()
    expect((editor.document.project.nodes.curve as PathNode).d).toBe('not path data')
  })

  it('does not create a keyframe at the playhead', () => {
    editor.document.execute(NormalizePathCommand(editor.document.project, 'curve')!)

    expect(editor.document.project.tracks[0].keyframes).toHaveLength(2)
  })
})

describe('ApplyPathStructureCommand', () => {
  const compatible = 'M0 0 L100 0 L100 100'
  const wider = 'M0 0 L200 0 L200 200'

  function morphingPathFrom(base: string, keyframeValues: string[]): void {
    const path = createPath({ id: 'curve', d: base })
    const track: AnimTrack = {
      id: 'track-d',
      nodeId: 'curve',
      property: 'pathD',
      keyframes: keyframeValues.map((value, index) => ({
        id: `k${index}`,
        time: index * 1000,
        value,
        easing: { kind: 'linear' as const },
      })),
    }
    editor.document.replaceProject(projectWith([path], [track]), true)
  }

  function morphingPath(keyframeValues: string[]): void {
    morphingPathFrom(compatible, keyframeValues)
  }

  beforeEach(() => {
    // The playhead sits between the keyframes with auto-key armed: a structural
    // command must still rewrite every keyframe instead of creating one here.
    Object.assign(editor.playback, { currentTime: 500, playing: false })
    Object.assign(editor.timeline, { autoKey: true })
    morphingPath([compatible, wider])
  })

  it('inserts an anchor into the base value and every compatible keyframe', () => {
    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'insert',
      subpath: 0,
      segment: 0,
      t: 0.5,
    })
    expect(result).not.toBeNull()
    expect(result!.skippedKeyframes).toBe(0)

    editor.document.execute(result!.command)

    const project = editor.document.project
    const base = (project.nodes.curve as PathNode).d
    const values = project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))
    expect(base).toBe('M0 0 L50 0 L100 0 L100 100')
    expect(values).toEqual(['M0 0 L50 0 L100 0 L100 100', 'M0 0 L100 0 L200 0 L200 200'])
    expect(new Set([base, ...values].map(signatureOf)).size).toBe(1)
    // No keyframe was created at the playhead, and the morph still interpolates.
    expect(project.tracks[0].keyframes).toHaveLength(2)
    expect(sampleProject(project, 500).get('curve')?.pathD).toBe('M0 0 L75 0 L150 0 L150 150')
  })

  it('leaves keyframes with a different structure untouched and counts them', () => {
    morphingPath([compatible, 'M0 0 L10 0 L20 0 L30 30'])

    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'delete',
      refs: [{ subpath: 0, index: 1 }],
    })
    expect(result!.skippedKeyframes).toBe(1)

    editor.document.execute(result!.command)

    const project = editor.document.project
    expect((project.nodes.curve as PathNode).d).toBe('M0 0 L100 100')
    expect(project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))).toEqual([
      'M0 0 L100 100',
      'M0 0 L10 0 L20 0 L30 30',
    ])
  })

  it('removes the node when a delete empties the path', () => {
    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'delete',
      refs: [
        { subpath: 0, index: 0 },
        { subpath: 0, index: 1 },
        { subpath: 0, index: 2 },
      ],
    })
    expect(result!.skippedKeyframes).toBe(0)

    editor.document.execute(result!.command)

    const project = editor.document.project
    expect(project.nodes.curve).toBeUndefined()
    expect(project.rootIds).toEqual([])
    expect(project.tracks).toEqual([])
    editor.document.undo()
    expect((editor.document.project.nodes.curve as PathNode).d).toBe(compatible)
  })

  it('closes a subpath in the base value and every compatible keyframe', () => {
    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'setClosed',
      subpath: 0,
      closed: true,
    })

    editor.document.execute(result!.command)

    const project = editor.document.project
    const base = (project.nodes.curve as PathNode).d
    expect(base).toBe('M0 0 L100 0 L100 100 Z')
    expect(project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))).toEqual([
      'M0 0 L100 0 L100 100 Z',
      'M0 0 L200 0 L200 200 Z',
    ])
    expect(
      new Set(
        [base, ...project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))].map(
          signatureOf,
        ),
      ).size,
    ).toBe(1)
  })

  it('turns corner anchors into smooth ones on the base value and the keyframes', () => {
    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'setKind',
      refs: [{ subpath: 0, index: 1 }],
      anchorKind: 'smooth',
    })
    expect(result!.skippedKeyframes).toBe(0)

    editor.document.execute(result!.command)

    const project = editor.document.project
    const base = (project.nodes.curve as PathNode).d
    expect(signatureOf(base)).toBe('MCC')
    expect(
      project.tracks[0].keyframes.map((keyframe) => signatureOf(String(keyframe.value))),
    ).toEqual(['MCC', 'MCC'])
  })

  it('propagates a compatible delete to every keyframe', () => {
    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'delete',
      refs: [{ subpath: 0, index: 1 }],
    })
    expect(result!.skippedKeyframes).toBe(0)

    editor.document.execute(result!.command)

    const project = editor.document.project
    expect((project.nodes.curve as PathNode).d).toBe('M0 0 L100 100')
    expect(project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))).toEqual([
      'M0 0 L100 100',
      'M0 0 L200 200',
    ])
  })

  it('skips a keyframe whose deleted join keeps a different handle than the base', () => {
    // Both start as "MCL", but the surviving outer handles differ: joining the
    // neighbours leaves the base straight and the keyframe curved.
    morphingPathFrom('M0 0 C0 0 50 0 100 0 L100 100', [
      'M0 0 C0 0 50 0 100 0 L100 100',
      'M0 0 C30 0 100 0 100 0 L100 100',
    ])

    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'delete',
      refs: [{ subpath: 0, index: 1 }],
    })
    expect(result!.skippedKeyframes).toBe(1)

    editor.document.execute(result!.command)

    const project = editor.document.project
    expect(signatureOf((project.nodes.curve as PathNode).d)).toBe('ML')
    expect(project.tracks[0].keyframes.map((keyframe) => String(keyframe.value))).toEqual([
      'M0 0 L100 100',
      'M0 0 C30 0 100 0 100 0 L100 100',
    ])
  })

  it('skips a keyframe where a smooth kind creates no handle', () => {
    // "MLL" on both sides, but the keyframe's previous anchor coincides with the
    // edited one, so no incoming handle is created and the structures diverge.
    morphingPathFrom('M0 0 L10 0 L20 0', ['M0 0 L10 0 L20 0', 'M0 0 L0 0 L20 0'])

    const result = ApplyPathStructureCommand(editor.document.project, 'curve', {
      kind: 'setKind',
      refs: [{ subpath: 0, index: 1 }],
      anchorKind: 'smooth',
    })
    expect(result!.skippedKeyframes).toBe(1)

    editor.document.execute(result!.command)

    const project = editor.document.project
    expect(signatureOf((project.nodes.curve as PathNode).d)).toBe('MCC')
    // The compatible keyframe follows, the coincident one keeps its own data.
    expect(signatureOf(String(project.tracks[0].keyframes[0].value))).toBe('MCC')
    expect(String(project.tracks[0].keyframes[1].value)).toBe('M0 0 L0 0 L20 0')
  })

  it('returns null for a node whose path data cannot be parsed', () => {
    editor.document.replaceProject(
      projectWith([createPath({ id: 'curve', d: 'not path data' }), createRect({ id: 'box' })]),
      true,
    )

    expect(
      ApplyPathStructureCommand(editor.document.project, 'curve', { kind: 'delete', refs: [] }),
    ).toBeNull()
    expect(
      ApplyPathStructureCommand(editor.document.project, 'box', { kind: 'delete', refs: [] }),
    ).toBeNull()
    expect(
      ApplyPathStructureCommand(editor.document.project, 'missing', { kind: 'delete', refs: [] }),
    ).toBeNull()
  })
})
