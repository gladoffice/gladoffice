// SPDX-License-Identifier: Apache-2.0
/**
 * Speech in Node for the CLI and MCP (docs/spec/tts.md, 11): the same synthesis on
 * onnxruntime-web's WebAssembly build, reading the files from `packages/tts/files/` (or
 * another folder with the same layout). Nothing is downloaded.
 */
import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { SpeechAvailability, SpeechEngine } from './api'
import { speakOpened, type OpenedSpeech } from './engine'
import { loadG2P } from './g2p/load'
import { MODEL_FILE, ortModel, voiceFile } from './model'
import { readVoice } from './synth'
import { speakWhole } from './whole'
import { VOICES } from './voices'

/** the package's own files folder */
const FILES = fileURLToPath(new URL('../files/', import.meta.url))

function bytesUnder(dir: string): number {
  if (!existsSync(dir)) return 0
  return readdirSync(dir, { withFileTypes: true }).reduce(
    (n, e) =>
      n + (e.isDirectory() ? bytesUnder(join(dir, e.name)) : statSync(join(dir, e.name)).size),
    0,
  )
}

/** a speech engine reading its files from `dir` */
export function nodeSpeech(dir = FILES): SpeechEngine {
  let opened: Promise<OpenedSpeech> | null = null
  const read = async (name: string) => new Uint8Array(readFileSync(join(dir, name)))
  const open = async (): Promise<OpenedSpeech> => {
    const ort = await import('onnxruntime-web')
    ort.env.logLevel = 'error'
    const session = await ort.InferenceSession.create(await read(MODEL_FILE))
    const voices = new Map<string, Float32Array>()
    return {
      model: ortModel(ort, session),
      g2p: await loadG2P(read),
      async voice(id) {
        if (!voices.has(id)) voices.set(id, readVoice(await read(voiceFile(id))))
        return voices.get(id)!
      },
    }
  }
  const engine: SpeechEngine = {
    voices: VOICES,
    async availability(): Promise<SpeechAvailability> {
      return existsSync(join(dir, MODEL_FILE))
        ? { state: 'ready', bytes: bytesUnder(dir) }
        : { state: 'missing' }
    },
    async *speak(request, options) {
      options?.signal?.throwIfAborted()
      opened ??= open().catch((error: unknown) => {
        opened = null
        throw error
      })
      yield* speakOpened(await opened, request, options?.signal)
    },
    speakAll: (request, options) => speakWhole(engine.speak(request, options)),
    storedBytes: async () => bytesUnder(dir),
    // the CLI's files are part of its install: nothing to remove
    removeStored: async () => {},
  }
  return engine
}

export const speech: SpeechEngine = nodeSpeech()
