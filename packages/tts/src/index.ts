// SPDX-License-Identifier: Apache-2.0
/** Offline text to speech (docs/spec/tts.md): the pure parts and the public types. */
export type * from './api'
export { VOICES } from './voices'
export { phonemize, type G2P } from './g2p'
export { phonemeString, type EnglishG2P, type PhonemeWord } from './g2p/types'
export { MAX_TOKENS, tokenize, tokenizeWords, VOCAB } from './tokenize'
export { chunkWords } from './chunk'
export { FRAME_SAMPLES, SAMPLE_RATE, wordTimes } from './timing'
export {
  collect,
  joinChunks,
  level,
  readVoice,
  speechWav,
  styleFor,
  synthesize,
  synthesizeAll,
  type SpeechModel,
  type SynthOptions,
} from './synth'
