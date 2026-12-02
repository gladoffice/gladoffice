// SPDX-License-Identifier: Apache-2.0
/**
 * Key estimation for hum to score (docs/spec/music/hum.md › Analysis, step 6): the
 * duration-weighted pitch-class histogram against the Krumhansl–Kessler profiles.
 */

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
/** Tonics spelled with the fewest accidentals. */
const MINOR_BIAS = 0.05
const MAX_SNAP = 0.75 // semitones a note may move to the scale
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']

function correlate(hist: number[], profile: number[], tonic: number): number {
  const mh = hist.reduce((s, v) => s + v, 0) / 12
  const mp = profile.reduce((s, v) => s + v, 0) / 12
  let num = 0
  let dh = 0
  let dp = 0
  for (let i = 0; i < 12; i++) {
    const h = hist[(i + tonic) % 12]! - mh
    const p = profile[i]! - mp
    num += h * p
    dh += h * h
    dp += p * p
  }
  return dh && dp ? num / Math.sqrt(dh * dp) : 0
}

/** The most likely key of notes with any time unit: "D major", "F# minor". */
export function estimateKey(
  notes: { midi: number; pitch?: number; start: number; end: number }[],
): {
  key: string
  tonic: number
  mode: 'major' | 'minor'
  /** the correlation, -1 to 1 */
  score: number
  /** the tuning that fits the key best, in semitones (−0.5 … 0.4); 0 for whole pitches */
  offset: number
} {
  let best = {
    key: 'C major',
    tonic: 0,
    mode: 'major' as 'major' | 'minor',
    score: -Infinity,
    offset: 0,
  }
  const tuned = notes.some((n) => n.pitch !== undefined && n.pitch !== n.midi)
  for (const offset of tuned ? [-0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4] : [0]) {
    const hist = Array<number>(12).fill(0)
    for (const n of notes) {
      const pc = Math.round((n.pitch ?? n.midi) - offset)
      hist[((pc % 12) + 12) % 12]! += Math.max(0, n.end - n.start)
    }
    for (let tonic = 0; tonic < 12; tonic++)
      for (const mode of ['major', 'minor'] as const) {
        // a tuning away from the singer's own costs a little (prefer the plain rounding), and
        // between a major key and its relative minor a close call goes to the major
        const score =
          correlate(hist, mode === 'major' ? MAJOR : MINOR, tonic) -
          0.05 * Math.abs(offset) -
          (mode === 'minor' ? MINOR_BIAS : 0)
        if (score > best.score)
          best = {
            key: `${(mode === 'major' ? MAJOR_NAMES : MINOR_NAMES)[tonic]} ${mode}`,
            tonic,
            mode,
            score,
            offset,
          }
      }
  }
  return best
}

/** Pitch classes of a key's scale from its tonic; minor adds the raised 7th (the leading note). */
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10, 11] }

/** The scale pitch nearest to a fractional MIDI pitch. */
function nearestInScale(p: number, tonic: number, mode: 'major' | 'minor'): number {
  let best = Math.round(p)
  let gap = Infinity
  for (let m = Math.floor(p) - 2; m <= Math.ceil(p) + 2; m++) {
    if (!SCALE[mode].includes((((m - tonic) % 12) + 12) % 12)) continue
    const d = Math.abs(m - p)
    if (d < gap) {
      gap = d
      best = m
    }
  }
  return best
}

/**
 * Notes moved to the key's scale (docs/spec/music/hum.md › Analysis, step 6): each note's
 * sung pitch (`pitch`, fractional MIDI) is compared with the scale after removing the
 * singer's drift around it (the median distance to the scale of the notes within 3 s), so a
 * singer who sags a little over a phrase keeps the written intervals.
 */
export function snapToScale(
  notes: { start: number; pitch: number }[],
  tonic: number,
  mode: 'major' | 'minor',
): number[] {
  const residual = notes.map((n) => n.pitch - nearestInScale(n.pitch, tonic, mode))
  // the notes are in time order: the 3 s window moves along with them
  let from = 0
  let to = 0
  return notes.map((n) => {
    while (notes[from]!.start < n.start - 3) from++
    while (to < notes.length && notes[to]!.start <= n.start + 3) to++
    const near = residual.slice(from, to)
    near.sort((a, b) => a - b)
    const drift = near[near.length >> 1] ?? 0
    const heard = n.pitch - drift
    const snapped = nearestInScale(heard, tonic, mode)
    // a note sung clearly off the scale stays (a chromatic note, or a wrong key estimate)
    return Math.abs(snapped - heard) <= MAX_SNAP ? snapped : Math.round(heard)
  })
}

/** Semitones from one key's tonic to another's, by the nearer direction (−5 … +6). */
export function keyDistance(fromTonic: number, toTonic: number): number {
  const d = (((toTonic - fromTonic) % 12) + 12) % 12
  return d > 6 ? d - 12 : d
}
