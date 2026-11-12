// SPDX-License-Identifier: Apache-2.0
// A video template's sound and captions (docs/spec/video.md, 1, Templates with sound and
// captions): copied with fresh ids into the video made from it; its library music is
// rendered on use (components/video/template-music.ts; the music library loads only then).
import type { ArtboardDocument, AudioClip, Captions, Template } from '../types'
import { uid } from '../utils/id'
import { docKindFor } from '../utils/pages'
import type { ResolvedAudio } from '../agent/op-common'

type Sound = Pick<Template, 'category' | 'audio' | 'captions'>

/** library music a template names by `piece`, with no bytes of its own */
const libraryMusic = (c: AudioClip) => !!c.piece && !c.src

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

/** the template's library music, fresh ids, still to be rendered (`renderTemplateMusic`) */
export function templateMusic(t: Sound): AudioClip[] {
  if (!isVideoTemplate(t)) return []
  return (t.audio ?? []).filter(libraryMusic).map((c) => ({ ...structuredClone(c), id: uid() }))
}

/**
 * `music` rendered by `render` (the editor's: as the background music picker renders a
 * piece, MP3), each clip where the template put it; a piece that cannot be rendered is left
 * out and counted. Pure of the music library, which workers that make documents cannot load.
 */
export async function renderTemplateMusic(
  music: readonly AudioClip[],
  render: (piece: string) => Promise<ResolvedAudio>,
): Promise<{ clips: AudioClip[]; failed: number }> {
  const clips: AudioClip[] = []
  let failed = 0
  for (const clip of music) {
    try {
      const { src } = await render(clip.piece!)
      clips.push({ ...clip, src })
    } catch {
      failed++
    }
  }
  return { clips, failed }
}

/**
 * A video taking a template whole (an immer draft or a copy) takes its sound and captions
 * when it has none of its own.
 */
export function takeTemplateSound(d: ArtboardDocument, t: Sound): void {
  if (d.kind !== 'video' || !isVideoTemplate(t)) return
  const { audio, captions } = templateSound(t)
  if (audio && !d.audio?.length) d.audio = audio
  if (captions && !d.captions?.cues.length) d.captions = captions
}

/** the library music a video takes with `t` (before taking it): none when it has audio */
export const templateMusicFor = (d: ArtboardDocument, t: Sound): AudioClip[] =>
  d.kind === 'video' && !d.audio?.length ? templateMusic(t) : []
