// SPDX-License-Identifier: Apache-2.0
// Verify preset selection on drawings and real pictures.
import { expect, it } from 'vitest'
import { detectKind } from '../src/detect'
import type { ImageKind, Rgba } from '../src/types'
import { fixture, REAL, scene } from './png'

function expectKind(rgba: Rgba, kinds: readonly ImageKind[]) {
  const start = process.cpuUsage()
  const kind = detectKind(rgba)
  const { user, system } = process.cpuUsage(start)
  expect(kinds).toContain(kind)
  expect((user + system) / 1000).toBeLessThan(50)
}

it.each([
  ['logo', ['flat']],
  ['icon', ['flat', 'illustration']],
  ['scan', ['lineart']],
] as const)('classifies the drawn %s within 50 ms of CPU time', (name, kinds) => {
  expectKind(scene(name), kinds)
})

it.skipIf(!REAL).each([
  ['cartoon', ['illustration']],
  ['photo', ['photo']],
] as const)('classifies the %s fixture within 50 ms of CPU time', (name, kinds) => {
  expectKind(fixture(name), kinds)
})

it('classifies a synthetic two-colour picture as flat', () => {
  const width = 24
  const height = 16
  const data = new Uint8ClampedArray(width * height * 4)
  for (let p = 0; p < width * height; p++) {
    const color = p % width < width / 2 ? [240, 80, 30, 255] : [30, 80, 240, 255]
    data.set(color, p * 4)
  }
  expect(detectKind({ width, height, data })).toBe('flat')
})
