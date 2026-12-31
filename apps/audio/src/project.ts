// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` project in the editor (docs/spec/audio.md, Project file): opening one with
 * its tracks, clips and labels, its sounds decoded one at a time (WAV and FLAC by audio-core,
 * the rest by the browser's decoder), and its bytes for a save. Loaded only when a project is
 * opened, imported or saved, never in the first open of a sound file.
 */
import { mixSteps, type AudioDoc } from '@gladoffice/audio-core'
import { inSlices } from '@gladoffice/platform/slices'
import {
  decodeProject,
  projectBytes,
  readProject,
  type ProjectInfo,
  type ProjectWarning,
} from '@gladoffice/audio-core/project'
import { decodeAudio } from './decode'

/** a project larger than this shows its opening step (with Cancel) while its sounds are hashed */
const LARGE = 32 << 20

/** a project's document, what it keeps beside it, and what its reader found (docs/spec/audio.md) */
export async function openProject(
  bytes: Uint8Array,
  { signal, decoding }: { signal?: AbortSignal; decoding?: () => Promise<void> } = {},
): Promise<{ doc: AudioDoc; info: ProjectInfo; warnings: ProjectWarning[] }> {
  let shown = false
  if (bytes.length > LARGE) {
    shown = true
    await decoding?.()
  }
  const pkg = await readProject(bytes, signal ? { signal } : {})
  // the browser's decoder, or the synthesizer, for what audio-core does not read; the step
  // shows once
  const decode = async (source: Uint8Array) => {
    if (!shown) {
      shown = true
      await decoding?.()
    }
    const decoded = await decodeAudio(source, signal ? { signal } : {})
    return { channels: decoded.channels, sampleRate: decoded.sampleRate }
  }
  const { doc, info, warnings } = await decodeProject(pkg, {
    ...(signal ? { signal } : {}),
    decode,
    score: decode,
  })
  // a newer minor's project takes no edit until Save As (docs/format/gladaudio.md, Versions)
  doc.readOnly = !!info.newer
  return { doc, info, warnings }
}

/** a project as a sound (Import audio, Join): its mix, at its own rate and depth */
export async function projectMix(bytes: Uint8Array, signal?: AbortSignal) {
  const { doc, info } = await openProject(bytes, signal ? { signal } : {})
  return {
    channels: await inSlices(mixSteps(doc), signal),
    sampleRate: doc.sampleRate,
    bits: info.bits,
  }
}

/** the project's ZIP bytes (Save, Save As, a recovery copy) */
export async function saveProject(
  doc: AudioDoc,
  info: ProjectInfo,
  /** stops it: a recovery copy's */
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const { projectSteps } = await import('./encode/save')
  const { render, pack } = projectSteps(signal)
  return projectBytes(doc, info, render, pack)
}
