// SPDX-License-Identifier: Apache-2.0
// `+` on an audio lane (docs/spec/video.md, 3, Audio rows): the lane's menu (./audio,
// loaded on the first press) adds a clip at the playhead through `addAudioClip`, one undo
// step; a library piece's clip takes the piece's tempo from the catalogue first (the beat
// grid, video.md 3). A Voice recording plays the video muted from the playhead while it records.
import type { SfxInfo } from '@gladoffice/music-core/sfx-list'
import { t } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import type { AudioClip } from '../../types'
import { CLIP_REFUSALS, clipFromSound } from '../../video/clips'
import { addAudioClip } from '../../video/ops'
import { loadPieceTempos } from '../../video/piece-tempo'
import type { EditorConfig } from '../config'
import { offerRecording } from '../offer-recording'
import { errorToast, toast } from '../overlays.svelte'
import { timeline } from './state.svelte'

/** a library piece's clip with the piece's tempo (the clip itself when it has one or none is known) */
export async function withTempo(clip: AudioClip): Promise<AudioClip> {
  if (!clip.piece || clip.bpm !== undefined) return clip
  const tempo = (await loadPieceTempos([clip.piece])).get(clip.piece)
  return tempo ? { ...clip, ...tempo } : clip
}

function add(clip: AudioClip): void {
  if (!addAudioClip(clip)) toast(t(CLIP_REFUSALS['past-end']))
}

/**
 * A built-in sound on the Sound effects lane at the playhead, as Add a sound effect adds it
 * (an insert-mode sound effects library's choice, docs/spec/libraries.md, 5).
 */
export function addSoundEffect(sound: SfxInfo): boolean {
  const made = clipFromSound(editor.doc, sound, Math.round(timeline.playhead))
  if (made.ok) add(made.clip)
  else toast(t(CLIP_REFUSALS[made.reason]))
  return made.ok
}

/**
 * the default `onAddClip`: open what the lane offers (music, sounds, recording, upload);
 * with the host's `openLibrary`, the sounds end with the sound effects library
 */
export function addClipMenu(
  track: AudioClip['track'],
  anchor?: HTMLElement,
  host: Partial<Pick<EditorConfig, 'openLibrary' | 'saveExport' | 'onBusy'>> = {},
): void {
  const at = Math.round(timeline.playhead)
  void import('./audio/open').then(
    ({ openAddClip }) =>
      openAddClip(track, {
        at,
        ...(anchor ? { anchor } : {}),
        ...(host.openLibrary
          ? { onLibrary: () => host.openLibrary!('sounds', { insert: true }) }
          : {}),
        onRefused: async (take, name) => {
          if (host.saveExport) await offerRecording(host.saveExport, take, name)
        },
        onBusy: host.onBusy,
        add: (clip) => void withTempo(clip).then(add),
        onRecordStart: (from) => {
          timeline.seek(from)
          timeline.play({ muted: true })
        },
        onRecordStop: () => timeline.pause(),
      }),
    (error: Error) => errorToast(error.message, error),
  )
}
