// SPDX-License-Identifier: Apache-2.0
/**
 * Writes fixtures/music/morning-light.gladmusic, "Morning Light" (Chinese title Chenguang), converted from the
 * reference render's source (try/music/compose.py, docs/spec/music.md, Sample score).
 * Run: bun packages/music-core/scripts/morning-light.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serializeText } from '../src/file'
import {
  defaultMaster,
  defaultParams,
  defaultTracks,
  defaultMix,
  drumSteps,
  fillTicks,
  type Bar,
  type MusicDoc,
  type NoteEvent,
  type Section,
} from '../src/model'

type Phrase = [number | null, number][]

const MEL_A: Phrase = [
  [78, 1],
  [76, 0.5],
  [74, 0.5],
  [69, 1],
  [74, 1],
  [73, 1.5],
  [71, 0.5],
  [69, 1],
  [76, 1],
  [74, 1],
  [78, 1],
  [76, 0.5],
  [74, 0.5],
  [71, 1],
  [73, 2],
  [69, 1],
  [73, 1],
  [71, 1],
  [74, 0.5],
  [71, 0.5],
  [67, 1],
  [71, 1],
  [69, 1],
  [66, 1],
  [69, 1],
  [74, 1],
  [71, 0.5],
  [73, 0.5],
  [74, 0.5],
  [76, 0.5],
  [79, 1],
  [78, 0.5],
  [76, 0.5],
]
const MEL_A_END1: Phrase = [
  [76, 2],
  [73, 1],
  [null, 1],
]
const MEL_A_END2: Phrase = [[74, 8]]
const MEL_B: Phrase = [
  [71, 1.5],
  [73, 0.5],
  [74, 1],
  [78, 1],
  [79, 2],
  [78, 1],
  [76, 1],
  [78, 1.5],
  [76, 0.5],
  [74, 1],
  [69, 1],
  [73, 1],
  [76, 1],
  [81, 2],
  [83, 1],
  [81, 0.5],
  [78, 0.5],
  [74, 1],
  [78, 1],
  [79, 1],
  [78, 0.5],
  [76, 0.5],
  [74, 1],
  [71, 1],
  [76, 1],
  [79, 1],
  [71, 1],
  [76, 1],
  [73, 1],
  [74, 0.5],
  [76, 2.5],
]

const BAR = 16

/** A phrase cut into full bars; a note over a bar line or of no single length is tied. */
function bars(phrase: Phrase, octave = 0): NoteEvent[][] {
  const out: NoteEvent[][] = [[]]
  let used = 0
  for (const [pitch, beats] of phrase) {
    let ticks = beats * 4
    while (ticks > 0) {
      if (used === BAR) {
        out.push([])
        used = 0
      }
      const take = Math.min(ticks, BAR - used)
      const pieces = fillTicks(take)
      pieces.forEach((dur, i) => {
        const last = i === pieces.length - 1 && take === ticks
        out
          .at(-1)!
          .push(
            pitch === null
              ? { pitch: null, dur }
              : { pitch: pitch + octave, dur, ...(last ? {} : { tie: true as const }) },
          )
      })
      used += take
      ticks -= take
    }
  }
  return out
}

const chordBars = (symbols: (string | [string, string] | null)[]): Bar[] =>
  symbols.map((s) => ({
    ...(s === null
      ? {}
      : {
          chords:
            typeof s === 'string'
              ? [{ beat: 1, symbol: s }]
              : [
                  { beat: 1, symbol: s[0] },
                  { beat: 3, symbol: s[1] },
                ],
        }),
    notes: {},
  }))

const withNotes = (target: Bar[], track: string, notes: NoteEvent[][]) =>
  notes.forEach((events, i) => (target[i]!.notes[track] = events))

const busyKick = { role: 'drums' as const, steps: drumSteps(16, { 0: 1, 8: 1, 10: 0.636 }) }

const intro: Section = {
  id: 'intro',
  name: 'Intro',
  bars: chordBars(['D', 'G']),
  patterns: { bass: null, kick: null, snare: null, hat: null },
}
const a: Section = {
  id: 'a',
  name: 'A',
  bars: chordBars(['D', 'A', 'Bm', 'F#m', 'G', 'D', 'G', 'A']),
}
withNotes(a.bars, 'melody', bars([...MEL_A, ...MEL_A_END1]))
const b: Section = {
  id: 'b',
  name: 'B',
  bars: chordBars(['Bm', 'G', 'D', 'A', 'Bm', 'G', 'Em', 'A']),
  patterns: { kick: busyKick },
}
withNotes(b.bars, 'melody', bars(MEL_B))
const a2: Section = {
  id: 'a2',
  name: "A'",
  bars: chordBars(['D', 'A', 'Bm', 'F#m', 'G', 'D', ['G', 'A'], 'D', null]),
  patterns: { kick: busyKick },
}
withNotes(a2.bars, 'melody', bars([...MEL_A, ...MEL_A_END2]))
withNotes(a2.bars, 'low', bars([...MEL_A, ...MEL_A_END2], -12))
// the ending: pad and arpeggio only, with one kick on the last chord
a2.bars[7]!.patterns = {
  bass: null,
  snare: null,
  hat: null,
  kick: { role: 'drums', steps: drumSteps(16, { 0: 0.909 }) },
}
a2.bars[8]!.patterns = { bass: null, kick: null, snare: null, hat: null }

const [melody, ...auto] = defaultTracks()
const doc: MusicDoc = {
  format: 'gladmusic',
  schema: 2,
  meta: { title: '晨光 Morning Light', authors: [{ name: 'GladOffice', role: 'composer' }] },
  global: { bpm: 96, key: 'D major', timeSig: [4, 4] },
  seed: 7,
  sections: [intro, a, b, a2],
  form: ['intro', 'a', 'b', 'a2'],
  tracks: [
    melody!,
    {
      id: 'low',
      name: 'Low melody',
      kind: 'notes',
      instrument: { preset: 'epiano', params: defaultParams('epiano') },
      mix: defaultMix({ gainDb: -18.42, reverbSend: 0.45 }),
    },
    ...auto,
  ],
  master: defaultMaster(),
}

const target = fileURLToPath(
  new URL('../../../fixtures/music/morning-light.gladmusic', import.meta.url),
)
mkdirSync(dirname(target), { recursive: true })
writeFileSync(target, serializeText(doc))
console.log(`wrote ${target}`)
