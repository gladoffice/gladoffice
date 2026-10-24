// SPDX-License-Identifier: Apache-2.0
// Schema 3: performance marks and expression text (docs/spec/music.md, Schema 3).
import { describe, expect, it } from 'vitest'
import {
  MusicFileError,
  applyMusicOps,
  arrange,
  checkScore,
  newScore,
  parseMusicFile,
  secondsAt,
  serializeText,
  type ArrangedEvent,
  type Bar,
  type MusicDoc,
  type NoteEvent,
} from '../src'
import { renderVoice } from '../src/synth/instruments'
import { renderSegment, segmentSpecs } from '../src/synth/render'
import { loadDataFromDisk } from '../src/synth/data-disk'
import { mulberry32 } from '../src/synth/prng'

loadDataFromDisk()

const n = (pitch: number | null, base: NoteEvent['dur']['base'], extra: Partial<NoteEvent> = {}) =>
  ({ pitch, dur: { base }, ...extra }) as NoteEvent

/** C major, 4/4, 120 BPM; one section "a"; the melody given per bar. */
function score(bars: NoteEvent[][], extra: Partial<Bar>[] = []): MusicDoc {
  const doc = newScore('T')
  doc.global.bpm = 120
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  doc.sections[0]!.bars = Array.from(
    { length: Math.max(bars.length, extra.length, 1) },
    (_, i) => ({ notes: bars[i] ? { melody: bars[i]! } : {}, ...extra[i] }),
  )
  return doc
}
const ok = (doc: MusicDoc, ops: unknown[]): MusicDoc => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.doc
}
const melody = (doc: MusicDoc): ArrangedEvent[] =>
  arrange(doc).tracks.find((t) => t.track.id === 'melody')!.events
const four = () => [n(60, 4), n(62, 4), n(64, 4), n(65, 4)]
const close = (values: number[], expected: number[]) => {
  expect(values.length).toBe(expected.length)
  values.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 6))
}

/** A score that uses every schema 3 mark. */
function everything(): MusicDoc {
  return score(
    [
      [
        n(60, 4, {
          dyn: 'sfp',
          slur: { start: [1] },
          hairpin: 'cresc',
          hairpinText: { text: 'cresc.', dashes: true },
          tech: 'pizz',
          words: ['dolce'],
          rehearsal: 'A',
        }),
        n(62, 4, { slur: { end: [1], start: [1, 2] }, trem: { marks: 1 } }),
        n(64, 4, { orn: { type: 'trill', upper: 65, accUpper: 0, line: true }, ottava: '8va' }),
        n(65, 4, { slur: { end: [1, 2] }, dyn: 'fff', tech: 'arco', ottava: 'end' }),
      ],
      [
        n(60, 4, { trem: { marks: 3, pair: true } }),
        n(64, 4),
        n(62, 4, {
          orn: { type: 'turn', upper: 64, lower: 60 },
          trem: { marks: 2, unmeasured: true },
        }),
        n(60, 4, { orn: { type: 'mordent', lower: 59 }, dyn: 'pppp' }),
      ],
    ],
    [{}, { tempoAt: [{ at: 96, bpm: 60 }] }],
  )
}

