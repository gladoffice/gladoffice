// SPDX-License-Identifier: Apache-2.0
/**
 * Unmodified CC0 OpenScore Lieder downloads, fetched 2026-10-24:
 * Corona Schröter, An Laura: https://raw.githubusercontent.com/OpenScore/Lieder/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schr%C3%B6ter,_Corona/25_Lieder/03_An_Laura/lc6019054.mxl
 * Franz Schubert, Wandrers Nachtlied, D.768: https://raw.githubusercontent.com/OpenScore/Lieder/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schubert,_Franz/4_Lieder,_Op.96/3_Wandrers_Nachtlied,_D.768/lc6486443.mxl
 * License: https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/LICENSE.txt
 * The project's published MXL files require no offline conversion. Never edit them.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  importMusicXml as importWithMix,
  exportMusicXml,
  musicXmlText,
} from '../src/interchange/musicxml'
import { children, child, number, value } from '../src/interchange/musicxml-xml'
import { readXml } from '../src/interchange/musicxml-xml'
import { markSungParts } from '../src/interchange/musicxml-restore'
import { arrange, playOrder } from '../src/arrange'
import { checkScore } from '../src/check'
import { explainHarmless } from '../src/interchange/report'
import { MAX_BARS, MAX_TRACKS, parseMusicFile, serialize } from '../src/file'
import { withoutParts } from './helpers'
import { trackClef } from '../src/tracks'
import {
  eventPitches,
  newScore,
  sectionContexts,
  timeVoice,
  voiceEvents,
  type MusicDoc,
  type NoteEvent,
} from '../src/model'

/**
 * These tests are about notation, so they import without the default mix (tested in
 * import-mix.test.ts): a round trip then compares notes, not the mix MusicXML cannot carry.
 */
const importMusicXml: typeof importWithMix = (input, options = {}) =>
  importWithMix(input, { defaultMix: false, ...options })
