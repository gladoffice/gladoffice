// SPDX-License-Identifier: Apache-2.0
/**
 * Kept MusicXML elements (docs/spec/music/score-model.md, Kept MusicXML elements; owner
 * decision, 2026-12-11): what the model does not hold is kept as written and written back.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMusicOps } from '../src/ops'
import { loadStretchRhythm } from '../src'

beforeAll(loadStretchRhythm)
import { exportMusicXml, importMusicXml as importWithMix } from '../src/interchange/musicxml'
import { explainHarmless } from '../src/interchange/report'
import { parseMusicFile, serialize, serializeText } from '../src/file'
import { newScore, type MusicDoc } from '../src/model'
import { withoutParts } from './helpers'

const importMusicXml = (text: string) => importWithMix(text, { defaultMix: false })
const pitch = (step: string, octave: number) =>
  `<pitch><step>${step}</step><octave>${octave}</octave></pitch>`
const whole = (p: string) => `<note>${p}<duration>48</duration><type>whole</type></note>`

/** A grand staff (P1) and a part in another key (P2), two measures each. */
const SOURCE = `<?xml version="1.0"?><score-partwise version="4.0" xmlns:xlink="http://www.w3.org/1999/xlink"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part><score-part id="P2"><part-name>Flute</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef><staff-details number="2"><staff-lines>5</staff-lines></staff-details></attributes>
<direction placement="above"><direction-type><bracket type="start" line-end="down" number="1"/></direction-type><staff>1</staff></direction>
<note>${pitch('C', 4)}<duration>12</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><technical><up-bow/><fingering>1</fingering></technical><articulations><staccato/><breath-mark/></articulations></notations></note>
<note><chord/>${pitch('E', 4)}<duration>12</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><technical><fingering>3</fingering></technical></notations></note>
<note>${pitch('D', 4)}<duration>12</duration><voice>1</voice><type>quarter</type><staff>1</staff><play><mute>straight</mute></play></note>
<direction><direction-type><principal-voice type="start" symbol="Hauptstimme"/></direction-type><staff>1</staff></direction>
<note>${pitch('E', 4)}<duration>12</duration><voice>1</voice><type>quarter</type><staff>1</staff><lyric number="9"><syllabic>single</syllabic><text>la</text></lyric></note>
<direction><direction-type><bracket type="stop" number="1"/></direction-type><offset>-6</offset><voice>1</voice><staff>1</staff></direction>
<note>${pitch('F', 4)}<duration>12</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><glissando type="start"/></notations></note>
<backup><duration>48</duration></backup>
<figured-bass><figure><figure-number>6</figure-number></figure><duration>12</duration></figured-bass>
<direction><direction-type><other-direction>ped. sim.</other-direction></direction-type><staff>2</staff></direction>
<note>${pitch('C', 3)}<duration>48</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
<barline location="right"><bar-style>light-heavy</bar-style><fermata/></barline></measure>
<measure number="2"><link xlink:href="other.musicxml"/><direction><direction-type><dynamics><p/></dynamics></direction-type><staff>1</staff></direction><direction><direction-type><dynamics><f/></dynamics></direction-type><staff>1</staff></direction><sound elevation="10"/>
<note>${pitch('G', 4)}<duration>24</duration><voice>1</voice><type>half</type><staff>1</staff></note>
<attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>
<note>${pitch('G', 3)}<duration>24</duration><voice>1</voice><type>half</type><staff>1</staff></note>
<backup><duration>48</duration></backup><note><rest/><duration>48</duration><voice>5</voice><staff>2</staff></note></measure></part>
<part id="P2"><measure number="1"><attributes><divisions>12</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staff-details><staff-lines>1</staff-lines></staff-details></attributes>${whole(pitch('G', 4))}</measure>
<measure number="2">${whole('<rest/>')}</measure></part></score-partwise>`

const at = (track: string, at: number, xml: string) => ({ track, at, xml })

