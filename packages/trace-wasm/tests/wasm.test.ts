// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { NONE, type LabelMap } from '../src/types'
import { regionsOf } from '../src/regions'
import type { CoreOptions } from '../src/wasm'
import { testCore } from './core'

const OPTIONS: CoreOptions = {
  cutout: false,
  cornerThreshold: 60,
  lengthThreshold: 4,
  spliceThreshold: 45,
  simplify: 0,
  maxIterations: 10,
  decimals: 2,
}

/** a 40 x 40 map: colour 0 everywhere, colour 1 a square from 10 to 30 */
function squares(scale = 1): LabelMap {
  const size = 40 * scale
  const labels = new Uint8Array(size * size)
  for (let y = 10 * scale; y < 30 * scale; y++)
    for (let x = 10 * scale; x < 30 * scale; x++) labels[y * size + x] = 1
  return {
    width: size,
    height: size,
    labels,
    palette: [
      [255, 255, 255],
      [0, 0, 255],
    ],
    scale,
  }
}

const xs = (shape: { subpaths: { type: string; x?: number }[][] }) =>
  shape.subpaths.flat().flatMap((c) => ('x' in c && c.x !== undefined ? [c.x] : []))

describe('the WebAssembly core', () => {
  it('outlines each region of a label map as one shape, the largest first', async () => {
    const shapes = await (await testCore()).trace(regionsOf(squares()), OPTIONS)
    expect(shapes.map((s) => s.color)).toEqual([0, 1])
    expect(Math.min(...xs(shapes[1]!))).toBe(10)
    expect(Math.max(...xs(shapes[1]!))).toBe(30)
  })

  it('stacked: the lower colour runs under the upper one, so it has no hole', async () => {
    const [bottom] = await (await testCore()).trace(regionsOf(squares()), OPTIONS)
    expect(bottom!.subpaths).toHaveLength(1)
  })

  it('cut-out: the lower colour has a hole where the upper one is', async () => {
    const shapes = await (
      await testCore()
    ).trace(regionsOf(squares()), { ...OPTIONS, cutout: true })
    const bottom = shapes.filter((s) => s.color === 0)
    expect(bottom.flatMap((s) => s.subpaths)).toHaveLength(2)
  })

  it('divides coordinates by the label map scale', async () => {
    const shapes = await (await testCore()).trace(regionsOf(squares(2)), OPTIONS)
    expect(Math.max(...xs(shapes[1]!))).toBe(30)
  })

  it('leaves unlabelled pixels out', async () => {
    const map = squares()
    map.labels.fill(NONE, 0, 40 * 5)
    const [bottom] = await (await testCore()).trace(regionsOf(map), OPTIONS)
    expect(Math.min(...bottom!.subpaths.flat().flatMap((c) => ('y' in c ? [c.y] : [])))).toBe(5)
  })
})
