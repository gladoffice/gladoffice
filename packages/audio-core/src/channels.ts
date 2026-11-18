// SPDX-License-Identifier: Apache-2.0
/**
 * The channel effects, the speed change and the volume envelope (docs/spec/audio.md, More
 * effects › Channels, speed and envelope), offline on a selection's channels. Loaded with the
 * first batch that needs them.
 */
import type { Channels } from './model'
import { resample } from './resample'

/** every channel the mean of all: the sound in the middle, as one speaker would play it */
export function toMono(channels: Channels): Channels {
  const length = channels[0]?.length ?? 0
  const n = channels.length
  for (let i = 0; i < length; i++) {
    let sum = 0
    for (const c of channels) sum += c[i]!
    for (const c of channels) c[i] = sum / n
  }
  return channels
}

/** the first two channels change places (left and right); a third and later stay */
export const swapChannels = (channels: Channels): Channels =>
  channels.length < 2 ? channels : [channels[1]!, channels[0]!, ...channels.slice(2)]

/**
 * Balance from -1 (left only) to 1 (right only): the side away from it goes down linearly,
 * the other keeps its level; 0 changes nothing. Channels past the second stay.
 */
export function balance(channels: Channels, amount: number): Channels {
  const [left, right] = channels
  if (!left || !right) return channels
  const gains = [amount > 0 ? 1 - amount : 1, amount < 0 ? 1 + amount : 1]
  ;[left, right].forEach((c, ch) => {
    const g = gains[ch]!
    if (g !== 1) for (let i = 0; i < c.length; i++) c[i]! *= g
  })
  return channels
}

/** played `factor` times as fast, the pitch going with it (resampling): a new length */
export const changeSpeed = (channels: Channels, factor: number): Channels =>
  resample(channels, factor, 1)

/** a point of the envelope: seconds from the range's start, and the gain there in dB */
export interface EnvelopePoint {
  at: number
  db: number
}

/**
 * The volume follows the points: between two points the gain moves in a straight line in
 * dB, before the first and after the last it holds theirs. The points are sorted by time.
 */
export function envelope(channels: Channels, rate: number, points: EnvelopePoint[]): Channels {
  const length = channels[0]?.length ?? 0
  if (!points.length) return channels
  const frames = points.map((p) => ({ at: p.at * rate, db: p.db }))
  let k = 0
  for (let i = 0; i < length; i++) {
    while (k < frames.length - 1 && frames[k + 1]!.at <= i) k++
    const p = frames[k]!
    const q = frames[k + 1]
    let db = p.db
    if (i < p.at) db = p.db
    else if (q && q.at > p.at) db = p.db + ((q.db - p.db) * (i - p.at)) / (q.at - p.at)
    const g = 10 ** (db / 20)
    for (const c of channels) c[i]! *= g
  }
  return channels
}
