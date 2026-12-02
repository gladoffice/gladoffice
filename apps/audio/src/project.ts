// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` project in the editor (docs/spec/audio.md, Project file): opening one with
 * its tracks, clips and labels, its sounds decoded one at a time (WAV and FLAC by audio-core,
 * the rest by the browser's decoder), and its bytes for a save. Loaded only when a project is
 * opened, imported or saved, never in the first open of a sound file.
 */
import { mix, type AudioDoc } from '@gladoffice/audio-core'
import {
  decodeProject,
  projectBytes,
  readProject,
  type ProjectInfo,
} from '@gladoffice/audio-core/project'
import { decodeAudio } from './decode'

/** a project's document and what it keeps beside it */
export async function openProject(
  bytes: Uint8Array,
  { signal, decoding }: { signal?: AbortSignal; decoding?: () => Promise<void> } = {},
): Promise<{ doc: AudioDoc; info: ProjectInfo }> {
  const pkg = await readProject(bytes)
  let shown = false
  const { doc, info } = await decodeProject(pkg, {
    ...(signal ? { signal } : {}),
    // the browser's decoder for what audio-core does not read; its step shows once
    decode: async (source) => {
      if (!shown) {
        shown = true
        await decoding?.()
      }
      const decoded = await decodeAudio(source, signal ? { signal } : {})
      return { channels: decoded.channels, sampleRate: decoded.sampleRate }
    },
  })
  return { doc, info }
}

/** a project as a sound (Import audio, Join): its mix, at its own rate and depth */
export async function projectMix(bytes: Uint8Array, signal?: AbortSignal) {
  const { doc, info } = await openProject(bytes, signal ? { signal } : {})
  return { channels: mix(doc), sampleRate: doc.sampleRate, bits: info.bits }
}

/** the project's ZIP bytes (Save, Save As, a recovery copy) */
export const saveProject = (doc: AudioDoc, info: ProjectInfo): Promise<Uint8Array> =>
  projectBytes(doc, info)
