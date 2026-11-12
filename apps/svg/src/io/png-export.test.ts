// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createBlankProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { exportPng, frameSize, frameSvg, withBackground } from './png-export'

interface RasterCall {
  svg: string
  width: number
  height: number
}

function stubRasterizer(calls: RasterCall[]) {
  return async (svg: string, width: number, height: number): Promise<Uint8Array> => {
    calls.push({ svg, width, height })
    return new Uint8Array([calls.length])
  }
}

function movingProject(overrides: Partial<Project> = {}): Project {
  const rect = createRect({ id: 'box', name: 'Box', width: 40, height: 40 })
  return {
    ...createBlankProject(),
    width: 200,
    height: 100,
    fps: 10,
    duration: 1000,
    nodes: { [rect.id]: rect },
    rootIds: [rect.id],
    tracks: [
      {
        id: 'track',
        nodeId: rect.id,
        property: 'x',
        keyframes: [
          { id: 'a', time: 0, value: 0, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 100, easing: { kind: 'linear' } },
        ],
      },
    ],
    ...overrides,
  }
}

describe('frameSize', () => {
  it('multiplies the project size by the scale factor', () => {
    expect(frameSize({ width: 800, height: 600 }, 1)).toEqual({ width: 800, height: 600 })
    expect(frameSize({ width: 800, height: 600 }, 3)).toEqual({ width: 2400, height: 1800 })
  })

  it('rounds to whole pixels and never collapses to zero', () => {
    expect(frameSize({ width: 101, height: 51 }, 1.5)).toEqual({ width: 152, height: 77 })
    expect(frameSize({ width: 0.2, height: 0.2 }, 1)).toEqual({ width: 1, height: 1 })
  })
})

describe('withBackground', () => {
  it('inserts a full-bleed rectangle as the first child of the root', () => {
    const painted = withBackground(
      '<svg width="10" height="5"><g/></svg>',
      { width: 10, height: 5 },
      '#0b1020',
    )
    expect(painted).toBe(
      '<svg width="10" height="5"><rect x="0" y="0" width="10" height="5" fill="#0b1020"/><g/></svg>',
    )
  })
})

describe('frameSvg', () => {
  it('samples the animation at the requested time', () => {
    const project = movingProject()
    expect(frameSvg(project, 0, null)).toContain('<rect data-name="Box" fill="#4f8cff" width="40"')
    expect(frameSvg(project, 500, null)).toContain('x="50" width="40"')
  })

  it('keeps frames transparent when no background is requested', () => {
    expect(frameSvg(movingProject(), 0, null)).not.toContain('<rect x="0" y="0" width="200"')
  })

  it('paints the requested background behind the scene', () => {
    const svg = frameSvg(movingProject(), 0, '#112233')
    expect(svg).toContain('<rect x="0" y="0" width="200" height="100" fill="#112233"/>')
    expect(svg.indexOf('#112233')).toBeLessThan(svg.indexOf('data-name="Box"'))
  })
})

describe('exportPng', () => {
  it('rasterizes the drawing at the playhead and the scaled size', async () => {
    const calls: RasterCall[] = []
    const png = await exportPng(
      movingProject(),
      { timeMs: 500, scale: 2, background: '#ffffff' },
      stubRasterizer(calls),
    )
    expect([...png]).toEqual([1])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ width: 400, height: 200 })
    expect(calls[0].svg).toContain('x="50" width="40"')
    expect(calls[0].svg).toContain('fill="#ffffff"')
  })
})
