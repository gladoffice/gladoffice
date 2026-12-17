// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  arrange,
  defaultMaster,
  defaultMix,
  MIX_RANGES,
  parseMusicFile,
  PRESETS,
  renderScore,
  serialize,
  type MusicDoc,
  type Track,
} from '@gladoffice/music-core'
import type { LibraryCatalog } from '../src/catalog'
import { instrumentsOf } from '../scripts/import-core'
import {
  fitOctave,
  reorchestrate,
  trackPitches,
  regionalAllowed,
  playabilityFailure,
  leadTrack,
  canReuseMix,
} from '../scripts/reorchestration'
import { measure, preferPassing, renderAndBalance } from '../scripts/reorchestrate-render'

const root = join(import.meta.dirname, '..', 'library')
const catalog = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8')) as LibraryCatalog
const videoScores = JSON.parse(
  readFileSync(join(root, 'video', 'catalog.json'), 'utf8'),
) as LibraryCatalog
// Old video scores that fail playability, until their MUS4 replacement is imported
// (scripts/video-rescore.ts removes an entry when it replaces its piece; the list only shrinks).
const UNPLAYABLE = JSON.parse(
  readFileSync(join(import.meta.dirname, 'unplayable-video-scores.json'), 'utf8'),
) as Record<string, Record<string, string>>
const score = (): MusicDoc => ({
  format: 'gladmusic',
  schema: 2,
  meta: { title: 'Range and mapping fixture' },
  global: { bpm: 120, key: 'C major', timeSig: [4, 4] },
  seed: 42,
  sections: [
    {
      id: 'a',
      name: 'A',
      bars: [
        {
          chords: [{ beat: 1, symbol: 'C' }],
          notes: {
            lead: [
              { pitch: 60, dur: { base: 2 } },
              { pitch: 72, dur: { base: 2 } },
            ],
          },
        },
      ],
    },
  ],
  form: ['a'],
  tracks: [
    {
      id: 'lead',
      name: 'Lead',
      kind: 'notes',
      instrument: { preset: 'pluck', params: {} },
      mix: defaultMix({ gainDb: -10 }),
    },
  ],
  master: { ...defaultMaster(), gainDb: -3 },
})

