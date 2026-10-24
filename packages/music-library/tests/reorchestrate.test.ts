// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  arrange,
  defaultMaster,
  defaultMix,
  parseMusicFile,
  PRESETS,
  renderScore,
  serialize,
  type MusicDoc,
  type Track,
} from '@gladoffice/music-core'
import type { LibraryCatalog } from '../src/catalog'
import { instrumentsOf } from '../scripts/import-core'
import { fitOctave, reorchestrate, trackPitches, regionalAllowed } from '../scripts/reorchestration'
import { measure, renderAndBalance } from '../scripts/reorchestrate-render'

const root = join(import.meta.dirname, '..', 'library')
const catalog = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8')) as LibraryCatalog
const score = (): MusicDoc => ({
  format: 'gladmusic',
  schema: 1,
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
    for (const style of catalog.styles) {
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
    doc.meta.source = { url: 'https://example.org/score', license: 'public-domain', deviations: [] }
    expect(reorchestrate(doc, 'classical-01', 'baroque')).toEqual({
      doc,
      changes: [],
      lead: 'lead',
      protected: true,
    })
  })

  it('re-orchestration rejects a range that no whole-octave shift can fit', () => {
    expect(fitOctave([24, 108], 'ukulele')).toBeNull()
    expect(fitOctave([48, 60], 'ukulele')).toBe(12)
    expect(fitOctave([60, 72], 'ukulele')).toBe(0)
  })

  it('re-orchestration renders a library piece with real data and adjusts only mix gain', async () => {
    const piece = catalog.pieces.find((p) => p.style === 'chinese-jiangnan')!
    const doc = parseMusicFile(readFileSync(join(root, `pieces/${piece.id}.gladmusic`)))
    const mapped = reorchestrate(doc, piece.id, piece.style)
    mapped.doc.tracks.forEach((track) => (track.mix.gainDb += 6))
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

  it('the re-orchestrated catalogue matches every score and every track fits its range', () => {
    for (const piece of catalog.pieces) {
      const bytes = readFileSync(join(root, `pieces/${piece.id}.gladmusic`))
      const doc = parseMusicFile(bytes)
      expect(bytes.length, piece.id).toBe(piece.bytes)
      expect(instrumentsOf(doc), piece.id).toEqual(piece.instruments)
      expect(Buffer.from(serialize(doc)).equals(bytes), piece.id).toBe(true)
      const arranged = arrange(doc)
      for (const track of doc.tracks) {
        const [lo, hi] = PRESETS[track.instrument.preset].range
        expect(
          trackPitches(doc, track.id, arranged).every((p) => p >= lo && p <= hi),
          `${piece.id}/${track.id}`,
        ).toBe(true)
      }
    }
  }, 120_000)
})