describe('music schema 3 file', () => {
  it('music file writes schema 3 only for a schema 3 mark and round-trips every one', () => {
    const plain = score([[n(60, 4, { dyn: 'p' }), n(62, 4), n(64, 2)]])
    expect(serializeText(plain)).toContain('"schema": 2')
    const loud = score([[n(60, 4, { dyn: 'fff' }), n(62, 4), n(64, 2)]])
    expect(serializeText(loud)).toContain('"schema": 3')
    const doc = everything()
    const text = serializeText(doc)
    expect(text).toContain('"schema": 3')
    const parsed = parseMusicFile(text)
    expect(serializeText(parsed)).toBe(text)
    expect(parsed.sections[0]!.bars[0]!.notes.melody![1]!.slur).toEqual({ start: [1, 2], end: [1] })
    expect(parsed.sections[0]!.bars[1]!.tempoAt).toEqual([{ at: 96, bpm: 60 }])
  })

  it('music file writes several sources and a repair record as schema 3', () => {
    const doc = score([[n(60, 4), n(62, 4), n(64, 2)]])
    doc.meta.source = {
      url: 'https://example.org/main',
      license: 'CC0',
      deviations: [{ kind: 'dropped', part: 'Violin I', measure: 1, what: 'down-bow' }],
    }
    expect(serializeText(doc)).toContain('"schema": 2')
    doc.meta.source.others = [
      { url: 'https://example.org/reference', edition: 'Manuscript', license: 'public-domain' },
    ]
    doc.meta.source.record = 'https://example.org/repairs.json'
    doc.meta.source.deviations.push(
      { kind: 'repaired', measure: 1, what: 'from Violin II bar 2', explained: 'checked' },
      { kind: 'differs', measure: 1, what: 'reference has a dotted rhythm' },
    )
    const text = serializeText(doc)
    expect(text).toContain('"schema": 3')
    const parsed = parseMusicFile(text)
    expect(parsed.meta.source).toEqual(doc.meta.source)
    expect(serializeText(parsed)).toBe(text)
    for (const [field, change] of [
      ['others', (s: Record<string, unknown>) => delete s.record],
      ['record', (s: Record<string, unknown>) => delete s.others],
    ] as const) {
      const old = JSON.parse(text)
      old.schema = 2
      old.meta.source.deviations = old.meta.source.deviations.slice(0, 1)
      change(old.meta.source)
      expect(() => parseMusicFile(JSON.stringify(old))).toThrow(
        new RegExp(`meta\\.source\\.${field}`),
      )
    }
    const kinds = JSON.parse(text)
    kinds.schema = 2
    delete kinds.meta.source.others
    delete kinds.meta.source.record
    expect(() => parseMusicFile(JSON.stringify(kinds))).toThrow(/deviations\[1\]\.kind/)
  })

  it('music file writes a corrected OMR reading as schema 3', () => {
    const doc = score([[n(60, 4), n(62, 4), n(64, 2)]])
    doc.meta.source = { url: 'https://example.org/scan', license: 'public-domain', deviations: [] }
    expect(serializeText(doc)).toContain('"schema": 2')
    doc.meta.source.deviations.push({
      kind: 'corrected',
      part: 'Piano',
      measure: 1,
      what: 'crops/bar-01.png: OMR D4, print C#4',
      explained: 'both readings C#4; owner decision 2026-10-24',
    })
    const text = serializeText(doc)
    expect(text).toContain('"schema": 3')
    expect(parseMusicFile(text).meta.source).toEqual(doc.meta.source)
    const old = JSON.parse(text)
    old.schema = 2
    expect(() => parseMusicFile(JSON.stringify(old))).toThrow(/deviations\[0\]\.kind/)
  })

  it('music parse refuses a schema 3 mark in a schema 2 file', () => {
    const doc = JSON.parse(serializeText(score([[n(60, 4, { dyn: 'p' }), n(62, 4), n(64, 2)]])))
    doc.sections[0].bars[0].notes.melody[1].slur = { start: [1] }
    expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(MusicFileError)
    expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(
      /needs schema 3.*|sections\[0\]\.bars\[0\]\.notes\.melody\[1\]\.slur/,
    )
    delete doc.sections[0].bars[0].notes.melody[1].slur
    doc.sections[0].bars[0].notes.melody[0].dyn = 'sf'
    expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(/melody\[0\]\.dyn/)
    doc.schema = 3
    expect(() => parseMusicFile(JSON.stringify(doc))).not.toThrow()
  })

  it('music parse refuses an ornament without its auxiliary and stray tremolo pairs', () => {
    const bad = (events: NoteEvent[], message: RegExp, extra: Partial<Bar> = {}) => {
      const doc = JSON.parse(serializeText(score([events], [extra])))
      doc.schema = 3
      expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(message)
    }
    bad([n(60, 4, { orn: { type: 'trill' } }), n(62, 4), n(64, 2)], /needs its upper/)
    bad([n(60, 4, { orn: { type: 'turn', upper: 62 } }), n(62, 4), n(64, 2)], /needs its lower/)
    bad(
      [n(60, 4, { orn: { type: 'mordent', lower: 59, upper: 62 } }), n(62, 2.0 as 2), n(64, 4)],
      /has no upper/,
    )
    bad([n(60, 4), n(62, 4), n(64, 2, { trem: { marks: 1, pair: true } })], /two-note tremolo/)
    bad([n(60, 4, { hairpinText: { text: 'cresc.' } }), n(62, 4), n(64, 2)], /hairpinText needs/)
    bad([n(60, 4), n(62, 4), n(64, 2)], /tempoAt/, { tempoAt: [{ at: 192, bpm: 60 }] })
  })
})

