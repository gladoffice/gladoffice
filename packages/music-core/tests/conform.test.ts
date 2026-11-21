// SPDX-License-Identifier: Apache-2.0
// Film timing: anchors → bar plan, and the score's bar times (docs/spec/music/cli-and-acceptance.md, Film timing).
import { describe, expect, it } from 'vitest'
import { applyMusicOps, newScore, type MusicDoc } from '../src'
import { ConformError, conformPlan, scoreTimeline, type ConformAnchor } from '../src/conform'

/** stage 2 run 07: seven cuts on a 0.3 s grid and the lock-up off it */
const STAGE2_07: ConformAnchor[] = [
  ...[1.5, 2.1, 3.0, 4.8, 5.4, 6.3, 8.1].map((t) => ({ t, role: 'hit' as const })),
  { t: 11.9467, role: 'stop', silenceBefore: 0.45 },
]

function applied(doc: MusicDoc, ops: unknown[]): MusicDoc {
  const r = applyMusicOps(doc, ops)
  if ('failure' in r) throw new Error(JSON.stringify(r.failure))
  return r.doc
}

describe('music conform', () => {
  it('conform finds the 0.3 s pulse of the stage 2-07 anchors and puts every hit on a downbeat', () => {
    const plan = conformPlan(STAGE2_07)
    expect(plan.pulse).toBeCloseTo(0.3, 9)
    expect(plan.tempo).toBe(100)
    const starts = plan.bars.map((b) => b.start)
    for (const t of [1.5, 3.0, 4.8, 6.3, 8.1, 11.9467])
      expect(starts.some((s) => Math.abs(s - t) < 1e-7)).toBe(true)
    for (const a of plan.anchors.filter((a) => [0, 2, 3, 5, 6, 7].includes(a.index)))
      expect(a).toMatchObject({ beat: 1 })
    // the pickup: 0 to 1.5 s, five eighths as 2+3
    expect(plan.bars[0]).toMatchObject({ start: 0, timeSig: [5, 8], grouping: [2, 3], tempo: 100 })
  })

  it('conform puts close hits and accents on group starts of 2+3 bars', () => {
    const plan = conformPlan(STAGE2_07)
    const at = (i: number) => plan.anchors.find((a) => a.index === i)!
    // 2.1 s and 5.4 s: the third eighth of a 5/8 bar, the start of its second group
    expect(at(1)).toMatchObject({ beat: 3, group: 2 })
    expect(at(4)).toMatchObject({ beat: 3, group: 2 })
    expect(plan.bars[at(1).bar - 1]).toMatchObject({ timeSig: [5, 8], grouping: [2, 3] })
    expect(plan.bars.slice(1, 6).map((b) => b.timeSig[0])).toEqual([5, 6, 5, 6, 6])
    const accents = conformPlan([
      { t: 0, role: 'hit' },
      { t: 0.6, role: 'accent' },
      { t: 1.5, role: 'hit' },
    ])
    expect(accents.bars[0]).toMatchObject({ timeSig: [5, 8], grouping: [2, 3] })
    expect(accents.anchors[1]).toMatchObject({ beat: 3, group: 2, errorMs: 0 })
  })

  it('conform reaches an off-grid stop with a ritardando bar and a rest bar of silenceBefore', () => {
    const plan = conformPlan(STAGE2_07)
    const rest = plan.bars.find((b) => b.rest)!
    expect(rest.end).toBeCloseTo(11.9467, 7)
    expect(rest.end - rest.start).toBeCloseTo(0.45, 7)
    const rit = plan.bars[rest.bar - 2]!
    expect(rit.rit).toBe(true)
    expect(rit.tempo).toBeLessThan(100)
    expect(rit.end).toBeCloseTo(rest.start, 9)
    // the rest bar is its own section, with cutTails in the ops
    expect(rest.section).not.toBe(rit.section)
    expect(plan.ops).toContainEqual({
      op: 'set_section_mix',
      section: rest.section,
      cutTails: true,
    })
    const stop = plan.anchors.at(-1)!
    expect(stop).toMatchObject({ role: 'stop', beat: 1, errorMs: 0 })
    expect(plan.bars[stop.bar - 1]!.start).toBeCloseTo(11.9467, 7)
    // one closing bar of six eighths after the last anchor
    expect(plan.bars.at(-1)).toMatchObject({ timeSig: [6, 8], grouping: [3, 3], tempo: 100 })
  })

  it("conform plan written with its ops lands every anchor within 0.1 ms of the score's bar times", () => {
    const start = newScore()
    const plan = conformPlan(STAGE2_07, {
      taken: start.sections.map((s) => s.id),
      autoTracks: start.tracks.filter((t) => t.kind === 'auto').map((t) => t.id),
    })
    for (const a of plan.anchors) expect(Math.abs(a.errorMs)).toBeLessThanOrEqual(0.1)
    const doc = applied(start, plan.ops)
    expect(doc.form).toEqual([...new Set(plan.bars.map((b) => b.section))])
    const timeline = scoreTimeline(doc)
    expect(timeline.bars.length).toBe(plan.bars.length)
    timeline.bars.forEach((bar, i) => {
      const planned = plan.bars[i]!
      expect(bar.meter).toBe(`${planned.timeSig[0]}/8`)
      expect(Math.abs(bar.start - planned.start) * 1000).toBeLessThanOrEqual(0.001)
    })
    expect(Math.abs(timeline.end - plan.end) * 1000).toBeLessThanOrEqual(0.001)
    for (const a of plan.anchors.filter((a) => a.group !== undefined || a.beat === 1)) {
      const bar = timeline.bars[a.bar - 1]!
      const planned = plan.bars[a.bar - 1]!
      const eighth = (planned.end - planned.start) / planned.timeSig[0]
      const t = bar.start + (a.beat - 1) * eighth
      expect(Math.abs(t - STAGE2_07[a.index]!.t) * 1000).toBeLessThanOrEqual(0.1)
    }
    // the gap section cuts the tails
    const gap = doc.sections.find((s) => s.id === plan.bars.find((b) => b.rest)!.section)!
    expect(gap.cutTails).toBe(true)
    // the auto tracks rest there instead of going on with the chord
    expect(Object.values(gap.patterns ?? {})).toEqual(
      start.tracks.filter((t) => t.kind === 'auto').map(() => null),
    )
  })

  it('conform takes a given pulse or tempo and groups long spans into bars of at most 8 eighths', () => {
    const anchors: ConformAnchor[] = [
      { t: 0, role: 'hit' },
      { t: 6, role: 'hit' },
    ]
    const byTempo = conformPlan(anchors, { tempo: 120 })
    expect(byTempo.pulse).toBe(0.25)
    const byPulse = conformPlan(anchors, { pulse: 0.25 })
    expect(byPulse.bars).toEqual(byTempo.bars)
    // 24 eighths in three bars of 8 (2+3+3), then the closing bar
    expect(byTempo.bars.map((b) => b.timeSig[0])).toEqual([8, 8, 8, 6])
    expect(byTempo.bars[0]!.grouping).toEqual([2, 3, 3])
    for (const b of byTempo.bars) expect(b.timeSig[0]).toBeLessThanOrEqual(8)
    // an uneven span is balanced: 10 eighths as 5 + 5
    expect(
      conformPlan(
        [
          { t: 0, role: 'hit' },
          { t: 2.5, role: 'hit' },
        ],
        { tempo: 120 },
      ).bars.map((b) => b.timeSig[0]),
    ).toEqual([5, 5, 6])
  })

  it('conform refuses anchors that do not increase, unknown roles and a silence longer than its span', () => {
    const refuse = (anchors: unknown[], options = {}) => {
      try {
        conformPlan(anchors as ConformAnchor[], options)
      } catch (err) {
        expect(err).toBeInstanceOf(ConformError)
        return err as ConformError
      }
      throw new Error('accepted')
    }
    expect(
      refuse([
        { t: 1, role: 'hit' },
        { t: 1, role: 'hit' },
      ]).index,
    ).toBe(1)
    expect(refuse([{ t: 1, role: 'boom' }]).index).toBe(0)
    expect(refuse([{ t: -1, role: 'hit' }]).index).toBe(0)
    expect(
      refuse([
        { t: 1, role: 'hit' },
        { t: 2, role: 'stop', silenceBefore: 1.5 },
      ]).index,
    ).toBe(1)
    expect(refuse([]).message).toMatch(/at least one anchor/)
    expect(refuse([{ t: 1, role: 'hit' }], { tempo: 400 }).message).toMatch(/20-300/)
  })

  it("scoreTimeline gives each played bar's start second, tempo and meter in form order", () => {
    const doc = applied(newScore(), [
      { op: 'set_bar', section: 'a', bar: 2, tempo: 120, timeSig: [3, 4] },
      { op: 'set_form', form: ['a', 'a'] },
    ])
    const { bars, end } = scoreTimeline(doc)
    expect(bars.length).toBe(8)
    expect(bars[0]).toMatchObject({
      bar: 1,
      section: 'a',
      sectionBar: 1,
      start: 0,
      tempo: 100,
      meter: '4/4',
    })
    expect(bars[1]).toMatchObject({ sectionBar: 2, start: 2.4, tempo: 120, meter: '3/4' })
    expect(bars[2]!.start).toBeCloseTo(3.9, 9)
    // the second pass starts from the section's own tempo again
    expect(bars[4]).toMatchObject({ section: 'a', sectionBar: 1, tempo: 100 })
    expect(end).toBeCloseTo(2 * (2.4 + 1.5 + 1.5 + 1.5), 9)
  })
})