describe('music kept MusicXML', () => {
  it('musicxml keeps the elements it does not model and writes them back', async () => {
    const { doc, report } = await importMusicXml(SOURCE)
    expect(report.filter((r) => r.kind === 'dropped')).toEqual([])
    expect(
      report
        .filter((r) => r.kind === 'kept')
        .map((r) => r.what)
        .sort(),
    ).toEqual(
      [
        'barline fermata',
        'bracket',
        'breath-mark',
        'figured-bass',
        'fingering',
        'glissando',
        'link',
        'lyric verse above 8',
        'note play',
        'other-direction',
        'principal-voice',
        'sound elevation',
        'up-bow',
      ].sort(),
    )
    // a kept element's report is harmless where the dropped one was (up-bow), and only there
    const explained = explainHarmless(report)
    expect(explained.find((r) => r.what === 'up-bow')?.explained).toMatch(/^harmless by rule/)
    expect(explained.find((r) => r.what === 'glissando')?.explained).toBeUndefined()

    const [one, two] = doc.sections[0]!.bars
    const [c, d, e, f] = one!.notes.track1!
    expect(c).toMatchObject({ pitch: 60, chord: [64], art: ['staccato'] })
    expect(c!.extra).toEqual([
      { xml: '<technical><up-bow/><fingering>1</fingering></technical>' },
      { xml: '<articulations><breath-mark/></articulations>' },
      { xml: '<technical><fingering>3</fingering></technical>', pitch: 64 },
    ])
    expect(d!.extra).toEqual([{ xml: '<play><mute>straight</mute></play>' }])
    expect(e!.extra).toEqual([
      { xml: '<lyric number="9"><syllabic>single</syllabic><text>la</text></lyric>' },
    ])
    expect(f!.extra).toEqual([{ xml: '<glissando type="start"/>' }])
    const barline =
      '<barline location="right"><bar-style>light-heavy</bar-style><fermata/></barline>'
    expect(one!.extra).toHaveLength(9)
    expect(one!.extra).toEqual(
      expect.arrayContaining([
        at(
          'track2',
          0,
          '<attributes><staff-details><staff-lines>5</staff-lines></staff-details></attributes>',
        ),
        at(
          'track1',
          0,
          '<direction placement="above"><direction-type><bracket type="start" line-end="down" number="1"/></direction-type></direction>',
        ),
        at(
          'track1',
          96,
          '<direction><direction-type><principal-voice type="start" symbol="Hauptstimme"/></direction-type></direction>',
        ),
        at(
          'track1',
          120,
          '<direction><direction-type><bracket type="stop" number="1"/></direction-type><voice>1</voice></direction>',
        ),
        at(
          'track2',
          0,
          '<figured-bass><figure><figure-number>6</figure-number></figure></figured-bass>',
        ),
        at(
          'track2',
          0,
          '<direction><direction-type><other-direction>ped. sim.</other-direction></direction-type></direction>',
        ),
        at('track1', 192, barline),
        at('track2', 192, barline),
        // a figure's duration is in the source's divisions: without it, it lasts its note
        // a part's own key the score does not take is not kept (it would undo a transposition)
        at(
          'track3',
          0,
          '<attributes><staff-details><staff-lines>1</staff-lines></staff-details></attributes>',
        ),
      ]),
    )
    expect(two!.notes.track1![0]!.dyn).toBe('f')
    expect(two!.extra).toEqual(
      expect.arrayContaining([
        at(
          'track1',
          0,
          '<direction><direction-type><dynamics><p/></dynamics></direction-type></direction>',
        ),
        at('track1', 0, '<link xlink:href="other.musicxml"/>'),
        at('track1', 0, '<sound elevation="10"/>'),
        at('track1', 96, '<attributes><clef><sign>F</sign><line>4</line></clef></attributes>'),
      ]),
    )
    expect(two!.extra).toHaveLength(4)

    const exported = exportMusicXml(doc)
    expect(exported.report).toEqual([])
    // the prefix a kept link uses is declared
    expect(exported.text).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"')
    for (const xml of [
      '<technical><up-bow/><fingering>1</fingering></technical>',
      '<play><mute>straight</mute></play>',
      '<figured-bass><figure><figure-number>6</figure-number></figure></figured-bass>',
      barline,
    ])
      expect(exported.text).toContain(xml)
    const again = await importMusicXml(exported.text)
    expect(again.report.filter((r) => r.kind === 'dropped')).toEqual([])
    expect(withoutParts(again.doc)).toEqual(withoutParts(doc))
    // and through the file
    const text = serializeText(doc)
    expect(text).toContain('"minor": 1')
    expect(text).toContain('xml[E4]=')
    expect(text).toContain('xml[track1]@120=')
    expect(parseMusicFile(text)).toEqual(doc)
  })

  it('musicxml reads character references as their characters, in kept elements too', async () => {
    const source = SOURCE.replace(
      '<part-name>Flute</part-name>',
      '<part-name>Oboe d&#39;amore</part-name>',
    ).replace('ped. sim.', 'l&#x27;istesso &amp; più')
    const { doc } = await importMusicXml(source)
    expect(doc.tracks[2]!.name).toBe("Oboe d'amore")
    expect(doc.sections[0]!.bars[0]!.extra!.map((x) => x.xml)).toContain(
      '<direction><direction-type><other-direction>l&#39;istesso &amp; più</other-direction></direction-type></direction>',
    )
    expect(withoutParts((await importMusicXml(exportMusicXml(doc).text)).doc)).toEqual(
      withoutParts(doc),
    )
  })

  it('music kept MusicXML: a score without kept elements writes as before', async () => {
    const plain = await importMusicXml(
      SOURCE.replace(/<part id="P1">[\s\S]*?<\/part>/, (p) =>
        p
          .replace(/<notations>[\s\S]*?<\/notations>/g, '')
          .replace(/<(direction|figured-bass|barline|lyric)[\s>][\s\S]*?<\/\1>/g, '')
          .replace(/<sound[^>]*\/>|<link[^>]*\/>|<play>[\s\S]*?<\/play>/g, '')
          .replace(/<attributes><clef number="1">[\s\S]*?<\/attributes>/, ''),
      )
        .replace(/<staff-details[\s\S]*?<\/staff-details>/g, '')
        .replace('<fifths>1</fifths>', '<fifths>0</fifths>'),
    )
    expect(plain.report.filter((r) => r.kind === 'kept')).toEqual([])
    // its piano's two staves name their part, 2.1 of its own (format-ops.md, Versions)
    const text = serializeText(withoutParts(plain.doc))
    expect(text).not.toContain('xml')
    expect(text).not.toContain('"minor"')
    expect(JSON.stringify(plain.doc)).not.toContain('extra')
  })

  it('music kept MusicXML: the file checks lengths, counts and tracks', () => {
    const doc = newScore()
    const track = doc.tracks.find((t) => t.kind === 'notes')!.id
    const bar = doc.sections[0]!.bars[0]!
    const fileWith = (change: (d: MusicDoc) => void) => {
      const copy = structuredClone(doc)
      change(copy)
      return serializeText(copy)
    }
    const ok = fileWith((d) => {
      d.sections[0]!.bars[0]!.extra = [{ track, at: 0, xml: '<sound dynamics="70"/>' }]
    })
    expect(parseMusicFile(ok).sections[0]!.bars[0]!.extra).toEqual([
      { track, at: 0, xml: '<sound dynamics="70"/>' },
    ])
    expect(bar.extra).toBeUndefined()
    // text as written, a line break and braces included
    const words = '<direction><direction-type><words>rit.\n{x}</words></direction-type></direction>'
    const multiline = fileWith((d) => {
      d.sections[0]!.bars[0]!.extra = [{ track, at: 96, xml: words }]
      d.sections[0]!.bars[0]!.notes[track] = [
        { pitch: 60, dur: { base: 1 }, extra: [{ xml: words }] },
      ]
    })
    expect(parseMusicFile(multiline).sections[0]!.bars[0]!.extra![0]!.xml).toBe(words)
    expect(parseMusicFile(multiline).sections[0]!.bars[0]!.notes[track]![0]!.extra![0]!.xml).toBe(
      words,
    )
    // a kept element needs 2.1
    expect(() => parseMusicFile(ok.replace(/\s*"minor": 1,/, ''))).toThrow(/minor/)
    expect(() =>
      parseMusicFile(
        fileWith(
          (d) => void (d.sections[0]!.bars[0]!.extra = [{ track: 'nope', at: 0, xml: '<a/>' }]),
        ),
      ),
    ).toThrow(/"nope" is not a notes track/)
    expect(() =>
      parseMusicFile(
        fileWith(
          (d) =>
            void (d.sections[0]!.bars[0]!.extra = [
              { track, at: 0, xml: `<a>${'x'.repeat(4000)}</a>` },
            ]),
        ),
      ),
    ).toThrow()
    expect(() => parseMusicFile(ok.replace('@0=', '@1.5='))).toThrow()
  })

  it('musicxml round-trips kept marks at grace notes, at one tick, and beside modelled dynamics', async () => {
    const q = (step: string, inner = '') =>
      `<note>${pitch(step, 4)}<duration>12</duration><voice>1</voice><type>quarter</type>${inner}</note>`
    const dyn = (d: string) =>
      `<direction><direction-type><dynamics><${d}/></dynamics></direction-type></direction>`
    const bracket = (type: string) =>
      `<direction><direction-type><bracket type="${type}" number="1" line-end="down"/></direction-type></direction>`
    const xml = SOURCE.replace(
      /<part id="P1">[\s\S]*?<\/part>/,
      `<part id="P1"><measure number="1"><attributes><divisions>12</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>` +
        bracket('start') +
        q('C') +
        `<note><grace/>${pitch('E', 4)}<voice>1</voice><type>eighth</type></note>` +
        dyn('p') +
        dyn('f') +
        bracket('stop') +
        bracket('start') +
        q('D', '<notations><dynamics><p/><f/></dynamics></notations>') +
        bracket('stop') +
        // two dynamics on a grace note: the loser is not kept (written back after the grace
        // note, it would go to the main note)
        dyn('pp') +
        dyn('ff') +
        `<note><grace/>${pitch('G', 4)}<voice>1</voice><type>eighth</type></note>` +
        q('E') +
        q('F') +
        `</measure><measure number="2">${whole('<rest/>')}</measure></part>`,
    )
    const { doc } = await importMusicXml(xml)
    const bar = doc.sections[0]!.bars[0]!
    const [, grace, d] = bar.notes.track1!
    expect(grace!.dyn).toBeUndefined()
    expect(d!.dyn).toBe('f')
    // the earlier of two dynamics in one note is not kept: written back it would win
    expect(d!.extra).toBeUndefined()
    expect(
      bar
        .extra!.filter((x) => x.track === 'track1')
        .map((x) => [x.at, x.xml.match(/type="(\w+)"|<p\/>/)![0]]),
    ).toEqual([
      [0, 'type="start"'],
      [48, 'type="stop"'],
      [48, 'type="start"'],
      [48, '<p/>'],
      [96, 'type="stop"'],
    ])
    expect((await importMusicXml(exportMusicXml(doc).text)).doc).toEqual(doc)
  })

  it('musicxml export writes only well-formed kept elements of their level', async () => {
    const { doc } = await importMusicXml(SOURCE)
    const bad = structuredClone(doc)
    const bar = bad.sections[0]!.bars[0]!
    bar.extra = [
      at('track1', 0, '<note><rest/><duration>48</duration></note>'),
      at('track1', 0, '<direction><direction-type>'),
      at('track1', 0, '<!DOCTYPE x [<!ENTITY e "boom">]><direction>&e;</direction>'),
    ]
    bar.notes.track1![0]!.extra = [
      { xml: '<backup><duration>48</duration></backup>' },
      { xml: '<?xml version="1.0"?><technical/>' },
      { xml: '<!DOCTYPE technical><technical/>' },
    ]
    const { text, report } = exportMusicXml(bad)
    expect(text).not.toContain('<note><rest/><duration>48</duration></note>')
    expect(text).not.toContain('boom')
    expect(text).not.toContain('<backup><duration>48</duration></backup>')
    expect(text).not.toContain('<!DOCTYPE technical>')
    expect(report.map((r) => r.what).sort()).toEqual(
      [
        'kept MusicXML element not written: backup',
        'kept MusicXML element not written: note',
        'kept MusicXML element not written: not well-formed',
        'kept MusicXML element not written: not well-formed',
        'kept MusicXML element not written: not well-formed',
        'kept MusicXML element not written: not well-formed',
      ].sort(),
    )
    // a pipe separates bars in setBarNotes, so kept text with one is braced
    const piped = structuredClone(doc)
    piped.sections[0]!.bars[0]!.notes.track1![0]!.extra = [
      { xml: '<technical><fingering>1|2</fingering></technical>' },
    ]
    expect(serializeText(piped)).toContain(
      'xml={<technical><fingering>1|2</fingering></technical>}',
    )
    expect(report.every((r) => r.kind === 'dropped')).toBe(true)
  })
})

