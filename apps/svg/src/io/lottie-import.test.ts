// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  createEllipse,
  createGroup,
  createLine,
  createPath,
  createPolygon,
  createRect,
} from '../model/factories'
import type { AnimTrack, Project, SceneNode } from '../model/types'
import { exportLottie } from './lottie-export'
import { importLottie } from './lottie-import'

function keyframes(values: Array<[number, number | string]>): AnimTrack['keyframes'] {
  return values.map(([time, value], index) => ({
    id: `key-${index}`,
    time,
    value,
    easing:
      index === 0
        ? { kind: 'bezier', p1: { x: 0.25, y: 0.1 }, p2: { x: 0.75, y: 0.9 } }
        : { kind: 'hold' },
  }))
}

describe('importLottie', () => {
  it('round-trips node types, hierarchy, transforms, colors, and animation values', () => {
    const rect = createRect({
      id: 'rect',
      name: 'Rectangle',
      width: 80,
      height: 50,
      rx: 7,
      transform: { x: 12, y: 18, rotation: 8, scaleX: 1.1, scaleY: 0.9, anchorX: 40, anchorY: 25 },
      fill: { kind: 'solid', color: '#336699' },
      stroke: {
        paint: { kind: 'solid', color: '#aa5500' },
        width: 3,
        cap: 'square',
        join: 'round',
        dash: [5, 2],
        dashOffset: 1,
      },
    })
    const ellipse = createEllipse({
      id: 'ellipse',
      name: 'Ellipse',
      rx: 20,
      ry: 12,
      fill: { kind: 'solid', color: '#00aa44' },
    })
    const line = createLine({ id: 'line', name: 'Line', x2: 25, y2: 15 })
    const polygon = createPolygon({
      id: 'polygon',
      name: 'Polygon',
      points: [
        { x: 1, y: 2 },
        { x: 20, y: 3 },
        { x: 10, y: 18 },
      ],
      closed: true,
    })
    const path = createPath({
      id: 'path',
      name: 'Path',
      d: 'M0 0 C5 0 10 5 10 10 Z',
      fill: { kind: 'solid', color: '#ff00aa' },
    })
    const group = createGroup({
      id: 'group',
      name: 'Group',
      children: [rect.id, ellipse.id, line.id, polygon.id, path.id],
      transform: { x: 4, y: 6, rotation: -3, scaleX: 1, scaleY: 1, anchorX: 2, anchorY: 3 },
    })
    const nodes: SceneNode[] = [group, rect, ellipse, line, polygon, path]
    const tracks: AnimTrack[] = [
      {
        id: 'x',
        nodeId: rect.id,
        property: 'x',
        keyframes: keyframes([
          [0, 12],
          [750, 90],
        ]),
      },
      {
        id: 'y',
        nodeId: rect.id,
        property: 'y',
        keyframes: keyframes([
          [0, 18],
          [750, 45],
        ]),
      },
      {
        id: 'rotation',
        nodeId: rect.id,
        property: 'rotation',
        keyframes: keyframes([
          [0, 8],
          [750, 40],
        ]),
      },
      {
        id: 'scale-x',
        nodeId: rect.id,
        property: 'scaleX',
        keyframes: keyframes([
          [0, 1.1],
          [750, 1.5],
        ]),
      },
      {
        id: 'scale-y',
        nodeId: rect.id,
        property: 'scaleY',
        keyframes: keyframes([
          [0, 0.9],
          [750, 0.5],
        ]),
      },
      {
        id: 'opacity',
        nodeId: rect.id,
        property: 'opacity',
        keyframes: keyframes([
          [0, 1],
          [750, 0.25],
        ]),
      },
      {
        id: 'fill',
        nodeId: rect.id,
        property: 'fillColor',
        keyframes: keyframes([
          [0, '#336699'],
          [750, '#ff0000'],
        ]),
      },
      {
        id: 'stroke',
        nodeId: rect.id,
        property: 'strokeColor',
        keyframes: keyframes([
          [0, '#aa5500'],
          [750, '#ffffff'],
        ]),
      },
      {
        id: 'width',
        nodeId: rect.id,
        property: 'strokeWidth',
        keyframes: keyframes([
          [0, 3],
          [750, 9],
        ]),
      },
      {
        id: 'dash',
        nodeId: rect.id,
        property: 'dashOffset',
        keyframes: keyframes([
          [0, 1],
          [750, 12],
        ]),
      },
      {
        id: 'morph',
        nodeId: path.id,
        property: 'pathD',
        keyframes: keyframes([
          [0, path.d],
          [750, 'M0 0 C8 0 18 8 18 18 Z'],
        ]),
      },
    ]
    const source: Project = {
      version: 1,
      id: 'round-trip',
      name: 'Round trip',
      width: 320,
      height: 180,
      background: '#ffffff',
      fps: 30,
      duration: 1500,
      nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
      rootIds: [group.id],
      tracks,
    }

    const exported = exportLottie(source)
    const imported = importLottie(exported.lottie)

    expect(imported.warnings).toEqual([])
    expect(imported.project.rootIds).toEqual(source.rootIds)
    expect(imported.project.nodes.group.type).toBe('group')
    expect((imported.project.nodes.group as ReturnType<typeof createGroup>).children).toEqual(
      group.children,
    )
    for (const node of nodes) {
      expect(imported.project.nodes[node.id].type).toBe(node.type)
      expect(imported.project.nodes[node.id].transform).toEqual(node.transform)
      if (node.type !== 'group') expect(imported.project.nodes[node.id].fill).toEqual(node.fill)
    }
    expect(imported.project.nodes.rect.stroke).toEqual(rect.stroke)
    const importedTracks = new Map(
      imported.project.tracks.map((track) => [`${track.nodeId}:${track.property}`, track]),
    )
    for (const track of tracks) {
      const roundTripped = importedTracks.get(`${track.nodeId}:${track.property}`)
      expect(roundTripped?.keyframes.map(({ time, value }) => ({ time, value }))).toEqual(
        track.keyframes.map(({ time, value }) => ({ time, value })),
      )
    }
    expect(importedTracks.get('rect:x')?.keyframes[0].easing).toEqual({
      kind: 'bezier',
      p1: { x: 0.25, y: 0.1 },
      p2: { x: 0.75, y: 0.9 },
    })
  })

  it('writes gladoffice: match names on export and reads them back on import', () => {
    const rect = createRect({ id: 'rect', name: 'Rectangle', width: 40, height: 20 })
    const ellipse = createEllipse({ id: 'ellipse', name: 'Ellipse', rx: 10, ry: 6 })
    const group = createGroup({ id: 'group', name: 'Group', children: [rect.id, ellipse.id] })
    const nodes: SceneNode[] = [group, rect, ellipse]
    const source: Project = {
      version: 1,
      id: 'markers',
      name: 'Markers',
      width: 100,
      height: 80,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
      rootIds: [group.id],
      tracks: [],
    }

    const lottie = exportLottie(source).lottie
    expect(JSON.stringify(lottie)).toContain('gladoffice:rect')

    const imported = importLottie(lottie)
    expect(imported.warnings).toEqual([])
    expect(imported.project.rootIds).toEqual(source.rootIds)
    for (const node of nodes) {
      expect(imported.project.nodes[node.id].type).toBe(node.type)
    }
  })

  it('imports ordinary Lottie bezier paths and hold/bezier easing without editor metadata', () => {
    const shapeA = {
      i: [
        [0, 0],
        [-2, 0],
      ],
      o: [
        [2, 0],
        [0, 0],
      ],
      v: [
        [0, 0],
        [10, 10],
      ],
      c: false,
    }
    const shapeB = {
      i: [
        [0, 0],
        [-4, 0],
      ],
      o: [
        [4, 0],
        [0, 0],
      ],
      v: [
        [0, 0],
        [20, 20],
      ],
      c: false,
    }
    const result = importLottie({
      v: '5.7.0',
      fr: 30,
      ip: 0,
      op: 60,
      w: 100,
      h: 100,
      nm: 'External',
      assets: [],
      layers: [
        {
          ty: 4,
          nm: 'Curve',
          ks: {
            a: { a: 0, k: [0, 0, 0] },
            p: {
              a: 1,
              k: [
                {
                  t: 0,
                  s: [0, 5, 0],
                  e: [20, 25, 0],
                  o: { x: [0.2], y: [0.1] },
                  i: { x: [0.8], y: [0.9] },
                },
                { t: 30, s: [20, 25, 0], e: [40, 45, 0], h: 1 },
                { t: 60, s: [40, 45, 0] },
              ],
            },
            s: { a: 0, k: [100, 100, 100] },
            r: { a: 0, k: 0 },
            o: { a: 0, k: 100 },
          },
          shapes: [
            {
              ty: 'sh',
              nm: 'Curve path',
              ks: {
                a: 1,
                k: [
                  { t: 0, s: [shapeA], e: [shapeB], o: { x: 0, y: 0 }, i: { x: 1, y: 1 } },
                  { t: 30, s: [shapeB] },
                ],
              },
            },
            { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } },
          ],
        },
      ],
    })

    const node = result.project.nodes[result.project.rootIds[0]]
    expect(node.type).toBe('path')
    expect((node as ReturnType<typeof createPath>).d).toContain('C2 0 8 10 10 10')
    const x = result.project.tracks.find((track) => track.property === 'x')!
    expect(x.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 1000, 2000])
    expect(x.keyframes[0].easing).toEqual({
      kind: 'bezier',
      p1: { x: 0.2, y: 0.1 },
      p2: { x: 0.8, y: 0.9 },
    })
    expect(x.keyframes[1].easing).toEqual({ kind: 'hold' })
    const pathTrack = result.project.tracks.find((track) => track.property === 'pathD')!
    expect(pathTrack.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 1000])
  })

  it('round-trips skewX through sk and warns for a skew axis it cannot map', () => {
    const skewed = createRect({
      id: 'skewed',
      name: 'Skewed',
      width: 40,
      height: 20,
      transform: {
        x: 5,
        y: 6,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        anchorX: 0,
        anchorY: 0,
        skewX: 20,
      },
    })
    const source: Project = {
      version: 1,
      id: 'skew',
      name: 'Skew',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [skewed.id]: skewed },
      rootIds: [skewed.id],
      tracks: [],
    }

    const exported = exportLottie(source)
    const layer = (exported.lottie.layers as Array<Record<string, unknown>>)[0]
    expect((layer.ks as Record<string, unknown>).sk).toEqual({ a: 0, k: 20 })
    const imported = importLottie(exported.lottie)
    expect(imported.warnings).toEqual([])
    expect(imported.project.nodes.skewed.transform).toEqual(skewed.transform)

    const axisSkew = importLottie({
      v: '5.7.0',
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      nm: 'Axis',
      assets: [],
      layers: [
        {
          ty: 4,
          nm: 'Axis skew',
          ks: {
            a: { a: 0, k: [0, 0, 0] },
            p: { a: 0, k: [0, 0, 0] },
            s: { a: 0, k: [100, 100, 100] },
            r: { a: 0, k: 0 },
            o: { a: 0, k: 100 },
            sk: { a: 0, k: 15 },
            sa: { a: 0, k: 45 },
          },
          shapes: [
            { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } },
          ],
        },
      ],
    })
    expect(axisSkew.warnings.some((warning) => warning.includes('Skew'))).toBe(true)
    expect(axisSkew.project.nodes[axisSkew.project.rootIds[0]].transform.skewX ?? 0).toBe(0)
  })

  it('warns and continues past assets, unsupported layers, masks, mattes, gradients, and expressions', () => {
    const json: Record<string, unknown> = {
      v: '5.7.4',
      fr: 30,
      ip: 0,
      op: 60,
      w: 100,
      h: 100,
      nm: 'Warnings',
      assets: [
        { id: 'photo', p: 'photo.png' },
        { id: 'precomp', layers: [] },
      ],
      layers: [
        { ty: 5, nm: 'Text layer' },
        { ty: 2, nm: 'Image layer' },
        {
          ty: 4,
          nm: 'Supported remainder',
          hasMask: true,
          tt: 1,
          ks: {
            a: { a: 0, k: [0, 0, 0] },
            p: { a: 0, k: [0, 0, 0], x: 'wiggle(2, 10)' },
            s: { a: 0, k: [100, 100, 100] },
            r: { a: 0, k: 0 },
            o: { a: 0, k: 100 },
          },
          shapes: [
            { ty: 'gf', nm: 'Gradient fill' },
            { ty: 'rc', p: { a: 0, k: [10, 10] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } },
          ],
        },
      ],
    }

    const result = importLottie(json)

    expect(result.project.rootIds).toHaveLength(1)
    expect(result.warnings.some((warning) => warning.includes('image “photo”'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('precomposition “precomp”'))).toBe(
      true,
    )
    expect(result.warnings.some((warning) => warning.includes('text layer'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Image layer'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Masks'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Matte'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Gradient shape'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Expression'))).toBe(true)
  })

  it('throws friendly errors for malformed input', () => {
    expect(() => importLottie({})).toThrowError(
      'Unable to import Lottie: lottie.v must be a string.',
    )
    expect(() => importLottie(null as unknown as Record<string, unknown>)).toThrowError(
      'Unable to import Lottie: lottie must be an object.',
    )
    expect(() =>
      importLottie({ v: '5.7.0', fr: 0, ip: 0, op: 1, w: 10, h: 10, layers: [] }),
    ).toThrowError('Unable to import Lottie: lottie.fr must be greater than zero.')
  })
})
