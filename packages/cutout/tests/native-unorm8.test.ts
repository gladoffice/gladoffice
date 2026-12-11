// SPDX-License-Identifier: Apache-2.0
// The native runtime's 8-bit answers against the page's own conversion of its float32 answers,
// for each tiled model (docs/spec/native-compute.md, Commands, 8-bit pixels): the built addon
// (GLADOFFICE_ADDON) with ONNX Runtime in GLADOFFICE_NATIVE_RESOURCES/onnxruntime/ and the real
// models; skipped without them (the denoise model without its pack).
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeFrame } from '@gladoffice/platform/native-compute'
import { afterAll, describe, expect, it } from 'vitest'
import { DENOISE_MODEL_FILE, UPSCALE_MODEL_FILE } from '../src/protocol'
import { TILE_MODELS, toUnorm8, unorm8ToFloat } from '../src/upscale-tiles'

type Command = (meta: unknown, body?: Uint8Array) => Promise<Uint8Array>
const addonFile = process.env.GLADOFFICE_ADDON
const resources = process.env.GLADOFFICE_NATIVE_RESOURCES
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const models = {
  upscale: file(`../assets/${UPSCALE_MODEL_FILE}`),
  denoise: file(`../denoise/${DENOISE_MODEL_FILE}`),
}
const folder = mkdtempSync(join(tmpdir(), 'native-unorm8-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

let loaded: Record<string, Command> | undefined
const addon = () => (loaded ??= open())

function open(): Record<string, Command> {
  const module = { exports: {} as Record<string, unknown> }
  process.dlopen(module, addonFile!)
  const start = module.exports.startCompute as (folders: unknown, emit: () => void) => void
  start({ config: folder, data: folder, cache: folder, resources: [resources] }, () => {})
  return module.exports as Record<string, Command>
}

/** a picture's planar RGB bytes with gradients, edges and noise */
function fixture(height: number, width: number): Uint8Array {
  return Uint8Array.from({ length: 3 * height * width }, (_, i) => {
    const c = Math.floor(i / (height * width))
    const y = Math.floor(i / width) % height
    const x = i % width
    return (x * 7 + y * 13 + c * 50 + ((x * y) % 17) * 9 + (x > width / 2 ? 90 : 0)) & 255
  })
}

describe.skipIf(!addonFile || !resources)('the native runtime in 8-bit pixels', () => {
  const cases = [
    { model: 'upscale', side: 40, blocks: [1, 2, 4] },
    { model: 'denoise', side: 32, blocks: [1] },
  ] as const
  for (const { model, side, blocks } of cases)
    it.skipIf(!existsSync(models[model]))(
      `gives the page's own bytes of its float32 answer: ${model}`,
      async () => {
        const native = addon()
        const answer = await native.native_onnx_load!(null, readFileSync(models[model]))
        const { session, inputs } = JSON.parse(new TextDecoder().decode(answer)) as {
          session: number
          inputs: { name: string }[]
        }
        const dims = [1, 3, side, side]
        const bytes = fixture(side, side)
        const run = async (body: Uint8Array, unorm8?: number) => {
          const input = { name: inputs[0]!.name, dtype: 'float32', dims, offset: 0 }
          const meta = unorm8
            ? { session, unorm8, inputs: [{ ...input, unorm8: true, length: body.length }] }
            : { session, inputs: [{ ...input, length: body.byteLength }] }
          const frame = decodeFrame(new Uint8Array(await native.native_onnx_run!(meta, body)))
          return { ...frame, meta: frame.meta as { outputs: { dtype: string }[] } }
        }
        const floats = unorm8ToFloat(bytes)
        const float32 = await run(new Uint8Array(floats.buffer))
        const output = new Float32Array(float32.bytes.slice().buffer)
        const outSide = side * TILE_MODELS[model].native
        for (const block of blocks) {
          const answer = await run(bytes, block)
          expect(answer.meta.outputs[0]!.dtype).toBe('uint8')
          const expected = toUnorm8(output, 3, outSide, outSide, block)
          expect(answer.bytes.length).toBe(expected.length)
          expect(Buffer.compare(answer.bytes, expected), `block ${block}`).toBe(0)
        }
        await native.native_onnx_release!({ session })
      },
      120_000,
    )
})
