// SPDX-License-Identifier: Apache-2.0
/**
 * A hummed take for `transcribeAudio`, as mono samples (docs/spec/music/hum.md, Agent and
 * command line), shared by the command line and the editor's AI panel: WAV and FLAC only,
 * known by their first bytes, read here and never by a browser decoder. A FLAC is held to
 * the limits from its frames and mixed block by block as it decodes; a WAV to
 * `maxSamples` once read (its size bounds it; the caller checks its length). Anything else
 * throws before it is decoded.
 */
import { readFlac, type FlacLimits } from './flac-decode'
import { isWav, readWav } from './wav'

/** the largest take read: 16 MiB */
export const MAX_HUM_BYTES = 16 * 2 ** 20

export const isFlac = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43

/** a WAV or FLAC by its first bytes (12 are enough): what `readHumAudio` reads */
export const isLosslessAudio = (head: Uint8Array): boolean => isWav(head) || isFlac(head)

/** the refusal of a file transcribeAudio does not read (`name` without folders) */
export const notHumAudio = (name: string): Error =>
  new Error(
    `${name} is not a WAV or FLAC file; convert it to WAV or FLAC first (Record melody in the Music editor records directly).`,
  )

/** The take's samples mixed to mono; `name` (without folders) names it in a refusal. */
export function readHumAudio(
  bytes: Uint8Array,
  name: string,
  { maxSeconds = Infinity, maxSamples = Infinity }: FlacLimits,
): { samples: Float32Array; sampleRate: number } {
  if (isFlac(bytes)) {
    const { channels, sampleRate } = readFlac(bytes, { maxSeconds, maxSamples, mono: true })
    return { samples: channels[0] ?? new Float32Array(0), sampleRate }
  }
  if (!isWav(bytes)) throw notHumAudio(name)
  // the header's length decides before a sample is held
  const { channels, sampleRate } = readWav(bytes, ({ sampleRate, count, frames }) => {
    if (frames > maxSeconds * sampleRate) throw tooLong(name, maxSeconds)
    if (frames * count > maxSamples)
      throw new RangeError(`${name} holds more than ${maxSamples} samples`)
  })
  // the channels mixed into the first: no second buffer
  const [samples = new Float32Array(0), ...others] = channels
  if (others.length)
    for (let i = 0; i < samples.length; i++) {
      let sum = samples[i]!
      for (const c of others) sum += c[i]!
      samples[i] = sum / channels.length
    }
  return { samples, sampleRate }
}

/** the refusal of a take longer than `maxSeconds` */
export const tooLong = (name: string, maxSeconds: number): RangeError =>
  new RangeError(
    `${name} is longer than ${maxSeconds / 60} minutes; hum to score hears one melody line at a time.`,
  )
