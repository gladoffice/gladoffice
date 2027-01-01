// SPDX-License-Identifier: Apache-2.0
import { beforeAll, expect, it } from 'vitest'
import {
  applyMusicOps,
  exportMidi,
  loadLateOps,
  MusicRenderer,
  newScore,
  parseMusicFile,
  renderScore,
  scoreText,
  serializeText,
  type MusicDoc,
} from '../src'
import { scoreStems } from '../src/synth/stems'
import { patched, undoable } from './helpers'

beforeAll(loadLateOps)

const SR = 8000
/** one whole note a bar and the pad, at 120 BPM: a bar is 2 seconds */
const song = (ops: object[] = []): MusicDoc =>
  undoable(newScore(), [
    { op: 'setGlobal', bpm: 120 },
    { op: 'setMaster', reverb: { wet: 0 }, limiter: false, compression: 0 },
    ...[1, 2, 3, 4].map((bar) => ({ op: 'setBarNotes', section: 'a', bar, notes: 'C4/1' })),
    { op: 'setTrackInstrument', track: 'melody', preset: 'squareLead' },
    ...ops,
  ])
const curve = (track: string, param: string, bar: number, points: object[], toBar = bar) => ({
  op: 'setTrackCurve',
  section: 'a',
  track,
  param,
  bar,
  toBar,
  points,
})
const only = (track: string) => ({ op: 'setTrackMix', track, solo: true })
const rms = (x: Float32Array, from: number, to: number) => {
  const part = x.subarray(Math.round(from * SR), Math.round(to * SR))
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
}
const render = (doc: MusicDoc) => renderScore(doc, { sampleRate: SR })

it('a volume curve shapes an accompaniment track and a held note', () => {
  for (const track of ['pad', 'melody']) {
    const plain = render(song([only(track)])).left
    const shaped = render(
      song([
        only(track),
        curve(
          track,
          'volume',
          1,
          [{ value: 0 }, { bar: 2, value: -20 }, { bar: 3, value: -60 }],
          3,
        ),
      ]),
    ).left
    // halfway through the first bar's note: half of the way down, in dB
    const half = rms(shaped, 0.98, 1.02) / rms(plain, 0.98, 1.02)
    expect(20 * Math.log10(half)).toBeCloseTo(-10, 0)
    expect(rms(shaped, 0, 0.02)).toBeCloseTo(rms(plain, 0, 0.02), 2)
    expect(rms(shaped, 5, 6)).toBe(0)
  }
})

it('a pan curve moves a track from left to right', () => {
  const doc = song([only('pad'), curve('pad', 'pan', 1, [{ value: -1 }, { bar: 2, value: 1 }], 2)])
  const { left, right } = render(doc)
  expect(rms(right, 0, 0.1)).toBeLessThan(rms(left, 0, 0.1) / 10)
  expect(rms(left, 0.95, 1.05)).toBeCloseTo(rms(right, 0.95, 1.05), 2)
  expect(rms(left, 2.5, 3.5)).toBeLessThan(1e-6)
  expect(rms(right, 2.5, 3.5)).toBeGreaterThan(0.001)
})

it('a repeat plays its bars again with their curve', () => {
  const doc = song([
    only('pad'),
    { op: 'setBar', section: 'a', bar: 2, repeatEnd: 2 },
    curve('pad', 'volume', 1, [{ value: -60 }, { bar: 2, value: 0 }], 2),
  ])
  const { left } = render(doc)
  expect(rms(left, 4, 4.05)).toBeLessThan(rms(left, 6, 6.05) / 50)
})

it('update, a patch, progressive and renderScore agree with curves', () => {
  const plain = song()
  const shaped = song([
    curve('pad', 'volume', 1, [{ value: -20 }, { bar: 2, at: 96, value: 3 }], 2),
    curve('melody', 'pan', 2, [{ value: -1 }, { at: 150, value: 0.5 }]),
  ])
  const whole = render(shaped)
  const renderer = new MusicRenderer(SR)
  const near = (got: Float32Array, want: Float32Array) =>
    expect(got.reduce((worst, x, i) => Math.max(worst, Math.abs(x - want[i]!)), 0)).toBeLessThan(
      2e-6,
    )
  const edited = patched(renderer, plain, shaped)
  near(edited.left, whole.left)
  near(edited.right, whole.right)
  const steps = new MusicRenderer(SR).progressive(shaped)
  const left = new Float32Array(steps.length)
  for (let part = steps.next(SR); part; part = steps.next(SR)) left.set(part.left, part.from)
  near(left, whole.left)
  // taken away again, the song sounds as before
  near(patched(renderer, shaped, plain).left, render(plain).left)
})

