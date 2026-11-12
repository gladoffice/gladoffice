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
import { fromBase64 } from '@gladoffice/platform/base64'

export { SFX, isSfxId, sfxInfo }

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
const SOUND_SRC = /^data:audio\/[a-z0-9.+-]+(;[a-z0-9=-]+)*;base64,[a-z0-9+/=]*$/i

const isImportedSound = (v: unknown): v is ImportedSound => {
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

/** a sound as `design read` shows it: the id, or an imported one's name without its bytes */
export const soundSummary = (sound: EffectSound): SfxId | { name: string } =>
  typeof sound === 'string' ? sound : { name: sound.name }

/** the sounds a page plays, by key: its transition sound and its effects' sounds */
function pageSounds(page: ArtboardDocument['pages'][number], out = new Map<string, EffectSound>()) {
  const add = (s: EffectSound | undefined) => {
    if (s !== undefined && isEffectSound(s)) out.set(soundKey(s), s)
  }
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      for (const a of effectsOf(el)) if (a.trigger === 'auto' || a.trigger === 'click') add(a.sound)
      if (el.type === 'group') visit(el.children)
    }
  }
  add(page.transitionSound)
  visit(page.elements)
  return out
}

/** every sound the document plays, by key: transition sounds and effect sounds */
export function documentSounds(doc: Pick<ArtboardDocument, 'pages'>): Map<string, EffectSound> {
  const out = new Map<string, EffectSound>()
  for (const p of doc.pages) pageSounds(p, out)
  return out
}

/** the sounds of page `index` and of the next page, which a show readies as it shows the page */
export function nearSounds(doc: Pick<ArtboardDocument, 'pages'>, index: number): EffectSound[] {
  const out = new Map<string, EffectSound>()
  for (const p of doc.pages.slice(Math.max(0, index), index + 2)) pageSounds(p, out)
  return [...out.values()]
}

/** the rate built-in sounds are rendered at, whatever a context's rate (it resamples them) */
export const SFX_RATE = 48_000

/** runs `f` when the browser is idle (soon at the latest) */
export const idleSlice = (f: () => void) =>
  typeof requestIdleCallback === 'function'
    ? void requestIdleCallback(f, { timeout: 1000 })
    : void setTimeout(f, 0)

/**
 * Renders the built-in sounds among `sounds` ahead of their moment (docs/spec/sound-effects.md,
 * Ready before they play): one a slice of idle time, into the sound code's cache, which the
 * players read. The sound code loads only when there is a built-in sound.
 */
export function warmSounds(
  sounds: Iterable<EffectSound>,
  {
    sfx = () => import('@gladoffice/music-core/sfx'),
    idle = idleSlice,
  }: {
    sfx?: () => Promise<Pick<typeof import('@gladoffice/music-core/sfx'), 'renderSfx'>>
    idle?: (f: () => void) => void
  } = {},
): void {
  const ids = [...sounds].filter((s): s is SfxId => typeof s === 'string')
  if (!ids.length) return
  void sfx()
    .then((m) => {
      for (const id of ids) idle(() => void m.renderSfx(id, SFX_RATE))
    })
    .catch(() => undefined)
}

/** the bytes of a data URL (an imported sound's `src`) */
export function dataUrlBytes(src: string): Uint8Array {
  return fromBase64(src.slice(src.indexOf(',') + 1))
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
