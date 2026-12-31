// SPDX-License-Identifier: Apache-2.0
/**
 * A save's encoder (docs/spec/audio.md, Formats): it joins the `sound-tags` chunk, which
 * every save or export of a sound loads before it writes, so it stays out of the first open
 * (docs/spec/audio.md, Budgets) and costs the save no request of its own.
 */
import {
  channelBuffers,
  fitChannels,
  resample,
  noteSpeakers,
  speakersOf,
  type Channels,
} from '@gladoffice/audio-core'
import { invokeNative, nativeCaps, withNativeFallback } from '@gladoffice/platform/native-compute'
import { runWorkerTask, untilAborted } from '@gladoffice/platform/worker-task'
import type { ProjectEntries } from '@gladoffice/audio-core/project'
import type { FormatId } from '../formats'
import type { PcmOptions } from './pcm'
import type { EncodeJob } from './worker'

/** the AAC encoder takes these rates; others are resampled to 48 kHz */
const aacRate = (rate: number) => (rate === 44100 || rate === 48000 ? rate : 48000)

/** `AAC_BITRATE` of `@gladoffice/audio-core/encoders/aac-choice`, kept out of the first open */
const AAC_BITRATE = 192000

export function aacConfig(rate: number, channels: number): AudioEncoderConfig {
  return {
    codec: 'mp4a.40.2',
    sampleRate: aacRate(rate),
    numberOfChannels: Math.min(2, channels),
    bitrate: AAC_BITRATE,
  }
}

/** whether the browser's own WebCodecs encoder takes `config` */
export async function encodes(config: AudioEncoderConfig): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false
  try {
    return !!(await AudioEncoder.isConfigSupported(config)).supported
  } catch {
    return false
  }
}

/**
 * The file's bytes in a format; CPU-bound ones in a Worker where there is one, which takes
 * the channels' buffers (pass a mix made for the save, not the document's own). `progress`
 * hears the share encoded where the encoder counts it; aborting `signal` terminates the
 * Worker, or stops the page's encoders at their next chunk (docs/spec/audio.md, Save).
 */
export async function encode(
  id: FormatId,
  channels: Channels,
  rate: number,
  {
    signal,
    progress,
    ...pcm
  }: {
    signal?: AbortSignal
    progress?: (share: number) => void
    /** MP3 and Opus: the bitrate, else the format's own default */
    kbps?: number
  } & PcmOptions = {},
): Promise<Uint8Array> {
  const { kbps } = pcm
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
  const cpu = async () => {
    if (typeof Worker === 'undefined')
      return (await import('./pcm')).encodePcm(id, channels, rate, chunk, pcm)
    const { bytes } = await inWorker<{ bytes: Uint8Array }>(
      { id, channels, rate, ...pcm },
      {
        ...(signal ? { signal } : {}),
        ...(progress ? { progress } : {}),
      },
    )
    return bytes
  }
  // the desktop app's native encoder, the same file (docs/spec/native-compute.md, MP3 encoding)
  const native =
    id === 'mp3' && (await nativeCaps())?.mp3
      ? await (
          await import('@gladoffice/audio-core/encoders/encode')
        ).nativeMp3(channels, rate, kbps, pcm.inPlace)
      : null
  if (!native) return cpu()
  // the native call cannot be stopped: a Cancel ends the save at once and its file is dropped
  return untilAborted(
    withNativeFallback(() => invokeNative(...native), cpu, 'mp3'),
    signal,
  )
}

/**
 * The two long steps of a project's bytes (`projectBytes`), off the page where there is a Worker:
 * a sound with no file of its own yet, and the ZIP.
 */
export function projectSteps(signal?: AbortSignal) {
  const run = async <T extends EncodeJob>(job: () => T, inline: () => Promise<Uint8Array>) => {
    signal?.throwIfAborted()
    if (typeof Worker === 'undefined') return inline()
    return (await inWorker<{ bytes: Uint8Array }>(job(), signal ? { signal } : {})).bytes
  }
  return {
    render: (channels: Channels, rate: number) =>
      run(
        // copies move there: the document keeps its samples
        () => {
          const copies = channels.map((c) => c.slice())
          return { render: true, channels: noteSpeakers(copies, speakersOf(channels)), rate }
        },
        async () => (await project()).renderSourceBytes(channels, rate),
      ),
    pack: (entries: ProjectEntries) =>
      run(
        () => ({ pack: entries }),
        async () => (await project()).packProject(entries),
      ),
  }
}
const project = () => import('@gladoffice/audio-core/project')

/** a job in the encode Worker, the channels' buffers moved there (the caller's mix) */
function inWorker<T>(
  job: EncodeJob,
  options: { signal?: AbortSignal; progress?: (share: number) => void },
): Promise<T> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  if ('pack' in job) return runWorkerTask<T>(worker, job, options)
  // the speakers are noted beside the channels, so a message leaves them behind
  const message = { ...job, speakers: speakersOf(job.channels) }
  return runWorkerTask<T>(worker, message, { ...options, transfer: channelBuffers(job.channels) })
}

/**
 * The channels fitted to `count` and resampled to `to` Hz, for WebCodecs or an imported
 * file, in the encode Worker so a long sound's sinc filter never holds the page; inline
 * without a Worker. Only the fewer channels are resampled (fitChannels).
 */
export async function prepare(
  channels: Channels,
  rate: number,
  count: number,
  to: number,
  signal?: AbortSignal,
): Promise<Channels> {
  if (channels.length === count && rate === to) return channels
  if (typeof Worker === 'undefined')
    return fitChannels(channels, count, (c) => resample(c, rate, to))
  const answer = await inWorker<{ channels: Channels }>(
    { prepare: { count, to }, channels, rate },
    signal ? { signal } : {},
  )
  return channels.length === count
    ? noteSpeakers(answer.channels, speakersOf(channels))
    : answer.channels
}
