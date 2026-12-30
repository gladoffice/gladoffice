// SPDX-License-Identifier: Apache-2.0
// A batch recipe's picture steps on an open document (docs/spec/conversions.md, 10.9); the
// command line's tests run them on real files with drawn text.
import { expect, it } from 'vitest'
import { completeStep } from '@gladoffice/platform/recipes'
import { applyPictureSteps, keptBytes, type RecipeEnv } from '../src/batch/recipe'
import { PictureDoc } from '../src/doc'
import { contentBounds } from '../src/outside'
import { blank } from '../src/pixels'
import { solid } from './harness'

const env: RecipeEnv = {
  // letters as one block, 0.6 em wide each
  text: async (doc, spec) => {
    const pixels = blank(doc.width, doc.height)
    const right = Math.min(doc.width, spec.x + Math.round(spec.value.length * spec.size * 0.6))
    for (let y = spec.y; y < Math.min(doc.height, spec.y + spec.size); y++)
      for (let x = spec.x; x < right; x++) pixels.data.set([9, 9, 9, 255], (y * doc.width + x) * 4)
    doc.addLayer(pixels, spec.value)
  },
  logo: async () => solid(20, 10, [200, 0, 0, 255]),
}
const picture = (width = 400, height = 200) =>
  new PictureDoc(width, height, solid(width, height, [255, 255, 255, 255]))
const mark = (options: object) => completeStep('image-watermark', { ...options })

it('the watermark is a layer at its place', async () => {
  const logo = { mark: 'logo', logo: 'data:image/png;base64,iVBORw0KGgo=', size: 50 }
  const boxes: Record<string, number[]> = {}
  for (const position of ['top-left', 'top', 'center', 'right', 'bottom-right']) {
    const doc = picture()
    await applyPictureSteps(doc, [mark({ ...logo, position, opacity: 40 })], env)
    expect(doc.layers).toHaveLength(2)
    expect(doc.layers[1]!.opacity).toBe(0.4)
    boxes[position] = contentBounds(doc.layers[1]!)!
  }
  // 50 % of the shorter side is 100 px; the margin is 3 % of it
  expect(boxes).toEqual({
    'top-left': [6, 6, 106, 56],
    top: [150, 6, 250, 56],
    center: [150, 75, 250, 125],
    right: [294, 75, 394, 125],
    'bottom-right': [294, 144, 394, 194],
  })

  const doc = picture()
  await applyPictureSteps(doc, [mark({ text: 'DRAFT', size: 50, position: 'center' })], env)
  const [x0, , x1] = contentBounds(doc.layers[1]!)!
  expect(x1 - x0).toBeGreaterThan(95)
  expect(x1 - x0).toBeLessThan(105)
  expect(Math.abs(x0 + x1 - 400)).toBeLessThanOrEqual(1)
})

it('a tile covers the picture in one layer', async () => {
  const doc = picture()
  const step = mark({ text: 'DRAFT', size: 20, angle: 45, position: 'tile' })
  await applyPictureSteps(doc, [step], env)
  expect(doc.layers).toHaveLength(2)
  const { data } = doc.layers[1]!.pixels
  // every quarter of the picture shows the mark, and the picture stays visible between
  const covered = [0, 0, 0, 0]
  for (let y = 0; y < 200; y++)
    for (let x = 0; x < 400; x++)
      if (data[(y * 400 + x) * 4 + 3]) covered[(y < 100 ? 0 : 2) + (x < 200 ? 0 : 1)]!++
  for (const pixels of covered) {
    expect(pixels).toBeGreaterThan(200)
    expect(pixels).toBeLessThan(15000)
  }
})

it('resize never enlarges to fit', async () => {
  const fit = completeStep('image-resize', { mode: 'fit', width: 100, height: 100 })
  const large = picture()
  await applyPictureSteps(large, [fit], env)
  expect([large.width, large.height]).toEqual([100, 50])
  const small = picture(40, 20)
  await applyPictureSteps(small, [fit], env)
  expect([small.width, small.height]).toEqual([40, 20])
})

it('a watermark after a resize is sized for the new picture', async () => {
  const doc = picture()
  const half = completeStep('image-resize', { mode: 'percent', percent: 50 })
  await applyPictureSteps(doc, [half, mark({ text: 'DRAFT', size: 50, angle: 90 })], env)
  const [x0, y0, x1, y1] = contentBounds(doc.layers[1]!)!
  expect(y1 - y0).toBeGreaterThan(x1 - x0)
  expect(y1).toBeLessThanOrEqual(100)
  expect(x1).toBeLessThanOrEqual(200)
})

it('a picture no step changes keeps its bytes, but a TIFF to clean is written anew', async () => {
  const fit = completeStep('image-resize', { mode: 'fit', width: 1920, height: 1080 })
  expect(await applyPictureSteps(picture(), [fit], env)).toBe(false)
  const half = completeStep('image-resize', { mode: 'percent', percent: 50 })
  expect(await applyPictureSteps(picture(), [half], env)).toBe(true)
  const bytes = new Uint8Array([1, 2, 3])
  expect(keptBytes(bytes, 'jpg', false)).toBe(bytes)
  expect(keptBytes(bytes, 'tif', true)).toBeUndefined()
})
