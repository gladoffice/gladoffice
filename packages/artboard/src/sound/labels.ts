// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in sounds' labels (docs/spec/sound-effects.md, Sounds): artboard dictionary keys,
 * so every editor that lists the sounds shows the same words (the Audio editor's Import audio,
 * docs/spec/audio.md, Sound effects). No signal code and no animation code: cheap to import;
 * the names in another language come from `./label-names`.
 */
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import type { MessageKey } from '../i18n/en'

/** each sound's label: an artboard dictionary key with the `|sound` context ("Push" is a transition too) */
export const SOUND_LABELS: Record<SfxId, MessageKey> = {
  applause: 'Applause|sound',
  arrow: 'Arrow|sound',
  breeze: 'Breeze|sound',
  camera: 'Camera|sound',
  'cash-register': 'Cash register|sound',
  chime: 'Chime|sound',
  click: 'Click|sound',
  coin: 'Coin|sound',
  'drum-roll': 'Drum roll|sound',
  hammer: 'Hammer|sound',
  laser: 'Laser|sound',
  push: 'Push|sound',
  typewriter: 'Typewriter|sound',
  whoosh: 'Whoosh|sound',
  wind: 'Wind|sound',
  pop: 'Pop|sound',
  'page-turn': 'Page turn|sound',
  sparkle: 'Sparkle|sound',
  success: 'Success|sound',
  boing: 'Boing|sound',
  'record-scratch': 'Record scratch|sound',
  thud: 'Thud|sound',
}
