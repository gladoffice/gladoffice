// SPDX-License-Identifier: Apache-2.0
/**
 * LilyPond sources (docs/spec/music.md, Classical and public-domain imports › LilyPond
 * sources): the event stream `tools/lilypond/events.ly` records → MusicXML → our importer.
 * The `.tsv` fixtures are the recorder's output for the `.ly` snippets beside them, one
 * feature each. The last test runs a real LilyPond only when GLADOFFICE_LILYPOND names
 * one (GLADOFFICE_LILYPOND_ROOT for a relocated install); CI has none.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { importMusicXml } from '../src/interchange/musicxml'
import { harmlessEntry } from '../src/interchange/report'
import { readMidi } from '../src/interchange/midi-smf'
import { child, children, readXml, value, type Xml } from '../src/interchange/musicxml-xml'
import {
  eventPitches,
  sectionContexts,
  timeVoice,
  voiceEvents,
  TICKS_PER_QUARTER,
  type MusicDoc,
  type NoteEvent,
} from '../src/model'
import { eventsToMusicXml, lilyScores } from '../tools/lilypond/events-to-musicxml'
import { midiTempos, runLilyPond } from '../tools/lilypond/run'

const fixture = (name: string): Promise<string> =>
  readFile(new URL(`./fixtures/lilypond/${name}`, import.meta.url), 'utf8')

async function convert(name: string) {
  const { xml, report } = eventsToMusicXml(await fixture(`${name}.tsv`), { title: name })
  const imported = await importMusicXml(xml)
  return { xml, report, root: readXml(xml), doc: imported.doc, importReport: imported.report }
}

/** Every imported note and rest with its absolute start in ticks (48 per quarter). */
function flat(doc: MusicDoc) {
  const section = doc.sections[0]!
  const contexts = sectionContexts(doc, section)
  const out: {
    track: string
    pitches: number[]
    start: number
    ticks: number
    event: NoteEvent
  }[] = []
  let barStart = 0
  section.bars.forEach((bar, i) => {
    for (const track of doc.tracks)
      for (const voice of [1, 2, 3, 4] as const)
        for (const t of timeVoice(voiceEvents(bar.notes[track.id] ?? [], voice)))
          if (t.event.pitch !== null)
            out.push({
              track: track.name,
              pitches: eventPitches(t.event),
              start: barStart + t.start,
              ticks: t.ticks,
              event: t.event,
            })
    barStart += contexts[i]!.ticks
  })
  return out.sort((a, b) => a.start - b.start)
}
const notesOf = (root: Xml): Xml[] =>
  children(root, 'part').flatMap((p) => children(p, 'measure').flatMap((m) => children(m, 'note')))
const Q = TICKS_PER_QUARTER

