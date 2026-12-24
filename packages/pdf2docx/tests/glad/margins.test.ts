// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { leaveBehindFloatsOutOfMargins } from '../../src/glad/margins'
import type { ImageBlock, IrPage } from '../../src/ir'
import { analyzeExtractedPages } from '../../src/glad/convert-pages'
import { pagesToSaveBlocks } from '../../src/rebuild'
import { mkText } from '../helpers/chars'

it('leaves the horizontal margins to the text when behind floats do not measure', () => {
  const pages = (picture = true): IrPage[] => {
    const { irPages } = analyzeExtractedPages([
      {
        index: 0,
        widthPt: 612,
        heightPt: 792,
        rotation: 0,
        chars: mkText('The harbour master writes about lanterns and tides.', 72, { y: 690 }).chars,
        images: [],
        paths: [],
        degraded: false,
        scanned: false,
        hasStructTree: false,
        vectorRegions: [],
        badUnicodeRatio: 0,
      },
    ])
    const bleed: ImageBlock = {
      kind: 'image',
      box: { x0: 0, y0: 400, x1: 612, y1: 460 },
      data: new Uint8Array(),
      mime: 'image/png',
      pixelWidth: 4,
      pixelHeight: 4,
      float: { wrap: 'behind', xOffsetPt: 0 },
    }
    if (picture) irPages[0]!.blocks.push(bleed)
    return irPages
  }
  const left = (from: IrPage[]) => pagesToSaveBlocks(from).section.marginLeft
  expect(left(pages())).toBeLessThan(left(pages(false)))
  const kept = pages()
  leaveBehindFloatsOutOfMargins(kept)
  expect(left(kept)).toBe(left(pages(false)))
})
