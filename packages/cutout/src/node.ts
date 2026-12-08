// SPDX-License-Identifier: Apache-2.0
/**
 * The one-click cut-out in Node, for the command line and MCP (docs/spec/editors.md, Remove
 * Background; docs/spec/image-editor.md, AI → CLI and MCP): the worker's own steps
 * (modelInput, the model, subjectMask) on onnxruntime-web's WebAssembly build, the model read
 * from disk. Nothing is fetched.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Pixels } from './colour'
import { MODEL_FILE } from './folder'
import { MODEL_SIZE, modelInput, subjectMask } from './mask'

type Finder = (pixels: Pixels) => Promise<Uint8ClampedArray>
// one session per model folder for the process: an MCP server serves many image_apply calls,
// and onnxruntime keeps every session it creates resident
const finders = new Map<string, Finder>()

/** the subject's alpha mask (0–255 a pixel) of a picture, by the model in `dir` */
export function nodeSubject(dir: string): Finder {
  let finder = finders.get(dir)
  if (!finder) finders.set(dir, (finder = newFinder(dir)))
  return finder
}

function newFinder(dir: string): Finder {
  type Ort = typeof import('onnxruntime-web')
  let opened: Promise<{ ort: Ort; session: import('onnxruntime-web').InferenceSession }> | null =
    null
  const open = async () => {
    const ort = await import('onnxruntime-web')
    ort.env.logLevel = 'error'
    const session = await ort.InferenceSession.create(readFileSync(join(dir, MODEL_FILE)), {
      executionProviders: ['wasm'],
    })
    return { ort, session }
  }
  return async (pixels) => {
    opened ??= open().catch((error: unknown) => {
      opened = null
      throw error
    })
    const { ort, session } = await opened
    const input = new ort.Tensor('float32', modelInput(pixels), [1, 3, MODEL_SIZE, MODEL_SIZE])
    const output = await session.run({ [session.inputNames[0]!]: input })
    const map = output[session.outputNames[0]!]!.data as Float32Array
    return subjectMask(map, pixels.width, pixels.height)
  }
}
