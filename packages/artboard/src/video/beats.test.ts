// SPDX-License-Identifier: Apache-2.0
// The beat grid (docs/spec/video.md, 3, Beat grid).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, AudioClip } from '../types'
import { createDocument, createPage } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import {
  beatGrid,
  beatTargets,
  beatTimes,
  beatsToMs,
  msToBeats,
  nearestBeat,
  rulerMarks,
  tempoOf,
} from './beats'
import { addClip, clipFromPiece, updateClip } from './clips'
import { snapBar } from './retime'
import { piecesWithoutTempo } from './piece-tempo'
import { renderTemplateMusic } from './template-music'

const WAV = 'data:audio/wav;base64,UklGRg=='

const clip = (over: Partial<AudioClip>): AudioClip => ({
  id: 'm',
  track: 'music',
  src: WAV,
  name: 'Music',
  start: 0,
  duration: 20_000,
  ...over,
})

function video(audio: AudioClip[]): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'video'
  doc.pages = [createPage()]
  doc.audio = audio
  return doc
}

describe('beat grid', () => {
  it('a library piece added as music keeps its tempo and bar length', () => {
    const tempo = tempoOf({ bpm: 122, meter: '3/4' })
    expect(tempo).toEqual({ bpm: 122, beatsPerBar: 3 })
    const made = clipFromPiece(video([]), {
      src: WAV,
      name: 'Copper',
      piece: 'house-03',
      seconds: 10,
      volume: 1,
      loop: false,
      at: 0,
      ...tempo,
    })
    expect(made.ok && made.clip).toMatchObject({ piece: 'house-03', bpm: 122, beatsPerBar: 3 })
    // the clip helpers carry it, and a file keeps it
    const doc = addClip(video([]), made.ok ? made.clip : clip({}))
    const moved = updateClip(doc, doc.audio![0]!.id, { start: 500 })
    expect(moved.audio![0]).toMatchObject({ bpm: 122, beatsPerBar: 3, start: 500 })
    const back = parseGladOfficeFile(serializeDoc(moved))
    expect(back.audio![0]).toMatchObject({ bpm: 122, beatsPerBar: 3 })
  })

  it("a template's music takes its piece's tempo when rendered", async () => {
    const { clips } = await renderTemplateMusic(
      [
        clip({ id: 'a', src: '', piece: 'house-03' }),
        clip({ id: 'b', src: '', piece: 'x', bpm: 90 }),
      ],
      async () => ({ src: WAV, name: 'p', bpm: 122, beatsPerBar: 4 }),
    )
    expect(clips.map((c) => [c.id, c.bpm, c.beatsPerBar])).toEqual([
      ['a', 122, 4],
      // the template's own tempo wins
      ['b', 90, 4],
    ])
  })

  it('a malformed tempo is dropped and the clip kept', () => {
    const doc = video([
      clip({ id: 'a', bpm: 500, beatsPerBar: 4 }),
      clip({ id: 'b', bpm: 90, beatsPerBar: 2.5 }),
    ])
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.audio!.map((c) => [c.id, c.bpm, c.beatsPerBar])).toEqual([
      ['a', undefined, 4],
      ['b', 90, undefined],
    ])
    expect(tempoOf({ bpm: 10, meter: '4/4' })).toBeNull()
    expect(tempoOf({ bpm: 100, meter: 'free' })).toEqual({ bpm: 100 })
  })

  it('the grid starts where the music source starts', () => {
    const grid = beatGrid(
      video([
        clip({ id: 'late', start: 9000, bpm: 90 }),
        clip({ id: 'sfx', track: 'sfx', start: 0, bpm: 200 }),
        clip({ id: 'first', start: 3000, offset: 1000, bpm: 120 }),
        clip({ id: 'untimed', start: 0 }),
      ]),
    )!
    expect(grid).toEqual({ bpm: 120, beatsPerBar: 4, origin: 2000, beat: 500 })
    expect(beatsToMs(grid, 0)).toBe(2000)
    expect(beatsToMs(grid, -2)).toBe(1000)
  })

  it('a clip played faster has its beats closer together', () => {
    const grid = beatGrid(video([clip({ start: 3000, offset: 1000, bpm: 100, rate: 1.25 })]))!
    expect(grid).toEqual({ bpm: 125, beatsPerBar: 4, origin: 2200, beat: 480 })
  })

  it('a piece trimmed at its start keeps its beats', () => {
    // the picker rendered the piece from 1.25 s in: its beat at 1500 ms (120 bpm, beat 3)
    // plays 250 ms after the clip's start
    const made = clipFromPiece(video([]), {
      src: WAV,
      name: 'Copper',
      piece: 'house-03',
      seconds: 10,
      volume: 1,
      loop: false,
      at: 4000,
      pieceStart: 1250,
      bpm: 120,
    })
    expect(made.ok && made.clip.pieceStart).toBe(1250)
    const doc = addClip(video([]), made.ok ? made.clip : clip({}))
    const grid = beatGrid(doc)!
    expect(grid.origin).toBe(4000 - 1250)
    expect(nearestBeat(grid, 4200)).toBe(4250)
    // the timeline's own start trim (offset) adds to it: beat b at start + (b − offset − pieceStart)
    const trimmed = updateClip(doc, doc.audio![0]!.id, { start: 4300, offset: 300 })
    expect(beatGrid(trimmed)!.origin).toBe(4300 - 300 - 1250)
    expect(beatTimes(beatGrid(trimmed)!, 4000, 5000).map((m) => m.ms)).toEqual([4250, 4750])
    // the file keeps it; an invalid one is dropped, the clip kept
    expect(parseGladOfficeFile(serializeDoc(trimmed)).audio![0]!.pieceStart).toBe(1250)
    const bad = video([clip({ id: 'x', bpm: 120, pieceStart: -5 })])
    const back = parseGladOfficeFile(serializeDoc(bad)).audio![0]!
    expect(back.id).toBe('x')
    expect(back.pieceStart).toBeUndefined()
  })

  it('an uploaded clip gives no grid', () => {
    expect(beatGrid(video([clip({})]))).toBeNull()
    expect(beatGrid(video([]))).toBeNull()
  })

  it('a piece without a tempo takes the looked-up one', () => {
    const doc = video([clip({ piece: 'house-03', start: 100 })])
    expect(piecesWithoutTempo(doc)).toEqual(['house-03'])
    expect(beatGrid(doc)).toBeNull()
    const grid = beatGrid(doc, (id) => (id === 'house-03' ? { bpm: 60, beatsPerBar: 3 } : null))
    expect(grid).toEqual({ bpm: 60, beatsPerBar: 3, origin: 100, beat: 1000 })
    expect(piecesWithoutTempo(video([clip({ piece: 'x', bpm: 100 })]))).toEqual([])
  })

  it('beatsToMs and msToBeats invert each other', () => {
    const grid = beatGrid(video([clip({ start: 750, bpm: 122, beatsPerBar: 4 })]))!
    for (const beats of [0, 1, 7.5, 33, -3])
      expect(msToBeats(grid, beatsToMs(grid, beats))).toBeCloseTo(beats, 9)
    for (const ms of [0, 1234, 60_000])
      expect(beatsToMs(grid, msToBeats(grid, ms))).toBeCloseTo(ms, 9)
  })

  it('beat times mark the bars and are whole ms', () => {
    const grid = beatGrid(video([clip({ start: 1000, bpm: 120, beatsPerBar: 3 })]))!
    expect(beatTimes(grid, 0, 3000)).toEqual([
      { ms: 0, beat: -2, bar: false },
      { ms: 500, beat: -1, bar: false },
      { ms: 1000, beat: 0, bar: true },
      { ms: 1500, beat: 1, bar: false },
      { ms: 2000, beat: 2, bar: false },
      { ms: 2500, beat: 3, bar: true },
      { ms: 3000, beat: 4, bar: false },
    ])
    const odd = beatGrid(video([clip({ bpm: 122 })]))!
    expect(beatTimes(odd, 0, 2000).map((m) => m.ms)).toEqual([0, 492, 984, 1475, 1967])
    expect(nearestBeat(odd, 1300)).toBe(1475)
    expect(nearestBeat(odd, 1100)).toBe(984)
  })

  it('a bar snaps to the nearest beat when the grid and snapping are on', () => {
    const doc = video([clip({ bpm: 120 })])
    doc.pages.push(createPage())
    const grid = beatGrid(doc)!
    // the second scene starts at 5000 ms: its beats on its own clock
    const targets = beatTargets(grid, 0, 5000, 5000)
    expect(targets.slice(0, 3)).toEqual([0, 500, 1000])
    const skew = beatGrid(video([clip({ bpm: 120, start: 130 })]))!
    const onScene = beatTargets(skew, 0, 5000, 5000)
    expect(onScene.slice(0, 2)).toEqual([130, 630])
    // a 400 ms bar dragged to 1590 ms: its start lands on the beat at 1630
    expect(snapBar(1590, 400, { targets: onScene, tolerance: 60 })).toBe(1630)
    // snapping off: the beats are ignored
    expect(snapBar(1590, 400, { targets: onScene, tolerance: 60, on: false })).toBe(1590)
  })

  it('marks closer than 6 px are left out', () => {
    const grid = beatGrid(video([clip({ bpm: 120, beatsPerBar: 4 })]))!
    // a beat every 500 ms: 20 px a second gives 10 px a beat, every mark stays
    expect(rulerMarks(grid, 0, 2000, 20)).toHaveLength(5)
    // 10 px a second: 5 px a beat, the beats go and the bars (20 px) stay
    const bars = rulerMarks(grid, 0, 4000, 10)
    expect(bars.map((m) => m.ms)).toEqual([0, 2000, 4000])
    expect(bars.every((m) => m.bar)).toBe(true)
    // 2 px a second: 4 px a bar, nothing is left
    expect(rulerMarks(grid, 0, 60_000, 2)).toEqual([])
  })
})
