// SPDX-License-Identifier: Apache-2.0
import { beforeAll, expect, it } from 'vitest'
import { arrange, loadLateOps, newScore, secondsAt, type MusicDoc } from '../src'
import { playedNotes } from '../src/played-notes'
import { takeNotes, type PlayedKey } from '../src/record-take'
import { undoable } from './helpers'

beforeAll(loadLateOps)

const setting = { track: 'melody', voice: 1, grid: 16, from: 0 } as const
/** a key held from beat to beat of the song as played, early or late by `off` seconds */
const key = (doc: MusicDoc, pitch: number, from: number, to: number, off = 0): PlayedKey => {
  const at = (beat: number) => secondsAt(arrange(doc), beat) + off
  return { pitch, vel: 0.8, start: at(from), end: at(to) }
}
const record = (doc: MusicDoc, keys: PlayedKey[]) => {
  const { ops, skipped } = takeNotes(doc, keys, setting)
  const next = ops.length ? undoable(doc, ops) : doc
  const notes = playedNotes(next, next.sections[0]!, 'melody')
  return { skipped, next, notes: notes.map((n) => [n.pitch, n.start, n.ticks]) }
}

it('early and late keys land on the grid with their velocity', () => {
  const doc = newScore()
  const { next, notes } = record(doc, [
    key(doc, 60, 0, 1, -0.05),
    key(doc, 62, 1, 1.5, 0.05),
    key(doc, 64, 2, 2.02),
  ])
  expect(notes).toEqual([
    [60, 0, 48],
    [62, 48, 24],
    [64, 96, 12],
  ])
  expect(playedNotes(next, next.sections[0]!, 'melody')[0]!.vel).toBe(0.8)
})

it('a take follows a tempo change and a held key is tied over the bar line', () => {
  const doc = undoable(newScore(), [{ op: 'setBar', section: 'a', bar: 2, tempo: 47 }])
  const { next, notes } = record(doc, [key(doc, 60, 3, 5), key(doc, 64, 6, 7)])
  expect(notes).toEqual([
    [60, 144, 96],
    [64, 288, 48],
  ])
  expect(next.sections[0]!.bars[0]!.notes.melody!.at(-1)!.tie).toBeTruthy()
})

it('keys a few milliseconds apart are one chord even where the grid would part them', () => {
  const doc = newScore()
  const edge = 1 / 8
  const { notes } = record(doc, [key(doc, 60, edge, 1, -0.01), key(doc, 64, edge, 1, 0.01)])
  expect(notes.map(([, start]) => start)).toEqual([0, 0])
})

it('a key of the count-in is left out, one just before the first beat belongs to it', () => {
  const doc = newScore()
  const from = secondsAt(arrange(doc), 4)
  const { ops } = takeNotes(doc, [key(doc, 60, 3, 4), key(doc, 62, 3.95, 5)], { ...setting, from })
  expect(ops).toMatchObject([{ notes: [{ bar: 2, at: 0, pitch: 62, ticks: 48 }] }])
})

it('the last pass through a repeat wins, and only in the bars it plays', () => {
  const doc = undoable(newScore(), [
    { op: 'setBar', section: 'a', bar: 1, repeatStart: true },
    { op: 'setBar', section: 'a', bar: 2, repeatEnd: 2 },
  ])
  const { notes } = record(doc, [
    key(doc, 60, 0, 1),
    key(doc, 62, 4, 5),
    // held into the repeat: it ends with the written bar 2
    key(doc, 63, 7, 9),
    key(doc, 72, 8, 9),
  ])
  expect(notes).toEqual([
    [72, 0, 48],
    [62, 192, 48],
    [63, 336, 48],
  ])
})

it('a key at the start of a pickup shorter than the grid step stays in the pickup', () => {
  const doc = undoable(newScore(), [{ op: 'setBar', section: 'a', bar: 1, partial: 12 }])
  const { ops } = takeNotes(doc, [key(doc, 60, 0, 0.25)], { ...setting, grid: 8 })
  expect(ops).toMatchObject([{ notes: [{ bar: 1, at: 0, ticks: 24 }] }])
})

it('a take of more notes than one op holds is written whole', () => {
  const doc = undoable(
    newScore(),
    Array.from({ length: 64 }, () => ({ op: 'addBar', section: 'a' })),
  )
  const beats = Array.from({ length: 256 }, (_, i) => i)
  const chord = [60, 62, 64, 65, 67, 69, 71, 72]
  const { ops, skipped } = takeNotes(
    doc,
    beats.flatMap((b) => {
      const one = key(doc, 0, b, b + 0.9)
      return chord.map((pitch) => ({ ...one, pitch }))
    }),
    setting,
  )
  expect([ops.length, skipped]).toEqual([2, 0])
  const next = undoable(doc, ops)
  expect(playedNotes(next, next.sections[0]!, 'melody')).toHaveLength(2048)
})

it('a note a tuplet refuses is left out and counted, the others stay', () => {
  const doc = undoable(newScore(), [
    { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C4/8;3:2/8 D4/8 E4/8 r/4 r/2' },
  ])
  const { notes, skipped } = record(doc, [key(doc, 70, 0.5, 1), key(doc, 72, 2, 3)])
  expect(skipped).toBe(1)
  expect(notes.at(-1)).toEqual([72, 96, 48])
  expect(notes).toHaveLength(4)
})

it('a key a little before the start goes to the first beat of the take, not into the bar before', () => {
  const doc = undoable(newScore(), [{ op: 'setBar', section: 'a', bar: 1, partial: 12 }])
  const from = secondsAt(arrange(doc), 0.25)
  const early = { pitch: 60, vel: 0.8, start: from - 0.1, end: from + 0.5 }
  const { ops } = takeNotes(doc, [early], { ...setting, grid: 8, from })
  expect(ops).toMatchObject([{ notes: [{ bar: 2, at: 0, pitch: 60 }] }])
})
