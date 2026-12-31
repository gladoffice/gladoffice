// SPDX-License-Identifier: Apache-2.0
// docs/spec/music/synthesizer.md, Sound measurements
import { expect, it, vi } from 'vitest'
import { newScore, renderScore, type MusicDoc } from '@gladoffice/music-core'
import { MusicRenderer } from '@gladoffice/music-core/engine'
import { measureScore, scoreMeter } from '../src/score-sound'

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
  expect(sound.tracks.map(([id]) => id)).toEqual(['melody', 'low'])
  expect(sound.tracks[0]![1]).toBeCloseTo(-3, 0)
  expect(sound.tracks[1]![1]).toBeCloseTo(-12, 0)
  expect(sound.sections.map((s) => [s.section, s.bars, s.from, s.to])).toEqual([
    ['a', [1, 2], 0, 4],
    ['a', [3, 4], 4, 8],
    ['b', [5, 5], 8, 10],
  ])
  // only the tracks with notes in the section
  expect(sound.sections[0]!.tracks).toEqual([['melody', -3]])
  expect(sound.sections[2]!.tracks).toEqual([
    ['melody', -3],
    ['low', -12],
  ])
  expect(sound.sections.map((s) => s.silences)).toEqual([
    [{ bar: 2, from: 2, seconds: 2 }],
    [{ bar: 2, from: 6, seconds: 2 }],
    undefined,
  ])
})

it('measureScore gives a silence that starts with a section to that section', async () => {
  const doc = score()
  doc.global.bpm = 121
  // section b starts at 7.934 s, inside the 10 ms window the silence is found from
  const mix = tone(11, -23, [[7.93, 11]])
  const { sections } = await measureScore(rendered(mix, { mix }), doc)
  expect(sections.map((s) => s.silences)).toEqual([
    undefined,
    undefined,
    [{ bar: 1, from: 7.93, seconds: 1.99 }],
  ])
})

it('a silence at the end of a score lasts to its last bar', async () => {
  const doc = score()
  doc.sections = [
    {
      id: 'a',
      name: 'A',
      bars: [
        { notes: { [doc.tracks[0]!.id]: whole(60) } },
        { notes: {} },
        { notes: {} },
        { notes: {} },
      ],
    },
  ]
  doc.form = ['a']
  // a render ends with the last sound
  const mix = tone(3, -23, [[2, 3]])
  const { sections } = await measureScore(rendered(mix, { mix }), doc)
  expect(sections[0]!.silences).toEqual([{ bar: 2, from: 2, seconds: 6 }])
})

it('measureScore lists the loudest track first, whatever the ids', async () => {
  const text = JSON.stringify(score()).replaceAll('"melody"', '"10"').replaceAll('"low"', '"2"')
  const dry = { mix: tone(11, -20), 10: tone(11, -23), 2: tone(11, -32) }
  const sound = await measureScore(rendered(dry.mix, dry), JSON.parse(text))
  expect(sound.tracks).toEqual([
    ['10', -3],
    ['2', -12],
  ])
})

it('renderScore hands scoreMeter one track at a time, for the figures measureScore gives', async () => {
  const doc = score()
  doc.tracks.push({ ...structuredClone(doc.tracks[1]!), id: 'off' })
  doc.tracks[2]!.mix.mute = true
  doc.sections[1]!.bars[0]!.notes.off = whole(52)
  const { end, hear, figures } = scoreMeter(doc, 22_050)
  const heard: [string | null, Float32Array][] = []
  const { left, right } = renderScore(doc, {
    to: end,
    sampleRate: 22_050,
    hear: (track, channels) => {
      heard.push([track, channels[0]!])
      hear(track, channels)
    },
  })
  expect(heard.map(([track]) => track)).toEqual(['melody', 'low', null])
  expect(heard[1]![1]).toBe(heard[0]![1])
  const sound = figures([left, right])
  expect(sound.tracks.at(-1)).toEqual(['off', null])
  expect(sound).toEqual(await measureScore(new MusicRenderer(22_050), doc))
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
  const levels = [
    ['melody', 0],
    ['low', null],
  ]
  expect(sound.tracks).toEqual(levels)
  expect(sound.sections[2]!.tracks).toEqual(levels)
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
  expect(sound.tracks).toEqual([
    ['melody', null],
    ['low', null],
  ])
})
