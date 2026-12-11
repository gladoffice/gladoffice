// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest'
import {
  arrange,
  newScore,
  parseKey,
  parseMusicFile,
  rests,
  serialize,
  type Bar,
  type NoteEvent,
} from '@gladoffice/music-core'
import { fullScore, layoutScore } from '../src/full-score'
import { cursorX } from '../src/layout'
import { barsAt, loopRange, playbackAt } from '../src/loop'
import { drawSystem, staveNotes } from '../src/notation'
import { fromNote } from '../src/staff-events'
import { scoreText } from '../src/agent/surface'

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: (text: string) => ({
      width: 8 * text.length,
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 8 * text.length,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    }),
  })) as unknown as HTMLCanvasElement['getContext']
})
const n = (
  pitch: number | null,
  base: NoteEvent['dur']['base'] = 4,
  extra: Partial<NoteEvent> = {},
): NoteEvent => ({ pitch, dur: { base }, ...extra })
const bar = (events: NoteEvent[], extra: Partial<Bar> = {}): Bar => ({
  notes: { melody: events },
  ...extra,
})
function score(bars: Bar[]) {
  const doc = newScore()
  doc.global.bpm = 120
  doc.sections = [{ id: 'a', name: 'A', bars }]
  return doc
}
function render(doc: ReturnType<typeof score>, full = false, width = 2000) {
  const systems = layoutScore(doc, width, full)
  const results = systems.map((s) => {
    const target = document.createElement('div')
    document.body.append(target)
    return { target, bars: drawSystem(target, s.spec) }
  })
  return { systems, results, target: results[0]!.target, bars: results.flatMap((s) => s.bars) }
}
const both = (doc: ReturnType<typeof score>, check: (r: ReturnType<typeof render>) => void) => {
  check(render(doc))
  check(render(doc, true))
}
const melody = (target: Element) => target.querySelector('[data-track="melody"]')!

