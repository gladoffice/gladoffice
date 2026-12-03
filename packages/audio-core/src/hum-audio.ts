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
  const { channels, sampleRate } = readWav(bytes)
  const length = channels[0]?.length ?? 0
  if (length * channels.length > maxSamples)
    throw new RangeError(`${name} holds more than ${maxSamples} samples`)
  const samples = new Float32Array(length)
  for (const c of channels)
    for (let i = 0; i < length; i++) samples[i] = samples[i]! + c[i]! / channels.length
  return { samples, sampleRate }
}
