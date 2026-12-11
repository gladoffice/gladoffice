// SPDX-License-Identifier: Apache-2.0
// Schema 3 marks in the editor (docs/spec/music.md, Schema 3 and Editor).
import { beforeAll, describe, expect, it } from 'vitest'
import { newScore, type Bar, type NoteEvent } from '@gladoffice/music-core'
import { scoreText } from '../src/agent/surface'
import { layoutScore } from '../src/full-score'
import { drawSystem } from '../src/notation'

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
const views = (doc: ReturnType<typeof score>, check: (r: ReturnType<typeof render>) => void) => {
  check(render(doc))
  check(render(doc, true))
}
const all = (target: Element, selector: string) => [...target.querySelectorAll(selector)]
const texts = (target: Element, selector: string) =>
  all(target, selector).map((e) => e.textContent ?? '')

describe('music schema 3 surface', () => {
  it('music surface reads schema 3 marks', () => {
    const doc = score([
      bar(
        [
          n(60, 4, {
            dyn: 'sfp',
            slur: { start: [1] },
            hairpin: 'cresc',
            hairpinText: { text: 'cresc.', dashes: true },
            tech: 'pizz',
            words: ['dolce'],
            rehearsal: 'A',
          }),
          n(62, 4, { trem: { marks: 3 }, ottava: '8va' }),
          n(64, 4, { orn: { type: 'trill', upper: 65, line: true } }),
          n(65, 4, { slur: { end: [1] } }),
        ],
        { tempoAt: [{ at: 96, bpm: 60 }] },
      ),
    ])
    const text = scoreText(doc)
    for (const value of [
      'C4/4;sfp;hairpin=cresc;(1;hairpinText=cresc.;dashes;pizz;words=dolce;rehearsal=A',
      'D4/4;trem=3;ottava=8va',
      'E4/4;orn=trill,upper=F4,line',
      'F4/4;1)',
      'tempoAt=96:60',
    ])
      expect(text).toContain(value)
  })
})

