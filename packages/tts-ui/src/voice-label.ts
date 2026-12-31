// SPDX-License-Identifier: Apache-2.0
/**
 * A voice's name in the speech dialog (docs/spec/tts.md, 6): Chinese voices are numbered by
 * gender in the list's order ("Woman 2"); English voices carry the model's own name, the part
 * of the id after the underscore ("Maple (woman)"), and British ones say so (`b` prefix).
 */
import type { TtsVoice } from '@gladoffice/tts'
import type { Key } from './i18n'

type Translate = (key: Key, values?: Record<string, string | number>) => string

export function voiceLabel(voice: TtsVoice, voices: readonly TtsVoice[], t: Translate): string {
  if (!voice.lang) return t('robotVoice')
  const woman = voice.gender === 'female'
  if (voice.lang === 'zh') {
    const n =
      voices
        .filter((v) => v.lang === voice.lang && v.gender === voice.gender)
        .findIndex((v) => v.id === voice.id) + 1
    return t(woman ? 'womanN' : 'manN', { n })
  }
  const raw = voice.id.slice(voice.id.indexOf('_') + 1)
  const name = raw.charAt(0).toUpperCase() + raw.slice(1)
  if (voice.id.startsWith('b')) return t(woman ? 'namedWomanBritish' : 'namedManBritish', { name })
  return t(woman ? 'namedWoman' : 'namedMan', { name })
}
