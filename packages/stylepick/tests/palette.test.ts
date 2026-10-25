// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import color from '../data/color.json'
import palettes from '../data/palettes.json'
import { contrast, hexToOklch, maxChroma, oklchToHex } from '../src/core/color'
import { derivePalette, type ColorChoice, type Palette } from '../src/core/palette'

function assertReadable(p: Palette, label: string) {
  for (const mode of ['light', 'dark'] as const) {
    const r = p[mode]
    const fail = (pair: string, ratio: number, min: number) => {
      if (ratio < min) throw new Error(`${label} ${mode}: ${pair} ${ratio.toFixed(2)} < ${min}`)
    }
    fail('ink/ground', contrast(r.ink, r.ground), 4.5)
    fail('ink/panel', contrast(r.ink, r.panel), 4.5)
    fail('ink2/ground', contrast(r.ink2, r.ground), 4.5)
    fail('accent/ground', contrast(r.accent, r.ground), 3)
    fail('accent2/ground', contrast(r.accent2, r.ground), 3)
    for (const s of Object.values(p.semantic)) fail('semantic', contrast(s[mode], r.ground), 4.5)
    const groundL = hexToOklch(r.ground)[0]
    if (mode === 'dark' && (groundL < 0.14 || groundL > 0.45))
      throw new Error(`${label}: dark ground L ${groundL}`)
    if (r.ground === '#000000') throw new Error(`${label}: pure black ground`)
  }
}

describe('colour maths', () => {
  test('OKLCH round trip and gamut clamp only reduce chroma', () => {
    for (const hex of ['#C83232', '#2148B8', '#F4F1EA', '#5EB783']) {
      expect(oklchToHex(hexToOklch(hex))).toBe(hex)
    }
    const [l, c, h] = hexToOklch(oklchToHex([0.7, 0.4, 140]))
    expect(l).toBeCloseTo(0.7, 2)
    expect(h).toBeCloseTo(140, 0)
    expect(c).toBeLessThanOrEqual(maxChroma(0.7, 140) + 1e-3)
  })
})

describe('every colour choice gives readable roles in light and dark', () => {
  test('full schemes × tones × hues × neutrals', () => {
    let n = 0
    for (const s of color.schemes.filter((x) => x.kind === 'full')) {
      for (const tone of color.tones) {
        for (const hue of color.hues) {
          for (const neutral of color.neutrals) {
            const choice: ColorChoice = {
              scheme: s.id,
              kind: 'full',
              tone: tone as never,
              hue: hue.h,
              neutral: neutral as never,
            }
            assertReadable(derivePalette(choice), `${s.id}/${tone.id}/${hue.id}/${neutral.id}`)
            n++
          }
        }
      }
    }
    expect(n).toBe(9 * 8 * 12 * 4)
  })

  test('limited schemes × papers × inks', () => {
    for (const paper of color.substrates) {
      assertReadable(
        derivePalette({ scheme: 'bw', kind: 'limited', substrate: paper.hex }),
        `bw/${paper.id}`,
      )
      for (const ink of color.inks) {
        assertReadable(
          derivePalette({
            scheme: 'mono-ink',
            kind: 'limited',
            substrate: paper.hex,
            inks: [ink.hex],
            lightInkIndex: ink.lightInk ? 0 : null,
          }),
          `mono/${paper.id}/${ink.id}`,
        )
      }
      for (const pair of color.inkPairs) {
        assertReadable(
          derivePalette({
            scheme: 'duo-ink',
            kind: 'limited',
            substrate: paper.hex,
            inks: pair.inks,
            lightInkIndex: pair.lightInkIndex ?? null,
          }),
          `duo/${paper.id}/${pair.id}`,
        )
      }
      for (const trio of color.inkTrios) {
        const p = derivePalette({
          scheme: 'tri-ink',
          kind: 'limited',
          substrate: paper.hex,
          inks: trio.inks,
        })
        assertReadable(p, `tri/${paper.id}/${trio.id}`)
        expect(p.extraInks.length).toBe(trio.inks.length - 2)
      }
    }
  })

  test('all curated palettes and some style swatches', () => {
    for (const pal of palettes.palettes) {
      assertReadable(
        derivePalette({ scheme: 'curated', kind: 'source', palette: pal.colors }),
        `curated/${pal.id}`,
      )
    }
    for (const swatch of [
      ['#F4F1EA', '#2B2B2B', '#8C8C8C', '#C8C3B8'],
      ['#1B1F2A', '#6C7A89', '#C2B280', '#8E3B46'],
      ['#FF4FA8', '#FFE14D', '#3657A8', '#111111'],
    ]) {
      assertReadable(
        derivePalette({ scheme: 'from-style', kind: 'source', swatch }),
        `swatch/${swatch.join()}`,
      )
    }
  })

  test('chart colours and CVD check', () => {
    const p = derivePalette({
      scheme: 'triadic',
      kind: 'full',
      tone: color.tones[2] as never,
      hue: 25,
      neutral: null,
    })
    expect(p.chart.categorical).toHaveLength(6)
    expect(p.chart.sequential).toHaveLength(7)
    expect(p.chart.diverging).toHaveLength(7)
    expect(p.cvd.map((c) => c.deficiency)).toEqual(['protan', 'deutan', 'tritan'])
    const safe = derivePalette({
      scheme: 'triadic',
      kind: 'full',
      tone: color.tones[2] as never,
      hue: 25,
      neutral: null,
      colorblindSafe: true,
    })
    const Ls = safe.chart.categorical.map((h) => hexToOklch(h)[0])
    expect(Math.max(...Ls) - Math.min(...Ls)).toBeGreaterThan(0.4)
  })
})
