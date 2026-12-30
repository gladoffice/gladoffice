// SPDX-License-Identifier: Apache-2.0
/**
 * The encode Worker (docs/spec/audio.md, Formats): WAV, FLAC and MP3 encoded here, M4A
 * too where the browser has no AAC encoder (the bundled one), and the mix-down and resample
 * (`prepare`) of M4A and Ogg Opus before WebCodecs on the page and of an imported file.
 * Channel buffers come and go in transfer lists.
 */
import {
  channelBuffers,
  fitChannels,
  noteSpeakers,
  resample,
  type Channels,
} from '@gladoffice/audio-core'
import type { ProjectEntries } from '@gladoffice/audio-core/project'
import type { FormatId } from '../formats'
import { wholePercents } from '@gladoffice/platform/worker-task'
import { encodePcm, type PcmOptions } from './pcm'

interface Sound {
  channels: Channels
  rate: number
  /** the channels' speakers (`speakersOf`) */
  speakers?: number | undefined
}

export type EncodeJob =
  | (Sound & { id: FormatId } & PcmOptions)
  | (Sound & { prepare: { count: number; to: number } })
  | (Sound & { render: true })
  | { pack: ProjectEntries }

/** a job's answer and the buffers it hands back */
export async function handle(
  job: EncodeJob,
): Promise<{ answer: unknown; transfer: Transferable[] }> {
  if ('channels' in job) noteSpeakers(job.channels, job.speakers)
  if ('prepare' in job) {
    const { count, to } = job.prepare
    const channels = fitChannels(job.channels, count, (c) => resample(c, job.rate, to))
    return { answer: { channels }, transfer: channelBuffers(channels) }
  }
  if ('render' in job || 'pack' in job) {
    const { packProject, renderSourceBytes } = await import('@gladoffice/audio-core/project')
    const bytes =
      'pack' in job ? packProject(job.pack) : await renderSourceBytes(job.channels, job.rate)
    return { answer: { bytes }, transfer: [bytes.buffer as ArrayBuffer] }
  }
  const { id, channels, rate, speakers: _, ...options } = job
  // the share encoded, as whole percents
  const progress = wholePercents((share) => postMessage({ progress: share }))
  // M4A comes here only where the browser has no AAC encoder: the bundled one writes it
  const bytes =
    id === 'm4a'
      ? await (await import('./m4a')).encodeM4a(channels, rate, progress)
      : await encodePcm(id, channels, rate, progress, options)
  return { answer: { bytes }, transfer: [bytes.buffer] }
}

addEventListener('message', async (event: MessageEvent<EncodeJob>) => {
  try {
    const { answer, transfer } = await handle(event.data)
    postMessage(answer, { transfer })
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
})
