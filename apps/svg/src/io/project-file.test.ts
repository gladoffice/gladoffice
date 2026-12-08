// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDefaultProject, createForeign, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { bone, boneTrack, group, makeProject, rect } from '../bones/testing'
import { deserializeProject, serializeProject } from './project-file'

/** A project file as this editor wrote it before bones existed. */
const FILE_WITHOUT_BONES =
  '{"format":"glad-svg","schema":1,"id":"p","name":"Walk","width":320,"height":240,"background":"#ffffff","fps":30,"duration":2000,' +
  '"nodes":{"g":{"id":"g","name":"Group","visible":true,"locked":false,"opacity":1,' +
  '"transform":{"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"anchorX":0,"anchorY":0},' +
  '"fill":{"kind":"none"},"stroke":null,"type":"group","children":["box"]},' +
  '"box":{"id":"box","name":"Box","visible":true,"locked":false,"opacity":0.5,' +
  '"transform":{"x":1,"y":2,"rotation":3,"scaleX":1,"scaleY":1,"anchorX":5,"anchorY":5,"skewX":10},' +
  '"fill":{"kind":"solid","color":"#123456"},"stroke":null,"type":"rect","width":10,"height":20,"rx":0}},' +
  '"rootIds":["g"],"tracks":[{"id":"t","nodeId":"box","property":"x","keyframes":[' +
  '{"id":"k","time":0,"value":1,"easing":{"kind":"linear"}},' +
  '{"id":"l","time":1000,"value":9,"easing":{"kind":"preset","name":"easeOutQuad"}}]}]}'

function rigged() {
  return makeProject({
    bones: [
      bone('hip', null, 100, 100, 10, 40),
      bone('knee', 'hip', 40, 0, 20, 30),
      bone('foot', null, 150, 160),
    ],
    nodes: [
      rect('thigh', { x: 100, y: 90 }, 'hip'),
      rect('shin', { x: 140, y: 95 }, 'knee'),
      rect('free', {}),
    ],
    tracks: [
      boneTrack('hip', 'rotation', [
        [0, 10],
        [1000, 40],
      ]),
      boneTrack('foot', 'x', [
        [0, 150],
        [500, 170],
      ]),
    ],
    ik: [{ id: 'leg', name: 'knee IK', boneIds: ['hip', 'knee'], targetId: 'foot', bend: -1 }],
  })
}

