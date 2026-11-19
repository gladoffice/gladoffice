// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { Project } from '../model/types'
import { describeSvg, describeSvgObject, PATH_CHARS } from './describe'
import { applySvgOpsWith } from './svg-ops'

function run(project: Project, ops: unknown[]): Project {
  const result = applySvgOpsWith(project, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}

/** A long wavy path: about 30 characters a segment. */
const wave = (segments: number) =>
  `M0 0 ${Array.from({ length: segments }, (_, i) => `C${i * 10 + 3} -12 ${i * 10 + 7} 12 ${i * 10 + 10} 0`).join(' ')}`

/** 200 layers in 20 groups, a rigged two-bone leg with IK, and keyed tracks. */
function bigDrawing(): Project {
  const ops: unknown[] = [{ op: 'setTiming', duration: 1000 }]
  for (let g = 0; g < 20; g++) {
    ops.push({ op: 'addGroup', id: `g${g}`, name: `Group ${g}`, x: g * 30 })
    for (let i = 0; i < 9; i++) {
      const id = `s${g}_${i}`
      const kind = i % 3
      if (kind === 0)
        ops.push({
          op: 'addRect',
          id,
          parent: `g${g}`,
          x: i * 7.123,
          y: g * 3.456,
          width: 40,
          height: 20,
          fill: '#336699',
        })
      else if (kind === 1)
        ops.push({
          op: 'addEllipse',
          id,
          parent: `g${g}`,
          cx: i * 5,
          cy: g * 5,
          rx: 12.3456,
          ry: 8,
          stroke: { paint: '#000000', width: 2 },
        })
      else
        ops.push({
          op: 'addPath',
          id,
          parent: `g${g}`,
          d: wave(40),
          fill: 'none',
          stroke: { paint: '#222222', width: 1 },
        })
    }
    ops.push({
      op: 'setKeys',
      node: `s${g}_0`,
      property: 'x',
      keys: [
        { time: 0, value: 0 },
        { time: 500, value: 100, easing: 'easeInOutQuad' },
        { time: 1000, value: 0 },
      ],
    })
  }
  ops.push(
    { op: 'addBone', id: 'hip', from: { x: 400, y: 300 } },
    { op: 'addBone', id: 'thigh', parent: 'hip', from: { x: 400, y: 300 }, to: { x: 400, y: 380 } },
    {
      op: 'addBone',
      id: 'shin',
      parent: 'thigh',
      from: { x: 400, y: 380 },
      to: { x: 400, y: 460 },
    },
    { op: 'attach', ids: ['s0_0'], bone: 'thigh' },
    { op: 'attach', ids: ['s0_3'], bone: 'shin' },
    { op: 'addIk', bone: 'shin', id: 'legIk', target: 'foot' },
    {
      op: 'setKeys',
      bone: 'foot',
      property: 'x',
      keys: [
        { time: 0, value: 380 },
        { time: 500, value: 420 },
        { time: 1000, value: 380 },
      ],
    },
    {
      op: 'setKeys',
      bone: 'foot',
      property: 'y',
      keys: [
        { time: 0, value: 460 },
        { time: 250, value: 440 },
        { time: 500, value: 460 },
        { time: 1000, value: 460 },
      ],
    },
  )
  return run(createBlankProject(), ops)
}

/**
 * Bytes of the outline a model reads for a 200-layer drawing, about 4 bytes a token
 * (measured 2026-11-12: 29,568).
 */
const BUDGET_200 = 32_000

describe('describeSvg', () => {
  it('svg_read describes shapes, bones and keyframes within the token budget', () => {
    const project = bigDrawing()
    expect(Object.keys(project.nodes)).toHaveLength(200)
    const text = describeSvg(project)
    expect(text.length).toBeLessThan(BUDGET_200)
    const outline = JSON.parse(text)
    expect(outline.artboard).toEqual({
      width: 800,
      height: 600,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
    })
    expect(outline.layers).toHaveLength(20)
    expect(outline.layers[0]).toMatchObject({
      id: 'g0',
      type: 'group',
      children: expect.any(Array),
    })
    // the same names the ops take; numbers to 2 decimals; defaults left out
    expect(outline.layers[0].children[0]).toEqual({
      id: 's0_0',
      type: 'rect',
      x: 0,
      y: 0,
      width: 40,
      height: 20,
      fill: '#336699',
      bone: 'thigh',
    })
    expect(outline.layers[0].children[1]).toMatchObject({
      type: 'ellipse',
      rx: 12.35,
      stroke: { paint: '#000000', width: 2 },
    })
    // long path data is cut, with its length
    const path = outline.layers[0].children[2]
    expect(path.d.length).toBe(PATH_CHARS + 1)
    expect(path.dLength).toBe(wave(40).length)
    // bones as a tree with IK and bone tracks
    expect(outline.bones).toEqual([
      expect.objectContaining({
        id: 'hip',
        children: [
          expect.objectContaining({
            id: 'thigh',
            length: 80,
            children: [expect.objectContaining({ id: 'shin' })],
          }),
        ],
      }),
      expect.objectContaining({ id: 'foot', x: 400, y: 460 }),
    ])
    expect(outline.ik).toEqual([
      { id: 'legIk', name: 'Bone 3 IK', bones: ['thigh', 'shin'], target: 'foot', bend: 1 },
    ])
    expect(outline.tracks).toContainEqual({
      node: 's0_0',
      property: 'x',
      keys: [
        [0, 0],
        [500, 100, 'easeInOutQuad'],
        [1000, 0],
      ],
    })
    expect(outline.tracks).toContainEqual(expect.objectContaining({ bone: 'foot', property: 'y' }))
  })

  it('a layer asked for by id comes with its full path data and tracks only', () => {
    const project = bigDrawing()
    const outline = describeSvgObject(project, { ids: ['s3_2', 'g3'] })
    // g3 holds s3_2, so the group comes once
    expect(outline.layers).toHaveLength(1)
    const layer = (
      outline.layers as { children: { id: string; d?: string }[] }[]
    )[0]!.children.find((child) => child.id === 's3_2')!
    expect(layer.d).toBe(wave(40))
    expect(outline.tracks).toEqual([expect.objectContaining({ node: 's3_0' })])
    expect(() => describeSvg(project, { ids: ['s3_22'] })).toThrow(
      /no layer "s3_22" \(did you mean/,
    )
  })

  it('at a time it shows the sampled values, and the selection and playhead', () => {
    const project = bigDrawing()
    const outline = describeSvgObject(project, {
      time: 500,
      selection: { layers: [], bone: 'foot' },
      playhead: 250,
    })
    expect(outline.at).toBe(500)
    const first = (outline.layers as { children: { x: number }[] }[])[0]!.children[0]!
    // the rect's x track is at 100, and its bone moves it with the leg
    expect(first.x).not.toBe(0)
    expect(outline.bones).toContainEqual(expect.objectContaining({ id: 'foot', x: 420 }))
    expect(outline.selection).toEqual({ bone: 'foot' })
    expect(outline.playhead).toBe(250)
  })

  it('svg_read shows blur, shadow and kept filter attributes', () => {
    const project = run(createBlankProject(), [
      { op: 'addRect', id: 'r', x: 0, y: 0, width: 10, height: 10 },
      { op: 'setStyle', ids: ['r'], blur: 2.5, shadow: { x: 1 } },
      { op: 'addRect', id: 'k', x: 0, y: 0, width: 10, height: 10 },
    ])
    const kept = {
      ...project,
      nodes: { ...project.nodes, k: { ...project.nodes.k!, attrs: { filter: 'url(#f)' } } },
    }
    const layers = describeSvgObject(kept, {}).layers as Record<string, unknown>[]
    expect(layers[0]).toMatchObject({
      blur: 2.5,
      shadow: { x: 1, y: 4, blur: 4, color: '#000000', opacity: 0.35 },
    })
    expect(layers[1]).toMatchObject({ kept: ['filter'] })
  })
})
