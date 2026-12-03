// SPDX-License-Identifier: Apache-2.0
/**
 * The sound effects' list (docs/spec/sound-effects.md, Sounds), without any signal code, so
 * the editor can import it cheaply: each id, its English label (an artboard dictionary
 * key), the file name written into PowerPoint files (PowerPoint's own for its built-ins),
 * its length in seconds and its author: whoever wrote its recipe. Every sound is
 * synthesized; five are analysed from reference recordings (`modelled.ts`). Each has a
 * category and English search words (tags) for the sound effects library
 * (docs/spec/libraries.md, 4). The 79 SFX1 sounds follow the first 22 (`sfx1/ids.ts`).
 */
import { SFX1 } from './sfx1/ids'

/** the sound effects library's categories, in the rail's order; each id is its English name */
export const SFX_CATEGORIES = [
  'interface',
  'transitions',
  'nature',
  'objects',
  'people',
  'music',
  'cartoon',
  'ambience',
] as const

export type SfxCategory = (typeof SFX_CATEGORIES)[number]

/** who wrote the synthesized sounds' recipes */
const RECIPES = 'Claude Opus 5.5 medium'

export const SFX = [
  {
    id: 'applause',
    category: 'people',
    tags: ['clapping', 'crowd', 'cheer', 'audience', 'ovation'],
    label: 'Applause',
    file: 'applause.wav',
    seconds: 3.2,
    author: 'GPT 6.1 Sol xhigh',
    source: 'AudioSea, Freesound 583130 (CC0); Joseph SARDIN, BigSoundBank 1765, 1766, 1767 (CC0)',
  },
  {
    id: 'arrow',
    category: 'transitions',
    tags: ['shot', 'fly', 'archery', 'hit'],
    label: 'Arrow',
    file: 'arrow.wav',
    seconds: 0.6,
    author: RECIPES,
  },
  {
    id: 'breeze',
    category: 'nature',
    tags: ['air', 'gentle', 'calm', 'outdoors'],
    label: 'Breeze',
    file: 'breeze.wav',
    seconds: 2,
    author: RECIPES,
  },
  {
    id: 'camera',
    category: 'objects',
    tags: ['shutter', 'photo', 'snapshot', 'picture'],
    label: 'Camera',
    file: 'camera.wav',
    seconds: 0.37,
    author: RECIPES,
    source: 'Joseph SARDIN, BigSoundBank 2394 (CC0)',
  },
  {
    id: 'cash-register',
    category: 'objects',
    tags: ['till', 'money', 'sale', 'shop', 'purchase'],
    label: 'Cash register',
    file: 'cashreg.wav',
    seconds: 1.7,
    author: RECIPES,
    source: 'kyles, Freesound 452572 (CC0)',
  },
  {
    id: 'chime',
    category: 'music',
    tags: ['bell', 'ding', 'notification', 'ring'],
    label: 'Chime',
    file: 'chime.wav',
    seconds: 2,
    author: RECIPES,
  },
  {
    id: 'click',
    category: 'interface',
    tags: ['tap', 'button', 'select', 'mouse'],
    label: 'Click',
    file: 'click.wav',
    seconds: 0.08,
    author: RECIPES,
  },
  {
    id: 'coin',
    category: 'interface',
    tags: ['money', 'collect', 'game', 'pickup'],
    label: 'Coin',
    file: 'coin.wav',
    seconds: 0.6,
    author: RECIPES,
  },
  {
    id: 'drum-roll',
    category: 'music',
    tags: ['drums', 'suspense', 'reveal', 'snare'],
    label: 'Drum roll',
    file: 'drumroll.wav',
    seconds: 3,
    author: RECIPES,
  },
  {
    id: 'hammer',
    category: 'objects',
    tags: ['hit', 'knock', 'nail', 'build', 'tool'],
    label: 'Hammer',
    file: 'hammer.wav',
    seconds: 0.637,
    author: RECIPES,
    source: 'Julien_Matthey, Freesound 118341 (CC0)',
  },
  {
    id: 'laser',
    category: 'cartoon',
    tags: ['zap', 'sci-fi', 'space', 'beam', 'shot'],
    label: 'Laser',
    file: 'laser.wav',
    seconds: 0.5,
    author: RECIPES,
  },
  {
    id: 'push',
    category: 'transitions',
    tags: ['swipe', 'slide', 'transition'],
    label: 'Push',
    file: 'push.wav',
    seconds: 0.6,
    author: RECIPES,
  },
  {
    id: 'typewriter',
    category: 'objects',
    tags: ['typing', 'keys', 'write', 'type'],
    label: 'Typewriter',
    file: 'typewriter.wav',
    seconds: 1.6,
    author: RECIPES,
  },
  {
    id: 'whoosh',
    category: 'transitions',
    tags: ['swoosh', 'swish', 'fast', 'swipe', 'transition'],
    label: 'Whoosh',
    file: 'whoosh.wav',
    seconds: 0.8,
    author: RECIPES,
  },
  {
    id: 'wind',
    category: 'nature',
    tags: ['gust', 'storm', 'blow', 'weather'],
    label: 'Wind',
    file: 'wind.wav',
    seconds: 2.4,
    author: RECIPES,
  },
  {
    id: 'pop',
    category: 'interface',
    tags: ['bubble', 'appear', 'plop'],
    label: 'Pop',
    file: 'pop.wav',
    seconds: 0.15,
    author: RECIPES,
  },
  {
    id: 'page-turn',
    category: 'transitions',
    tags: ['paper', 'book', 'flip', 'turn'],
    label: 'Page turn',
    file: 'pageturn.wav',
    seconds: 1.27,
    author: RECIPES,
    source: 'Joseph SARDIN, BigSoundBank 2211 (CC0)',
  },
  {
    id: 'sparkle',
    category: 'interface',
    tags: ['magic', 'shine', 'twinkle', 'glitter'],
    label: 'Sparkle',
    file: 'sparkle.wav',
    seconds: 1.2,
    author: RECIPES,
  },
  {
    id: 'success',
    category: 'interface',
    tags: ['win', 'complete', 'done', 'achievement', 'ding'],
    label: 'Success',
    file: 'success.wav',
    seconds: 1,
    author: RECIPES,
  },
  {
    id: 'boing',
    category: 'cartoon',
    tags: ['spring', 'bounce', 'jump'],
    label: 'Boing',
    file: 'boing.wav',
    seconds: 0.9,
    author: RECIPES,
  },
  {
    id: 'record-scratch',
    category: 'cartoon',
    tags: ['vinyl', 'dj', 'rewind', 'stop'],
    label: 'Record scratch',
    file: 'scratch.wav',
    seconds: 0.7,
    author: RECIPES,
  },
  {
    id: 'thud',
    category: 'cartoon',
    tags: ['fall', 'drop', 'bump', 'heavy'],
    label: 'Thud',
    file: 'thud.wav',
    seconds: 0.5,
    author: RECIPES,
  },
  ...SFX1,
] as const

export type SfxId = (typeof SFX)[number]['id']

export const SFX_IDS: readonly SfxId[] = SFX.map((s) => s.id)

/** a sound's entry: every one has an author */
export interface SfxInfo {
  id: SfxId
  label: string
  file: string
  seconds: number
  author: string
  source?: string
  category: SfxCategory
  /** English search words */
  tags: readonly string[]
  /** a seamless loop (SFX1): finished with `finishLoop`, a looped clip on a video's lane */
  loop?: boolean
}

const BY_ID = new Map<string, SfxInfo>(SFX.map((s) => [s.id, s as SfxInfo]))

export const isSfxId = (v: unknown): v is SfxId => typeof v === 'string' && BY_ID.has(v)

/** a sound's entry in the list */
export const sfxInfo = (id: SfxId): SfxInfo => BY_ID.get(id)!

/** the sample rate of the WAV files written into documents (PowerPoint's own sounds' rate) */
export const SFX_FILE_RATE = 22_050