describe('music kept MusicXML edits', () => {
  const ok = (doc: MusicDoc, ops: unknown[]) => {
    const result = applyMusicOps(doc, ops)
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    return result.doc
  }
  it("music kept MusicXML: a note's entry goes with its note and stays when its pitch changes", async () => {
    const { doc } = await importMusicXml(SOURCE)
    const first = (d: MusicDoc) => d.sections[0]!.bars[0]!.notes.track1!
    // a whole move takes the chord pitch's entry with it
    let moved = ok(doc, [
      {
        op: 'moveNotes',
        section: 'score',
        track: 'track1',
        notes: [{ bar: 1, note: 1 }],
        semitones: 2,
      },
    ])
    expect(first(moved)[0]!.extra).toEqual([
      { xml: '<technical><up-bow/><fingering>1</fingering></technical>' },
      { xml: '<articulations><breath-mark/></articulations>' },
      { xml: '<technical><fingering>3</fingering></technical>', pitch: 66 },
    ])
    moved = ok(doc, [{ op: 'transposePiece', semitones: -1 }])
    expect(first(moved)[0]!.extra![2]!.pitch).toBe(63)
    // one chord pitch moved: its entry follows it; the others stay
    moved = ok(doc, [
      {
        op: 'moveNotes',
        section: 'score',
        track: 'track1',
        notes: [{ bar: 1, note: 1, pitch: 64 }],
        semitones: 1,
      },
    ])
    expect(first(moved)[0]!.extra!.map((x) => x.pitch)).toEqual([undefined, undefined, 65])
    // a new pitch keeps the note's entries
    moved = ok(doc, [
      { op: 'setNote', section: 'score', track: 'track1', bar: 1, note: 4, pitch: 'A4' },
    ])
    expect(first(moved)[3]).toMatchObject({
      pitch: 69,
      extra: [{ xml: '<glissando type="start"/>' }],
    })
    // a chord pitch removed takes its entry; the note removed takes all of them
    const without = ok(doc, [
      { op: 'deleteNote', section: 'score', track: 'track1', bar: 1, note: 1, pitch: 64 },
    ])
    expect(first(without)[0]!.extra!.map((x) => x.pitch)).toEqual([undefined, undefined])
    const rest = ok(doc, [{ op: 'deleteNote', section: 'score', track: 'track1', bar: 1, note: 1 }])
    expect(first(rest)[0]).toMatchObject({ pitch: null })
    expect(first(rest)[0]!.extra).toBeUndefined()
    // moved in time, the note takes its entry along
    const later = ok(doc, [
      { op: 'deleteNote', section: 'score', track: 'track1', bar: 1, note: 4 },
    ])
    const shifted = ok(later, [
      {
        op: 'moveNotes',
        section: 'score',
        track: 'track1',
        notes: [{ bar: 1, note: 3 }],
        ticks: 48,
      },
    ])
    expect(first(shifted).find((n) => n.pitch === 64)!.extra).toEqual(first(doc)[2]!.extra)
  })

  it("music kept MusicXML: a bar's entry goes with its bar and its track", async () => {
    const { doc } = await importMusicXml(SOURCE)
    const extra = (d: MusicDoc, bar: number) => d.sections[0]!.bars[bar - 1]!.extra ?? []
    const copied = ok(doc, [{ op: 'duplicateBar', section: 'score', bar: 1 }])
    expect(extra(copied, 2)).toEqual(extra(doc, 1))
    const gone = ok(doc, [{ op: 'deleteBar', section: 'score', bar: 1 }])
    expect(extra(gone, 1)).toEqual(extra(doc, 2))
    const cleared = ok(doc, [{ op: 'clearBars', section: 'score', bar: 1 }])
    expect(extra(cleared, 1)).toEqual(extra(doc, 1))
    const noTrack2 = ok(doc, [{ op: 'deleteTrack', track: 'track2' }])
    expect(extra(noTrack2, 1).map((x) => x.track)).not.toContain('track2')
    expect(extra(noTrack2, 1)).toHaveLength(5)
    const twin = ok(doc, [{ op: 'duplicateTrack', track: 'track3' }])
    const id = twin.tracks[3]!.id
    expect(extra(twin, 1).filter((x) => x.track === id)).toEqual([
      at(
        id,
        0,
        '<attributes><staff-details><staff-lines>1</staff-lines></staff-details></attributes>',
      ),
    ])
    // the bar and note entries survive the file, as everything else does
    expect(parseMusicFile(serialize(twin))).toEqual(twin)
    // a copy never takes a bar past its cap, so the score still saves
    const full = structuredClone(doc)
    full.sections[0]!.bars[0]!.extra = Array.from({ length: 129 }, (_, i) =>
      at('track3', 0, `<sound elevation="${i}"/>`),
    )
    const crowded = ok(full, [{ op: 'duplicateTrack', track: 'track3' }])
    expect(extra(crowded, 1)).toHaveLength(256)
    expect(() => parseMusicFile(serialize(crowded))).not.toThrow()
  })

  it('music kept MusicXML: a note made a rest, or a stretched bar, drops what it kept', async () => {
    const { doc } = await importMusicXml(SOURCE)
    const rest = ok(doc, [
      { op: 'setNote', section: 'score', track: 'track1', bar: 1, note: 4, pitch: null },
    ])
    expect(rest.sections[0]!.bars[0]!.notes.track1![3]!.extra).toBeUndefined()
    // no kept key fights a transposed one (a part's own key is not kept)
    const up = ok(doc, [{ op: 'transposePiece', semitones: 2 }])
    const back = (await importMusicXml(exportMusicXml(up).text)).doc
    expect([back.global.key, ...back.sections[0]!.bars.map((b) => b.key)]).toEqual([
      up.global.key,
      ...up.sections[0]!.bars.map((b) => b.key),
    ])
    const stretched = ok(doc, [{ op: 'stretchRhythm', section: 'score', factor: 2 }])
    const bars = stretched.sections[0]!.bars
    expect(bars.some((b) => b.extra)).toBe(false)
    // only the first piece of a split note keeps its marks
    const fingered = bars.flatMap((b) => b.notes.track1 ?? []).filter((e) => e.extra)
    expect(fingered.map((e) => e.extra![0]!.xml)).toEqual([
      '<technical><up-bow/><fingering>1</fingering></technical>',
      '<play><mute>straight</mute></play>',
      '<lyric number="9"><syllabic>single</syllabic><text>la</text></lyric>',
      '<glissando type="start"/>',
    ])
  })
})
