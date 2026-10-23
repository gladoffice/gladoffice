// SPDX-License-Identifier: Apache-2.0
/**
 * The sound effects' list (docs/spec/sound-effects.md, Sounds), without any signal code, so
 * the editor can import it cheaply: each id, its English label (an artboard dictionary
 * key), the file name written into PowerPoint files (PowerPoint's own for its built-ins),
 * its length in seconds and its author. A synthesized sound's author wrote its recipe; a
 * recorded one (`recorded`) names its recordist, the page it came from and its licence.
 */

/** who wrote the synthesized sounds' recipes */
const RECIPES = 'Claude Opus 5.5'

export const SFX = [
  {
    id: 'applause',
    label: 'Applause',
    file: 'applause.wav',
    seconds: 3.2,
    author: 'AudioSea',
    recorded: {
      source: 'https://freesound.org/people/AudioSea/sounds/583130/',
      licence: 'CC0-1.0',
    },
  },
  { id: 'arrow', label: 'Arrow', file: 'arrow.wav', seconds: 0.6, author: RECIPES },
  { id: 'breeze', label: 'Breeze', file: 'breeze.wav', seconds: 2, author: RECIPES },
  {
    id: 'camera',
    label: 'Camera',
    file: 'camera.wav',
    seconds: 0.6,
    author: 'cabled_mess',
    recorded: {
      source: 'https://freesound.org/people/cabled_mess/sounds/338220/',
      licence: 'CC0-1.0',
    },
  },
  {
    id: 'cash-register',
    label: 'Cash register',
    file: 'cashreg.wav',
    seconds: 1.7,
    author: 'kyles',
    recorded: { source: 'https://freesound.org/people/kyles/sounds/452572/', licence: 'CC0-1.0' },
  },
  { id: 'chime', label: 'Chime', file: 'chime.wav', seconds: 2, author: RECIPES },
  { id: 'click', label: 'Click', file: 'click.wav', seconds: 0.08, author: RECIPES },
  { id: 'coin', label: 'Coin', file: 'coin.wav', seconds: 0.6, author: RECIPES },
  { id: 'drum-roll', label: 'Drum roll', file: 'drumroll.wav', seconds: 3, author: RECIPES },
  {
    id: 'hammer',
    label: 'Hammer',
    file: 'hammer.wav',
    seconds: 0.637,
    author: 'Julien_Matthey',
    recorded: {
      source: 'https://freesound.org/people/Julien_Matthey/sounds/118341/',
      licence: 'CC0-1.0',
    },
  },
  { id: 'laser', label: 'Laser', file: 'laser.wav', seconds: 0.5, author: RECIPES },
  { id: 'push', label: 'Push', file: 'push.wav', seconds: 0.6, author: RECIPES },
  { id: 'typewriter', label: 'Typewriter', file: 'typewriter.wav', seconds: 1.6, author: RECIPES },
  { id: 'whoosh', label: 'Whoosh', file: 'whoosh.wav', seconds: 0.8, author: RECIPES },
  { id: 'wind', label: 'Wind', file: 'wind.wav', seconds: 2.4, author: RECIPES },
  { id: 'pop', label: 'Pop', file: 'pop.wav', seconds: 0.15, author: RECIPES },
  {
    id: 'page-turn',
    label: 'Page turn',
    file: 'pageturn.wav',
    seconds: 1.07,
    author: 'davidbain',
    recorded: {
      source: 'https://freesound.org/people/davidbain/sounds/136778/',
      licence: 'CC0-1.0',
    },
  },
  { id: 'sparkle', label: 'Sparkle', file: 'sparkle.wav', seconds: 1.2, author: RECIPES },
  { id: 'success', label: 'Success', file: 'success.wav', seconds: 1, author: RECIPES },
  { id: 'boing', label: 'Boing', file: 'boing.wav', seconds: 0.9, author: RECIPES },
  {
    id: 'record-scratch',
    label: 'Record scratch',
    file: 'scratch.wav',
    seconds: 0.7,
    author: RECIPES,
  },
  { id: 'thud', label: 'Thud', file: 'thud.wav', seconds: 0.5, author: RECIPES },
] as const

export type SfxId = (typeof SFX)[number]['id']

export const SFX_IDS: readonly SfxId[] = SFX.map((s) => s.id)

/** a sound's entry: every one has an author; a recorded one its source and licence */
export interface SfxInfo {
  id: SfxId
  label: string
  file: string
  seconds: number
  author: string
  recorded?: { source: string; licence: 'CC0-1.0' | 'public domain' }
}

const BY_ID = new Map<string, SfxInfo>(SFX.map((s) => [s.id, s as SfxInfo]))

export const isSfxId = (v: unknown): v is SfxId => typeof v === 'string' && BY_ID.has(v)

/** a sound's entry in the list */
export const sfxInfo = (id: SfxId): SfxInfo => BY_ID.get(id)!

/** a sound played from a recording (assets/sfx), not rendered from a recipe */
export const isRecorded = (id: SfxId) => !!sfxInfo(id).recorded

/** the sample rate of the WAV files written into documents (PowerPoint's own sounds' rate) */
export const SFX_FILE_RATE = 22_050
