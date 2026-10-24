// SPDX-License-Identifier: Apache-2.0
/**
 * Sounds on transitions and effects as the document holds them (docs/spec/sound-effects.md,
 * Model): validating them, naming them, a key per sound for the players, and the sounds a
 * document uses. No DOM and no signal code: what plays them is `./player`.
 */
import { SFX, isSfxId, sfxInfo, type SfxId } from '@gladoffice/music-core/sfx-ids'
import { fnv1a } from '../animation/random'
import { effectsOf } from '../animation/effects'
import type { ArtboardDocument, CanvasElement, EffectSound, ImportedSound } from '../types'
import type { Step } from '../animation/timeline'

export { SFX, isSfxId, sfxInfo, type SfxId }

/** each sound's label: an artboard dictionary key with the `|sound` context ("Push" is a transition too) */
export const SOUND_LABELS: Record<SfxId, string> = {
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

/** an imported sound's bytes: a base64 data URL of audio */
export const SOUND_SRC = /^data:audio\/[a-z0-9.+-]+(;[a-z0-9=-]+)*;base64,[a-z0-9+/=]*$/i

export const isImportedSound = (v: unknown): v is ImportedSound => {
  const s = v as Partial<ImportedSound> | null
  return (
    typeof s === 'object' &&
    s !== null &&
    !Array.isArray(s) &&
    typeof s.name === 'string' &&
    s.name.length > 0 &&
    s.name.length <= 200 &&
    typeof s.src === 'string' &&
    SOUND_SRC.test(s.src) &&
    Object.keys(s).every((k) => k === 'name' || k === 'src')
  )
}

/** a well-formed sound: a known id, or an imported one with a name and audio bytes */
export const isEffectSound = (v: unknown): v is EffectSound => isSfxId(v) || isImportedSound(v)

/**
 * The key players use for a sound: a built-in sound's id, or `file:` and a hash of an
 * imported sound's bytes (equal bytes share a key)
 */
export const soundKey = (sound: EffectSound): string =>
  typeof sound === 'string' ? sound : `file:${fnv1a(sound.src).toString(36)}`

/** the file name a sound is written under (PowerPoint, the HTML export) */
export const soundFileName = (sound: EffectSound): string =>
  typeof sound === 'string' ? sfxInfo(sound).file : sound.name

/** a sound as `design read` shows it: the id, or an imported one's name without its bytes */
export const soundSummary = (sound: EffectSound): SfxId | { name: string } =>
  typeof sound === 'string' ? sound : { name: sound.name }

/** every sound the document plays, by key: transition sounds and effect sounds */
export function documentSounds(doc: Pick<ArtboardDocument, 'pages'>): Map<string, EffectSound> {
  const out = new Map<string, EffectSound>()
  const add = (s: EffectSound | undefined) => {
    if (s !== undefined && isEffectSound(s)) out.set(soundKey(s), s)
  }
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      for (const a of effectsOf(el)) if (a.trigger === 'auto' || a.trigger === 'click') add(a.sound)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of doc.pages) {
    add(p.transitionSound)
    visit(p.elements)
  }
  return out
}

/** the bytes of a data URL (an imported sound's `src`) */
export function dataUrlBytes(src: string): Uint8Array {
  const b64 = src.slice(src.indexOf(',') + 1)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * When each step of a group the player plays starts, for the steps that sound: their
 * delays summed as the player sums them (ms from the group's start), with the sound's key
 */
export function stepSounds(steps: Step[]): { at: number; key: string }[] {
  const out: { at: number; key: string }[] = []
  let at = 0
  for (const s of steps) {
    at += s.delay
    if (s.sound) out.push({ at, key: s.sound })
  }
  return out
}
