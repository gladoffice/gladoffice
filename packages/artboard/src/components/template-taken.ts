// SPDX-License-Identifier: Apache-2.0
// After a video took a template whole (New from template, the Templates panel's Design, the
// agent's apply_template; docs/spec/video.md, 1): the template's library music renders and
// joins that step, shown loading in the Music lane until then, and the playhead goes back
// to the start. Light: both load on use, so this sits outside components/video and may join
// a first open (check-web-build bans video code there); it is UI code, so not in utils/
// (check:layers).
import type { ArtboardDocument, AudioClip } from '../types'
import { editor } from '../store/editorStore.svelte'
import { waitForTemplateMusic } from './template-music-wait.svelte'

/**
 * `music` rendered (each piece only as far as its clips play) and added to the step that
 * applied the template, shown loading meanwhile
 */
export function startTemplateMusic(
  music: readonly AudioClip[],
  apply: { token: number; base: ArtboardDocument },
): void {
  if (!music.length) return
  const job = Promise.all([import('./video/template-music'), import('../agent/video-audio')]).then(
    ([m, { templatePieceAudio }]) => m.addTemplateMusic(music, apply, templatePieceAudio(music)),
  )
  waitForTemplateMusic(music, apply.base, editor.past, job)
}

export function videoTemplateTaken(
  music: readonly AudioClip[],
  apply: { token: number; base: ArtboardDocument },
): void {
  if (apply.base.kind !== 'video') return
  startTemplateMusic(music, apply)
  void import('./video/state.svelte').then(({ timeline }) => timeline.rewind())
}