describe('music schema 3 notation', () => {
  it('music notation draws slurs, nested and across systems', () => {
    // An outer slur 1 around an inner slur 2; a stem-down slur 3 above; slur 1 again
    // from the note that ends the first one (ends before starts); a grace note slurred.
    views(
      score([
        bar([
          n(60, 8, { slur: { start: [1] } }),
          n(62, 8, { slur: { start: [2] } }),
          n(64, 8, { slur: { end: [2] } }),
          n(65, 8, { slur: { end: [1], start: [1] } }),
          n(67, 8, { slur: { end: [1] } }),
          n(84, 8, { slur: { start: [3] } }),
          n(83, 16, { grace: 'appoggiatura' }),
          n(81, 4, { slur: { end: [3] } }),
        ]),
      ]),
      ({ target }) => {
        const slurs = all(target, '.vf-music-slur')
        expect(slurs).toHaveLength(4)
        for (const slur of slurs) expect(slur.querySelector('path')).not.toBeNull()
        expect(slurs.map((s) => s.getAttribute('data-level')).sort()).toEqual(['0', '0', '0', '1'])
        expect(slurs.map((s) => s.getAttribute('data-side'))).toEqual(
          expect.arrayContaining(['below', 'above']),
        )
        expect(slurs.every((s) => !s.hasAttribute('data-open'))).toBe(true)
      },
    )
    // A slur over four one-bar systems, across voices: started in voice 2, ended in voice 1.
    const long = score([
      bar([n(60, 1), n(55, 1, { voice: 2, slur: { start: [4] } })]),
      bar([n(62, 1)]),
      bar([n(64, 1)]),
      bar([n(65, 1, { slur: { end: [4] } })]),
      bar([n(67, 1, { slur: { start: [5] } })]),
    ])
    for (const full of [false, true]) {
      const { results } = render(long, full, 230)
      expect(results).toHaveLength(5)
      const open = results.map(({ target }) =>
        all(target, '.vf-music-slur').map((s) => s.getAttribute('data-open') ?? ''),
      )
      expect(open).toEqual([['end'], ['both'], ['both'], ['start'], []])
    }
  })

  const slurPaths = (target: Element) =>
    all(target, '.vf-music-slur').map((slur) => {
      const xy = (slur.querySelector('path')!.getAttribute('d') ?? '')
        .match(/-?\d+(\.\d+)?/g)!
        .map(Number)
      // M first, C two control points and the last point, then the curve's way back
      return { x0: xy[0]!, y0: xy[1]!, x1: xy[6]!, y1: xy[7]! }
    })

  it('music notation leaves a slur without a partner undrawn', () => {
    const notes = [
      n(60, 4, { slur: { start: [1] } }),
      n(62, 4, { slur: { end: [2] } }),
      n(64, 4, { slur: { start: [3] } }),
      n(65, 4, { slur: { end: [3] } }),
    ]
    const count = ({ results }: ReturnType<typeof render>) =>
      results.flatMap(({ target }) => all(target, '.vf-music-slur')).length
    views(score([bar(notes), bar([n(67, 1)])]), (r) => expect(count(r)).toBe(1))
    // deleting the note that ends a slur leaves its start alone, and nothing is drawn
    views(score([bar(notes.slice(0, 3)), bar([n(67, 1)])]), (r) => expect(count(r)).toBe(0))
    // a number started again while open restarts there: the first start is left alone
    const restarted = score([
      bar([
        n(60, 4, { slur: { start: [1] } }),
        n(62, 4),
        n(64, 4, { slur: { start: [1] } }),
        n(65, 4, { slur: { end: [1] } }),
      ]),
    ])
    views(restarted, ({ systems }) =>
      expect(systems[0]!.spec.slurs).toEqual([
        { from: { staff: 0, bar: 0, event: 2 }, to: { staff: 0, bar: 0, event: 3 } },
      ]),
    )
  })

  it("music notation draws a slur from one hand's staff to the other's", () => {
    type Preset = 'piano' | 'violin'
    const piano = (
      doc: ReturnType<typeof score>,
      names = ['Right hand', 'Left hand'],
      preset: Preset = 'piano',
    ) => {
      const melody = doc.tracks.find((t) => t.id === 'melody')!
      doc.tracks.push({
        ...structuredClone(melody),
        id: 'left',
        name: names[1]!,
        instrument: { ...structuredClone(melody.instrument), preset },
      })
      melody.name = names[0]!
      melody.instrument.preset = 'piano'
    }
    const twoHands = (lower: NoteEvent[], preset?: Preset, names?: string[]) => {
      const doc = score([
        { notes: { melody: [n(72, 2, { slur: { start: [1] } }), n(74, 2)], left: lower } },
        { notes: { melody: [n(76, 1)], left: [n(48, 1)] } },
      ])
      piano(doc, names, preset)
      return doc
    }
    const crossing = [n(43, 2), n(41, 2, { slur: { end: [1] } })]
    // a MusicXML import's names for a keyboard's two staves pair too
    expect(
      render(twoHands(crossing, 'piano', ['Piano 1', 'Piano 2'])).systems[0]!.spec.slurs,
    ).toHaveLength(1)
    // two pianos, or two violins, of one preset are two parts: a loose end stays apart
    for (const [names, preset] of [
      [['Piano I', 'Piano II'], 'piano'],
      [['Violin 1', 'Violin 2'], 'violin'],
      [['Left hand', 'Right hand'], 'piano'],
    ] as const)
      expect(render(twoHands(crossing, preset, [...names])).systems[0]!.spec.slurs).toBeUndefined()
    // an end earlier than the start is not its partner
    const backwards = score([
      { notes: { melody: [n(72, 1)], left: [n(41, 1, { slur: { end: [1] } })] } },
      { notes: { melody: [n(74, 1, { slur: { start: [1] } })], left: [n(43, 1)] } },
    ])
    piano(backwards)
    expect(render(backwards).systems[0]!.spec.slurs).toBeUndefined()
    // nor is an end more than four bars on
    const far = (gap: number) => {
      const doc = score([
        { notes: { melody: [n(72, 1, { slur: { start: [1] } })], left: [n(43, 1)] } },
        ...Array.from({ length: gap - 1 }, () => ({
          notes: { melody: [n(74, 1)], left: [n(43, 1)] },
        })),
        { notes: { melody: [n(74, 1)], left: [n(41, 1, { slur: { end: [1] } })] } },
      ])
      piano(doc)
      return render(doc).systems.flatMap((s) => s.spec.slurs ?? []).length
    }
    expect([far(4), far(5)]).toEqual([1, 0])
    // the start's note in the right hand, its end in the left hand's second half note
    const doc = twoHands(crossing)
    const { systems, results } = render(doc)
    expect(systems[0]!.spec.slurs).toEqual([
      { from: { staff: 0, bar: 0, event: 0 }, to: { staff: 1, bar: 0, event: 1 } },
    ])
    const [curve] = slurPaths(results[0]!.target)
    const [top, low] = [0, 1].map((k) => systems[0]!.spec.staffTops![k]!)
    expect(curve!.y0).toBeLessThan(low!)
    expect(curve!.y1).toBeGreaterThan(low!)
    expect(curve!.y0).toBeGreaterThan(top! - 30)
    expect(curve!.x1).toBeGreaterThan(curve!.x0 + 40)
    // another instrument's staff never takes it
    expect(slurPaths(render(twoHands(crossing, 'violin')).target)).toEqual([])
    // a system break splits it: the right hand's half runs to the edge, the left's from it
    const broken = score([
      { notes: { melody: [n(72, 1, { slur: { start: [1] } })], left: [n(43, 1)] } },
      { notes: { melody: [n(74, 1)], left: [n(41, 1, { slur: { end: [1] } })] } },
    ])
    piano(broken)
    const split = render(broken, false, 230)
    expect(split.results).toHaveLength(2)
    expect(split.systems.map((s) => s.spec.slurs)).toEqual([
      [{ from: { staff: 0, bar: 0, event: 0 } }],
      [{ to: { staff: 1, bar: 0, event: 0 } }],
    ])
    expect(split.results.map(({ target }) => all(target, '.vf-music-slur').length)).toEqual([1, 1])
  })

  it("music notation pairs a cross-staff slur by the tracks' part, up to twelve bars on", () => {
    const twoStaves = (parts: (string | undefined)[], names: string[], gap = 1) => {
      const doc = score([
        { notes: { melody: [n(72, 1, { slur: { start: [1] } })], low: [n(43, 1)] } },
        ...Array.from({ length: gap - 1 }, () => ({
          notes: { melody: [n(74, 1)], low: [n(43, 1)] },
        })),
        { notes: { melody: [n(74, 1)], low: [n(41, 1, { slur: { end: [1] } })] } },
      ])
      const melody = doc.tracks.find((t) => t.id === 'melody')!
      melody.name = names[0]!
      doc.tracks.push({ ...structuredClone(melody), id: 'low', name: names[1]! })
      const [high, low] = [melody, doc.tracks.at(-1)!]
      if (parts[0]) high.part = parts[0]
      else delete high.part
      if (parts[1]) low.part = parts[1]
      else delete low.part
      // a slur over a system break is a piece in each system; only its first holds `from`
      return render(doc)
        .systems.flatMap((s) => s.spec.slurs ?? [])
        .filter((s) => s.from).length
    }
    // one part pairs whatever the names; two parts stay apart even named as hands
    expect(twoStaves(['P1', 'P1'], ['Organ', 'Pedal'])).toBe(1)
    expect(twoStaves(['P1', 'P2'], ['Right hand', 'Left hand'])).toBe(0)
    expect([12, 13].map((gap) => twoStaves(['P1', 'P1'], ['Organ', 'Pedal'], gap))).toEqual([1, 0])
    // without a part the names decide, and four bars stay the limit
    expect([4, 5].map((gap) => twoStaves([], ['Right hand', 'Left hand'], gap))).toEqual([1, 0])
  })

  it('music notation slurs a stem-up voice 1 above and voice 2 below, clear of the notes', () => {
    const doc = (high: number, low: number) =>
      score([
        bar([
          n(67, 4, { slur: { start: [1] } }),
          n(high, 4),
          n(69, 4, { slur: { end: [1] } }),
          n(71, 4),
          n(55, 4, { voice: 2, slur: { start: [2] } }),
          n(low, 4, { voice: 2 }),
          n(57, 4, { voice: 2, slur: { end: [2] } }),
          n(59, 4, { voice: 2 }),
        ]),
      ])
    // the curves' control points: the high G in the middle lifts the upper one, the low G lowers the other
    const controls = (target: Element) =>
      all(target, '.vf-music-slur').map((slur) =>
        (slur.querySelector('path')!.getAttribute('d') ?? '')
          .match(/-?\d+(\.\d+)?/g)!
          .map(Number)
          .filter((_, i) => i % 2 === 1),
      )
    for (const full of [false, true]) {
      const { target } = render(doc(79, 43), full)
      expect(all(target, '.vf-music-slur').map((s) => s.getAttribute('data-side'))).toEqual([
        'above',
        'below',
      ])
      const [up, down] = controls(target)
      const [flatUp, flatDown] = controls(render(doc(70, 56), full).target)
      expect(Math.min(...up!)).toBeLessThan(Math.min(...flatUp!) - 10)
      expect(Math.max(...down!)).toBeGreaterThan(Math.max(...flatDown!) + 10)
    }
  })

  it('music notation draws text crescendos with dashes and keeps wedges', () => {
    const doc = score([
      bar([
        n(60, 4, { dyn: 'p', hairpin: 'cresc', hairpinText: { text: 'cresc.', dashes: true } }),
        n(62, 4),
        n(64, 4, { dyn: 'sfz' }),
        n(65, 4, { hairpin: 'dim' }),
      ]),
      bar([
        n(64, 4, { dyn: 'pppp', hairpin: 'dim', hairpinText: { text: 'molto dim.' } }),
        n(62, 4, { dyn: 'fp' }),
        n(60, 2, { hairpin: 'cresc', hairpinText: { text: 'cresc.', dashes: true } }),
      ]),
      bar([n(62, 1)]),
      bar([n(64, 1, { dyn: 'ffff' })]),
    ])
    views(doc, ({ target }) => {
      const text = all(target, '.vf-music-hairpin-text')
      expect(texts(target, '.vf-music-hairpin-text text')).toEqual([
        'cresc.',
        'molto dim.',
        'cresc.',
      ])
      expect(text[0]!.querySelector('path')?.getAttribute('stroke-dasharray')).toBeTruthy()
      expect(text[1]!.querySelector('path')).toBeNull()
      // only the real hairpin (bar 1, dim to bar 2) is a wedge
      expect(all(target, '.vf-music-hairpin')).toHaveLength(1)
      const letters = texts(target, '[data-track="melody"] .vf-annotation')
      for (const dyn of ['p', 'sfz', 'pppp', 'fp', 'ffff']) expect(letters).toContain(dyn)
    })
    for (const full of [false, true]) {
      const { results } = render(doc, full, 230)
      expect(results).toHaveLength(4)
      // the dashes go on over bar 3 without repeating the words, and stop at ffff
      const third = results[2]!.target
      expect(third.querySelector('.vf-music-hairpin-text path')).not.toBeNull()
      expect(third.querySelector('.vf-music-hairpin-text text')).toBeNull()
      expect(all(results[2]!.target, '.vf-music-hairpin')).toHaveLength(0)
    }
  })

  it('music notation draws tremolos, ornaments, techniques, ottavas, words and rehearsal marks', () => {
    const doc = score([
      bar(
        [
          n(72, 4, {
            trem: { marks: 3 },
            tech: 'pizz',
            words: ['dolce', 'espress.'],
            rehearsal: 'A',
          }),
          n(60, 4, { trem: { marks: 2, pair: true } }),
          n(64, 4),
          n(67, 4, { orn: { type: 'trill', upper: 69, accUpper: 1, line: true }, tie: true }),
        ],
        { tempoAt: [{ at: 96, bpm: 60 }] },
      ),
      bar([
        n(67, 4, { words: ['\ue5b8'] }),
        n(65, 4, { orn: { type: 'delayedTurn', upper: 67, lower: 64, accLower: 0 } }),
        n(65, 4, { orn: { type: 'mordent', lower: 64 } }),
        n(65, 4, { orn: { type: 'invertedMordent', upper: 67 }, tech: 'arco' }),
      ]),
      bar([n(84, 4, { ottava: '8va' }), n(86, 4), n(84, 4, { ottava: 'end' }), n(84, 4)]),
    ])
    views(doc, ({ target, bars }) => {
      const staff = target.querySelector('[data-track="melody"]')!
      // single tremolo: three slashes on the stem
      expect(staff.textContent!.split('').length - 1).toBeGreaterThanOrEqual(3)
      // two-note tremolo: quarters drawn as halves, two strokes between the stems
      const strokes = all(target, '.vf-music-tremolo')
      expect(strokes).toHaveLength(1)
      expect(strokes[0]!.querySelectorAll('path')).toHaveLength(2)
      expect(bars[0]!.staves[0]!.events.map((e) => e.start)).toEqual([0, 48, 96, 144])
      // ornaments with their accidentals and the trill's wavy line to the tied note
      for (const glyph of ['', '', '', '', '', ''])
        expect(target.textContent).toContain(glyph)
      expect(target.querySelector('.vf-music-trill-line path')).not.toBeNull()
      expect(texts(target, '.vf-music-technique text')).toEqual(['pizz.', 'arco'])
      expect(texts(target, '.vf-music-words text')).toEqual(['dolce espress.', '\ue5b8'])
      // a SMuFL glyph written as words is drawn in Bravura
      const glyph = all(target, '.vf-music-words text')[1]!
      expect(glyph.getAttribute('font-family')).toContain('Bravura')
      expect(texts(target, '.vf-music-rehearsal text')).toEqual(['A'])
      expect(
        target.querySelector('.vf-music-rehearsal path, .vf-music-rehearsal rect'),
      ).not.toBeNull()
      expect(target.querySelector('.vf-music-tempo')!.textContent).toContain('60')
      expect(texts(target, '.vf-music-ottava text')).toEqual(['8va'])
      // the shifted notes are drawn an octave lower than the same pitch after the end
      const third = bars[2]!.staves[0]!.events
      expect(third[0]!.box.y).toBeGreaterThan(third[3]!.box.y + 20)
      expect(third[2]!.box.y).toBeCloseTo(third[3]!.box.y, 0)
      // marks above the staff do not overlap one another
      const ys = all(
        target,
        '.vf-music-words text, .vf-music-technique text, .vf-music-rehearsal text',
      )
        .filter((t) => ['pizz.', 'dolce espress.', 'A'].includes(t.textContent ?? ''))
        .map((t) => Number(t.getAttribute('y')))
      expect(ys).toHaveLength(3)
      expect(new Set(ys).size).toBe(3)
    })
    // an ottava continues over a system break
    const long = score([
      bar([n(84, 1, { ottava: '15ma' })]),
      bar([n(86, 1)]),
      bar([n(84, 1, { ottava: 'end' })]),
    ])
    for (const full of [false, true]) {
      const { results } = render(long, full, 230)
      expect(results).toHaveLength(3)
      expect(texts(results[0]!.target, '.vf-music-ottava text')).toEqual(['15ma'])
      expect(results[1]!.target.querySelector('.vf-music-ottava path')).not.toBeNull()
      expect(results[2]!.target.querySelector('.vf-music-ottava')).toBeNull()
    }
  })
})
