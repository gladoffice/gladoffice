// SPDX-License-Identifier: Apache-2.0
// The Bergamot engine with the models of one route (docs/spec/translate-offline.md). It runs on the
// thread that calls it and never gives its memory back, so another route opens another engine.
import type { EngineText } from './api'
import { sentences } from './sentences'
import { loadBergamot, type Bergamot } from './vendor/bergamot/bergamot-translator'

/** a model folder's files by name: `model.bin`, `lex.bin`, `vocab.spm` or one for each side */
export type ModelFiles = ReadonlyMap<string, Uint8Array>

/** What Firefox runs these models with (translations-engine.worker.js). */
const CONFIG = Object.entries({
  'beam-size': 1,
  normalize: '1.0',
  'word-penalty': 0,
  'max-length-break': 128,
  'mini-batch-words': 1024,
  workspace: 128,
  'max-length-factor': '2.0',
  'skip-cost': true,
  'cpu-threads': 0,
  quiet: true,
  'quiet-translation': true,
  'gemm-precision': 'int8shiftAlphaAll',
  alignment: 'soft',
})
  .map(([key, value]) => `${key}: ${value}\n`)
  .join('')

const start = (wasmBinary: Uint8Array) =>
  new Promise<Bergamot>((resolve, reject) => {
    const engine = loadBergamot({
      INITIAL_MEMORY: 40 * 1024 * 1024,
      wasmBinary,
      print: () => {},
      printErr: () => {},
      onAbort: (reason) => reject(new Error(`The translation engine stopped: ${String(reason)}`)),
      // called before loadBergamot returns when the module is ready at once
      onRuntimeInitialized: () => queueMicrotask(() => resolve(engine)),
      getOrCreateSentenceSegmenter: (lang) => ({ segment: (text) => sentences(lang, text) }),
    })
  })

export interface Engine {
  translate(text: EngineText): string
}

export async function openEngine(
  wasm: Uint8Array,
  route: readonly { folder: string; files: ModelFiles }[],
): Promise<Engine> {
  const engine = await start(wasm)
  const memory = (folder: string, files: ModelFiles, name: string, alignment = 64) => {
    const bytes = files.get(name)
    if (!bytes) throw new Error(`The translation model ${folder} has no ${name}`)
    const aligned = new engine.AlignedMemory(bytes.length, alignment)
    aligned.getByteArrayView().set(bytes)
    return aligned
  }
  const models = route.map(({ folder, files }) => {
    const vocabularies = new engine.AlignedMemoryList()
    for (const name of files.has('vocab.spm') ? ['vocab.spm'] : ['srcvocab.spm', 'trgvocab.spm'])
      vocabularies.push_back(memory(folder, files, name))
    const [from, to] = folder.split(/-(?=en$)|(?<=^en)-/) as [string, string]
    return new engine.TranslationModel(
      from,
      to,
      CONFIG,
      memory(folder, files, 'model.bin', 256),
      memory(folder, files, 'lex.bin'),
      vocabularies,
      null,
    )
  })
  const service = new engine.BlockingService({ cacheSize: 0 })
  return {
    translate({ text, html }) {
      const messages = new engine.VectorString()
      const options = new engine.VectorResponseOptions()
      messages.push_back(text)
      options.push_back({ qualityScores: false, alignment: html, html })
      const [first, second] = models
      const responses = second
        ? service.translateViaPivoting(first!, second, messages, options)
        : service.translate(first!, messages, options)
      const response = responses.get(0)
      const translated = response.getTranslatedText()
      for (const each of [messages, options, response, responses]) each.delete()
      return translated
    },
  }
}
