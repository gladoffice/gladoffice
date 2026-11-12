// SPDX-License-Identifier: Apache-2.0
// Frame-sequence export of the SVG editor (docs/spec/svg-editor.md, Export): one PNG per
// planned frame in a ZIP, with a fake rasterizer.
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createBlankProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { exportFrameSequence } from './frames-export'
import type { Rasterizer } from './png-export'

function movingProject(overrides: Partial<Project> = {}): Project {
  const rect = createRect({ id: 'box', name: 'Box', width: 40, height: 40 })
  return {
    ...createBlankProject(),
    width: 201,
    height: 101,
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

interface Call {
  svg: string
  width: number
  height: number
}

const fakeRasterizer =
  (calls: Call[]): Rasterizer =>
  async (svg, width, height) => {
    calls.push({ svg, width, height })
    return new Uint8Array([0x89, 0x50, 0x4e, 0x47, calls.length])
  }

/** Loaded machines make the frame loop slow. */
const SLOW = 30_000

describe('exportFrameSequence', () => {
  it(
    'a frame sequence zips one PNG per frame with padded names',
    async () => {
      const calls: Call[] = []
      const progress: number[] = []
      const zip = await exportFrameSequence(movingProject(), {
        scale: 1,
        fps: 4,
        background: null,
        onProgress: (frame) => progress.push(frame),
        rasterize: fakeRasterizer(calls),
      })
      const files = unzipSync(zip)
      expect(Object.keys(files)).toEqual([
        'frame-0001.png',
        'frame-0002.png',
        'frame-0003.png',
        'frame-0004.png',
      ])
      expect([...files['frame-0003.png']!]).toEqual([0x89, 0x50, 0x4e, 0x47, 3])
      // odd sizes stay, frames keep their alpha, sampled at frame / fps
      expect(calls[0]).toMatchObject({ width: 201, height: 101 })
      expect(calls[0]!.svg).not.toContain('<rect x="0" y="0" width="201"')
      expect(calls[2]!.svg).toContain('x="50"')
      expect(progress).toEqual([1, 2, 3, 4])
    },
    SLOW,
  )

  it(
    'names are as wide as the frame count needs, at least four digits',
    async () => {
      // an empty drawing keeps the 10010 frames cheap
      const empty = movingProject({
        duration: 1001000,
        fps: 10,
        nodes: {},
        rootIds: [],
        tracks: [],
      })
      const zip = await exportFrameSequence(empty, {
        scale: 0.01,
        background: '#000000',
        rasterize: async () => new Uint8Array([1]),
      })
      const names = Object.keys(unzipSync(zip))
      expect(names).toHaveLength(10010)
      expect(names[0]).toBe('frame-00001.png')
      expect(names.at(-1)).toBe('frame-10010.png')
    },
    SLOW,
  )

  it(
    'Cancel stops the frame sequence and returns nothing',
    async () => {
      const controller = new AbortController()
      let drawn = 0
      const error = await exportFrameSequence(movingProject(), {
        scale: 1,
        background: null,
        signal: controller.signal,
        rasterize: async () => {
          if (++drawn === 2) controller.abort()
          return new Uint8Array([1])
        },
      }).catch((e: unknown) => e)
      expect((error as DOMException).name).toBe('AbortError')
      expect(drawn).toBe(2)
    },
    SLOW,
  )
})
