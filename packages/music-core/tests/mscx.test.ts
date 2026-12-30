// SPDX-License-Identifier: Apache-2.0
/** MuseScore files (docs/spec/music/interchange.md, MuseScore). */
import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { importMusicXml } from '../src/interchange/musicxml'
import { eventPitches, type MusicDoc } from '../src/model'
import { parseKey, pitchName } from '../src/theory'

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/musicxml/openscore/${name}`, import.meta.url)))
interface Part {
  name?: string
  instrument?: string
  staves?: string[][]
}
/** A file of parts, each with its staves' measures as they stand in the XML. */
function mscx(parts: Part[], version = '4.60'): string {
  let id = 0
  const staves: string[] = []
  const heads = parts.map(({ name = 'Part', instrument = '', staves: bars = [] }) => {
    const own = bars.map((measures) => {
      staves.push(
        `<Staff id="${++id}">${measures.map((m) => `<Measure>${m}</Measure>`).join('')}</Staff>`,
      )
      return '<Staff><StaffType group="pitched"/></Staff>'
    })
    return `<Part>${own.join('')}<trackName>${name}</trackName><Instrument><longName>${name}</longName>${instrument}</Instrument></Part>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<museScore version="${version}"><Score><metaTag name="workTitle">Test</metaTag>${heads.join('')}${staves.join('')}</Score></museScore>`
}
const time = (n: number, d: number) => `<TimeSig><sigN>${n}</sigN><sigD>${d}</sigD></TimeSig>`
const note = (pitch: number, tpc: number, more = '') =>
  `<Note>${more}<pitch>${pitch}</pitch><tpc>${tpc}</tpc></Note>`
const chord = (type: string, notes: string, more = '') =>
  `<Chord>${more}<durationType>${type}</durationType>${notes}</Chord>`
/** a line's start or end, so many bars and a part of one away */
const line = (type: string, end: 'next' | 'prev', bars: number, part = '', body = '') =>
  `<Spanner type="${type}">${body && `<${type}>${body}</${type}>`}<${end}><location>${bars ? `<measures>${bars}</measures>` : ''}${part && `<fractions>${part}</fractions>`}</location></${end}></Spanner>`
const voice = (...items: string[]) => `<voice>${items.join('')}</voice>`

const read = async (parts: Part[], version?: string) => importMusicXml(mscx(parts, version))
const bars = (doc: MusicDoc, track = 0) =>
  doc.sections[0]!.bars.map((bar) => bar.notes[doc.tracks[track]!.id] ?? [])
const pitches = (doc: MusicDoc, track = 0) =>
  bars(doc, track).map((bar) => bar.flatMap((e) => (e.pitch === null ? [] : [eventPitches(e)])))

describe('a MuseScore file', () => {
  it.each(['lc6019054', 'lc6486443'])(
    '%s has the notes, names and words of the MusicXML its publisher made of it',
    async (name) => {
      const mine = await importMusicXml(fixture(`${name}.mscz`), { defaultMix: false })
      const theirs = await importMusicXml(fixture(`${name}.mxl`), { defaultMix: false })
      const notes = (doc: MusicDoc) =>
        doc.sections[0]!.bars.map((bar) =>
          doc.tracks.map((t) =>
            (bar.notes[t.id] ?? []).map((e) => [
              e.pitch,
              e.chord,
              e.dur,
              e.tuplet,
              e.tie,
              e.voice,
              e.spelled,
              e.lyric?.map((l) => l.text),
            ]),
          ),
        )
      expect(notes(mine.doc)).toEqual(notes(theirs.doc))
      const head = ({ tracks, global, sections }: MusicDoc) => [
        tracks.map((t) => t.name),
        global.key,
        global.timeSig,
        sections[0]!.bars.map((b) => [b.key, b.timeSig, b.repeatStart, b.repeatEnd, b.ending]),
      ]
      expect(head(mine.doc)).toEqual(head(theirs.doc))
      expect(mine.doc.meta.title).toBe(theirs.doc.meta.title)
    },
  )

  it('reads voices, tuplets, ties, slurs, dynamics, words and lyrics', async () => {
    const { doc } = await read([
      {
        name: 'Voice',
        staves: [
          [
            voice(
              '<KeySig><concertKey>2</concertKey></KeySig>',
              time(2, 4),
              '<Dynamic><subtype>other-dynamics</subtype><text>sempre <sym>dynamicPiano</sym></text></Dynamic>',
              '<Tuplet><normalNotes>2</normalNotes><actualNotes>3</actualNotes><baseNote>eighth</baseNote></Tuplet>',
              chord(
                'eighth',
                note(62, 16),
                line('Slur', 'next', 0, '1/6', '<up>up</up>') +
                  '<Lyrics><syllabic>begin</syllabic><text>ne<sym>lyricsElision</sym>a</text></Lyrics>',
              ),
              chord('eighth', note(64, 18)),
              chord('eighth', note(66, 20), line('Slur', 'prev', 0, '-1/6')),
              '<endTuplet/>',
              chord('quarter', note(69, 17, line('Tie', 'next', 0, '1/4', '<up>up</up>'))),
            ) +
              voice(
                '<location><fractions>1/4</fractions></location>',
                chord('quarter', note(62, 16)),
              ),
            voice(
              '<StaffText><text>molto <b>dolce</b></text></StaffText>',
              chord('half', note(69, 17, line('Tie', 'prev', 0, '-1/4'))),
            ),
          ],
        ],
      },
    ])
    expect(doc.global).toMatchObject({ key: 'D major', timeSig: [2, 4] })
    const [first, second] = bars(doc)
    const one = first!.filter((e) => (e.voice ?? 1) === 1)
    expect(one.map((e) => e.pitch)).toEqual([62, 64, 66, 69])
    expect(one[0]).toMatchObject({
      tuplet: { n: 3, m: 2 },
      slur: { start: [1] },
      dyn: 'p',
      words: ['sempre'],
      lyric: [{ text: 'ne‿a' }],
    })
    expect(one[2]!.slur).toEqual({ end: [1] })
    expect(one[3]!.tie).toBe(true)
    expect(first!.filter((e) => e.voice === 2).map((e) => e.pitch)).toEqual([null, 62])
    expect(second![0]).toMatchObject({ pitch: 69, words: ['molto dolce'] })
  })

  it('a note under an octave line sounds that octave away', async () => {
    const { doc } = await read([
      {
        staves: [
          [
            voice(
              time(4, 4),
              chord('half', note(72, 14)),
              line('Ottava', 'next', 0, '1/2', '<subtype>8va</subtype>'),
              chord('half', note(74, 16)),
            ),
            voice(line('Ottava', 'prev', -1, '1/2'), chord('whole', note(76, 18))),
          ],
        ],
      },
    ])
    expect(pitches(doc)).toEqual([[[72], [86]], [[76]]])
  })

  it('a transposing part keeps the pitches that sound and is written for its player', async () => {
    const { doc } = await read([
      {
        name: 'Clarinet',
        instrument:
          '<transposeDiatonic>-1</transposeDiatonic><transposeChromatic>-2</transposeChromatic>',
        staves: [[voice(time(4, 4), chord('half', note(70, 12)), chord('half', note(66, 20)))]],
      },
      { name: 'Flute', staves: [[voice(chord('whole', note(72, 14)))]] },
    ])
    expect(pitches(doc)).toEqual([[[70], [66]]])
    expect(doc.tracks[0]).toMatchObject({ transpose: -2 })
    const key = parseKey(doc.global.key)!
    expect(bars(doc)[0]!.map((e) => pitchName(e.pitch!, key, e.spelled))).toEqual(['Bb4', 'F#4'])
  })

  it('grace notes stand before their note, those after it in the order they are played', async () => {
    const { doc } = await read([
      {
        staves: [
          [
            voice(
              time(4, 4),
              chord('eighth', note(71, 19), '<acciaccatura/>'),
              // those after a note stand before it too, the last one first
              chord('16th', note(74, 16), '<grace16after/>'),
              chord('16th', note(73, 21), '<grace16after/>'),
              chord('half', note(72, 14)),
              chord('half', note(76, 18)),
            ),
          ],
        ],
      },
    ])
    expect(pitches(doc)[0]!.flat()).toEqual([71, 72, 73, 74, 76])
    expect(bars(doc)[0]!.map((e) => !!e.grace)).toEqual([true, false, true, true, false])
  })

  it('leaves out what the page hides, and says so', async () => {
    const hidden = '<visible>0</visible>'
    const { doc, report } = await read([
      {
        staves: [
          [
            voice(
              time(2, 4),
              chord('quarter', note(60, 14) + note(64, 18, hidden)),
              chord(
                'quarter',
                note(62, 16),
                `<Articulation><subtype>articStaccatoAbove</subtype>${hidden}</Articulation>`,
              ),
            ),
          ],
        ],
      },
    ])
    expect(pitches(doc)).toEqual([[[60], [62]]])
    expect(bars(doc)[0]![1]!.art).toBeUndefined()
    expect(report.map((r) => r.what)).toEqual(
      expect.arrayContaining(['hidden note', 'hidden articStaccatoAbove']),
    )
  })

  it('reads a drum part, a pickup, repeats with endings and a jump', async () => {
    const drums =
      '<useDrumset>1</useDrumset><Drum pitch="38"><name>Acoustic Snare</name></Drum><Drum pitch="36"><name>Bass Drum 1</name></Drum>'
    const beat = (n: number) => Array.from({ length: n }, () => chord('quarter', note(60, 14)))
    const strike = voice(chord('half', note(36, 14)), chord('half', note(38, 16)))
    const volta = (numbers: string) =>
      line(
        'Volta',
        'next',
        1,
        '',
        `<endings>${numbers}</endings><beginText>${numbers}.</beginText>`,
      )
    const file = mscx([
      {
        name: 'Voice',
        staves: [
          [
            voice(time(4, 4), ...beat(1)),
            `<startRepeat/>${voice(...beat(4))}`,
            `<endRepeat>2</endRepeat>${voice(volta('1'), ...beat(4))}`,
            `${voice(volta('2'), ...beat(4))}`,
            `<Jump><text>D.C. al Fine</text><jumpTo>start</jumpTo><playUntil>fine</playUntil></Jump>${voice(...beat(4))}`,
          ],
        ],
      },
      {
        name: 'Drums',
        instrument: drums,
        staves: [[voice(chord('quarter', note(36, 14))), strike, strike, strike, strike]],
      },
    ]).replaceAll('<Measure><voice><TimeSig>', '<Measure len="1/4"><voice><TimeSig>')
    const { doc } = await importMusicXml(file)
    const [pickup, start, first, second, last] = doc.sections[0]!.bars
    expect(pickup!.partial).toBe(48)
    expect(start!.repeatStart).toBe(true)
    expect(first).toMatchObject({ ending: [1], repeatEnd: 2 })
    expect(second!.ending).toEqual([2])
    expect(last!.jump).toBe('dc')
    const kit = doc.tracks.slice(1)
    expect(kit.map((t) => t.instrument.preset).sort()).toEqual(['kickDrum', 'snareDrum'])
    for (const track of kit)
      expect(start!.notes[track.id]!.filter((e) => e.pitch !== null)).toHaveLength(1)
  })

  it('keeps a staff’s own meter in the bar’s time, and the bars past a shorter first staff', async () => {
    const own =
      '<TimeSig><sigN>12</sigN><sigD>8</sigD><stretchN>3</stretchN><stretchD>2</stretchD></TimeSig>'
    const eighths = Array.from({ length: 12 }, () => chord('eighth', note(60, 14)))
    const file = mscx([
      { name: 'Flute', staves: [[voice(time(4, 4), chord('whole', note(72, 14)))]] },
      { name: 'Viola', staves: [[voice(own, ...eighths), voice(...eighths)]] },
    ])
    const { doc, report } = await importMusicXml(file)
    const bars = doc.sections[0]!.bars
    expect(bars).toHaveLength(2)
    expect(doc.global.timeSig).toEqual([4, 4])
    expect(bars.map((b) => b.timeSig)).toEqual([undefined, undefined])
    const viola = bars[0]!.notes[doc.tracks[1]!.id]!
    expect(viola.filter((n) => n.tuplet).map((n) => n.tuplet)).toEqual(
      Array(4).fill({ n: 3, m: 2, unit: 8 }),
    )
    expect(report.map((r) => r.what)).toContain("the staff's own meter 12/8 written as tuplets")
  })
  it('a staff’s own meter alone tells the bar’s, and its start later changes nothing', async () => {
    const own = (n: number, d: number, stretchN: number, stretchD: number) =>
      time(n, d).replace(
        '</TimeSig>',
        `<stretchN>${stretchN}</stretchN><stretchD>${stretchD}</stretchD></TimeSig>`,
      )
    const whole = chord('whole', note(72, 14))
    const eighths = Array.from({ length: 12 }, () => chord('eighth', note(60, 14)))
    const alone = await read([{ staves: [[voice(own(12, 8, 3, 2), ...eighths)]] }])
    expect(alone.doc.global.timeSig).toEqual([4, 4])
    const later = await read([
      { name: 'Flute', staves: [[voice(time(4, 4), whole)]] },
      { name: 'Viola', staves: [[voice(time(4, 4), whole), voice(own(12, 8, 3, 2), ...eighths)]] },
    ])
    expect(later.doc.global.timeSig).toEqual([4, 4])
    expect(later.doc.sections[0]!.bars.map((b) => b.timeSig)).toEqual([undefined, undefined])
  })
  it('a rit. ends where its line ends, beside the dashes of a crescendo', async () => {
    const whole = chord('whole', note(60, 14))
    const rit = (bars: number) =>
      line(
        'GradualTempoChange',
        'next',
        bars,
        '',
        '<tempoChangeFactor>0.5</tempoChangeFactor><beginText>rit.</beginText>',
      )
    const song = async (...measures: string[]) => {
      const { doc } = await read([{ staves: [measures] }])
      return { bars: doc.sections[0]!.bars, notes: bars(doc) }
    }
    const tempo = '<Tempo><tempo>2</tempo></Tempo>'
    const one = await song(
      voice(time(4, 4), tempo, whole),
      voice(rit(1), whole),
      voice(line('GradualTempoChange', 'prev', -1), whole),
      voice(whole),
    )
    expect(one.bars[1]!.ramp).toEqual({ bpm: 60, bars: 1 })
    // a line that ends with the song's last bar
    const last = await song(
      voice(time(4, 4), tempo, whole),
      voice(rit(2), whole),
      voice(whole, line('GradualTempoChange', 'prev', -1, '-4/4')),
    )
    expect(last.bars[1]!.ramp).toEqual({ bpm: 60, bars: 2 })
    const both = await song(
      voice(
        time(4, 4),
        tempo,
        line('HairPin', 'next', 3, '', '<subtype>2</subtype><beginText>cresc.</beginText>'),
        rit(1),
        whole,
      ),
      voice(line('GradualTempoChange', 'prev', -1), whole),
      voice(whole),
      voice(line('HairPin', 'prev', -3), whole),
    )
    expect(both.bars[0]!.ramp).toEqual({ bpm: 60, bars: 1 })
    expect(both.notes.map((bar) => bar[0]!.hairpin)).toEqual(['cresc', undefined, undefined, 'end'])
  })
  it('leaves a small silent note out of a chord that sounds', async () => {
    const more = '<small>1</small><play>0</play>'
    const { doc, report } = await read([
      { staves: [[voice(time(4, 4), chord('whole', note(60, 14) + note(67, 15, more)))]] },
    ])
    expect(pitches(doc)).toEqual([[[60]]])
    expect(report.map((r) => r.what)).toContain('cue note of a chord left out')
  })
  it('leaves out cue notes and says which silent notes it plays', async () => {
    const silent = (pitch: number) => note(pitch, 14).replace('</Note>', '<play>0</play></Note>')
    const { doc, report } = await importMusicXml(
      mscx([
        {
          name: 'Voice',
          staves: [
            [
              voice(
                time(4, 4),
                chord('half', silent(60)).replace('<Chord>', '<Chord><small>1</small>'),
                chord('half', silent(60)),
              ),
            ],
          ],
        },
      ]),
    )
    const notes = doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!
    expect(notes.map((n) => n.pitch)).toEqual([null, 60])
    expect(report.map((r) => r.what)).toContain('silent note plays')
  })
  it('reads a level written against its words, a rit. as slow as the file says, and the texts it leaves out', async () => {
    const level =
      '<Dynamic><subtype>f</subtype><text><sym>dynamicForte</sym><i>espress.</i></text></Dynamic>'
    const slower = line(
      'GradualTempoChange',
      'next',
      1,
      '',
      '<tempoChangeType>ritardando</tempoChangeType><tempoChangeFactor>0.5</tempoChangeFactor><beginText>rit.</beginText>',
    )
    const whole = chord('whole', note(60, 14))
    const { doc, report } = await importMusicXml(
      mscx([
        {
          name: 'Voice',
          staves: [
            [
              voice(time(4, 4), '<Tempo><tempo>2</tempo></Tempo>', level, whole),
              voice(slower, whole),
              voice(whole),
            ],
          ],
        },
      ]).replace(
        '<Staff id="1"><Measure>',
        '<Staff id="1"><VBox><Text><style>frame</style><text>For Clara</text></Text></VBox><Measure>',
      ),
    )
    const [first, second] = doc.sections[0]!.bars
    expect(first!.notes[doc.tracks[0]!.id]![0]).toMatchObject({ dyn: 'f', words: ['espress.'] })
    expect(second!.ramp!.bpm).toBe(60)
    expect(report.map((r) => r.what)).toContain('text "For Clara"')
  })
  it('opens as a .mscz with the score at its root, not one of its parts', async () => {
    const score = (pitch: number) =>
      strToU8(mscx([{ staves: [[voice(time(4, 4), chord('whole', note(pitch, 14)))]] }]))
    const { doc } = await importMusicXml(
      zipSync({ 'Excerpts/0_Violin.mscx': score(72), 'Score.mscx': score(60) }),
    )
    expect(pitches(doc)).toEqual([[[60]]])
  })

  it('a file of MuseScore 2 is refused with what to do', async () => {
    await expect(
      read([{ staves: [[voice(chord('whole', note(60, 14)))]] }], '2.06'),
    ).rejects.toThrow('Open it in MuseScore 3 or later and save it again')
    await expect(importMusicXml('<museScore version="4.60"></museScore>')).rejects.toThrow(
      'no score in this file',
    )
  })
})

it('a note’s marks are read from each of its notations', async () => {
  const { doc } = await importMusicXml(
    '<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations print-object="no"><fermata/></notations><notations><articulations><staccato/></articulations></notations></note></measure></part></score-partwise>',
  )
  expect([...bars(doc)[0]![0]!.art!].sort()).toEqual(['fermata', 'staccato'])
})
