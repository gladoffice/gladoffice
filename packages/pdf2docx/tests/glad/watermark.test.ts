// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { detectVectorRegions } from '../../src/analyze'
import type { RawPath, RawSubpath } from '../../src/ir'
import { mkText } from '../helpers/chars'

const PAGE = { x0: 0, y0: 0, x1: 612, y1: 792 }

const curveSub = (x0: number, y0: number, x1: number, y1: number): RawSubpath => ({
  points: [
    { x: x0, y: y0 },
    { x: (x0 + x1) / 2, y: y1 },
    { x: x1, y: y1 },
  ],
  closed: false,
  hasCurves: true,
})

const strokedPath = (subpaths: RawSubpath[]): RawPath => ({
  subpaths,
  filled: false,
  stroked: true,
  fillColor: '000000',
  strokeColor: '000000',
  strokeWidth: 1,
})

/** a scatter of bezier arcs inside [x0,x1]×[y0,y1] */
function artCluster(x0: number, y0: number, x1: number, y1: number, n = 10): RawPath[] {
  const paths: RawPath[] = []
  for (let i = 0; i < n; i++) {
    const t = i / n
    paths.push(
      strokedPath([
        curveSub(x0 + t * (x1 - x0) * 0.5, y0 + t * (y1 - y0) * 0.5, x1 - t * 10, y1 - t * 5),
      ]),
    )
  }
  return paths
}

describe('detectVectorRegions: a watermark', () => {
  it('leaves a large outlined watermark over the text alone: its edge cuts text lines', () => {
    // a few big glyph outlines spread over the page (a diagonal "DRAFT" stamp)
    const stamp = artCluster(150, 200, 480, 620, 8)
    const chars = []
    for (let row = 0; row < 4; row++) {
      // lines start left of the stamp and run into it
      chars.push(
        ...mkText('Opening paragraph with bold and italic text', 72, {
          y: 600 - row * 120,
          fontSize: 11,
        }).chars,
      )
    }
    expect(detectVectorRegions(stamp, chars, PAGE)).toEqual([])
  })
})