describe('LilyPond events → MusicXML', () => {
  it('writes a pickup as an implicit measure 0 and keeps the key and tempo', async () => {
    const { root, doc, report } = await convert('pickup')
    expect(report).toEqual([])
    const measures = children(child(root, 'part'), 'measure')
    expect(measures[0]!.attrs).toMatchObject({ number: '0', implicit: 'yes' })
    expect(measures.map((m) => m.attrs.number)).toEqual(['0', '1', '2'])
    expect(doc.global).toMatchObject({ key: 'G major', timeSig: [3, 4], bpm: 90 })
    expect(doc.sections[0]!.bars[0]!.partial).toBe(Q)
    expect(flat(doc).map((n) => [n.pitches[0], n.start, n.ticks])).toEqual([
      [74, 0, Q],
      [79, Q, 2 * Q],
      [81, 3 * Q, Q],
      [83, 4 * Q, 3 * Q],
    ])
  })

  it('writes 3:2 and 5:4 tuplets with time-modification and brackets', async () => {
    const { root, doc, report } = await convert('tuplets')
    expect(report).toEqual([])
    const mods = notesOf(root).map((n) => {
      const tm = child(n, 'time-modification')
      return tm ? `${value(tm, 'actual-notes')}:${value(tm, 'normal-notes')}` : ''
    })
    expect(mods).toEqual(['3:2', '3:2', '3:2', '5:4', '5:4', '5:4', '5:4', '5:4', ''])
    const brackets = notesOf(root).map((n) =>
      children(child(n, 'notations'), 'tuplet')
        .map((t) => t.attrs.type)
        .join(),
    )
    expect(brackets).toEqual(['start', '', 'stop', 'start', '', '', '', 'stop', ''])
    const notes = flat(doc)
    expect(notes.map((n) => n.pitches[0])).toEqual([72, 74, 76, 77, 79, 81, 83, 84, 84])
    expect(notes[3]!.start).toBe(Q)
    expect(notes[8]!.start).toBe(2 * Q)
  })

  it('keeps chords on one stem with their articulations and fermata', async () => {
    const { root, doc } = await convert('chords')
    expect(notesOf(root).filter((n) => child(n, 'chord'))).toHaveLength(7)
    const notes = flat(doc)
    expect(notes.map((n) => n.pitches)).toEqual([
      [60, 64, 67],
      [62, 65, 69],
      [60, 64, 67, 72],
    ])
    expect(notes.map((n) => n.event.art ?? [])).toEqual([['staccato'], ['accent'], ['fermata']])
  })

  it('numbers two LilyPond voices on one staff as voices 1 and 2', async () => {
    const { root, doc } = await convert('voices')
    expect([...new Set(notesOf(root).map((n) => value(n, 'voice')))]).toEqual(['1', '2'])
    expect(children(children(child(root, 'part'), 'measure')[0], 'backup')).toHaveLength(1)
    const notes = flat(doc)
    expect(notes.filter((n) => n.event.voice === 2).map((n) => [n.pitches[0], n.start])).toEqual([
      [57, 0],
      [55, 2 * Q],
    ])
    expect(notes.filter((n) => !n.event.voice).map((n) => n.pitches[0])).toEqual([72, 74, 76, 77])
  })

  it('writes a piano as one part of two staves, cross-staff notes on the staff they moved to', async () => {
    const { root, doc } = await convert('cross')
    const names = children(child(root, 'part-list'), 'score-part').map((p) => value(p, 'part-name'))
    expect(names).toEqual(['Piano'])
    const attributes = child(children(child(root, 'part'), 'measure')[0], 'attributes')
    expect(value(attributes, 'staves')).toBe('2')
    expect(children(attributes, 'clef').map((c) => value(c, 'sign') + value(c, 'line'))).toEqual([
      'G2',
      'F4',
    ])
    const upper = notesOf(root).filter((n) => value(n, 'voice') === '1')
    expect(upper.map((n) => value(n, 'staff'))).toEqual(['1', '1', '2', '2', '1'])
    const notes = flat(doc)
    expect(notes.filter((n) => n.track === 'Piano 2').map((n) => [n.pitches[0], n.start])).toEqual([
      [60, Q],
      [48, Q],
      [59, Q + Q / 2],
    ])
    expect(notes.filter((n) => n.track === 'Piano 1').map((n) => [n.pitches[0], n.start])).toEqual([
      [72, 0],
      [74, Q / 2],
      [72, 2 * Q],
    ])
  })

  it('keeps the named staves of an orchestral GrandStaff as parts of their own', async () => {
    const text = (await fixture('cross.tsv'))
      .replace('\tPianoStaff\t', '\tGrandStaff\t')
      .replace(/staff\tStaff1\tname=/, 'staff\tStaff1\tname=Horn in F')
      .replace(/staff\tStaff6\tname=/, 'staff\tStaff6\tname=Horn in E-flat')
    const root = readXml(eventsToMusicXml(text).xml)
    const names = children(child(root, 'part-list'), 'score-part').map((p) => value(p, 'part-name'))
    expect(names).toEqual(['Horn in F', 'Horn in E-flat'])
  })

  it('writes grace notes by kind: slashed acciaccatura, appoggiatura, plain', async () => {
    const { root, doc, xml } = await convert('grace')
    // the grace slurs of \acciaccatura and \appoggiatura, numbered
    expect(xml.match(/<slur type="(start|stop)" number="1"\/>/g)).toHaveLength(4)
    const graces = notesOf(root)
      .map((n) => child(n, 'grace'))
      .filter((g): g is Xml => g !== undefined)
    expect(graces.map((g) => g.attrs.slash ?? '')).toEqual(['yes', '', '', ''])
    const notes = flat(doc).filter((n) => n.event.grace)
    expect(notes.map((n) => [n.pitches[0], n.start, n.event.grace])).toEqual([
      [74, Q, 'acciaccatura'],
      [71, 2 * Q, 'appoggiatura'],
      [69, 3 * Q, 'appoggiatura'],
      [71, 3 * Q, 'appoggiatura'],
    ])
  })

  it('ties notes and chords across beats and bar lines', async () => {
    const { root, doc } = await convert('ties')
    const tied = notesOf(root).map((n) =>
      children(n, 'tie')
        .map((t) => t.attrs.type)
        .join(),
    )
    expect(tied).toEqual(['', 'start', 'stop', '', 'start', 'start', 'stop', 'stop'])
    const notes = flat(doc)
    expect(notes.map((n) => [n.pitches, n.event.tie ?? false])).toEqual([
      [[72], false],
      [[74], true],
      [[74], false],
      [[76], false],
      [[77, 81], true],
      [[77, 81], false],
    ])
  })

  it('places a pedal change in the middle of a note at its exact time', async () => {
    const { root, xml } = await convert('pedal')
    const measure = children(child(root, 'part'), 'measure')[0]!
    const order = measure.children
      .filter((n) => ['direction', 'forward', 'backup'].includes(n.name))
      .map((n) =>
        n.name === 'direction'
          ? `pedal ${child(child(n, 'direction-type'), 'pedal')!.attrs.type}`
          : `${n.name} ${value(n, 'duration')}`,
      )
    expect(child(measure, 'attributes') && value(child(measure, 'attributes'), 'divisions')).toBe(
      '1',
    )
    expect(order).toEqual(['forward 2', 'pedal start', 'forward 1', 'pedal change', 'backup 3'])
    expect(xml).toContain('<pedal type="stop" line="yes"/>')
  })

  it('marks every note of an arpeggiated chord and keeps dynamics and wedges', async () => {
    const { root, doc } = await convert('arpeggio')
    const notes = notesOf(root)
    expect(notes.slice(0, 4).every((n) => child(child(n, 'notations'), 'arpeggiate'))).toBe(true)
    expect(notes.slice(4).some((n) => child(child(n, 'notations'), 'arpeggiate'))).toBe(false)
    const first = flat(doc)[0]!.event
    expect(first).toMatchObject({ dyn: 'f', hairpin: 'dim' })
    expect(flat(doc)[1]!.event.hairpin).toBe('end')
  })

  it('writes drums as unpitched notes with General MIDI keys in the part list', async () => {
    const { root, doc, importReport } = await convert('drums')
    const part = child(child(root, 'part-list'), 'score-part')!
    expect(value(part, 'part-name')).toBe('Drums')
    const keys = children(part, 'midi-instrument').map((m) => [
      value(m, 'midi-channel'),
      value(m, 'midi-unpitched'),
    ])
    expect(keys).toEqual([
      ['10', '37'],
      ['10', '39'],
      ['10', '43'],
      ['10', '50'],
    ])
    const used = notesOf(root).map((n) => child(n, 'instrument')!.attrs.id)
    expect(used).toEqual(['P1-I36', 'P1-I42', 'P1-I38', 'P1-I42', 'P1-I36', 'P1-I49', 'P1-I38'])
    expect(notesOf(root).every((n) => child(n, 'unpitched'))).toBe(true)
    expect(importReport.filter((r) => !harmlessEntry(r))).toEqual([])
    expect(flat(doc).map((n) => n.pitches)).toEqual([[36], [42], [38], [42], [36], [49], [38]])
  })

  it('writes the transposition so the importer plays the sounding pitches', async () => {
    const { root, doc } = await convert('transpose')
    const t = child(child(children(child(root, 'part'), 'measure')[0], 'attributes'), 'transpose')!
    expect([value(t, 'diatonic'), value(t, 'chromatic')]).toEqual(['-1', '-2'])
    expect(flat(doc).map((n) => n.pitches[0])).toEqual([72, 74, 76, 77])
    expect(value(child(child(root, 'part-list'), 'score-part'), 'part-name')).toBe('Clarinet in B♭')
  })

  it('lets a bar whose voice stops early (a spacer) last to its end', async () => {
    const { root, doc } = await convert('spacer')
    const first = children(child(root, 'part'), 'measure')[0]!
    expect(children(first, 'forward').map((f) => value(f, 'duration'))).toEqual(['3'])
    expect(flat(doc).map((n) => [n.pitches[0], n.start])).toEqual([
      [60, 0],
      [62, 4 * Q],
    ])
  })

  it('splits a cadenza into bars of its meter and marks short bars implicit', async () => {
    const { root, doc, report } = await convert('cadenza')
    const measures = children(child(root, 'part'), 'measure').map(
      (m) => `${m.attrs.number}${m.attrs.implicit ? '*' : ''}`,
    )
    expect(measures).toEqual(['1', '2', '2*', '3*', '4'])
    expect(report.map((r) => r.what)).toEqual(['bar longer than its meter split into bars'])
    expect(doc.sections[0]!.bars.map((b) => b.partial)).toEqual([
      undefined,
      undefined,
      2 * Q,
      2 * Q,
      undefined,
    ])
    expect(flat(doc).map((n) => [n.pitches[0], n.start])).toEqual([
      [60, 0],
      [62, 4 * Q],
      [64, 5 * Q],
      [65, 6 * Q],
      [67, 7 * Q],
      [69, 8 * Q],
      [71, 9 * Q],
      [72, 10 * Q],
      [74, 12 * Q],
    ])
  })

  it('writes a scaled duration outside a tuplet as plain values, inside one as a tuplet', async () => {
    const { root, doc, importReport } = await convert('scaled')
    const written = notesOf(root).map(
      (n) =>
        value(n, 'type') +
        '.'.repeat(children(n, 'dot').length) +
        (child(n, 'time-modification') ? ' 3:2' : '') +
        children(n, 'tie')
          .map((t) => ` ${t.attrs.type}`)
          .join(''),
    )
    expect(written).toEqual([
      '16th..',
      '64th',
      'eighth 3:2',
      'eighth 3:2',
      'eighth 3:2',
      'eighth',
      'quarter start',
      '16th stop',
      '16th',
      'eighth',
    ])
    expect(importReport.filter((r) => !harmlessEntry(r))).toEqual([])
    expect(flat(doc).map((n) => [n.pitches[0], n.start, n.ticks])).toEqual([
      [71, 0, (Q * 7) / 16],
      [72, Q / 2, Q / 3],
      [74, Q / 2 + Q / 3, Q / 3],
      [76, Q / 2 + (2 * Q) / 3, Q / 3],
      [72, 2 * Q, Q],
      [72, 3 * Q, Q / 4],
      [72, 3 * Q + Q / 2, Q / 2],
    ])
  })

  it('writes tuplet groups the importer keeps whole: spacers, long spans, scaled runs', async () => {
    const { root, doc, importReport } = await convert('groups')
    const notes = notesOf(root)
    // c8*2/3 s s: the skipped two thirds become hidden rests of the tuplet
    const hidden = notes.filter((n) => n.attrs['print-object'] === 'no')
    expect(hidden.map((n) => value(n, 'type'))).toEqual(['eighth', 'eighth'])
    // \tuplet 3/2 8 { six 16ths }: two brackets; a4*2/3 b8*2/3: one with an eighth unit
    const marks = notes
      .filter((n) => child(n, 'pitch'))
      .map(
        (n) =>
          children(child(n, 'notations'), 'tuplet')
            .map((t) => t.attrs.type)
            .join() + (value(child(n, 'time-modification'), 'normal-type') ? '/8' : ''),
      )
    expect(marks).toEqual([
      '',
      'start',
      '',
      'stop',
      'start',
      '',
      'stop',
      'start',
      '',
      'stop',
      'start/8',
      'stop/8',
    ])
    expect(importReport.filter((r) => !harmlessEntry(r))).toEqual([])
    expect(flat(doc).map((n) => n.start)).toEqual([
      0,
      Q,
      Q + 16,
      Q + 32,
      2 * Q,
      2 * Q + 8,
      2 * Q + 16,
      2 * Q + 24,
      2 * Q + 32,
      2 * Q + 40,
      3 * Q,
      3 * Q + 32,
    ])
  })

  it('takes <sound tempo> from the given MIDI tempo map', async () => {
    const text = await fixture('pickup.tsv')
    const { xml } = eventsToMusicXml(text, {
      tempos: [
        { at: [0, 1], bpm: 90 },
        { at: [5, 2], bpm: 60 },
      ],
    })
    expect(xml).toContain('<sound tempo="90"/>')
    expect(xml).toMatch(/<forward><duration>3<\/duration><\/forward>\s*<sound tempo="60"\/>/)
  })
})

