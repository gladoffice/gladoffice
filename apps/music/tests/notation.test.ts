// SPDX-License-Identifier: Apache-2.0
// The staff as VexFlow draws it (docs/spec/music.md, Editor). jsdom has no canvas, so
// text metrics come from a stub; line positions do not depend on them.
import { beforeAll, describe, expect, it } from 'vitest'
import {
  newScore,
  parseKey,
  parseMusicFile,
  serializeText,
  type NoteEvent,
} from '@gladoffice/music-core'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { MARGIN } from '../src/layout'
import { layoutScore } from '../src/full-score'
import { drawSystem, staveNotes, systemSteps, type SystemSpec } from '../src/notation'
import { REST_INK } from '../src/notation-notes'
import { fromNote, overlaps } from '../src/staff-events'

beforeAll(() => {
  const metrics = (text: string) => ({
    width: 10 * Math.max(1, text.length),
    actualBoundingBoxAscent: 8,
    actualBoundingBoxDescent: 2,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: 10,
    fontBoundingBoxAscent: 10,
    fontBoundingBoxDescent: 3,
  })
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: metrics,
  })) as unknown as HTMLCanvasElement['getContext']
})

const doc = () => parseMusicFile(sample)
const key = parseKey('D major')!
const n = (
  pitch: number | null,
  base: 1 | 2 | 4 | 8 | 16,
  extra: Partial<NoteEvent> = {},
): NoteEvent => ({
  pitch,
  dur: { base },
  ...extra,
})

/** One 4/4 bar on one treble staff. */
function system(events: NoteEvent[]): SystemSpec {
  return {
    width: 400,
    key,
    timeSig: [4, 4],
    staves: [{ track: 'melody', clef: 'treble', tieIn: false }],
    bars: [
      {
        section: 'a',
        bar: 1,
        events: [events.map(fromNote)],
        x: 16,
        width: 360,
        clefAndKey: true,
        time: true,
        end: 'final',
      },
    ],
  }
}

function draw(spec: SystemSpec) {
  const target = document.body.appendChild(document.createElement('div'))
  const bars = drawSystem(target, spec)
  return { target, bars, svg: target.querySelector('svg')! }
}

describe('music layout', () => {
  it('auto-only scores show their accompaniment staves', () => {
    const score = newScore()
    score.tracks = score.tracks.filter((track) => track.kind === 'auto')
    const systems = layoutScore(parseMusicFile(serializeText(score)), 800)
    for (const system of systems) {
      expect(Number.isFinite(system.spec.width)).toBe(true)
      for (const bar of system.spec.bars) {
        expect(Number.isFinite(bar.x)).toBe(true)
        expect(Number.isFinite(bar.width)).toBe(true)
      }
    }
    expect(systems.length).toBeGreaterThan(0)
    expect(systems[0]!.spec.staves.every((st) => st.light)).toBe(true)
    expect(layoutScore(parseMusicFile(serializeText(score)), 800, false)).toEqual([])
  })

  it('lays every system out within the page and gives every notes track a staff', () => {
    for (const width of [1100, 900, 640, 400]) {
      const systems = layoutScore(doc(), width, false)
      for (const s of systems) {
        expect(s.spec.width).toBeLessThanOrEqual(width)
        const last = s.spec.bars.at(-1)!
        expect(last.x + last.width).toBeLessThanOrEqual(width - MARGIN + 0.5)
        expect(s.spec.staves.map((st) => st.track)).toEqual(['melody', 'low'])
      }
      // the first system carries the time signature and still fits
      expect(systems[0]!.spec.bars[0]!.time).toBe(true)
    }
  })
})

