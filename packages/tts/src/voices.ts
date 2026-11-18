// SPDX-License-Identifier: Apache-2.0
/**
 * The shipped voices (docs/spec/tts.md, 1; chosen by screening, 2026-11-18): eight Chinese
 * voices, four women and four men, and four English ones. The first voice of each language is
 * its default. `am_adam` is a Kokoro v1.0 voice used on the v1.1-zh model (v1.1-zh has no
 * English man's voice); it may be dropped after the owner has listened.
 */
import type { TtsVoice } from './api'

export const VOICES: readonly TtsVoice[] = [
  { id: 'zf_044', lang: 'zh', gender: 'female' },
  { id: 'zf_040', lang: 'zh', gender: 'female' },
  { id: 'zf_043', lang: 'zh', gender: 'female' },
  { id: 'zf_072', lang: 'zh', gender: 'female' },
  { id: 'zm_095', lang: 'zh', gender: 'male' },
  { id: 'zm_033', lang: 'zh', gender: 'male' },
  { id: 'zm_025', lang: 'zh', gender: 'male' },
  { id: 'zm_096', lang: 'zh', gender: 'male' },
  { id: 'af_maple', lang: 'en', gender: 'female' },
  { id: 'af_sol', lang: 'en', gender: 'female' },
  { id: 'bf_vale', lang: 'en', gender: 'female' },
  { id: 'am_adam', lang: 'en', gender: 'male' },
]
