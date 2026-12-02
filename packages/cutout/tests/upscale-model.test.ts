// SPDX-License-Identifier: Apache-2.0
// AI Upscale & Enhance's real model (docs/spec/image-editor.md, AI Upscale & Enhance) in onnxruntime-web's
// WebAssembly build under Node: tiles with the receptive field's margin give exactly the
// whole-picture result.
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
  const pixels = { width, height, data }
  const whole = await upscaleTiles(run, pixels, 4, undefined, Math.max(width, height))
  const tiles: number[] = []
  const tiled = await upscaleTiles(run, pixels, 4, (_done, total) => tiles.push(total), 48)
  expect(tiles[0]).toBe(2)
  expect(whole.width).toBe(width * 4)
  expect(whole.height).toBe(height * 4)
  expect(Buffer.from(tiled.data).equals(Buffer.from(whole.data))).toBe(true)
  // it is an upscale, not a blank: the hard edge stays hard at 4x
  const at = (x: number, y: number) => whole.data[(y * whole.width + x) * 4 + 1]!
  expect(at(4 * 30, 40)).toBeLessThan(80)
  expect(at(4 * 50, 40)).toBeGreaterThan(170)
}, 60_000)
