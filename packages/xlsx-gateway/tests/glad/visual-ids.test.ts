// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { readVisualIds } from '../../src/glad/visual-ids'

const anchor = (id: number, creation = '') =>
  `<xdr:twoCellAnchor><xdr:sp><xdr:nvSpPr><xdr:cNvPr id="${id}" name="S">${creation}</xdr:cNvPr></xdr:nvSpPr></xdr:sp></xdr:twoCellAnchor>`

it('visual ids never name two objects, and an object without an anchor keeps the reader’s', async () => {
  const creation = '<a16:creationId id="{00000000-0008-0000-0000-0000AB000000}"/>'
  const drawing = anchor(7) + anchor(7) + anchor(8, creation)
  const visuals = [0, 1, 2, 3].map((drawingIndex) => ({
    id: `visual-${drawingIndex + 1}`,
    drawingPath: 'xl/drawings/drawing2.xml',
    drawingIndex,
  }))
  const media = await readVisualIds(visuals, async () => [
    { bytes: new TextEncoder().encode(`<xdr:wsDr>${drawing}</xdr:wsDr>`) },
  ])
  expect(visuals.map((v) => v.id)).toEqual(['v2-7', 'visual-2', 'v2-8-0000AB000000', 'visual-4'])
  expect(media.get('v2-7')).toBe('visual-1')
})
