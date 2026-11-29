// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { svgDataUrl } from '../utils/generated-icon'
import type { FlyThroughShot } from './shot'
import { flyThroughStill } from './still'

const { background, planes } = vi.hoisted(() => ({
  background: 'data:image/png;base64,Ymc=',
  planes: vi.fn(() => [
    { index: 0, transform: 'none', opacity: 1, z: 4 },
    { index: 1, transform: 'translateX(25px)', opacity: 0.8, z: 3 },
    { index: 2, transform: 'translate3d(0px, 0px, -100px)', opacity: 0.5, z: 1 },
    { index: 3, transform: 'none', opacity: 1, z: 2 },
  ]),
}))
vi.mock('./load-art', () => ({
  loadFlyThroughKindWithArt: async (name: string) =>
    name === 'canvas'
      ? (await import('./canvas/index')).kind
      : { still: async () => background, planes },
}))

it("a still at rest draws the boards in view as their slides' pictures, revealing as the show does", async () => {
  const frame = { width: 200, height: 100 }
  const titleOnly = svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"><text>Title</text></svg>')
  const far = 'data:image/png;base64,ZmFy'
  const faces = vi.fn(async (i: number) => [null, titleOnly, far, null][i]!)
  const shot: FlyThroughShot = {
    flyThrough: {
      kind: 'road',
      theme: 'neon',
      stops: { camera: { camera: true }, topic: { reveal: true } },
    },
    stops: [{ id: 'camera' }, { id: 'topic' }, { id: 'far' }, { id: 'missing' }],
    t: 0,
    mode: 'still',
    faces,
  }

  const url = await flyThroughStill(shot, frame)
  expect(url).toMatch(/^data:image\/svg\+xml;/)
  const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1))
  const images = svg.match(/<image\b[^>]*>/g)!
  expect(images).toHaveLength(3)
  expect(images[0]).toContain(`href="${background}"`)
  expect(images[1]).toContain(`href="${far}"`)
  expect(images[1]).toContain('opacity="0.5"')
  const matrix = /transform="matrix\(([^)]+)\)"/.exec(images[1]!)![1]!.split(/[ ,]+/).map(Number)
  const perspective = frame.height / (2 * Math.tan((21 * Math.PI) / 180))
  const zoom = perspective / (perspective + 100)
  expect(matrix[0]).toBeCloseTo(zoom)
  expect(matrix[3]).toBeCloseTo(zoom)
  expect(images[2]).toContain(`href="${titleOnly}"`)
  expect(images[2]).toMatch(/transform="matrix\(1[ ,]0[ ,]0[ ,]1[ ,]25[ ,]0\)"/)
  expect(images[2]).toContain('opacity="0.8"')
  for (const image of images) expect(image).toContain('width="200" height="100"')
  expect(faces).not.toHaveBeenCalledWith(0)
  expect(flyThroughStill(shot, frame)).toBe(flyThroughStill(shot, frame))
  const edited = await flyThroughStill({ ...shot, faces: async () => far }, frame)
  expect(edited).not.toBe(url)
  expect(await flyThroughStill({ ...shot, faces: undefined }, frame)).toBe(background)
  expect(await flyThroughStill({ ...shot, faces: async () => null }, frame)).toBe(background)
  expect(await flyThroughStill({ ...shot, t: 0.5 }, frame)).toBe(background)
  expect(await flyThroughStill({ ...shot, t: 1 }, frame)).toBe(background)
})

it("a stack's still is the world's still under the canvas's", async () => {
  const url = await flyThroughStill(
    {
      flyThrough: {
        kind: 'road',
        theme: 'neon',
        slides: 'canvas',
        stops: { overview: { camera: true } },
      },
      stops: [{ id: 'overview' }, { id: 'b' }],
      t: 0,
      mode: 'still',
      faces: async () => 'data:image/png;base64,Yg==',
    },
    { width: 200, height: 100 },
  )
  const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1))
  const images = svg.match(/<image\b[^>]*>/g)!
  expect(images).toHaveLength(3)
  expect(images[0]).toContain(background)
  expect(images[1]).toContain('data:image/svg+xml')
  expect(decodeURIComponent(images[1]!)).toContain('fill="transparent"')
  expect(images[2]).toContain('data:image/png;base64,Yg==')
})
