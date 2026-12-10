// SPDX-License-Identifier: Apache-2.0
/**
 * The models in Node, for the command line and MCP (docs/spec/editors.md, Remove Background;
 * docs/spec/image-editor.md, AI → CLI and MCP, and Smart Denoise): the worker's own steps on
 * onnxruntime-web's WebAssembly build, the model read from disk. Nothing is fetched.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { InferenceSession } from 'onnxruntime-web'
import type { Pixels } from './colour'
import { DENOISE_MODEL_FILE, MODEL_FILE } from './folder'
import { MODEL_SIZE, modelInput, subjectMask } from './mask'
import { upscaleTiles } from './upscale-tiles'

type Ort = typeof import('onnxruntime-web')
type Opened = { ort: Ort; session: InferenceSession }

// one session per model file for the process: an MCP server serves many image_apply calls,
// and onnxruntime keeps every session it creates resident
const sessions = new Map<string, () => Promise<Opened>>()

function sessionOf(path: string): () => Promise<Opened> {
  let get = sessions.get(path)
  if (get) return get
  let opened: Promise<Opened> | null = null
  const open = async () => {
    const ort = await import('onnxruntime-web')
    ort.env.logLevel = 'error'
    const session = await ort.InferenceSession.create(readFileSync(path), {
      executionProviders: ['wasm'],
    })
    return { ort, session }
  }
  get = () =>
    (opened ??= open().catch((error: unknown) => {
      opened = null
      throw error
    }))
  sessions.set(path, get)
  return get
}

async function run(get: () => Promise<Opened>, input: Float32Array, dims: number[]) {
  const { ort, session } = await get()
  const output = await session.run({
    [session.inputNames[0]!]: new ort.Tensor('float32', input, dims),
  })
  return output[session.outputNames[0]!]!.data as Float32Array
}

/** the subject's alpha mask (0–255 a pixel) of a picture, by the model in `dir` */
export function nodeSubject(dir: string): (pixels: Pixels) => Promise<Uint8ClampedArray> {
  const get = sessionOf(join(dir, MODEL_FILE))
  return async (pixels) => {
    const map = await run(get, modelInput(pixels), [1, 3, MODEL_SIZE, MODEL_SIZE])
    return subjectMask(map, pixels.width, pixels.height)
  }
}

/** a picture through Smart Denoise's model in `dir`, tile by tile, with its own alpha */
export function nodeDenoise(dir: string): (pixels: Pixels) => Promise<Pixels> {
  const get = sessionOf(join(dir, DENOISE_MODEL_FILE))
  return async (pixels) => {
    const copy = { ...pixels, data: new Uint8ClampedArray(pixels.data) }
    const { width, height, data } = await upscaleTiles(
      (input, h, w) => run(get, input, [1, 3, h, w]),
      copy,
      1,
      { model: 'denoise' },
    )
    return { width, height, data }
  }
}
