// SPDX-License-Identifier: Apache-2.0
// The steady beat of a sound file (docs/spec/photo-film.md, The film), for music that comes
// without a tempo. Pure: the caller decodes the file.
import type { AudioClip } from '../types'

/** frames a second the loudness is looked at */
const FRAMES = 100
/** the tempo's range, beats a minute */
const SLOWEST = 60
const FASTEST = 200
/** a beat stands this many times over the average rise; noise stays under 1.5 */
const CLEAR = 1.8
const BAR = 4
/** the most that is listened to, seconds */
const HEARD = 180
/** the part, seconds, the tempo is looked for in; the rest only makes it finer */
const SEARCHED = 45

/** the rises in loudness of low, middle and high sounds together, and of the low ones alone */
function rises(channels: readonly Float32Array[], rate: number) {
  const hop = Math.round(rate / FRAMES)
  const n = Math.min(HEARD * FRAMES, Math.floor((channels[0]?.length ?? 0) / hop))
  const all = new Float32Array(n)
  const low = new Float32Array(n)
  const lowPass = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / rate)
  const [slow, fast] = [lowPass(200), lowPass(2000)]
  let [a, b] = [0, 0]
  let last = [0, 0, 0]
  for (let t = 0; t < n; t++) {
    const power = [0, 0, 0]
    for (let i = t * hop; i < (t + 1) * hop; i++) {
      let x = 0
      for (const c of channels) x += c[i]!
      x /= channels.length
      a += slow * (x - a)
      b += fast * (x - b)
      power[0]! += a * a
      power[1]! += (b - a) ** 2
      power[2]! += (x - b) ** 2
    }
    const loud = power.map((p) => Math.log1p(1000 * Math.sqrt(p / hop)))
    // the first frame has nothing before it to rise from
    const up = loud.map((v, k) => (t ? Math.max(0, v - last[k]!) : 0))
    all[t] = up[0]! + up[1]! + up[2]!
    low[t] = up[0]!
    last = loud
  }
  return { all: sharp(all), low: sharp(low), ms: (1000 * hop) / rate }
}

/** what is over the average of the second around it, a little rounded */
function sharp(x: Float32Array): Float32Array {
  const half = FRAMES / 2
  const over = new Float32Array(x.length)
  let sum = 0
  for (let t = -half; t < x.length; t++) {
    sum += (x[t + half] ?? 0) - (x[t - half - 1] ?? 0)
    if (t >= 0) over[t] = Math.max(0, x[t]! - sum / (2 * half + 1))
  }
  return over.map((v, t) => v / 2 + ((over[t - 1] ?? 0) + (over[t + 1] ?? 0)) / 4)
}

/** the average of `x` at every `period` frames from `first` on */
function onBeats(x: Float32Array, period: number, first: number): number {
  let sum = 0
  let n = 0
  for (let t = first; t < x.length - 1; t += period, n++) {
    const i = Math.floor(t)
    sum += x[i]! + (x[i + 1]! - x[i]!) * (t - i)
  }
  return n ? sum / n : 0
}

/** the beat, frames, within `spread` of `lag` that falls on the most rises of `x`, from one of `firsts` on */
function finest(x: Float32Array, lag: number, spread: number, firsts: readonly number[]) {
  let best = { period: 0, first: 0, worth: 0 }
  // steps that part by a quarter of a frame at the end
  const fine = (lag / x.length) * 0.25
  for (let period = lag - spread; period <= lag + spread; period += fine)
    for (const first of firsts) {
      if (first < 0 || first >= period) continue
      const worth = onBeats(x, period, first)
      if (worth > best.worth) best = { period, first, worth }
    }
  return best
}

/** the whole beat length, frames, at which the rises repeat best */
function roughly(x: Float32Array): number {
  const again = (lag: number) => {
    let sum = 0
    for (let t = lag; t < x.length; t++) sum += x[t]! * x[t - lag]!
    return sum
  }
  const near = (lag: number) => Math.max(again(lag - 1), again(lag), again(lag + 1))
  let best = { lag: 0, worth: 0 }
  for (let lag = (FRAMES * 60) / FASTEST; lag <= (FRAMES * 60) / SLOWEST; lag++) {
    // of a tempo, its half and its double, the one nearest to 120 is what feet follow
    const usual = Math.exp(-0.5 * (Math.log2((lag * 120) / (FRAMES * 60)) / 0.9) ** 2)
    const worth = (again(lag) + near(2 * lag) / 2 + near(4 * lag) / 4) * usual
    if (worth > best.worth) best = { lag, worth }
  }
  return best.lag
}

/**
 * The tempo as a Music clip keeps it, `pieceStart` putting the first beat of a bar where it is
 * heard; null where no steady beat is.
 */
export function hearBeat(
  channels: readonly Float32Array[],
  rate: number,
): Required<Pick<AudioClip, 'bpm' | 'beatsPerBar' | 'pieceStart'>> | null {
  const { all, low, ms } = rises(channels, rate)
  const part = all.subarray(0, SEARCHED * FRAMES)
  const lag = roughly(part)
  if (!lag || part.length < 8 * lag) return null
  const near = finest(part, lag, 1, [...Array(lag + 1).keys()])
  if (!near.worth) return null
  const best = finest(
    all,
    near.period,
    lag / part.length,
    [-1, 0, 1].map((d) => near.first + d),
  )
  const average = all.reduce((s, v) => s + v, 0) / all.length
  if (best.worth < CLEAR * average) return null
  // the bar starts where the low sounds are strongest
  const { period } = best
  const starts = Array.from({ length: BAR }, (_, k) => best.first + k * period)
  const worth = starts.map((first) => onBeats(low, BAR * period, first))
  const first = starts[worth.indexOf(Math.max(...worth))]!
  return {
    bpm: Math.round(60_000_000 / (period * ms)) / 1000,
    beatsPerBar: BAR,
    pieceStart: Math.round((BAR * period - first) * ms),
  }
}
