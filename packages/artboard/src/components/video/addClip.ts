// SPDX-License-Identifier: Apache-2.0
// `+` on an audio lane (docs/spec/video.md, 3, Audio rows): for now an upload of an audio
// file, added as a clip on that lane at the playhead. The lanes' pickers (the music
// library, the built-in sounds, recording) replace this hook.
import { t } from '../../i18n'
import type { AudioClip } from '../../types'
import { uid } from '../../utils/id'
import { CLIP_MAX_BYTES } from '../../video/model'
import { addAudioClip } from '../../video/ops'
import { clipSamples } from '../../video/preview-audio'
import { toast } from '../overlays.svelte'
import { timeline } from './state.svelte'

/** a file's bytes as a `data:audio/…;base64,` URL (a clip's source) */
function audioDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = String(reader.result)
      const type = file.type.startsWith('audio/') ? file.type : 'audio/mpeg'
      resolve(`data:${type};base64,${url.slice(url.indexOf(',') + 1)}`)
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** add an audio file as a clip on `track`, starting at the playhead */
export async function addClipFromFile(track: AudioClip['track'], file: File): Promise<void> {
  if (file.size > CLIP_MAX_BYTES) {
    toast(t('An audio clip can be at most 50 MB.'))
    return
  }
  const src = await audioDataUrl(file)
  const samples = await clipSamples(src)
  if (!samples) {
    toast(t('This audio file could not be read.'))
    return
  }
  const clip: AudioClip = {
    id: uid(),
    track,
    src,
    name: file.name.replace(/\.[^.]+$/, '') || t('Audio'),
    start: Math.round(timeline.playhead),
    duration: Math.max(1, Math.round((samples.channels[0]!.length / samples.rate) * 1000)),
  }
  if (!addAudioClip(clip)) toast(t('A video holds at most 64 audio clips.'))
}

/** the default `onAddClip`: choose an audio file to add to the lane */
export function uploadClip(track: AudioClip['track']): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'audio/*'
  input.onchange = () => {
    const file = input.files?.[0]
    if (file) void addClipFromFile(track, file)
  }
  input.click()
}
