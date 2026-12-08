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
  const context = new OfflineAudioContext({
    numberOfChannels: 1,
    length: 1,
    sampleRate: HUM_FILE_RATE,
  })
  let buffer: AudioBuffer
  try {
    // the decoder detaches what it is given; it cannot be stopped: an aborted signal only
    // drops its answer
    const data = file instanceof Blob ? await file.arrayBuffer() : file.slice().buffer
    buffer = await untilAborted(context.decodeAudioData(data), signal)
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
