// SPDX-License-Identifier: Apache-2.0
// Our ABC as other programs read it (docs/spec/music/interchange.md, ABC). abcjs 6.4.4 passes a
// key change in one voice on to the voices written after it; an accidental holds for its octave
// there and for every octave in ABC 2.1, and to the bar's end or only to the overlay's.
import { expect, it } from 'vitest'
import { exportAbc, importAbc } from '../src/interchange/abc'
import { newScore, type NoteEvent } from '../src/model'

it('chord symbols with a ninth or a double sharp come back as chords', () => {
  for (const symbol of ['F6/9', 'A#7/C##']) {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.chords = [{ beat: 1, symbol }]
    const back = importAbc(exportAbc(doc).text).doc
    expect(back.sections[0]!.bars[0]!.chords).toEqual([{ beat: 1, symbol }])
  }
})

it('ABC keeps the accents and dynamics of grace notes, before a note and at the end of a bar', () => {
  const doc = newScore()
  const track = doc.tracks[0]!.id
  const notes: NoteEvent[] = [
    { pitch: 62, dur: { base: 8 }, grace: 'acciaccatura', art: ['staccato', 'accent'], dyn: 'f' },
    { pitch: 60, dur: { base: 1 }, art: ['tenuto'], dyn: 'p' },
    { pitch: 64, chord: [67], dur: { base: 8 }, grace: 'appoggiatura', art: ['marcato'] },
  ]
  doc.sections[0]!.bars[0]!.notes = { [track]: notes }
  const made = exportAbc(doc)
  expect(made.text).toContain('{/!f!.!accent!D}"C"!p!!tenuto!C8 {!marcato![EG]}')
  expect(made.report.filter((note) => note.what.includes('grace'))).toEqual([])
  const back = importAbc(made.text).doc.sections[0]!.bars[0]!
  expect(Object.values(back.notes!)[0]).toMatchObject(notes)
})

it('the marks of an ABC grace note are its own, and are not read as notes', () => {
  const read = importAbc('X:1\nL:1/4\nM:4/4\nK:C\n!mf!{!trill!L"^dab"g}A4|\n')
  const notes = Object.values(read.doc.sections[0]!.bars[0]!.notes!)[0]!
  expect(notes).toHaveLength(2)
  expect(notes[0]).toMatchObject({ pitch: 79, grace: 'appoggiatura', art: ['accent'] })
  expect(notes[0]).not.toHaveProperty('dyn')
  expect(notes[1]).toMatchObject({ pitch: 69, dyn: 'mf' })
  expect(read.report.map((note) => note.what)).toContain(
    'ornaments, hairpins and pedal marks of grace notes',
  )
})

it('a grace note’s marks between plus signs or inside its chord are not read as notes', () => {
  const read = importAbc('X:1\nL:1/4\nM:4/4\nK:C\n{+accent+g}A{[!accent!EG]}A2|\n')
  const notes = Object.values(read.doc.sections[0]!.bars[0]!.notes!)[0]!
  const graces = notes.filter((note) => note.grace)
  expect(graces).toHaveLength(2)
  expect(graces[0]).toMatchObject({ pitch: 79, art: ['accent'] })
  expect(graces[1]).toMatchObject({ pitch: 64, chord: [67], art: ['accent'] })
})

const KEYS: Record<string, number> = { C: 0, G: 1, D: 2, E: 4, F: -1, Eb: -3, Ab: -4 }
const SCALE = [0, 2, 4, 5, 7, 9, 11]
const ALTERS: Record<string, number> = { '^': 1, '^^': 2, _: -1, __: -2, '=': 0 }

interface Reading {
  /** a key change goes on into the next `V:` */
  keyCarries: boolean
  allOctaves: boolean
  /** an accidental goes on into the bar's next overlay */
  overlays: boolean
}

