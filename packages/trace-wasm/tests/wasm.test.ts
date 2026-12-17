// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NONE, type LabelMap } from '../src/types'
import { regionsOf } from '../src/regions'
import { loadTraceText, type CoreOptions } from '../src/wasm'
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

describe('the WebAssembly wrapper', () => {
  afterEach(() => vi.restoreAllMocks())

  it('a full heap or a trap fails the trace, and the next trace starts a fresh tracer', async () => {
    let mode: 'full' | 'trap' | 'ok' = 'ok'
    let instances = 0
    // a stand-in for trace.wasm's exports: a bump allocator and a tracer that answers one line
    vi.spyOn(WebAssembly, 'instantiate').mockImplementation((async () => {
      instances++
      const memory = new WebAssembly.Memory({ initial: 1 })
      let top = 8
      const alloc = (n: number) => {
        if (mode === 'full') return 0
        const at = top
        top += Math.ceil(n / 8) * 8 + 8
        return at
      }
      const trace = (
        _l: number,
        _w: number,
        _h: number,
        _c: number,
        _p: number,
        outLen: number,
      ) => {
        if (mode === 'trap') throw new WebAssembly.RuntimeError('unreachable')
        const text = new TextEncoder().encode('0 M 1 2 Z')
        const at = alloc(text.length)
        new Uint8Array(memory.buffer, at, text.length).set(text)
        new Uint32Array(memory.buffer, outLen, 1)[0] = text.length
        return at
      }
      return { exports: { memory, alloc, dealloc() {}, trace } }
    }) as unknown as typeof WebAssembly.instantiate)
    const empty = await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))
    const text = await loadTraceText(empty)
    const map = regionsOf(squares())
    const params = [0, 60, 4, 45, 0, 10, 2]
    expect(await text(map, params)).toBe('0 M 1 2 Z')
    expect(instances).toBe(1)
    // alloc's 0 is no buffer: nothing is copied over the tracer's own data at address 0
    mode = 'full'
    await expect(Promise.resolve().then(() => text(map, params))).rejects.toThrow(/memory/)
    mode = 'trap'
    await expect(Promise.resolve().then(() => text(map, params))).rejects.toThrow(
      WebAssembly.RuntimeError,
    )
    mode = 'ok'
    expect(await text(map, params)).toBe('0 M 1 2 Z')
    // each failure dropped the tracer it left in an unknown state
    expect(instances).toBe(3)
  })
})
