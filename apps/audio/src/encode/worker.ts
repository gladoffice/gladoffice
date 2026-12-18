// SPDX-License-Identifier: Apache-2.0
/**
 * The encode Worker (docs/spec/audio.md, Formats): WAV, FLAC and MP3 encoded here, M4A
 * too where the browser has no AAC encoder (the bundled one), and the mix-down and resample
 * (`prepare`) of M4A and Ogg Opus before WebCodecs on the page and of an imported file.
 * Channel buffers come and go in transfer lists.
 */
import { channelBuffers, fitChannels, resample, type Channels } from '@gladoffice/audio-core'
import type { FormatId } from '../formats'
import { wholePercents } from '@gladoffice/platform/worker-task'
import { encodePcm } from './pcm'

export type EncodeJob =
  | { id: FormatId; channels: Channels; rate: number; kbps?: number; float?: 32 }
  | { prepare: { count: number; to: number }; channels: Channels; rate: number }

/** a job's answer and the buffers it hands back */
export async function handle(
  job: EncodeJob,
): Promise<{ answer: unknown; transfer: Transferable[] }> {
  if ('prepare' in job) {
    const { count, to } = job.prepare
    const channels = fitChannels(job.channels, count, (c) => resample(c, job.rate, to))
    return { answer: { channels }, transfer: channelBuffers(channels) }
  }
  const { id, channels, rate, kbps, float } = job
  // the share encoded, as whole percents
  const progress = wholePercents((share) => postMessage({ progress: share }))
  // M4A comes here only where the browser has no AAC encoder: the bundled one writes it
  const bytes =
    id === 'm4a'
      ? await (await import('./m4a')).encodeM4a(channels, rate, progress)
      : await encodePcm(id, channels, rate, progress, kbps, float)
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
