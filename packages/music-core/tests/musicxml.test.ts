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
import { importMusicXml as importWithMix, exportMusicXml } from '../src/interchange/musicxml'
import { children, child, number, value } from '../src/interchange/musicxml-xml'
import { musicXmlText, readXml } from '../src/interchange/musicxml-xml'
import { checkScore } from '../src/check'
import { parseMusicFile } from '../src/file'
import {
  eventPitches,
  newScore,
  sectionContexts,
  timeVoice,
  voiceEvents,
  type MusicDoc,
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
async function roundTrip(doc: MusicDoc) {
  const exported = exportMusicXml(doc)
  expect(exported.text).toContain('<!DOCTYPE score-partwise PUBLIC')
  expect(exported.report).toEqual([])
  const again = await importMusicXml(exported.text)
  expect(again.report).toEqual([])
  expect(again.doc).toEqual(doc)
  expect((await importMusicXml(exportMusicXml(again.doc).text)).doc).toEqual(doc)
}
const full = (doc: MusicDoc) =>
  expect(checkScore(doc).filter((i) => i.code.startsWith('bar-'))).toEqual([])

describe('MusicXML', () => {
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
      'arpeggiate',
      'glissando',
      'lyrics',
      'second ornament turn',
      'second ornament mordent',
    ])
      expect(report.filter((r) => r.what === what)).toEqual([
        { kind: 'dropped', part: 'Piano', measure: 17, what },
      ])
    for (const what of ['slur', 'trill-mark', 'tremolo', 'ppp as pp'])
      expect(report.some((r) => r.what === what)).toBe(false)
    expect(doc.sections[0]?.bars[0]?.notes.track1?.[0]).toMatchObject({
      dyn: 'ppp',
      art: ['staccato', 'accent'],
      slur: { start: [1] },
      orn: { type: 'trill', upper: 62 },
      trem: { marks: 3 },
    })
    full(doc)
    await roundTrip(doc)
  })
  it('musicxml fills and reports unwritable timing mechanically', async () => {
    const xml = score(
      `<measure number="0">${attrs}<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>128th</type></note><attributes><key><fifths>1</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time></attributes><harmony><root><root-step>C</root-step></root><kind>major</kind><offset>1</offset></harmony><note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><type>quarter</type><cue/></note></measure><measure number="1"><note><rest measure="yes"/><duration>24</duration></note></measure>`,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report.length).toBeGreaterThan(3)
    expect(report.every((r) => r.part === 'Piano' && r.measure === 0)).toBe(true)
    expect(doc.sections[0]?.bars[1]?.key).toBe('G major')
    expect(doc.sections[0]?.bars[1]?.timeSig).toEqual([2, 4])
    expect(report.some((r) => r.what.includes('off-beat harmony'))).toBe(true)
    expect(report.some((r) => r.what.includes('unpitched'))).toBe(true)
    full(doc)
    await roundTrip(doc)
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
    expect(events.map((e) => e.hairpin)).toEqual(['cresc', 'dim', 'dim', undefined])
    expect(events.map((e) => e.hairpinText)).toEqual([
      { text: 'cresc.' },
      undefined,
      { text: 'decresc.' },
      undefined,
    ])
    expect(report.filter((r) => r.what.includes('hairpin'))).toEqual([])
  })

  it('musicxml reports fifth voices, nested tuplets and ambiguous ramps, and keeps partial chord ties', async () => {
    const voices = [1, 2, 3, 4, 5]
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
      what: 'voice 5 beyond four voices per staff',
    })
    expect(report.some((r) => r.measure === 23 && r.what.includes('ambiguous rit.'))).toBe(true)
    expect(report.some((r) => r.what.includes('partial chord ties'))).toBe(false)
    expect(Object.values(doc.sections[0]!.bars[1]!.notes)[0]![0]!.tie).toEqual([60])
    expect(report.some((r) => r.measure === 25 && r.what.includes('nested tuplets'))).toBe(true)
    full(doc)
    await roundTrip(doc)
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
        kind: 'dropped',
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
      await roundTrip(result.doc)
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
    expect(report.filter((r) => r.what.includes('slur'))).toEqual([])
    expect(events(doc).map((e) => e.slur)).toEqual([
      { start: [1] },
      { start: [2] },
      { end: [2] },
      undefined,
    ])
    expect(events(doc, 1)[0]!.slur).toEqual({ end: [1] })
    expect(events(doc, 1)[1]!.slur).toEqual({ start: [1], end: [1] })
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
      [3, 'dropped', 'sound dynamics 82.22 disagrees with p'],
      [3, 'approximated', 'sfzp as sfp'],
      [3, 'dropped', 'sound dynamics without a written dynamic'],
    ])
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