/** the pitches of each voice, bar by bar, of a tune of quarter notes */
function read(text: string, { keyCarries, allOctaves, overlays }: Reading): number[][][] {
  const [head, ...rest] = text.split(/^K:/m)
  expect(head).toContain('L:1/8')
  const body = rest.join('K:')
  const first = /^\S+/.exec(body)![0]
  const voices = new Map<string, { key: string; bars: number[][] }>()
  let key = first
  let voice = { key, bars: [] as number[][] }
  let held = new Map<string, number>()
  for (const line of body.split('\n').slice(1)) {
    if (line.startsWith('%') || !line.trim()) continue
    const id = /^V:(\S+)/.exec(line)?.[1]
    if (id) {
      if (!voices.has(id)) voices.set(id, { key: first, bars: [] })
      voice = voices.get(id)!
      if (!keyCarries) key = voice.key
      continue
    }
    let bar: number[] = []
    for (const [token, change, accidental, letter, marks] of line.matchAll(
      /\[K:([^\]]+)\]|(\^{1,2}|_{1,2}|=)?([A-Ga-g])([,']*)2|\|\]?|&/g,
    )) {
      if (change) voice.key = key = change
      else if (letter) {
        const step = 'CDEFGAB'.indexOf(letter.toUpperCase())
        const octave =
          (letter === letter.toUpperCase() ? 5 : 6) +
          (marks!.startsWith("'") ? marks!.length : -marks!.length)
        const where = `${step}${allOctaves ? '' : `:${octave}`}`
        if (accidental) held.set(where, ALTERS[accidental]!)
        const n = KEYS[key]!
        const signature =
          n > 0
            ? +'FCGDAEB'.slice(0, n).includes(letter.toUpperCase())
            : -'BEADGCF'.slice(0, -n).includes(letter.toUpperCase())
        bar.push(12 * octave + SCALE[step]! + (held.get(where) ?? signature))
      } else if (token === '&') {
        if (!overlays) held = new Map()
      } else {
        voice.bars.push(bar)
        bar = []
        held = new Map()
      }
    }
  }
  return [...voices.values()].map((v) => v.bars)
}

it('music ABC gives every reader the same pitches: key changes by voice, accidentals by octave', () => {
  let seed = 7
  const below = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 40; round++) {
    const doc = newScore('Keys')
    const melody = doc.tracks.find((t) => t.id === 'melody')!
    doc.tracks = ['melody', 'second', 'third'].map((id) => ({ ...melody, id, name: id }))
    const names = Object.keys(KEYS)
    const key = () => `${names[below(names.length)]} major`
    doc.global.key = key()
    const quarters = (voice?: 2): NoteEvent[] =>
      Array.from({ length: 4 }, () => ({
        // few letters and three octaves, so that a bar meets a letter more than once
        pitch: 53 + 12 * below(3) + below(5),
        dur: { base: 4 },
        ...(voice ? { voice } : {}),
      }))
    doc.sections[0]!.bars = Array.from({ length: 6 }, (_, i) => ({
      ...(i && below(2) ? { key: key() } : {}),
      notes: Object.fromEntries(
        doc.tracks.map((t) => [t.id, [...quarters(), ...(below(2) ? quarters(2) : [])]]),
      ),
    }))
    const { text } = exportAbc(doc)
    // abcjs plays the overlays after a key change inside a line in the old key
    expect(text).not.toMatch(/^(?!V:).*[A-Ga-g].*\[K:/m)
    const want = doc.tracks.map((t) =>
      doc.sections[0]!.bars.map((bar) => bar.notes[t.id]!.map((e) => e.pitch)),
    )
    for (let k = 0; k < 8; k++) {
      const how = { keyCarries: !!(k & 1), allOctaves: !!(k & 2), overlays: !!(k & 4) }
      expect(read(text, how), JSON.stringify(how) + text).toEqual(want)
    }
    const { doc: back } = importAbc(text)
    expect(back.sections[0]!.bars.map((bar) => bar.key)).toEqual(
      doc.sections[0]!.bars.map((bar, i, all) => {
        const before = all.slice(0, i).reduce((held, b) => b.key ?? held, doc.global.key)
        return bar.key === before ? undefined : bar.key
      }),
    )
    expect(
      back.tracks.map((t) => back.sections[0]!.bars.map((b) => b.notes[t.id]!.map((e) => e.pitch))),
    ).toEqual(want)
  }
})
