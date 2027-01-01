// SPDX-License-Identifier: Apache-2.0
/**
 * Sounds on transitions and effects as the document holds them (docs/spec/sound-effects.md,
 * Model): validating them, naming them, a key per sound for the players, and the sounds a
 * document uses. No DOM and no signal code: what plays them is `./player`.
 */
import { isSfxId, type SfxId } from '@gladoffice/music-core/sfx-ids'
import { fnv1a } from '../animation/random'
import { effectsOf } from '../animation/effects'
import type { ArtboardDocument, CanvasElement, EffectSound, ImportedSound } from '../types'
import type { Step } from '../animation/timeline'
import { forEachElement } from '../utils/pages'
import { loopSoundOf } from './loop-sound'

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

/** the built-in sounds the document names; an imported sound's bytes are never read */
export function builtInSounds(doc: Pick<ArtboardDocument, 'pages' | 'audio'>): SfxId[] {
  const used = new Set<unknown>(doc.audio?.map((clip) => clip.src))
  for (const page of doc.pages) {
    used.add(page.transitionSound)
    // every effect's, whatever starts it: PowerPoint files take them all
    forEachElement(page, (el) => effectsOf(el).forEach((effect) => used.add(effect.sound)))
  }
  return [...used].filter(isSfxId)
}

/** the document's built-in sounds with their recipes loaded: an export awaits it, then renders */
export async function readySounds(doc: Pick<ArtboardDocument, 'pages' | 'audio'>): Promise<void> {
  const ids = builtInSounds(doc)
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      const loop = loopSoundOf(el)
      if (loop) ids.push(loop)
    })
  if (ids.length) await (await import('@gladoffice/music-core/sfx')).loadSfx(ids)
}

/**
 * Whether the document has anything to hear: an audio track not at volume 0, a shown clip
 * neither muted nor at volume 0, or a transition or effect sound. A video without one shows
 * no speaker on the shell's tab while it plays (docs/spec/shell.md, Playback control on the tab).
 */
export function documentHasSound(doc: Pick<ArtboardDocument, 'pages' | 'audio'>): boolean {
  if (doc.audio?.some((clip) => clip.volume !== 0)) return true
  // only what plays: hidden pages and elements are skipped; a sound's bytes are never read
  // (an imported one may be megabytes), only whether there is one
  const heard = (els: readonly CanvasElement[]): boolean =>
    els.some(
      (el) =>
        !el.hidden &&
        ((el.type === 'group' && heard(el.children)) ||
          (el.type === 'media' && el.volume !== 0 && el.clip?.muted !== true) ||
          effectsOf(el).some(
            (a) => (a.trigger === 'auto' || a.trigger === 'click') && a.sound !== undefined,
          )),
    )
  return doc.pages.some(
    (page) => !page.hidden && (page.transitionSound !== undefined || heard(page.elements)),
  )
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
