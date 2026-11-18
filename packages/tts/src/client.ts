// SPDX-License-Identifier: Apache-2.0
/**
 * The browser client (docs/spec/tts.md, 11): a Worker running the model. STUB until the
 * runtime lands (worker D replaces this file); editors code against `SpeechEngine`.
 */
import type { SpeechEngine } from './api'
import { VOICES } from './voices'

const notYet = (): never => {
  throw new Error('Speech is not available yet')
}

export const speech: SpeechEngine = {
  voices: VOICES,
  availability: async () => ({ state: 'missing' }),
  speak: () => notYet(),
  speakAll: async () => notYet(),
  storedBytes: async () => 0,
  removeStored: async () => {},
}
