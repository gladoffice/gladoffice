// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest'
import {
  arrange,
  importMusicXml,
  newScore,
  parseKey,
  parseMusicFile,
  rests,
  serialize,
  type Bar,
  type NoteEvent,
} from '@gladoffice/music-core'
import { fullScore, layoutScore } from '../src/full-score'
import { cursorX, sectionNotation } from '../src/layout'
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
  it('lyrics stand below a triplet bracket under the staff', () => {
    const sing = (text: string) => ({ lyric: [{ text, version: 'en' }] })
    const doc = score([
      bar([
        n(74, 8, { tuplet: { n: 3, m: 2, unit: 8 }, ...sing('one') }),
        n(76, 8, sing('two')),
        n(77, 8, sing('three')),
        ...rests(144),
      ]),
    ])
    doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }
    both(doc, ({ target }) => {
      const bracket = Math.max(
        ...[...melody(target).querySelectorAll('.vf-tuplet rect')].map(
          (r) => Number(r.getAttribute('y')) + Math.abs(Number(r.getAttribute('height'))),
        ),
      )
      const words = [...target.querySelectorAll('.vf-music-lyrics text')]
      expect(words).toHaveLength(3)
      // the baseline is a capital's height or more below the bracket
      for (const word of words) expect(Number(word.getAttribute('y'))).toBeGreaterThan(bracket + 8)
    })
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
  it('music notation draws a narrower pickup that carries the opening time signature', () => {
    const doc = score([bar([n(62, 1)]), bar([n(60)], { partial: 48 }), bar([n(62, 1)])])
    both(score([bar([n(60)], { partial: 48 }), bar([n(62, 1)])]), ({ systems, bars }) => {
      const specs = systems[0]!.spec.bars
      expect(specs[0]!.width).toBeLessThan(specs[1]!.width)
      expect(specs[0]!.time).toBe(true)
      expect(specs[1]!.time).toBe(false)
      expect(bars[0]!.staves[0]!.events[0]!.ticks).toBe(48)
    })
    // a pickup later in the piece introduces none
    both(doc, ({ systems }) => {
      expect(systems[0]!.spec.bars.map((b) => b.time)).toEqual([true, false, false])
    })
  })
  it('music notation prints only the tempo changes a player needs', () => {
    const doc = score([
      // rubato: a tempo for every beat or two, none holding a bar
      bar([n(60, 1)], { tempo: 100, tempoAt: [{ at: 96, bpm: 90 }] }),
      bar([n(60, 1)], { tempo: 104, tempoAt: [{ at: 144, bpm: 80 }] }),
      // a lasting change, then a small one that a player would not read
      bar([n(60, 1)], { tempo: 60 }),
      bar([n(60, 1)], { tempo: 62 }),
      bar([n(60, 1)]),
    ])
    doc.global.bpm = 100
    both(doc, ({ systems }) => {
      const specs = systems[0]!.spec.bars
      expect(specs.map((b) => b.marks?.tempo)).toEqual([
        undefined,
        undefined,
        60,
        undefined,
        undefined,
      ])
      expect(specs.flatMap((b) => b.marks?.tempoAt ?? [])).toEqual([])
    })
  })
  it('music notation opens with the tempo the piece starts at', () => {
    const doc = score([
      bar([n(60, 1)], { tempo: 114 }),
      bar([n(60, 1)], { tempo: 120 }),
      bar([n(60, 1)], { tempo: 100 }),
    ])
    const tempos = (tempo: boolean) =>
      sectionNotation(doc, doc.sections[0]!, tempo).map((b) => b.marks.tempo)
    expect(tempos(true)).toEqual([114, undefined, 100])
    expect(tempos(false)).toEqual([undefined, undefined, 100])
  })
  it('music notation shows a change after a ramp that a written tempo cut short', () => {
    const doc = score([
      bar([n(60, 1)], { ramp: { bpm: 60, bars: 4 } }),
      bar([n(60, 1)]),
      bar([n(60, 1)], { tempo: 90 }),
      bar([n(60, 1)]),
      bar([n(60, 1)], { tempo: 60 }),
      bar([n(60, 1)], { ramp: { bpm: 40, bars: 2 } }),
      bar([n(60, 1)]),
      bar([n(60, 1)], { tempo: 40 }),
      bar([n(60, 1)], { tempo: 60 }),
    ])
    expect(sectionNotation(doc, doc.sections[0]!).map((b) => b.marks.tempo)).toEqual([
      undefined,
      undefined,
      90,
      undefined,
      60,
      undefined,
      undefined,
      undefined,
      60,
    ])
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
        // two voices: staccato (a dot), accent and tenuto at the stem's end, above; the fermata too
        for (const glyph of ['\ue4a0', '\ue1e7', '\ue4a4', '\ue4c0'])
          expect(melody(target).textContent).toContain(glyph)
        expect(target.textContent).toContain('Ped.')
        expect(target.textContent).toContain('*')
        const height = Number(target.querySelector('svg')!.getAttribute('height'))
        for (const text of target.querySelectorAll('.vf-music-pedal text'))
          expect(Number(text.getAttribute('y'))).toBeLessThan(height)
      },
    )
  })
  it('music notation draws imported staccato dots by the notehead, away from the stem, in a space', async () => {
    const note = (step: string, octave: number) =>
      `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration>` +
      `<type>quarter</type><notations><articulations><staccato/></articulations></notations></note>`
    const xml =
      '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1">' +
      '<part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1">' +
      '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>' +
      `<clef><sign>G</sign><line>2</line></clef></attributes>${note('G', 4)}${note('C', 5)}` +
      `${note('A', 4)}${note('B', 4)}</measure></part></score-partwise>`
    const { doc } = await importMusicXml(xml)
    expect(doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!.map((e) => e.art)).toEqual(
      Array(4).fill(['staccato']),
    )
    const { target, bars } = render(doc)
    const staff = bars[0]!.staves[0]!
    const space = (staff.bottom - staff.top) / 4
    const dots = [...target.querySelectorAll('text')]
      .filter((t) => t.textContent === '')
      .map((t) => Number(t.getAttribute('y')))
    expect(dots).toHaveLength(4)
    staff.events.forEach((e, i) => {
      const head = e.heads[0]!
      const up = e.stem!.top < head
      const dot = dots[i]!
      expect(up ? dot > head : dot < head).toBe(true)
      // C5, A4 and B4: in the staff, in the first space the head leaves free (a space from a
      // head in a space, a space and a half from one on a line); G4's is under the staff.
      // The stubbed text metrics put a glyph's baseline 3 px under its centre.
      if (i === 0) return
      expect(Math.abs(dot - 3 - head) / space).toBeCloseTo(i === 3 ? 1.5 : 1, 5)
      expect(dot).toBeGreaterThan(staff.top)
      expect(dot).toBeLessThan(staff.bottom)
    })
    expect(staff.events.map((e) => e.stem!.top < e.heads[0]!)).toEqual([true, false, true, false])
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
