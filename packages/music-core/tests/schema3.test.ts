// SPDX-License-Identifier: Apache-2.0
// Schema 3: performance marks and expression text (docs/spec/music.md, Schema 3).
import { describe, expect, it } from 'vitest'
import {
  PRESETS,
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
import { renderVoice } from '../src/synth/voice-render'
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
  it('music file round-trips every schema 3 mark', () => {
    const doc = everything()
    const text = serializeText(doc)
    const parsed = parseMusicFile(text)
    expect(serializeText(parsed)).toBe(text)
    expect(parsed.sections[0]!.bars[0]!.notes.melody![1]!.slur).toEqual({ start: [1, 2], end: [1] })
    expect(parsed.sections[0]!.bars[1]!.tempoAt).toEqual([{ at: 96, bpm: 60 }])
  })

  it('music file round-trips several sources and a repair record', () => {
    const doc = score([[n(60, 4), n(62, 4), n(64, 2)]])
    doc.meta.source = 'https://example.org/main'
    doc.meta.license = 'CC0-1.0'
    doc.meta.transcription = {
      deviations: [{ kind: 'dropped', part: 'Violin I', measure: 1, what: 'down-bow' }],
    }
    doc.meta.transcription.others = [
      { url: 'https://example.org/reference', edition: 'Manuscript', license: 'public-domain' },
    ]
    doc.meta.transcription.record = 'https://example.org/repairs.json'
    doc.meta.transcription.deviations.push(
      { kind: 'repaired', measure: 1, what: 'from Violin II bar 2', explained: 'checked' },
      { kind: 'differs', measure: 1, what: 'reference has a dotted rhythm' },
    )
    const text = serializeText(doc)
    const parsed = parseMusicFile(text)
    expect(parsed.meta).toEqual(doc.meta)
    expect(serializeText(parsed)).toBe(text)
  })

  it('music file round-trips a corrected OMR reading', () => {
    const doc = score([[n(60, 4), n(62, 4), n(64, 2)]])
    doc.meta.source = 'https://example.org/scan'
    doc.meta.licenseText = 'Public domain'
    doc.meta.transcription = { deviations: [] }
    doc.meta.transcription.deviations.push({
      kind: 'corrected',
      part: 'Piano',
      measure: 1,
      what: 'crops/bar-01.png: OMR D4, print C#4',
      explained: 'both readings C#4; owner decision 2026-10-24',
    })
    expect(parseMusicFile(serializeText(doc)).meta).toEqual(doc.meta)
  })

  it('music parse refuses an ornament without its auxiliary and stray tremolo pairs', () => {
    const bad = (events: NoteEvent[], message: RegExp, extra: Partial<Bar> = {}) => {
      expect(() => parseMusicFile(serializeText(score([events], [extra])))).toThrow(message)
    }
    bad([n(60, 4, { orn: { type: 'trill' } }), n(62, 4), n(64, 2)], /needs its upper/)
    bad([n(60, 4, { orn: { type: 'turn', upper: 62 } }), n(62, 4), n(64, 2)], /needs its lower/)
    bad(
      [n(60, 4, { orn: { type: 'mordent', lower: 59, upper: 62 } }), n(62, 2), n(64, 4)],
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

  it('music check pairs a cross-staff slur within its part', () => {
    const doc = score([[n(72, 4), n(74, 4, { slur: { start: [1] } }), n(76, 2)]])
    const melody = doc.tracks[0]!
    const lower = { ...melody, id: 'lower', name: 'Lower' }
    doc.tracks.splice(1, 0, lower)
    const bars = doc.sections[0]!.bars
    bars[0]!.notes.lower = [n(48, 2), n(50, 2, { slur: { end: [1] } })]
    const open = () => checkScore(doc).filter((i) => i.code === 'slur-open')
    // two separate parts: the end on the other track is not this slur's
    expect(open()).toMatchObject([{ track: 'melody' }])
    melody.part = 'P1'
    lower.part = 'P1'
    expect(open()).toEqual([])
    // an end before the start is not its end
    bars[0]!.notes.lower = [n(48, 2, { slur: { end: [1] } }), n(50, 2)]
    expect(open()).toMatchObject([{ track: 'melody' }])
  })

  it('music ops setExpression sets and clears schema 3 marks', () => {
    let doc = score([four()])
    doc = ok(doc, [
      {
        op: 'setExpression',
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
        op: 'setExpression',
        section: 'a',
        bar: 1,
        note: 3,
        orn: { type: 'turn' },
        slur: { end: [1] },
      },
      { op: 'setExpression', section: 'a', bar: 1, note: 2, trem: { marks: 2 }, ottava: '8va' },
      {
        op: 'setExpression',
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
        op: 'setExpression',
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
      { op: 'setExpression', section: 'a', bar: 1, note: 3, orn: { type: 'trill' } },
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

  it('music synth keeps a slurred note within 6 dB of its bowed level on every pitch', () => {
    const level = (x: Float64Array, from: number, to: number) =>
      20 * Math.log10(rms(x, sr, from, to))
    const weak: string[] = []
    for (const preset of ['violin', 'viola', 'cello', 'doubleBass', 'fiddle'] as const) {
      const [low, high] = PRESETS[preset].range!
      const params = Object.fromEntries(
        Object.entries(PRESETS[preset].params).map(([id, spec]) => [id, spec.default]),
      )
      for (let midi = low; midi <= high; midi++) {
        const fresh = renderVoice(preset, params, [midi], 0.65, 0.6, sr, mulberry32(1))
        const slurred = renderVoice(preset, params, [midi], 0.45, 0.6, sr, mulberry32(1), {
          previousMidi: midi - 2,
        })
        const drop = level(slurred, 0.05, 0.45) - level(fresh, 0.25, 0.65)
        if (drop < -6) weak.push(`${preset} ${midi}: ${drop.toFixed(1)} dB`)
      }
    }
    expect(weak).toEqual([])
  }, 60_000)

  it('music synth keeps a soft slurred string note at most 6 dB over its bowed level', () => {
    const loud: string[] = []
    for (const preset of ['violin', 'viola'] as const) {
      const [low, high] = PRESETS[preset].range!
      for (const velocity of [0.3, 0.6])
        for (let midi = low; midi <= high; midi++) {
          const p = defaults(preset)
          const fresh = renderVoice(preset, p, [midi], 0.65, velocity, sr, mulberry32(1))
          const slurred = renderVoice(preset, p, [midi], 0.45, velocity, sr, mulberry32(1), {
            previousMidi: midi - 2,
          })
          const rise = db(slurred, 0.05, 0.45) - db(fresh, 0.25, 0.65)
          if (rise > 6) loud.push(`${preset} ${midi} at ${velocity}: ${rise.toFixed(1)} dB`)
        }
    }
    expect(loud).toEqual([])
  }, 60_000)

  it('music synth holds a long bowed note between two recordings of different lengths', () => {
    // F4: the E flat 4 recording holds from 1.6 s, the F sharp 4 one from 2.5 s
    const long = renderVoice('cello', violin, [65], 4, 0.6, sr, mulberry32(3))
    expect(rms(long, sr, 3, 3.8)).toBeGreaterThan(rms(long, sr, 0.8, 1.4) * 0.6)
  })

  const defaults = (preset: keyof typeof PRESETS) =>
    Object.fromEntries(
      Object.entries(PRESETS[preset].params).map(([id, spec]) => [id, spec.default]),
    )
  const db = (x: Float64Array, from: number, to: number) => 20 * Math.log10(rms(x, sr, from, to))

  it('a held note starts without the noise of its recording being cut', () => {
    // the first 10 ms against the held level, in dB: at most `limit`
    for (const [preset, midi, velocity, limit] of [
      ['harmonica', 67, 0.3, 1], // 4 before
      ['tuba', 24, 0.3, -23], // -18 before
      ['doubleBass', 64, 0.3, -8], // -3 before
    ] as const) {
      const x = renderVoice(preset, defaults(preset), [midi], 0.4, velocity, 44_100, mulberry32(1))
      const at = (from: number, to: number) => 20 * Math.log10(rms(x, 44_100, from, to))
      expect(at(0, 0.01) - at(0.1, 0.4), `${preset} ${midi}`).toBeLessThan(limit)
    }
  })

  it('string section notes do not differ in level by how their players fall in phase', () => {
    for (const midi of [30, 33, 37, 69]) {
      const levels = [1, 2, 3, 4, 5, 6].map((seed) =>
        db(
          renderVoice(
            'stringSection',
            defaults('stringSection'),
            [midi],
            0.6,
            0.7,
            sr,
            mulberry32(seed),
          ),
          0.1,
          0.6,
        ),
      )
      expect(Math.max(...levels) - Math.min(...levels), `${midi}`).toBeLessThan(5)
    }
  })

  it('a loud F sharp 6 on the piano is not lost between its neighbours', () => {
    const level = (midi: number) =>
      db(renderVoice('piano', defaults('piano'), [midi], 0.4, 1, sr, mulberry32(1)), 0, 0.4)
    // 12 dB under them before
    expect(level(90) - (level(87) + level(93)) / 2).toBeGreaterThan(-5)
  })

  it('music synth holds a long wind or brass note on every pitch', () => {
    const sunk: string[] = []
    for (const preset of [
      ...(['trumpet', 'brassSection', 'frenchHorn', 'trombone', 'tuba', 'clarinet'] as const),
      ...(['saxophone', 'harmonica', 'flute', 'quena', 'ney'] as const),
    ]) {
      const [low, high] = PRESETS[preset].range!
      for (let midi = low; midi <= high; midi++) {
        const x = renderVoice(preset, defaults(preset), [midi], 3.2, 0.6, sr, mulberry32(1))
        const drop = db(x, 2.8, 3.2) - db(x, 0.8, 1.3)
        if (drop < -6) sunk.push(`${preset} ${midi}: ${drop.toFixed(1)} dB`)
      }
    }
    expect(sunk).toEqual([])
  }, 60_000)

  it('music synth keeps a slurred quena note within 6 dB of the same note blown separately', () => {
    // B flat 4, E flat 5, G sharp 5, E flat 6: up to 32 dB before
    for (const midi of [70, 75, 80, 87]) {
      const p = defaults('quena')
      const fresh = renderVoice('quena', p, [midi], 0.65, 0.6, sr, mulberry32(1))
      const slurred = renderVoice('quena', p, [midi], 0.45, 0.6, sr, mulberry32(1), {
        previousMidi: midi - 2,
      })
      expect(db(slurred, 0.05, 0.45) - db(fresh, 0.25, 0.65), `${midi}`).toBeGreaterThan(-6)
    }
  })

  it('music synth speaks a separate double bass note from C4 to G4 within its first half second', () => {
    for (let midi = 60; midi <= 67; midi++) {
      const x = renderVoice('doubleBass', defaults('doubleBass'), [midi], 3, 0.6, sr, mulberry32(1))
      expect(db(x, 0.25, 0.65) - db(x, 1.5, 2.5), `${midi}`).toBeGreaterThan(-9)
    }
  })

  it('music synth starts a separate cello note from C4 to F5 without a noise tick', () => {
    for (let midi = 60; midi <= 77; midi++) {
      const x = renderVoice('cello', defaults('cello'), [midi], 1, 0.6, sr, mulberry32(1))
      expect(db(x, 0, 0.004) - db(x, 0.02, 0.06), `${midi}`).toBeLessThan(2)
    }
  })

  it('music synth speaks a short separate stroke faster and starts it without a click', () => {
    for (const midi of [57, 64, 72, 79]) {
      const long = renderVoice('fiddle', violin, [midi], 0.7, 0.6, sr, mulberry32(4))
      const short = renderVoice('fiddle', violin, [midi], 0.2, 0.6, sr, mulberry32(4))
      const settled = rms(long, sr, 0.3, 0.6)
      expect(rms(short, sr, 0.1, 0.18), `${midi}`).toBeGreaterThan(settled * 0.6)
      expect(rms(short, sr, 0, 0.004), `${midi}`).toBeLessThan(settled * 0.3)
    }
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