it('a track whose pan moves is measured with its whole power, and its stem moves as in the mix', () => {
  const plain = song()
  const moving = song([curve('melody', 'pan', 1, [{ value: -1 }, { bar: 4, value: 1 }], 4)])
  const near = (got: Float32Array, want: Float32Array) =>
    expect(got.reduce((worst, x, i) => Math.max(worst, Math.abs(x - want[i]!)), 0)).toBeLessThan(
      2e-6,
    )
  const [still, panned] = [plain, moving].map((doc) => {
    // in pieces that end inside the segments
    const alone: number[] = []
    const pass = new MusicRenderer(SR).progressive(doc, 0, Infinity, (track, [part]) => {
      if (track === 'melody') for (const x of part!) alone.push(x)
    })
    while (pass.next(3_001));
    return Float32Array.from(alone)
  })
  near(panned!, still!)
  let heard: Float32Array | undefined
  const whole = renderScore(moving, {
    sampleRate: SR,
    hear: (track, [alone]) => {
      if (track === 'melody') heard = alone!.slice()
    },
  })
  near(heard!, still!)
  const stems = scoreStems(moving, { sampleRate: SR })
  const parts = stems.tracks.map((_, i) => stems.render(i))
  for (const side of ['left', 'right'] as const)
    near(
      whole[side].map((_, i) => parts.reduce((sum, part) => sum + part[side][i]!, 0)),
      whole[side],
    )
})

it('curves are saved as bar marks and raise the minor only when used', () => {
  expect(JSON.parse(serializeText(song())).minor).toBeUndefined()
  const doc = song([curve('pad', 'volume', 1, [{ value: -6 }, { at: 96, value: 0 }])])
  const text = serializeText(doc)
  expect(JSON.parse(text).minor).toBe(2)
  expect(text).toContain('volume[pad]=0:-6,96:0')
  expect(parseMusicFile(text)).toEqual(doc)
  expect(() => parseMusicFile(text.replace('"minor": 2', '"minor": 1'))).toThrow('"minor": 2')
  expect(() => parseMusicFile(text.replace('96:0', '192:0'))).toThrow("inside the bar's ticks")
  expect(() => parseMusicFile(text.replace('volume[pad]', 'volume[none]'))).toThrow('unknown track')
  expect(() => parseMusicFile(text.replace('96:0', '96:'))).toThrow()
  expect(scoreText(doc)).toContain('volume[pad]=0:-6,96:0')
  expect(exportMidi(doc).report).toContainEqual({
    kind: 'dropped',
    part: doc.tracks.find((t) => t.id === 'pad')!.name,
    what: 'volume curve',
  })
})

it('setTrackCurve writes, replaces and removes the points of its bars', () => {
  const doc = song([curve('pad', 'volume', 1, [{ value: -6 }, { bar: 2, value: 0 }], 2)])
  const at = (d: MusicDoc, bar: number) => d.sections[0]!.bars[bar - 1]!.curves
  expect([at(doc, 1), at(doc, 2)]).toEqual([
    { pad: { volume: [{ at: 0, value: -6 }] } },
    { pad: { volume: [{ at: 0, value: 0 }] } },
  ])
  const removed = undoable(doc, [curve('pad', 'volume', 1, [])])
  expect([at(removed, 1), at(removed, 2)]).toEqual([undefined, at(doc, 2)])
  const refused = (op: object) => {
    const result = applyMusicOps(doc, [op])
    return 'failure' in result && result.failure.error
  }
  expect(refused(curve('pad', 'volume', 1, [{ value: 13 }]))).toContain('-60 to 12')
  expect(refused(curve('pad', 'pan', 1, [{ at: 192, value: 0 }]))).toContain('past its end')
  expect(refused(curve('pad', 'pan', 1, [{ bar: 3, value: 0 }]))).toContain('bar 3')
})

it('points stay with their bar and track', () => {
  const doc = song([curve('pad', 'volume', 1, [{ value: -6 }, { at: 144, value: 0 }])])
  const bars = (d: MusicDoc) => d.sections[0]!.bars.map((b) => b.curves?.pad?.volume?.length ?? 0)
  expect(bars(undoable(doc, [{ op: 'duplicateBar', section: 'a', bar: 1 }])).slice(0, 3)).toEqual([
    2, 2, 0,
  ])
  // a shorter bar loses the point past its end
  expect(bars(undoable(doc, [{ op: 'setBar', section: 'a', bar: 1, timeSig: [3, 4] }]))[0]).toBe(1)
  const copied = undoable(doc, [{ op: 'duplicateTrack', track: 'pad' }])
  expect(Object.keys(copied.sections[0]!.bars[0]!.curves!)).toHaveLength(2)
  const gone = undoable(doc, [{ op: 'deleteTrack', track: 'pad' }])
  expect(gone.sections[0]!.bars[0]!.curves).toBeUndefined()
  const frozen = undoable(doc, [{ op: 'freezeTrack', track: 'pad' }])
  expect(bars(frozen)[0]).toBe(2)
  const slow = undoable(doc, [{ op: 'stretchRhythm', factor: 2 }])
  expect(slow.sections[0]!.bars.slice(0, 2).map((b) => b.curves?.pad?.volume)).toEqual([
    [{ at: 0, value: -6 }],
    [{ at: 96, value: 0 }],
  ])
})