describe('music schema 3 arrange', () => {
  it('music arrange plays extreme dynamics and accents with a recovery', () => {
    const doc = score([
      [
        n(60, 4, { dyn: 'ppp' }),
        n(62, 4, { dyn: 'fff' }),
        n(64, 4, { dyn: 'pppp' }),
        n(65, 4, { dyn: 'ffff' }),
      ],
      [n(60, 4, { dyn: 'p' }), n(62, 4, { dyn: 'sf' }), n(64, 4), n(65, 4, { dyn: 'fp' })],
      [n(60, 4), n(62, 4, { dyn: 'sffz' }), n(64, 2, { dyn: 'sfpp' })],
    ])
    const events = melody(doc)
    close(
      events.map((e) => e.vel),
      [0.16, 1.15, 0.1, 1.3, 0.4, 0.85, 0.4, 0.85, 0.4, 1, 0.85],
    )
    expect(events[5]!.recover).toBeCloseTo(0.4 / 0.85, 6)
    expect(events[6]!.recover).toBeUndefined()
    expect(events[7]!.recover).toBeCloseTo(0.4 / 0.85, 6)
    expect(events[9]!.recover).toBeCloseTo(0.4, 6)
    expect(events[10]!.recover).toBeCloseTo(0.25 / 0.85, 6)
  })

  it('music arrange connects slurred notes and leaves the last one alone', () => {
    const doc = score([
      [n(60, 4, { slur: { start: [1] } }), n(62, 4), n(64, 4, { slur: { end: [1] } }), n(65, 4)],
      [n(67, 4, { slur: { start: [1] } }), n(65, 4, { slur: { end: [1], start: [1] } }), n(64, 2)],
      [n(62, 1, { slur: { end: [1] } })],
    ])
    const from = melody(doc).map((e) => e.from)
    expect(from).toEqual([undefined, 60, 62, undefined, undefined, 67, 65, 64])
  })

  it('music arrange ramps a text crescendo like a hairpin', () => {
    const wedge = score([
      [n(60, 4, { dyn: 'p', hairpin: 'cresc' }), n(62, 4), n(64, 4), n(65, 4, { dyn: 'f' })],
    ])
    const text = score([
      [
        n(60, 4, { dyn: 'p', hairpin: 'cresc', hairpinText: { text: 'cresc.', dashes: true } }),
        n(62, 4),
        n(64, 4),
        n(65, 4, { dyn: 'f' }),
      ],
    ])
    expect(melody(text)).toEqual(melody(wedge))
    close(
      melody(text).map((e) => e.vel),
      [0.4, 0.55, 0.7, 0.85],
    )
  })

  it('music arrange splits measured, unmeasured and paired tremolos', () => {
    const t3 = { n: 3, m: 2, unit: 4 } as const
    const doc = score([
      [
        n(60, 4, { trem: { marks: 1 } }),
        n(62, 4, { trem: { marks: 2, unmeasured: true } }),
        n(64, 2, { trem: { marks: 3 } }),
      ],
      [
        n(60, 4, { tuplet: t3, trem: { marks: 1 } }),
        n(62, 4),
        n(64, 4),
        n(60, 4, { trem: { marks: 1, pair: true } }),
        n(64, 4),
      ],
    ])
    const events = melody(doc)
    const bar1 = events.filter((e) => e.bar === 0)
    expect(bar1.filter((e) => e.pitches[0] === 60).map((e) => e.dur)).toEqual([0.5, 0.5])
    expect(bar1.filter((e) => e.pitches[0] === 62).length).toBe(8)
    expect(bar1.filter((e) => e.pitches[0] === 64).length).toBe(16)
    const bar2 = events.filter((e) => e.bar === 1)
    const triplet = bar2.filter((e) => e.start < 5 && e.pitches[0] === 60)
    close(
      triplet.map((e) => e.dur),
      [1 / 3, 1 / 3],
    )
    const pair = bar2.filter((e) => e.start >= 6 - 1e-9)
    expect(pair.map((e) => e.pitches[0])).toEqual([60, 64, 60, 64])
    close(
      pair.map((e) => e.start),
      [6, 6.5, 7, 7.5],
    )
  })

  it('music arrange realises trills, turns and mordents from stored auxiliaries', () => {
    // 120 BPM: a 32nd (0.0625 s) is the step nearest 1/13 s
    const doc = score([
      [
        n(64, 2, { orn: { type: 'trill', upper: 65 } }),
        n(62, 4, { orn: { type: 'turn', upper: 64, lower: 60 } }),
        n(60, 4, { orn: { type: 'mordent', lower: 59 } }),
      ],
      [
        n(60, 4, { orn: { type: 'invertedMordent', upper: 62 } }),
        n(60, 4, { orn: { type: 'delayedTurn', upper: 62, lower: 59 } }),
        n(60, 4, { orn: { type: 'invertedTurn', upper: 62, lower: 59 } }),
        n(60, 4),
      ],
    ])
    const events = melody(doc)
    const trill = events.filter((e) => e.start < 2 - 1e-9)
    expect(trill.length).toBe(16)
    expect(trill.map((e) => e.pitches[0])).toEqual(
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 64 : 65)),
    )
    const turn = events.filter((e) => e.start >= 2 - 1e-9 && e.start < 3 - 1e-9)
    expect(turn.map((e) => e.pitches[0])).toEqual([64, 62, 60, 62])
    close(
      turn.map((e) => e.dur),
      [0.125, 0.125, 0.125, 0.625],
    )
    const mordent = events.filter((e) => e.start >= 3 - 1e-9 && e.start < 4 - 1e-9)
    expect(mordent.map((e) => e.pitches[0])).toEqual([60, 59, 60])
    close(
      mordent.map((e) => e.dur),
      [0.125, 0.125, 0.75],
    )
    const bar2 = events.filter((e) => e.bar === 1)
    expect(bar2.filter((e) => e.start < 5 - 1e-9).map((e) => e.pitches[0])).toEqual([60, 62, 60])
    const delayed = bar2.filter((e) => e.start >= 5 - 1e-9 && e.start < 6 - 1e-9)
    expect(delayed.map((e) => e.pitches[0])).toEqual([60, 62, 60, 59, 60])
    close(
      delayed.map((e) => e.dur),
      [0.5, 0.125, 0.125, 0.125, 0.125],
    )
    const inverted = bar2.filter((e) => e.start >= 6 - 1e-9 && e.start < 7 - 1e-9)
    expect(inverted.map((e) => e.pitches[0])).toEqual([59, 60, 62, 60])
  })

  it('music arrange switches pizzicato and arco in play order', () => {
    const doc = score([
      [n(60, 4, { tech: 'pizz' }), n(62, 4), n(64, 4, { tech: 'arco' }), n(65, 4)],
      four(),
    ])
    doc.sections[0]!.bars[1]!.notes.melody![1]!.tech = 'pizz'
    expect(melody(doc).map((e) => e.pizz)).toEqual([
      true,
      true,
      undefined,
      undefined,
      undefined,
      true,
      true,
      true,
    ])
  })

  it('music arrange places mid-bar tempo changes', () => {
    const doc = score(
      [four(), four(), four()],
      [{ tempoAt: [{ at: 96, bpm: 60 }] }, {}, { tempo: 120 }],
    )
    const a = arrange(doc)
    expect(secondsAt(a, 2)).toBeCloseTo(1, 9)
    expect(secondsAt(a, 4)).toBeCloseTo(3, 9)
    expect(secondsAt(a, 8)).toBeCloseTo(7, 9)
    expect(secondsAt(a, 12)).toBeCloseTo(9, 9)
  })

  it('music arrange raises espressivo and accents marcato until the next dynamic or 8 bars', () => {
    const doc = score([
      [
        n(60, 4, { dyn: 'p', words: ['molto espressivo'] }),
        n(62, 4),
        n(64, 4, { dyn: 'p' }),
        n(65, 4),
      ],
      [n(60, 4, { words: ['marcato'] }), n(62, 4), n(64, 4, { words: ['dolce'] }), n(65, 4)],
    ])
    close(
      melody(doc).map((e) => e.vel),
      [0.4 * 1.259, 0.4 * 1.259, 0.4, 0.4, 0.52, 0.52, 0.52, 0.52],
    )
    const long = score(
      Array.from({ length: 10 }, (_, i) => [n(60, 1, i === 0 ? { words: ['cantabile'] } : {})]),
    )
    close(
      melody(long).map((e) => e.vel),
      [...Array(8).fill(1.259), 1, 1],
    )
  })
})

