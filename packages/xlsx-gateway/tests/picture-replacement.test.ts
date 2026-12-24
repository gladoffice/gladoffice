// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { csvToXlsxBuffer } from '../src/gateway/csv-import'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '../src/gateway/xlsx-gateway'
import { workbookVisualEditSchema } from '../src/shared/edit-schemas'

it('a cut-out replaces only its picture source and preserves the drawing on save', async () => {
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  const cutout = await readFile(
    new URL('../../templates/src/fixtures/library/cutout.png', import.meta.url),
  )
  const input = await csvToXlsxBuffer('Picture\n1')
  const source = await createBufferEntrySource(input)
  const plan = await planCellEditsToXlsx(source, [], [], [], undefined, [], [], [], [], [], null, [
    {
      sheetName: 'Sheet1',
      anchor: {
        fromRow: 1,
        fromColumn: 1,
        fromRowOffset: 0,
        fromColumnOffset: 0,
        toRow: 4,
        toColumn: 4,
        toRowOffset: 0,
        toColumnOffset: 0,
      },
      image: { mediaType: 'image/png', base64: png },
    },
  ])
  const original = (await assembleWithJsZip(input, plan)).buffer
  const entries = await createBufferEntrySource(original)
  const path = 'xl/drawings/drawing1.xml'
  const drawing = await entries.readText(path)
  // A second picture shares the first picture's relationship and keeps its original bytes.
  const originalAnchor = drawing.match(/<xdr:twoCellAnchor\b[\s\S]*?<\/xdr:twoCellAnchor>/)![0]
  const anchor = originalAnchor
    .replace('<a:stretch>', '<a:srcRect l="10000" r="20000"/><a:stretch>')
    .replace('<a:xfrm>', '<a:xfrm rot="5400000" flipH="1">')
  const second = originalAnchor.replace(/<xdr:cNvPr id="\d+"/, '<xdr:cNvPr id="99"')
  const withTwo = drawing
    .replace(originalAnchor, anchor)
    .replace('</xdr:wsDr>', second + '</xdr:wsDr>')
  const prepared = await assembleWithJsZip(original, {
    replaced: new Map([[path, withTwo]]),
    added: new Map(),
    addedBinary: new Map(),
    removedEntries: [],
    addedEntries: [],
    touchedEntries: [path],
  })
  const edit = workbookVisualEditSchema.parse({
    drawingPath: path,
    drawingIndex: 0,
    image: { mediaType: 'image/png', base64: cutout.toString('base64') },
  })
  const changed = await planCellEditsToXlsx(
    await createBufferEntrySource(prepared.buffer),
    [],
    [],
    [],
    undefined,
    [],
    [],
    [],
    [],
    [],
    null,
    [],
    [],
    [],
    [],
    [],
    [],
    [],
    [edit],
  )
  const saved = await assembleWithJsZip(prepared.buffer, changed)
  const reopened = await createBufferEntrySource(saved.buffer)
  const after = await reopened.readText(path)
  const anchors = [...after.matchAll(/<xdr:twoCellAnchor\b[\s\S]*?<\/xdr:twoCellAnchor>/g)]
  expect(anchors).toHaveLength(2)
  expect(anchors[1]![0]).toBe(second)
  expect(anchors[0]![0]).toContain('a:srcRect l="10000" r="20000"')
  expect(anchors[0]![0]).toContain('rot="5400000" flipH="1"')
  expect(anchors[0]![0].replace(/r:embed="[^"]+"/, 'r:embed="source"')).toBe(
    anchor.replace(/r:embed="[^"]+"/, 'r:embed="source"'),
  )
  expect(anchors[0]![0]).not.toBe(anchor)
  const rels = await reopened.readText('xl/drawings/_rels/drawing1.xml.rels')
  expect(rels).toContain('image1.png')
  expect(rels).toContain('image2.png')
  expect(changed.addedBinary.get('xl/media/image2.png')).toEqual(new Uint8Array(cutout))
  expect(saved.afterEntries.find((entry) => entry.path === 'xl/media/image1.png')?.sha256).toBe(
    saved.beforeEntries.find((entry) => entry.path === 'xl/media/image1.png')!.sha256,
  )
})
