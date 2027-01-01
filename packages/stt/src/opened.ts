// SPDX-License-Identifier: Apache-2.0
// The models and data opened from the model folder, for any onnxruntime build and any way of
// reading files (the worker downloads them, Node reads them from disk).
import type * as Ort from 'onnxruntime-web'
import type { SttModel } from './api'
import { modelFiles, ortVad, ortWhisper, VAD_FILE, VOCAB_FILE, type WhisperConfig } from './model'
import { nativeWhisper, type NativeOrt } from './native'
import { parseVocab, suppressedTokens, tokenizer } from './tokenizer'
import type { OpenedStt } from './transcribe'

type OrtModule = Pick<typeof Ort, 'Tensor' | 'InferenceSession'>

/**
 * `native`: Whisper runs there, and each graph is read when it opens, which must give bytes of
 * its own; Silero stays with `ort`, 31 tiny runs a second of sound
 */
export async function openStt(
  ort: OrtModule,
  model: SttModel,
  read: (name: string) => Promise<Uint8Array>,
  sessionOptions: Ort.InferenceSession.SessionOptions = {},
  native?: NativeOrt,
): Promise<OpenedStt> {
  const [encoderFile, decoderFile, configFile] = modelFiles(model)
  const text = new TextDecoder()
  const openWhisper = async (config: WhisperConfig) => {
    if (native) {
      // one after the other: together the larger model's graphs are over a gigabyte
      const open = native.InferenceSession.create
      const encoder = await open(() => read(encoderFile!))
      const decoder = await open(() => read(decoderFile!)).catch(async (error: unknown) => {
        await encoder.release().catch(() => {})
        throw error
      })
      return {
        whisper: nativeWhisper(native, encoder, decoder, config),
        native: {
          provider: decoder.provider,
          async close() {
            await Promise.allSettled([encoder.release(), decoder.release()])
          },
        },
      }
    }
    const graphs = await Promise.all([read(encoderFile!), read(decoderFile!)])
    const open = (bytes: Uint8Array) => ort.InferenceSession.create(bytes, sessionOptions)
    const [encoder, decoder] = await Promise.all([open(graphs[0]), open(graphs[1])])
    return { whisper: ortWhisper(ort, encoder, decoder, config) }
  }
  const config = JSON.parse(text.decode(await read(configFile!))) as WhisperConfig
  const [vocab, whisper, vad] = await Promise.all([
    read(VOCAB_FILE).then((b) => parseVocab(text.decode(b))),
    openWhisper(config),
    read(VAD_FILE).then((b) => ort.InferenceSession.create(b, sessionOptions)),
  ])
  const tok = tokenizer(vocab, config.n_vocab)
  return {
    ...whisper,
    vad: ortVad(ort, vad),
    tok,
    suppressed: suppressedTokens(tok),
  }
}
