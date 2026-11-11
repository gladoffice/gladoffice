// SPDX-License-Identifier: Apache-2.0
/**
 * The mix (docs/spec/audio.md, Document): the sum of the tracks with each one's volume,
 * mute and solo; a track with ducking lowers the others while it sounds.
 */
import { renderClips, type AudioDoc, type Channels, type Track } from './model'

/** a ducking track "sounds" above this level (about -40 dBFS) */
const THRESHOLD = 0.01
/** the level detector's window, seconds */
const WINDOW = 0.01

/** the gain the ducking tracks put on the others, per frame */
function duckGain(
  voices: { track: Track; samples: Channels }[],
  rate: number,
  length: number,
): Float32Array {
  const gain = new Float32Array(length).fill(1)
  const window = Math.max(1, Math.round(WINDOW * rate))
  for (const { track, samples } of voices) {
    const { amount, attack, release } = track.ducking!
    const floor = 10 ** (-Math.abs(amount) / 20)
    const down = 1 - Math.exp(-1 / Math.max(1, attack * rate))
    const up = 1 - Math.exp(-1 / Math.max(1, release * rate))
    let level = 1
    for (let start = 0; start < length; start += window) {
      const stop = Math.min(length, start + window)
      let sum = 0
      for (const channel of samples)
        for (let i = start; i < stop; i++) sum += channel[i]! * channel[i]!
      const sounding = Math.sqrt(sum / ((stop - start) * samples.length)) > THRESHOLD
      const target = sounding ? floor : 1
      const k = sounding ? down : up
      for (let i = start; i < stop; i++) {
        level += (target - level) * k
        gain[i] = Math.min(gain[i]!, level)
      }
    }
  }
  return gain
}

/** the document's mix over [from, to) */
export function mix(doc: AudioDoc, from = 0, to = doc.length): Channels {
  const length = Math.max(0, to - from)
  const out = Array.from({ length: doc.channelCount }, () => new Float32Array(length))
  const solo = doc.tracks.some((t) => t.solo)
  const heard = doc.tracks
    .filter((t) => !t.mute && (!solo || t.solo))
    .map((track) => ({ track, samples: renderClips(track.clips, doc.channelCount, from, to) }))
  const voices = heard.filter((h) => h.track.ducking && h.track.ducking.amount)
  const duck = voices.length ? duckGain(voices, doc.sampleRate, length) : undefined
  for (const { track, samples } of heard) {
    const ducked = duck && !track.ducking
    for (let c = 0; c < out.length; c++) {
      const target = out[c]!
      const source = samples[c]!
      for (let i = 0; i < length; i++)
        target[i]! += source[i]! * track.volume * (ducked ? duck[i]! : 1)
    }
  }
  return out
}