const fixture = (name: string) => readFile(new URL(`./fixtures/musicxml/${name}`, import.meta.url))
const score = (body: string) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Feature study</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`
const attrs =
  '<attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
const note = (extra = '') =>
  `<note><pitch><step>C</step><octave>4</octave></pitch><duration>12</duration><type>quarter</type>${extra}</note>`
/**
 * Export and import again give the score back; the second import reports only what the
 * first did, because kept elements are written as the source wrote them (Kept elements).
 */
async function roundTrip(doc: MusicDoc, first: { kind: string; what: string }[] = []) {
  const exported = exportMusicXml(doc)
  expect(exported.text).toContain('<!DOCTYPE score-partwise PUBLIC')
  expect(exported.report).toEqual([])
  const again = await importMusicXml(exported.text)
  const before = new Set(first.map((r) => `${r.kind} ${r.what}`))
  expect(again.report.filter((r) => !before.has(`${r.kind} ${r.what}`))).toEqual([])
  // MusicXML keeps a grand staff but not its part's name, and cannot tell a chosen clef from
  // a set one: a chosen bass clef comes back set
  const parted = (d: MusicDoc) => d.tracks.map((t) => t.part !== undefined)
  expect(parted(again.doc)).toEqual(parted(doc))
  const set = structuredClone(withoutParts(doc))
  for (const t of set.tracks) {
    const chosen = t.kind === 'notes' && trackClef(doc, t.id)
    if (!t.clef && chosen && chosen !== 'treble' && chosen !== 'percussion') t.clef = chosen
  }
  expect(withoutParts(again.doc)).toEqual(set)
  const twice = await importMusicXml(exportMusicXml(again.doc).text)
  expect(withoutParts(twice.doc)).toEqual(set)
}
const full = (doc: MusicDoc) =>
  expect(checkScore(doc).filter((i) => i.code.startsWith('bar-'))).toEqual([])

describe('MusicXML', () => {
  it('refuses invalid staff counts before expanding a score', async () => {
    for (const count of ['1.5', '0', 'NaN', String(MAX_TRACKS + 1)])
      await expect(
        importMusicXml(
          score(`<measure><attributes><staves>${count}</staves></attributes></measure>`),
        ),
      ).rejects.toThrow(/staves/)
  })

  it('bounds the combined tracks and measures before converting their contents', async () => {
    const measure = `<measure><attributes><staves>${MAX_TRACKS}</staves></attributes></measure>`
    const twoParts = score(measure)
      .replace('</part-list>', '<score-part id="P2"/></part-list>')
      .replace('</score-partwise>', '<part id="P2"><measure/></part></score-partwise>')
    await expect(importMusicXml(twoParts)).rejects.toThrow(/64 tracks/)
    await expect(importMusicXml(score('<measure/>'.repeat(MAX_BARS + 1)))).rejects.toThrow(
      /4096 measures/,
    )
  })

  it('music MusicXML takes a transposing part’s written key as its concert key', async () => {
    const two = (clarinetFifths: number) =>
      `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Clarinet in B♭</part-name></score-part><score-part id="P2"><part-name>Piano</part-name></score-part></part-list>` +
      `<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>${clarinetFifths}</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>` +
      `<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note><note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note></measure></part>` +
      `<part id="P2"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time></attributes>` +
      `<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note><note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note></measure></part></score-partwise>`
    const conflict = "conflicting key; first part's value used"
    // D major written for a B-flat clarinet is C major sounding, as the piano writes it
    const agreeing = await importMusicXml(two(2))
    expect(agreeing.doc.global.key).toBe('C major')
    expect(agreeing.report.map((n) => n.what)).not.toContain(conflict)
    const [clarinet, piano] = agreeing.doc.tracks.map((t) =>
      agreeing.doc.sections[0]!.bars[0]!.notes[t.id]!.map((e) => e.pitch),
    )
    // written D and E sound a whole tone lower: the piano's C and D
    expect(clarinet).toEqual([60, 62])
    expect(piano).toEqual([60, 62])
    // a written C major for that clarinet is B-flat major sounding: a real disagreement
    expect((await importMusicXml(two(0))).report.map((n) => n.what)).toContain(conflict)
  })

  it('music MusicXML keeps a transposing part’s written key, notes and chord symbols', async () => {
    const written = (step: string, alter = 0, octave = 4) =>
      `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch><duration>12</duration><type>quarter</type></note>`
    const { doc, report } = await importMusicXml(
      score(
        `<measure number="1"><attributes><divisions>12</divisions><key><fifths>2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes><harmony><root><root-step>A</root-step><root-alter>1</root-alter></root><kind>minor</kind></harmony>${written('D')}${written('G', 1)}${written('A', -1)}${written('B', 1, 3)}</measure>`,
      ),
    )
    expect(report).toEqual([])
    const events = (d: MusicDoc) => d.sections[0]!.bars[0]!.notes[d.tracks[0]!.id]!
    expect(doc.tracks[0]!.transpose).toBe(-2)
    expect(doc.global.key).toBe('C major')
    expect(events(doc).map((e) => e.pitch)).toEqual([60, 66, 66, 58])
    const { text } = exportMusicXml(doc)
    expect(text).toContain('<fifths>2</fifths>')
    expect(text).toContain('<transpose><chromatic>-2</chromatic></transpose>')
    const pitches = [...text.matchAll(/<step>(.)<\/step>(?:<alter>(-?\d)<\/alter>)?<octave>(\d)</g)]
    expect(pitches.map((m) => [m[1], Number(m[2] ?? 0), Number(m[3])])).toEqual([
      ['D', 0, 4],
      ['G', 1, 4],
      ['A', -1, 4],
      ['B', 1, 3],
    ])
    expect(text).toMatch(/<root-step>A<\/root-step><root-alter>1</)
    const back = (await importMusicXml(text)).doc
    expect(events(back)).toEqual(events(doc))
    expect(back.tracks[0]!.transpose).toBe(-2)
  })

  it('music MusicXML writes a chord symbol’s bass after its added degrees', async () => {
    const { doc, report } = await importMusicXml(
      score(
        `<measure number="1">${attrs}<harmony><root><root-step>C</root-step></root><kind>major-seventh</kind><bass><bass-step>G</bass-step></bass><degree><degree-value>11</degree-value><degree-alter>1</degree-alter><degree-type>add</degree-type></degree></harmony>${note().repeat(4)}</measure>`,
      ),
    )
    expect(report).toEqual([])
    const chords = [{ beat: 1, symbol: 'Cmaj7#11/G' }]
    expect(doc.sections[0]!.bars[0]!.chords).toEqual(chords)
    const back = await importMusicXml(exportMusicXml(doc).text)
    expect(back.doc.sections[0]!.bars[0]!.chords).toEqual(chords)
  })

  it('music MusicXML moves a transposing part’s chord symbols to concert pitch with its notes', async () => {
    const harmony = (root: string, more: string) =>
      `<harmony><root><root-step>${root}</root-step></root>${more}</harmony>`
    const { doc } = await importMusicXml(
      score(
        `<measure number="1"><attributes><divisions>12</divisions><key><fifths>-1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><transpose><chromatic>-2</chromatic></transpose></attributes>${harmony('F', '<kind>major</kind>')}${note().repeat(2)}${harmony('C', '<kind>dominant</kind><bass><bass-step>E</bass-step></bass>')}${note().repeat(2)}</measure>` +
          // a part an octave down keeps its symbols as written
          `<measure number="2"><attributes><transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose></attributes>${harmony('G', '<root/><kind>none</kind>')}${note().repeat(2)}<harmony><root><root-step>G</root-step><root-alter>1</root-alter></root><kind>minor</kind></harmony>${note().repeat(2)}</measure>`,
      ),
    )
    const chords = (d: MusicDoc) => d.sections[0]!.bars.map((b) => b.chords!.map((c) => c.symbol))
    // written F major for a B-flat clarinet is E-flat major sounding
    expect(doc.global.key).toBe('Eb major')
    expect(chords(doc)).toEqual([
      ['Eb', 'Bb7/D'],
      ['N.C.', 'G#m'],
    ])
    expect(chords((await importMusicXml(exportMusicXml(doc).text)).doc)).toEqual(chords(doc))
  })

  it('music MusicXML reads the number of a tempo written with words', async () => {
    const read = (perMinute: string) =>
      importMusicXml(
        score(
          `<measure number="1">${attrs}<direction><direction-type><metronome><beat-unit>half</beat-unit><per-minute>${perMinute}</per-minute></metronome></direction-type></direction>${note().repeat(4)}</measure>`,
        ),
      )
    for (const text of ['c. 72', 'ca. 72-76', '(72)']) {
      const { doc, report } = await read(text)
      expect(doc.global.bpm).toBe(144)
      expect(report).toMatchObject([{ kind: 'approximated', what: `tempo "${text}" read as 72` }])
      expect((await importMusicXml(exportMusicXml(doc).text)).doc.global.bpm).toBe(144)
    }
    // a mark without a number is reported and the file opens
    const none = await read('Allegro')
    expect(none.doc.global.bpm).toBe(100)
    expect(none.report.map((n) => n.what)).toContain('unsupported metronome relation')
  })

  it('music MusicXML drops what the file cannot hold instead of failing its own schema', async () => {
    const half = (step: string, extra = '') =>
      `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>24</duration><type>half</type>${extra}</note>`
    // a two-note tremolo whose second note is missing from its voice and bar
    const trem = await importMusicXml(
      score(
        `<measure number="1">${attrs}${half('C')}${half('E', '<notations><ornaments><tremolo type="start">3</tremolo></ornaments></notations>')}</measure>`,
      ),
    )
    expect(trem.report.map((n) => n.what)).toContain('two-note tremolo without its second note')
    expect(trem.doc.sections[0]!.bars[0]!.notes.track1!.some((e) => e.trem)).toBe(false)
    // nine expression words at one note: eight are kept
    const words = Array.from(
      { length: 9 },
      (_, i) => `<direction><direction-type><words>w${i}</words></direction-type></direction>`,
    ).join('')
    const many = await importMusicXml(
      score(`<measure number="1">${attrs}${words}${note()}</measure>`),
    )
    expect(many.report.map((n) => n.what)).toContain('expression words beyond 8 at one note')
    expect(many.doc.sections[0]!.bars[0]!.notes.track1![0]!.words).toHaveLength(8)
    // a tempo restated after a pickup's last note lies past the pickup's end
    const metronome =
      '<direction><direction-type><words>Langsam</words></direction-type><sound tempo="60"/></direction>'
    const pickup = await importMusicXml(
      score(
        `<measure number="0" implicit="yes">${attrs}${metronome}${note()}${metronome}</measure><measure number="1">${note()}${note()}${note()}${note()}</measure>`,
      ),
    )
    expect(pickup.report.map((n) => n.what)).toContain('tempo change after the bar end')
    expect(pickup.doc.sections[0]!.bars[0]!.tempoAt).toBeUndefined()
  })

  it('music MusicXML imports nested repeats', async () => {
    const bar = (n: number, barline = '') =>
      `<measure number="${n}">${n === 1 ? attrs : ''}${barline}<note><pitch><step>C</step><octave>4</octave></pitch><duration>48</duration><type>whole</type></note></measure>`
    const forward = '<barline location="left"><repeat direction="forward"/></barline>'
    const backward = '<barline location="right"><repeat direction="backward"/></barline>'
    // |: 1 |: 2 :| 3 :|
    const read = await importMusicXml(
      score(bar(1, forward) + bar(2, forward + backward) + bar(3, backward)),
    )
    expect(read.report).toEqual([])
    const bars = read.doc.sections[0]!.bars
    expect(bars.map((b) => [b.repeatStart, b.repeatEnd])).toEqual([
      [true, undefined],
      [true, 2],
      [undefined, 2],
    ])
    expect(playOrder(bars).map((p) => p.index + 1)).toEqual([1, 2, 2, 3, 1, 2, 2, 3])
    await roundTrip(read.doc)
    // what one bar cannot hold is still reported
    const what = (body: string) =>
      importMusicXml(score(body)).then((r) => r.report.map((n) => n.what))
    const rightForward = '<barline location="right"><repeat direction="forward"/></barline>'
    const leftBackward = '<barline location="left"><repeat direction="backward"/></barline>'
    expect(await what(bar(1, rightForward) + bar(2, forward) + bar(3, backward))).toContain(
      'two forward repeats on one bar; one is lost',
    )
    expect(await what(bar(1, forward + backward) + bar(2, leftBackward))).toContain(
      'two backward repeats on one bar; one is lost',
    )
  })

  it("MusicXML writes and reads each track's clef", async () => {
    // a written clef: every part's first measure carries it, set or chosen
    const doc = newScore('Clefs')
    doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
    doc.tracks[0]!.clef = 'tenor'
    doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id] = [{ pitch: 57, dur: { base: 1 } }]
    const text = exportMusicXml(doc).text
    expect(text).toContain('<clef><sign>C</sign><line>4</line></clef>')
    // read back: the tenor clef is kept, as the notes alone would give the bass clef
    const again = await importMusicXml(text)
    expect(again.doc.tracks[0]!.clef).toBe('tenor')
    // an explicit bass clef comes back, though the notes would give it anyway
    doc.tracks[0]!.clef = 'bass'
    doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id] = [{ pitch: 43, dur: { base: 1 } }]
    const bass = await importMusicXml(exportMusicXml(doc).text)
    expect(bass.doc.tracks[0]!.clef).toBe('bass')
    // a source's clefs per staff: alto and bass kept; a treble clef the notes give is not stored
    const twoStaves = score(
      `<measure number="1"><attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>C</sign><line>3</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>` +
        `<note><pitch><step>C</step><octave>4</octave></pitch><duration>48</duration><type>whole</type><staff>1</staff></note>` +
        `<backup><duration>48</duration></backup>` +
        `<note><pitch><step>C</step><octave>3</octave></pitch><duration>48</duration><type>whole</type><staff>2</staff></note>` +
        `<attributes><clef number="1"><sign>G</sign><line>2</line></clef></attributes>` +
        `</measure>`,
    )
    const read = await importMusicXml(twoStaves)
    expect(read.doc.tracks.map((t) => t.clef)).toEqual(['alto', 'bass'])
    // musicxml gives each staff of a part of several staves the part's id
    expect(read.doc.tracks.map((t) => t.part)).toEqual(['P1', 'P1'])
    expect((await importMusicXml(text)).doc.tracks.map((t) => t.part)).toEqual(
      doc.tracks.map(() => undefined),
    )
    // a clef a track cannot have (G 1) is left to be chosen
    const french = score(
      `<measure number="1"><attributes><divisions>12</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>1</line></clef></attributes>${note()}${note()}${note()}${note()}</measure>`,
    )
    expect((await importMusicXml(french)).doc.tracks[0]!.clef).toBeUndefined()
  })

  it('musicxml imports staves, voices, chords, grace, ties and tuplets losslessly', async () => {
    const { doc, report } = await importMusicXml(await fixture('events.musicxml'))
    expect(report).toEqual([])
    expect(doc.tracks.map((t) => t.name)).toEqual(['Piano 1', 'Piano 2'])
    const events = doc.sections[0]!.bars[0]!.notes.track1!
    expect(events[0]).toMatchObject({ pitch: 71, grace: 'acciaccatura' })
    expect(events[1]?.tuplet).toEqual({ n: 3, m: 2, unit: 8 })
    expect(events.find((e) => e.pitch === 65)?.chord).toEqual([69])
    expect(events.find((e) => e.pitch === 67)).toMatchObject({ chord: [71], tie: true })
    expect(events.at(-1)).toMatchObject({ pitch: null, voice: 2, dur: { base: 1 } })
    full(doc)
    await roundTrip(doc)
  })
  it('musicxml preserves bar changes, expression, navigation and harmony', async () => {
    const { doc, report } = await importMusicXml(await fixture('directions.musicxml'))
    expect(report).toEqual([])
    expect(doc.global).toEqual({ bpm: 96, key: 'D minor', timeSig: [4, 4] })
    const dotted = (await fixture('directions.musicxml'))
      .toString()
      .replace(
        '<beat-unit>quarter</beat-unit>',
        '<beat-unit>eighth</beat-unit><beat-unit-dot/><beat-unit-dot/>',
      )
    expect((await importMusicXml(dotted)).doc.global.bpm).toBe(84)
    const part = /<part id="P1">([\s\S]*)<\/part>/.exec(dotted)![1]
    const parallel = dotted
      .replace(
        '</part-list>',
        '<score-part id="P2"><part-name>Parallel part</part-name></score-part></part-list>',
      )
      .replace('</score-partwise>', `<part id="P2">${part}</part></score-partwise>`)
    const parallelImport = await importMusicXml(parallel)
    expect(parallelImport.report).toEqual([])
    expect(parallelImport.doc.sections[0]?.bars[0]?.ramp).toEqual({ bpm: 72, bars: 1 })
    const bars = doc.sections[0]!.bars
    expect(bars[0]).toMatchObject({
      partial: 48,
      repeatStart: true,
      segno: true,
      ramp: { bpm: 72, bars: 1 },
      chords: [{ beat: 1, symbol: 'Dm' }],
    })
    expect(bars[0]?.notes.track1?.[0]).toMatchObject({
      dyn: 'mf',
      hairpin: 'cresc',
      pedal: 'down',
      art: ['staccato', 'accent', 'tenuto', 'fermata'],
    })
    expect(bars[1]).toMatchObject({
      timeSig: [2, 4],
      key: 'D major',
      tempo: 72,
      repeatEnd: 3,
      ending: [1, 2],
      jump: 'dc',
      fine: true,
      toCoda: true,
      coda: true,
    })
    full(doc)
    await roundTrip(doc)
    const boundary = await importMusicXml(
      score(
        `<measure number="1">${attrs}<barline location="left"><ending number="1" type="start"/></barline><note><rest measure="yes"/><duration>48</duration></note><barline location="right"><repeat direction="forward"/></barline></measure><measure number="2"><barline location="left"><ending number="1" type="stop"/></barline><note><rest measure="yes"/><duration>48</duration></note><barline location="right"><repeat direction="backward"/></barline></measure>`,
      ),
    )
    expect(boundary.report).toEqual([])
    expect(boundary.doc.sections[0]?.bars[0]?.ending).toEqual([1])
    expect(boundary.doc.sections[0]?.bars[1]?.ending).toBeUndefined()
    expect(boundary.doc.sections[0]?.bars[1]).toMatchObject({ repeatStart: true, repeatEnd: 2 })
    await roundTrip(boundary.doc)
  })
  it('musicxml reports unsupported semantics with source part and measure', async () => {
    const { doc, report } = await importMusicXml(await fixture('reports.musicxml'))
    for (const what of [
      'fingering',
      'glissando',
      'second ornament turn',
      'second ornament mordent',
    ])
      // kept as written since 2026-12-11 (Kept elements)
      expect(report.filter((r) => r.what === what)).toEqual([
        { kind: 'kept', part: 'Piano', measure: 17, what },
      ])
    for (const what of ['slur', 'trill-mark', 'tremolo', 'ppp as pp', 'arpeggiate'])
      expect(report.some((r) => r.what === what)).toBe(false)
    // the fixture's slur never stops (Marks left open at the end)
    expect(report.some((r) => r.what === 'slur start with no stop left out')).toBe(true)
    expect(doc.sections[0]?.bars[0]?.notes.track1?.[0]).toMatchObject({
      dyn: 'ppp',
      art: ['staccatissimo', 'marcato'],
      arp: 'up',
      orn: { type: 'trill', upper: 62 },
      trem: { marks: 3 },
    })
    full(doc)
    await roundTrip(doc, report)
  })
  it('musicxml fills and reports unwritable timing mechanically', async () => {
    const xml = score(
      `<measure number="0">${attrs}<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>128th</type></note><attributes><key><fifths>1</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time></attributes><harmony><root><root-step>C</root-step></root><kind>major</kind><offset>1</offset></harmony><note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><type>quarter</type></note></measure><measure number="1"><note><rest measure="yes"/><duration>24</duration></note></measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.length).toBeGreaterThan(3)
    expect(report.every((r) => r.part === 'Piano' && r.measure === 0)).toBe(true)
    expect(doc.sections[0]?.bars[1]?.key).toBe('G major')
    expect(doc.sections[0]?.bars[1]?.timeSig).toEqual([2, 4])
    expect(report.some((r) => r.what.includes('off-beat harmony'))).toBe(true)
    expect(report.some((r) => r.what.includes('unpitched'))).toBe(true)
    full(doc)
    await roundTrip(doc, report)
  })
  it('musicxml preserves short rests, dotted values, forward gaps and bar-end directions', async () => {
    const xml = score(
      `<measure number="pickup" implicit="yes"><attributes><divisions>8</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes><note><rest measure="yes"/><duration>4</duration><type>whole</type></note><direction><direction-type><dynamics><p/></dynamics></direction-type></direction></measure><measure number="2"><harmony><root><root-step>F</root-step><root-alter>1</root-alter></root><kind>minor-seventh</kind><bass><bass-step>C</bass-step><bass-alter>1</bass-alter></bass><offset>4</offset></harmony><note><pitch><step>C</step><octave>4</octave></pitch><duration>14</duration><type>quarter</type><dot/><dot/></note><forward><duration>2</duration></forward><note><grace/><pitch><step>D</step><octave>4</octave></pitch><type>64th</type></note><note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><type>quarter</type><notations><dynamics><ff/></dynamics></notations></note></measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.every((r) => r.what.includes('gap'))).toBe(true)
    const bars = doc.sections[0]!.bars
    expect(bars[0]?.partial).toBe(24)
    expect(bars[1]?.notes.track1?.[0]).toMatchObject({ dyn: 'p', dur: { base: 4, dots: 2 } })
    expect(bars[1]?.notes.track1?.at(-1)).toMatchObject({ dyn: 'ff' })
    expect(bars[1]?.chords).toEqual([{ beat: 2, symbol: 'F#m7/C#' }])
    full(doc)
    await roundTrip(doc)
    expect(exportMusicXml(doc).text).toContain('<divisions>4</divisions>')
  })
  it('musicxml reads text crescendos as hairpins and lets a new hairpin end the last', async () => {
    const words = (text: string) =>
      `<direction><direction-type><words>${text}</words></direction-type></direction>`
    const wedge = (type: string) =>
      `<direction><direction-type><wedge type="${type}"/></direction-type></direction>`
    const xml = score(
      `<measure number="1">${attrs}${words('cresc.')}${note()}${wedge('stop')}${wedge('diminuendo')}${note()}${words('decresc.')}${note()}${note()}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    const events = Object.values(doc.sections[0]!.bars[0]!.notes)[0]!
    // the last "decresc." has no dynamic after it, so it ends at the part's last event
    expect(events.map((e) => e.hairpin)).toEqual(['cresc', 'dim', 'dim', 'end'])
    expect(events.map((e) => e.hairpinText)).toEqual([
      { text: 'cresc.' },
      undefined,
      { text: 'decresc.' },
      undefined,
    ])
    expect(report.filter((r) => r.what.includes('hairpin')).map((r) => r.what)).toEqual([
      "hairpin with no end closed at the part's last event",
    ])
  })

  it('musicxml leaves cue notes silent', async () => {
    // the grace B leads into the cue D (MuseScore anchors a grace on a hidden cue note) and goes with it
    const pitched = (step: string) =>
      `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>12</duration><type>quarter</type></note>`
    const xml = score(
      `<measure number="1">${attrs}${pitched('C')}<note><grace/><pitch><step>B</step><octave>3</octave></pitch><type>eighth</type></note><note><cue/><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><type>quarter</type><lyric><text>la</text></lyric></note><note><grace/><cue/><pitch><step>E</step><octave>4</octave></pitch><type>eighth</type></note>${pitched('F')}<note><chord/><cue/><pitch><step>A</step><octave>4</octave></pitch><duration>12</duration><type>quarter</type></note>${pitched('G')}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    const events = Object.values(doc.sections[0]!.bars[0]!.notes)[0]!
    expect(events.map((e) => [e.pitch, e.chord, e.grace, e.lyric])).toEqual([
      [60, undefined, undefined, undefined],
      [null, undefined, undefined, undefined],
      [65, undefined, undefined, undefined],
      [67, undefined, undefined, undefined],
    ])
    const cue = report.filter((r) => r.what.includes('cue'))
    expect(cue.map((r) => r.what)).toEqual(['cue note (silent in MusicXML) left out'])
    expect(explainHarmless(cue)[0]!.explained).toMatch(/^harmless by rule/)
    expect(checkScore(doc)).toEqual([])
  })

  it('musicxml leaves the after-grace of one staff sounding when the other staff has a cue note', async () => {
    const piano = (body: string) =>
      score(body).replace(attrs, attrs.replace('</attributes>', '<staves>2</staves></attributes>'))
    const at = (step: string, staff: number, extra = '') =>
      `<note>${extra}<pitch><step>${step}</step><octave>${staff === 1 ? 5 : 3}</octave></pitch>${extra.includes('grace') ? '' : '<duration>12</duration>'}<voice>1</voice><type>quarter</type><staff>${staff}</staff></note>`
    // staff 1 ends on an after-grace; staff 2, voice 1 too, starts on a cue note
    const measure = (cue: boolean) =>
      piano(
        `<measure number="1">${attrs}${at('C', 1)}${at('D', 1)}${at('E', 1)}${at('F', 1)}${at('G', 1, '<grace/>')}<backup><duration>48</duration></backup>${cue ? at('C', 2, '<cue/>') : '<note><rest/><duration>12</duration><voice>1</voice><type>quarter</type><staff>2</staff></note>'}${at('D', 2)}${at('E', 2)}${at('F', 2)}</measure>`,
      )
    const played = async (cue: boolean) =>
      arrange((await importMusicXml(measure(cue))).doc).tracks.map((t) =>
        t.events.map((e) => [e.pitches, e.start, e.dur]),
      )
    const withCue = await played(true)
    expect(withCue).toEqual(await played(false))
    // the after-grace sounds at the end of the F, which it shortens
    expect(withCue[0]!.map(([pitches]) => pitches)).toEqual([[72], [74], [76], [77], [79]])
  })

  it('musicxml closes a hairpin left open at the end and leaves out a slur start with no stop', async () => {
    const piano = (body: string) =>
      score(body).replace(attrs, attrs.replace('</attributes>', '<staves>2</staves></attributes>'))
    const on = (step: string, staff: number, notations = '', type = 'quarter') =>
      `<note><pitch><step>${step}</step><octave>${staff === 1 ? 5 : 3}</octave></pitch><duration>${{ whole: 48, half: 24 }[type] ?? 12}</duration><voice>${staff}</voice><type>${type}</type><staff>${staff}</staff>${notations ? `<notations>${notations}</notations>` : ''}</note>`
    const slur = (type: string, n = 1) => `<slur type="${type}" number="${n}"/>`
    const wedge = (type: string) =>
      `<direction><direction-type><wedge type="${type}"/></direction-type><staff>1</staff></direction>`
    const xml = piano(
      // staff 1: a cross-staff slur (1) and one that never stops (2); staff 2 stops slur 1
      `<measure number="1">${attrs}${on('C', 1, slur('start'))}${on('D', 1, slur('start', 2))}${on('E', 1)}${on('F', 1)}<backup><duration>48</duration></backup>${on('C', 2)}${on('D', 2, slur('stop'))}${on('E', 2)}${on('F', 2)}</measure>` +
        // a diminuendo whose stop is at the final barline, after the last note
        `<measure number="2">${wedge('crescendo')}${on('G', 1)}${wedge('diminuendo')}${on('A', 1)}${on('G', 1, '', 'half')}${wedge('stop')}<backup><duration>48</duration></backup>${on('C', 2, '', 'whole')}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    const [one, two] = doc.sections[0]!.bars
    expect(one!.notes.track1!.map((e) => e.slur)).toEqual([
      { start: [1] },
      undefined,
      undefined,
      undefined,
    ])
    expect(two!.notes.track1!.map((e) => e.hairpin)).toEqual(['cresc', 'dim', 'end'])
    const whats = report.map((r) => r.what)
    expect(whats).toContain('slur start with no stop left out')
    expect(whats).toContain("hairpin with no end closed at the part's last event")
    expect(explainHarmless(report).filter((r) => !r.explained)).toEqual([])
    expect(checkScore(doc)).toEqual([])
    // it played to the end of the score, now it reaches its level at the last note, as if the
    // source wrote its stop there (Playback marks approximated)
    const stopped = await importMusicXml(
      xml.replace(
        `${on('G', 1, '', 'half')}${wedge('stop')}`,
        `${wedge('stop')}${on('G', 1, '', 'half')}`,
      ),
    )
    const velocities = (d: typeof doc) => arrange(d).tracks.map((t) => t.events.map((e) => e.vel))
    expect(velocities(doc)).toEqual(velocities(stopped.doc))
    // a hairpin on the part's very last event has nothing to end on and is left out (rule R5)
    const last = await importMusicXml(
      score(
        `<measure number="1">${attrs}${note()}${note()}${note()}${wedge('diminuendo')}${note()}${wedge('stop')}</measure>`,
      ),
    )
    expect(checkScore(last.doc)).toEqual([])
    expect(last.report.map((r) => r.what)).toContain("hairpin on the part's last event left out")
    expect(last.doc.sections[0]!.bars[0]!.notes.track1!.map((e) => e.hairpin)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    // one that starts where an earlier hairpin is still open becomes that hairpin's end
    const after = await importMusicXml(
      score(
        `<measure number="1">${attrs}${note()}${wedge('crescendo')}${note()}${note()}${wedge('diminuendo')}${note()}</measure>`,
      ),
    )
    expect(checkScore(after.doc)).toEqual([])
    expect(after.doc.sections[0]!.bars[0]!.notes.track1!.map((e) => e.hairpin)).toEqual([
      undefined,
      'cresc',
      undefined,
      'end',
    ])
  })

  it('musicxml reads D.C. al Fine with a Fine bar without a report', async () => {
    const words = (text: string) =>
      `<direction><direction-type><words>${text}</words></direction-type></direction>`
    const bar = (n: number, extra = '') =>
      `<measure number="${n}">${n === 1 ? attrs : ''}${note()}${note()}${note()}${note()}${extra}</measure>`
    const fine = score(`${bar(1)}${bar(2, words('Fine'))}${bar(3, words('D.C. al Fine'))}`)
    const { doc, report } = await importMusicXml(fine)
    expect(doc.sections[0]!.bars.map((b) => [b.fine, b.jump])).toEqual([
      [undefined, undefined],
      [true, undefined],
      [undefined, 'dc'],
    ])
    expect(report.filter((r) => r.what.includes('Fine'))).toEqual([])
    // no Fine bar, or bars after the jump that could never play: still reported
    for (const xml of [
      score(`${bar(1)}${bar(2)}${bar(3, words('D.C. al Fine'))}`),
      score(`${bar(1, words('Fine'))}${bar(2, words('D.C. al Fine'))}${bar(3)}`),
    ])
      expect((await importMusicXml(xml)).report.map((r) => r.what)).toContain(
        'al Fine text; requires a separate Fine mark',
      )
  })

  it('musicxml reports ninth voices and nested tuplets, ramps a lone rit., and keeps partial chord ties', async () => {
    const voices = [1, 2, 3, 4, 5, 6, 7, 8, 9]
      .map(
        (v) =>
          `${v === 1 ? '' : '<backup><duration>48</duration></backup>'}<note><pitch><step>C</step><octave>4</octave></pitch><duration>48</duration><voice>${v}</voice><type>whole</type></note>`,
      )
      .join('')
    const xml = score(
      `<measure number="23">${attrs}<direction><direction-type><words>rit.</words></direction-type></direction>${voices}</measure><measure number="24">${note('<tie type="start"/>')}<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>12</duration><type>quarter</type></note>${note()}${note()}${note()}</measure><measure number="25"><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start" number="1"/><tuplet type="start" number="2"/></notations></note></measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report).toContainEqual({
      kind: 'dropped',
      part: 'Piano',
      measure: 23,
      what: 'voice 9 beyond eight voices per staff',
    })
    // a rit. with nothing after it slows to 0.75 × the tempo by the score's end
    expect(doc.sections[0]!.bars[0]!.ramp).toEqual({
      bpm: Math.round(doc.global.bpm * 0.75),
      bars: 3,
    })
    expect(report.some((r) => r.what.includes('partial chord ties'))).toBe(false)
    expect(Object.values(doc.sections[0]!.bars[1]!.notes)[0]![0]!.tie).toEqual([60])
    expect(report.some((r) => r.measure === 25 && r.what.includes('nested tuplets'))).toBe(true)
    full(doc)
    await roundTrip(doc, report)
  })
  it('musicxml keeps the notes of a tuplet nested in another and of a tuplet a rounding slip overlaps', async () => {
    const pitched = (step: string, duration: number, type: string, ratio = '', extra = '') =>
      `<note>${extra.includes('<chord/>') ? '<chord/>' : ''}<pitch><step>${step}</step><octave>5</octave></pitch><duration>${duration}</duration><type>${type}</type>${ratio}${extra.replace('<chord/>', '')}</note>`
    const ratio = (n: number, m: number) =>
      `<time-modification><actual-notes>${n}</actual-notes><normal-notes>${m}</normal-notes></time-modification>`
    const tuplet = (...marks: string[]) =>
      `<notations>${marks.map((m) => `<tuplet type="${m.split(':')[0]}" number="${m.split(':')[1]}"/>`).join('')}</notations>`
    const at = (divisions: number, body: string) =>
      score(
        `<measure number="1">${attrs.replace('<divisions>12</divisions>', `<divisions>${divisions}</divisions>`)}${body}</measure>`,
      )
    // a triplet of eighths whose middle eighth holds three 16ths at 9:4 (the Emperor Concerto, II)
    const nested = await importMusicXml(
      at(
        72,
        `<note><rest/><duration>24</duration><type>eighth</type>${ratio(3, 2)}${tuplet('start:1')}</note>` +
          pitched('B', 8, '16th', ratio(9, 4), tuplet('start:2')) +
          pitched('A', 8, '16th', ratio(9, 4)) +
          pitched('B', 8, '16th', ratio(9, 4), tuplet('stop:2')) +
          pitched('C', 24, 'eighth', ratio(3, 2), tuplet('stop:1')) +
          pitched('D', 216, 'half', '', '<dot/>'),
      ),
    )
    const played = (doc: MusicDoc) =>
      Object.values(doc.sections[0]!.bars[0]!.notes)[0]!.filter((e) => e.pitch !== null)
    // flattened to the grid: the C is written as two tied pieces
    expect(played(nested.doc).map((e) => [e.pitch, e.tie])).toEqual([
      [83, undefined],
      [81, undefined],
      [83, undefined],
      [72, true],
      [72, undefined],
      [74, undefined],
    ])
    expect(nested.report.map((r) => r.what)).not.toContain(
      'event with no duration remaining in the bar',
    )
    // a triplet whose last chord the source starts a hair early (backup 2 of 480; Hungarian Rhapsody No. 2)
    const slip = await importMusicXml(
      at(
        480,
        pitched('A', 160, 'eighth', ratio(3, 2), tuplet('start:1')) +
          pitched('B', 160, 'eighth', ratio(3, 2)) +
          '<backup><duration>2</duration></backup>' +
          pitched('C', 160, 'eighth', ratio(3, 2), tuplet('stop:1')) +
          pitched('E', 160, 'eighth', ratio(3, 2), '<chord/>') +
          '<forward><duration>2</duration></forward>' +
          pitched('D', 1440, 'half', '', '<dot/>'),
      ),
    )
    const events = played(slip.doc)
    expect(events.map((e) => [e.pitch, e.chord])).toEqual([
      [81, undefined],
      [83, undefined],
      [72, [76]],
      [74, undefined],
    ])
    expect(events[0]!.tuplet).toMatchObject({ n: 3, m: 2 })
    expect(slip.report.filter((r) => r.kind === 'dropped')).toEqual([])
    // either way, early or late by 2 of 480, the triplet plays in exact thirds of a quarter
    for (const shift of [
      '<backup><duration>2</duration></backup>',
      '<forward><duration>2</duration></forward>',
    ]) {
      const back = shift.startsWith('<backup')
        ? '<forward><duration>2</duration></forward>'
        : '<backup><duration>2</duration></backup>'
      const { doc } = await importMusicXml(
        at(
          480,
          pitched('A', 160, 'eighth', ratio(3, 2), tuplet('start:1')) +
            pitched('B', 160, 'eighth', ratio(3, 2)) +
            shift +
            pitched('C', 160, 'eighth', ratio(3, 2), tuplet('stop:1')) +
            back +
            pitched('D', 1440, 'half', '', '<dot/>'),
        ),
      )
      expect(
        arrange(doc).tracks[0]!.events.map((e) => [e.start, e.dur]),
        shift,
      ).toEqual([
        [0, 1 / 3],
        [1 / 3, 1 / 3],
        [2 / 3, 1 / 3],
        [1, 3],
      ])
    }
    // 9:8 thirty-seconds whose last rest has no written value (a 1024th of 2/480 runs the group
    // a hair past its span; the Emperor Concerto, II, bar 47): flattened, every note kept
    const ninth = ratio(9, 8).replace(
      '</time-modification>',
      '<normal-type>32nd</normal-type></time-modification>',
    )
    const rest = (duration: number, type: string, extra = '') =>
      `<note><rest/><duration>${duration}</duration><type>${type}</type>${ninth}${extra}</note>`
    const odd = await importMusicXml(
      at(
        480,
        pitched('D', 1440, 'half', '', '<dot/>') +
          rest(213, 'eighth', tuplet('start:1')) +
          rest(50, '64th', '<dot/><dot/><dot/>') +
          rest(2, '1024th') +
          ['B', 'A', 'G', 'A'].map((step) => pitched(step, 53, '32nd', ninth)).join('') +
          rest(2, '1024th', tuplet('stop:1')),
      ),
    )
    expect(played(odd.doc).map((e) => e.pitch)).toEqual([74, 83, 81, 79, 81])
  })

  it('musicxml reads timewise scores and guarded MXL containers', async () => {
    const xml = score(`<measure number="1">${attrs}${note()}${note()}${note()}${note()}</measure>`)
    const plain = await importMusicXml(xml)
    const timewise = xml
      .replace('score-partwise', 'score-timewise')
      .replace('<part id="P1"><measure number="1">', '<measure number="1"><part id="P1">')
      .replace('</measure></part></score-partwise>', '</part></measure></score-timewise>')
    expect((await importMusicXml(timewise)).doc).toEqual(plain.doc)
    const mxl = zipSync({
      'META-INF/container.xml': strToU8(
        '<container><rootfiles><rootfile full-path="nested/score.xml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>',
      ),
      'nested/score.xml': strToU8(xml),
      'decoy.xml': strToU8('<not-a-score/>'),
    })
    expect((await importMusicXml(mxl)).doc).toEqual(plain.doc)
    await expect(importMusicXml(zipSync({ 'other.xml': strToU8(xml) }))).rejects.toThrow(
      'container.xml',
    )
    await roundTrip(plain.doc)
  })
  it('musicxml reads a UTF-16 file with its byte order mark, in a plain file and inside an MXL', async () => {
    const xml = score(`<measure number="1">${attrs}${note()}${note()}${note()}${note()}</measure>`)
    const plain = await importMusicXml(xml)
    const utf16 = (text: string, littleEndian: boolean) => {
      const out = new Uint8Array(2 + text.length * 2)
      out.set(littleEndian ? [0xff, 0xfe] : [0xfe, 0xff])
      const view = new DataView(out.buffer)
      for (let i = 0; i < text.length; i++)
        view.setUint16(2 + i * 2, text.charCodeAt(i), littleEndian)
      return out
    }
    const declared = xml.replace('<?xml version="1.0"?>', '<?xml version="1.0" encoding="UTF-16"?>')
    expect((await importMusicXml(utf16(declared, true))).doc).toEqual(plain.doc)
    expect((await importMusicXml(utf16(declared, false))).doc).toEqual(plain.doc)
    const mxl = zipSync({
      'META-INF/container.xml': strToU8(
        '<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>',
      ),
      'score.xml': utf16(declared, true),
    })
    expect((await importMusicXml(mxl)).doc).toEqual(plain.doc)
    // a UTF-8 byte order mark is read too
    expect((await importMusicXml(new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8(xml)]))).doc).toEqual(
      plain.doc,
    )
  })

  it('musicxml plays a piano grand staff without a MIDI program as one piano, on two staves', async () => {
    // a part named Piano with two staves and no <midi-instrument> (no instrument-name of ours)
    const staffNote = (staff: number, step: string) =>
      `<note><pitch><step>${step}</step><octave>${staff === 1 ? 5 : 3}</octave></pitch><duration>48</duration><voice>${staff === 1 ? 1 : 5}</voice><type>whole</type><staff>${staff}</staff></note>`
    const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part><score-part id="P2"><part-name>Violin I</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>${staffNote(1, 'C')}<backup><duration>48</duration></backup>${staffNote(2, 'C')}</measure></part><part id="P2"><measure number="1"><attributes><divisions>12</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>48</duration><voice>1</voice><type>whole</type></note></measure></part></score-partwise>`
    const { doc } = await importMusicXml(xml)
    // the model's grand staff: one track per staff, named "<part> <staff>", both the piano
    expect(doc.tracks.map((t) => [t.name, t.instrument.preset])).toEqual([
      ['Piano 1', 'piano'],
      ['Piano 2', 'piano'],
      ['Violin I', 'violin'],
    ])
    // our export names the preset, so it reads back the same
    const back = await importMusicXml(exportMusicXml(doc).text)
    expect(back.doc.tracks.map((t) => t.instrument.preset)).toEqual(['piano', 'piano', 'violin'])
  })
  it('musicxml plays a sung part on the choir whatever its MIDI program', async () => {
    // MuseScore 4's solo voice: the voice sound id with an oboe's General MIDI program
    const xml = score(`<measure number="1">${attrs}${note()}</measure>`).replace(
      '<part-name>Piano</part-name>',
      '<part-name>Singstimme</part-name><score-instrument id="P1-I1"><instrument-name>Voice</instrument-name><instrument-sound>voice.vocals</instrument-sound></score-instrument><midi-instrument id="P1-I1"><midi-program>69</midi-program></midi-instrument>',
    )
    const { doc } = await importMusicXml(xml)
    expect(doc.tracks[0]!.instrument.preset).toBe('choir')
  })
  it('musicxml plays a named voice part with words on the choir whatever its MIDI program', async () => {
    const part = (partName: string, instrument: string, program: number, words: boolean | string) =>
      score(
        `<measure number="1">${attrs}${note(words ? `<lyric><syllabic>single</syllabic><text>${words === true ? 'Ach' : words}</text></lyric>` : '')}</measure>`,
      ).replace(
        '<part-name>Piano</part-name>',
        `<part-name>${partName}</part-name><score-instrument id="P1-I1"><instrument-name>${instrument}</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-program>${program}</midi-program></midi-instrument>`,
      )
    const presetOf = async (...args: Parameters<typeof part>) =>
      (await importMusicXml(part(...args))).doc.tracks[0]!.instrument.preset
    expect(await presetOf('Singstimme', 'Clarinet in B♭', 72, true)).toBe('choir')
    expect(await presetOf('Voice', 'Voice', 1, true)).toBe('choir')
    expect(await presetOf('Singer', '', 1, true)).toBe('choir')
    expect(await presetOf('Bass', 'Violoncello', 43, true)).toBe('choir')
    expect(await presetOf('Soprano', 'Piano', 1, true)).toBe('choir')
    expect(await presetOf('Ténor', 'Flûte', 74, true)).toBe('choir')
    // without words a voice's name is not enough: a "Bass" line is the double bass's
    expect(await presetOf('Bass', 'Contrabass', 44, false)).toBe('doubleBass')
    // nor is an orchestra's "Basso" a singer, whatever the basses' program
    for (const name of ['Basso', 'Basso.', 'Basso ed Organo.'])
      expect(await presetOf(name, 'Contrabasses', 49, false), name).toBe('stringSection')
    expect(await presetOf('Piano', 'Piano', 1, true)).toBe('piano')
    expect(await presetOf('Cantus', 'Recorder', 75, true)).toBe('choir')
    for (const name of ['Baß 1', 'Baryton', 'Chant', 'S.', 'A', 'T1', 'T B', 'B II'])
      expect(await presetOf(name, '', 1, true)).toBe('choir')
    // several voice letters on one staff, each with its number
    for (const name of ['T1 T2', 'B1, B2', 'S I/II', 'S. 1 &amp; 2', 'A I + A II', 'SATB', 'TTBB'])
      expect(await presetOf(name, 'Clarinet', 72, true)).toBe('choir')
    // a lone letter without words is no voice
    expect(await presetOf('B', '', 44, false)).toBe('doubleBass')
    expect(await presetOf('B1, B2', 'Contrabass', 44, false)).toBe('doubleBass')
    for (const name of ['Tba', 'I', 'II B'])
      expect(await presetOf(name, 'Clarinet', 72, true)).toBe('clarinet')
    // a part name that names an instrument wins: continuo parts carry text cues
    expect(await presetOf('Organo\nVioloncello\ne Basso', 'Violoncello', 43, true)).toBe('cello')
    expect(await presetOf('Alto Saxophone', 'Alto Saxophone', 66, true)).toBe('saxophone')
    // figured bass typed as lyrics is not words
    expect(await presetOf('Basso', 'Violoncello', 43, 'b7')).toBe('cello')
  })
  it('musicxml keeps an instrument named with a voice word off the choir, though it has words', async () => {
    const presetOf = async (name: string, instrument: string, program: number, sound = '') => {
      const id = sound && `<instrument-sound>${sound}</instrument-sound>`
      const xml = score(
        `<measure number="1">${attrs}${note('<lyric><syllabic>single</syllabic><text>Ach</text></lyric>')}</measure>`,
      ).replace(
        '<part-name>Piano</part-name>',
        `<part-name>${name}</part-name><score-instrument id="P1-I1"><instrument-name>${instrument}</instrument-name>${id}</score-instrument><midi-instrument id="P1-I1"><midi-program>${program}</midi-program></midi-instrument>`,
      )
      return (await importMusicXml(xml)).doc.tracks[0]!.instrument.preset
    }
    // the file's own sound repeats the voice word of the part's name
    for (const [name, program, sound] of [
      ['Alto', 66, 'wind.reed.saxophone.alto'],
      ['Alto Recorder', 75, 'wind.flutes.recorder.alto'],
      ['Bass Gtr.', 34, 'pluck.bass.electric'],
    ] as const)
      expect(await presetOf(name, '', program, sound), name).not.toBe('choir')
    // files without a sound id
    for (const name of ['Alto Sax', 'Tenor Sax.', 'Soprano Sax 1'])
      expect(await presetOf(name, '', 66), name).toBe('saxophone')
    for (const name of ['E-Bass', 'Acoustic Bass', 'Upright Bass', 'Fretless Bass'])
      expect(await presetOf(name, '', 34), name).not.toBe('choir')
    expect(await presetOf('Lead', 'Alto Sax', 66)).toBe('saxophone')
    // a sung part on a stand-in instrument, as real files have them
    for (const [name, instrument, program, sound] of [
      ['Singstimme', 'Soprano Recorder', 75, 'wind.flutes.recorder.soprano'],
      ['Voice', 'Bassoon', 71, 'wind.reed.bassoon'],
      ['Bass', 'Contrabass', 44, 'strings.contrabass'],
      ['Alto', 'Clarinet', 72, 'wind.reed.clarinet'],
      ['SATB', 'Alto Sax', 66, 'wind.reed.saxophone.alto'],
    ] as const)
      expect(await presetOf(name, instrument, program, sound), name).toBe('choir')
  })
  it('a sung part marked as a voice stays on the choir without its words', async () => {
    const sung = (definition: string) =>
      score(
        `<measure number="1">${attrs}${note('<lyric><syllabic>single</syllabic><text>Ach</text></lyric>')}</measure>`,
      ).replace('<part-name>Piano</part-name>', `<part-name>Singstimme</part-name>${definition}`)
    const midi = '<midi-instrument id="P1-I1"><midi-program>72</midi-program></midi-instrument>'
    for (const definition of [
      `<score-instrument id="P1-I1"><instrument-name>Clarinet</instrument-name><instrument-sound>wind.reed.clarinet</instrument-sound></score-instrument>${midi}`,
      `<score-instrument id="P1-I1"><instrument-name>Clarinet</instrument-name><instrument-abbreviation>Cl.</instrument-abbreviation></score-instrument>${midi}`,
      midi,
    ]) {
      const { text, parts } = markSungParts(sung(definition))
      expect(parts).toEqual(['P1'])
      expect(text.indexOf('<score-instrument')).toBeLessThan(text.indexOf('<midi-instrument'))
      const words = text.replace(/<lyric(?=[\s>])[\s\S]*?<\/lyric>/g, '')
      expect((await importMusicXml(words)).doc.tracks[0]!.instrument.preset).toBe('choir')
    }
  })
  it('musicxml refuses malformed XML and forged zip bombs', async () => {
    for (const xml of [
      '<score-partwise><part></score-partwise>',
      '<x/><y/>',
      '<x>&undefined;</x>',
      '<x>&#0;</x>',
      '<x>\u0001</x>',
      '<!DOCTYPE x [<!ENTITY bomb "x">]><x>&bomb;</x>',
    ])
      await expect(importMusicXml(xml)).rejects.toThrow(/MusicXML:/)
    const zip = zipSync({ 'score.xml': new Uint8Array(100_000) })
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    for (let i = 0; i < zip.length - 46; i++)
      if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 1, true)
    await expect(importMusicXml(zip)).rejects.toThrow(/zip rejected:/)
    const declared = zipSync({ 'score.xml': strToU8('x') })
    const dv = new DataView(declared.buffer)
    for (let i = 0; i < declared.length - 46; i++)
      if (dv.getUint32(i, true) === 0x02014b50) dv.setUint32(i + 24, 600 * 1024 * 1024, true)
    await expect(importMusicXml(declared)).rejects.toThrow(/zip rejected:/)
  })
  it('musicxml exports auto tracks as quantized notes with barline ties', async () => {
    const doc = newScore('Generated accompaniment')
    doc.tracks = doc.tracks.filter((t) => t.id === 'pad')
    doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
    doc.sections[0]!.bars[1]!.chords = []
    const result = exportMusicXml(doc)
    expect(result.report).toEqual([])
    const imported = await importMusicXml(result.text)
    expect(imported.report).toEqual([])
    expect(imported.doc.tracks[0]?.kind).toBe('notes')
    const bars = imported.doc.sections[0]!.bars
    expect(bars[0]?.notes.track1?.[0]).toMatchObject({ tie: true, chord: expect.any(Array) })
    // the written notes sound as the arranger's: every pitch, chord member and length
    const sounding = (score: MusicDoc) =>
      arrange(score)
        .tracks.flatMap((t) =>
          t.events.flatMap((e) =>
            e.pitches.map((pitch) => ({ start: e.start, dur: e.dur, pitch })),
          ),
        )
        .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
    const arranged = sounding(doc)
    expect(new Set(arranged.map((note) => note.pitch)).size).toBeGreaterThan(2)
    expect(sounding(imported.doc)).toEqual(arranged)
    // a moving part too: the arpeggio and the bass over the four chords
    for (const id of ['arp', 'bass']) {
      const moving = newScore('Generated accompaniment')
      moving.tracks = moving.tracks.filter((t) => t.id === id)
      const notes = sounding(moving)
      expect(notes.length, id).toBeGreaterThan(4)
      const back = await importMusicXml(exportMusicXml(moving).text)
      expect(sounding(back.doc), id).toEqual(notes)
    }
    full(imported.doc)
    await roundTrip(imported.doc)
  })
  it('musicxml batch writes native files and JSON line reports', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'musicxml-'))
    try {
      const script = fileURLToPath(new URL('../scripts/import-musicxml.ts', import.meta.url))
      const input = fileURLToPath(new URL('./fixtures/musicxml/reports.musicxml', import.meta.url))
      const text = execFileSync('bun', [script, '--report', input, '--out', dir], {
        encoding: 'utf8',
      })
      const lines = text
        .trim()
        .split('\n')
        .map((s) => JSON.parse(s))
      expect(lines).toContainEqual({
        file: input,
        kind: 'kept',
        part: 'Piano',
        measure: 17,
        what: 'second ornament turn',
      })
      // the default mix is printed as information, apart from the deviations
      expect(lines).toContainEqual({
        file: input,
        mix: { track: 'Piano', pan: 0, gainDb: 0, reverbSend: 0.3, seat: 'solo; full level' },
      })
      const saved = parseMusicFile(await readFile(join(dir, 'reports.gladmusic')))
      expect(saved).toEqual((await importWithMix(await fixture('reports.musicxml'))).doc)
      const failed = spawnSync(
        'bun',
        [script, join(dir, 'missing.musicxml'), input, '--out', dir],
        { encoding: 'utf8' },
      )
      expect(failed.status).toBe(1)
      expect(failed.stderr).toContain('missing.musicxml')
      expect(parseMusicFile(await readFile(join(dir, 'reports.gladmusic')))).toEqual(saved)
      // the harmless-deviation rule on request
      const explained = execFileSync(
        'bun',
        [script, '--report', '--explain-harmless', input, '--out', dir],
        { encoding: 'utf8' },
      )
        .trim()
        .split('\n')
        .map((s) => JSON.parse(s))
      expect(explained.find((l) => l.what === 'fingering').explained).toMatch(
        /^harmless by rule: .*owner-delegated rule, 2026-10-24/,
      )
      expect(explained.find((l) => l.what === 'second ornament turn').explained).toMatch(
        /^harmless by rule: .*owner decision, 2026-12-18/,
      )
      expect(explained.find((l) => l.what === 'glissando').explained).toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  it.each(['lc6019054.mxl', 'lc6486443.mxl'])(
    'musicxml round-trips unedited CC0 OpenScore scores with every source note: %s',
    async (file) => {
      const bytes = await fixture(`openscore/${file}`)
      const root = readXml(await musicXmlText(bytes))
      const result = await importMusicXml(bytes)
      process.stdout.write(`${file} import report: ${JSON.stringify(result.report)}\n`)
      full(result.doc)
      const sourceParts = children(root, 'part')
      let trackOffset = 0
      for (const part of sourceParts) {
        const staves = Math.max(
          1,
          ...children(part, 'measure').flatMap((m) =>
            children(m, 'attributes').map((a) => number(a, 'staves', 1)),
          ),
        )
        const source = children(part, 'measure')
          .flatMap((m) => children(m, 'note'))
          .filter((n) => !child(n, 'rest')).length
        const tracks = result.doc.tracks.slice(trackOffset, trackOffset + staves)
        const count = result.doc.sections[0]!.bars.flatMap((b) =>
          tracks.flatMap((t) => b.notes[t.id] ?? []),
        ).reduce((sum, e) => sum + eventPitches(e).length, 0)
        expect(count, `source note count for ${part.attrs.id}`).toBe(source)
        // Independently compare every original pitch, onset and duration by staff and voice.
        let divisions = 1
        const voiceMaps = new Map<string, Map<string, number>>()
        const contexts = sectionContexts(result.doc, result.doc.sections[0]!)
        children(part, 'measure').forEach((m, mi) => {
          let cursor = 0
          const expected = new Map<string, { pitch: number; start: number; duration: number }[]>()
          const last = new Map<string, number>()
          for (const n of m.children) {
            if (n.name === 'attributes' && child(n, 'divisions')) divisions = number(n, 'divisions')
            if (n.name === 'backup') cursor -= (number(n, 'duration') * 48) / divisions
            if (n.name === 'forward') cursor += (number(n, 'duration') * 48) / divisions
            if (n.name !== 'note') continue
            const staff = value(n, 'staff') || '1',
              voice = value(n, 'voice') || '1',
              key = staff + ':' + voice
            if (!voiceMaps.has(staff)) voiceMaps.set(staff, new Map())
            const vm = voiceMaps.get(staff)!
            if (!vm.has(voice)) vm.set(voice, vm.size + 1)
            const duration = child(n, 'grace') ? 0 : (number(n, 'duration') * 48) / divisions
            const start = child(n, 'chord') ? last.get(key)! : cursor
            const pitch = child(n, 'pitch')
            if (pitch) {
              const midi =
                (number(pitch, 'octave') + 1) * 12 +
                ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[value(pitch, 'step')] ?? 0) +
                number(pitch, 'alter')
              if (!expected.has(key)) expected.set(key, [])
              expected.get(key)!.push({ pitch: midi, start, duration })
            }
            if (!child(n, 'chord')) {
              last.set(key, start)
              cursor += duration
            }
          }
          for (const [staff, vm] of voiceMaps)
            for (const [voice, vn] of vm) {
              const track = tracks[Number(staff) - 1]!
              const es = result.doc.sections[0]!.bars[mi]!.notes[track.id]!
              const actual = timeVoice(voiceEvents(es, vn as 1 | 2 | 3 | 4)).flatMap((e) =>
                eventPitches(e.event).map((pitch) => ({
                  pitch,
                  start: e.start,
                  duration: e.ticks,
                })),
              )
              expect(
                actual,
                `${file} bar ${m.attrs.number} staff ${staff} voice ${voice} (${contexts[mi]?.ticks} ticks)`,
              ).toEqual(expected.get(staff + ':' + voice) ?? [])
            }
        })
        trackOffset += staves
      }
      await roundTrip(result.doc, result.report)
    },
  )
})

