// SPDX-License-Identifier: Apache-2.0
// Colorize's real model (docs/spec/image-editor.md, Colorize) in onnxruntime-web's WebAssembly
// build under Node, when the colorize release pack is installed (`bun run assets:fetch`).
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type * as Ort from 'onnxruntime-web'
import { expect, it } from 'vitest'
import { COLORIZE_SIZE, colorizeInput, lightness, mergeChroma } from '../src/colorize'
import { COLORIZE_MODEL_FILE } from '../src/folder'

const file = fileURLToPath(new URL(`../colorize/${COLORIZE_MODEL_FILE}`, import.meta.url))

it.skipIf(!existsSync(file))(
  'colorize gives colour and keeps the luma within one level (needs the colorize pack)',
  async () => {
    const dist = dirname(createRequire(import.meta.url).resolve('onnxruntime-web'))
    const ort = (await import(
      /* @vite-ignore */ pathToFileURL(join(dist, 'ort.node.min.mjs')).href
    )) as typeof Ort
    const session = await ort.InferenceSession.create(readFileSync(file), {
      executionProviders: ['wasm'],
    })
    // a grey landscape: a bright sky over textured ground, larger than the model's input
    const width = 640
    const height = 480
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const v =
          y < 200
            ? 200 + (y / 200) * 30
            : 70 + 40 * Math.sin(x * 0.3 + Math.sin(y * 0.2) * 3) * Math.cos(y * 0.25)
        data.set([v, v, v, 255], (y * width + x) * 4)
      }
    const picture = { width, height, data }
    const input = colorizeInput(picture)
    const output = await session.run({
      input: new ort.Tensor('float32', input, [1, 3, COLORIZE_SIZE, COLORIZE_SIZE]),
    })
    expect(output.ab!.dims).toEqual([1, 2, COLORIZE_SIZE, COLORIZE_SIZE])
    const coloured = mergeChroma(picture, output.ab!.data as Float32Array)
    let chroma = 0
    let worst = 0
    for (let i = 0; i < coloured.length; i += 4) {
      const [r, g, b] = [coloured[i]!, coloured[i + 1]!, coloured[i + 2]!]
      chroma += Math.max(r, g, b) - Math.min(r, g, b)
      worst = Math.max(
        worst,
        Math.abs(lightness(r, g, b) - lightness(data[i]!, data[i]!, data[i]!)),
      )
    }
    expect(chroma / (width * height)).toBeGreaterThan(8)
    expect(worst * 2.55).toBeLessThanOrEqual(1)
  },
  300_000,
)
