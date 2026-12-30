// SPDX-License-Identifier: Apache-2.0
/**
 * Score tracks in the editor (docs/spec/audio.md, Score tracks): a `.gladmusic` rendered by the
 * library's player Worker, and Edit in the Music editor, a linked tab whose Save renders the
 * score again in place. Loaded on use.
 */
import { sourceMediaOf, type Channels } from '@gladoffice/audio-core'
import { MEDIA_TYPES } from '@gladoffice/audio-core/project-fields'
import { readScore, scoreSound } from '@gladoffice/audio-core/score-source'
import type { EditorContext } from '@gladoffice/platform'
import { untilAborted } from '@gladoffice/platform/worker-task'
import type { AudioController } from './controller.svelte'

/** the score's samples; aborting `signal` ends the Worker */
export async function renderScoreSound(bytes: Uint8Array, signal?: AbortSignal) {
  const doc = await readScore(bytes)
  const { PreviewPlayer } = await import('@gladoffice/music-library/preview')
  signal?.throwIfAborted()
  const player = new PreviewPlayer()
  try {
    return scoreSound(await untilAborted(player.render(doc), signal))
  } finally {
    player.dispose()
  }
}

export function openLinkedScore(
  openLinked: NonNullable<EditorContext['openLinked']>,
  controller: AudioController,
  source: Channels,
): void {
  const media = sourceMediaOf(source)
  if (!media) return
  const name = (media.name ?? 'score').replace(/\.gladmusic$/i, '')
  // the samples the tab's saves made, the latest first: an undo here brings an earlier one back
  const made = [source]
  const played = () =>
    made.find((s) => controller.doc.tracks.some((t) => t.clips.some((c) => c.source === s)))
  openLinked(
    {
      id: crypto.randomUUID(),
      name: `${name}.gladmusic`,
      bytes: media.bytes,
      mimeType: MEDIA_TYPES.gladmusic,
      lastModified: Date.now(),
    },
    {
      label: name,
      async save(file) {
        if (!played()) return 'gone'
        const next = await controller.load(
          new File([file.bytes as Uint8Array<ArrayBuffer>], `${name}.gladmusic`),
          false,
        )
        if (!next) throw new Error(controller.message)
        const old = played()
        if (!old) return 'gone'
        made.unshift(next)
        controller.replaceSource(old, next)
        return 'saved'
      },
    },
  )
}
