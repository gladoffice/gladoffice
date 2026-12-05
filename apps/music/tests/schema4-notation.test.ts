// SPDX-License-Identifier: Apache-2.0
// Schema 4 marks in the editor's two views (docs/spec/music.md, Schema 4 and Editor).
import { beforeAll, describe, expect, it } from 'vitest'
import {
  TICKS_PER_QUARTER,
  newScore,
  type Bar,
  type InstrumentPreset,
  type NoteEvent,
} from '@gladoffice/music-core'
import { fullScore, layoutScore } from '../src/full-score'
import { drawSystem } from '../src/notation'
import { SYLLABLE_GAP } from '../src/lyric-text'
import { drumPitch, staffVoices, fromNote } from '../src/staff-events'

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
function score(bars: Bar[], preset?: InstrumentPreset) {
  const doc = newScore()
  doc.global.bpm = 120
  doc.sections = [{ id: 'a', name: 'A', bars }]
  // the syllables of these scores are in one version, `en`, the one the score shows
  doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }
  if (preset) doc.tracks.find((t) => t.id === 'melody')!.instrument.preset = preset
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
/** The melody's staff in either view (the full score puts the auto tracks after it). */
const melody = (r: ReturnType<typeof render>, b = 0) =>
  r.bars[b]!.staves.find((s) => s.track === 'melody')!
const glyphs = (target: Element, glyph: string) =>
  all(target, 'text').filter((t) => (t.textContent ?? '').includes(glyph))

