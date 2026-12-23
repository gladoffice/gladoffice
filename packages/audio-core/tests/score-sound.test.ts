// SPDX-License-Identifier: Apache-2.0
// docs/spec/music/synthesizer.md, Sound measurements
import { expect, it, vi } from 'vitest'
import { newScore, type MusicDoc } from '@gladoffice/music-core'
import { MusicRenderer } from '@gladoffice/music-core/engine'
import { measureScore } from '../src/score-sound'

const RATE = 48_000
const whole = (pitch: number | null) => [{ pitch, dur: { base: 1 as const } }]

/** Bars of 2 s: `a` twice (its second bar rests), then `b`; one melody and one bass. */
function score(): MusicDoc {
  const doc = newScore()
  const melody = doc.tracks.find((t) => t.kind === 'notes')!
  doc.global.bpm = 120
  doc.global.timeSig = [4, 4]
  doc.tracks = [melody, { ...structuredClone(melody), id: 'low' }]
  doc.sections = [
    { id: 'a', name: 'A', bars: [{ notes: { [melody.id]: whole(60) } }, { notes: {} }] },
    { id: 'b', name: 'B', bars: [{ notes: { [melody.id]: whole(60), low: whole(48) } }] },
  ]
  doc.form = ['a', 'a', 'b']
  return doc
}

const tone = (seconds: number, db: number, silent: [number, number][] = []) => {
  const amplitude = 10 ** (db / 20)
  const x = Float32Array.from(
    { length: Math.round(seconds * RATE) },
    (_, i) => amplitude * Math.sin((2 * Math.PI * 997 * i) / RATE),
  )
  for (const [from, to] of silent) x.fill(0, from * RATE, to * RATE)
  return x
}

/** A renderer that has rendered `mix`, its tracks at the given levels. */
const rendered = (mix: Float32Array, dry: Record<string, Float32Array>) =>
  ({
    update: () => ({ left: mix, right: mix, sampleRate: RATE }),
    dryMix: [dry.mix, dry.mix],
    // one channel with the power of both
    dryTrack: (id: string) => dry[id]?.map((x) => x * Math.SQRT2) ?? new Float32Array(mix.length),
  }) as unknown as MusicRenderer

it('measureScore gives a tone of known level its loudness, true peak, levels, bars and silences', async () => {
  // BS.1770-4: a 997 Hz sine in both channels reads its peak level in LUFS
  const steady = await measureScore(rendered(tone(11, -23), { mix: tone(11, -23) }), score())
  expect(Math.abs(steady.lufs! + 23)).toBeLessThanOrEqual(0.1)
  expect(Math.abs(steady.truePeakDb! + 23)).toBeLessThanOrEqual(0.2)
  expect(steady.sections.map((s) => s.lufs)).toEqual([steady.lufs, steady.lufs, steady.lufs])
  const holes: [number, number][] = [
    [2, 4],
    [6, 8],
  ]
  const sound = await measureScore(
    rendered(tone(11, -23, holes), {
      mix: tone(11, -20, holes),
      melody: tone(11, -23, holes),
      low: tone(11, -32, [[0, 8]]),
    }),
    score(),
  )
  expect(sound.seconds).toBe(10)
  // the blocks that reach into the rests move a sum by a little
  expect(sound.tracks.melody).toBeCloseTo(-3, 0)
  expect(sound.tracks.low).toBeCloseTo(-12, 0)
  expect(sound.sections.map((s) => [s.section, s.bars, s.from, s.to])).toEqual([
    ['a', [1, 2], 0, 4],
    ['a', [3, 4], 4, 8],
    ['b', [5, 5], 8, 10],
  ])
  // only the tracks with notes in the section
  expect(sound.sections[0]!.tracks).toEqual({ melody: -3 })
  expect(sound.sections[2]!.tracks).toEqual({ melody: -3, low: -12 })
  expect(sound.sections.map((s) => s.silences)).toEqual([
    [{ bar: 2, from: 2, seconds: 2 }],
    [{ bar: 2, from: 6, seconds: 2 }],
    undefined,
  ])
})

it('measureScore measures a rendered score, a muted track as not heard, and renders nothing twice', async () => {
  const doc = score()
  doc.tracks[1]!.mix.mute = true
  const renderer = new MusicRenderer(22_050)
  renderer.update(doc)
  const update = vi.spyOn(renderer, 'update')
  const sound = await measureScore(renderer, doc)
  expect(update.mock.results[0]!.value.stats.rendered).toBe(0)
  expect(sound.lufs).toBeLessThan(0)
  expect(sound.tracks).toEqual({ melody: 0, low: null })
  expect(sound.sections[2]!.tracks).toEqual({ melody: 0, low: null })
})

it('measureScore ends when its pause throws, and gives a score without sound no figures', async () => {
  const doc = score()
  const stop = new Error('stopped')
  await expect(
    measureScore(new MusicRenderer(22_050), doc, () => Promise.reject(stop)),
  ).rejects.toBe(stop)
  for (const track of doc.tracks) track.mix.mute = true
  const sound = await measureScore(new MusicRenderer(22_050), doc)
  expect([sound.lufs, sound.truePeakDb]).toEqual([null, null])
  expect(sound.tracks).toEqual({ melody: null, low: null })
})