describe('re-orchestration', () => {
  it('re-orchestration is deterministic and rotates instruments within a style', () => {
    const doc = score()
    expect(reorchestrate(doc, 'warm-acoustic-01', 'warm-acoustic')).toEqual(
      reorchestrate(doc, 'warm-acoustic-01', 'warm-acoustic'),
    )
    const choices = new Set(
      Array.from(
        { length: 20 },
        (_, i) =>
          reorchestrate(doc, `warm-acoustic-${i}`, 'warm-acoustic').doc.tracks[0]!.instrument
            .preset,
      ),
    )
    expect(choices.size).toBeGreaterThan(2)
    expect(doc).toEqual(score())
  })

  it('re-orchestration uses only registry presets and culturally fitting regional instruments', () => {
    for (const style of catalog.styles.filter((style) => style.group !== 'classical')) {
      for (let i = 0; i < 6; i++) {
        const doc = score()
        doc.tracks = [
          'pluck',
          'organ',
          'squareLead',
          'bell',
          'pad',
          'stringPad',
          'bass',
          'epiano',
        ].map(
          (preset, n) =>
            ({
              ...structuredClone(doc.tracks[0]!),
              id: `t${n}`,
              instrument: { preset, params: {} },
            }) as Track,
        )
        doc.sections[0]!.bars[0]!.notes = Object.fromEntries(
          doc.tracks.map((t) => [t.id, [{ pitch: 72, dur: { base: 1 } }]]),
        )
        for (const track of reorchestrate(doc, `${style.id}-${i}`, style.id).doc.tracks) {
          expect(track.instrument.preset in PRESETS).toBe(true)
          expect(
            regionalAllowed(track.instrument.preset, style.id),
            `${style.id}: ${track.instrument.preset}`,
          ).toBe(true)
        }
      }
    }
    expect(regionalAllowed('guzheng', 'reggae')).toBe(false)
    expect(regionalAllowed('koto', 'chinese-jiangnan')).toBe(false)
    expect(regionalAllowed('oud', 'arabic')).toBe(true)
  })

  it('re-orchestration preserves notes and arrangement except recorded necessary octaves', () => {
    const doc = score()
    doc.tracks[0]!.instrument.preset = 'squareLead'
    doc.tracks[0]!.name = 'Dizi'
    const result = reorchestrate(doc, 'chinese-jiangnan-01', 'chinese-jiangnan')
    expect(result.changes[0]!.octave).toBe(12)
    const restored = structuredClone(result.doc)
    for (const change of result.changes) {
      for (const section of restored.sections)
        for (const bar of section.bars) {
          for (const note of bar.notes[change.track] ?? [])
            if (note.pitch !== null) note.pitch -= change.octave
        }
    }
    expect(restored.sections).toEqual(doc.sections)
    expect(restored.form).toEqual(doc.form)
    expect(restored.master).toEqual(doc.master)
    expect(restored.global).toEqual(doc.global)
    expect(reorchestrate(result.doc, 'chinese-jiangnan-01', 'chinese-jiangnan').doc).toEqual(
      result.doc,
    )
  })

  it('re-orchestration fits written chords and auto-pattern overrides in the instrument range', () => {
    const doc = score()
    doc.tracks[0]!.name = 'Ukulele'
    doc.sections[0]!.bars[0]!.notes.lead![0] = {
      pitch: 48,
      chord: [52, 55],
      tie: [52],
      dur: { base: 2 },
    }
    doc.sections[0]!.bars[0]!.notes.lead![1]!.pitch = 60
    const auto: Track = {
      id: 'arp',
      name: 'Harp',
      kind: 'auto',
      role: 'arp',
      pattern: { role: 'arp', low: 40, rootLow: 36, order: [0, 1, 2, 3], rate: 8, velocities: [1] },
      instrument: { preset: 'pluck', params: {} },
      mix: defaultMix(),
    }
    doc.tracks.push(auto)
    doc.sections[0]!.patterns = {
      arp: { ...auto.pattern!, low: 45 } as typeof auto.pattern & { low: number },
    }
    doc.sections[0]!.bars[0]!.patterns = {
      arp: { ...auto.pattern!, low: 45, rootLow: 38 } as typeof auto.pattern & { low: number },
    }
    const result = reorchestrate(doc, 'hawaiian-01', 'hawaiian')
    const before = arrange(doc)
    const after = arrange(result.doc)
    for (const { track, events } of after.tracks) {
      const change = result.changes.find((c) => c.track === track.id)
      const oldEvents = before.tracks.find((t) => t.track.id === track.id)!.events
      expect(
        events.map((e) => ({ ...e, pitches: e.pitches.map((p) => p - (change?.octave ?? 0)) })),
      ).toEqual(oldEvents)
      const [lo, hi] = PRESETS[track.instrument.preset].range
      expect(trackPitches(result.doc, track.id).every((p) => p >= lo && p <= hi)).toBe(true)
    }
    const shifted = result.doc.sections[0]!.bars[0]!.notes.lead![0]!
    expect(shifted.chord).toEqual([64, 67])
    expect(shifted.tie).toEqual([64])
  })

  it('re-orchestration leaves source-tagged classical imports untouched', () => {
    const doc = score()
    doc.meta.source = 'https://example.org/score'
    doc.meta.licenseText = 'Public domain'
    doc.meta.transcription = { deviations: [] }
    expect(reorchestrate(doc, 'classical-01', 'baroque')).toEqual({
      doc,
      changes: [],
      lead: 'lead',
      protected: true,
      keptReason: 'Source-tagged or public-domain score: preserve original instrumentation.',
    })
  })

  it('re-orchestration rejects a range that no whole-octave shift can fit', () => {
    expect(fitOctave([24, 108], 'ukulele')).toBeNull()
    expect(fitOctave([48, 60], 'ukulele')).toBe(12)
    expect(fitOctave([60, 72], 'ukulele')).toBe(0)
  })

  it('re-orchestration rejects monophonic presets for chords and overlapping held notes', () => {
    const doc = score()
    doc.tracks[0]!.name = 'Violin'
    doc.tracks[0]!.instrument.preset = 'squareLead'
    doc.sections[0]!.bars[0]!.notes.lead![0]!.chord = [64, 67]
    expect(playabilityFailure(doc, 'lead', 'violin')).toMatch(/polyphonic/)
    let result = reorchestrate(doc, 'warm-acoustic-01', 'warm-acoustic')
    expect(PRESETS[result.doc.tracks[0]!.instrument.preset].monophonic).toBe(false)
    delete doc.sections[0]!.bars[0]!.notes.lead![0]!.chord
    doc.sections[0]!.bars[0]!.notes.lead!.push({ pitch: 67, dur: { base: 1 }, voice: 2 })
    expect(playabilityFailure(doc, 'lead', 'flute')).toMatch(/polyphonic/)
    result = reorchestrate(doc, 'warm-acoustic-01', 'warm-acoustic')
    expect(PRESETS[result.doc.tracks[0]!.instrument.preset].monophonic).toBe(false)
    expect(result.doc.sections).toEqual(doc.sections)
  })

  it('re-orchestration checks auto pads, arpeggios and pattern overrides for polyphony', () => {
    const doc = score()
    const track = doc.tracks[0]!
    track.kind = 'auto'
    track.role = 'pad'
    track.name = 'Violin'
    track.instrument.preset = 'stringPad'
    track.pattern = { role: 'pad', low: 60 }
    doc.sections[0]!.bars[0]!.notes = {}
    expect(playabilityFailure(doc, 'lead', 'violin')).toMatch(/polyphonic/)
    expect(
      PRESETS[reorchestrate(doc, 'mariachi-01', 'mariachi').doc.tracks[0]!.instrument.preset]
        .monophonic,
    ).toBe(false)
    const invalid = structuredClone(doc)
    invalid.tracks[0]!.instrument.preset = 'violin'
    expect(() => reorchestrate(invalid, 'mariachi-01', 'mariachi')).toThrow(/polyphonic/)
    track.role = 'arp'
    // the arpeggio pool depends on the instrument's range (a doubled root moves an octave)
    track.instrument.preset = 'flute'
    track.pattern = {
      role: 'arp',
      low: 60,
      rootLow: 60,
      rate: 8,
      order: [0, 1, 2],
      velocities: [1],
    }
    expect(playabilityFailure(doc, 'lead', 'flute')).toBeUndefined()
    doc.sections[0]!.patterns = { lead: { ...track.pattern, rate: 4 } }
    doc.sections[0]!.bars[0]!.patterns = { lead: { ...track.pattern, rate: 16 } }
    expect(arrange(doc).tracks[0]!.events[0]!.dur).toBe(0.25)
    expect(playabilityFailure(parseMusicFile(serialize(doc)), 'lead', 'flute')).toBeUndefined()
    track.role = 'bass'
    track.pattern = { role: 'bass', low: 60, hits: [{ beat: 0, dur: 1, interval: 0 }] }
    doc.sections[0]!.patterns = { lead: track.pattern }
    doc.sections[0]!.bars[0]!.patterns = {
      lead: {
        ...track.pattern,
        hits: [
          { beat: 0, dur: 2, interval: 0 },
          { beat: 1, dur: 2, interval: 7 },
        ],
      },
    }
    expect(playabilityFailure(parseMusicFile(serialize(doc)), 'lead', 'flute')).toMatch(
      /polyphonic/,
    )
  })

  it('re-orchestration rejects unplayable wind and bowed figures without changing notes', () => {
    const doc = score()
    doc.tracks[0]!.name = 'Flute'
    doc.tracks[0]!.instrument.preset = 'squareLead'
    doc.sections[0]!.bars[0]!.notes.lead = Array.from({ length: 64 }, () => ({
      pitch: 72,
      dur: { base: 64 },
    }))
    for (const preset of ['flute', 'violin', 'stringSection'] as const)
      expect(playabilityFailure(doc, 'lead', preset)).toMatch(/32nd/)
    let result = reorchestrate(doc, 'warm-acoustic-02', 'warm-acoustic')
    expect(result.doc.tracks[0]!.instrument.preset).not.toBe('flute')
    expect(result.doc.sections).toEqual(doc.sections)
    doc.sections[0]!.bars[0]!.notes.lead = [{ pitch: 72, dur: { base: 1 } }]
    doc.sections[0]!.bars[0]!.tempo = 20
    expect(playabilityFailure(doc, 'lead', 'flute')).toBeUndefined()
    doc.sections[0]!.bars[0]!.notes.lead![0]!.tie = true
    doc.sections[0]!.bars.push({ notes: { lead: [{ pitch: 72, dur: { base: 1 } }] } })
    expect(playabilityFailure(parseMusicFile(serialize(doc)), 'lead', 'flute')).toMatch(
      /12 seconds/,
    )
    expect(playabilityFailure(doc, 'lead', 'violin')).toBeUndefined()
    doc.sections[0]!.bars.pop()
    delete doc.sections[0]!.bars[0]!.notes.lead![0]!.tie
    delete doc.sections[0]!.bars[0]!.tempo
    doc.sections[0]!.bars[0]!.notes.lead = Array.from({ length: 16 }, (_, i) => ({
      pitch: i % 2 ? 84 : 60,
      dur: { base: 16 },
    }))
    expect(playabilityFailure(doc, 'lead', 'flute')).toMatch(/leap/)
    expect(playabilityFailure(doc, 'lead', 'violin')).toMatch(/leap/)
    result = reorchestrate(doc, 'warm-acoustic-02', 'warm-acoustic')
    expect(result.doc.sections).toEqual(doc.sections)
  })

  it('traditional leads and regional percussion remain idiomatic across original synth voices', () => {
    const leads = {
      'japanese-traditional': ['koto', 'shakuhachi'],
      okinawan: ['koto', 'shakuhachi'],
      'indian-classical': ['sitar', 'flute'],
    }
    for (const [style, allowed] of Object.entries(leads))
      for (const preset of [
        'pluck',
        'squareLead',
        'bell',
        'epiano',
        'organ',
        'stringPad',
      ] as const) {
        const doc = score()
        doc.tracks[0]!.instrument.preset = preset
        expect(allowed, `${style}/${preset}`).toContain(
          reorchestrate(doc, `${style}-01`, style).doc.tracks[0]!.instrument.preset,
        )
      }
    for (const style of ['chinese-jiangnan', 'chinese-festive']) {
      const doc = score()
      doc.tracks = ['kick', 'snare', 'hat'].map(
        (preset, i) =>
          ({
            ...doc.tracks[0]!,
            id: `drum${i}`,
            name: 'Taiko triangle',
            kind: 'auto',
            role: 'drums',
            pattern: { role: 'drums', steps: [1, 0, 0, 0] },
            instrument: { preset, params: {} },
          }) as Track,
      )
      const result = reorchestrate(doc, `${style}-01`, style)
      for (const t of result.doc.tracks)
        expect(['taiko', 'triangle']).not.toContain(t.instrument.preset)
    }
    for (const style of ['indian-classical', 'ethiopian', 'greek']) {
      const doc = score()
      doc.tracks[0]!.name = 'Accordion'
      doc.tracks[0]!.instrument.preset = 'organ'
      expect(reorchestrate(doc, `${style}-01`, style).doc.tracks[0]!.instrument.preset).not.toBe(
        'accordion',
      )
    }
  })

  it('mariachi rotates fitting ensembles despite named parts', () => {
    const doc = score()
    doc.tracks = ['Trumpet', 'Violin', 'Guitar', 'Vihuela', 'Guitarron'].map((name, i) => ({
      ...structuredClone(doc.tracks[0]!),
      id: i ? `part${i}` : 'lead',
      name,
      instrument: { preset: i < 2 ? 'squareLead' : i < 4 ? 'pluck' : 'bass', params: {} },
    }))
    doc.tracks[0]!.id = 'trumpet'
    doc.tracks[0]!.name = 'Trumpet - cantabile'
    doc.sections[0]!.bars[0]!.notes = Object.fromEntries(
      doc.tracks.map((t, i) => [
        t.id,
        [{ pitch: i === 4 ? 48 : i === 3 ? 84 : 72, dur: { base: 1 } }],
      ]),
    )
    const sets = new Set(
      Array.from({ length: 10 }, (_, i) => {
        const result = reorchestrate(doc, `mariachi-${i + 1}`, 'mariachi')
        expect(result.lead).toBe('trumpet')
        expect(result.doc.tracks[4]!.instrument.preset).toBe('doubleBass')
        for (const track of result.doc.tracks.slice(0, 4))
          expect(['trumpet', 'violin', 'nylonGuitar', 'steelGuitar']).toContain(
            track.instrument.preset,
          )
        return result.doc.tracks.map((t) => t.instrument.preset).join(',')
      }),
    )
    expect(sets.size).toBeGreaterThan(3)
    doc.sections[0]!.bars[0]!.notes.part4 = Array.from({ length: 64 }, () => ({
      pitch: 48,
      dur: { base: 64 },
    }))
    expect(
      reorchestrate(doc, 'mariachi-fast-bass', 'mariachi').doc.tracks[4]!.instrument.preset,
    ).toBe('nylonGuitar')
  })

  it('unchanged synth pieces have individual reasons and acoustic adventure is remapped', () => {
    const doc = score()
    doc.tracks[0]!.instrument.preset = 'bass'
    doc.tracks[0]!.name = 'Bass'
    doc.sections[0]!.bars[0]!.notes.lead = [{ pitch: 48, dur: { base: 1 } }]
    const kept = reorchestrate(doc, 'house-01', 'house')
    expect(kept.changes).toEqual([])
    expect(kept.keptReason).toMatch(/house.*bass/)
    for (const [id, policy] of [
      ['ambient-09', 'ambient textures'],
      ['chiptune-04', 'chiptune sound'],
    ] as const) {
      const piece = catalog.pieces.find((p) => p.id === id)!
      const original = parseMusicFile(readFileSync(join(root, `pieces/${id}.gladmusic`)))
      const result = reorchestrate(original, id, piece.style)
      expect(result.changes).toEqual([])
      expect(result.keptReason).toContain(policy)
      expect(result.keptReason).toContain(`Primary lead ${result.lead}=`)
    }
    doc.tracks[0]!.instrument.preset = 'pluck'
    doc.tracks[0]!.name = 'Little silver lute'
    expect(
      reorchestrate(doc, 'game-adventure-05', 'game-adventure').changes.length,
    ).toBeGreaterThan(0)
  })

  it('every re-orchestrated library track satisfies polyphony and idiom rules', () => {
    const mariachi = new Set<string>()
    const mariachiPalettes = new Set<string>()
    for (const piece of [...catalog.pieces, ...videoScores.pieces]) {
      const doc = parseMusicFile(readFileSync(join(root, `pieces/${piece.id}.gladmusic`)))
      // Classical imports keep their printed instrumentation (double stops included); they are never re-orchestrated.
      if (doc.meta.source) continue
      const arranged = arrange(doc)
      // an allowed failure must still be the same one, so a stale entry fails too
      for (const track of doc.tracks)
        expect(
          playabilityFailure(doc, track.id, track.instrument.preset, arranged),
          `${piece.id}/${track.id}/${track.instrument.preset}`,
        ).toBe(UNPLAYABLE[piece.id]?.[`${track.id}/${track.instrument.preset}`])
      if (['chinese-jiangnan', 'chinese-festive'].includes(piece.style))
        expect(
          doc.tracks.some((t) => ['taiko', 'triangle'].includes(t.instrument.preset)),
          piece.id,
        ).toBe(false)
      if (['indian-classical', 'ethiopian', 'greek'].includes(piece.style))
        expect(
          doc.tracks.some((t) => t.instrument.preset === 'accordion'),
          piece.id,
        ).toBe(false)
      if (['japanese-traditional', 'okinawan', 'indian-classical'].includes(piece.style)) {
        const allowed =
          piece.style === 'indian-classical' ? ['sitar', 'flute'] : ['koto', 'shakuhachi']
        expect(allowed, piece.id).toContain(
          doc.tracks.find((t) => t.id === leadTrack(doc))!.instrument.preset,
        )
      }
      if (piece.style === 'mariachi') {
        mariachi.add(doc.tracks.map((t) => t.instrument.preset).join(','))
        mariachiPalettes.add(
          [...new Set(doc.tracks.map((t) => t.instrument.preset))].sort().join(','),
        )
      }
    }
    expect(mariachi.size).toBeGreaterThan(3)
    expect(mariachiPalettes.size).toBeGreaterThan(1)
  }, 120_000)

  it('a validated mix is reused only when the whole mapped score is unchanged apart from gain', () => {
    const mapped = reorchestrate(score(), 'warm-acoustic-01', 'warm-acoustic').doc
    const baseline = structuredClone(mapped)
    baseline.tracks[0]!.mix.gainDb += 6
    expect(canReuseMix(mapped, baseline)).toBe(true)
    for (const edit of [
      (doc: MusicDoc) => {
        doc.tracks[0]!.instrument.preset = 'piano'
      },
      (doc: MusicDoc) => {
        doc.sections[0]!.bars[0]!.notes.lead![0]!.pitch! += 12
      },
      (doc: MusicDoc) => {
        doc.master.gainDb += 1
      },
      (doc: MusicDoc) => {
        doc.meta.title = 'Different score'
      },
    ]) {
      const changed = structuredClone(baseline)
      edit(changed)
      expect(canReuseMix(mapped, changed)).toBe(false)
    }
  })

  it('re-orchestration renders a library piece with real data and adjusts only mix gain', async () => {
    const piece = catalog.pieces.find((p) => p.style === 'chinese-jiangnan')!
    const doc = parseMusicFile(readFileSync(join(root, `pieces/${piece.id}.gladmusic`)))
    const mapped = reorchestrate(doc, piece.id, piece.style)
    // far above the library level (the master's compressor keeps a piece 6 dB up inside the
    // gate, and a track gain above the mix range plays clamped: format-ops.md, File format)
    mapped.doc.tracks.forEach((track) => (track.mix.gainDb = MIX_RANGES.gainDb.max))
    mapped.doc.master.gainDb = 6
    const balanced = await renderAndBalance(mapped.doc)
    expect(balanced.gains.length).toBeGreaterThan(0)
    expect(balanced.metrics.finite).toBe(true)
    expect(balanced.metrics.peakDb).toBeLessThan(-0.5)
    expect(balanced.metrics.rmsDb).toBeGreaterThanOrEqual(-20)
    expect(balanced.metrics.rmsDb).toBeLessThanOrEqual(-13)
    expect(balanced.doc.sections).toEqual(mapped.doc.sections)
    expect(balanced.doc.master).toEqual(mapped.doc.master)
    expect(balanced.doc.tracks.map((t) => t.instrument)).toEqual(
      mapped.doc.tracks.map((t) => t.instrument),
    )
    const direct = measure(renderScore(balanced.doc))
    expect(Math.abs(direct.peakDb - balanced.metrics.peakDb)).toBeLessThan(0.002)
    expect(Math.abs(direct.rmsDb - balanced.metrics.rmsDb)).toBeLessThan(0.002)
  }, 120_000)

  it('re-orchestration balances transient-heavy solo piano using only track gains', async () => {
    const doc = parseMusicFile(readFileSync(join(root, 'pieces/solo-keys-18.gladmusic')))
    const sourceGains = [-5.8, -11.5, -13.8, -15.5, -17]
    const mapped = reorchestrate(doc, 'solo-keys-18', 'solo-keys').doc
    mapped.tracks.forEach((track, i) => (track.mix.gainDb = sourceGains[i]!))
    const result = await renderAndBalance(mapped)
    expect(result.metrics.peakDb).toBeLessThan(-0.5)
    expect(result.metrics.rmsDb).toBeGreaterThanOrEqual(-20)
    expect(result.metrics.rmsDb).toBeLessThanOrEqual(-13)
    expect(result.doc.sections).toEqual(mapped.sections)
    expect(result.doc.master).toEqual(mapped.master)
    expect(result.doc.tracks.map((t) => t.instrument)).toEqual(
      mapped.tracks.map((t) => t.instrument),
    )
  }, 240_000)

  it('re-balancing brings a piece to the library level under the compressed master using only track gains', async () => {
    const doc = parseMusicFile(readFileSync(join(root, 'pieces/game-jingles-08.gladmusic')))
    doc.tracks.forEach((track) => (track.mix.gainDb -= 5))
    expect(doc.master.compression ?? 1).toBe(1)
    const result = await renderAndBalance(doc, { target: true })
    expect(result.before.rmsDb).toBeLessThan(result.metrics.rmsDb)
    expect(result.metrics.peakDb).toBeLessThan(-0.5)
    // the target, unless the peak cap (−0.65 dBFS) stopped the gain first
    if (result.metrics.peakDb < -0.8)
      expect(Math.abs(result.metrics.rmsDb + 16.5)).toBeLessThan(0.3)
    expect(result.metrics.rmsDb).toBeGreaterThanOrEqual(-20)
    expect(result.metrics.rmsDb).toBeLessThanOrEqual(-13)
    const deltas = result.doc.tracks.map((t, i) => t.mix.gainDb - doc.tracks[i]!.mix.gainDb)
    expect(new Set(deltas.map((d) => d.toFixed(6))).size).toBe(1)
    expect(result.doc.sections).toEqual(doc.sections)
    expect(result.doc.master).toEqual(doc.master)
    expect(result.doc.tracks.map((t) => t.instrument)).toEqual(doc.tracks.map((t) => t.instrument))
    const direct = measure(renderScore(result.doc))
    expect(Math.abs(direct.rmsDb - result.metrics.rmsDb)).toBeLessThan(0.002)
  }, 120_000)

  it("re-balancing keeps a piece's gains when the common gain cannot pass the gate", () => {
    const at = (rmsDb: number, peakDb: number) => ({
      finite: true,
      peakDb,
      rmsDb,
      samples: 1,
      seconds: 1,
    })
    const stored = { delta: 0, metrics: at(-18, -3) }
    expect(preferPassing({ delta: 2, metrics: at(-16.5, -0.4) }, stored)).toBe(stored)
    const targeted = { delta: 1.5, metrics: at(-16.5, -1) }
    expect(preferPassing(targeted, stored)).toBe(targeted)
    expect(
      preferPassing({ delta: 2, metrics: at(-16.5, -0.4) }, { delta: 0, metrics: at(-21, -6) }),
    ).toBe(undefined)
  })

  it('only old GPT 6.2 Astra xhigh video scores may fail playability, and the list only shrinks', () => {
    const byId = new Map(videoScores.pieces.map((piece) => [piece.id, piece]))
    for (const [id, tracks] of Object.entries(UNPLAYABLE)) {
      expect(videoScores.authors[byId.get(id)?.author ?? -1], id).toBe('GPT 6.2 Astra xhigh')
      const doc = parseMusicFile(readFileSync(join(root, `pieces/${id}.gladmusic`)))
      const names = doc.tracks.map((track) => `${track.id}/${track.instrument.preset}`)
      for (const track of Object.keys(tracks)) expect(names, id).toContain(track)
    }
    // lowered with each import that replaces listed pieces
    expect(Object.keys(UNPLAYABLE).length).toBeLessThanOrEqual(23)
  })

  it('the catalogue matches every score and re-orchestrated tracks fit their ranges', () => {
    for (const piece of [...catalog.pieces, ...videoScores.pieces]) {
      const bytes = readFileSync(join(root, `pieces/${piece.id}.gladmusic`))
      const doc = parseMusicFile(bytes)
      expect(bytes.length, piece.id).toBe(piece.bytes)
      expect(instrumentsOf(doc), piece.id).toEqual(piece.instruments)
      expect(Buffer.from(serialize(doc)).equals(bytes), piece.id).toBe(true)
      if (doc.meta.source) continue // Classical imports keep the source instruments and pitches.
      const arranged = arrange(doc)
      for (const track of doc.tracks) {
        const [lo, hi] = PRESETS[track.instrument.preset].range
        expect(
          trackPitches(doc, track.id, arranged).every((p) => p >= lo && p <= hi),
          `${piece.id}/${track.id}`,
        ).toBe(true)
      }
    }
  }, 300_000)
})
