// SPDX-License-Identifier: Apache-2.0
import { SHAPE_ID_NOTE } from '@gladoffice/artboard/data/shape-id-note'
import { readGuide } from '@gladoffice/platform/op-catalog'
import { describe, expect, it } from 'vitest'
import { poseAt } from '../bones/pose'
import { getNodeWorldBBox } from '../model/geometry'
import { createBlankProject } from '../model/factories'
import { MAX_LEVELS } from '../model/levels'
import type { Project } from '../model/types'
import {
  applySvgOps,
  applySvgOpsWith,
  SVG_OP_NAMES,
  svgChanges,
  svgGuide,
  svgOpCatalogBody,
  type SvgOpsResult,
} from './svg-ops'
import { describeSvgObject } from './describe'

const blank = (): Project => createBlankProject()

function ok(result: SvgOpsResult): Project {
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}
const run = (project: Project, ops: unknown[]) => ok(applySvgOpsWith(project, ops))

describe('svg op catalog', () => {
  it('every svg op has a schema, a description and a guide group', () => {
    const catalog = svgOpCatalogBody()
    expect(catalog.domain).toBe('svg')
    const groups = catalog.groups.map((group) => group.name)
    expect(groups).toEqual(['shapes', 'style', 'arrange', 'path', 'animate', 'bones', 'document'])
    expect(catalog.ops.map((entry) => entry.op)).toEqual(SVG_OP_NAMES)
    const topics = svgGuide(SHAPE_ID_NOTE)
    for (const entry of catalog.ops) {
      expect(entry.note, entry.op).toMatch(/\w/)
      expect(entry.schema?.type, entry.op).toBe('object')
      expect(entry.schema?.properties?.op, entry.op).toEqual({ const: entry.op })
      expect(groups, entry.op).toContain(entry.group)
      const group = catalog.groups.find((candidate) => candidate.name === entry.group)!
      expect(group.ops, entry.op).toContain(entry.op)
      // the group's guide topic spells out the op's fields
      const topic = readGuide(topics, { topic: entry.group })
      expect(topic.isError, entry.op).toBeUndefined()
      expect(topic.output, entry.op).toContain(`${entry.op}: ${entry.note}`)
    }
    // every op is in exactly one group
    expect(catalog.groups.flatMap((group) => group.ops).sort()).toEqual([...SVG_OP_NAMES].sort())
    // each topic says how to use its ops, not only their fields
    for (const name of groups) expect(readGuide(topics, { topic: name }).output).toContain('How to')
    expect(readGuide(topics, { topic: 'bone' })).toMatchObject({ isError: true })
    expect(readGuide(topics, { topic: 'bone' }).output).toContain('did you mean "bones"')
  })

  it('a rejected op names its index and usage and changes nothing', async () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'box', x: 10, y: 10, width: 50, height: 40 },
    ])
    const ops = [
      { op: 'setStyle', ids: ['box'], fill: '#ff0000' },
      { op: 'addRect', id: 'other', x: 0, y: 0, widht: 10, height: 10 },
    ]
    const result = await applySvgOps(project, ops)
    expect(result).toEqual({
      failure: expect.objectContaining({
        index: 1,
        op: 'addRect',
        reason: 'unknown_field',
        field: 'widht',
        did_you_mean: 'width',
        usage: expect.stringMatching(/^Usage: addRect \{.*width.*\} \(fields: guide shapes\)$/),
      }),
    })
    // nothing of the batch is in the project
    expect(project.nodes.box!.fill).toEqual({ kind: 'solid', color: '#4f8cff' })
    expect(project.nodes.other).toBeUndefined()

    const unknown = applySvgOpsWith(project, [{ op: 'adRect', x: 0 }])
    expect(unknown).toEqual({
      failure: expect.objectContaining({ index: 0, reason: 'unknown_op', did_you_mean: 'addRect' }),
    })
    const missing = applySvgOpsWith(project, [{ op: 'remove', ids: ['boks'] }])
    expect(missing).toEqual({
      failure: expect.objectContaining({ reason: 'target_not_found', did_you_mean: 'box' }),
    })
    const wrongType = applySvgOpsWith(project, [{ op: 'update', id: 'box', x2: 4 }])
    expect('failure' in wrongType && wrongType.failure.error).toMatch(
      /x2 does not apply to a rect \(its fields: width, height, rx, ry\)/,
    )
  })

  it('shapes: adds every kind, updates, duplicates, orders, groups and removes layers', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    let project = run(blank(), [
      { op: 'addRect', id: 'r', x: 10, y: 20, width: 100, height: 50, rx: 4 },
      { op: 'addEllipse', id: 'e', cx: 200, cy: 100, rx: 30, ry: 30 },
      { op: 'addLine', id: 'l', x1: 0, y1: 0, x2: 50, y2: 50 },
      {
        op: 'addPolygon',
        id: 'p',
        points: [
          { x: 100, y: 100 },
          { x: 140, y: 100 },
          { x: 120, y: 60 },
        ],
      },
      { op: 'addPath', d: 'M0 0 L10 10', x: 5 },
      { op: 'addText', id: 't', text: 'Hi', x: 10, y: 300, align: 'middle' },
      { op: 'addImage', id: 'i', href: png, x: 0, y: 0, width: 20, height: 20 },
      { op: 'addGroup', id: 'g' },
    ])
    // each new layer goes on top, and a path without an id gets a free one
    expect(project.rootIds).toEqual(['r', 'e', 'l', 'p', 'path1', 't', 'i', 'g'])
    expect(project.nodes.l).toMatchObject({ type: 'line', x2: 50, y2: 50, fill: { kind: 'none' } })
    expect(project.nodes.p).toMatchObject({
      transform: { x: 100, y: 60, anchorX: 20, anchorY: 20 },
      points: [
        { x: 0, y: 40 },
        { x: 40, y: 40 },
        { x: 20, y: 0 },
      ],
    })
    expect(project.nodes.t).toMatchObject({ textAnchor: 'middle' })
    // an ellipse is placed by its centre and radii
    expect(project.nodes.e).toMatchObject({ type: 'ellipse', rx: 30, ry: 30 })
    expect(getNodeWorldBBox(project, 'e')).toMatchObject({ x: 170, y: 70, width: 60, height: 60 })

    project = run(project, [
      { op: 'update', id: 'r', width: 120 },
      { op: 'update', id: 'l', x2: 80 },
      { op: 'rename', id: 'r', name: 'Card' },
      { op: 'duplicate', id: 'r', newId: 'r2', dx: 5, dy: 0 },
      { op: 'setHidden', ids: ['e'], hidden: true },
      { op: 'setLocked', ids: ['t'], locked: true },
      { op: 'moveInto', ids: ['r', 'r2'], parent: 'g' },
      { op: 'reorder', id: 'r2', to: 'back' },
      { op: 'group', ids: ['e', 't'], id: 'pair', name: 'Pair' },
      { op: 'ungroup', id: 'pair' },
      { op: 'remove', ids: ['i'] },
    ])
    expect(project.nodes.r).toMatchObject({ name: 'Card', width: 120 })
    expect(project.nodes.l).toMatchObject({ x2: 80, y2: 50 })
    expect(project.nodes.r2).toMatchObject({ name: 'Card copy', transform: { x: 15, y: 20 } })
    expect(project.nodes.e!.visible).toBe(false)
    expect(project.nodes.t!.locked).toBe(true)
    expect(project.nodes.g).toMatchObject({ children: ['r2', 'r'] })
    expect(project.nodes.pair).toBeUndefined()
    expect(project.nodes.i).toBeUndefined()
    // a new id may not take one in use
    expect(applySvgOpsWith(project, [{ op: 'addGroup', id: 'r' }])).toEqual({
      failure: expect.objectContaining({ error: 'the id "r" is already used' }),
    })
  })

  it('style: sets fill, gradient, stroke and opacity', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'r', x: 0, y: 0, width: 10, height: 10 },
      {
        op: 'setStyle',
        ids: ['r'],
        fill: {
          from: { x: 0, y: 0 },
          to: { x: 10, y: 0 },
          stops: [
            { offset: 1, color: '#FFFFFF' },
            { offset: 0, color: '#000000' },
          ],
        },
        stroke: { paint: '#112233', width: 3, dash: [4, 2] },
        opacity: 0.5,
      },
      { op: 'setStyle', ids: ['r'], stroke: { width: 5 } },
    ])
    expect(project.nodes.r).toMatchObject({
      opacity: 0.5,
      fill: {
        kind: 'linear-gradient',
        stops: [
          { offset: 0, color: '#000000', opacity: 1 },
          { offset: 1, color: '#ffffff', opacity: 1 },
        ],
      },
      stroke: { paint: { kind: 'solid', color: '#112233' }, width: 5, dash: [4, 2] },
    })
    expect(
      run(project, [{ op: 'setStyle', ids: ['r'], stroke: 'none' }]).nodes.r!.stroke,
    ).toBeNull()
  })

  it('setStyle takes a radial gradient fill and svg_read shows it', () => {
    const stops = [
      { offset: 1, color: '#FF6600' },
      { offset: 0, color: '#ffffff', opacity: 0.5 },
    ]
    const project = run(blank(), [
      { op: 'addEllipse', id: 'sun', cx: 100, cy: 100, rx: 40, ry: 40 },
      {
        op: 'setStyle',
        ids: ['sun'],
        fill: { type: 'radial', center: { x: 0, y: 0 }, radius: 40, stops },
        stroke: {
          paint: {
            type: 'radial',
            center: { x: 0, y: 0 },
            radius: 44,
            focal: { x: -10, y: -10 },
            stops,
          },
          width: 4,
        },
      },
    ])
    const sortedStops = [
      { offset: 0, color: '#ffffff', opacity: 0.5 },
      { offset: 1, color: '#ff6600', opacity: 1 },
    ]
    expect(project.nodes.sun!.fill).toEqual({
      kind: 'radial-gradient',
      center: { x: 0, y: 0 },
      radius: 40,
      stops: sortedStops,
    })
    expect(project.nodes.sun!.stroke?.paint).toEqual({
      kind: 'radial-gradient',
      center: { x: 0, y: 0 },
      radius: 44,
      focal: { x: -10, y: -10 },
      stops: sortedStops,
    })
    const read = describeSvgObject(project) as { layers: Array<Record<string, unknown>> }
    const sun = read.layers.find((layer) => layer.id === 'sun')!
    expect(sun.fill).toEqual({
      type: 'radial',
      center: { x: 0, y: 0 },
      radius: 40,
      stops: [
        { offset: 0, color: '#ffffff', opacity: 0.5 },
        { offset: 1, color: '#ff6600' },
      ],
    })
    expect((sun.stroke as { paint: unknown }).paint).toMatchObject({
      type: 'radial',
      focal: { x: -10, y: -10 },
    })
    // the catalog example runs
    const example = svgOpCatalogBody()
      .ops.find((entry) => entry.op === 'setStyle')!
      .examples!.map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((op) => JSON.stringify(op).includes('radial'))!
    expect(example).toBeDefined()
    run(run(blank(), [{ op: 'addEllipse', id: 'sun', cx: 0, cy: 0, rx: 9, ry: 9 }]), [
      { ...example, ids: ['sun'] },
    ])
  })

  it('a radial gradient with radius 0 is refused', () => {
    const project = run(blank(), [{ op: 'addRect', id: 'r', x: 0, y: 0, width: 10, height: 10 }])
    const stops = [
      { offset: 0, color: '#000000' },
      { offset: 1, color: '#ffffff' },
    ]
    const zero = applySvgOpsWith(project, [
      {
        op: 'setStyle',
        ids: ['r'],
        fill: { type: 'radial', center: { x: 0, y: 0 }, radius: 0, stops },
      },
    ])
    expect('failure' in zero && zero.failure.error).toMatch(/radius/)
    // a radial field misspelt is named against the radial form, not the linear one
    const misspelt = applySvgOpsWith(project, [
      {
        op: 'setStyle',
        ids: ['r'],
        fill: { type: 'radial', centre: { x: 0, y: 0 }, radius: 5, stops },
      },
    ])
    expect('failure' in misspelt && misspelt.failure.error).toMatch(/did you mean "fill.center"/)
  })

  it('a linear gradient may carry type linear', () => {
    const stops = [
      { offset: 0, color: '#000000' },
      { offset: 1, color: '#ffffff' },
    ]
    const project = run(blank(), [
      { op: 'addRect', id: 'r', x: 0, y: 0, width: 10, height: 10 },
      {
        op: 'setStyle',
        ids: ['r'],
        fill: { type: 'linear', from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, stops },
      },
    ])
    expect(project.nodes.r!.fill).toMatchObject({ kind: 'linear-gradient', to: { x: 10, y: 0 } })
    // svg_read keeps the linear form as it was, without a type
    const read = describeSvgObject(project) as { layers: Array<Record<string, unknown>> }
    expect(read.layers.find((layer) => layer.id === 'r')!.fill).not.toHaveProperty('type')
  })

  it('setStyle sets and removes blur and shadow', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'r', x: 0, y: 0, width: 10, height: 10 },
      { op: 'setStyle', ids: ['r'], blur: 3, shadow: { y: 6, color: '#FF0000' } },
      { op: 'setStyle', ids: ['r'], shadow: { opacity: 0.5 } },
    ])
    expect(project.nodes.r).toMatchObject({
      blur: 3,
      shadow: { x: 0, y: 6, blur: 4, color: '#ff0000', opacity: 0.5 },
    })
    const cleared = run(project, [{ op: 'setStyle', ids: ['r'], blur: 0, shadow: 'none' }])
    expect(cleared.nodes.r!.blur).toBeUndefined()
    expect(cleared.nodes.r!.shadow).toBeUndefined()
    const rejected = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['r'], blur: 500 }])
    expect('failure' in rejected).toBe(true)
  })

  it('path operations reverse, simplify, break, join and offset paths', async () => {
    const project = run(blank(), [
      { op: 'addPath', id: 'p', d: 'M0 0 L10 0.1 L20 0 L20 20' },
      { op: 'reversePath', ids: ['p'] },
    ])
    expect((project.nodes.p as { d: string }).d).toBe('M20 20 L20 0 L10 0.1 L0 0')
    const simple = run(project, [{ op: 'simplifyPath', ids: ['p'] }])
    expect((simple.nodes.p as { d: string }).d).toBe('M20 20 L20 0 L0 0')
    const broken = run(simple, [{ op: 'breakPath', id: 'p', subpath: 0, index: 1 }])
    expect((broken.nodes.p as { d: string }).d).toBe('M20 20 L20 0 M20 0 L0 0')
    const joined = run(broken, [
      { op: 'joinPath', id: 'p', from: { subpath: 0, index: 0 }, to: { subpath: 1, index: 1 } },
    ])
    expect((joined.nodes.p as { d: string }).d).toBe('M20 0 L20 20 L0 0 L20 0')
    const circle = ok(
      await applySvgOps(blank(), [
        { op: 'addEllipse', id: 'c', cx: 50, cy: 50, rx: 20, ry: 20 },
        { op: 'toPath', ids: ['c'] },
        { op: 'offsetPath', ids: ['c'], distance: 5 },
      ]),
    )
    const box = getNodeWorldBBox(circle, 'c')
    expect(box.width).toBeCloseTo(50, 0)
    const refused = applySvgOpsWith(project, [{ op: 'breakPath', id: 'p', subpath: 0, index: 0 }])
    expect(JSON.stringify(refused)).toMatch(/inner anchor/)
  })

  it('setStyle sets markers on lines and paths and refuses other layers', () => {
    const project = run(blank(), [
      { op: 'addLine', id: 'l', x1: 0, y1: 0, x2: 50, y2: 0 },
      { op: 'setStyle', ids: ['l'], markerEnd: 'arrow', markerStart: 'bar' },
    ])
    expect(project.nodes.l).toMatchObject({ markerEnd: 'arrow', markerStart: 'bar' })
    expect(
      run(project, [{ op: 'setStyle', ids: ['l'], markerEnd: 'none' }]).nodes.l!.markerEnd,
    ).toBeUndefined()
    const refused = applySvgOpsWith(
      run(blank(), [{ op: 'addRect', id: 'r', x: 0, y: 0, width: 5, height: 5 }]),
      [{ op: 'setStyle', ids: ['r'], markerEnd: 'arrow' }],
    )
    expect(JSON.stringify(refused)).toMatch(/markers go on lines/)
  })

  it('setStyle sets and removes the blend mode', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'r', x: 0, y: 0, width: 10, height: 10 },
      { op: 'setStyle', ids: ['r'], blend: 'multiply' },
    ])
    expect(project.nodes.r!.blend).toBe('multiply')
    expect(
      run(project, [{ op: 'setStyle', ids: ['r'], blend: 'normal' }]).nodes.r!.blend,
    ).toBeUndefined()
  })

  it('clip and releaseClip make and release a clipping group', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'photo', x: 0, y: 0, width: 100, height: 80 },
      { op: 'addEllipse', id: 'lens', cx: 50, cy: 40, rx: 30, ry: 30 },
      { op: 'clip', ids: ['photo', 'lens'], id: 'frame' },
    ])
    expect(project.nodes.frame).toMatchObject({ clip: true, children: ['photo', 'lens'] })
    const released = run(project, [{ op: 'releaseClip', id: 'frame' }])
    expect(released.nodes.frame).not.toHaveProperty('clip')
    const refused = applySvgOpsWith(
      run(blank(), [
        { op: 'addRect', id: 'a', x: 0, y: 0, width: 1, height: 1 },
        { op: 'addLine', id: 'l', x1: 0, y1: 0, x2: 5, y2: 5 },
      ]),
      [{ op: 'clip', ids: ['a', 'l'] }],
    )
    expect(JSON.stringify(refused)).toMatch(/clipping shape/)
  })

  it('mask and releaseMask make and release an opacity mask', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'photo', x: 0, y: 0, width: 100, height: 80 },
      { op: 'addEllipse', id: 'fade', cx: 50, cy: 40, rx: 30, ry: 30 },
      { op: 'mask', ids: ['photo', 'fade'], id: 'masked', mode: 'alpha' },
    ])
    expect(project.nodes.masked).toMatchObject({ mask: 'alpha', children: ['photo', 'fade'] })
    const luminanceMode = run(project, [{ op: 'setMaskMode', id: 'masked', mode: 'luminance' }])
    expect(luminanceMode.nodes.masked).toMatchObject({ mask: 'luminance' })
    const released = run(project, [{ op: 'releaseMask', id: 'masked' }])
    expect(released.nodes.masked).not.toHaveProperty('mask')
    const luminance = run(blank(), [
      { op: 'addRect', id: 'a', x: 0, y: 0, width: 1, height: 1 },
      { op: 'addLine', id: 'l', x1: 0, y1: 0, x2: 5, y2: 5 },
      { op: 'mask', ids: ['a', 'l'], id: 'm' },
    ])
    expect(luminance.nodes.m).toMatchObject({ mask: 'luminance' })
    const refused = applySvgOpsWith(luminance, [{ op: 'mask', ids: ['a'] }])
    expect(refused).toMatchObject({ failure: { op: 'mask' } })
  })

  it('arrange: moves, turns, aligns and distributes with the editor’s own align', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'a', x: 0, y: 0, width: 10, height: 10 },
      { op: 'addRect', id: 'b', x: 50, y: 30, width: 20, height: 10 },
      { op: 'addRect', id: 'c', x: 200, y: 60, width: 10, height: 10 },
      { op: 'transform', ids: ['c'], dx: 10, rotation: 45, scaleX: 2 },
      { op: 'align', ids: ['a', 'b'], to: 'top' },
      { op: 'transform', ids: ['c'], rotation: 0, scaleX: 1 },
      { op: 'distribute', ids: ['a', 'b', 'c'], axis: 'horizontal' },
    ])
    expect(project.nodes.b!.transform.y).toBe(0)
    expect(project.nodes.c!.transform.x).toBe(210)
    const centre = (id: string) => {
      const box = getNodeWorldBBox(project, id)
      return box.x + box.width / 2
    }
    expect(centre('b') - centre('a')).toBeCloseTo(centre('c') - centre('b'), 6)
  })

  it('path: replaces data, converts shapes and refuses what cannot become a path', async () => {
    const project = run(blank(), [
      { op: 'addEllipse', id: 'e', cx: 0, cy: 0, rx: 10, ry: 10 },
      { op: 'toPath', ids: ['e'] },
      { op: 'addPath', id: 'p', d: 'M0 0 L1 1' },
      { op: 'setPath', id: 'p', d: 'M0 0 L5 5 Z' },
    ])
    expect(project.nodes.e!.type).toBe('path')
    expect(project.nodes.p).toMatchObject({ d: 'M0 0 L5 5 Z' })
    const text = run(project, [{ op: 'addText', id: 't', text: 'x', x: 0, y: 0 }])
    expect(applySvgOpsWith(text, [{ op: 'toPath', ids: ['t'] }])).toEqual({
      failure: expect.objectContaining({ error: expect.stringContaining('"t" is a text') }),
    })
    expect(applySvgOpsWith(project, [{ op: 'setPath', id: 'p', d: 'nonsense' }])).toEqual({
      failure: expect.objectContaining({ error: expect.stringContaining('not SVG path data') }),
    })
    const boolean = await applySvgOps(
      run(text, [{ op: 'addRect', id: 'r', x: 0, y: 0, width: 5, height: 5 }]),
      [{ op: 'boolean', ids: ['r', 't'], mode: 'union' }],
    )
    expect(boolean).toEqual({
      failure: expect.objectContaining({ error: expect.stringContaining('"t" is text') }),
    })
  })

  it('setTiming sets the loop', () => {
    const once = run(blank(), [{ op: 'setTiming', loop: false }])
    expect(once.loop).toBe(false)
    expect(once.duration).toBe(blank().duration)
    expect(run(once, [{ op: 'setTiming', loop: true }]).loop).toBeUndefined()
    expect(svgChanges(blank(), once).artboard).toBe(true)
  })

  it('animate: timing, keys with easing, moving and removing keys and tracks', () => {
    let project = run(blank(), [
      { op: 'addEllipse', id: 'ball', cx: 100, cy: 100, rx: 10, ry: 10, fill: '#ff0000' },
      { op: 'setTiming', duration: 2000, fps: 24 },
      {
        op: 'setKeys',
        node: 'ball',
        property: 'y',
        keys: [
          { time: 0, value: 100, easing: 'easeInQuad' },
          { time: 1000, value: 400, easing: [0.2, 0, 0.4, 1] },
          { time: 2000, value: 100 },
        ],
      },
      {
        op: 'setKeys',
        node: 'ball',
        property: 'fillColor',
        keys: [
          { time: 0, value: '#ff0000' },
          { time: 500, value: '#0000FF' },
        ],
      },
      { op: 'moveKey', node: 'ball', property: 'fillColor', time: 500, to: 800 },
    ])
    expect(project).toMatchObject({ duration: 2000, fps: 24 })
    const y = project.tracks.find((track) => track.property === 'y')!
    expect(y.keyframes.map((key) => [key.time, key.value, key.easing.kind])).toEqual([
      [0, 100, 'preset'],
      [1000, 400, 'bezier'],
      [2000, 100, 'linear'],
    ])
    const color = project.tracks.find((track) => track.property === 'fillColor')!
    expect(color.keyframes.map((key) => [key.time, key.value])).toEqual([
      [0, '#ff0000'],
      [800, '#0000ff'],
    ])
    // setEasing changes only the easing of the keys it names
    const eased = run(project, [
      {
        op: 'setEasing',
        node: 'ball',
        property: 'y',
        times: [0, 2000],
        easing: [0.1, 0.5, 0.9, 0.5],
      },
    ]).tracks.find((track) => track.property === 'y')!
    expect(eased.keyframes.map((key) => [key.time, key.value, key.easing])).toEqual([
      [0, 100, { kind: 'bezier', p1: { x: 0.1, y: 0.5 }, p2: { x: 0.9, y: 0.5 } }],
      [1000, 400, y.keyframes[1]!.easing],
      [2000, 100, { kind: 'bezier', p1: { x: 0.1, y: 0.5 }, p2: { x: 0.9, y: 0.5 } }],
    ])
    expect(
      applySvgOpsWith(project, [
        { op: 'setEasing', node: 'ball', property: 'y', times: [500], easing: 'hold' },
      ]),
    ).toEqual({
      failure: expect.objectContaining({ error: expect.stringContaining('no y key at 500 ms') }),
    })
    project = run(project, [
      { op: 'removeKeys', node: 'ball', property: 'y', times: [1000] },
      { op: 'removeTrack', node: 'ball', property: 'fillColor' },
    ])
    expect(project.tracks).toHaveLength(1)
    expect(project.tracks[0]!.keyframes.map((key) => key.time)).toEqual([0, 2000])
    // keys past the end and properties a layer cannot take are refused
    expect(
      applySvgOpsWith(project, [
        { op: 'setKeys', node: 'ball', property: 'x', keys: [{ time: 5000, value: 1 }] },
      ]),
    ).toEqual({ failure: expect.objectContaining({ reason: 'out_of_range' }) })
    expect(
      applySvgOpsWith(project, [
        { op: 'setKeys', node: 'ball', property: 'pathD', keys: [{ time: 0, value: 'M0 0' }] },
      ]),
    ).toEqual({
      failure: expect.objectContaining({ error: expect.stringContaining('animates a path') }),
    })
  })

  it('bones: adds, changes, reparents and removes bones, attaches parts and edits IK', () => {
    let project = run(blank(), [
      { op: 'addBone', id: 'hip', from: { x: 100, y: 100 } },
      { op: 'addBone', id: 'arm', from: { x: 100, y: 100 }, to: { x: 150, y: 100 } },
      {
        op: 'addBone',
        id: 'hand',
        parent: 'arm',
        from: { x: 150, y: 100 },
        to: { x: 180, y: 100 },
      },
      { op: 'reparentBone', id: 'arm', parent: 'hip' },
      { op: 'setBone', id: 'arm', name: 'Upper arm', rotation: 90 },
      { op: 'addRect', id: 'sleeve', x: 100, y: 95, width: 50, height: 10 },
      { op: 'attach', ids: ['sleeve'], bone: 'arm' },
      { op: 'addIk', bone: 'hand', id: 'reach', target: 'goal' },
      { op: 'flipBend', id: 'reach' },
    ])
    expect(project.bones!.arm).toMatchObject({ name: 'Upper arm', parentId: 'hip', rotation: 90 })
    expect(project.nodes.sleeve!.boneId).toBe('arm')
    expect(project.ik).toEqual([
      expect.objectContaining({ id: 'reach', boneIds: ['arm', 'hand'], targetId: 'goal' }),
    ])
    expect(project.ik![0]!.bend).toBe(-run(project, [{ op: 'flipBend', id: 'reach' }]).ik![0]!.bend)
    // an IK id where a bone belongs names the constraint's target bone
    expect(
      applySvgOpsWith(project, [
        { op: 'setKeys', bone: 'reach', property: 'x', keys: [{ time: 0, value: 1 }] },
      ]),
    ).toEqual({
      failure: expect.objectContaining({
        error: 'no bone "reach": "reach" is an IK constraint; its target bone is "goal"',
      }),
    })
    expect(applySvgOpsWith(project, [{ op: 'reparentBone', id: 'hip', parent: 'hand' }])).toEqual({
      failure: expect.objectContaining({ error: expect.stringContaining('under itself') }),
    })
    project = run(project, [
      { op: 'removeIk', id: 'reach' },
      { op: 'detach', ids: ['sleeve'] },
      { op: 'removeBone', id: 'arm' },
    ])
    expect(project.ik).toEqual([])
    expect(project.bones!.hand!.parentId).toBe('hip')
    expect(project.nodes.sleeve!.boneId).toBeUndefined()
    expect(poseAt(project, 0).goal).toBeDefined()
  })

  it('attach bends a path over more bones, and says how a shape becomes one', () => {
    const arm = run(blank(), [
      { op: 'addBone', id: 'upper', from: { x: 0, y: 10 }, to: { x: 50, y: 10 } },
      {
        op: 'addBone',
        id: 'fore',
        parent: 'upper',
        from: { x: 50, y: 10 },
        to: { x: 100, y: 10 },
      },
      { op: 'addRect', id: 'sleeve', x: 0, y: 0, width: 100, height: 20 },
    ])
    const attach = { op: 'attach', ids: ['sleeve'], bone: 'upper', bendWith: ['fore'] }
    expect(applySvgOpsWith(arm, [attach])).toEqual({
      failure: expect.objectContaining({
        error: expect.stringContaining('Try: {"op":"toPath","ids":["sleeve"]}'),
      }),
    })
    const bending = run(arm, [{ op: 'toPath', ids: ['sleeve'] }, attach])
    expect(bending.nodes.sleeve).toMatchObject({ boneId: 'upper', bendBoneIds: ['fore'] })
    expect(JSON.stringify(describeSvgObject(bending))).toContain(
      '"bone":"upper","bendWith":["fore"]',
    )
    // attached again without them it keeps them; none: rigid
    const again = run(bending, [{ op: 'attach', ids: ['sleeve'], bone: 'upper' }])
    expect(again.nodes.sleeve).toMatchObject({ bendBoneIds: ['fore'] })
    const rigid = run(bending, [{ ...attach, bendWith: [] }])
    expect(rigid.nodes.sleeve).not.toHaveProperty('bendBoneIds')
  })

  it('transform of a keyed property is rejected, naming setKeys', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'box', x: 10, y: 10, width: 20, height: 20 },
      {
        op: 'setKeys',
        node: 'box',
        property: 'scaleX',
        keys: [
          { time: 0, value: 1 },
          { time: 500, value: 2 },
        ],
      },
    ])
    const result = applySvgOpsWith(project, [{ op: 'transform', ids: ['box'], scaleX: 2 }])
    expect(result).toEqual({
      failure: expect.objectContaining({
        index: 0,
        op: 'transform',
        error: expect.stringMatching(/"box" has scaleX keys.*setKeys/),
      }),
    })
    // a property without keys still changes
    expect(
      run(project, [{ op: 'transform', ids: ['box'], scaleY: 2 }]).nodes.box!.transform.scaleY,
    ).toBe(2)
  })

  it('addIk warns about the rotation keys its chain ignores', () => {
    const rig = [
      { op: 'addBone', id: 'thigh', from: { x: 100, y: 100 }, to: { x: 100, y: 150 } },
      {
        op: 'addBone',
        id: 'shin',
        parent: 'thigh',
        from: { x: 100, y: 150 },
        to: { x: 100, y: 200 },
      },
    ]
    const keyed = {
      op: 'setKeys',
      bone: 'thigh',
      property: 'rotation',
      keys: [
        { time: 0, value: 0 },
        { time: 500, value: 30 },
      ],
    }
    const result = applySvgOpsWith(blank(), [
      ...rig,
      keyed,
      { op: 'addIk', bone: 'shin', id: 'legIk', target: 'foot' },
    ])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    expect(result.records.at(-1)!.warnings).toEqual([
      expect.objectContaining({
        code: 'ik_ignores_keys',
        message: expect.stringMatching(/thigh rotation/),
      }),
    ])
    // the keys stay: removing the IK brings them back
    expect(
      result.project.tracks.some((t) => t.boneId === 'thigh' && t.property === 'rotation'),
    ).toBe(true)
    // no keys, no warning
    const clean = applySvgOpsWith(blank(), [
      ...rig,
      { op: 'addIk', bone: 'shin', id: 'legIk', target: 'foot' },
    ])
    expect('records' in clean && clean.records.at(-1)!.warnings).toBeFalsy()
    // the guide shows the target field
    expect(readGuide(svgGuide(SHAPE_ID_NOTE), { topic: 'bones' }).output).toContain(
      '{"op":"addIk","bone":"shin","id":"legIk","target":"foot"}',
    )
  })

  it("addIk and setIk take mix and softness; setKeys keys ikMix and ikBend on the chain's last bone", () => {
    const project = run(blank(), [
      { op: 'addBone', id: 'thigh', from: { x: 100, y: 100 }, to: { x: 100, y: 150 } },
      {
        op: 'addBone',
        id: 'shin',
        parent: 'thigh',
        from: { x: 100, y: 150 },
        to: { x: 100, y: 200 },
      },
      { op: 'addIk', bone: 'shin', id: 'legIk', target: 'foot', mix: 0.5, softness: 6 },
    ])
    expect(project.ik![0]).toMatchObject({ mix: 0.5, softness: 6 })
    expect(describeSvgObject(project).ik).toEqual([
      expect.objectContaining({ id: 'legIk', mix: 0.5, softness: 6 }),
    ])
    const set = run(project, [{ op: 'setIk', id: 'legIk', mix: 1, softness: 2 }])
    expect(set.ik![0]!.softness).toBe(2)
    expect('mix' in set.ik![0]!).toBe(false)

    const keyed = run(project, [
      {
        op: 'setKeys',
        bone: 'shin',
        property: 'ikMix',
        keys: [
          { time: 0, value: 1 },
          { time: 500, value: 0 },
        ],
      },
      { op: 'setKeys', bone: 'shin', property: 'ikBend', keys: [{ time: 250, value: -1 }] },
    ])
    expect(keyed.tracks.map((track) => `${track.boneId} ${track.property}`)).toEqual([
      'shin ikMix',
      'shin ikBend',
    ])

    const cases: [unknown, RegExp][] = [
      [
        { op: 'setKeys', bone: 'shin', property: 'ikMix', keys: [{ time: 0, value: 2 }] },
        /0 and 1/,
      ],
      [
        { op: 'setKeys', bone: 'shin', property: 'ikBend', keys: [{ time: 0, value: 0 }] },
        /1 or -1/,
      ],
      [{ op: 'setIk', id: 'legIk', mix: 1.5 }, /mix/],
      [{ op: 'setIk', id: 'legIk' }, /give mix or softness/],
    ]
    for (const [op, error] of cases) {
      const result = applySvgOpsWith(project, [op])
      if (!('failure' in result)) throw new Error(`accepted: ${JSON.stringify(op)}`)
      expect(result.failure.error).toMatch(error)
    }
    // ikMix on a bone that ends no chain names the one that does
    const wrong = applySvgOpsWith(project, [
      { op: 'setKeys', bone: 'thigh', property: 'ikMix', keys: [{ time: 0, value: 0 }] },
    ])
    if (!('failure' in wrong)) throw new Error('accepted ikMix on thigh')
    const example = /Try: (\{.*\})$/.exec(wrong.failure.error)
    expect(example, wrong.failure.error).not.toBeNull()
    run(project, [JSON.parse(example![1]!)])
  })

  it('bone and key errors end with a copyable op that works', () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'box', x: 10, y: 10, width: 20, height: 20 },
      { op: 'addBone', id: 'thigh', from: { x: 100, y: 100 }, to: { x: 100, y: 150 } },
      {
        op: 'addBone',
        id: 'shin',
        parent: 'thigh',
        from: { x: 100, y: 150 },
        to: { x: 100, y: 200 },
      },
      { op: 'addIk', bone: 'shin', id: 'legIk', target: 'foot' },
    ])
    const key = { time: 0, value: 10 }
    const cases: [unknown, RegExp][] = [
      [{ op: 'setKeys', node: 'box', bone: 'foot', property: 'x', keys: [key] }, /one of them/],
      [{ op: 'setKeys', property: 'rotation', keys: [key] }, /one of them/],
      [
        { op: 'setKeys', bone: 'foot', property: 'opacity', keys: [key] },
        /x, y, rotation and scaleX .* only/,
      ],
      // a value the suggested property cannot take is replaced (review 2026-12-03)
      [
        {
          op: 'setKeys',
          bone: 'foot',
          property: 'fillColor',
          keys: [{ time: 0, value: '#ff0000' }],
        },
        /x, y, rotation and scaleX .* only/,
      ],
      [
        {
          op: 'setKeys',
          bone: 'foot',
          property: 'x',
          keys: [{ time: project.duration + 1000, value: 1 }],
        },
        /past the duration/,
      ],
      [{ op: 'addIk', bone: 'shin', id: 'again' }, /already has IK \("legIk", target "foot"/],
      [{ op: 'reparentBone', id: 'thigh', parent: 'shin' }, /cannot go under itself/],
    ]
    for (const [op, error] of cases) {
      const result = applySvgOpsWith(project, [op])
      if (!('failure' in result)) throw new Error(`accepted: ${JSON.stringify(op)}`)
      expect(result.failure.error).toMatch(error)
      const example = /Try: (\{.*\})$/.exec(result.failure.error)
      expect(example, result.failure.error).not.toBeNull()
      // the example is an op that applies as it is
      run(project, [JSON.parse(example![1]!)])
    }
    // an op on existing keys suggests only a bone track that has them (review 2026-12-04)
    const bare = applySvgOpsWith(project, [
      { op: 'removeTrack', bone: 'foot', property: 'fillColor' },
    ])
    if (!('failure' in bare)) throw new Error('accepted removeTrack fillColor')
    expect(bare.failure.error).toMatch(/x, y, rotation and scaleX .* only/)
    expect(bare.failure.error).not.toMatch(/Try:/)
    const keyedFoot = run(project, [
      { op: 'setKeys', bone: 'foot', property: 'y', keys: [{ time: 0, value: 5 }] },
    ])
    for (const op of [
      { op: 'removeTrack', bone: 'foot', property: 'fillColor' },
      { op: 'removeKeys', bone: 'foot', property: 'fillColor', times: [0] },
    ]) {
      const result = applySvgOpsWith(keyedFoot, [op])
      if (!('failure' in result)) throw new Error(`accepted: ${JSON.stringify(op)}`)
      const example = /Try: (\{.*\})$/.exec(result.failure.error)
      expect(example, result.failure.error).not.toBeNull()
      run(keyedFoot, [JSON.parse(example![1]!)])
    }
    // keys on a bone the IK solves are kept and warned, with the target to key instead
    const keyed = applySvgOpsWith(project, [
      { op: 'setKeys', bone: 'thigh', property: 'rotation', keys: [key] },
    ])
    if ('failure' in keyed) throw new Error(JSON.stringify(keyed.failure))
    const [warning] = keyed.records[0]!.warnings!
    expect(warning).toMatchObject({ code: 'ik_ignores_keys' })
    expect(warning!.message).toMatch(/key.*target "foot"\. Try: \{"op":"setKeys","bone":"foot"/)
    run(project, [JSON.parse(/Try: (\{.*\})$/.exec(warning!.message)![1]!)])
  })

  it('a batch of bone ops that fails changes nothing', async () => {
    const project = run(blank(), [
      { op: 'addRect', id: 'box', x: 90, y: 90, width: 20, height: 20 },
      { op: 'addBone', id: 'hip', from: { x: 100, y: 100 }, to: { x: 100, y: 150 } },
    ])
    const copy = structuredClone(project)
    const result = await applySvgOps(project, [
      {
        op: 'addBone',
        id: 'knee',
        parent: 'hip',
        from: { x: 100, y: 150 },
        to: { x: 100, y: 200 },
      },
      { op: 'attach', ids: ['box'], bone: 'hip' },
      { op: 'setBone', id: 'hip', rotation: 30 },
      { op: 'addIk', bone: 'knee', id: 'legIk', target: 'foot' },
      { op: 'setKeys', bone: 'foot', property: 'x', keys: [{ time: 0, value: 120 }] },
      { op: 'reparentBone', id: 'hip', parent: 'knee' },
    ])
    expect(result).toEqual({ failure: expect.objectContaining({ index: 5, op: 'reparentBone' }) })
    // nothing of the first five ops is in the document, and it was not changed in place
    expect(project).toEqual(copy)
    expect(project.bones!.knee).toBeUndefined()
    expect(project.nodes.box!.boneId).toBeUndefined()
  })

  it('group past the nesting limit is rejected with the sentence of the import', () => {
    const group = (index: number) => ({
      op: 'group',
      ids: [index ? `g${index - 1}` : 'box'],
      id: `g${index}`,
    })
    const box = { op: 'addRect', id: 'box', x: 0, y: 0, width: 9, height: 9 }
    const deepest = run(blank(), [
      box,
      ...Array.from({ length: MAX_LEVELS - 2 }, (_, i) => group(i)),
    ])
    expect(applySvgOpsWith(deepest, [group(MAX_LEVELS - 2)])).toMatchObject({
      failure: {
        index: 0,
        error: expect.stringContaining(`nested more than ${MAX_LEVELS} levels deep`),
      },
    })
  })

  it('document: sets the artboard size and background', () => {
    const before = blank()
    const project = run(before, [
      { op: 'setArtboard', width: 1080, height: 1080, background: '#FFFFFF' },
    ])
    expect(project).toMatchObject({ width: 1080, height: 1080, background: '#ffffff' })
    expect(svgChanges(before, project)).toEqual({ artboard: true })
  })
})
