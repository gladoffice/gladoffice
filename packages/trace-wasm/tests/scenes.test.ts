// SPDX-License-Identifier: Apache-2.0
// Checks the synthetic trace fixtures against their dimensions, reference colors and coverage.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { expectBudget } from '../../../tools/testing/perf-gate.mjs'
import type { Rgba } from '../src/types'
import { decodePng } from './png'
import { syntheticIcon, syntheticLogo, syntheticScan } from './scenes'

// the research inputs sit beside the checkout (AGENTS.md, temporary job files), not in git
const references = join(import.meta.dirname, '../../../../tmp/trace-research/inputs')

function meanRgbDifference(actual: Rgba, expected: Rgba, firstRow: number, endRow: number): number {
  expect([actual.width, actual.height]).toEqual([expected.width, expected.height])
  let difference = 0
  for (let y = 0; y < actual.height; y++) {
    if (y >= firstRow && y < endRow) continue
    for (let x = 0; x < actual.width; x++) {
      const offset = (y * actual.width + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        difference += Math.abs(actual.data[offset + channel]! - expected.data[offset + channel]!)
      }
    }
  }
  return difference / ((actual.height - (endRow - firstRow)) * actual.width * 3)
}

function pixel(image: Rgba, x: number, y: number): Uint8ClampedArray {
  const offset = (y * image.width + x) * 4
  return image.data.subarray(offset, offset + 4)
}

function cornerMean(image: Rgba, left: number, top: number): number {
  let sum = 0
  for (let y = top; y < top + 100; y++) {
    for (let x = left; x < left + 100; x++) sum += image.data[(y * image.width + x) * 4]!
  }
  return sum / 10_000
}

it.each([
  { name: 'icon', draw: syntheticIcon, width: 768, height: 768 },
  { name: 'logo', draw: syntheticLogo, width: 800, height: 800 },
  { name: 'scan', draw: syntheticScan, width: 800, height: 533 },
])(
  'draws a deterministic $width × $height $name in under three seconds',
  ({ draw, width, height }) => {
    const firstStart = performance.now()
    const first = draw()
    expectBudget(expect, 'first draw, ms', performance.now() - firstStart, 3_000)
    const secondStart = performance.now()
    const second = draw()
    expectBudget(expect, 'second draw, ms', performance.now() - secondStart, 3_000)

    expect([first.width, first.height]).toEqual([width, height])
    expect(first.data).toBeInstanceOf(Uint8ClampedArray)
    expect(first.data).toHaveLength(width * height * 4)
    expect([second.width, second.height, second.data.length]).toEqual([
      width,
      height,
      first.data.length,
    ])
    expect(first.data.every((byte, index) => byte === second.data[index])).toBe(true)
  },
)

const iconReference = `${references}/icon.png`
it.skipIf(!existsSync(iconReference))(
  'matches the icon reference with mean RGB error under two',
  () => {
    const reference = decodePng(readFileSync(iconReference))
    expect(meanRgbDifference(syntheticIcon(), reference, 0, 0)).toBeLessThan(2)
  },
)

const logoReference = `${references}/logo.png`
it.skipIf(!existsSync(logoReference))(
  'matches the logo reference outside the text band with mean RGB error under two',
  () => {
    const reference = decodePng(readFileSync(logoReference))
    expect(meanRgbDifference(syntheticLogo(), reference, 630, 711)).toBeLessThan(2)
  },
)

it('draws a pale icon corner, an orange orb and an antialiased tile edge', () => {
  const image = syntheticIcon()
  expect(Array.from(pixel(image, 0, 0))).toEqual([238, 242, 248, 255])
  expect(pixel(image, 384, 300)[0]).toBeGreaterThan(230)

  // These adjacent samples straddle the tile's lower-left corner arc.
  const outside = pixel(image, 107, 660)
  const edge = pixel(image, 108, 660)
  const inside = pixel(image, 109, 660)
  for (let channel = 0; channel < 3; channel++) {
    expect(edge[channel]).toBeGreaterThan(Math.min(outside[channel]!, inside[channel]!))
    expect(edge[channel]).toBeLessThan(Math.max(outside[channel]!, inside[channel]!))
  }
})

it('covers three to fifteen percent of the greyscale scan with ink and shades the paper unevenly', () => {
  const image = syntheticScan()
  const { width, height, data } = image
  let ink = 0
  let opaqueGrey = true
  for (let offset = 0; offset < data.length; offset += 4) {
    const grey = data[offset]!
    if (grey !== data[offset + 1] || grey !== data[offset + 2] || data[offset + 3] !== 255) {
      opaqueGrey = false
    }
    if (grey < 128) ink++
  }
  expect(opaqueGrey).toBe(true)
  expect(ink / (width * height)).toBeGreaterThanOrEqual(0.03)
  expect(ink / (width * height)).toBeLessThanOrEqual(0.15)

  const corners = [
    cornerMean(image, 0, 0),
    cornerMean(image, width - 100, 0),
    cornerMean(image, 0, height - 100),
    cornerMean(image, width - 100, height - 100),
  ]
  expect(Math.max(...corners) - Math.min(...corners)).toBeGreaterThanOrEqual(50)
})