describe('music schema 3 check and ops', () => {
  it('music check reports an open slur', () => {
    const doc = score([[n(60, 4, { slur: { start: [1] } }), n(62, 4), n(64, 2)]])
    const issues = checkScore(doc).filter((i) => i.code === 'slur-open')
    expect(issues).toMatchObject([{ severity: 'warning', bar: 1, note: 1, track: 'melody' }])
    doc.sections[0]!.bars[0]!.notes.melody![2]!.slur = { end: [1] }
    expect(checkScore(doc).filter((i) => i.code === 'slur-open')).toEqual([])
  })

  it('music ops set_expression sets and clears schema 3 marks', () => {
    let doc = score([four()])
    doc = ok(doc, [
      {
        op: 'set_expression',
        section: 'a',
        bar: 1,
        note: 1,
        slur: { start: [1] },
        tech: 'pizz',
        words: ['dolce'],
        rehearsal: 'A',
        dyn: 'sfz',
      },
      {
        op: 'set_expression',
        section: 'a',
        bar: 1,
        note: 3,
        orn: { type: 'turn' },
        slur: { end: [1] },
      },
      { op: 'set_expression', section: 'a', bar: 1, note: 2, trem: { marks: 2 }, ottava: '8va' },
      {
        op: 'set_expression',
        section: 'a',
        bar: 1,
        note: 4,
        hairpin: 'dim',
        hairpinText: { text: 'dim.' },
      },
    ])
    const events = doc.sections[0]!.bars[0]!.notes.melody!
    expect(events[0]).toMatchObject({
      slur: { start: [1] },
      tech: 'pizz',
      words: ['dolce'],
      rehearsal: 'A',
      dyn: 'sfz',
    })
    // E4 in C major: F4 above, D4 below
    expect(events[2]!.orn).toEqual({ type: 'turn', upper: 65, lower: 62 })
    expect(events[1]).toMatchObject({ trem: { marks: 2 }, ottava: '8va' })
    expect(events[3]!.hairpinText).toEqual({ text: 'dim.' })
    doc = ok(doc, [
      {
        op: 'set_expression',
        section: 'a',
        bar: 1,
        note: 1,
        slur: null,
        tech: null,
        words: [],
        rehearsal: null,
      },
    ])
    expect(doc.sections[0]!.bars[0]!.notes.melody![0]).toEqual({
      pitch: 60,
      dur: { base: 4 },
      dyn: 'sfz',
    })
    const sharp = ok(score([four()], [{ key: 'A major' }]), [
      { op: 'set_expression', section: 'a', bar: 1, note: 3, orn: { type: 'trill' } },
    ])
    // E4 in A major: the trill's upper note is F#4
    expect(sharp.sections[0]!.bars[0]!.notes.melody![2]!.orn).toEqual({ type: 'trill', upper: 66 })
  })

  it('music ops transpose moves ornament auxiliaries', () => {
    const doc = ok(
      score([[n(64, 4, { orn: { type: 'turn', upper: 65, lower: 62 } }), n(62, 4), n(64, 2)]]),
      [{ op: 'transpose', section: 'a', bar: 1, semitones: 2 }],
    )
    expect(doc.sections[0]!.bars[0]!.notes.melody![0]!.orn).toEqual({
      type: 'turn',
      upper: 67,
      lower: 64,
    })
  })
})