describe('music notation', () => {
  // near-systems.test.ts has what the editor does with the rests
  it('the drawing of a system can rest before and after the notes of every staff of a bar', () => {
    const { spec } = layoutScore(doc(), 1100)[0]!
    const steps = systemSteps(document.createElement('div'), spec)
    let rests = 0
    while (!steps.next().done) rests += 1
    expect(rests).toBeGreaterThan(2 * spec.bars.length * spec.staves.length)
  })

  it('keeps the sounding length of a centred 3/4 measure rest', () => {
    const [rest] = staveNotes(
      [fromNote({ pitch: null, dur: { base: 2, dots: 1 } })],
      'treble',
      key,
      144,
    )
    const [quarter] = staveNotes([fromNote({ pitch: 60, dur: { base: 4 } })], 'treble', key, 144)
    expect(rest!.getTicks().value()).toBe(3 * quarter!.getTicks().value())
  })

  it('draws stems on half notes', () => {
    const { svg } = draw(system([n(73, 2), n(69, 4), n(73, 4)]))
    const notes = svg.querySelectorAll('.vf-stavenote')
    expect(notes).toHaveLength(3)
    for (const note of notes) expect(note.querySelector('.vf-stem path')).not.toBeNull()
  })

  it('draws a bar of rest as a whole-measure rest hanging from the fourth line, centred', () => {
    const [rest] = staveNotes([n(null, 1)].map(fromNote), 'treble', key, 192)
    expect(rest!.getDuration()).toBe('w')
    expect(rest!.isRest()).toBe(true)
    // VexFlow counts lines from the bottom: line 4 is the fourth line from the bottom
    expect(rest!.getKeyProps()[0]!.line).toBe(4)
    expect(rest!.getXShift()).toBe(0)
    const [bass] = staveNotes([n(null, 1)].map(fromNote), 'bass', key, 192)
    expect(bass!.getKeyProps()[0]!.line).toBe(4)
    // a whole-bar rest in 3/4 is a whole rest too, and a half rest stays on the middle line
    const [threeFour] = staveNotes(
      [fromNote({ pitch: null, dur: { base: 2, dots: 1 } })],
      'treble',
      key,
      144,
    )
    expect(threeFour!.getDuration()).toBe('w')
    const [, half] = staveNotes([n(72, 2), n(null, 2)].map(fromNote), 'treble', key, 192)
    expect(half!.getKeyProps()[0]!.line).toBe(3)
    const { bars } = draw(system([n(null, 1)]))
    const box = bars[0]!.staves[0]!.events[0]!.box
    // centred in the bar, not at its start
    const centre = box.x + box.w / 2
    const notesX = bars[0]!.notesX
    expect(centre).toBeGreaterThan(notesX + 60)
  })

  it('moves a rest of one voice clear of the other voice notes, by whole staff spaces', () => {
    const ink: Record<number, [number, number]> = {
      1: REST_INK.w,
      4: REST_INK.q,
      8: REST_INK['8'],
    }
    const drawn = (events: NoteEvent[], timeSig: [number, number] = [4, 4]) => {
      const { bars } = draw({ ...system(events), timeSig })
      const staff = bars[0]!.staves[0]!
      return { staff, space: (staff.bottom - staff.top) / 4, mid: (staff.top + staff.bottom) / 2 }
    }
    const clear = (events: NoteEvent[], timeSig?: [number, number]) => {
      const { staff, space, mid } = drawn(events, timeSig)
      const rests = staff.events.filter((e) => e.rest)
      for (const rest of rests) {
        const own = events.find((e) => e.pitch === null && (e.voice ?? 1) === rest.voice)!
        const [below, above] = ink[own.dur.base]!
        const heads = staff.events
          .filter((e) => !e.rest && e.voice !== rest.voice)
          .filter((e) => e.start < rest.start + rest.ticks && rest.start < e.start + e.ticks)
          .flatMap((e) => e.heads)
        const y = rest.heads[0]!
        // screen y grows downwards: voice 1 rests sit above, voice 2 rests below
        if (rest.voice % 2) expect(y + below * space).toBeLessThan(Math.min(...heads) - space / 2)
        else expect(y - above * space).toBeGreaterThan(Math.max(...heads) + space / 2)
        const home = rest.ticks >= 192 ? mid - space : mid
        const spaces = Math.abs(y - home) / space
        expect(spaces).toBeCloseTo(Math.round(spaces), 5)
        expect(spaces).toBeGreaterThan(0.99)
      }
      return rests.length
    }
    // Sweet Dreams bar 24: the inner voice's eighth rests under B4 and A4
    expect(
      clear(
        [
          n(71, 4, { tie: true }),
          n(71, 8, { dur: { base: 8, dots: 1 } }),
          n(69, 16),
          n(69, 4),
          ...[64, 61, 62].flatMap((pitch) => [
            n(null, 8, { voice: 2 }),
            n(pitch, 8, { voice: 2, chord: [pitch + 3] }),
          ]),
        ],
        [3, 4],
      ),
    ).toBe(3)
    expect(clear([n(null, 4), n(84, 4), n(83, 2), n(81, 1, { voice: 2 })])).toBe(1)
    expect(clear([n(62, 4), n(60, 4), n(64, 2), n(null, 1, { voice: 2 })])).toBe(1)
    // a lower voice's quarter rest under C4 (a ledger line), D4 and F5
    for (const pitch of [60, 62, 77])
      expect(
        clear([
          n(pitch, 4),
          n(pitch, 4),
          n(pitch, 2),
          n(null, 4, { voice: 2 }),
          n(55, 4, { voice: 2 }),
          n(55, 2, { voice: 2 }),
        ]),
      ).toBe(1)
    const v3 = [n(null, 4, { voice: 3 }), n(69, 4, { voice: 3 }), n(69, 2, { voice: 3 })]
    // three voices: voice 3's rest clears voice 2's G4, voice 1's clears both, outermost
    expect(clear([n(null, 4), n(72, 4), n(72, 2), n(67, 1, { voice: 2 }), ...v3])).toBe(2)
    // voices 1 and 3 resting with no other voice sounding: voice 1's above voice 3's
    const { staff: s13, space } = drawn([n(null, 4), n(72, 4), n(72, 2), ...v3])
    const [r1, r3] = [1, 3].map((v) => s13.events.find((e) => e.rest && e.voice === v)!.heads[0]!)
    expect(r3! - r1!).toBeGreaterThanOrEqual((REST_INK.q[0] + REST_INK.q[1]) * space)
    const { staff, mid } = drawn([n(72, 4), n(null, 4), n(72, 2)])
    expect(staff.events[1]!.heads[0]).toBeCloseTo(mid, 5)
  })

  it('draws both rests of two voices stemmed one way that rest together', () => {
    const v3 = [n(null, 4, { voice: 3 }), n(69, 4, { voice: 3 }), n(69, 2, { voice: 3 })]
    const { svg } = draw(system([n(null, 4), n(72, 4), n(72, 2), ...v3]))
    const rests = (v: number) =>
      [...svg.querySelectorAll(`[data-voice="${v}"] .vf-stavenote`)].filter((note) =>
        note.querySelector('.vf-notehead text')?.textContent?.match(/[-]/),
      )
    expect(rests(1)).toHaveLength(1)
    expect(rests(3)).toHaveLength(1)
  })

  it('a rest after a quintuplet does not meet the note that ended on its beat', () => {
    // five sixteenths in four from tick 48 end at 95.99999999999999 in the voice's timing
    let start = 48
    for (let i = 0; i < 5; i++) start += (12 * 4) / 5
    const rest = { start, ticks: 48 }
    expect(rest.start).not.toBe(96)
    expect(overlaps(rest, { start: 0, ticks: 96 })).toBe(false)
    expect(overlaps(rest, { start: 0, ticks: 97 })).toBe(true)
  })

  it('anchors a tie at the noteheads it joins, on the side away from the stems', () => {
    const { svg } = draw(system([n(73, 4), n(74, 8), n(76, 2, { tie: true }), n(76, 8)]))
    const heads = [...svg.querySelectorAll('.vf-notehead text')].map((t) => ({
      x: Number(t.getAttribute('x')),
      y: Number(t.getAttribute('y')),
    }))
    const tie = svg.querySelector('.vf-stavetie path')!.getAttribute('d')!
    const [startX, startY] = /M([\d.]+)[ ,]([\d.]+)/.exec(tie)!.slice(1).map(Number)
    const [endX, endY] = /Q[\d.]+[ ,][\d.]+[ ,]([\d.]+)[ ,]([\d.]+)/.exec(tie)!.slice(1).map(Number)
    const [from, to] = [heads[2]!, heads[3]!]
    expect(startX!).toBeGreaterThan(from.x)
    expect(startX!).toBeLessThan(to.x)
    expect(endX!).toBeLessThanOrEqual(to.x + 1)
    expect(endX!).toBeGreaterThan(from.x)
    // E5 has its stem down, so the tie sits just above the noteheads, not far over the staff
    expect(from.y - startY!).toBeGreaterThan(0)
    expect(from.y - startY!).toBeLessThanOrEqual(10)
    expect(to.y - endY!).toBeLessThanOrEqual(10)
  })

  it('draws one staff per notes track, the beats lined up', () => {
    const systems = layoutScore(doc(), 1100, false)
    const { svg, bars } = draw(systems[0]!.spec)
    expect(svg.querySelectorAll('[data-track="melody"]').length).toBe(bars.length)
    expect(svg.querySelectorAll('[data-track="low"]').length).toBe(bars.length)
    for (const bar of bars) {
      expect(bar.staves.map((s) => s.track)).toEqual(['melody', 'low'])
      expect(bar.staves[1]!.top).toBeGreaterThan(bar.staves[0]!.bottom)
    }
    // each staff's top line where the layout's spacing put it (Zoom and system spacing)
    bars[0]!.staves.forEach((staff, k) =>
      expect(staff.top).toBe(systems[0]!.spec.staffTops![k]! + 40),
    )
  })
})

describe('music playback cursor', () => {
  it('at beat 1 of every bar the cursor is at the bar first note', async () => {
    const { cursorX } = await import('../src/layout')
    for (const systems of [layoutScore(doc(), 1100, false), layoutScore(doc(), 1100)]) {
      let checked = 0
      for (const system of systems) {
        const { bars } = draw(system.spec)
        for (const bar of bars) {
          const notes = bar.staves.flatMap((s) => s.events.filter((e) => !e.rest))
          // the first note of the bar on any staff, else (an empty bar) where notes start
          const first = notes.filter((e) => e.start === 0).map((e) => e.x)
          const expected = first.length ? Math.min(...first) : bar.notesX
          expect(Math.abs(cursorX(bar, 0, 192) - expected)).toBeLessThanOrEqual(2)
          // and it moves forward through the bar, never back
          let previous = -Infinity
          for (let tick = 0; tick < 192; tick += 12) {
            const x = cursorX(bar, tick, 192)
            expect(x).toBeGreaterThanOrEqual(previous)
            previous = x
          }
          expect(cursorX(bar, 96, 192)).toBeLessThan(bar.x + bar.width)
          checked++
        }
      }
      expect(checked).toBe(27)
    }
  })
})