describe('project files', () => {
  it('serializes and restores a complete versioned project', () => {
    const project = createDefaultProject()
    const serialized = serializeProject(project)
    const restored = deserializeProject(serialized)
    expect(restored.warnings).toEqual([])
    expect(JSON.parse(serializeProject(restored.project))).toEqual(JSON.parse(serialized))
  })

  it('drops and warns for unknown fields', () => {
    const project = createDefaultProject()
    const value = JSON.parse(serializeProject(project)) as Record<string, unknown>
    value.futureProjectSetting = true
    const nodes = value.nodes as Record<string, Record<string, unknown>>
    nodes[project.rootIds[0]].futureNodeSetting = 'future'

    const restored = deserializeProject(JSON.stringify(value))
    expect(restored.warnings).toHaveLength(2)
    expect(restored.warnings.every((warning) => warning.includes('Ignored unknown field'))).toBe(
      true,
    )
    expect('futureProjectSetting' in restored.project).toBe(false)
    expect('futureNodeSetting' in restored.project.nodes[project.rootIds[0]]).toBe(false)
  })

  it('a radial gradient in a project file reads back', () => {
    const stops = [
      { offset: 0, color: '#ffffff', opacity: 1 },
      { offset: 1, color: '#000000', opacity: 0.5, swatch: 'ink' },
    ]
    const project = {
      ...createDefaultProject(),
      nodes: {
        ball: createRect({
          id: 'ball',
          fill: { kind: 'radial-gradient', center: { x: 5, y: 6 }, radius: 7, stops },
          stroke: {
            paint: {
              kind: 'radial-gradient',
              center: { x: 1, y: 2 },
              radius: 3,
              focal: { x: 0, y: 1 },
              stops,
            },
            width: 1,
            cap: 'butt',
            join: 'miter',
            dash: [],
            dashOffset: 0,
          },
        }),
      },
      rootIds: ['ball'],
    } satisfies Project
    const restored = deserializeProject(serializeProject(project))
    expect(restored.warnings).toEqual([])
    expect(restored.project.nodes.ball).toEqual(project.nodes.ball)
    const broken = serializeProject(project).replace('"radius":7', '"radius":0')
    expect(() => deserializeProject(broken)).toThrow(/radius/)
  })

  it('loads a v1 file that has none of the new fields', () => {
    const legacy = {
      version: 1,
      id: 'legacy',
      name: 'Legacy',
      width: 320,
      height: 240,
      background: '#ffffff',
      fps: 30,
      duration: 2000,
      nodes: {
        box: {
          id: 'box',
          type: 'rect',
          name: 'Box',
          visible: true,
          locked: false,
          opacity: 1,
          transform: { x: 1, y: 2, rotation: 3, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 },
          fill: { kind: 'solid', color: '#123456' },
          stroke: null,
          width: 10,
          height: 20,
          rx: 0,
        },
      },
      rootIds: ['box'],
      tracks: [],
    }

    const restored = deserializeProject(JSON.stringify(legacy))
    expect(restored.warnings).toEqual([])
    const { version, ...model } = legacy
    expect(restored.project).toEqual({ schema: version, ...model })
    expect('skewX' in restored.project.nodes.box.transform).toBe(false)
    expect('preserved' in restored.project).toBe(false)
  })

  it('round-trips skew, preserved attributes, foreign nodes and the preserved document', () => {
    const rect = createRect({
      id: 'rect',
      name: 'Skewed',
      transform: { x: 10, y: 20, skewX: 26.5651 },
      attrs: { id: 'special', 'clip-path': 'url(#clipA)' },
      preservedChildren: '<title>Kept</title>',
    })
    const foreign = createForeign({
      id: 'use',
      name: 'Reused',
      tag: 'use',
      markup: '<use href="#special" x="50"/>',
      bbox: { x: 1, y: 2, width: 30, height: 40 },
    })
    const project: Project = {
      schema: 1,
      id: 'preserved',
      name: 'Preserved',
      width: 200,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [rect.id]: rect, [foreign.id]: foreign },
      rootIds: [rect.id, foreign.id],
      tracks: [],
      preserved: {
        rootAttributes: { 'xmlns:inkscape': 'http://www.inkscape.org/namespaces/inkscape' },
        head: ['<title>Doc</title>', '<metadata>x</metadata>'],
        defs: '<clipPath id="clipA"><rect width="5" height="5"/></clipPath>',
      },
    }

    const restored = deserializeProject(serializeProject(project))
    expect(restored.warnings).toEqual([])
    expect(restored.project).toEqual(project)
  })

  it('refuses a group that contains itself, directly or through its descendants (review 2026-12-05)', () => {
    const project = makeProject({
      bones: [bone('arm', null, 0, 0, 0, 50)],
      nodes: [group('box', ['inner'], {}), group('inner', ['part'], {}), rect('part', {}, 'arm')],
      rootIds: ['box'],
    })
    const value = JSON.parse(serializeProject(project)) as {
      nodes: Record<string, { children?: string[] }>
    }
    const withChildren = (id: string, children: string[]) =>
      JSON.stringify({
        ...value,
        nodes: { ...value.nodes, [id]: { ...value.nodes[id], children } },
      })
    expect(() => deserializeProject(withChildren('box', ['box', 'inner']))).toThrow(
      /contains itself/,
    )
    expect(() => deserializeProject(withChildren('inner', ['part', 'box']))).toThrow(
      /contains itself/,
    )
    expect(() => deserializeProject(JSON.stringify(value))).not.toThrow()
  })

  it('rejects malformed new fields', () => {
    const base = JSON.parse(serializeProject(createDefaultProject())) as Record<string, unknown>
    const nodes = base.nodes as Record<string, Record<string, unknown>>
    const firstId = (base.rootIds as string[])[0]
    const withNode = (patch: Record<string, unknown>) =>
      JSON.stringify({
        ...base,
        nodes: { ...nodes, [firstId]: { ...nodes[firstId], ...patch } },
      })

    expect(() => deserializeProject(withNode({ attrs: { id: 4 } }))).toThrow(
      /attrs.id must be a string/,
    )
    expect(() => deserializeProject(withNode({ preservedChildren: 12 }))).toThrow(
      /preservedChildren must be a string/,
    )
    expect(() =>
      deserializeProject(
        withNode({ transform: { ...(nodes[firstId].transform as object), skewX: 'a' } }),
      ),
    ).toThrow(/skewX must be a finite number/)
    expect(() =>
      deserializeProject(
        JSON.stringify({
          ...base,
          nodes: {
            ...nodes,
            foreign: {
              id: 'foreign',
              type: 'foreign',
              name: 'Foreign',
              visible: true,
              locked: false,
              opacity: 1,
              transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 },
              fill: { kind: 'none' },
              stroke: null,
              tag: 'use',
              bbox: null,
            },
          },
          rootIds: [...(base.rootIds as string[]), 'foreign'],
        }),
      ),
    ).toThrow(/markup must be a string/)
    expect(() =>
      deserializeProject(
        JSON.stringify({
          ...base,
          nodes: {
            ...nodes,
            foreign: {
              id: 'foreign',
              type: 'foreign',
              name: 'Foreign',
              visible: true,
              locked: false,
              opacity: 1,
              transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 },
              fill: { kind: 'none' },
              stroke: null,
              tag: 'use',
              markup: '<use/>',
              bbox: { x: 0, y: 0, height: 4 },
            },
          },
          rootIds: [...(base.rootIds as string[]), 'foreign'],
        }),
      ),
    ).toThrow(/bbox.width must be a finite number/)
    expect(() =>
      deserializeProject(
        JSON.stringify({ ...base, preserved: { rootAttributes: {}, head: 'x', defs: '' } }),
      ),
    ).toThrow(/preserved.head must be an array/)
  })

  it('sanitises markup and preserved definitions on load', () => {
    const project = createDefaultProject()
    const foreign = createForeign({
      id: 'foreign',
      name: 'Foreign',
      tag: 'g',
      markup: '<g onclick="alert(1)"><script>alert(2)</script><rect width="2" height="2"/></g>',
    })
    const hostile: Project = {
      ...project,
      nodes: { ...project.nodes, [foreign.id]: foreign },
      rootIds: [...project.rootIds, foreign.id],
      preserved: {
        rootAttributes: {},
        head: ['<script>keep()</script>'],
        defs: '<clipPath id="c" onload="alert(3)"><rect width="1" height="1"/></clipPath>',
      },
    }

    const restored = deserializeProject(serializeProject(hostile))
    const loaded = restored.project.nodes.foreign
    expect(loaded.type === 'foreign' && loaded.markup).not.toContain('script')
    expect(loaded.type === 'foreign' && loaded.markup).not.toContain('onclick')
    expect(restored.project.preserved?.defs).not.toContain('onload')
    // preserved.head is never rendered, so it keeps its script.
    expect(restored.project.preserved?.head).toEqual(['<script>keep()</script>'])
    expect(
      restored.warningMessages.filter((message) => message.key === 'io.svg.scriptStripped'),
    ).toHaveLength(2)
  })

  it('drops unsafe attrs entries on load', () => {
    const project = createDefaultProject()
    const rect = createRect({
      id: 'rect',
      name: 'Rect',
      attrs: {
        id: 'kept',
        onclick: 'alert(1)',
        ONLOAD: 'alert(2)',
        'xlink:href': 'java\nscript:alert(3)',
        href: '#safe',
      },
    })
    const hostile: Project = {
      ...project,
      nodes: { ...project.nodes, [rect.id]: rect },
      rootIds: [...project.rootIds, rect.id],
    }

    const restored = deserializeProject(serializeProject(hostile))
    expect(restored.project.nodes.rect.attrs).toEqual({ id: 'kept', href: '#safe' })
    expect(
      restored.warningMessages.filter((message) => message.key === 'io.svg.scriptStripped'),
    ).toHaveLength(1)
  })

  it('bones, attachments, IK and bone tracks survive save and reopen', () => {
    const project = rigged()
    const restored = deserializeProject(serializeProject(project))
    expect(restored.warnings).toEqual([])
    expect(restored.project).toEqual(project)
  })

  it('IK mix and softness survive save and reopen and are written only when set', () => {
    const plain = serializeProject(rigged())
    expect(plain).not.toMatch(/"mix"|"softness"|ikMix|ikBend/)
    // explicit defaults are dropped on reading, so the next save writes the same bytes
    const explicit = JSON.parse(plain) as Record<string, any>
    Object.assign(explicit.ik[0], { mix: 1, softness: 0 })
    const reopened = (text: string) => serializeProject(deserializeProject(text).project)
    expect(reopened(JSON.stringify(explicit))).toBe(reopened(plain))
    const project = rigged()
    project.ik = [{ ...project.ik![0]!, mix: 0.25, softness: 4 }]
    project.tracks.push(
      boneTrack('knee', 'ikMix', [
        [0, 1],
        [500, 0],
      ]),
      boneTrack('knee', 'ikBend', [[0, 1]]),
    )
    const restored = deserializeProject(serializeProject(project))
    expect(restored.warnings).toEqual([])
    expect(restored.project).toEqual(project)
  })

  it('a malformed IK mix or softness drops the constraint; IK tracks on a node or a bone ending no chain are dropped', () => {
    for (const bad of [{ mix: 1.5 }, { mix: -0.1 }, { softness: -1 }, { mix: 'half' }]) {
      const value = JSON.parse(serializeProject(rigged())) as Record<string, any>
      Object.assign(value.ik[0], bad)
      const { project, warningMessages } = deserializeProject(JSON.stringify(value))
      expect(project.ik).toEqual([])
      expect(warningMessages).toContainEqual({
        key: 'bones.load.malformedIkConstraint',
        vars: { index: 0 },
      })
    }
    const value = JSON.parse(serializeProject(rigged())) as Record<string, any>
    value.tracks.push(
      boneTrack('hip', 'ikMix', [[0, 0]]), // the chain's first bone, not its last
      { ...boneTrack('free', 'ikBend', [[0, 1]]), boneId: undefined, nodeId: 'free' },
      boneTrack('knee', 'ikMix', [[0, 0]]),
    )
    const { project } = deserializeProject(JSON.stringify(value))
    expect(
      project.tracks.map((track) => `${track.boneId ?? track.nodeId} ${track.property}`),
    ).toEqual(['hip rotation', 'foot x', 'knee ikMix'])
  })

  it('a file without bones saves the same bytes as before', () => {
    const restored = deserializeProject(FILE_WITHOUT_BONES)
    expect(restored.warnings).toEqual([])
    expect('bones' in restored.project || 'ik' in restored.project).toBe(false)
    expect(serializeProject(restored.project)).toBe(FILE_WITHOUT_BONES)
  })

  it('drops unknown bone references and breaks parent cycles without throwing', () => {
    const value = JSON.parse(serializeProject(rigged())) as Record<string, any>
    value.bones.hip.parentId = 'knee'
    value.bones.foot.parentId = 'ghost'
    value.bones.broken = {
      id: 'broken',
      name: 'x',
      parentId: null,
      x: 'no',
      y: 0,
      rotation: 0,
      length: 0,
    }
    value.nodes.free.boneId = 'ghost'
    value.nodes.thigh.boneId = 7
    value.tracks.push(boneTrack('ghost', 'x', [[0, 1]]), boneTrack('knee', 'opacity', [[0, 1]]))
    value.ik.push({ id: 'again', name: 'again', boneIds: ['knee'], targetId: 'foot', bend: 1 })
    value.ik.push({ id: 'lost', name: 'lost', boneIds: ['ghost'], targetId: 'foot', bend: 1 })
    value.boneOrder.push('ghost', 'hip')

    const { project } = deserializeProject(JSON.stringify(value))
    expect(Object.keys(project.bones!).sort()).toEqual(['foot', 'hip', 'knee'])
    expect(project.bones!.foot.parentId).toBeNull()
    // hip → knee → hip: one link of the cycle becomes a root.
    const roots = ['hip', 'knee'].filter((id) => project.bones![id].parentId === null)
    expect(roots).toHaveLength(1)
    expect(project.nodes.free.boneId).toBeUndefined()
    expect(project.nodes.thigh.boneId).toBeUndefined()
    expect(project.nodes.shin.boneId).toBe('knee')
    expect(project.tracks.map((track) => track.boneId)).toEqual(['hip', 'foot'])
    expect(project.ik!.map((constraint) => constraint.id)).toEqual(['leg'])
    expect(project.boneOrder).toEqual(['hip', 'knee', 'foot'])

    expect(() => deserializeProject(JSON.stringify({ ...value, bones: 5, ik: 'x' }))).not.toThrow()
  })

  it('malformed bones and IK warn with translatable messages', () => {
    const value = JSON.parse(serializeProject(rigged())) as Record<string, any>
    value.bones.broken = { id: 'broken', name: 'x', parentId: null, x: 'no', y: 0, rotation: 0 }
    value.ik.push({ id: 'bad', name: 'bad', boneIds: [], targetId: 'foot', bend: 1 })
    const keyed = (text: string) =>
      deserializeProject(text).warningMessages.filter((item) => item.key.startsWith('bones.'))
    expect(keyed(JSON.stringify(value))).toEqual([
      { key: 'bones.load.malformedBone', vars: { id: 'broken' } },
      { key: 'bones.load.malformedIkConstraint', vars: { index: 1 } },
    ])
    expect(keyed(JSON.stringify({ ...value, bones: 5, ik: 'x' }))).toEqual([
      { key: 'bones.load.malformedBones' },
      { key: 'bones.load.malformedIk' },
    ])
  })

  it('throws friendly errors for corrupt JSON and wrong shapes', () => {
    expect(() => deserializeProject('{broken')).toThrow(
      'Unable to open project: the file is not valid JSON.',
    )
    expect(() => deserializeProject('[]')).toThrow(/Unable to open project/)
    expect(() => deserializeProject('{"format":"different","schema":1}')).toThrow(/format/)
    expect(() => deserializeProject('{"version":1}')).toThrow(/Unable to open project/)
  })
})
