// SPDX-License-Identifier: Apache-2.0
// One-click remove's pre- and post-processing (docs/spec/editors.md, Remove Background).
import { describe, expect, it } from 'vitest'
import type { Pixels } from '../src/colour'
import { applyMask, feather, MODEL_SIZE, modelInput, resample, subjectMask } from '../src/mask'

function picture(width: number, height: number, rgba: (x: number, y: number) => number[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(rgba(x, y), (y * width + x) * 4)
  return { width, height, data }
}

describe('One-click remove processing', () => {
  it("the larger model's input is not brightened and its probabilities are not stretched", () => {
    const grey = picture(4, 4, () => [51, 51, 51, 255])
    expect(modelInput(grey, 2, 255)[0]).toBeCloseTo((0.2 - 0.485) / 0.229, 4)
    // a picture without a subject stays without one
    expect(Math.max(...subjectMask([0.1, 0.05, 0.1, 0.05], 2, 2, 2, false))).toBeLessThan(30)
    expect(Math.max(...subjectMask([0.1, 0.05, 0.1, 0.05], 2, 2, 2))).toBe(255)
  })

  it('resamples by area when shrinking and bilinearly when growing', () => {
    // 4 × 1 → 2 × 1: each target pixel averages the two it covers
    expect([...resample([0, 10, 20, 40], 4, 1, 1, 2, 1)]).toEqual([5, 30])
    // 2 × 1 → 4 × 1: centres interpolate, the ends hold their edge
    expect([...resample([0, 40], 2, 1, 1, 4, 1)]).toEqual([0, 10, 30, 40])
    // the same size is the same picture
    expect([...resample([1, 2, 3, 4], 2, 2, 1, 2, 2)]).toEqual([1, 2, 3, 4])
  })

  it('feeds the model a 320 × 320 planar tensor normalised as U²-Net expects', () => {
    const input = modelInput(picture(64, 48, () => [255, 0, 0, 255]))
    const plane = MODEL_SIZE * MODEL_SIZE
    expect(input).toHaveLength(plane * 3)
    // divided by the largest value (255), then ImageNet's mean and deviation per channel
    expect(input[0]).toBeCloseTo((1 - 0.485) / 0.229, 4)
    expect(input[plane]).toBeCloseTo((0 - 0.456) / 0.224, 4)
    expect(input[plane * 2 + plane - 1]).toBeCloseTo((0 - 0.406) / 0.225, 4)
  })

  it('turns the saliency map into a mask the size of the picture, clear background and solid subject', () => {
    const size = 8
    // the subject: the right half
    const output = Array.from({ length: size * size }, (_, i) => (i % size >= size / 2 ? 0.9 : 0.1))
    const mask = subjectMask(output, 40, 20, size)
    expect(mask).toHaveLength(40 * 20)
    expect(mask[0]).toBe(0)
    expect(mask[39]).toBe(255)
    // a soft edge in between
    const edge = [...mask.slice(10 * 40, 11 * 40)]
    expect(edge.some((a) => a > 0 && a < 255)).toBe(true)
  })

  it('feathers by a box blur and leaves a flat mask alone', () => {
    const flat = new Float32Array(9).fill(0.5)
    expect([...feather(flat, 3, 3, 1)]).toEqual([...flat])
    const dot = new Float32Array(9)
    dot[4] = 9
    expect(feather(dot, 3, 3, 1)[0]).toBeCloseTo(9 / 4)
  })

  it('a finer map is feathered less', () => {
    // the subject is the right half; how many pixels of a row are neither clear nor solid
    const soft = (size: number) => {
      const map = Array.from({ length: size * size }, (_, i) => (i % size >= size / 2 ? 1 : 0))
      return subjectMask(map, 1920, 2, size)
        .slice(0, 1920)
        .filter((a) => a > 0 && a < 255).length
    }
    // 6 px between two cells of the map and 3 px of blur on each side; then 2 and 1
    expect(soft(320)).toBeGreaterThan(8)
    expect(soft(1024)).toBeLessThan(5)
  })

  it('applies the mask to the picture alpha, keeping colours', () => {
    const p = picture(2, 1, () => [10, 20, 30, 200])
    applyMask(p, new Uint8ClampedArray([0, 255]))
    expect([...p.data]).toEqual([10, 20, 30, 0, 10, 20, 30, 200])
  })
})