describe('MusicXML schema 3 marks', () => {
  const pitch = (step: string, octave = 4, alter = 0) =>
    `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`
  const q = (step: string, extra = '', octave = 4, alter = 0, type = 'quarter', duration = 12) =>
    `<note>${pitch(step, octave, alter)}<duration>${duration}</duration><type>${type}</type>${extra}</note>`
  const direction = (types: string, extra = '') =>
    `<direction>${types
      .split('|')
      .map((t) => `<direction-type>${t}</direction-type>`)
      .join('')}${extra}</direction>`
  const events = (doc: MusicDoc, bar = 0) => Object.values(doc.sections[0]!.bars[bar]!.notes)[0]!

  it('musicxml keeps slurs, nested and across bars, and exports them', async () => {
    const slur = (type: string, number = 1) =>
      `<notations><slur type="${type}" number="${number}"/></notations>`
    const xml = score(
      `<measure number="1">${attrs}${q('C', slur('start'))}${q('D', slur('start', 2))}${q('E', slur('stop', 2))}${q('F')}</measure><measure number="2">${q('G', slur('stop'))}${q('A', '<notations><slur type="start" number="1"/><slur type="stop" number="1"/></notations>')}${q('B')}${q('C', '', 5)}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    // the slur A starts after ending one never stops (Marks left open at the end)
    expect(report.filter((r) => r.what.includes('slur'))).toEqual([
      { kind: 'dropped', measure: 2, what: 'slur start with no stop left out' },
    ])
    expect(events(doc).map((e) => e.slur)).toEqual([
      { start: [1] },
      { start: [2] },
      { end: [2] },
      undefined,
    ])
    expect(events(doc, 1)[0]!.slur).toEqual({ end: [1] })
    expect(events(doc, 1)[1]!.slur).toEqual({ end: [1] })
    await roundTrip(doc)
  })

  it('musicxml keeps text crescendos with dashes and real wedges apart', async () => {
    const xml = score(
      `<measure number="1">${attrs}${direction('<words>molto cresc.</words>|<dashes type="start" number="1"/>')}${q('C')}${q('D')}${q('E')}${direction('<dashes type="stop" number="1"/>|<dynamics><f/></dynamics>')}${q('F')}</measure><measure number="2">${direction('<wedge type="diminuendo"/>')}${q('G')}${q('A')}${direction('<wedge type="stop"/>')}${direction('<words>dim.</words>')}${q('B')}${direction('<dynamics><p/></dynamics>')}${q('C', '', 5)}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report).toEqual([])
    const one = events(doc)
    expect(one[0]).toMatchObject({
      hairpin: 'cresc',
      hairpinText: { text: 'molto cresc.', dashes: true },
    })
    expect(one[3]).toMatchObject({ hairpin: 'end', dyn: 'f' })
    const two = events(doc, 1)
    expect(two[0]).toMatchObject({ hairpin: 'dim' })
    expect(two[0]!.hairpinText).toBeUndefined()
    expect(two[2]).toMatchObject({ hairpin: 'dim', hairpinText: { text: 'dim.' } })
    await roundTrip(doc)
    expect(exportMusicXml(doc).text).toContain('<dashes type="stop"')
  })

  it('musicxml ends a text crescendo at a dashes stop nothing started, not at another line’s stop', async () => {
    const dashes = (type: string, number: number, words = '') =>
      direction(`${words && `<words>${words}</words>|`}<dashes type="${type}" number="${number}"/>`)
    const hairpins = async (...marks: string[]) => {
      const { doc } = await importMusicXml(
        score(
          `<measure number="1">${attrs}${marks[0]}${q('C')}${marks[1]}${q('D')}${marks[2]}${q('E')}${q('F')}</measure>`,
        ),
      )
      return events(doc).map((e) => e.hairpin)
    }
    const dim = dashes('start', 1, 'dim. molto')
    // MuseScore wrote "dim. molto" as start 1 and stop 2
    expect(await hairpins(dim, '', dashes('stop', 2))).toEqual(['dim', undefined, 'end', undefined])
    const other = dashes('start', 2, 'espressivo')
    expect(await hairpins(dim + other, dashes('stop', 2), dashes('stop', 1))).toEqual([
      'dim',
      undefined,
      'end',
      undefined,
    ])
  })

  it('musicxml keeps extreme and accent dynamics and cross-checks sound dynamics', async () => {
    const dyn = (inner: string, sound?: number) =>
      direction(
        `<dynamics>${inner}</dynamics>`,
        sound === undefined ? '' : `<sound dynamics="${sound}"/>`,
      )
    const xml = score(
      `<measure number="1">${attrs}${dyn('<ppp/>', 17.78)}${q('C')}${dyn('<ffff/>')}${q('D')}${dyn('<pppppp/>')}${q('E')}${dyn('<sf/>', 124.44)}${q('F')}</measure>` +
        `<measure number="2">${dyn('<sfz/>')}${q('C')}${dyn('<rfz/>')}${q('D')}${dyn('<other-dynamics>fzp</other-dynamics>', 124.44)}${q('E')}${dyn('<sfpp/>')}${q('F')}</measure>` +
        `<measure number="3">${dyn('<other-dynamics>(</other-dynamics><p/><other-dynamics>)</other-dynamics>', 54.44)}${q('C')}${dyn('<p/><other-dynamics> dolce</other-dynamics>', 82.22)}${q('D')}${dyn('<sfzp/>')}${q('E')}${direction('<words>x</words>', '<sound dynamics="60"/>')}${q('F')}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(events(doc).map((e) => e.dyn)).toEqual(['ppp', 'ffff', 'pppp', 'sf'])
    expect(events(doc, 1).map((e) => e.dyn)).toEqual(['sfz', 'rfz', 'fzp', 'sfpp'])
    expect(events(doc, 2).map((e) => e.dyn)).toEqual(['p', 'p', 'sfp', undefined])
    expect(events(doc, 2)[1]!.words).toEqual(['dolce'])
    expect(report.map((r) => [r.measure, r.kind, r.what])).toEqual([
      [1, 'approximated', 'pppppp as pppp'],
      // played as soundLevel, so not kept
      [3, 'dropped', 'sound dynamics 82.22 disagrees with p'],
      [3, 'approximated', 'sfzp as sfp'],
    ])
    // a sound with no written dynamic is a level heard and not printed: velocity 54 is p–mp
    expect(events(doc, 2)[3]!.soundLevel).toBe(0.45)
    const again = await importMusicXml(exportMusicXml(doc).text)
    expect(events(again.doc, 1).map((e) => e.dyn)).toEqual(['sfz', 'rfz', 'fzp', 'sfpp'])
    expect(events(again.doc, 2)[1]!.words).toEqual(['dolce'])
  })

  it('musicxml keeps tremolos, ornaments with accidentals and wavy lines', async () => {
    const orn = (inner: string) => `<notations><ornaments>${inner}</ornaments></notations>`
    const g =
      '<attributes><divisions>12</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
    const pair = (step: string, type: string) =>
      `<note>${pitch(step)}<duration>12</duration><type>half</type><time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification>${orn(`<tremolo type="${type}">3</tremolo>`)}</note>`
    const xml = score(
      `<measure number="1">${g}${q('C', orn('<tremolo type="single">1</tremolo>'))}${q('D', orn('<tremolo type="unmeasured">3</tremolo>'))}${pair('C', 'start')}${pair('E', 'stop')}</measure>` +
        `<measure number="2">${q('E', orn('<trill-mark/><wavy-line type="start" number="1"/><wavy-line type="stop" number="1"/>'))}${q('E', orn('<trill-mark/><accidental-mark placement="above">natural</accidental-mark>'))}${q('D', orn('<turn/>'), 5)}${q('B', orn('<inverted-mordent/>'))}</measure>` +
        `<measure number="3">${q('F', '<accidental>natural</accidental>')}${q('E', orn('<trill-mark/>'))}${q('A', orn('<mordent/>'))}${direction('<words>♮</words>')}${q('E', orn('<trill-mark/>'), 5)}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report).toEqual([])
    const one = events(doc)
    expect(one.map((e) => e.trem)).toEqual([
      { marks: 1 },
      { marks: 3, unmeasured: true },
      { marks: 3, pair: true },
      undefined,
    ])
    expect(one[2]).toMatchObject({ pitch: 60, dur: { base: 4 } })
    expect(one[2]!.tuplet).toBeUndefined()
    expect(one[3]).toMatchObject({ pitch: 64, dur: { base: 4 } })
    expect(events(doc, 1).map((e) => e.orn)).toEqual([
      { type: 'trill', upper: 66, line: true },
      { type: 'trill', upper: 65, accUpper: 0 },
      { type: 'turn', upper: 76, lower: 72 },
      { type: 'invertedMordent', upper: 72 },
    ])
    // F natural earlier in the measure; the natural written as words above the last trill
    expect(events(doc, 2).map((e) => e.orn)).toEqual([
      undefined,
      { type: 'trill', upper: 65 },
      { type: 'mordent', lower: 67 },
      { type: 'trill', upper: 77, accUpper: 0 },
    ])
    full(doc)
    await roundTrip(doc)
  })

  it('musicxml keeps pizz., arco, octave shifts, words, rehearsal marks and mid-bar tempos', async () => {
    const xml = score(
      `<measure number="1">${attrs}${direction('<rehearsal>A</rehearsal>|<words>dolce</words>')}${direction('<words>pizz.</words>', '<sound pizzicato="yes"/>')}${q('C')}${q('D')}${direction('<metronome><beat-unit>quarter</beat-unit><per-minute>60</per-minute></metronome>', '<sound tempo="60"/>')}${direction('<octave-shift type="down" size="8" number="1"/>')}${q('E', '', 5)}${direction('<octave-shift type="stop" size="8" number="1"/>')}${q('F')}</measure>` +
        `<measure number="2">${direction('<words>arco</words>')}${q('G')}${direction('<words>rit.</words>', '<sound tempo="50"/>')}${q('A')}${q('B')}${q('C', '', 5)}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report).toEqual([])
    const one = events(doc)
    expect(one[0]).toMatchObject({ tech: 'pizz', words: ['dolce'], rehearsal: 'A' })
    expect(one[2]).toMatchObject({ ottava: '8va', pitch: 76 })
    expect(one[3]).toMatchObject({ ottava: 'end' })
    expect(events(doc, 1)[0]).toMatchObject({ tech: 'arco' })
    expect(events(doc, 1)[1]).toMatchObject({ words: ['rit.'] })
    expect(doc.sections[0]!.bars[0]!.tempoAt).toEqual([{ at: 96, bpm: 60 }])
    expect(doc.sections[0]!.bars[1]!.tempoAt).toEqual([{ at: 48, bpm: 50 }])
    expect(doc.sections[0]!.bars[1]!.ramp).toBeUndefined()
    await roundTrip(doc)
  })
})

describe('MusicXML import fidelity (schema 4)', () => {
  const staves = (body: string, name = 'Piano', list = '') =>
    `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>${name}</part-name>${list}</score-part></part-list><part id="P1">${body}</part></score-partwise>`
  const twoStaves =
    '<attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>'
  const pitch = (step: string, octave: number) =>
    `<pitch><step>${step}</step><octave>${octave}</octave></pitch>`
  const v = (
    step: string,
    octave: number,
    voice: number,
    staff: number,
    extra = '',
    duration = 48,
    type = 'whole',
  ) =>
    `<note>${pitch(step, octave)}<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><staff>${staff}</staff>${extra}</note>`
  const back = (d = 48) => `<backup><duration>${d}</duration></backup>`
  const track = (doc: MusicDoc, t: number, bar = 0) =>
    doc.sections[0]!.bars[bar]!.notes[doc.tracks[t]!.id]!
  const exported = (doc: MusicDoc) => exportMusicXml(doc).text

  it('musicxml keeps more than four voices per staff and numbers voices per measure', async () => {
    const six = ['C', 'D', 'E', 'F', 'G', 'A']
      .map((s, i) => (i ? back() : '') + v(s, 4, i + 1, 1))
      .join('')
    const xml = staves(
      `<measure number="1">${twoStaves}${v('C', 5, 1, 1)}${back()}${v('C', 3, 5, 2, '<tie type="start"/><notations><tied type="start"/></notations>')}${back()}${v('E', 3, 6, 2)}</measure>` +
        `<measure number="2">${v('G', 3, 1, 2)}${back()}${v('C', 3, 5, 2, '<tie type="stop"/><notations><tied type="stop"/></notations>')}${back()}${v('E', 3, 6, 2)}</measure>` +
        `<measure number="3">${six}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.filter((r) => r.kind === 'dropped')).toEqual([])
    const voiced = (events: NoteEvent[]) => events.map((e) => [e.pitch, e.voice ?? 1])
    // the lower staff: source voices 5 and 6 are its voices 1 and 2 in both measures
    expect(voiced(track(doc, 1))).toEqual([
      [48, 1],
      [52, 2],
    ])
    expect(track(doc, 1)[0]!.tie).toBe(true)
    // voice 1 crosses to the lower staff in measure 2 and takes the lowest free number
    expect(voiced(track(doc, 1, 1))).toEqual([
      [48, 1],
      [52, 2],
      [55, 3],
    ])
    expect(voiced(track(doc, 0, 2))).toEqual([
      [60, 1],
      [62, 2],
      [64, 3],
      [65, 4],
      [67, 5],
      [69, 6],
    ])
    full(doc)
    await roundTrip(doc)
  })

  it('musicxml imports unpitched percussion as drum tracks with General MIDI keys', async () => {
    const list =
      '<score-instrument id="P1-I36"><instrument-name>Bass Drum</instrument-name></score-instrument><score-instrument id="P1-I50"><instrument-name>Crash Cymbal</instrument-name></score-instrument><midi-instrument id="P1-I36"><midi-channel>10</midi-channel><midi-unpitched>36</midi-unpitched></midi-instrument><midi-instrument id="P1-I50"><midi-channel>10</midi-channel><midi-unpitched>50</midi-unpitched></midi-instrument>'
    const hit = (id: string, extra = '', duration = 12, type = 'quarter') =>
      `<note>${extra}<unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>${duration}</duration><instrument id="${id}"/><voice>1</voice><type>${type}</type></note>`
    const xml = staves(
      `<measure number="1">${attrs}<direction><direction-type><dynamics><f/></dynamics></direction-type></direction>${hit('P1-I36')}${hit('P1-I50')}<note><chord/><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>12</duration><instrument id="P1-I36"/><voice>1</voice><type>quarter</type></note><note><grace/><unpitched><display-step>F</display-step><display-octave>5</display-octave></unpitched><instrument id="P1-I50"/><voice>1</voice><type>eighth</type></note>${hit('P1-I36')}<note><rest/><duration>12</duration><voice>1</voice><type>quarter</type></note></measure>`,
      'Percussion',
      list,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(
      report.filter(
        (r) =>
          r.what !== 'voice gap filled with rests' &&
          r.what !== 'underfull voice padded with rests',
      ),
    ).toEqual([])
    expect(doc.tracks.map((t) => [t.name, t.instrument.preset])).toEqual([
      ['Percussion Bass Drum', 'kickDrum'],
      ['Percussion Crash Cymbal', 'crash'],
    ])
    const hits = (t: number) =>
      timeVoice(track(doc, t)).map(({ event: e, start }) => [
        e.pitch,
        start,
        e.grace ?? '',
        e.dyn ?? '',
      ])
    expect(hits(0)).toEqual([
      [35, 0, '', 'f'],
      [35, 48, '', ''],
      [35, 96, '', ''],
      [null, 144, '', ''],
    ])
    expect(hits(1)).toEqual([
      [null, 0, '', 'f'],
      [49, 48, '', ''],
      [49, 96, 'appoggiatura', ''],
      [null, 96, '', ''],
    ])
    full(doc)
    // a sound-only dynamic reaches every instrument of the staff, as a written one does
    const heard = await importMusicXml(
      xml
        .replace('<dynamics><f/></dynamics>', '<words/>')
        .replace(
          '</direction-type></direction>',
          '</direction-type><sound dynamics="54.44"/></direction>',
        ),
    )
    expect([0, 1].map((t) => track(heard.doc, t)[0]!.soundLevel)).toEqual([0.4, 0.4])
    // an unpitched instrument without a General MIDI key plays a woodblock, reported once
    const bare = await importMusicXml(
      staves(
        `<measure number="4">${attrs}${hit('X')}${hit('X')}${hit('X', '', 24, 'half')}</measure>`,
        'Gong',
      ),
    )
    expect(bare.doc.tracks.map((t) => t.instrument.preset)).toEqual(['woodblock'])
    expect(bare.report).toEqual([
      {
        kind: 'approximated',
        part: 'Gong',
        measure: 4,
        what: 'unpitched percussion without a General MIDI percussion preset played by woodblock',
      },
    ])
    expect(track(bare.doc, 0).map((e) => e.pitch)).toEqual([76, 76, 76])
  })

  it('musicxml lengthens an overfull measure instead of dropping notes', async () => {
    const two = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>A</part-name></score-part><score-part id="P2"><part-name>B</part-name></score-part></part-list><part id="P1"><measure number="1">${attrs}${note()}${note()}${note()}${note()}${note()}</measure><measure number="2">${note()}${note()}${note()}${note()}</measure></part><part id="P2"><measure number="1">${attrs}${note()}${note()}${note()}${note()}</measure><measure number="2">${note()}${note()}${note()}${note()}</measure></part></score-partwise>`
    const { doc, report } = await importMusicXml(two)
    expect(report).toEqual([
      {
        kind: 'approximated',
        part: 'A',
        measure: 1,
        what: 'overfull measure lengthened to 240 ticks to keep its notes',
      },
      { kind: 'approximated', part: 'B', measure: 1, what: 'underfull voice padded with rests' },
    ])
    expect(doc.sections[0]!.bars[0]!.partial).toBe(240)
    expect(track(doc, 0).filter((e) => e.pitch !== null)).toHaveLength(5)
    full(doc)
    await roundTrip(doc)
  })

  it('musicxml splits a measure longer than a bar can be, and no note is lost', async () => {
    // chant: 149 notes in one measure, the 64th held over the place where the longest bar
    // ends, so the first bar is cut a quarter earlier; that note is a chord with words before it
    const q = (_: unknown, i: number) =>
      `<note><pitch><step>${'CDEFGAB'[i % 7]}</step><octave>4</octave></pitch><duration>12</duration><type>quarter</type></note>`
    const line = (n: number) => Array.from({ length: n }, q).join('')
    const held =
      '<direction><direction-type><words>slow</words></direction-type></direction>' +
      [4, 5]
        .map(
          (octave, i) =>
            `<note>${i ? '<chord/>' : ''}<pitch><step>A</step><octave>${octave}</octave></pitch><duration>24</duration><type>half</type></note>`,
        )
        .join('')
    const end = '<barline location="right"><repeat direction="backward"/></barline>'
    const { doc, report } = await importMusicXml(
      score(
        `<measure number="1">${attrs}${line(63)}${held}${line(85)}${end}</measure><measure number="2">${line(4)}</measure>`,
      ),
    )
    expect(report).toEqual([
      {
        kind: 'approximated',
        part: 'Piano',
        measure: 1,
        what: 'measure longer than 16 whole notes split into 3 bars',
      },
    ])
    const bars = doc.sections[0]!.bars
    expect(bars.map((b) => b.partial)).toEqual([63 * 48, 64 * 48, 23 * 48, undefined])
    expect(bars.map((b) => b.repeatEnd)).toEqual([undefined, undefined, 2, undefined])
    expect(bars.map((_, i) => track(doc, 0, i).length)).toEqual([63, 63, 23, 4])
    expect(eventPitches(track(doc, 0, 1)[0]!)).toEqual([69, 81])
    full(doc)
    await roundTrip(doc)
  })

  it('musicxml splits a measure of two voices, and it is written back as it was read', async () => {
    const line = Array.from({ length: 70 }, () => note()).join('')
    const { doc, report } = await importMusicXml(
      score(
        `<measure number="1">${attrs}${line}<backup><duration>840</duration></backup>${line.replaceAll('<type>', '<voice>2</voice><type>')}</measure>`,
      ),
    )
    expect(report).toEqual([
      {
        kind: 'approximated',
        part: 'Piano',
        measure: 1,
        what: 'measure longer than 16 whole notes split into 2 bars',
      },
    ])
    expect(doc.sections[0]!.bars.map((_, i) => track(doc, 0, i).length)).toEqual([128, 12])
    full(doc)
    await roundTrip(doc)
  })

  it('musicxml silences a notehead-less placeholder and gives its turn to the sounding note', async () => {
    // As OpenScore writes Haydn's turn between two notes (Op. 76 No. 3, II, bar 3).
    const q = (step: string, octave: number, type = 'quarter', duration = 12) =>
      `<note>${pitch(step, octave)}<duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`
    const hiddenRest = (duration: number, type: string) =>
      `<note print-object="no"><rest/><duration>${duration}</duration><voice>2</voice><type>${type}</type></note>`
    const placeholder = (step: string, octave: number, orn: string) =>
      `<note>${pitch(step, octave)}<duration>6</duration><voice>2</voice><type>eighth</type><stem>none</stem><notehead>none</notehead><notations><ornaments><${orn}/></ornaments></notations></note>`
    const measure = (orn: string) =>
      `${q('C', 5)}${q('B', 4)}${q('A', 4)}${q('B', 4, 'eighth', 6)}${q('G', 4, 'eighth', 6)}${back(48)}${hiddenRest(24, 'half')}${hiddenRest(6, 'eighth')}${placeholder('A', 4, orn)}<forward><duration>12</duration></forward>`
    // nothing sounds under the last one, so it still plays
    const alone = `<note><rest/><duration>48</duration><voice>1</voice><type>whole</type></note>${back(48)}${hiddenRest(24, 'half')}${placeholder('E', 5, 'turn')}<forward><duration>18</duration></forward>`
    const { doc, report } = await importMusicXml(
      score(
        `<measure number="1">${attrs}${measure('turn')}</measure><measure number="2">${measure('inverted-turn')}</measure><measure number="3">${alone}</measure>`,
      ),
    )
    const silenced =
      'placeholder note without a notehead silenced; its ornament moved to the sounding note'
    expect(report).toEqual([
      { kind: 'approximated', part: 'Piano', measure: 1, what: silenced },
      { kind: 'approximated', part: 'Piano', measure: 2, what: silenced },
      {
        kind: 'approximated',
        part: 'Piano',
        measure: 3,
        what: 'underfull voice padded with rests',
      },
    ])
    const bar1 = track(doc, 0, 0)
    expect(bar1.map((e) => e.pitch)).toEqual([72, 71, 69, 71, 67])
    expect(bar1.some((e) => e.voice)).toBe(false)
    expect(bar1[2]!.orn).toEqual({ type: 'delayedTurn', upper: 71, lower: 67 })
    expect(track(doc, 0, 1)[2]!.orn).toEqual({ type: 'delayedInvertedTurn', upper: 71, lower: 67 })
    const bar3 = track(doc, 0, 2)
    expect(bar3.filter((e) => e.pitch !== null)).toEqual([
      { pitch: 76, dur: { base: 8 }, voice: 2, orn: { type: 'turn', upper: 77, lower: 74 } },
    ])
    full(doc)
  })

  it('musicxml keeps a measure that ends early in every part short', async () => {
    const two = (second: string, other: string) =>
      `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>A</part-name></score-part><score-part id="P2"><part-name>B</part-name></score-part></part-list><part id="P1"><measure number="1">${attrs}${note()}${note()}${note()}${note()}</measure><measure number="2">${second}</measure><measure number="X1" implicit="yes">${note()}${note()}</measure><measure number="3">${note()}${note()}${note()}${note()}</measure></part><part id="P2"><measure number="1">${attrs}${note()}${note()}${note()}${note()}</measure><measure number="2">${other}</measure><measure number="X1" implicit="yes">${note()}${note()}</measure><measure number="3">${note()}${note()}${note()}${note()}</measure></part></score-partwise>`
    const short = await importMusicXml(two(note() + note(), note() + note()))
    expect(short.report).toEqual([])
    expect(short.doc.sections[0]!.bars.map((b) => b.partial)).toEqual([
      undefined,
      96,
      96,
      undefined,
    ])
    full(short.doc)
    await roundTrip(short.doc)
    // one part that fills the measure keeps it whole; the other is padded with rests
    const filled = await importMusicXml(
      two(note() + note(), note() + note() + '<forward><duration>24</duration></forward>'),
    )
    expect(filled.doc.sections[0]!.bars[1]!.partial).toBeUndefined()
    expect(filled.report).toEqual([
      { kind: 'approximated', part: 'A', measure: 2, what: 'underfull voice padded with rests' },
      { kind: 'approximated', part: 'B', measure: 2, what: 'underfull voice padded with rests' },
    ])
  })

  it('musicxml completes cross-staff tuplets with rests', async () => {
    const sext = (step: string, octave: number, staff: number, mark = '') =>
      `<note>${pitch(step, octave)}<duration>2</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>6</actual-notes><normal-notes>4</normal-notes></time-modification><staff>${staff}</staff>${mark ? `<notations><tuplet type="${mark}"/></notations>` : ''}</note>`
    const group = (staffOfLast: number) =>
      ['C', 'D', 'E', 'F', 'G'].map((s, i) => sext(s, 5, 1, i ? '' : 'start')).join('') +
      sext('A', 3, staffOfLast, 'stop')
    const xml = staves(
      `<measure number="1"><attributes><divisions>12</divisions><time><beats>2</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>${group(2)}${group(1)}${back(24)}${v('C', 3, 5, 2, '', 12, 'quarter')}${v('D', 3, 5, 2, '', 12, 'quarter')}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(
      report.filter((r) => /tuplet|rounded|overlap|dropped/.test(r.what) || r.kind === 'dropped'),
    ).toEqual([])
    const timed = (t: number) =>
      timeVoice(voiceEvents(track(doc, t), 1)).map(({ event: e, start, ticks }) => [
        e.pitch,
        start,
        ticks,
      ])
    expect(timed(0).slice(0, 6)).toEqual([
      [72, 0, 8],
      [74, 8, 8],
      [76, 16, 8],
      [77, 24, 8],
      [79, 32, 8],
      [null, 40, 8],
    ])
    expect(track(doc, 0)[0]!.tuplet).toEqual({ n: 6, m: 4, unit: 16 })
    // the lower staff: rests of the group up to the note written there
    expect(timed(1).filter(([p]) => p === 57)).toEqual([[57, 40, 8]])
    expect(track(doc, 1).find((e) => e.tuplet)).toBeDefined()
    full(doc)
    await roundTrip(doc)
  })

  // Liszt, Hungarian Rhapsody No. 2, the cadenzas (PDMX/MuseScore encoding, 480 divisions)
  const cadenza = (body: string) =>
    staves(
      `<measure number="1"><attributes><divisions>480</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>${body}</measure>`,
    )
  const run = (
    steps: string[],
    d: number,
    type: string,
    ratio: string,
    {
      staff = (_: number): number => 1,
      start = true,
      stop = true,
    }: { staff?: (i: number) => number; start?: boolean; stop?: boolean } = {},
  ) =>
    steps
      .map((s, i) => {
        const [n, m, normal] = ratio.split(/[:/]/)
        const mark = start && i === 0 ? 'start' : stop && i === steps.length - 1 ? 'stop' : ''
        return `<note>${pitch(s[0]!, Number(s[1]))}<duration>${d}</duration><voice>1</voice><type>${type}</type><time-modification><actual-notes>${n}</actual-notes><normal-notes>${m}</normal-notes>${normal ? `<normal-type>${normal}</normal-type>` : ''}</time-modification><staff>${staff(i)}</staff>${mark ? `<notations><tuplet type="${mark}"/></notations>` : ''}</note>`
      })
      .join('')
  const pitches = (doc: MusicDoc, t: number) =>
    track(doc, t).flatMap((e) => (e.pitch === null ? [] : eventPitches(e)))

  it('musicxml keeps a 59:16 run of 32nds note for note', async () => {
    // each 32nd's duration rounds 16.27 divisions to 16
    const steps = Array.from(
      { length: 59 },
      (_, i) => `${'CDEFGAB'[i % 7]}${5 + (Math.floor(i / 7) % 2)}`,
    )
    const { doc, report } = await importMusicXml(cadenza(run(steps, 16, '32nd', '59:16')))
    expect(
      report.filter((r) => /tuplet|dropped|rounded/.test(r.what) || r.kind === 'dropped'),
    ).toEqual([])
    expect(pitches(doc, 0)).toHaveLength(59)
    expect(track(doc, 0)[0]!.tuplet).toEqual({ n: 59, m: 16, unit: 32 })
    expect(parseMusicFile(serialize(doc))).toEqual(doc)
    full(doc)
    await roundTrip(doc)
  })

  it('musicxml keeps a 40:8 run of 32nds that alternates between the staves', async () => {
    const steps = Array.from({ length: 64 }, (_, i) => (i % 2 ? 'A5' : 'G4'))
    const xml = cadenza(
      `<attributes><staves>2</staves></attributes>${run(steps, 12, '32nd', '40:8/16th', { staff: (i) => (i % 2 ? 1 : 2), stop: false })}` +
        run(['A5', 'G5', 'F5', 'G5', 'A5', 'A5', 'B5', 'B5'], 24, '16th', '40:8/16th', {
          start: false,
        }),
    )
    const { doc, report } = await importMusicXml(xml)
    expect(
      report.filter((r) => /tuplet|dropped|rounded/.test(r.what) || r.kind === 'dropped'),
    ).toEqual([])
    expect(pitches(doc, 0)).toHaveLength(40)
    expect(pitches(doc, 1)).toHaveLength(32)
    full(doc)
    await roundTrip(doc, report)
  })

  it('musicxml keeps a cross-staff 63:16 run whose gap has no written value', async () => {
    // a half rest, a forward of 71 (4.66 of the run's 32nds), 26 notes over both staves, a half rest
    const half = (mark: string) =>
      `<note><rest/><duration>244</duration><voice>1</voice><type>half</type><time-modification><actual-notes>63</actual-notes><normal-notes>16</normal-notes><normal-type>32nd</normal-type></time-modification><staff>2</staff><notations><tuplet type="${mark}"/></notations></note>`
    const steps = ['F3', 'G3', 'B3', 'A3', 'G3', 'A3', 'B3', 'C4', 'D4', 'E4', 'F4']
    const notes = [
      ...steps,
      ...steps.map((s) => s[0]! + (Number(s[1]) + 1)),
      'F5',
      'G5',
      'B5',
      'A5',
    ]
    const xml = cadenza(
      `<attributes><staves>2</staves></attributes>${half('start')}<forward><duration>71</duration></forward>` +
        run(notes, 15, '32nd', '63:16/32nd', {
          staff: (i) => (i % 11 < 4 ? 1 : 2),
          start: false,
          stop: false,
        }) +
        `${half('stop')}<forward><duration>5</duration></forward>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.filter((r) => r.kind === 'dropped' || /flattened/.test(r.what))).toEqual([])
    expect(pitches(doc, 0)).toHaveLength(12)
    expect(pitches(doc, 1)).toHaveLength(14)
    // the gap's 27.96 written ticks round to 27: its notes move by a quarter of a tick
    expect(timeVoice(track(doc, 0)).find((t) => t.event.pitch !== null)!.start).toBeCloseTo(
      ((96 + 27) * 16) / 63,
      6,
    )
    full(doc)
    await roundTrip(doc, report)
  })

  it('musicxml keeps a tuplet whose voice stacks a rest over its notes', async () => {
    // a 17:7 run of 16ths, with a rest written in the same voice over its end
    const xml = cadenza(
      `<note>${pitch('C', 5)}<duration>120</duration><voice>1</voice><type>16th</type></note>` +
        run(['F4', 'G4', 'F4', 'E4'], 99, 'eighth', '17:7/16th', { stop: false }) +
        `<backup><duration>35</duration></backup><note><rest/><duration>480</duration><voice>1</voice><type>quarter</type></note><backup><duration>445</duration></backup>` +
        run(['F4', 'B4'], 99, 'eighth', '17:7/16th', { start: false, stop: false }) +
        '<forward><duration>1</duration></forward>' +
        run(['B4', 'B4', 'B4', 'B4', 'B4'], 49, '16th', '17:7/16th', { start: false }),
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.filter((r) => r.kind === 'dropped' || /flattened/.test(r.what))).toEqual([])
    expect(pitches(doc, 0)).toEqual([72, 65, 67, 65, 64, 65, 71, 71, 71, 71, 71, 71])
    expect(track(doc, 0)[1]!.tuplet).toEqual({ n: 17, m: 7, unit: 16 })
    full(doc)
  })

  it('musicxml keeps the notes a rest is stacked over in one voice', async () => {
    // Holst, Jupiter, bar 316: a 7:8 run, a 32nd, a quarter rest written back over the
    // run's second half in the same voice, then that half's seven 32nds
    const plain = (steps: string[]) =>
      steps
        .map(
          (s) =>
            `<note>${pitch(s[0]!, Number(s[1]))}<duration>60</duration><voice>1</voice><type>32nd</type></note>`,
        )
        .join('')
    const rest = (mark = '') =>
      `<backup><duration>60</duration></backup><note><rest/><duration>480</duration><voice>1</voice><type>quarter</type>${mark}</note><backup><duration>420</duration></backup>`
    const bar = (mark = '') =>
      cadenza(
        run(['D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'], 69, '32nd', '7:8') +
          plain(['D5']) +
          rest(mark) +
          plain(['E5', 'F5', 'G5', 'A5', 'B5', 'C6', 'D6']),
      )
    const { doc, report } = await importMusicXml(bar())
    expect(report.filter((r) => r.kind === 'dropped')).toEqual([])
    expect(pitches(doc, 0)).toEqual([62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86])
    full(doc)
    // a rest with a mark is not left out
    const marked = await importMusicXml(bar('<notations><fermata/></notations>'))
    expect(track(marked.doc, 0).some((e) => e.pitch === null && e.art?.includes('fermata'))).toBe(
      true,
    )
  })

  it('musicxml moves a rest written back over a rest or a cue, as before', async () => {
    // a quarter, back an eighth, a half rest, back a dotted quarter, then a quarter rest or cue
    const after = (last: string) =>
      staves(
        `<measure number="1"><attributes><divisions>12</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>` +
          `<note>${pitch('C', 4)}<duration>12</duration><voice>1</voice><type>quarter</type></note>` +
          `<backup><duration>6</duration></backup><note><rest/><duration>24</duration><voice>1</voice><type>half</type></note>` +
          `<backup><duration>18</duration></backup>${last}</measure>`,
      )
    for (const last of [
      '<note><rest/><duration>12</duration><voice>1</voice><type>quarter</type></note>',
      `<note><cue/>${pitch('E', 4)}<duration>12</duration><voice>1</voice><type>quarter</type></note>`,
    ]) {
      const { doc, report } = await importMusicXml(after(last))
      expect(report.map((r) => r.what)).not.toContain('rest over notes in one voice left out')
      expect(pitches(doc, 0)).toEqual([60])
    }
  })

  it('musicxml keeps a marked rest over a tuplet in one voice', async () => {
    const xml = cadenza(
      run(['C4', 'D4'], 160, 'eighth', '3:2', { stop: false }) +
        '<backup><duration>80</duration></backup><note><rest/><duration>240</duration><voice>1</voice><type>eighth</type><notations><fermata/></notations></note><backup><duration>160</duration></backup>' +
        run(['E4'], 160, 'eighth', '3:2', { start: false }),
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.map((r) => r.what)).not.toContain(
      "rest over a tuplet's notes in one voice left out",
    )
    expect(track(doc, 0).some((e) => e.pitch === null && e.art?.includes('fermata'))).toBe(true)
  })

  it('musicxml keeps a grace note before a cross-staff tuplet that opens with a rest', async () => {
    // a 5:2 group of 64ths, marked on the lower staff; the upper staff's part starts off the grid
    const staffOf = [2, 2, 1, 1, 2]
    const notes = run(['C3', 'D3', 'E5', 'F5', 'G3'], 12, '64th', '5:2', {
      staff: (i) => staffOf[i]!,
    }).split('</note>')
    const grace = `<note><grace slash="yes"/>${pitch('D', 5)}<voice>1</voice><type>32nd</type><staff>1</staff></note>`
    const xml = cadenza(
      `<attributes><staves>2</staves></attributes>${notes.slice(0, 2).join('</note>')}</note>${grace}${notes.slice(2).join('</note>')}`,
    )
    const { doc } = await importMusicXml(xml)
    const kinds = track(doc, 0).map((e) =>
      e.grace ? 'grace' : e.pitch === null ? 'rest' : e.pitch,
    )
    expect(kinds.slice(0, 4)).toEqual(['rest', 'grace', 76, 77])
    expect(checkScore(doc).filter((i) => /grace/.test(i.code))).toEqual([])
    full(doc)
  })

  it('musicxml keeps a written rest of a tuplet shorter than half a tick', async () => {
    // 40:4 64ths last 0.3 ticks each; the twelfth is written on the other staff
    const steps = Array.from({ length: 40 }, (_, i) => `${'CDEFGAB'[i % 7]}5`)
    const xml = cadenza(
      `<attributes><staves>2</staves></attributes>${run(steps, 3, '64th', '40:4', { staff: (i) => (i === 11 ? 2 : 1) })}`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.filter((r) => r.kind === 'dropped' || /flattened/.test(r.what))).toEqual([])
    expect(pitches(doc, 0)).toHaveLength(39)
    expect(pitches(doc, 1)).toHaveLength(1)
    full(doc)
  })

  it('musicxml ends a tuplet without marks where its notes fill a span', async () => {
    const n = (type: string, d: number, ratio: string) =>
      `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${d}</duration><voice>1</voice><type>${type}</type><time-modification><actual-notes>${ratio[0]}</actual-notes><normal-notes>${ratio[2]}</normal-notes></time-modification></note>`
    const read = async (notes: string) => {
      const { doc, report } = await importMusicXml(
        score(
          `<measure number="1"><attributes><divisions>480</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>${notes}</measure>`,
        ),
      )
      expect(report.filter((r) => /flattened|moved|rounded/.test(r.what))).toEqual([])
      return track(doc, 0).map((e) => [e.dur.base, ...(e.tuplet ? [e.tuplet.unit] : [])])
    }
    const eighth = n('eighth', 160, '3:2')
    const quarter = n('quarter', 320, '3:2')
    // two triplets in a row, of eighths, and of a quarter and an eighth each way round
    expect(await read(eighth.repeat(6))).toEqual([[8, 8], [8], [8], [8, 8], [8], [8]])
    expect(await read(eighth + quarter + quarter + eighth)).toEqual([[8, 8], [4], [4, 8], [8]])
    // three quarters fill no span before the last
    expect(await read(quarter.repeat(3))).toEqual([[4, 4], [4], [4]])
    // 480 divisions round a septuplet's notes
    const seven = n('16th', 69, '7:4').repeat(6) + n('16th', 66, '7:4')
    expect((await read(seven + seven)).map((e) => e.length)).toEqual([
      2, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1,
    ])
  })

  it('musicxml keeps a triplet whose notes slip by less than half a tick, either way', async () => {
    // eighth triplets at 480 divisions; 5 divisions are half a tick
    const triplet = (move: string) =>
      cadenza(
        `${run(['C4'], 160, 'eighth', '3:2', { stop: false })}${move}${run(['D4', 'E4'], 160, 'eighth', '3:2', { start: false })}`,
      )
    for (const [move, kept] of [
      ['<backup><duration>4</duration></backup>', true],
      ['<backup><duration>5</duration></backup>', false],
      ['<backup><duration>6</duration></backup>', false],
      ['<forward><duration>4</duration></forward>', true],
      ['<forward><duration>5</duration></forward>', false],
      ['<forward><duration>6</duration></forward>', false],
    ] as const) {
      const { doc, report } = await importMusicXml(triplet(move))
      expect([move, !!track(doc, 0)[0]!.tuplet]).toEqual([move, kept])
      expect(report.some((r) => /flattened/.test(r.what))).toBe(!kept)
    }
  })

  it('musicxml keeps a triplet whose third note is marked as a new start', async () => {
    // Cádiz bar 56 as transcribed: the triplet's marks read start, stop, start
    const n = (step: string, alter: number, d: number, type: string, more = '') =>
      `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>4</octave></pitch><duration>${d}</duration><voice>1</voice><type>${type}</type>${more}</note>`
    const third = (mark: string) =>
      `<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="${mark}"/></notations>`
    const xml = score(
      `<measure number="56"><attributes><divisions>12</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>` +
        n('E', 0, 6, 'eighth') +
        n('D', 1, 2, '16th', third('start')) +
        n('E', 0, 2, '16th', third('stop')) +
        n('D', 1, 2, '16th', third('start')) +
        n('A', 0, 6, 'eighth') +
        n('A', 0, 6, 'eighth') +
        n('G', 1, 12, 'quarter') +
        '</measure>',
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.filter((r) => /tuplet|dropped|gap|overlap/.test(r.what))).toEqual([])
    const events = track(doc, 0)
    expect(events.map((e) => e.pitch)).toEqual([64, 63, 64, 63, 69, 69, 68])
    expect(events[1]!.tuplet).toEqual({ n: 3, m: 2, unit: 16 })
    full(doc)
  })

  it('musicxml closes adjacent quarter-and-eighth triplets written without a normal type', async () => {
    const n = (step: string, d: number, type: string, mark: string) =>
      `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${d}</duration><voice>1</voice><type>${type}</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="${mark}"/></notations></note>`
    const xml = score(
      `<measure number="1"><attributes><divisions>12</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>` +
        n('C', 8, 'quarter', 'start') +
        n('D', 4, 'eighth', 'stop') +
        n('E', 8, 'quarter', 'start') +
        n('F', 4, 'eighth', 'stop') +
        '</measure>',
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.filter((r) => /tuplet|dropped|gap|overlap/.test(r.what))).toEqual([])
    const events = track(doc, 0)
    const eighths = { n: 3, m: 2, unit: 8 }
    expect(events.map((e) => [e.pitch, e.tuplet])).toEqual([
      [60, eighths],
      [62, undefined],
      [64, eighths],
      [65, undefined],
    ])
    full(doc)
  })

  it('musicxml keeps arpeggios, staccatissimo, marcato and chord-member velocities', async () => {
    const arp = '<notations><arpeggiate/></notations>'
    const xml = score(
      `<measure number="1">${attrs}<note dynamics="80">${pitch('C', 4)}<duration>12</duration><type>quarter</type>${arp}</note><note dynamics="60"><chord/>${pitch('E', 4)}<duration>12</duration><type>quarter</type>${arp}</note><note dynamics="40"><chord/>${pitch('G', 4)}<duration>12</duration><type>quarter</type>${arp}</note>` +
        `<note>${pitch('D', 4)}<duration>12</duration><type>quarter</type><notations><arpeggiate direction="down"/></notations></note><note><chord/>${pitch('F', 4)}<duration>12</duration><type>quarter</type><notations><arpeggiate direction="down"/></notations></note>` +
        `${note('<notations><articulations><staccatissimo/></articulations></notations>')}${note('<notations><articulations><strong-accent type="up"/></articulations></notations>')}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report).toEqual([])
    const events = track(doc, 0)
    expect(events[0]).toEqual({
      pitch: 60,
      chord: [64, 67],
      dur: { base: 4 },
      vel: 0.8,
      arp: 'up',
      chordVel: [0.6, 0.4],
    })
    expect(events[1]).toMatchObject({ pitch: 62, chord: [65], arp: 'down' })
    expect(events[1]!.chordVel).toBeUndefined()
    expect(events[2]!.art).toEqual(['staccatissimo'])
    expect(events[3]!.art).toEqual(['marcato'])
    expect(exported(doc)).toContain('<strong-accent/>')
    await roundTrip(doc)
  })

  it('musicxml keeps the level when a level and an accent dynamic meet', async () => {
    const dyn = (mark: string) =>
      `<direction><direction-type><dynamics><${mark}/></dynamics></direction-type></direction>`
    const { doc, report } = await importMusicXml(
      score(
        `<measure number="1">${attrs}${dyn('ff')}${dyn('fz')}${note()}${dyn('sf')}${dyn('p')}${note()}${note()}${note()}</measure>`,
      ),
    )
    expect(track(doc, 0).map((e) => e.dyn)).toEqual(['ff', 'p', undefined, undefined])
    // one report per part, measure and kind
    expect(report.filter((r) => /dynamic/.test(r.what))).toEqual([
      {
        kind: 'approximated',
        part: 'Piano',
        measure: 1,
        what: 'level and accent dynamic at one event; level kept',
      },
    ])
  })
  it('musicxml applies the pedal to every staff at its exact time and merges stop-start into change', async () => {
    const pedal = (type: string, offset = 0) =>
      `<direction><direction-type><pedal type="${type}"/></direction-type>${offset ? `<offset>${offset}</offset>` : ''}<staff>2</staff></direction>`
    const xml = staves(
      `<measure number="1">${twoStaves}${v('C', 5, 1, 1, '', 24, 'half')}${v('D', 5, 1, 1, '', 24, 'half')}${back()}${pedal('start')}${pedal('stop', 18)}${pedal('stop', 24)}${pedal('start', 24)}${v('C', 3, 5, 2)}</measure>` +
        `<measure number="2"><sound damper-pedal="no"/>${v('E', 5, 1, 1)}${back()}${v('E', 3, 5, 2)}</measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report).toEqual([])
    const marks = (t: number, bar = 0) =>
      track(doc, t, bar).map((e) => [e.pitch, e.pedal ?? '', e.pedalAt ?? []])
    expect(marks(0)).toEqual([
      [72, 'down', [{ at: 72, pedal: 'up' }]],
      [74, 'change', []],
    ])
    expect(marks(1)).toEqual([
      [
        48,
        'down',
        [
          { at: 72, pedal: 'up' },
          { at: 96, pedal: 'change' },
        ],
      ],
    ])
    expect(marks(0, 1)).toEqual([[76, 'up', []]])
    expect(marks(1, 1)).toEqual([[52, 'up', []]])
    await roundTrip(doc)
  })

  it('musicxml spells pitches from the key signature: flats in flat keys, sharps in sharp keys', async () => {
    const doc = newScore('Spelling')
    doc.tracks = doc.tracks.filter((t) => t.id === 'melody')
    const quarter = (pitch: number, extra: Partial<NoteEvent> = {}): NoteEvent => ({
      pitch,
      dur: { base: 4 },
      ...extra,
    })
    const bars = doc.sections[0]!.bars
    bars.forEach((bar) => delete bar.chords)
    // F major: Bb; Eb major: Eb Ab Bb; D major: F# C#; C major: a chromatic black key
    bars[0]!.key = 'F major'
    bars[0]!.notes.melody = [
      quarter(70),
      quarter(65),
      quarter(70, { orn: { type: 'trill', upper: 72 } }),
      quarter(60),
    ]
    bars[1]!.key = 'Eb major'
    bars[1]!.notes.melody = [quarter(63), quarter(68), quarter(70), quarter(66)]
    bars[2]!.key = 'D major'
    bars[2]!.notes.melody = [quarter(66), quarter(73), quarter(70), quarter(62)]
    bars[3]!.key = 'C major'
    bars[3]!.notes.melody = [quarter(61), quarter(70), quarter(59), quarter(60)]
    const { text, report } = exportMusicXml(doc)
    expect(report.filter((r) => !/mix/.test(r.what))).toEqual([])
    const pitches = [
      ...text.matchAll(
        /<pitch><step>([A-G])<\/step>(?:<alter>(-?\d)<\/alter>)?<octave>(\d)<\/octave><\/pitch>/g,
      ),
    ].map((m) => `${m[1]}${m[2] === '1' ? '#' : m[2] === '-1' ? 'b' : ''}${m[3]}`)
    expect(pitches).toEqual([
      ...['Bb4', 'F4', 'Bb4', 'C4'],
      ...['Eb4', 'Ab4', 'Bb4', 'Gb4'],
      ...['F#4', 'C#5', 'A#4', 'D4'],
      ...['C#4', 'A#4', 'B3', 'C4'],
    ])
    // the trill's upper note is the letter above Bb: C, written without an accidental-mark change
    const again = await importMusicXml(text)
    expect(again.doc.sections[0]!.bars[0]!.notes.track1![2]!.orn).toEqual({
      type: 'trill',
      upper: 72,
    })
  })
})
