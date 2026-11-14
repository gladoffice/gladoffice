// SPDX-License-Identifier: Apache-2.0
// `+` on an audio lane (docs/spec/video.md, 3, Audio rows): the lane's menu (./audio,
// loaded on the first press) adds a clip at the playhead through `addAudioClip`, one undo
// step; a library piece's clip takes the piece's tempo from the catalogue first (the beat
// grid, video.md 3). A Voice recording plays the video muted from the playhead while it records.
import { t } from '../../i18n'
import type { AudioClip } from '../../types'
import { addAudioClip } from '../../video/ops'
import { loadPieceTempos } from '../../video/piece-tempo'
import { toast } from '../overlays.svelte'
import { timeline } from './state.svelte'

/** a library piece's clip with the piece's tempo (the clip itself when it has one or none is known) */
async function withTempo(clip: AudioClip): Promise<AudioClip> {
  if (!clip.piece || clip.bpm !== undefined) return clip
  const tempo = (await loadPieceTempos([clip.piece])).get(clip.piece)
  return tempo ? { ...clip, ...tempo } : clip
}

function add(clip: AudioClip): void {
  if (!addAudioClip(clip)) toast(t('A video holds at most 64 audio clips.'))
}

/** the default `onAddClip`: open what the lane offers (music, sounds, recording, upload) */
export function addClipMenu(track: AudioClip['track'], anchor?: HTMLElement): void {
  const at = Math.round(timeline.playhead)
  void import('./audio/open').then(({ openAddClip }) =>
    openAddClip(track, {
      at,
      ...(anchor ? { anchor } : {}),
      add: (clip) => void withTempo(clip).then(add),
      onRecordStart: (from) => {
        timeline.seek(from)
        timeline.play({ muted: true })
      },
      onRecordStop: () => timeline.pause(),
    }),
  )
}
