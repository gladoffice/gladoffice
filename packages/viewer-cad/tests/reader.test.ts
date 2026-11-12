// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// The CAD viewer's reader for the agent (docs/spec/viewers.md, CAD drawing › AI).
import { expect, test } from 'vitest'
import { parseDxf } from '../src/parse'
import { cadReader } from '../src/reader'
import { ascii, dxfGroups, line } from './fixtures'

test('the reader describes the file and reads each part', async () => {
  const drawing = await parseDxf(
    ascii(
      dxfGroups({
        header: [
          [9, '$INSUNITS'],
          [70, 4],
        ],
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
            [0, 'TEXT'],
            [8, 'Walls'],
            [10, 1],
            [20, 2],
            [40, 1],
            [1, 'Kitchen'],
          ],
          [
            [0, 'MTEXT'],
            [8, '0'],
            [10, 3],
            [20, 4],
            [40, 1],
            [1, 'Two\\Plines'],
          ],
          [
            [0, 'IMAGE'],
            [8, '0'],
          ],
        ],
      }),
    ),
  )
  const reader = cadReader(drawing, 'plan.dxf')
  const info = await reader.info()
  expect(info).toMatchObject({
    format: 'DXF',
    version: 'AC1015',
    release: '2000',
    units: 'millimeters',
    entities: { LINE: 1, TEXT: 1, MTEXT: 1 },
    skipped: { IMAGE: 1 },
    layers: 2,
    texts: 2,
    parts: ['info', 'layers', 'texts'],
  })
  expect((await reader.read({ part: 'layers', limit: 20_000 })).data).toEqual([
    { name: 'Walls', color: '#ff0000', visible: true, entities: 2 },
    { name: '0', color: '#ffffff', visible: true, entities: 1 },
  ])
  expect((await reader.read({ part: 'texts', limit: 20_000 })).data).toEqual([
    { text: 'Kitchen', type: 'TEXT', layer: 'Walls', x: 1, y: 2 },
    { text: 'Two\nlines', type: 'MTEXT', layer: '0', x: 3, y: 3 },
  ])
  await expect(reader.read({ part: 'blocks', limit: 20_000 })).rejects.toThrow(
    /info, layers, texts/,
  )
})
