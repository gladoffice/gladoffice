// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in sounds' names in a UI language, for an editor outside the artboard (the Audio
 * editor's Import audio, docs/spec/audio.md, Sound effects).
 */
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import { artboardStringsIn } from '../i18n/strings-in'
import { SOUND_LABELS } from './labels'

export async function soundLabelsIn(lang: string): Promise<Record<SfxId, string>> {
  const text = await artboardStringsIn(lang)
  const ids = Object.keys(SOUND_LABELS) as SfxId[]
  return Object.fromEntries(ids.map((id) => [id, text(SOUND_LABELS[id])])) as Record<SfxId, string>
}
