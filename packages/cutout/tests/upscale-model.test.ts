// SPDX-License-Identifier: Apache-2.0
// Smart Upscale & Enhance's real model (docs/spec/image-editor.md, Smart Upscale & Enhance) in onnxruntime-web's
// WebAssembly build under Node: tiles with the receptive field's margin give exactly the
// whole-picture result, and colours hidden under transparent pixels leave no fringe.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type * as Ort from 'onnxruntime-web'
import { expect, it } from 'vitest'
import { UPSCALE_MODEL_FILE } from '../src/protocol'
import { upscaleTiles, type RunModel } from '../src/upscale-tiles'

it('the model upscales a small picture 4x and tiled equals whole', async () => {
  // the package's Node entry (the browser one is what Vitest's conditions would pick)
  const dist = dirname(createRequire(import.meta.url).resolve('onnxruntime-web'))
  const ort = (await import(
    /* @vite-ignore */ pathToFileURL(join(dist, 'ort.node.min.mjs')).href
  )) as typeof Ort
  const model = readFileSync(new URL(`../assets/${UPSCALE_MODEL_FILE}`, import.meta.url))
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
  const run: RunModel = async (input, height, width) => {
    const output = await session.run({
      input: new ort.Tensor('float32', input, [1, 3, height, width]),
    })
    expect(output.output!.dims).toEqual([1, 3, height * 4, width * 4])
    return output.output!.data as Float32Array
  }
  // a picture wider than a tile and both its margins, so the second tile sees only its
  // neighbours: a gradient with a hard edge and some texture
  const width = 88
  const height = 24
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      data[i] = x * 3
      data[i + 1] = x > 40 ? 220 : 30
      data[i + 2] = ((x * 7) ^ (y * 13)) & 255
      data[i + 3] = 255
    }
  const copy = () => ({ width, height, data: new Uint8ClampedArray(data) })
  const whole = await upscaleTiles(run, copy(), 4, { tile: Math.max(width, height) })
  const tiles: number[] = []
  const tiled = await upscaleTiles(run, copy(), 4, {
    onTiles: (_done, total) => tiles.push(total),
    tile: 48,
  })
  expect(tiles[0]).toBe(2)
  expect(whole.width).toBe(width * 4)
  expect(whole.height).toBe(height * 4)
  expect(Buffer.from(tiled.data).equals(Buffer.from(whole.data))).toBe(true)
  // it is an upscale, not a blank: the hard edge stays hard at 4x
  const at = (x: number, y: number) => whole.data[(y * whole.width + x) * 4 + 1]!
  expect(at(4 * 30, 40)).toBeLessThan(80)
  expect(at(4 * 50, 40)).toBeGreaterThan(170)

  // colours hidden under transparent pixels change no visible pixel (a white shape beside
  // transparency whose hidden colours are black, or noise)
  const cutout = (hidden: (x: number, y: number) => number[]) => {
    const p = { width: 32, height: 16, data: new Uint8ClampedArray(32 * 16 * 4) }
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 32; x++)
        p.data.set(x < 16 ? [255, 255, 255, 255] : [...hidden(x, y), 0], (y * 32 + x) * 4)
    return p
  }
  const black = await upscaleTiles(
    run,
    cutout(() => [0, 0, 0]),
    1,
  )
  const noise = await upscaleTiles(
    run,
    cutout((x, y) => [(x * 37) & 255, (y * 91) & 255, 128]),
    1,
  )
  expect(Buffer.from(noise.data).equals(Buffer.from(black.data))).toBe(true)
  // the transparent pixels stay transparent, the shape stays white
  expect([...black.data.subarray((8 * 32 + 20) * 4 + 3, (8 * 32 + 20) * 4 + 4)]).toEqual([0])
  expect(black.data[(8 * 32 + 4) * 4]).toBeGreaterThan(245)
}, 60_000)
