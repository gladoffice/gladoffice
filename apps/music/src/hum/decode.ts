// SPDX-License-Identifier: Apache-2.0
/**
 * A picked or attached audio file decoded by the browser to mono (docs/spec/music/hum.md,
 * From an audio file), held to the command line's limits.
 */
import { MAX_HUM_BYTES, tooLong } from '@gladoffice/audio-core/hum-audio'
import { MAX_HUM_SECONDS } from '@gladoffice/music-core/hum'
import { untilAborted } from '@gladoffice/platform/worker-task'

/** the analysis decimates to 8 to 16 kHz anyway: decoding at 16 kHz keeps a long file small */
export const HUM_FILE_RATE = 16_000
/**
 * 12 minutes: a browser decodes at the file's own rate before resampling, about 276 MB for
 * 48 kHz stereo, still safe to decode and then refuse
 */
const STATED_SECONDS_REFUSED = 4 * MAX_HUM_SECONDS

export class HumFileError extends Error {
  constructor(
    readonly reason: 'tooLarge' | 'tooLong' | 'undecodable',
    message: string,
  ) {
    super(message)
  }
}

/**
 * The file's samples, its channels averaged; throws a `HumFileError` for each limit. A picked
 * `File` is read only once its size is known to be within the limit.
 */
export async function decodeHumFile(
  file: Uint8Array | Blob,
  name: string,
  signal?: AbortSignal,
): Promise<{ samples: Float32Array; sampleRate: number }> {
  if ((file instanceof Blob ? file.size : file.byteLength) > MAX_HUM_BYTES)
    throw new HumFileError('tooLarge', `${name} is larger than ${MAX_HUM_BYTES / 2 ** 20} MiB.`)
  const undecodable = () =>
    new HumFileError(
      'undecodable',
      `${name} could not be decoded in this browser; convert it to WAV or FLAC first.`,
    )
  if (typeof OfflineAudioContext === 'undefined') throw undecodable()
  const blob = file instanceof Blob ? file : new Blob([file.slice()])
  // a small file at a low bit rate may hold hours: refused by the length its headers state
  // before the decoder holds all of it (a recording made in a browser may state no length).
  // Only far over the limit: a VBR MP3 without a Xing header can be estimated 3 or 4 times
  // too long, and the decoded length below is exact.
  const stated = await untilAborted(statedSeconds(blob), signal)
  if (Number.isFinite(stated) && stated > STATED_SECONDS_REFUSED)
    throw new HumFileError('tooLong', tooLong(name, MAX_HUM_SECONDS).message)
  const context = new OfflineAudioContext({
    numberOfChannels: 1,
    length: 1,
    sampleRate: HUM_FILE_RATE,
  })
  let buffer: AudioBuffer
  try {
    const data = await untilAborted(blob.arrayBuffer(), signal)
    signal?.throwIfAborted()
    // the decoder cannot be stopped: an aborted signal only drops its answer
    const decoding = context.decodeAudioData(data)
    decoding.catch(() => {})
    buffer = await untilAborted(decoding, signal)
  } catch (error) {
    if (signal?.aborted) throw error
    throw undecodable()
  }
  if (buffer.length > MAX_HUM_SECONDS * buffer.sampleRate)
    throw new HumFileError('tooLong', tooLong(name, MAX_HUM_SECONDS).message)
  const samples = new Float32Array(buffer.length)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c)
    for (let i = 0; i < samples.length; i++) samples[i]! += channel[i]! / buffer.numberOfChannels
  }
  return { samples, sampleRate: buffer.sampleRate }
}

/**
 * The length a media element reads from the file's headers; NaN when it cannot say (no media
 * element, a file it does not know, or no answer within 5 s), Infinity for a stream.
 */
function statedSeconds(blob: Blob): Promise<number> {
  if (typeof Audio === 'undefined' || typeof URL.createObjectURL !== 'function')
    return Promise.resolve(NaN)
  const media = new Audio()
  const url = URL.createObjectURL(blob)
  return new Promise<number>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      media.onloadedmetadata = media.onerror = null
      resolve(media.duration)
      media.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
    const timer = setTimeout(done, 5000)
    media.preload = 'metadata'
    media.onloadedmetadata = media.onerror = done
    media.src = url
  })
}