describe('schema 2 notation', () => {
  it('music notation draws short notes, rests and double dots', () => {
    const events = [
      n(60, 32),
      n(null, 32),
      n(62, 64),
      n(null, 64),
      n(64, 16, { dur: { base: 16, dots: 2 } }),
    ]
    const notes = staveNotes(events.map(fromNote), 'treble', parseKey('C major')!, 192)
    expect(notes.map((n) => n.getDuration())).toEqual(['32', '32', '64', '64', '16'])
    expect(notes[4]!.getModifiers().filter((m) => m.getCategory() === 'Dot')).toHaveLength(2)
    both(score([bar([...events, ...rests(153)])]), ({ target }) =>
      expect(melody(target).querySelectorAll('.vf-stavenote').length).toBeGreaterThanOrEqual(5),
    )
  })
  it('music notation draws a bracketed triplet numbered 3', () => {
    both(
      score([
        bar([n(60, 8, { tuplet: { n: 3, m: 2, unit: 8 } }), n(62, 8), n(64, 8), ...rests(144)]),
      ]),
      ({ target, bars }) => {
        const tuplet = melody(target).querySelector('.vf-tuplet')!
        expect(tuplet).not.toBeNull()
        expect(tuplet.textContent).toContain('\ue883')
        expect(tuplet.querySelectorAll('rect').length).toBeGreaterThanOrEqual(4)
        expect(bars[0]!.staves[0]!.events.slice(0, 4).map((e) => e.start)).toEqual([0, 16, 32, 48])
      },
    )
  })
  it('music notation draws grace groups before the main note', () => {
    both(
      score([
        bar([n(62, 8, { grace: 'acciaccatura' }), n(64, 8, { grace: 'appoggiatura' }), n(60, 1)]),
      ]),
      ({ target, bars }) => {
        const grace = melody(target).querySelectorAll('.vf-stavenote .vf-stavenote')
        expect(grace).toHaveLength(2)
        const events = bars[0]!.staves[0]!.events
        expect(events.map((e) => e.ticks)).toEqual([0, 0, 192])
        expect(events[0]!.x).toBeLessThan(events[1]!.x)
        expect(events[1]!.x).toBeLessThan(events[2]!.x)
        expect(cursorX(bars[0]!, 0, 192)).toBeCloseTo(events[2]!.x, 0)
        const plain = score([
          bar([n(62, 8, { grace: 'appoggiatura' }), n(64, 8, { grace: 'appoggiatura' }), n(60, 1)]),
        ])
        expect(melody(target).querySelectorAll('path').length).toBeGreaterThan(
          melody(render(plain).target).querySelectorAll('path').length,
        )
      },
    )
  })
  it('music notation leaves a dangling grace to the check warning', () => {
    both(score([bar([n(62, 8, { grace: 'acciaccatura' })])]), ({ bars }) => {
      expect(bars[0]!.staves[0]!.events).toEqual([])
    })
  })
  it('music notation draws a chord on one stem with per-key accidentals', () => {
    const event = n(61, 1, { chord: [65, 68] })
    const notes = staveNotes([fromNote(event)], 'treble', parseKey('C major')!, 192)
    expect(notes).toHaveLength(1)
    expect(notes[0]!.getKeys()).toHaveLength(3)
    both(score([bar([event])]), ({ target }) => {
      expect(melody(target).querySelectorAll('.vf-stavenote')).toHaveLength(1)
      expect(melody(target).querySelectorAll('.vf-notehead')).toHaveLength(3)
      expect(
        [...melody(target).querySelectorAll('text')].filter((t) =>
          /[\ue260-\ue264]/.test(t.textContent ?? ''),
        ),
      ).toHaveLength(2)
    })
  })
  it('music notation aligns voices with opposite stems across staves', () => {
    const doc = score([
      bar([
        n(72, 2),
        n(74, 2),
        n(48, 4, { voice: 2 }),
        n(50, 4, { voice: 2 }),
        n(52, 2, { voice: 2 }),
        n(79, 2, { voice: 3 }),
        n(81, 2, { voice: 3 }),
        n(43, 2, { voice: 4 }),
        n(45, 2, { voice: 4 }),
      ]),
    ])
    doc.tracks.push({ ...doc.tracks[0]!, id: 'other', name: 'Other' })
    doc.sections[0]!.bars[0]!.notes.other = [n(67, 2), n(69, 2)]
    both(doc, ({ target, bars }) => {
      const events = bars[0]!.staves[0]!.events
      const up = events.filter((e) => e.voice === 1),
        down = events.filter((e) => e.voice === 2)
      expect(up).toHaveLength(2)
      expect(down).toHaveLength(3)
      expect(up[1]!.x).toBeCloseTo(down[2]!.x, 5)
      const other = bars[0]!.staves.find((s) => s.track === 'other')!
      expect(other.events[1]!.x).toBeCloseTo(up[1]!.x, 5)
      for (const voice of [1, 2, 3, 4]) {
        const path = melody(target)
          .querySelector(`[data-voice="${voice}"] .vf-stem path`)!
          .getAttribute('d')!
        const coords = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
        expect(Math.sign(coords[3]! - coords[1]!)).toBe(voice % 2 ? -1 : 1)
      }
    })
  })
  it('music notation draws key and time changes and sizes bars by length', () => {
    both(
      score([
        bar([n(66, 1)], { key: 'D major' }),
        bar([n(65, 2, { dur: { base: 2, dots: 1 } })], {
          key: 'F major',
          timeSig: [3, 4],
          tempo: 96,
        }),
        bar([n(65, 2, { dur: { base: 2, dots: 1 } })]),
      ]),
      ({ target, systems, bars }) => {
        const specs = systems[0]!.spec.bars
        expect(specs[1]!.time).toBe(true)
        expect(specs[2]!.time).toBe(false)
        expect(specs[2]!.width).toBeLessThan(specs[0]!.width)
        expect(bars[1]!.staves[0]!.events[0]!.ticks).toBe(144)
        expect(target.querySelectorAll('.vf-keysignature').length).toBeGreaterThan(1)
        expect(target.querySelectorAll('.vf-timesignature').length).toBeGreaterThan(1)
        expect(target.textContent).toContain('96')
        expect(target.querySelectorAll('.vf-keysignature text').length).toBeGreaterThanOrEqual(5)
      },
    )
  })
  it('music notation draws a narrower pickup without a new time signature', () => {
    both(score([bar([n(60)], { partial: 48 }), bar([n(62, 1)])]), ({ systems, bars }) => {
      const specs = systems[0]!.spec.bars
      expect(specs[0]!.width).toBeLessThan(specs[1]!.width)
      expect(specs[0]!.time).toBe(false)
      expect(bars[0]!.staves[0]!.events[0]!.ticks).toBe(48)
    })
  })
  it('music notation draws voltas and repeat barlines', () => {
    const doc = score([
      bar([n(60, 1)], { repeatStart: true, segno: true }),
      bar([n(62, 1)], { repeatEnd: 2, ending: [1], jump: 'ds', fine: true }),
      bar([n(64, 1)], { ending: [2], coda: true, toCoda: true }),
    ])
    // with or without the accompaniment, the form is written once with its signs
    for (const full of [false, true]) {
      const written = render(doc, full)
      for (const text of ['1.', '2.', 'D.S.', 'Fine', 'To Coda'])
        expect(written.target.textContent).toContain(text)
      expect(
        [...written.target.querySelectorAll('.vf-stavebarline path')].filter((p) =>
          p.getAttribute('d')?.includes('A'),
        ).length,
      ).toBeGreaterThanOrEqual(4)
      expect(written.bars.length).toBe(3)
    }
    expect(arrange(doc).bars.length).toBeGreaterThan(3)
  })
  it('music notation draws dynamics, hairpins, articulations and pedal marks', () => {
    both(
      score([
        bar([
          n(60, 4, {
            dyn: 'p',
            hairpin: 'cresc',
            pedal: 'down',
            art: ['staccato', 'accent', 'tenuto', 'fermata'],
          }),
          n(62, 4, { pedal: 'change' }),
          n(60, 2),
          n(48, 2, { voice: 2 }),
          n(64, 2, { voice: 2, dyn: 'f', hairpin: 'end', pedal: 'up' }),
        ]),
      ]),
      ({ target }) => {
        expect(melody(target).textContent).toContain('p')
        expect(melody(target).textContent).toContain('f')
        expect(target.querySelector('.vf-music-hairpin path')).not.toBeNull()
        for (const glyph of ['\ue4a0', '\ue4a2', '\ue4a4', '\ue4c0'])
          expect(melody(target).textContent).toContain(glyph)
        expect(target.textContent).toContain('Ped.')
        expect(target.textContent).toContain('*')
        const height = Number(target.querySelector('svg')!.getAttribute('height'))
        for (const text of target.querySelectorAll('.vf-music-pedal text'))
          expect(Number(text.getAttribute('y'))).toBeLessThan(height)
      },
    )
  })
  it('music notation continues hairpins and tempo ramps across systems', () => {
    const doc = score([
      bar([n(60, 1, { hairpin: 'dim' })], { ramp: { bpm: 60, bars: 3 } }),
      bar([n(62, 1)]),
      bar([n(64, 1, { dyn: 'p' })]),
    ])
    for (const full of [false, true]) {
      const { results } = render(doc, full, 230)
      expect(results).toHaveLength(3)
      for (const { target } of results) {
        expect(target.querySelector('.vf-music-hairpin path')).not.toBeNull()
        expect(
          target.querySelector('.vf-music-ramp path')?.getAttribute('stroke-dasharray'),
        ).toBeTruthy()
      }
      expect(results[0]!.target.textContent).toContain('rit.')
    }
  })
  it('music score draws a mid-bar ramp from its tick', () => {
    const textX = (at?: number) => {
      const doc = score([
        bar([n(60), n(62), n(64), n(65)], { ramp: { bpm: 60, bars: 1, ...(at ? { at } : {}) } }),
        bar([n(60, 1)]),
      ])
      const text = [...render(doc).target.querySelectorAll('.vf-music-ramp text')]
      expect(text.map((t) => t.textContent)).toEqual(['rit.'])
      return Number(text[0]!.getAttribute('x'))
    }
    expect(textX(96)).toBeGreaterThan(textX() + 50)
  })
  it('music score keeps schema 2 notation in a repeated bar written once', () => {
    const doc = score([
      bar(
        [
          n(62, 8, { grace: 'acciaccatura' }),
          n(60, 8, { chord: [64, 67], tuplet: { n: 3, m: 2, unit: 8 }, dyn: 'mf' }),
          n(62, 8),
          n(64, 8),
          ...rests(144),
        ],
        { repeatStart: true, repeatEnd: 2 },
      ),
    ])
    const reopened = parseMusicFile(serialize(doc))
    const { target, bars } = render(reopened, true)
    expect(bars).toHaveLength(1)
    expect(target.querySelectorAll('[data-track="melody"] .vf-tuplet')).toHaveLength(1)
    expect(
      target.querySelectorAll('[data-track="melody"] .vf-stavenote .vf-stavenote'),
    ).toHaveLength(1)
    expect(fullScore(reopened).staves[0]!.bars[1]![1]).toMatchObject({
      pitches: [60, 64, 67],
      tuplet: { n: 3 },
      dyn: 'mf',
    })
  })
  it('music cursor and loop follow a tempo change and a 3/4 bar', () => {
    const doc = score([
      bar([n(60, 1)]),
      bar([n(62, 2, { dur: { base: 2, dots: 1 } })], { tempo: 60, timeSig: [3, 4] }),
      bar([n(64, 2, { dur: { base: 2, dots: 1 } })]),
    ])
    const arr = arrange(doc)
    expect(playbackAt(arr, 2)).toMatchObject({ index: 1, tick: 0 })
    expect(playbackAt(arr, 3.5)).toMatchObject({ index: 1, tick: 72 })
    expect(playbackAt(arr, 5)).toMatchObject({ index: 2, tick: 0 })
    for (const full of [false, true]) {
      const { bars } = render(doc, full),
        at = playbackAt(arr, 3.5)!
      expect(cursorX(bars[at.index]!, at.tick, 144)).toBeGreaterThan(
        bars[1]!.staves[0]!.events[0]!.x,
      )
      const loop = loopRange(doc, { from: 1, to: 1 })
      expect(loop).toEqual({ start: 2, end: 5 })
      expect(barsAt(doc, loop)).toEqual({ from: 1, to: 1 })
    }
  })
  it('music surface reads schema 2 notes, voices and bar changes', () => {
    const doc = score([
      bar(
        [
          n(74, 8, { grace: 'acciaccatura' }),
          n(60, 8, { tuplet: { n: 3, m: 2, unit: 8 }, dyn: 'p', hairpin: 'cresc' }),
          n(62, 8),
          n(64, 8),
          n(60, 2, { chord: [64, 67], dur: { base: 2, dots: 1 }, art: ['tenuto'], pedal: 'down' }),
          n(48, 4, { voice: 2, dur: { base: 4, dots: 2 } }),
        ],
        { key: 'F major', timeSig: [3, 4], tempo: 96, ending: [1] },
      ),
    ])
    const text = scoreText(doc)
    for (const value of [
      'D5/8;acciaccatura',
      'C4/8;3:2/8;p;hairpin=cresc',
      'C4+E4+G4/2.;tenuto;pedal=down',
      'v2: C3/4..',
      'bar 1 | key={F major} timeSig=3/4 tempo=96 ending=1',
    ])
      expect(text).toContain(value)
  })
})
