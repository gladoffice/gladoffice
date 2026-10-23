// SPDX-License-Identifier: Apache-2.0
/**
 * The sound effects' list (docs/spec/sound-effects.md, Sounds), without any signal code, so
 * the editor can import it cheaply: each id, its English label (an artboard dictionary
 * key), the file name written into PowerPoint files (PowerPoint's own for its built-ins)
 * and its length in seconds.
 */
export const SFX = [
  { id: 'applause', label: 'Applause', file: 'applause.wav', seconds: 3.2 },
  { id: 'arrow', label: 'Arrow', file: 'arrow.wav', seconds: 0.6 },
  { id: 'breeze', label: 'Breeze', file: 'breeze.wav', seconds: 2 },
  { id: 'camera', label: 'Camera', file: 'camera.wav', seconds: 0.45 },
  { id: 'cash-register', label: 'Cash register', file: 'cashreg.wav', seconds: 1.4 },
  { id: 'chime', label: 'Chime', file: 'chime.wav', seconds: 2 },
  { id: 'click', label: 'Click', file: 'click.wav', seconds: 0.08 },
  { id: 'coin', label: 'Coin', file: 'coin.wav', seconds: 0.6 },
  { id: 'drum-roll', label: 'Drum roll', file: 'drumroll.wav', seconds: 3 },
  { id: 'hammer', label: 'Hammer', file: 'hammer.wav', seconds: 0.5 },
  { id: 'laser', label: 'Laser', file: 'laser.wav', seconds: 0.5 },
  { id: 'push', label: 'Push', file: 'push.wav', seconds: 0.6 },
  { id: 'typewriter', label: 'Typewriter', file: 'typewriter.wav', seconds: 1.6 },
  { id: 'whoosh', label: 'Whoosh', file: 'whoosh.wav', seconds: 0.8 },
  { id: 'wind', label: 'Wind', file: 'wind.wav', seconds: 2.4 },
  { id: 'pop', label: 'Pop', file: 'pop.wav', seconds: 0.15 },
  { id: 'page-turn', label: 'Page turn', file: 'pageturn.wav', seconds: 0.7 },
  { id: 'sparkle', label: 'Sparkle', file: 'sparkle.wav', seconds: 1.2 },
  { id: 'success', label: 'Success', file: 'success.wav', seconds: 1 },
  { id: 'boing', label: 'Boing', file: 'boing.wav', seconds: 0.9 },
  { id: 'record-scratch', label: 'Record scratch', file: 'scratch.wav', seconds: 0.7 },
  { id: 'thud', label: 'Thud', file: 'thud.wav', seconds: 0.5 },
] as const

export type SfxId = (typeof SFX)[number]['id']

export const SFX_IDS: readonly SfxId[] = SFX.map((s) => s.id)

const BY_ID = new Map<string, (typeof SFX)[number]>(SFX.map((s) => [s.id, s]))

export const isSfxId = (v: unknown): v is SfxId => typeof v === 'string' && BY_ID.has(v)

/** a sound's entry in the list */
export const sfxInfo = (id: SfxId) => BY_ID.get(id)!

/** the sample rate of the WAV files written into documents (PowerPoint's own sounds' rate) */
export const SFX_FILE_RATE = 22_050
