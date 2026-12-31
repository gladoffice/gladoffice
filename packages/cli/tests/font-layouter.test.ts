// SPDX-License-Identifier: Apache-2.0
// The CLI's text measure for the design critic (docs/spec/agent-editors.md, Design critic).
import { describe, expect, it } from 'vitest'
import { estimateLayouter } from '@gladoffice/artboard/agent/critic'
import { WIDE_FIGURES } from '@gladoffice/artboard/keep/fit'
import { fontStack } from '@gladoffice/fonts/fallback'
import { cliLayouter } from '../src/formats/font-layouter'

const run = (text: string, family: string, size = 100, weight = 400) => [
  { text, font: `${weight} ${size}px ${fontStack(family)}`, letterSpacing: 0 },
]

describe('the CLI text measure', () => {
  it("the CLI measures text with the GladOffice fonts' own advances", async () => {
    const layouter = await cliLayouter()
    // Anton is condensed: about 0.45 em a capital, where the estimate takes 0.6 em
    const anton = layouter.layout(run('HELLO WIDE WORLD', 'Anton'), 1e6).width
    const estimated = estimateLayouter.layout(run('HELLO WIDE WORLD', 'Anton'), 1e6).width
    expect(anton).toBeLessThan(estimated * 0.85)
    expect(anton).toBeGreaterThan(estimated * 0.4)
    // bold Inter is wider than regular Inter
    const regular = layouter.layout(run('Quarterly results', 'Inter'), 1e6).width
    const bold = layouter.layout(run('Quarterly results', 'Inter', 100, 800), 1e6).width
    expect(bold).toBeGreaterThan(regular)
    // a family that is not a GladOffice font keeps the estimate
    expect(layouter.layout(run('HELLO', 'Nosuch Display Xyz'), 1e6).width).toBeCloseTo(
      estimateLayouter.layout(run('HELLO', 'Nosuch Display Xyz'), 1e6).width,
    )
    // a font width is the file's own axis: Archivo at 75 % draws about 0.79 of its normal width
    const archivo = (width: string) =>
      layouter.layout(
        [
          {
            text: 'Quarterly results',
            font: `400 ${width}100px ${fontStack('Archivo')}`,
            letterSpacing: 0,
          },
        ],
        1e6,
      ).width
    expect(archivo('condensed ') / archivo('')).toBeGreaterThan(0.76)
    expect(archivo('condensed ') / archivo('')).toBeLessThan(0.82)
    expect(archivo('expanded ') / archivo('')).toBeGreaterThan(1.2)
    // lines break at the measured widths
    expect(layouter.layout(run('HELLO WIDE WORLD', 'Anton'), anton - 1).lines).toHaveLength(2)
  })

  it('the estimate knows the figures of wide fonts', async () => {
    const layouter = await cliLayouter()
    for (const [family, em] of Object.entries(WIDE_FIGURES)) {
      const widths = [400, 700, 900].flatMap((weight) =>
        [...'0123456789'].map(
          (figure) => layouter.layout(run(figure, family, 100, weight), 1e6).width / 100,
        ),
      )
      expect(Math.abs(Math.max(...widths) - em), `${family}: ${widths}`).toBeLessThan(0.03)
    }
  })
})
