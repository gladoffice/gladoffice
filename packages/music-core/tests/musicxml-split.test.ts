// SPDX-License-Identifier: Apache-2.0
// Measures longer than a bar can be (docs/spec/music/interchange.md, MusicXML): every note is
// read or counted as left out.
import { describe, expect, it } from 'vitest'
import { arrange } from '../src/arrange'
import { importMusicXml } from '../src/interchange/musicxml'
import { eventPitches, sectionContexts, type MusicDoc } from '../src/model'

const LETTERS = 'CDEFGAB'
const SCALE = [0, 2, 4, 5, 7, 9, 11]
const score = (parts: string[], names = parts.map((_, i) => `Part ${i + 1}`)) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list>${names
    .map((name, i) => `<score-part id="P${i}"><part-name>${name}</part-name></score-part>`)
    .join('')}</part-list>${parts
    .map((body, i) => `<part id="P${i}"><measure number="1">${body}</measure></part>`)
    .join('')}</score-partwise>`
const attributes = (divisions: number) =>
  `<attributes><divisions>${divisions}</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>`
const quarters = (n: number, extra = '') =>
  `<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration>${extra}<type>quarter</type></note>`.repeat(
    n,
  )

/** the notes of a track, each once: a fragment tied from the one before is not another */
function heads(doc: MusicDoc, track: number): number[] {
  const out: number[] = []
  const tied = new Map<number, boolean>()
  for (const bar of doc.sections[0]!.bars)
    for (const e of bar.notes[doc.tracks[track]!.id] ?? []) {
      if (e.pitch === null) continue
      if (!tied.get(e.voice ?? 1)) out.push(...eventPitches(e))
      if (!e.grace) tied.set(e.voice ?? 1, !!e.tie)
    }
  return out
}
const leftOut = (report: { what: string }[]) =>
  report.reduce((n, r) => n + Number(/^(\d+) notes past/.exec(r.what)?.[1] ?? 0), 0)

/** mulberry32 */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A voice of `count` quarters: plain notes, chords, grace notes and tuplets of 3, 5, 6 and 7.
 * `plain` is the share without a tuplet: a bar holds 256 events of a track at most.
 */
function voice(rand: () => number, divisions: number, count: number, voiceNo: number, plain = 0.7) {
  const pitches: number[] = []
  let xml = ''
  const pitch = () => {
    const step = Math.floor(rand() * 7)
    const octave = 3 + Math.floor(rand() * 3)
    pitches.push(12 * (octave + 1) + SCALE[step]!)
    return `<pitch><step>${LETTERS[step]}</step><octave>${octave}</octave></pitch>`
  }
  const note = (from: number, to: number, type: string, extra = '') => {
    const rest = `<voice>${voiceNo}</voice><type>${type}</type>`
    if (rand() < 0.08)
      for (const chord of rand() < 0.5 ? [''] : ['', '<chord/>'])
        xml += `<note><grace/>${chord}${pitch()}<voice>${voiceNo}</voice><type>eighth</type></note>`
    // a source rounds a note's ends to its divisions
    const duration = Math.round(to * divisions) - Math.round(from * divisions)
    for (const chord of rand() < 0.15 ? ['', '<chord/>'] : [''])
      xml += `<note>${chord}${pitch()}<duration>${duration}</duration>${rest}${chord ? extra.replace(/<notations>.*/, '') : extra}</note>`
  }
  for (let at = 0; at < count; at++) {
    if (rand() < plain) {
      if (rand() < 0.3) for (const half of [0, 0.5]) note(half, half + 0.5, 'eighth')
      else note(0, 1, 'quarter')
      continue
    }
    const [n, m, type] = (
      [
        [3, 2, 'eighth'],
        [5, 4, '16th'],
        [6, 4, '16th'],
        [7, 4, '16th'],
      ] as const
    )[Math.floor(rand() * 4)]!
    // the import flattens a run of unmarked tuplets, in any bar: only counted here
    const marked = plain < 0.9 || rand() < 0.5
    for (let i = 0; i < n; i++) {
      const mark = marked && (i === 0 ? 'start' : i === n - 1 ? 'stop' : '')
      note(
        i / n,
        (i + 1) / n,
        type,
        `<time-modification><actual-notes>${n}</actual-notes><normal-notes>${m}</normal-notes></time-modification>` +
          (mark ? `<notations><tuplet type="${mark}"/></notations>` : ''),
      )
    }
  }
  return { pitches, xml }
}

describe('a MusicXML measure longer than a bar can be', () => {
  it('musicxml splits one of tuplets, graces and chords only between them, every note read', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rand = random(seed)
      // 420 holds every tuplet exactly, 480 rounds a septuplet's notes, 7 is a septuplet's own
      const divisions = [420, 480][seed % 2]!
      const { pitches, xml } = voice(rand, divisions, 66 + Math.floor(rand() * 60), 1)
      const { doc, report } = await importMusicXml(score([attributes(divisions) + xml]))
      expect(heads(doc, 0), `seed ${seed}`).toEqual(pitches)
      const bars = doc.sections[0]!.bars
      expect(bars.length, `seed ${seed}`).toBeGreaterThan(1)
      expect(
        report.map((r) => r.what).filter((what) => !/disagrees with written/.test(what)),
        `seed ${seed}`,
      ).toEqual([`measure longer than 16 whole notes split into ${bars.length} bars`])
    }
  })

  it('musicxml splits one of several voices or parts at one time in all, every note read', async () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rand = random(seed)
      // mostly plain notes: the two voices of one bar hold 256 events at most
      const long = voice(rand, 420, 66 + Math.floor(rand() * 20), 1, 0.9)
      const other = voice(rand, 420, 66 + Math.floor(rand() * 20), 2, 0.9)
      const steps = long.xml + '<backup><duration>999999</duration></backup>' + other.xml
      const parts =
        seed % 2 ? [attributes(420) + steps] : [long, other].map((v) => attributes(420) + v.xml)
      const { doc, report } = await importMusicXml(
        score(parts, seed % 3 ? undefined : parts.map(() => 'Voice')),
      )
      const count = doc.sections[0]!.bars.length
      expect(leftOut(report), `seed ${seed}`).toBe(0)
      expect(report.map((r) => r.what)).toContain(
        `measure longer than 16 whole notes split into ${count} bars`,
      )
      const sorted = (list: number[]) => [...list].sort((a, b) => a - b)
      expect(sorted(doc.tracks.flatMap((_, i) => heads(doc, i))), `seed ${seed}`).toEqual(
        sorted([...long.pitches, ...other.pitches]),
      )
    }
  })

  it('musicxml cuts a rest that lasts over the cut, and starts each voice at its own time', async () => {
    const rest = '<note><rest measure="yes"/><duration>80</duration><voice>2</voice></note>'
    const late =
      '<forward><duration>70</duration></forward><note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>3</voice><type>whole</type></note>'
    const back = '<backup><duration>80</duration></backup>'
    const { doc, report } = await importMusicXml(
      score([attributes(1) + quarters(80) + back + rest + back + late]),
    )
    expect(leftOut(report)).toBe(0)
    const bars = doc.sections[0]!.bars
    expect(bars.map((bar) => bar.partial)).toEqual([64 * 48, 16 * 48])
    const second = bars[1]!.notes[doc.tracks[0]!.id]!
    const voiceOf = second.find((e) => eventPitches(e)[0] === 79)!.voice
    const line = second.filter((e) => e.voice === voiceOf)
    const before = line.slice(
      0,
      line.findIndex((e) => e.pitch !== null),
    )
    expect(before.every((e) => e.pitch === null)).toBe(true)
    expect(before.length).toBeGreaterThan(0)
  })

  it('musicxml keeps the length of a rest longer than a bar in every part', async () => {
    const rest = (n: number) => `<note><rest/><duration>${n}</duration></note>`
    const { doc, report } = await importMusicXml(
      score([
        attributes(1) + quarters(4) + rest(150) + quarters(2),
        attributes(1) + quarters(2) + rest(154),
      ]),
    )
    const lengths = sectionContexts(doc, doc.sections[0]!).map((bar) => bar.ticks)
    expect(lengths.reduce((sum, ticks) => sum + ticks, 0)).toBe(156 * 48)
    expect(Math.max(...lengths)).toBe(16 * 192)
    expect([heads(doc, 0).length, heads(doc, 1).length, leftOut(report)]).toEqual([6, 2, 0])
  })

  it('musicxml ties staggered voices at the bar limit without changing playback', async () => {
    // the voices are never both between two notes
    const half =
      '<note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>2</voice><type>half</type></note>'
    const held = quarters(1) + half.replace('>2</voice>', '>1</voice>').repeat(34)
    const other = half.replace('>C<', '>G<').repeat(35)
    const { doc, report } = await importMusicXml(
      score([attributes(1) + held + '<backup><duration>69</duration></backup>' + other]),
    )
    expect(leftOut(report)).toBe(0)
    expect(arrange(doc).tracks[0]!.events.map((e) => [e.start, e.dur, e.pitches])).toEqual([
      [0, 1, [60]],
      ...Array.from({ length: 69 }, (_, i) => [i, 2, [i % 2 ? 60 : 67]]),
    ])
  })

  it('musicxml keeps note times across forwards and cuts', async () => {
    const rand = random(42)
    const forward = (n: number) => `<forward><duration>${n}</duration></forward>`
    for (let i = 0; i < 50; i++) {
      const expected: number[][][] = []
      let end = 0
      const parts = Array.from({ length: 1 + (i % 3) }, () => {
        const events: number[][] = []
        expected.push(events)
        let xml = attributes(1)
        let at = 0
        for (let v = 1; v <= 1 + (i % 2); v++) {
          if (v === 2) xml += `<backup><duration>${at}</duration></backup>`
          at = 0
          const count = i ? 4 + Math.floor(rand() * 55) : 65
          for (let j = 0; j < count; j++) {
            const gap = i ? Math.floor(rand() * 4) : Number(j === 63)
            if (gap) xml += forward(gap)
            at += gap
            const dur = i && rand() < 0.5 ? 2 : 1
            events.push([at, dur, v === 1 ? 60 : 67])
            xml += `<note><pitch><step>${v === 1 ? 'C' : 'G'}</step><octave>4</octave></pitch><duration>${dur}</duration><voice>${v}</voice></note>`
            at += dur
          }
          end = Math.max(end, at)
        }
        return xml + forward(70) + '</measure><measure number="2">' + quarters(1)
      })
      const { doc } = await importMusicXml(score(parts))
      const times = arrange(doc).tracks.map((track) =>
        track.events.map((e) => [e.start, e.dur, ...e.pitches]).sort(),
      )
      expect(times, `bar ${i}`).toEqual(expected.map((events) => [...events, [end, 1, 60]].sort()))
    }
  })

  it('musicxml does not split a bar for a tuplet written longer than the bar', async () => {
    const ratio =
      '<time-modification><actual-notes>17</actual-notes><normal-notes>64</normal-notes></time-modification>'
    const { doc } = await importMusicXml(score([attributes(1) + quarters(1) + quarters(3, ratio)]))
    expect(doc.sections[0]!.bars).toHaveLength(1)
  })

  it('musicxml ignores a stray forward after a full bar', async () => {
    const { doc } = await importMusicXml(
      score([
        attributes(1) +
          quarters(4) +
          '<forward><duration>1</duration></forward></measure><measure number="2">' +
          quarters(1),
      ]),
    )
    expect(arrange(doc).tracks[0]!.events.at(-1)!.start).toBe(4)
  })

  const silence =
    '<forward><duration>134</duration></forward><backup><duration>134</duration></backup>'
  const tune = quarters(1) + '</measure><measure number="2">' + quarters(2)

  it('musicxml does not split a bar for a forward backed up before a note', async () => {
    const { doc } = await importMusicXml(score([attributes(1) + silence + tune]))
    expect(arrange(doc).tracks[0]!.events.map((e) => e.start)).toEqual([0, 4, 5])
  })

  it('musicxml keeps the next measure on time after a long forward and backup', async () => {
    const { doc } = await importMusicXml(score([attributes(1) + tune, attributes(1) + silence]))
    expect(arrange(doc).tracks[0]!.events.map((e) => e.start)).toEqual([0, 134, 135])
  })

  it('musicxml keeps the silence before a cut in staggered parts', async () => {
    const note = (beats: number) =>
      `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${beats}</duration></note>`
    const { doc } = await importMusicXml(
      score([
        attributes(1) + note(3) + '<forward><duration>1</duration></forward>' + note(2).repeat(34),
        attributes(1) + note(4) + quarters(1) + note(2).repeat(33) + quarters(1),
      ]),
    )
    const events = arrange(doc).tracks[1]!.events
    expect(events[0]!.dur).toBe(4)
    expect(events.at(-1)!.start).toBe(71)
  })

  const halves = (n: number, extra = '') =>
    quarters(n, extra).replaceAll('<duration>1<', '<duration>2<').replaceAll('quarter', 'half')
  const marked = '<notations><fermata/></notations>'
  const held = quarters(1) + halves(34, marked)

  it('musicxml moves the cut before a marked note and ties the other voice', async () => {
    const { doc } = await importMusicXml(score([attributes(1) + held, attributes(1) + halves(35)]))
    expect(doc.sections[0]!.bars[0]!.partial).toBe(63 * 48)
    expect(arrange(doc).tracks.map((t) => t.events.map((e) => [e.start, e.dur]))).toEqual([
      [[0, 1], ...Array.from({ length: 34 }, (_, i) => [2 * i + 1, 2])],
      Array.from({ length: 35 }, (_, i) => [2 * i, 2]),
    ])
  })

  it('musicxml ties sung notes with stems and accidentals over the cut, each word once', async () => {
    const sung =
      '<accidental>natural</accidental><stem>up</stem><lyric><syllabic>single</syllabic><text>la</text></lyric>'
    const { doc, report } = await importMusicXml(
      score([
        attributes(1) + quarters(1, sung) + halves(34, sung),
        attributes(1) + halves(35, sung),
      ]),
    )
    expect(leftOut(report)).toBe(0)
    expect(
      arrange(doc).tracks.map((t) => t.events.map((e) => [e.start, e.dur, e.pitches])),
    ).toEqual([
      [[0, 1, [60]], ...Array.from({ length: 34 }, (_, i) => [2 * i + 1, 2, [60]])],
      Array.from({ length: 35 }, (_, i) => [2 * i, 2, [60]]),
    ])
    const words = doc.tracks.map((track) =>
      doc.sections[0]!.bars.flatMap((bar) =>
        (bar.notes[track.id] ?? []).flatMap((e) => (e.lyric ?? []).map((l) => l.text)),
      ),
    )
    expect(words).toEqual([Array(35).fill('la'), Array(35).fill('la')])
  })

  it('musicxml counts what two parts of one name leave out together', async () => {
    // never both between two notes, and the held notes are marked
    const { doc, report } = await importMusicXml(
      score([attributes(1) + held, attributes(1) + halves(35, marked)], ['Voice', 'Voice']),
    )
    expect(heads(doc, 0).length + heads(doc, 1).length + leftOut(report)).toBe(70)
    expect(report.map((r) => r.what).filter((what) => /left out/.test(what))).toEqual([
      '5 notes past the longest bar (16 whole notes) left out',
    ])
  })

  it('musicxml keeps a last grace note of the longest bar and says nothing', async () => {
    const grace =
      '<note><grace/><pitch><step>E</step><octave>4</octave></pitch><type>eighth</type></note>'
    const { doc, report } = await importMusicXml(score([attributes(1) + quarters(64) + grace]))
    expect(heads(doc, 0)).toHaveLength(65)
    expect(leftOut(report)).toBe(0)
  })
})
