// SPDX-License-Identifier: Apache-2.0
/**
 * The shipped voices (docs/spec/tts.md, 1; owner, 2026-11-18): a Chinese woman's and man's
 * voice, and the model's three English voices, all women's (v1.1-zh has no English man's
 * voice; the English choice may still change after the owner has listened).
 */
import type { TtsVoice } from './api'

export const VOICES: readonly TtsVoice[] = [
  { id: 'zf_001', lang: 'zh', gender: 'female' },
  { id: 'zm_010', lang: 'zh', gender: 'male' },
  { id: 'af_maple', lang: 'en', gender: 'female' },
  { id: 'af_sol', lang: 'en', gender: 'female' },
  { id: 'bf_vale', lang: 'en', gender: 'female' },
]
