// SPDX-License-Identifier: Apache-2.0
/** The shipped voices (docs/spec/tts.md, 1): provisional until the owner has listened. */
import type { TtsVoice } from './api'

export const VOICES: readonly TtsVoice[] = [
  { id: 'zf_001', lang: 'zh', gender: 'female' },
  { id: 'zm_010', lang: 'zh', gender: 'male' },
  { id: 'af_maple', lang: 'en', gender: 'female' },
]
