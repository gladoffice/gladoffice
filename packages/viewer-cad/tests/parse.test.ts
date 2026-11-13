// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// Reading DXF (docs/spec/viewers.md, CAD drawing › Reads, Limits).
import { describe, expect, it } from 'vitest'
import { CURVE, LINE, MOVE } from '../src/geometry'
import { readGroups } from '../src/groups'
import { mtextLines } from '../src/mtext'
import { CadError, LIMITS, forEachPoint, parseDxf, type Drawing } from '../src/parse'
import { ascii, binary, dxfGroups, entities, line, type Group } from './fixtures'

const points = (path: number[]) => {
  const out: [number, number][] = []
  forEachPoint(path, (x, y) => out.push([x, y]))
  return out
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9

describe('parse', () => {
  it("the extent holds a capital text's whole width", async () => {
    // "BOTTOM RIGHT" at 8 units drawn in Helvetica: about 84 units wide (found in a browser)
    const text = await parseDxf(
      entities([
        [0, 'TEXT'],
        [10, 0],
        [20, 10],
        [40, 8],
        [1, 'BOTTOM RIGHT'],
      ]),
    )
    expect(text.extent![2]).toBeGreaterThanOrEqual(84)
  })

  it("the extent holds a wide (CJK) text's whole width", async () => {
    // a Chinese, Japanese or Korean character is about one em wide: height / 0.718
    const text = await parseDxf(
      entities([
        [0, 'TEXT'],
        [10, 0],
        [20, 10],
        [40, 10],
        [1, '中文測試'],
      ]),
    )
    expect(text.extent![2]).toBeGreaterThanOrEqual((4 * 10) / 0.718)
  })

  it('group codes and values pair up in ASCII and binary files', async () => {
    const groups = dxfGroups({
      layers: [
        [
          [2, 'Walls'],
          [62, 1],
          [70, 0],
        ],
      ],
      entities: [
        line(0, 0, 10, 5, [[8, 'Walls']]),
        [
          [0, 'CIRCLE'],
          [8, 'Walls'],
          [10, 2],
          [20, 3],
          [40, 1.5],
        ],
      ],
    })
    const fromAscii = await readGroups(ascii(groups))
    const fromBinary = await readGroups(binary(groups))
    const expected = { codes: groups.map(([c]) => c), values: groups.map(([, v]) => v) }
    expect(fromAscii).toEqual(expected)
    expect(fromBinary).toEqual(expected)
    const a = await parseDxf(ascii(groups))
    const b = await parseDxf(binary(groups))
    expect(b.shapes).toEqual(a.shapes)
    expect(a.shapes).toHaveLength(2)
    expect(a.shapes[0]!.path).toEqual([MOVE, 0, 0, LINE, 10, 5])
    expect(a.version).toBe('AC1015')
    expect(a.release).toBe('2000')
  })

  it('layers carry colour and visibility', async () => {
    const drawing = await parseDxf(
      ascii(
        dxfGroups({
          layers: [
            [
              [2, 'Walls'],
              [62, 1],
              [70, 0],
            ],
            [
              [2, 'Notes'],
              [62, -3],
              [70, 0],
            ],
            [
              [2, 'Old'],
              [62, 5],
              [70, 1],
            ],
            [
              [2, 'Brand'],
              [62, 7],
              [420, 0x336699],
              [70, 0],
            ],
          ],
        }),
      ),
    )
    expect(drawing.layers.map(({ name, color, visible }) => [name, color, visible])).toEqual([
      ['Walls', 0xff0000, true],
      ['Notes', 0x00ff00, false],
      ['Old', 0x0000ff, false],
      ['Brand', 0x336699, true],
    ])
  })

  it('a polyline bulge becomes an arc', async () => {
    const drawing = await parseDxf(
      entities([
        [0, 'LWPOLYLINE'],
        [8, '0'],
        [90, 2],
        [70, 0],
        [10, 0],
        [20, 0],
        [42, 1],
        [10, 2],
        [20, 0],
      ]),
    )
    const path = drawing.shapes[0]!.path
    expect(path).toContain(CURVE)
    // a half circle about (1, 0), counterclockwise from (0, 0) to (2, 0): under the chord
    const ends = points(path).filter((_, i, all) => i === 0 || i === all.length - 1)
    expect(ends).toEqual([
      [0, 0],
      [2, expect.closeTo(0, 9)],
    ])
    const on = points(path).filter((_, i) => i % 3 === 0)
    for (const [x, y] of on) expect(Math.hypot(x - 1, y)).toBeCloseTo(1, 9)
    expect(on.some(([x, y]) => near(x, 1) && near(y, -1))).toBe(true)
  })

  it('nested inserts place their blocks with scale and rotation', async () => {
    const drawing = await parseDxf(
      ascii(
        dxfGroups({
          blocks: [
            { name: 'A', entities: [line(0, 0, 1, 0)] },
            {
              name: 'B',
              base: [0, 0],
              entities: [
                [
                  [0, 'INSERT'],
                  [8, '0'],
                  [2, 'A'],
                  [10, 1],
                  [20, 0],
                  [41, 2],
                  [42, 2],
                ],
              ],
            },
          ],
          entities: [
            [
              [0, 'INSERT'],
              [8, '0'],
              [2, 'B'],
              [10, 10],
              [20, 10],
              [50, 90],
            ],
            [
              [0, 'INSERT'],
              [8, '0'],
              [2, 'A'],
              [10, 0],
              [20, 0],
              [70, 2],
              [71, 2],
              [44, 5],
              [45, 7],
            ],
          ],
        }),
      ),
    )
    const [first, ...grid] = drawing.shapes.map((shape) =>
      points(shape.path).map(([x, y]) => [+x.toFixed(9), +y.toFixed(9)]),
    )
    expect(first).toEqual([
      [10, 11],
      [10, 13],
    ])
    expect(grid).toEqual([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [5, 0],
        [6, 0],
      ],
      [
        [0, 7],
        [1, 7],
      ],
      [
        [5, 7],
        [6, 7],
      ],
    ])
    expect(drawing.counts).toEqual({ INSERT: 3, LINE: 5 })
  })

  it('MTEXT codes are removed and line breaks kept', async () => {
    expect(mtextLines('{\\fArial|b1|i0;Hello} \\Pworld\\~2 \\S1^2;\\P\\H2x;50%%d \\{x\\}')).toEqual(
      ['Hello ', 'world 2 1/2', '50° {x}'],
    )
    const drawing = await parseDxf(
      entities([
        [0, 'MTEXT'],
        [8, '0'],
        [10, 0],
        [20, 0],
        [40, 2],
        [71, 1],
        [3, '\\C1;First line\\P'],
        [1, 'Second'],
      ]),
    )
    expect(drawing.labels[0]).toMatchObject({
      source: 'MTEXT',
      lines: ['First line', 'Second'],
      height: 2,
      // attached at its top left: the first baseline is one height below
      y: -2,
    })
  })

  it('text in a legacy code page is read', async () => {
    const head = new TextEncoder().encode(
      '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$DWGCODEPAGE\n3\nANSI_936\n0\nENDSEC\n' +
        '0\nSECTION\n2\nENTITIES\n0\nTEXT\n8\n0\n10\n0\n20\n0\n40\n1\n1\n',
    )
    // U+4E2D U+6587 (the word "Chinese") in GBK
    const text = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4])
    const tail = new TextEncoder().encode('\n0\nENDSEC\n0\nEOF\n')
    const bytes = new Uint8Array([...head, ...text, ...tail])
    const drawing = await parseDxf(bytes)
    expect(drawing.labels[0]!.lines).toEqual(['中文'])
  })

  it('unsupported entities are counted, not drawn', async () => {
    const drawing = await parseDxf(
      entities(
        line(0, 0, 1, 1),
        [
          [0, '3DSOLID'],
          [8, '0'],
        ],
        [
          [0, 'IMAGE'],
          [8, '0'],
        ],
        [
          [0, 'IMAGE'],
          [8, '0'],
        ],
        // paper space is not shown
        line(0, 0, 5, 5, [[67, 1]]),
      ),
    )
    expect(drawing.shapes).toHaveLength(1)
    expect(drawing.counts).toEqual({ LINE: 1 })
    expect(drawing.skipped).toEqual({ '3DSOLID': 1, IMAGE: 2 })
  })

  it('a drawing over the limit is refused', async () => {
    const tooMany: Group[] = [
      [0, 'INSERT'],
      [8, '0'],
      [2, 'A'],
      [10, 0],
      [20, 0],
      [70, 2000],
      [71, 2000],
      [44, 1],
      [45, 1],
    ]
    const refused = (promise: Promise<Drawing>) =>
      promise.then(
        () => null,
        (error: unknown) => (error instanceof CadError ? error.code : error),
      )
    expect(
      await refused(
        parseDxf(
          ascii(
            dxfGroups({
              blocks: [{ name: 'A', entities: [line(0, 0, 1, 0)] }],
              entities: [tooMany],
            }),
          ),
        ),
      ),
    ).toBe('too-large')
    expect(await refused(parseDxf(new Uint8Array(LIMITS.maxBytes + 1)))).toBe('too-large')
    expect(await refused(parseDxf(new TextEncoder().encode('not a drawing')))).toBe('unreadable')
  }, 60_000)
})
