// SPDX-License-Identifier: Apache-2.0
// `+` on an audio lane (docs/spec/video.md, 3, Audio rows): the lane's menu (./audio,
// loaded on the first press) adds a clip at the playhead through `addAudioClip`, one undo
// step. A Voice recording plays the video muted from the playhead while it records.
import { t } from '../../i18n'
import type { AudioClip } from '../../types'
import { addAudioClip } from '../../video/ops'
import { toast } from '../overlays.svelte'
import { timeline } from './state.svelte'

/** the default `onAddClip`: open what the lane offers (music, sounds, recording, upload) */
export function addClipMenu(track: AudioClip['track'], anchor?: HTMLElement): void {
  const at = Math.round(timeline.playhead)
  void import('./audio/open').then(({ openAddClip }) =>
    openAddClip(track, {
      at,
      ...(anchor ? { anchor } : {}),
      add: (clip) => {
        if (!addAudioClip(clip)) toast(t('A video holds at most 64 audio clips.'))
      },
      onRecordStart: (from) => {
        timeline.seek(from)
        timeline.play({ muted: true })
      },
      onRecordStop: () => timeline.pause(),
    }),
  )
}