describe.skipIf(!process.env.GLADOFFICE_LILYPOND)('LilyPond recorder under \\articulate', () => {
  it('records the written score, not the playback articulate.ly makes of it', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'gladoffice-lilypond-test-'))
    try {
      const run = await runLilyPond({
        lilypond: process.env.GLADOFFICE_LILYPOND!,
        root: process.env.GLADOFFICE_LILYPOND_ROOT,
        input: fileURLToPath(new URL('./fixtures/lilypond/under-articulate.ly', import.meta.url)),
        workDir,
      })
      const notes = run.events.split('\n').filter((l) => l.startsWith('note\t'))
      expect(notes.map((l) => /dur=([^\t]*)/.exec(l)![1])).toEqual([
        '2/0/1/1',
        '2/0/1/1',
        '1/0/1/1',
      ])
      expect(run.events).toContain('type=staccato')
    } finally {
      await rm(workDir, { recursive: true, force: true })
    }
  }, 60_000)
})

/** Sounding notes of a MusicXML text: [onset in quarters, key] for every non-grace note start. */
function xmlOnsets(root: Xml): [number, number][] {
  const out: [number, number][] = []
  const steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  for (const part of children(root, 'part')) {
    let divisions = 1,
      transpose = 0,
      start = 0
    for (const measure of children(part, 'measure')) {
      let cursor = 0,
        reach = 0,
        last = 0
      for (const n of measure.children) {
        if (n.name === 'attributes') {
          if (value(n, 'divisions')) divisions = Number(value(n, 'divisions'))
          const t = child(n, 'transpose')
          if (t) transpose = Number(value(t, 'chromatic'))
        } else if (n.name === 'forward' || n.name === 'backup') {
          cursor += (n.name === 'backup' ? -1 : 1) * Number(value(n, 'duration'))
        } else if (n.name === 'note' && !child(n, 'grace')) {
          const on = child(n, 'chord') ? last : cursor
          if (!child(n, 'chord')) {
            last = cursor
            cursor += Number(value(n, 'duration'))
          }
          const p = child(n, 'pitch')
          const tie = children(n, 'tie').map((t) => t.attrs.type)
          if (p && !tie.includes('stop'))
            out.push([
              (start + on) / divisions,
              (Number(value(p, 'octave')) + 1) * 12 +
                steps[value(p, 'step')]! +
                Number(value(p, 'alter') || 0) +
                transpose,
            ])
        }
        reach = Math.max(reach, cursor)
      }
      start += reach
    }
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

describe.skipIf(!process.env.GLADOFFICE_LILYPOND)('LilyPond events with a real LilyPond', () => {
  it.each(['pickup', 'tuplets', 'chords', 'voices', 'cross', 'ties', 'pedal', 'transpose'])(
    '%s: every note starts where the LilyPond-rendered MIDI starts it',
    async (name) => {
      const workDir = await mkdtemp(join(tmpdir(), 'gladoffice-lilypond-test-'))
      try {
        const run = await runLilyPond({
          lilypond: process.env.GLADOFFICE_LILYPOND!,
          root: process.env.GLADOFFICE_LILYPOND_ROOT,
          input: fileURLToPath(new URL(`./fixtures/lilypond/${name}.ly`, import.meta.url)),
          workDir,
        })
        expect(lilyScores(run.events)).toHaveLength(1)
        const bytes = new Uint8Array(await readFile(run.midis[0]!))
        const { xml } = eventsToMusicXml(run.events, { tempos: midiTempos(bytes) })
        const midi = readMidi(bytes)
        const starts: [number, number][] = midi.events
          .filter((e) => (e.status & 0xf0) === 0x90 && (e.data[1] ?? 0) > 0)
          .map((e): [number, number] => [e.at, e.data[0]!])
          .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        const ours = xmlOnsets(readXml(xml)).map(([on, key]): [number, number] => [
          Math.floor(on * midi.ppq + 1e-9),
          key,
        ])
        expect(ours).toEqual(starts)
      } finally {
        await rm(workDir, { recursive: true, force: true })
      }
    },
    60_000,
  )
})
