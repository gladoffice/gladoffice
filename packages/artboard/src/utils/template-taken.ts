// SPDX-License-Identifier: Apache-2.0
// After a video took a template whole (the Templates panel's Design, the agent's
// apply_template; docs/spec/video.md, 1): the template's library music renders and joins
// that step, and the playhead goes back to the start. Light: both load on use, so this sits
// outside components/video and may join a first open (check-web-build bans video code there).
import type { ArtboardDocument, AudioClip } from '../types'

export function videoTemplateTaken(
  music: readonly AudioClip[],
  apply: { token: number; base: ArtboardDocument },
): void {
  if (apply.base.kind !== 'video') return
  if (music.length)
    void import('../components/video/template-music').then((m) => m.addTemplateMusic(music, apply))
  void import('../components/video/state.svelte').then(({ timeline }) => timeline.rewind())
}
