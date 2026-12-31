// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { gladJsonEntries, readGlad, writeGlad } from '../export/glad-codec'
import { createDocument } from '../utils/factory'

const leaflet = () => {
  const doc = createDocument({ name: 'Leaflet', width: 1123, height: 794 })
  doc.kind = 'design'
  return doc
}

describe('a fold in a .glad file (docs/spec/leaflets.md, File)', () => {
  it('a file without a fold has no minor', () => {
    expect(JSON.parse(gladJsonEntries(leaflet()).get('document.json')!)).not.toHaveProperty('minor')
  })

  it('a fold is written as minor 1 and read back', async () => {
    const doc = leaflet()
    doc.pages[0]!.fold = { type: 'accordion', direction: 'horizontal', panels: [1, 1, 1, 1, 1] }
    expect(JSON.parse(gladJsonEntries(doc).get('document.json')!).minor).toBe(1)
    const back = await readGlad(await writeGlad(doc))
    expect(back.pages[0]!.fold).toEqual(doc.pages[0]!.fold)
  })

  it('a malformed fold is dropped', async () => {
    const doc = leaflet()
    doc.pages[0]!.fold = { type: 'roll', panels: [1, 1] }
    expect((await readGlad(await writeGlad(doc))).pages[0]).not.toHaveProperty('fold')
  })
})
