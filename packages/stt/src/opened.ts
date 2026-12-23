// SPDX-License-Identifier: Apache-2.0
// The models and data opened from the model folder, for any onnxruntime build and any way of
// reading files (the worker downloads them, Node reads them from disk).
import type * as Ort from 'onnxruntime-web'
import type { SttModel } from './api'
import { modelFiles, ortVad, ortWhisper, VAD_FILE, VOCAB_FILE, type WhisperConfig } from './model'
import { parseVocab, suppressedTokens, tokenizer } from './tokenizer'
import type { OpenedStt } from './transcribe'

type OrtModule = Pick<typeof Ort, 'Tensor' | 'InferenceSession'>

export async function openStt(
  ort: OrtModule,
  model: SttModel,
  read: (name: string) => Promise<Uint8Array>,
  sessionOptions: Ort.InferenceSession.SessionOptions = {},
): Promise<OpenedStt> {
  const [encoderFile, decoderFile, configFile] = modelFiles(model)
  const text = new TextDecoder()
  const [config, vocab, encoder, decoder, vad] = await Promise.all([
    read(configFile!).then((b) => JSON.parse(text.decode(b)) as WhisperConfig),
    read(VOCAB_FILE).then((b) => parseVocab(text.decode(b))),
    read(encoderFile!).then((b) => ort.InferenceSession.create(b, sessionOptions)),
    read(decoderFile!).then((b) => ort.InferenceSession.create(b, sessionOptions)),
    read(VAD_FILE).then((b) => ort.InferenceSession.create(b, sessionOptions)),
  ])
  const tok = tokenizer(vocab, config.n_vocab)
  return {
    whisper: ortWhisper(ort, encoder, decoder, config),
    vad: ortVad(ort, vad),
    tok,
    suppressed: suppressedTokens(tok),
  }
}