describe('music schema 4 notation', () => {
  it('music notation draws voices 5 to 8 like voices 3 and 4', () => {
    const two = (pitch: number, voice?: NoteEvent['voice']) =>
      [0, 1].map(() => n(pitch, 2, voice ? { voice } : {}))
    const doc = score([
      bar([...two(72), ...two(48, 2), ...two(67, 5), ...two(55, 6), ...two(64, 7), ...two(52, 8)]),
    ])
    const events = doc.sections[0]!.bars[0]!.notes.melody!.map(fromNote)
    expect(staffVoices(events)).toEqual([1, 2, 5, 6, 7, 8])
    views(doc, (r) => {
      const staff = melody(r)
      expect([...new Set(staff.events.map((e) => e.voice))].sort()).toEqual([1, 2, 5, 6, 7, 8])
      const group = r.target.querySelector('[data-track="melody"]')!
      expect(all(group, '.vf-music-voice').map((g) => g.getAttribute('data-voice'))).toEqual([
        '1',
        '2',
        '5',
        '6',
        '7',
        '8',
      ])
      // odd voices stem up, even ones down
      for (const voice of [5, 6, 7, 8]) {
        const path = group
          .querySelector(`[data-voice="${voice}"] .vf-stem path`)!
          .getAttribute('d')!
        const coords = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
        expect(Math.sign(coords[3]! - coords[1]!)).toBe(voice % 2 ? -1 : 1)
      }
    })
  })

  it('music notation ties voices 5 to 8 across a bar line', () => {
    const doc = score([
      bar([n(72, 1), n(67, 1, { voice: 6, tie: true })]),
      bar([n(72, 1), n(67, 1, { voice: 6 })]),
    ])
    views(doc, (r) => {
      expect(all(r.target, '.vf-stavetie').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('music notation rolls a chord with a wavy line before it', () => {
    const doc = score([
      bar([
        n(60, 4, { chord: [64, 67], arp: 'up' }),
        n(60, 4, { chord: [64, 67], arp: 'down' }),
        n(60, 4, { arp: 'up' }),
        n(60, 4, { chord: [64, 67] }),
      ]),
    ])
    views(doc, (r) => {
      const wavy = [...glyphs(r.target, ''), ...glyphs(r.target, '')]
      // one line per rolled chord; a single pitch is not rolled
      expect(wavy).toHaveLength(2)
      // a downward roll ends in an arrowhead pointing down, an upward one has none
      expect(glyphs(r.target, '')).toHaveLength(1)
      expect(glyphs(r.target, '')).toHaveLength(0)
      // the line stands before its chord's heads
      const heads = melody(r).events
      for (const [k, line] of wavy.entries())
        expect(Number(line.getAttribute('x'))).toBeLessThan(heads[k]!.x)
    })
  })

  it('music notation draws a pedal mark inside an event at its time', () => {
    const half = 2 * TICKS_PER_QUARTER
    const doc = score([
      bar([
        n(60, 2, { pedal: 'down', pedalAt: [{ at: half / 2, pedal: 'change' }] }),
        n(62, 4),
        n(64, 4, { pedalAt: [{ at: TICKS_PER_QUARTER / 2, pedal: 'up' }] }),
      ]),
    ])
    views(doc, (r) => {
      const marks = all(r.target, '.vf-music-pedal')
      expect(marks.map((g) => g.getAttribute('data-at') ?? 'onset')).toEqual([
        'onset',
        String(half / 2),
        String(TICKS_PER_QUARTER / 2),
      ])
      const [first, second, third] = melody(r).events
      const x = (g: Element) => Number(g.querySelector('text')!.getAttribute('x'))
      // halfway through the half note: halfway between its head and the next one
      expect(x(marks[1]!)).toBeCloseTo((first!.x + second!.x) / 2, 0)
      // halfway through the last quarter: halfway to the bar's end
      const end = r.bars[0]!.x + r.bars[0]!.width
      expect(x(marks[2]!)).toBeGreaterThan(third!.x)
      expect(x(marks[2]!)).toBeLessThan(end)
    })
  })

  it('music notation draws a drum-voice notes track on a percussion staff', () => {
    const doc = score([bar([n(49, 4), n(49, 4, { chord: [57] }), n(null, 4), n(49, 4)])], 'crash')
    doc.global.key = 'D major'
    for (const systems of [layoutScore(doc, 2000, false), layoutScore(doc, 2000)]) {
      const s = systems[0]!.spec
      const k = s.staves.findIndex((st) => st.track === 'melody')
      expect(s.staves[k]!.clef).toBe('percussion')
      const events = s.bars[0]!.events[k]!
      expect(events.map((e) => e.perc ?? null)).toEqual([['a/5/x2'], ['a/5/x2'], null, ['a/5/x2']])
    }
    expect(fullScore(doc).staves.find((st) => st.id === 'melody')!.clef).toBe('percussion')
    views(doc, (r) => {
      const staff = melody(r)
      expect(staff.clef).toBe('percussion')
      const ys = staff.events.filter((e) => !e.rest).map((e) => e.box.y)
      expect(new Set(ys.map(Math.round)).size).toBe(1)
      // no accidentals and no key signature on a percussion staff (only pitched staves have one)
      expect(all(r.target, '[data-track="melody"] .vf-accidental')).toHaveLength(0)
      const pitched = r.systems[0]!.spec.staves.filter((st) => st.clef !== 'percussion')
      expect(all(r.target, '.vf-keysignature')).toHaveLength(pitched.length)
    })
  })

  it('music notation lays out a bar longer than its time signature', () => {
    const long = 6 * TICKS_PER_QUARTER
    const doc = score([
      bar(
        [60, 62, 64, 65, 67, 69].map((p) => n(p, 4)),
        { partial: long },
      ),
      bar([60, 62, 64, 65].map((p) => n(p, 4))),
    ])
    views(doc, (r) => {
      const [first, second] = r.bars
      expect(first!.ticks).toBe(long)
      const xs = melody(r).events.map((e) => e.x)
      expect(xs).toHaveLength(6)
      expect(xs.every((x, i) => i === 0 || x > xs[i - 1]!)).toBe(true)
      expect(xs.at(-1)!).toBeLessThan(first!.x + first!.width)
      expect(first!.width).toBeGreaterThan(second!.width)
    })
  })
})

describe('a click on a drum staff', () => {
  it('writes the preset General MIDI key, not a treble pitch', () => {
    expect(drumPitch('kickDrum')).toBe(36)
    expect(drumPitch('snareDrum')).toBe(38)
    expect(drumPitch('hiHat')).toBe(42)
    expect(drumPitch('kick')).toBe(36)
    expect(drumPitch('hat')).toBe(42)
    expect(drumPitch('triangle')).toBe(81)
    expect(drumPitch('toms')).toBe(45)
  })

  it('music notation draws lyrics under the staff with hyphens and melisma lines', () => {
    const doc = score([
      bar([
        n(72, 4, {
          lyric: [
            { text: 'Hap', version: 'en', syllabic: 'begin' },
            { text: 'Some', version: 'en', verse: 2 },
          ],
        }),
        n(74, 4, {
          lyric: [
            { text: 'py', version: 'en', syllabic: 'end' },
            { text: 'one', version: 'en', verse: 2 },
          ],
        }),
        n(76, 4, { lyric: [{ text: 'day', version: 'en', extend: true }] }),
        n(77, 4),
      ]),
      bar([n(null, 1)]),
    ])
    doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }
    views(doc, (r) => {
      const group = r.target.querySelector('.vf-music-lyrics')!
      expect(group).not.toBeNull()
      const words = all(group, 'text').map((t) => ({
        text: t.textContent,
        x: Number(t.getAttribute('x')),
        y: Number(t.getAttribute('y')),
      }))
      expect(words.map((w) => w.text)).toEqual(['Hap', '-', 'py', 'day', 'Some', 'one'])
      const staff = melody(r)
      const [hap, dash, py, day, some] = words
      // under the staff and its notes; verse 2 a line lower
      expect(hap!.y).toBeGreaterThan(staff.bottom)
      for (const e of staff.events) expect(hap!.y).toBeGreaterThan(e.box.y + e.box.h)
      expect(py!.y).toBe(hap!.y)
      expect(some!.y).toBeGreaterThan(hap!.y)
      // the hyphen between its word's syllables, the syllables in order
      expect(dash!.x).toBeGreaterThan(hap!.x)
      expect(dash!.x).toBeLessThan(py!.x)
      expect(day!.x).toBeGreaterThan(py!.x)
      // the extended syllable draws its line under the next (unsung) note
      expect(all(group, 'path').length).toBe(1)
    })
  })

  it('music notation spaces short notes so no two syllables of a verse touch, in any script', () => {
    const verse = (words: [string, ('begin' | 'end')?][]) => {
      const pickup = bar(
        words
          .slice(0, 2)
          .map(([text, syllabic]) =>
            n(67, 8, { lyric: [{ text, version: 'en', ...(syllabic ? { syllabic } : {}) }] }),
          ),
        { partial: TICKS_PER_QUARTER },
      )
      const rest = words
        .slice(2)
        .map(([text, syllabic]) =>
          n(69, 8, { lyric: [{ text, version: 'en', ...(syllabic ? { syllabic } : {}) }] }),
        )
      return score([pickup, bar([...rest, n(71, 4)])])
    }
    const docs = [
      verse([['Hap', 'begin'], ['piness', 'end'], ['wonderful'], ['birthday'], ['to'], ['you']]),
      verse([['יום'], ['הו', 'begin'], ['לדתכם', 'end'], ['שמח'], ['מאוד'], ['חבר']]),
      verse([['س', 'begin'], ['نتكم', 'end'], ['حلوة'], ['جميلة'], ['يا'], ['صديقي']]),
    ]
    for (const doc of docs) {
      doc.global.timeSig = [3, 4]
      views(doc, (r) => {
        const group = r.target.querySelector('.vf-music-lyrics')!
        const boxes = all(group, 'text')
          .map((t) => {
            const x = Number(t.getAttribute('x'))
            const width = 8 * (t.textContent ?? '').length
            const left = t.getAttribute('text-anchor') === 'middle' ? x - width / 2 : x
            return { text: t.textContent, left, right: left + width }
          })
          .sort((a, b) => a.left - b.left)
        expect(boxes.length).toBeGreaterThanOrEqual(6)
        for (let i = 1; i < boxes.length; i++)
          expect(
            boxes[i]!.left,
            `${boxes[i - 1]!.text} | ${boxes[i]!.text}`,
          ).toBeGreaterThanOrEqual(boxes[i - 1]!.right + 2)
      })
    }
  })

  it('music notation joins a voice’s syllables among themselves and across a system break', () => {
    const doc = score([
      bar([
        n(72, 2, { lyric: [{ text: 'حل', version: 'en', syllabic: 'begin' }] }),
        n(74, 2, { lyric: [{ text: 'وة', version: 'en', syllabic: 'end' }] }),
        n(55, 2, { voice: 2, lyric: [{ text: 'سا', version: 'en', syllabic: 'begin' }] }),
        n(57, 2, { voice: 2, lyric: [{ text: 'مي', version: 'en', syllabic: 'end' }] }),
      ]),
    ])
    views(doc, (r) => {
      const words = all(r.target.querySelector('.vf-music-lyrics')!, 'text').map(
        (t) => t.textContent,
      )
      expect(words).toEqual(expect.arrayContaining(['حل\u{640}', '\u{640}وة', 'سا', 'مي']))
    })
    // one bar a system: the second line starts with the end of a word from the first
    const split = score([
      bar([n(72, 1, { lyric: [{ text: 'سا', version: 'en', syllabic: 'begin' }] })]),
      bar([n(74, 1, { lyric: [{ text: 'مي', version: 'en', syllabic: 'end' }] })]),
      bar([n(72, 1, { lyric: [{ text: 'حل', version: 'en', syllabic: 'begin' }] })]),
      bar([n(74, 1, { lyric: [{ text: 'وة', version: 'en', syllabic: 'end' }] })]),
    ])
    const r = render(split, false, 200)
    expect(r.results.length).toBe(4)
    const lines = r.results.map((s) =>
      all(s.target.querySelector('.vf-music-lyrics')!, 'text').map((t) => t.textContent),
    )
    expect(lines).toEqual([['سا'], ['مي'], ['حل\u{640}'], ['\u{640}وة']])
  })

  it('music notation keeps a voice’s syllables apart when another voice or staff sings the same rhythm', () => {
    const line = (voice?: 2) =>
      ['wonderful', 'marvellous', 'glorious', 'luminous'].map((text) =>
        n(72, 8, { ...(voice ? { voice } : {}), lyric: [{ text, version: 'en' }] }),
      )
    const bars = (alto: 'voice' | 'staff') =>
      Array.from({ length: 8 }, () =>
        alto === 'voice'
          ? bar([...line(), n(67, 2), ...line(2), n(55, 2, { voice: 2 })])
          : { notes: { melody: [...line(), n(67, 2)], alto: [...line(), n(67, 2)] } },
      )
    for (const alto of ['voice', 'staff'] as const) {
      const doc = score(bars(alto))
      if (alto === 'staff') {
        const melody = doc.tracks.find((t) => t.id === 'melody')!
        doc.tracks.push({ ...structuredClone(melody), id: 'alto', name: 'Alto' })
      }
      for (const width of [700, 1000]) {
        const r = render(doc, false, width)
        for (const { target } of r.results) {
          for (const group of all(target, '.vf-music-lyrics')) {
            // the same words at the same places in both parts: each place once
            const boxes = [
              ...new Map(
                all(group, 'text').map((t) => {
                  const x = Number(t.getAttribute('x'))
                  const y = Number(t.getAttribute('y'))
                  const w = 8 * (t.textContent ?? '').length
                  return [`${x}|${y}`, { y, left: x, right: x + w }]
                }),
              ).values(),
            ].sort((a, b) => a.y - b.y || a.left - b.left)
            for (let i = 1; i < boxes.length; i++)
              if (boxes[i]!.y === boxes[i - 1]!.y)
                expect(boxes[i]!.left - boxes[i - 1]!.right).toBeGreaterThanOrEqual(
                  SYLLABLE_GAP - 1,
                )
          }
        }
      }
    }
  })

  it('music notation keeps each staff’s syllables apart when the staves sing different words on the same beats', () => {
    const words = (texts: string[]) =>
      texts.map((text) => n(72, 4, { lyric: [{ text, version: 'en' }] }))
    const doc = score([
      {
        notes: {
          melody: words(['wonderful', 'wonderful', 'a', 'a']),
          alto: words(['a', 'a', 'wonderful', 'wonderful']),
        },
      },
    ])
    const melody = doc.tracks.find((t) => t.id === 'melody')!
    doc.tracks.push({ ...structuredClone(melody), id: 'alto', name: 'Alto' })
    for (const width of [660, 900]) {
      const r = render(doc, false, width)
      for (const group of all(r.target, '.vf-music-lyrics')) {
        const boxes = all(group, 'text')
          .map((t) => {
            const x = Number(t.getAttribute('x'))
            const w = 8 * (t.textContent ?? '').length
            const left = t.getAttribute('text-anchor') === 'middle' ? x - w / 2 : x
            return { left, right: left + w }
          })
          .sort((a, b) => a.left - b.left)
        expect(boxes.length).toBe(4)
        for (let i = 1; i < boxes.length; i++)
          expect(boxes[i]!.left - boxes[i - 1]!.right).toBeGreaterThanOrEqual(SYLLABLE_GAP - 1)
      }
    }
  })

  it('music notation keeps every note inside its bar when a bar of long syllables cannot fit the system', () => {
    const doc = score([
      bar(
        Array.from({ length: 16 }, () =>
          n(72, 16, { lyric: [{ text: 'wonderful', version: 'en' }] }),
        ),
      ),
      bar([n(72, 1, { lyric: [{ text: 'yes', version: 'en' }] })]),
    ])
    // two voices sharing the beats, the words on alternating notes of each
    const voices = score([
      bar([
        ...Array.from({ length: 16 }, (_, i) =>
          n(72, 16, i % 2 ? {} : { lyric: [{ text: 'wonderful', version: 'en' }] }),
        ),
        ...Array.from({ length: 16 }, (_, i) =>
          n(55, 16, {
            voice: 2,
            ...(i % 2 ? { lyric: [{ text: 'wonderful', version: 'en' }] } : {}),
          }),
        ),
      ]),
    ])
    // a faster voice without words: its notes need their room too
    const instrumental = score([
      bar([
        ...Array.from({ length: 4 }, () =>
          n(72, 4, { lyric: [{ text: 'wonderful', version: 'en' }] }),
        ),
        ...Array.from({ length: 16 }, () => n(55, 16, { voice: 2 })),
      ]),
    ])
    // two staves, every beat sung: each beat's column has VexFlow's padding as well
    const sung = () =>
      Array.from({ length: 32 }, () => n(72, 32, { lyric: [{ text: 'wonderful', version: 'en' }] }))
    const staves = score([{ notes: { melody: sung(), alto: sung() } }])
    const melody = staves.tracks.find((t) => t.id === 'melody')!
    staves.tracks.push({ ...structuredClone(melody), id: 'alto', name: 'Alto' })
    const docs = [doc, voices, instrumental, staves]
    for (const [one, full, width] of docs.flatMap((d) =>
      [false, true].flatMap((f) => [420, 460, 520, 800].map((w) => [d, f, w] as const)),
    )) {
      const r = render(one, full, width)
      for (const drawn of r.bars) {
        const barline = drawn.x + drawn.width
        for (const staff of drawn.staves)
          for (const e of staff.events)
            expect(
              e.box.x + e.box.w,
              `score ${docs.indexOf(one)}, ${width} px, bar ${drawn.bar} note ${e.note}`,
            ).toBeLessThan(barline)
      }
    }
  })

  it('music notation draws right-to-left lyrics in time order, each right to left, joined without hyphens', () => {
    const doc = score([
      bar([
        n(72, 4, {
          lyric: [
            { text: 'س', version: 'en', syllabic: 'begin' },
            { text: 'הו', version: 'en', syllabic: 'begin', verse: 2 },
          ],
        }),
        n(74, 4, {
          lyric: [
            { text: 'نة', version: 'en', syllabic: 'end' },
            { text: 'לדת', version: 'en', syllabic: 'end', verse: 2 },
          ],
        }),
        n(76, 4, { lyric: [{ text: 'يا', version: 'en', extend: true }] }),
        n(77, 4),
      ]),
      bar([n(null, 1)]),
    ])
    views(doc, (r) => {
      const group = r.target.querySelector('.vf-music-lyrics')!
      const words = all(group, 'text').map((t) => ({
        text: t.textContent,
        x: Number(t.getAttribute('x')),
        dir: t.getAttribute('direction'),
        anchor: t.getAttribute('text-anchor'),
      }))
      // no hyphens; Arabic letters keep their joining forms through tatweels
      expect(words.map((w) => w.text)).toEqual(['سـ', 'ـنة', 'يا', 'הו', 'לדת'])
      for (const w of words) {
        expect(w.dir).toBe('rtl')
        expect(w.anchor).toBe('middle')
      }
      // time runs left to right: each syllable centred on its own notehead
      const events = melody(r).events
      words.slice(0, 3).forEach((w, i) => expect(w.x).toBeCloseTo(events[i]!.mid, 0))
      expect(words[3]!.x).toBeCloseTo(events[0]!.mid, 0)
      expect(words[4]!.x).toBeCloseTo(events[1]!.mid, 0)
      // the held syllable still draws its extender line to the right
      expect(all(group, 'path').length).toBe(1)
    })
  })
})
