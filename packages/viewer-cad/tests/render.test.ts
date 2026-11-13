// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// Drawing DXF as SVG (docs/spec/viewers.md, CAD drawing › Colours, Save As).
import { describe, expect, it } from 'vitest'
import { aci } from '../src/colors'
import { forEachPoint, parseDxf } from '../src/parse'
import { drawingToSvg, paddedExtent } from '../src/svg'
import { ascii, dxfGroups, entities, line } from './fixtures'

/** the stroke or fill of each path, in order */
const paints = (svg: string) =>
  [...svg.matchAll(/<path (?:fill|fill="none") ?[^>]*?stroke="(#[0-9a-f]{6})"/g)].map((m) => m[1])

describe('render', () => {
  it("entities become SVG in the drawing's extent with Y up", async () => {
    const drawing = await parseDxf(entities(line(0, 0, 10, 5)))
    expect(drawing.extent).toEqual([0, 0, 10, 5])
    const [x, y, width, height] = paddedExtent(drawing)
    expect([x, y, width, height]).toEqual([-0.2, -0.2, 10.4, 5.4])
    const svg = drawingToSvg(drawing, { ground: 'dark' })
    // the view box runs from the top (−maxY) down, so Y up in the drawing is up on screen
    expect(svg).toContain('viewBox="-0.2 -5.2 10.4 5.4"')
    expect(svg).toContain('d="M0 0L10 -5"')
    expect(svg).toContain('vector-effect="non-scaling-stroke"')
    expect(svg).toContain('fill="#212830"')
  })

  it('fitted text is squeezed or stretched to its length', async () => {
    const drawing = await parseDxf(
      entities([
        [0, 'TEXT'],
        [8, '0'],
        [10, 0],
        [20, 0],
        [11, 30],
        [21, 0],
        [40, 1],
        [72, 5],
        [1, 'Fit'],
      ]),
    )
    const svg = drawingToSvg(drawing, { ground: 'dark' })
    expect(svg).toContain('textLength="30" lengthAdjust="spacingAndGlyphs"')
    expect(svg).not.toContain('text-anchor')
  })

  it('colour comes from the entity, its layer or its block', async () => {
    const drawing = await parseDxf(
      ascii(
        dxfGroups({
          layers: [
            [
              [2, 'Red'],
              [62, 1],
              [70, 0],
            ],
          ],
          blocks: [{ name: 'B', entities: [line(0, 0, 1, 0, [[62, 0]])] }],
          entities: [
            line(0, 0, 1, 1, [[8, 'Red']]),
            line(0, 0, 1, 2, [
              [8, 'Red'],
              [62, 3],
            ]),
            [
              [0, 'INSERT'],
              [8, '0'],
              [62, 5],
              [2, 'B'],
              [10, 0],
              [20, 0],
            ],
            line(0, 0, 1, 3, [[420, 0x123456]]),
          ],
        }),
      ),
    )
    expect(drawing.shapes.map((shape) => shape.color)).toEqual([
      0xff0000, 0x00ff00, 0x0000ff, 0x123456,
    ])
    expect(aci(30)).toBe(0xff7f00)
    expect(aci(11)).toBe(0xff7f7f)
    expect(aci(13)).toBe(0xa55252)
  })

  it('colour 7 contrasts with the ground', async () => {
    const drawing = await parseDxf(
      entities(line(0, 0, 1, 1, [[62, 7]]), line(0, 0, 2, 2, [[62, 250]])),
    )
    expect(paints(drawingToSvg(drawing, { ground: 'dark' }))).toEqual(['#ffffff'])
    // the dark gray is too close to the dark ground: it joins the white path
    expect(drawingToSvg(drawing, { ground: 'dark' })).toContain('d="M0 0L1 -1M0 0L2 -2"')
    expect(paints(drawingToSvg(drawing, { ground: 'light' })).sort()).toEqual([
      '#000000',
      '#333333',
    ])
  })

  it('a hidden layer draws nothing', async () => {
    const drawing = await parseDxf(
      ascii(
        dxfGroups({
          layers: [
            [
              [2, 'Shown'],
              [62, 1],
              [70, 0],
            ],
            [
              [2, 'Off'],
              [62, -2],
              [70, 0],
            ],
          ],
          entities: [
            line(0, 0, 1, 1, [[8, 'Shown']]),
            line(0, 0, 7, 7, [[8, 'Off']]),
            [
              [0, 'TEXT'],
              [8, 'Off'],
              [10, 0],
              [20, 0],
              [40, 1],
              [1, 'secret'],
            ],
          ],
        }),
      ),
    )
    const svg = drawingToSvg(drawing, { ground: 'light' })
    expect(svg).toContain('data-name="Shown"')
    expect(svg).not.toContain('data-name="Off"')
    expect(svg).not.toContain('secret')
    const all = drawingToSvg(drawing, { ground: 'light', visible: [true, true] })
    expect(all).toContain('L7 -7')
    expect(all).toContain('>secret</tspan>')
  })

  it('an arc with a mirrored extrusion turns the other way', async () => {
    const arc = (z: number) =>
      parseDxf(
        entities([
          [0, 'ARC'],
          [8, '0'],
          [10, 0],
          [20, 0],
          [40, 1],
          [50, 0],
          [51, 90],
          [230, z],
        ]),
      )
    const path = (await arc(1)).shapes[0]!.path
    const mirrored = (await arc(-1)).shapes[0]!.path
    // from (1, 0) up to (0, 1) counterclockwise; mirrored: from (−1, 0) up to (0, 1) clockwise
    expect(path.slice(1, 3)).toEqual([1, 0])
    expect(mirrored.slice(1, 3)).toEqual([-1, 0])
    expect(mirrored.slice(-2).map((n) => +n.toFixed(9) || 0)).toEqual([0, 1])
    // every point mirrored in X
    const points = (p: number[]) => {
      const out: number[] = []
      forEachPoint(p, (x, y) => out.push(+x.toFixed(9) || 0, +y.toFixed(9) || 0))
      return out
    }
    expect(points(mirrored)).toEqual(points(path).map((n, i) => (i % 2 ? n : -n || 0)))
  })
})
