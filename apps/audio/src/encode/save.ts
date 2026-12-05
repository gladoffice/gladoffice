// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor's Save and Export writer (docs/spec/audio.md, Formats and Save), split
 * from `../formats` so it loads with the first Save or Export, never in the editor's first
 * open; `../formats` keeps `encode` as the entry that loads it.
 */
import { channelBuffers, remap, resample, type Channels } from '@gladoffice/audio-core'
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import { aacConfig, encodes, type FormatId } from '../formats'
import type { EncodeJob } from './worker'

/** `../formats` `encode`: the file's bytes in a format */
export async function encode(
  id: FormatId,
  channels: Channels,
  rate: number,
  {
    signal,
    progress,
    kbps,
  }: {
    signal?: AbortSignal
    progress?: (share: number) => void
    /** MP3 and Opus: the bitrate, else the format's own default */
    kbps?: number
  } = {},
): Promise<Uint8Array> {
  signal?.throwIfAborted()
  // on the page the encoders stop at the next chunk they report
  const chunk = (share: number) => {
    signal?.throwIfAborted()
    progress?.(share)
  }
  if (id === 'm4a') {
    const config = aacConfig(rate, channels.length)
    // the bundled encoder where the browser has none: mix, resample, encode and write in the
    // encode Worker (docs/spec/audio.md, Formats)
    if (typeof Worker !== 'undefined' && !(await encodes(config))) {
      const { bytes } = await inWorker<{ bytes: Uint8Array }>(
        { id, channels, rate },
        { ...(signal ? { signal } : {}), ...(progress ? { progress } : {}) },
      )
      return bytes
    }
    const { numberOfChannels, sampleRate } = config
    const pcm = await prepare(channels, rate, numberOfChannels, sampleRate, signal)
    return (await import('./m4a')).encodeM4a(pcm, sampleRate, chunk)
  }
  if (id === 'ogg') {
    const pcm = await prepare(channels, rate, 2, 48000, signal)
    const { stereo } = await import('@gladoffice/audio-core/encoders/encode')
    const { encodeOpus } = await import('@gladoffice/audio-core/encoders/opus')
    return encodeOpus(stereo(pcm, 48000, [48000]), chunk, kbps && kbps * 1000)
  }
  if (typeof Worker === 'undefined')
    return (await import('./pcm')).encodePcm(id, channels, rate, chunk, kbps)
  const { bytes } = await inWorker<{ bytes: Uint8Array }>(
    { id, channels, rate, kbps },
    {
      ...(signal ? { signal } : {}),
      ...(progress ? { progress } : {}),
    },
  )
  return bytes
}

/** a job in the encode Worker, the channels' buffers moved there (the caller's mix) */
function inWorker<T>(
  job: EncodeJob,
  options: { signal?: AbortSignal; progress?: (share: number) => void },
): Promise<T> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  return runWorkerTask<T>(worker, job, { ...options, transfer: channelBuffers(job.channels) })
}

/**
 * The channels mixed to `count` and resampled to `to` Hz for WebCodecs, in the encode
 * Worker so a long sound's sinc filter never holds the page; inline without a Worker.
 */
async function prepare(
  channels: Channels,
  rate: number,
  count: number,
  to: number,
  signal?: AbortSignal,
): Promise<Channels> {
  if (channels.length === count && rate === to) return channels
  if (typeof Worker === 'undefined') return resample(remap(channels, count), rate, to)
  const answer = await inWorker<{ channels: Channels }>(
    { prepare: { count, to }, channels, rate },
    signal ? { signal } : {},
  )
  return answer.channels
}
