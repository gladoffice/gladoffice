// SPDX-License-Identifier: Apache-2.0
// Speech to text in Node for the CLI and MCP (docs/spec/stt.md, 5): the same pipeline on
// onnxruntime-web's WebAssembly build, reading the model folder from disk.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import type { SttAvailability, SttModel, Transcriber } from './api'
import { neededFiles } from './model'
import { openStt } from './opened'
import { transcribeOpened, type OpenedStt } from './transcribe'

/** One set of sessions per model. The sources use files/ beside src/. A bundle passes its folder. */
export function nodeTranscriber(
  dir = fileURLToPath(new URL('../files/', import.meta.url)),
): Transcriber {
  const opened = new Map<SttModel, Promise<OpenedStt>>()
  const open = async (model: SttModel): Promise<OpenedStt> => {
    const ort = await import('onnxruntime-web')
    ort.env.logLevel = 'error'
    return openStt(ort, model, async (name) => gunzipSync(readFileSync(join(dir, `${name}.gz`))))
  }
  return {
    async availability(model = 'base'): Promise<SttAvailability> {
      const files = neededFiles(model).map((name) => join(dir, `${name}.gz`))
      return files.every((file) => existsSync(file))
        ? { state: 'ready', bytes: files.reduce((n, file) => n + statSync(file).size, 0) }
        : { state: 'missing' }
    },
    async transcribe(request, options) {
      options?.signal?.throwIfAborted()
      const model = request.model ?? 'base'
      let session = opened.get(model)
      if (!session) {
        session = open(model)
        session.catch(() => opened.delete(model))
        opened.set(model, session)
      }
      const stt = await session
      try {
        return await transcribeOpened(stt, request, options)
      } catch (error) {
        if (!options?.signal?.aborted) opened.delete(model)
        throw error
      }
    },
  }
}
