// SPDX-License-Identifier: Apache-2.0
// Smart Denoise's real model (docs/spec/image-editor.md, Smart Denoise) in onnxruntime-web's
// WebAssembly build under Node, when the denoise pack is fetched (it is not in git).
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type * as Ort from 'onnxruntime-web'
import { expect, it } from 'vitest'
import { DENOISE_MODEL_FILE } from '../src/protocol'
import { upscaleTiles, type RunModel } from '../src/upscale-tiles'

const model = fileURLToPath(new URL(`../denoise/${DENOISE_MODEL_FILE}`, import.meta.url))

it.skipIf(!existsSync(model))(
  'smart denoise lowers the noise of a noisy picture and tiles join without seams',
  async () => {
    const dist = dirname(createRequire(import.meta.url).resolve('onnxruntime-web'))
    const ort = (await import(
      /* @vite-ignore */ pathToFileURL(join(dist, 'ort.node.min.mjs')).href
    )) as typeof Ort
    const session = await ort.InferenceSession.create(readFileSync(model), {
      executionProviders: ['wasm'],
    })
    const run: RunModel = async (input, height, width) => {
      const output = await session.run({
        input: new ort.Tensor('float32', input, [1, 3, height, width]),
      })
      return output.output!.data as Float32Array
    }
    // smooth gradients with an edge, and a fixed pseudo-random noise of about σ 25
    const width = 96
    const height = 64
    const clean = new Uint8ClampedArray(width * height * 4)
    const noisy = new Uint8ClampedArray(clean.length)
    let seed = 7
    const noise = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return ((seed / 0x7fffffff) * 2 - 1) * 43
    }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        clean.set([60 + x, x > 50 ? 200 : 70, 40 + y * 2, 255], i)
        for (let c = 0; c < 3; c++) noisy[i + c] = clean[i + c]! + noise()
        noisy[i + 3] = 255
      }
    const psnr = (a: Uint8ClampedArray) => {
      let sum = 0
      for (let i = 0; i < a.length; i++) if (i % 4 !== 3) sum += (a[i]! - clean[i]!) ** 2
      return 10 * Math.log10(255 ** 2 / (sum / ((a.length / 4) * 3)))
    }
    const copy = () => ({ width, height, data: new Uint8ClampedArray(noisy) })
    const whole = await upscaleTiles(run, copy(), 1, { model: 'denoise' })
    expect(psnr(whole.data)).toBeGreaterThan(psnr(noisy) + 6)
    const tiled = await upscaleTiles(run, copy(), 1, { model: 'denoise', tile: 48 })
    let diff = 0
    for (let i = 0; i < whole.data.length; i++) diff += Math.abs(whole.data[i]! - tiled.data[i]!)
    expect(diff / whole.data.length).toBeLessThan(2)
  },
  300_000,
)
