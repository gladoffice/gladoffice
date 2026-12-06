// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// docs/spec/sheets-agent.md, A file's own tables, shapes and visuals: editShape text and fill.
import { describe, expect, it } from 'vitest'
import type { MutablePackage } from '../src/gateway/xlsx-drawing-add'
import { applyVisualEdits } from '../src/gateway/xlsx-drawing-edit'

const DRAWING = 'xl/drawings/drawing1.xml'
const DML = 'http://schemas.openxmlformats.org/drawingml/2006/main'

function edited(drawing: string, edit: { text?: string; fillColor?: string }): Promise<string> {
  const entries = new Map([[DRAWING, drawing]])
  const pkg: MutablePackage = {
    paths: () => Promise.resolve([...entries.keys()]),
    has: (path) => Promise.resolve(entries.has(path)),
    readText: (path) => Promise.resolve(entries.get(path) ?? ''),
    write: (path, content) => void entries.set(path, content),
    add: (path, content) => void entries.set(path, content),
    addBinary: () => undefined,
    remove: (path) => void entries.delete(path),
  }
  return applyVisualEdits(
    pkg,
    [{ drawingPath: DRAWING, drawingIndex: 0, ...edit }],
    new Set(),
  ).then(() => entries.get(DRAWING)!)
}

const shape = (root: string, spPr: string, body = '') =>
  `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"${root}>` +
  '<xdr:twoCellAnchor><xdr:from/><xdr:to/><xdr:sp><xdr:nvSpPr/>' +
  `<xdr:spPr>${spPr}</xdr:spPr>${body}</xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`

describe('shape edits', () => {
  it("writes fill and text with the drawing's own DrawingML prefix", async () => {
    const xml = await edited(
      shape(
        ` xmlns:d="${DML}"`,
        '<d:prstGeom prst="rect"/>',
        '<xdr:txBody><d:bodyPr/><d:p><d:pPr algn="ctr"/><d:r><d:rPr b="1"/><d:t>Old</d:t></d:r></d:p></xdr:txBody>',
      ),
      { fillColor: '#ff0000', text: 'New' },
    )
    expect(xml).toContain(
      '<d:prstGeom prst="rect"/><d:solidFill><d:srgbClr val="FF0000"/></d:solidFill>',
    )
    expect(xml).toContain(
      '<xdr:txBody><d:bodyPr/><d:p><d:pPr algn="ctr"/><d:r><d:rPr b="1"/><d:t>New</d:t></d:r></d:p></xdr:txBody>',
    )
    expect(xml).not.toContain('<a:')
  })

  it('declares the DrawingML namespace where the drawing binds none', async () => {
    const xml = await edited(shape('', ''), { fillColor: '#00ff00', text: 'Hi' })
    expect(xml).toContain(`<a:solidFill xmlns:a="${DML}"><a:srgbClr val="00FF00"/></a:solidFill>`)
    expect(xml).toContain(`<xdr:txBody xmlns:a="${DML}"><a:bodyPr`)
  })
})
