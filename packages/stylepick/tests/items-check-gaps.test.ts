// SPDX-License-Identifier: Apache-2.0
// Fields the step-2 review found unchecked (reviews/claude/stylepick-step2-final-review.md, M6),
// and the line-dot sticker (M4).
import { describe, expect, it } from 'vitest'
import { GEOMETRIC_SETS } from '../src/items/ornaments'
import { checkFonts } from '../tools/items/check-fonts'
import { checkCharts, checkLines, checkMotion, checkOrnaments } from '../tools/lib/item-checks'
import { readJson } from '../tools/lib/data'

const errors = (check: (v: unknown, err: (m: string) => void) => void, v: unknown) => {
  const out: string[] = []
  check(v, (m) => out.push(m))
  return out.join('\n')
}
const lines = {
  strokeStyle: 'solid',
  width: { divider: 1, border: 1, ornamentLine: 1, connector: 1 },
  caps: 'round',
  role: 'line',
}
const motionNone =
  readJson<{ id: string; values: Record<string, unknown> }[]>('data/items/motion.json')[0]!.values
const chart = {
  seriesRoles: ['primary'],
  lineWidth: 2,
  barRadius: 0,
  gridlines: true,
  gridRole: 'line',
  fontRole: 'muted',
  fontSize: 20,
  dataLabels: false,
  marker: 'none',
}

describe('item checks cover every field', () => {
  it('lines: dash style, caps and compound', () => {
    expect(errors(checkLines, lines)).toBe('')
    expect(errors(checkLines, { ...lines, strokeStyle: 'wavy' })).toMatch(/strokeStyle/)
    expect(errors(checkLines, { ...lines, caps: 'pointy' })).toMatch(/caps/)
    expect(errors(checkLines, { ...lines, strokeCompound: 'dash' })).toMatch(/strokeCompound/)
  })

  it('motion: durations and stagger are not negative', () => {
    expect(errors(checkMotion, motionNone)).toBe('')
    const d = motionNone.duration as Record<string, number>
    expect(errors(checkMotion, { ...motionNone, duration: { ...d, text: -1 } })).toMatch(/duration/)
    expect(errors(checkMotion, { ...motionNone, stagger: -5 })).toMatch(/stagger/)
  })

  it('fonts: every script', () => {
    const f =
      readJson<{ values: { scripts: Record<string, unknown> } }[]>('data/items/fonts.json')[0]!
        .values
    const { greek: _greek, ...partial } = f.scripts
    expect(errors(checkFonts, { ...f, scripts: partial })).toMatch(/greek/)
  })

  it('ornaments: aspect is a positive number', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 1"><path d="M0 0H10" stroke="var(--role-primary)"/></svg>'
    expect(errors(checkOrnaments, { pieces: { divider: { svg, aspect: 10 } } })).toBe('')
    expect(errors(checkOrnaments, { pieces: { divider: { svg, aspect: 0 } } })).toMatch(/aspect/)
    expect(errors(checkOrnaments, { pieces: { divider: { svg, aspect: Infinity } } })).toMatch(
      /aspect/,
    )
  })

  it('charts: gridlines and data labels are switches', () => {
    expect(errors(checkCharts, chart)).toBe('')
    expect(errors(checkCharts, { ...chart, gridlines: 'yes' })).toMatch(/gridlines/)
    expect(errors(checkCharts, { ...chart, dataLabels: 1 })).toMatch(/dataLabels/)
  })
})

describe('the line-dot sticker', () => {
  it('spaces its six dots evenly round the centre', () => {
    const svg = (
      GEOMETRIC_SETS.find((s) => s.id === 'line-dot')!.values.pieces.sticker as { svg: string }
    ).svg
    const dots = [...svg.matchAll(/cx="([\d.]+)" cy="([\d.]+)" r="1.6"/g)].map(([, x, y]) =>
      Math.atan2(Number(y) - 15, Number(x) - 15),
    )
    expect(dots).toHaveLength(6)
    const sorted = dots.map((a) => (a + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b)
    for (let i = 1; i < 6; i++) expect(sorted[i]! - sorted[i - 1]!).toBeCloseTo(Math.PI / 3, 3)
  })
})

describe('texture scale', () => {
  it('stays 1 until tiles scale their spacing with it (step-2 review M1)', async () => {
    const { checkTexture } = await import('../tools/lib/item-checks')
    const t = { kind: 'grain-fine', scale: 1, strength: 0.1, role: 'text' }
    expect(errors(checkTexture, t)).toBe('')
    expect(errors(checkTexture, { ...t, scale: 2 })).toMatch(/scale/)
  })
})
