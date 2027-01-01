// SPDX-License-Identifier: Apache-2.0
import type { TtsVoice } from '@gladoffice/tts'
import { describe, expect, it } from 'vitest'
import { en } from '../src/locales/en'
import { voiceLabel } from '../src/voice-label'

const t = (key: keyof typeof en, values: Record<string, string | number> = {}) =>
  en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]))

const voices: TtsVoice[] = [
  { id: 'zf_001', lang: 'zh', gender: 'female' },
  { id: 'zm_010', lang: 'zh', gender: 'male' },
  { id: 'zf_044', lang: 'zh', gender: 'female' },
  { id: 'af_maple', lang: 'en', gender: 'female' },
  { id: 'bf_vale', lang: 'en', gender: 'female' },
  { id: 'am_michael', lang: 'en', gender: 'male' },
  { id: 'robot', gender: 'male' },
]

describe('voiceLabel', () => {
  it('numbers Chinese voices by gender and names English voices by their own name', () => {
    expect(voices.map((v) => voiceLabel(v, voices, t))).toEqual([
      'Woman 1',
      'Man 1',
      'Woman 2',
      'Maple (woman)',
      'Vale (woman, British)',
      'Michael (man)',
      'Robot voice',
    ])
  })
})
