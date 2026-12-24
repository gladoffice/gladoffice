// SPDX-License-Identifier: Apache-2.0
// Measures longer than a bar can be (docs/spec/music/interchange.md, MusicXML): every note is
// read or counted as left out.
import { describe, expect, it } from 'vitest'
import { importMusicXml } from '../src/interchange/musicxml'
import { eventPitches, type MusicDoc } from '../src/model'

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

  it('musicxml reads or counts every note of one it cannot split', async () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rand = random(seed)
      // mostly plain notes: the two voices of one bar hold 256 events at most
      const long = voice(rand, 420, 66 + Math.floor(rand() * 20), 1, 0.9)
      const other = voice(rand, 420, 66 + Math.floor(rand() * 20), 2, 0.9)
      const total = long.pitches.length + other.pitches.length
      const steps = long.xml + '<backup><duration>999999</duration></backup>' + other.xml
      const parts =
        seed % 2 ? [attributes(420) + steps] : [long, other].map((v) => attributes(420) + v.xml)
      const { doc, report } = await importMusicXml(
        score(parts, seed % 3 ? undefined : parts.map(() => 'Voice')),
      )
      const read = doc.tracks.reduce((n, _, i) => n + heads(doc, i).length, 0)
      expect(leftOut(report), `seed ${seed}`).toBeGreaterThan(0)
      expect(read + leftOut(report), `seed ${seed}`).toBe(total)
    }
  })

  it('musicxml counts what two parts of one name leave out together', async () => {
    const { report } = await importMusicXml(
      score([attributes(1) + quarters(70), attributes(1) + quarters(70)], ['Voice', 'Voice']),
    )
    expect(report.map((r) => r.what).filter((what) => /left out/.test(what))).toEqual([
      '12 notes past the longest bar (16 whole notes) left out',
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
