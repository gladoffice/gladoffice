// SPDX-License-Identifier: Apache-2.0
import { NO_BACKGROUND } from '../model/background'
import { describe, expect, it } from 'vitest'
import {
  createEllipse,
  createForeign,
  createGroup,
  createImage,
  createPath,
  createRect,
  createShape,
  createText,
} from '../model/factories'
import type { AnimTrack, Paint, Project, SceneNode } from '../model/types'
import { exportLottie } from './lottie-export'
import { importLottie } from './lottie-import'
import { importSvg } from './svg-import'

function project(nodes: SceneNode[], tracks: AnimTrack[] = []): Project {
  return {
    schema: 1,
    id: 'lottie-export',
    name: 'Lottie export',
    width: 640,
    height: 360,
    background: NO_BACKGROUND,
    fps: 24,
    duration: 2500,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    tracks,
  }
}

/** The layers of an export, as plain records. */
function exportedLayers(source: Project): Array<Record<string, unknown>> {
  return exportLottie(source).lottie.layers as Array<Record<string, unknown>>
}

function keyframe(
  id: string,
  time: number,
  value: number | string,
  easing: AnimTrack['keyframes'][number]['easing'],
) {
  return { id, time, value, easing }
}

describe('exportLottie', () => {
  it('writes the 5.7 shape-layer structure, transforms, styles, and path geometry', () => {
    const rect = createRect({
      id: 'card',
      name: 'Card',
      width: 120,
      height: 80,
      rx: 12,
      opacity: 0.75,
      transform: { x: 30, y: 40, rotation: 15, scaleX: 1.2, scaleY: 0.8, anchorX: 60, anchorY: 40 },
      fill: { kind: 'solid', color: '#336699' },
      stroke: {
        paint: { kind: 'solid', color: '#ff8800' },
        width: 4,
        cap: 'round',
        join: 'bevel',
        dash: [8, 3],
        dashOffset: 2,
      },
    })
    const path = createPath({
      id: 'curve',
      name: 'Curve',
      d: 'M0 0 H20 Q30 0 30 10 T40 20 A10 10 0 0 1 50 30 Z',
    })
    const result = exportLottie(project([rect, path]))
    const lottie = result.lottie as {
      v: string
      fr: number
      ip: number
      op: number
      w: number
      h: number
      ddd: number
      assets: unknown[]
      layers: Array<Record<string, unknown>>
    }

    expect(lottie).toMatchObject({
      v: '5.7.0',
      fr: 24,
      ip: 0,
      op: 60,
      w: 640,
      h: 360,
      ddd: 0,
      assets: [],
    })
    expect(lottie.layers).toHaveLength(2)
    const rectLayer = lottie.layers.find((layer) => layer.nm === 'Card')!
    expect(rectLayer).toMatchObject({ ty: 4, ddd: 0, ip: 0, op: 60, mn: 'gladoffice:rect' })
    expect(rectLayer.ks).toMatchObject({
      // Players put the anchor at `p`: the editor's x/y plus the anchor.
      a: { a: 0, k: [60, 40, 0] },
      p: { a: 0, k: [90, 80, 0] },
      s: { a: 0, k: [120, 80, 100] },
      r: { a: 0, k: 15 },
      o: { a: 0, k: 75 },
    })
    const rectShapes = rectLayer.shapes as Array<Record<string, unknown>>
    expect(rectShapes.find((shape) => shape.ty === 'rc')).toMatchObject({
      p: { a: 0, k: [60, 40] },
      s: { a: 0, k: [120, 80] },
      r: { a: 0, k: 12 },
    })
    expect(rectShapes.find((shape) => shape.ty === 'fl')).toMatchObject({
      c: { a: 0, k: [0.2, 0.4, 0.6, 1] },
      o: { a: 0, k: 100 },
    })
    expect(rectShapes.find((shape) => shape.ty === 'st')).toMatchObject({
      w: { a: 0, k: 4 },
      lc: 2,
      lj: 3,
    })
    const pathLayer = lottie.layers.find((layer) => layer.nm === 'Curve')!
    const pathShape = (pathLayer.shapes as Array<Record<string, unknown>>).find(
      (shape) => shape.ty === 'sh',
    )!
    const pathValue = (pathShape.ks as Record<string, unknown>).k as Record<string, unknown>
    expect((pathValue.v as unknown[]).length).toBeGreaterThanOrEqual(5)
    expect(pathValue.c).toBe(true)
    expect(result.warnings).toEqual([])
  })

  it('exports animated vectors, colors, paths, scalar properties, bezier handles, and holds', () => {
    const rect = createRect({
      id: 'animated',
      name: 'Animated',
      width: 40,
      height: 20,
      fill: { kind: 'solid', color: '#000000' },
      stroke: {
        paint: { kind: 'solid', color: '#ffffff' },
        width: 2,
        cap: 'butt',
        join: 'miter',
        dash: [],
        dashOffset: 0,
      },
    })
    const path = createPath({ id: 'morph', d: 'M0 0 L10 0 L10 10 Z' })
    const bezier = { kind: 'bezier', p1: { x: 0.2, y: 0.1 }, p2: { x: 0.8, y: 0.9 } } as const
    const tracks: AnimTrack[] = [
      {
        id: 'x',
        nodeId: rect.id,
        property: 'x',
        keyframes: [keyframe('x0', 0, 0, bezier), keyframe('x1', 1000, 100, { kind: 'linear' })],
      },
      {
        id: 'y',
        nodeId: rect.id,
        property: 'y',
        keyframes: [keyframe('y0', 0, 10, bezier), keyframe('y1', 1000, 20, { kind: 'linear' })],
      },
      {
        id: 'fill',
        nodeId: rect.id,
        property: 'fillColor',
        keyframes: [
          keyframe('f0', 0, '#000000', { kind: 'hold' }),
          keyframe('f1', 1000, '#ff0000', { kind: 'linear' }),
        ],
      },
      {
        id: 'width',
        nodeId: rect.id,
        property: 'strokeWidth',
        keyframes: [
          keyframe('w0', 0, 2, { kind: 'linear' }),
          keyframe('w1', 1000, 8, { kind: 'linear' }),
        ],
      },
      {
        id: 'path',
        nodeId: path.id,
        property: 'pathD',
        keyframes: [
          keyframe('p0', 0, path.d, bezier),
          keyframe('p1', 1000, 'M0 0 L20 0 L20 20 Z', { kind: 'linear' }),
        ],
      },
    ]
    const result = exportLottie(project([rect, path], tracks))
    const layers = result.lottie.layers as Array<Record<string, unknown>>
    const rectLayer = layers.find((layer) => layer.nm === 'Animated')!
    const position = (rectLayer.ks as Record<string, unknown>).p as {
      a: number
      k: Array<Record<string, unknown>>
    }
    expect(position.a).toBe(1)
    expect(position.k[0]).toMatchObject({
      t: 0,
      // x/y plus the default centre anchor (20, 10).
      s: [20, 20, 0],
      e: [120, 30, 0],
      o: { x: 0.2, y: 0.1 },
      i: { x: 0.8, y: 0.9 },
    })
    const fill = (rectLayer.shapes as Array<Record<string, unknown>>).find(
      (shape) => shape.ty === 'fl',
    )!
    expect((fill.c as { k: Array<Record<string, unknown>> }).k[0]).toMatchObject({ h: 1 })
    const pathLayer = layers.find((layer) => layer.nm === 'Path')!
    const shape = (pathLayer.shapes as Array<Record<string, unknown>>).find(
      (item) => item.ty === 'sh',
    )!
    expect((shape.ks as { a: number }).a).toBe(1)
  })

  it('warns when unsupported nodes are skipped and tracks resampled', () => {
    const gradient = createRect({
      id: 'gradient',
      name: 'Gradient',
      fill: {
        kind: 'linear-gradient',
        from: { x: 0, y: 0 },
        to: { x: 100, y: 0 },
        stops: [
          { offset: 0, color: '#123456', opacity: 1 },
          { offset: 1, color: '#abcdef', opacity: 1 },
        ],
      },
    })
    const text = createText({ id: 'copy', name: 'Copy' })
    const tracks: AnimTrack[] = [
      {
        id: 'x',
        nodeId: gradient.id,
        property: 'x',
        keyframes: [
          keyframe('x0', 0, 0, { kind: 'linear' }),
          keyframe('x1', 500, 10, { kind: 'linear' }),
        ],
      },
      {
        id: 'y',
        nodeId: gradient.id,
        property: 'y',
        keyframes: [
          keyframe('y0', 250, 0, { kind: 'linear' }),
          keyframe('y1', 750, 10, { kind: 'linear' }),
        ],
      },
    ]
    const result = exportLottie(project([gradient, text], tracks))

    expect(result.lottie.layers).toHaveLength(1)
    expect(result.warnings.some((warning) => warning.includes('gradient'))).toBe(false)
    expect(result.warnings.some((warning) => warning.includes('Text node'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('resampled onto their union'))).toBe(
      true,
    )
  })

  it('warns once when exported nodes carry clipping, masking or filter attributes', () => {
    const clipped = createRect({
      id: 'clipped',
      name: 'Clipped',
      attrs: { 'clip-path': 'url(#c)' },
    })
    const filtered = createRect({ id: 'filtered', name: 'Filtered', attrs: { filter: 'url(#f)' } })
    const plain = createRect({ id: 'plain', name: 'Plain', attrs: { 'data-x': '1' } })
    const result = exportLottie(project([clipped, filtered, plain]))

    expect(
      result.warningMessages.filter((message) => message.key === 'io.lottie.attrsIgnored'),
    ).toHaveLength(1)
    expect(exportLottie(project([plain])).warningMessages).toEqual([])
  })

  it('skips foreign elements with a dedicated warning', () => {
    const rect = createRect({ id: 'card', name: 'Card' })
    const foreign = createForeign({
      id: 'use',
      name: 'Reused shape',
      tag: 'use',
      markup: '<use href="#card"/>',
    })
    const result = exportLottie(project([rect, foreign]))

    expect(result.lottie.layers).toHaveLength(1)
    expect(result.warningMessages).toContainEqual({
      key: 'io.lottie.foreignSkipped',
      vars: { node: 'Reused shape' },
    })
  })

  it.each([
    [
      createForeign({ name: 'Use' }),
      'Foreign element',
      'io.lottie.foreignSkipped',
      { node: 'Use' },
    ],
    [
      createText({ name: 'Copy' }),
      'Text node',
      'io.lottie.unsupportedNode',
      { type: 'Text', node: 'Copy' },
    ],
    [
      createImage({ name: 'Photo' }),
      'Image node',
      'io.lottie.unsupportedNode',
      { type: 'Image', node: 'Photo' },
    ],
  ] as const)('reports the same warning for a root or grouped $1', (node, label, key, vars) => {
    const group = createGroup({ children: [node.id] })
    for (const grouped of [false, true]) {
      const source = project([group, node])
      source.rootIds = [grouped ? group.id : node.id]
      const result = exportLottie(source)
      expect(result.lottie.layers).toEqual(grouped ? [expect.objectContaining({ shapes: [] })] : [])
      expect(result.warnings).toEqual([
        `${label} “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      ])
      expect(result.warningMessages).toEqual([{ key, vars }])
    }
  })

  it('dash entries are named dash, gap and offset', () => {
    const rect = createRect({
      id: 'dashed',
      name: 'Dashed',
      stroke: {
        paint: { kind: 'solid', color: '#000000' },
        width: 2,
        cap: 'butt',
        join: 'miter',
        dash: [8, 3, 2, 3],
        dashOffset: 4,
      },
    })
    const shapes = exportedLayers(project([rect]))[0].shapes as Array<Record<string, unknown>>
    const stroke = shapes.find((shape) => shape.ty === 'st')!
    expect((stroke.d as Array<Record<string, unknown>>).map(({ n, nm }) => [n, nm])).toEqual([
      ['d', 'dash'],
      ['g', 'gap'],
      ['d', 'dash2'],
      ['g', 'gap2'],
      ['o', 'offset'],
    ])
  })

  it('a gradient exports as a Lottie gradient and imports back', () => {
    const ball = createEllipse({
      id: 'ball',
      name: 'Ball',
      rx: 50,
      ry: 50,
      fill: {
        kind: 'radial-gradient',
        center: { x: 0, y: 0 },
        radius: 50,
        focal: { x: 0, y: 25 },
        stops: [
          { offset: 0, color: '#336699', opacity: 0.5 },
          { offset: 1, color: '#ffffff', opacity: 1 },
        ],
      },
      stroke: {
        paint: {
          kind: 'linear-gradient',
          from: { x: -50, y: 0 },
          to: { x: 50, y: 0 },
          stops: [
            { offset: 0, color: '#ff0000', opacity: 1 },
            { offset: 0.4, color: 'rgba(0,255,0,0.5)', opacity: 1 },
            { offset: 1, color: '#0000ff', opacity: 1 },
          ],
        },
        width: 4,
        cap: 'round',
        join: 'bevel',
        dash: [],
        dashOffset: 0,
      },
    })
    const result = exportLottie(project([ball]))
    expect(result.warningMessages).toEqual([])
    const shapes = exportedLayers(project([ball]))[0].shapes as Array<Record<string, unknown>>
    expect(shapes.map((shape) => shape.ty)).toEqual(['el', 'gs', 'gf'])
    const [, stroke, fill] = shapes
    expect(fill).toMatchObject({
      t: 2,
      s: { a: 0, k: [0, 0] },
      e: { a: 0, k: [50, 0] },
      h: { a: 0, k: 50 },
      a: { a: 0, k: 90 },
      o: { a: 0, k: 100 },
      g: { p: 2 },
    })
    const fillStops = (fill.g as { k: { k: number[] } }).k.k
    expect(fillStops.map((value) => Math.round(value * 1000) / 1000)).toEqual([
      0, 0.2, 0.4, 0.6, 1, 1, 1, 1, 0, 0.5, 1, 1,
    ])
    expect(stroke).toMatchObject({
      t: 1,
      s: { a: 0, k: [-50, 0] },
      e: { a: 0, k: [50, 0] },
      w: { a: 0, k: 4 },
      lc: 2,
      lj: 3,
      g: { p: 3 },
    })

    const imported = importLottie(result.lottie)
    const node = Object.values(imported.project.nodes).find((each) => each.type === 'ellipse')!
    const close = (value: unknown): unknown =>
      typeof value === 'number'
        ? Math.round(value * 1e6) / 1e6
        : Array.isArray(value)
          ? value.map(close)
          : value && typeof value === 'object'
            ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, close(entry)]))
            : value
    expect(close(node.fill)).toEqual(close(ball.fill))
    expect(close(node.stroke!.paint)).toEqual(
      close({
        ...ball.stroke!.paint,
        stops: [
          { offset: 0, color: '#ff0000', opacity: 1 },
          { offset: 0.4, color: '#00ff00', opacity: 0.5 },
          { offset: 1, color: '#0000ff', opacity: 1 },
        ],
      }),
    )
  })

  it('a gradient stop with an invalid colour is left out with a warning', () => {
    const card = createRect({
      id: 'card',
      name: 'Card',
      fill: {
        kind: 'linear-gradient',
        from: { x: 0, y: 0 },
        to: { x: 10, y: 0 },
        stops: [
          { offset: 0, color: 'nonsense', opacity: 1 },
          { offset: 1, color: '#ffffff', opacity: 1 },
        ],
      },
    })
    const result = exportLottie(project([card]))
    expect(result.warningMessages).toEqual([
      { key: 'io.lottie.invalidGradientStop', vars: { target: 'fill', node: 'Card' } },
    ])
    const fill = (exportedLayers(project([card]))[0].shapes as Array<Record<string, unknown>>).find(
      (shape) => shape.ty === 'gf',
    )!
    expect(fill.g).toEqual({ p: 1, k: { a: 0, k: [1, 1, 1, 1] } })
  })

  it('a shape writes its stroke before its fill', () => {
    const rect = createRect({
      id: 'card',
      name: 'Card',
      fill: { kind: 'solid', color: '#336699' },
      stroke: {
        paint: { kind: 'solid', color: '#ff8800' },
        width: 4,
        cap: 'butt',
        join: 'miter',
        dash: [],
        dashOffset: 0,
      },
    })
    const shapes = exportedLayers(project([rect]))[0].shapes as Array<Record<string, unknown>>
    expect(shapes.map((shape) => shape.ty)).toEqual(['rc', 'st', 'fl'])
  })

  it("a group's children are written top first with the transform last", () => {
    const a = createRect({ id: 'a', name: 'A', fill: { kind: 'solid', color: '#ff0000' } })
    const b = createRect({ id: 'b', name: 'B', fill: { kind: 'solid', color: '#00ff00' } })
    const c = createRect({ id: 'c', name: 'C', fill: { kind: 'solid', color: '#0000ff' } })
    const d = createRect({ id: 'd', name: 'D', fill: { kind: 'solid', color: '#ffff00' } })
    const inner = createGroup({ id: 'inner', name: 'Inner', children: ['c', 'd'] })
    const outer = createGroup({ id: 'outer', name: 'Outer', children: ['a', 'b', 'inner'] })
    const doc = project([outer, inner, a, b, c, d])
    doc.rootIds = ['outer']
    const layer = exportedLayers(doc)[0]
    const shapes = layer.shapes as Array<Record<string, unknown>>
    expect(shapes.map((shape) => shape.nm)).toEqual(['Inner', 'B', 'A'])
    const innerItems = shapes[0].it as Array<Record<string, unknown>>
    expect(innerItems.map((item) => item.nm)).toEqual(['D', 'C', 'Inner Transform'])
    expect(innerItems.at(-1)!.ty).toBe('tr')
  })

  it('a gallery ring keeps its hole: each subpath, filled even-odd', () => {
    const shapes = exportedLayers(project([ring(SOLID)]))[0]!.shapes as Array<
      Record<string, unknown>
    >
    expect(shapes.filter((shape) => shape.ty === 'sh')).toHaveLength(2)
    expect(shapes.find((shape) => shape.ty === 'fl')).toMatchObject({ r: 2 })
    expect(exportLottie(project([ring(SOLID)])).warnings).toEqual([])
  })

  it('a one-contour gallery shape exports under r 1, as before', () => {
    const ticket = createShape({
      id: 'ticket',
      name: 'Ticket',
      shapeId: 'prst:plaque',
      width: 100,
      height: 50,
      d: 'M0 10H100V40H0Z',
      attrs: { 'fill-rule': 'evenodd' },
      fill: { kind: 'solid', color: '#336699' },
    })
    const shapes = exportedLayers(project([ticket]))[0]!.shapes as Array<Record<string, unknown>>
    expect(shapes.find((shape) => shape.ty === 'fl')).toMatchObject({ r: 1 })
  })

  it('a gallery ring under a gradient keeps r 2 too', () => {
    const shapes = exportedLayers(project([ring(GRADIENT)]))[0]!.shapes as Array<
      Record<string, unknown>
    >
    expect(shapes.filter((shape) => shape.ty === 'sh')).toHaveLength(2)
    expect(shapes.find((shape) => shape.ty === 'gf')).toMatchObject({ r: 2 })
  })

  it('a gallery ring exported to Lottie comes back as one path with its hole', () => {
    const { lottie } = exportLottie(project([ring(SOLID)]))
    const shapes = (lottie.layers as Array<Record<string, unknown>>)[0]!.shapes as Array<
      Record<string, unknown>
    >
    const paths = () =>
      Object.values(importLottie(lottie).project.nodes).filter((node) => node.type === 'path')
    const [path] = paths()
    expect(paths()).toHaveLength(1)
    expect(path!.name).toBe('Ring')
    expect(path!.type === 'path' && path!.d.match(/M/g)).toHaveLength(2)
    expect(path!.attrs).toMatchObject({ 'fill-rule': 'evenodd' })
    const gradient = importLottie(exportLottie(project([ring(GRADIENT)])).lottie).project.nodes
    expect(Object.values(gradient).filter((node) => node.type === 'path')).toMatchObject([
      { attrs: { 'fill-rule': 'evenodd' } },
    ])

    // two paths with an id each are two layers
    const second = shapes.filter((shape) => shape.ty === 'sh')[1]!
    second.smId = 'other'
    expect(paths()).toHaveLength(2)
    delete second.smId
    // and a trim the exporter never wrote leaves the list as it was
    shapes.splice(2, 0, { ty: 'tm', s: { a: 0, k: 0 }, e: { a: 0, k: 50 }, o: { a: 0, k: 0 } })
    expect(paths()).toHaveLength(2)
  })

  it('a nonzero square frame path round-trips as before', () => {
    const d = 'M0 0H100V100H0Z M25 25V75H75V25Z'
    const frame = createPath({
      id: 'frame',
      name: 'Frame',
      d,
      fill: { kind: 'solid', color: '#336699' },
    })
    const result = exportLottie(project([frame]))
    const shapes = (result.lottie.layers as Array<Record<string, unknown>>)[0]!.shapes as Array<
      Record<string, unknown>
    >
    // one sh carrying the whole path data, under a nonzero fill, as the exporter always wrote it
    expect(shapes.filter((shape) => shape.ty === 'sh')).toHaveLength(1)
    expect(shapes.find((shape) => shape.ty === 'fl')).toMatchObject({ r: 1 })
    const paths = Object.values(importLottie(result.lottie).project.nodes).filter(
      (node) => node.type === 'path',
    )
    expect(paths).toHaveLength(1)
    expect(paths[0]!.type === 'path' && paths[0]!.d).toBe(d)
  })

  it('an imported frame whose hole starts after Z keeps its hole', () => {
    // the L after Z starts the hole at the closed contour's start (SVG 2, 9.3.4; Codex r8)
    const { project: opened } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path ' +
        'data-gladoffice-shape="prst:frame" data-gladoffice-shape-size="100 100" ' +
        'fill-rule="evenodd" fill="#336699" ' +
        'd="M0 0H100V100H0V0Z L25 25H75V75H25V25L0 0Z"/></svg>',
    )
    expect(Object.values(opened.nodes).some((node) => node.type === 'shape')).toBe(true)
    const shapes = exportedLayers(opened)[0]!.shapes as Array<Record<string, unknown>>
    const outlines = shapes.filter((shape) => shape.ty === 'sh') as Array<{
      ks: { k: { v: number[][] } }
    }>
    expect(outlines).toHaveLength(2)
    expect(outlines[1]!.ks.k.v[0]).toEqual([0, 0])
    expect(outlines[1]!.ks.k.v[1]).toEqual([25, 25])
    expect(shapes.find((shape) => shape.ty === 'fl')).toMatchObject({ r: 2 })
  })

  it('a gallery shape of many contours drawn after Z exports in one pass', () => {
    // 2,000 contours each started by a drawing command after z: a prefix parse per contour
    // took seconds (Codex r9); one pass takes a few milliseconds
    const d = `M0 0${'l1 0v1z'.repeat(2000)}`
    const many = createShape({
      id: 'many',
      name: 'Many',
      shapeId: 'prst:frame',
      width: 100,
      height: 100,
      d,
      attrs: { 'fill-rule': 'evenodd' },
      fill: { kind: 'solid', color: '#336699' },
    })
    const started = performance.now()
    const shapes = exportedLayers(project([many]))[0]!.shapes as Array<Record<string, unknown>>
    // Hang guard: a few milliseconds against seconds
    expect(performance.now() - started).toBeLessThan(1000)
    expect(shapes.filter((shape) => shape.ty === 'sh')).toHaveLength(2000)
  })

  it('a plain path drawn after Z exports every vertex as before', () => {
    const square = createPath({
      id: 'square',
      name: 'Square',
      d: 'M10 10 Z H60 V60 H10 Z',
      fill: { kind: 'solid', color: '#336699' },
    })
    const shapes = exportedLayers(project([square]))[0]!.shapes as Array<Record<string, unknown>>
    const outline = shapes.find((shape) => shape.ty === 'sh') as { ks: { k: { v: number[][] } } }
    expect(outline.ks.k.v).toEqual([
      [10, 10],
      [60, 10],
      [60, 60],
      [10, 60],
    ])
  })
})

const SOLID: Paint = { kind: 'solid', color: '#336699' }
const GRADIENT: Paint = {
  kind: 'linear-gradient',
  from: { x: 0, y: 0 },
  to: { x: 100, y: 0 },
  stops: [
    { offset: 0, color: '#336699', opacity: 1 },
    { offset: 1, color: '#993366', opacity: 1 },
  ],
}

function ring(fill: Paint) {
  return createShape({
    id: 'ring',
    name: 'Ring',
    shapeId: 'donut',
    width: 100,
    height: 100,
    d: 'M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50ZM25 50A25 25 0 1 0 75 50A25 25 0 1 0 25 50Z',
    attrs: { 'fill-rule': 'evenodd' },
    fill,
  })
}
