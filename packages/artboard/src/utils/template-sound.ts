// SPDX-License-Identifier: Apache-2.0
// A video template's sound and captions (docs/spec/video.md, 1, Templates with sound and
// captions): copied with fresh ids into the video made from it, as New from template needs
// them at once (every design's first open: light, nothing but these copies). Its library
// music is rendered, and its sound file fetched, on use (video/template-music.ts, through
// components/video/template-music.ts).
import type { ArtboardDocument, AudioClip, Captions, Template } from '../types'
import { uid } from './id'
import { docKindFor } from './pages'

type Sound = Pick<Template, 'category' | 'audio' | 'captions'>

/**
 * what a template's clip takes on use: library music it names by `piece`, with no bytes of
 * its own, or its sound file (template-semantics.md, Sound file): `asset:<file>` as authored,
 * the file's URL once loaded (resolveAssetRefs)
 */
const libraryMusic = (c: AudioClip) =>
  (!!c.piece && !c.src) || /^(asset|https?|file):/i.test(c.src)

const isVideoTemplate = (t: Sound) => docKindFor(t.category) === 'video'

/**
 * What a video made from `t` takes at once: its built-in sounds (fresh ids) and its
 * captions (fresh cue ids); nothing from a template of another category.
 */
export function templateSound(t: Sound): { audio?: AudioClip[]; captions?: Captions } {
  if (!isVideoTemplate(t)) return {}
  const audio = (t.audio ?? [])
    .filter((c) => !libraryMusic(c))
    .map((c) => ({ ...structuredClone(c), id: uid() }))
  const captions = t.captions?.cues.length
    ? {
        cues: t.captions.cues.map((c) => ({ ...c, id: uid() })),
        ...(t.captions.style ? { style: { ...t.captions.style } } : {}),
      }
    : undefined
  return { ...(audio.length ? { audio } : {}), ...(captions ? { captions } : {}) }
}

/**
 * the template's library music and sound file, fresh ids, still to be rendered or fetched
 * (video/template-music.ts)
 */
export function templateMusic(t: Sound): AudioClip[] {
  if (!isVideoTemplate(t)) return []
  return (t.audio ?? []).filter(libraryMusic).map((c) => ({ ...structuredClone(c), id: uid() }))
}

/**
 * A video taking a template whole (an immer draft or a copy): every audio track and the
 * captions are cleared, then the template's come (owner request, 2026-11-21).
 */
export function takeTemplateSound(d: ArtboardDocument, t: Sound): void {
  if (d.kind !== 'video') return
  const { audio, captions } = templateSound(t)
  if (audio) d.audio = audio
  else delete d.audio
  if (captions) d.captions = captions
  else delete d.captions
}

/** the library music a video takes with `t` (read before taking it) */
export const templateMusicFor = (d: ArtboardDocument, t: Sound): AudioClip[] =>
  d.kind === 'video' ? templateMusic(t) : []

/** how many times a template has been taken whole in this editor (its music's token) */
let applies = 0

/**
 * A template was just taken whole (New from template, the Templates panel's Design, the
 * agent's apply_template): the token its library music carries. A later apply supersedes
 * it (video.md, 1, Templates with sound and captions).
 */
export const templateApplied = (): number => ++applies

/** whether `token` is still the latest apply */
export const latestTemplateApply = (token: number): boolean => token === applies
