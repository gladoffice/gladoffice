// SPDX-License-Identifier: Apache-2.0
/**
 * The harmless-deviation rule (docs/spec/music.md, Classical and public-domain imports;
 * owner-delegated rule, 2026-10-24): every allowlisted kind is proved harmless by a
 * source that produces it and the same source without the feature behind it, which must
 * play the same pitches at the same onsets for the same durations.
 */
import { describe, expect, it } from 'vitest'
import { arrange } from '../src/arrange'
import { importMidi } from '../src/interchange/midi'
import { importMusicXml } from '../src/interchange/musicxml'
import { restoreInstrument } from '../src/interchange/musicxml-restore'
import {
  HARMLESS,
  HARMLESS_MARKS_RULE,
  HARMLESS_RULE,
  PLAYBACK_RULE,
  RESIDUE_RULE,
  explainHarmless,
  harmlessEntry,
  type ImportResult,
  type InterchangeNote,
} from '../src/interchange/report'
import type { MusicDoc } from '../src/model'

const xml = (body: string, attributes = '') =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${attributes}</attributes>${body}</measure></part></score-partwise>`
const q = (step: string, extra = '', attrs = '', octave = 4) =>
  `<note${attrs}><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>12</duration><type>quarter</type>${extra}</note>`
const rest = (duration = 12) => `<note><rest/><duration>${duration}</duration></note>`
const dynamic = (mark: string, extra = '') =>
  `<direction><direction-type><dynamics><${mark}/></dynamics></direction-type>${extra}</direction>`

/** A Standard MIDI File, format 0, PPQ 480: one middle C quarter and the given metas. */
function midi(metas: [number, string][]): Uint8Array {
  const bytes: number[] = []
  for (const [type, text] of metas) bytes.push(0, 0xff, type, text.length, ...Buffer.from(text))
  bytes.push(0, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0, 0, 0xff, 0x2f, 0)
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0]
  const length = [24, 16, 8, 0].map((s) => (bytes.length >> s) & 255)
  return new Uint8Array([...header, 0x4d, 0x54, 0x72, 0x6b, ...length, ...bytes])
}

/** What sounds: every note's pitch, onset and duration (beats), in order. */
const sounding = (doc: MusicDoc) =>
  arrange(doc)
    .tracks.flatMap((t) =>
      t.events.flatMap((e) => e.pitches.map((p) => [p, +e.start.toFixed(9), +e.dur.toFixed(9)])),
    )
    .sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]!)

const four = q('C') + q('D') + q('E') + q('F')
const words = (text: string, extra = '') =>
  `<direction><direction-type><words>${text}</words></direction-type>${extra}</direction>`
/** Two parts of one measure each, as `xml` writes one. */
const twoParts = (a: string, b: string) =>
  xml(a)
    .replace(
      '</part></score-partwise>',
      `</part><part id="P2"><measure number="1"><attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${b}</measure></part></score-partwise>`,
    )
    .replace(
      '</part-list>',
      '<score-part id="P2"><part-name>Part 2</part-name></score-part></part-list>',
    )
const technical = (marks: string) => `<notations><technical>${marks}</technical></notations>`
/** A pair whose first source writes each of `notations` on a note of its own. */
const marked = (id: string, notations: string[]) => ({
  [id]: async (): Promise<[ImportResult, ImportResult]> => [
    await importMusicXml(
      xml(['C', 'D', 'E', 'F'].map((step, i) => q(step, notations[i % notations.length])).join('')),
    ),
    await importMusicXml(xml(q('C') + q('D') + q('E') + q('F'))),
  ],
})

/** For each allowlisted kind: a source that produces it, and the same without its feature. */
const PAIRS: Record<string, () => Promise<[ImportResult, ImportResult]>> = {
  'velocity-clamped': async () => [
    await importMusicXml(xml(q('C', '', ' dynamics="150"') + q('D') + q('E') + q('F'))),
    await importMusicXml(xml(q('C') + q('D') + q('E') + q('F'))),
  ],
  // a second voice ends early under a full first one (a measure that ends early in every
  // part is a short bar instead: MusicXML, Implicit)
  'underfull-voice': async () => {
    const two = (tail: string) =>
      q('C') +
      q('D') +
      q('E') +
      q('F') +
      '<backup><duration>48</duration></backup>' +
      q('E', '<voice>2</voice>') +
      q('F', '<voice>2</voice>') +
      q('G', '<voice>2</voice>') +
      tail
    return [
      await importMusicXml(xml(two(''))),
      await importMusicXml(xml(two('<note><rest/><duration>12</duration><voice>2</voice></note>'))),
    ]
  },
  'voice-gap': async () => [
    await importMusicXml(
      xml(q('C') + '<forward><duration>12</duration></forward>' + q('E') + q('F')),
    ),
    await importMusicXml(xml(q('C') + rest() + q('E') + q('F'))),
  ],
  transposing: async () => [
    // a player who takes up a B-flat clarinet after the first note writes E for the D it sounds
    await importMusicXml(
      xml(
        q('C') +
          '<attributes><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>' +
          q('E') +
          q('F', '<accidental>sharp</accidental>').replace(
            '<step>F</step>',
            '<step>F</step><alter>1</alter>',
          ) +
          q('G'),
      ),
    ),
    await importMusicXml(xml(q('C') + q('D') + q('E') + q('F'))),
  ],
  fingering: async () => [
    await importMusicXml(
      xml(
        q('C', '<notations><technical><fingering>1</fingering></technical></notations>') +
          q('D') +
          q('E') +
          q('F'),
      ),
    ),
    await importMusicXml(xml(q('C') + q('D') + q('E') + q('F'))),
  ],
  'midi-meta': async () => [
    importMidi(
      midi([
        [0x01, 'text'],
        [0x02, '(c)'],
        [0x04, 'Piano'],
        [0x05, 'la'],
        [0x06, 'A'],
        [0x07, 'cue'],
      ]),
    ),
    importMidi(midi([])),
  ],
  'sound-dynamics': async () => [
    await importMusicXml(
      xml(dynamic('f', '<sound dynamics="40"/>') + q('C') + q('D') + q('E') + q('F')),
    ),
    await importMusicXml(xml(dynamic('f') + q('C') + q('D') + q('E') + q('F'))),
  ],
  ...marked('bowing', [technical('<up-bow/>'), technical('<down-bow/>')]),
  ...marked('breath', [
    '<notations><articulations><breath-mark/></articulations></notations>',
    '<notations><articulations><caesura/></articulations></notations>',
  ]),
  ...marked('string-fingering', [technical('<string>2</string><fret>3</fret><pluck>p</pluck>')]),
  ...marked('non-arpeggiate', ['<notations><non-arpeggiate type="bottom"/></notations>']),
  'instrument-restored': async () => {
    const on = (name: string, program: number) =>
      xml(q('C') + q('E') + q('G') + q('C', '', '', 5)).replace(
        '<part-name>Part</part-name>',
        `<part-name>${name}</part-name><score-instrument id="P1-I1"><instrument-name>${name}</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-program>${program}</midi-program></midi-instrument>`,
      )
    const restored = restoreInstrument(on('Harp', 47), 'P1', 'harpsichord')
    const withIt = await importMusicXml(restored.text)
    expect(withIt.doc.tracks[0]!.instrument.preset).toBe('harpsichord')
    return [
      { ...withIt, report: [...withIt.report, restored.note] },
      await importMusicXml(on('Harpsichord', 7)),
    ]
  },
  'colliding-marks': async () => [
    await importMusicXml(xml(dynamic('p') + dynamic('f') + four)),
    await importMusicXml(xml(dynamic('f') + four)),
  ],
  'level-and-accent': async () => [
    await importMusicXml(xml(dynamic('p') + dynamic('sf') + four)),
    await importMusicXml(xml(dynamic('p') + four)),
  ],
  'conflicting-tempo': async () => [
    await importMusicXml(
      twoParts(
        words('A', '<sound tempo="100"/>') + four,
        words('B', '<sound tempo="120"/>') + four,
      ),
    ),
    await importMusicXml(twoParts(words('A', '<sound tempo="100"/>') + four, words('B') + four)),
  ],
  'second-ramp': async () => [
    await importMusicXml(xml(words('rit.') + q('C') + words('accel.') + q('D') + q('E') + q('F'))),
    await importMusicXml(xml(words('rit.') + q('C') + q('D') + q('E') + q('F'))),
  ],
  'metronome-relation': async () => [
    await importMusicXml(
      xml(
        '<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit>half</beat-unit></metronome></direction-type></direction>' +
          four,
      ),
    ),
    await importMusicXml(xml(four)),
  ],
  'barline-fermata': async () => [
    await importMusicXml(xml(four + '<barline location="right"><fermata/></barline>')),
    await importMusicXml(xml(four)),
  ],
  'cue-silent': async () => [
    await importMusicXml(
      xml(
        q('C') +
          '<note><cue/><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><type>quarter</type></note>' +
          q('E') +
          q('F'),
      ),
    ),
    await importMusicXml(xml(q('C') + rest() + q('E') + q('F'))),
  ],
  'slur-no-stop': async () => [
    await importMusicXml(
      xml(
        q('C', '<notations><slur type="start" number="1"/></notations>') + q('D') + q('E') + q('F'),
      ),
    ),
    await importMusicXml(xml(four)),
  ],
  'hairpin-closed': async () => [
    await importMusicXml(
      xml(
        q('C') +
          q('D') +
          '<direction><direction-type><wedge type="diminuendo"/></direction-type></direction>' +
          q('E') +
          q('F'),
      ),
    ),
    await importMusicXml(xml(four)),
  ],
  'direction-after-end': async () => [
    await importMusicXml(xml(four + dynamic('p'))),
    await importMusicXml(xml(four)),
  ],
  'figured-bass': async () => [
    await importMusicXml(
      xml(
        '<figured-bass><figure><figure-number>6</figure-number></figure></figured-bass>' +
          q('C') +
          q('D') +
          q('E') +
          q('F'),
      ),
    ),
    await importMusicXml(xml(q('C') + q('D') + q('E') + q('F'))),
  ],
  bracket: async () => [
    await importMusicXml(
      xml(
        '<direction><direction-type><bracket type="start" line-end="down"/></direction-type></direction>' +
          q('C') +
          q('D') +
          '<direction><direction-type><bracket type="stop" line-end="down"/></direction-type></direction>' +
          q('E') +
          q('F'),
      ),
    ),
    await importMusicXml(xml(q('C') + q('D') + q('E') + q('F'))),
  ],
  'direction-moved': async () => [
    // a dynamic and words half-way through a note, moved to the next note
    await importMusicXml(
      xml(
        q('C') +
          dynamic('p', '<offset>-6</offset>') +
          '<direction><direction-type><words>dolce</words></direction-type><offset>-6</offset></direction>' +
          q('D') +
          q('E') +
          q('F'),
      ),
    ),
    await importMusicXml(xml(q('C') + q('D') + q('E') + q('F'))),
  ],
  // the classical residue rules R2, R3 and R5 (owner decision, 2026-12-18)
  'trill-line-over-note': async () => {
    const trill = (line: string) =>
      `<notations><ornaments><trill-mark/>${line}</ornaments></notations>`
    return [
      await importMusicXml(
        xml(
          q('C', trill('<wavy-line type="start"/>')) +
            q('D') +
            q('E', '<notations><ornaments><wavy-line type="stop"/></ornaments></notations>') +
            q('F'),
        ),
      ),
      await importMusicXml(xml(q('C', trill('')) + q('D') + q('E') + q('F'))),
    ]
  },
  'technique-moved': async () => [
    await importMusicXml(xml(q('C') + words('pizz.', '<offset>-6</offset>') + q('D') + q('E'))),
    await importMusicXml(xml(q('C') + words('pizz.') + q('D') + q('E'))),
  ],
  'colliding-tech': async () => [
    await importMusicXml(xml(words('pizz.') + words('arco') + four)),
    await importMusicXml(xml(words('arco') + four)),
  ],
  'simultaneous-hairpins': async () => {
    const two = (types: string[]) =>
      `<direction>${types.map((t) => `<direction-type><wedge type="${t}"/></direction-type>`).join('')}</direction>`
    return [
      await importMusicXml(xml(two(['crescendo', 'diminuendo']) + q('C') + two(['stop']) + q('D'))),
      await importMusicXml(xml(two(['diminuendo']) + q('C') + two(['stop']) + q('D'))),
    ]
  },
  'niente-hairpin': async () => {
    const swell = (niente: string) =>
      `<direction><direction-type><wedge type="crescendo"${niente}/></direction-type></direction>${q('C')}${q('D')}<direction><direction-type><wedge type="stop"/></direction-type></direction>${q('E')}`
    return [await importMusicXml(xml(swell(' niente="yes"'))), await importMusicXml(xml(swell('')))]
  },
  'ramp-amount-limited': async () => {
    const fast = words('Presto', '<sound tempo="280"/>')
    return [
      await importMusicXml(xml(fast + q('C') + words('accel.') + q('D') + q('E'))),
      await importMusicXml(xml(fast + q('C') + q('D') + q('E'))),
    ]
  },
  'unplayed-kept': async () => {
    const lyric = (body: string) => `<lyric number="1">${body}</lyric>`
    const withIt = await importMusicXml(
      xml(
        q(
          'C',
          '<notations><articulations><soft-accent/><other-articulation>x</other-articulation></articulations><other-notation type="single">x</other-notation><technical><open/></technical><slide type="start" number="1"/></notations>' +
            lyric('<text>a</text>') +
            lyric('<text>b</text>'),
        ) +
          '<direction><direction-type><other-direction>y</other-direction></direction-type><sound><play><mute>on</mute></play><instrument-change id="P1-I1"><instrument-sound>strings.violin</instrument-sound></instrument-change></sound></direction>' +
          q(
            'D',
            '<notations><slide type="stop" number="1"/><ornaments><trill-mark/><inverted-mordent/></ornaments></notations>' +
              lyric('<syllabic>single</syllabic>'),
          ) +
          words('♭') +
          q('E', lyric('<extend type="stop"/>')) +
          `<note><rest/><duration>12</duration>${lyric('<text>c</text>')}</note>`,
      ),
    )
    // every kind the entry names is reported kept by this one source
    const kinds = withIt.report.filter((n) => harmlessEntry(n)?.id === 'unplayed-kept')
    expect(new Set(kinds.map((n) => n.what)).size).toBe(14)
    return [
      withIt,
      await importMusicXml(
        xml(
          q('C', lyric('<text>a</text>')) +
            q('D', '<notations><ornaments><trill-mark/></ornaments></notations>') +
            q('E') +
            rest(),
        ),
      ),
    ]
  },
  'hairpin-last-event': async () => [
    await importMusicXml(
      xml(
        q('C') +
          q('D') +
          q('E') +
          '<direction><direction-type><wedge type="diminuendo"/></direction-type></direction>' +
          q('F'),
      ),
    ),
    await importMusicXml(xml(four)),
  ],
}

describe('harmless deviations', () => {
  it('music import explains only harmless deviations by rule', async () => {
    // every allowlisted kind has its proof; a kind added without one fails here
    expect(Object.keys(PAIRS).sort()).toEqual(HARMLESS.map((h) => h.id).sort())
    for (const entry of HARMLESS) {
      const [withIt, without] = await PAIRS[entry.id]!()
      const produced = withIt.report.filter((n) => harmlessEntry(n)?.id === entry.id)
      expect(produced.length, `${entry.id} is produced`).toBeGreaterThan(0)
      expect(
        without.report.filter((n) => harmlessEntry(n)?.id === entry.id),
        `${entry.id} is absent without its feature`,
      ).toEqual([])
      expect(sounding(withIt.doc), `${entry.id} sounds the same`).toEqual(sounding(without.doc))
    }
    // the rule fills `explained` for those kinds only, and keeps a person's explanation
    const report: InterchangeNote[] = [
      { kind: 'dropped', part: 'P', measure: 3, what: 'fingering' },
      {
        kind: 'approximated',
        part: 'P',
        measure: 4,
        what: '[measure X1] voice gap filled with rests',
      },
      { kind: 'dropped', part: 'P', what: 'MIDI meta event 0x54 is not represented' },
      {
        kind: 'approximated',
        part: 'P',
        what: 'pedal mark moved to nearest following voice event',
      },
      {
        kind: 'approximated',
        part: 'P',
        what: 'ornament accidental moved to nearest following voice event',
      },
      { kind: 'approximated', part: 'P', what: 'rit./accel. in a bar that already has one' },
      { kind: 'dropped', part: 'P', what: 'fingering', explained: 'checked by a person' },
      { kind: 'dropped', part: 'P', measure: 2, what: 'caesura' },
      { kind: 'dropped', part: 'P', what: 'detached-legato' },
      // a written duration the importer changed can be a wrong note: never by rule
      {
        kind: 'approximated',
        part: 'P',
        what: 'overfull measure lengthened to 240 ticks to keep its notes',
      },
      // R3 covers a mark only when kept; detached-legato, R1 and R4 wait for the owner
      { kind: 'kept', part: 'P', what: 'soft-accent' },
      { kind: 'dropped', part: 'P', what: 'soft-accent' },
      { kind: 'kept', part: 'P', what: 'detached-legato' },
      { kind: 'kept', part: 'P', what: 'harmonic' },
      {
        kind: 'approximated',
        part: 'P',
        what: 'placeholder note without a notehead silenced; its ornament moved to the sounding note',
      },
    ]
    const explained = explainHarmless(report)
    expect(explained.map((n) => n.explained)).toEqual([
      `harmless by rule: fingering is not sound (${HARMLESS_RULE})`,
      `harmless by rule: rests fill a gap between notes (${HARMLESS_RULE})`,
      undefined,
      undefined,
      undefined,
      `harmless by rule: a second rit. or accel. in one bar: the bar's first plays (${PLAYBACK_RULE})`,
      'checked by a person',
      `harmless by rule: a breath mark or caesura takes no written time (${HARMLESS_MARKS_RULE})`,
      undefined,
      undefined,
      `harmless by rule: a mark kept in the score that does not play (${RESIDUE_RULE})`,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })
})
