// SPDX-License-Identifier: Apache-2.0
import type { TraceResult } from '@gladoffice/trace-wasm'
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { GroupNode, Project } from '../model/types'
import { applySvgOps, applySvgOpsWith, type HrefTracer } from './svg-ops'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

/** two squares, red and blue, in a 10 × 10 picture */
const RESULT: TraceResult = {
  width: 10,
  height: 10,
  palette: [
    [255, 0, 0],
    [0, 0, 255],
  ],
  background: -1,
  shapes: [0, 1].map((color) => ({
    color,
    subpaths: [
      [
        { type: 'M', x: color * 5, y: 0 },
        { type: 'L', x: color * 5 + 5, y: 0 },
        { type: 'L', x: color * 5 + 5, y: 5 },
        { type: 'Z' },
      ],
    ],
  })),
}

function withImage(): Project {
  const r = applySvgOpsWith(createBlankProject(), [
    { op: 'addImage', id: 'logo', href: PNG, x: 0, y: 0, width: 100, height: 100 },
  ])
  if ('failure' in r) throw new Error(r.failure.error)
  return r.project
}

describe('traceImage', () => {
  it('svg_apply traceImage inserts one group per colour above the image and hides it', async () => {
    const asked: unknown[] = []
    const tracer: HrefTracer = async (href, request) => {
      asked.push([href, request])
      return RESULT
    }
    const project = withImage()
    const r = await applySvgOps(project, [{ op: 'traceImage', image: 'logo', colors: 2 }], tracer)
    if ('failure' in r) throw new Error(r.failure.error)
    expect(asked).toEqual([[PNG, { preset: 'auto', colors: 2 }]])
    const [id] = r.records[0]!.created!
    const group = r.project.nodes[id!] as GroupNode
    expect(group.name).toBe('Traced image')
    expect(group.children).toHaveLength(2)
    expect(r.project.rootIds.slice(-2)).toEqual(['logo', id])
    expect(r.project.nodes.logo!.visible).toBe(false)
    const kept = await applySvgOps(
      project,
      [{ op: 'traceImage', image: 'logo', keepOriginal: true }],
      tracer,
    )
    expect('project' in kept && kept.project.nodes.logo!.visible).toBe(true)
  })

  it('traceImage refuses a layer that is not an image before the batch and a picture it cannot read', async () => {
    const tracer: HrefTracer = async () => {
      throw new Error('not a picture')
    }
    const project = withImage()
    expect(await applySvgOps(project, [{ op: 'traceImage', image: 'logo' }], tracer)).toMatchObject(
      { failure: { index: 0, error: 'the picture of logo cannot be traced: not a picture' } },
    )
    const added = await applySvgOps(
      createBlankProject(),
      [
        { op: 'addImage', id: 'pic', href: PNG, x: 0, y: 0, width: 10, height: 10 },
        { op: 'traceImage', image: 'pic' },
      ],
      async () => RESULT,
    )
    expect(added).toMatchObject({ failure: { index: 1, error: /before this batch/ } })
    expect(
      await applySvgOps(project, [{ op: 'traceImage', image: 'logo', preset: 'x' }]),
    ).toMatchObject({ failure: { index: 0, error: /preset/ } })
  })
})