/** RMS of `x` from `from` to `to` seconds. */
const rms = (x: Float64Array | Float32Array, sr: number, from: number, to: number) => {
  let sum = 0
  const a = Math.round(from * sr),
    b = Math.min(x.length, Math.round(to * sr))
  for (let i = a; i < b; i++) sum += x[i]! * x[i]!
  return Math.sqrt(sum / Math.max(1, b - a))
}

describe('music schema 3 synth', () => {
  const sr = 22_050
  const violin = { brightness: 0.5, release: 0.4, vibrato: 12, vibratoRate: 5.5, vibratoDelay: 0.2 }

  it('music synth plays pizzicato short and plucked', () => {
    const arco = renderVoice('violin', violin, [69], 1.5, 0.7, sr, mulberry32(1))
    const pizz = renderVoice('violin', violin, [69], 1.5, 0.7, sr, mulberry32(1), { pizz: true })
    // a pluck: loudest at once, then dying away while the bowed note sustains
    expect(rms(pizz, sr, 0, 0.02)).toBeGreaterThan(rms(pizz, sr, 0.6, 0.8) * 4)
    expect(rms(arco, sr, 0.6, 0.8)).toBeGreaterThan(rms(pizz, sr, 0.6, 0.8) * 3)
    // damped soon after the written length
    expect(pizz.length).toBeLessThanOrEqual(Math.ceil(1.6 * sr) + 1)
    expect(rms(pizz, sr, 1.59, 1.6)).toBeLessThan(1e-3)
    const cello = renderVoice('cello', violin, [43], 0.25, 0.7, sr, mulberry32(1), { pizz: true })
    expect(cello.length).toBeLessThanOrEqual(Math.ceil(0.36 * sr) + 1)
    expect(Number.isFinite(rms(cello, sr, 0, 0.3))).toBe(true)
  })

  it('music synth enters slurred string notes without a new attack', () => {
    const fresh = renderVoice('violin', violin, [72], 1, 0.7, sr, mulberry32(2))
    const slurred = renderVoice('violin', violin, [72], 1, 0.7, sr, mulberry32(2), {
      previousMidi: 71,
    })
    const settled = rms(slurred, sr, 0.4, 0.5)
    expect(rms(slurred, sr, 0.03, 0.06)).toBeGreaterThan(settled * 0.6)
    expect(rms(fresh, sr, 0.03, 0.06)).toBeLessThan(rms(slurred, sr, 0.03, 0.06))
  })

  it('music synth lets an accent fall back to the level after it', () => {
    const doc = score([[n(69, 1, { dyn: 'fp' })]])
    doc.tracks[0]!.instrument = { preset: 'organ', params: {} }
    const plain = score([[n(69, 1, { dyn: 'f' })]])
    plain.tracks[0]!.instrument = { preset: 'organ', params: {} }
    const render = (d: MusicDoc) => {
      const [spec] = segmentSpecs(d, arrange(d), sr)
      return renderSegment(spec!, d.seed, sr)
    }
    const fp = render(doc)
    const f = render(plain)
    expect(rms(fp, sr, 0.01, 0.03)).toBeGreaterThan(rms(f, sr, 0.01, 0.03) * 0.8)
    expect(rms(fp, sr, 1, 1.5) / rms(f, sr, 1, 1.5)).toBeCloseTo(0.4 / 0.85, 1)
  })
})
