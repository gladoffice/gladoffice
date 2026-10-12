// SPDX-License-Identifier: Apache-2.0
// A colour attribute of an opened document is six hex digits (a leading '#'
// tolerated) or, where OOXML allows it, 'auto'; any other value counts as absent, so
// no renderer that builds CSS or SVG from the model sees markup or foreign CSS
// (docs/spec/docs-document-runtime.md).
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'
import { buildHostileColourDocx, HOSTILE_MARKER, pathsContaining } from './helpers/hostile-colours'

/** fields that keep the source XML verbatim for saving; never rendered as style */
const RAW_XML_KEYS = /\.(originalXml|rawPPr|rawRPr|rawTcPr|xml)$/

describe('colour attributes', () => {
  it('Docs engine reads colour attributes only as six hex digits or auto', async () => {
    const doc = await parseDocx(await buildHostileColourDocx())
    const model = { ...(doc as unknown as Record<string, unknown>) }
    delete model.internal
    const leaks = pathsContaining(model, HOSTILE_MARKER).filter((p) => !RAW_XML_KEYS.test(p))
    expect(leaks).toEqual([])

    // the document's shapes, runs and cells are still there, only uncoloured
    const para = doc.blocks[0]!
    expect(para.runs?.[0]?.text).toBe('run')
    expect(para.runs?.[0]?.color).toBeUndefined()
    expect(para.format?.shadingFill).toBeUndefined()
    expect(para.pPrChangeInfo?.old).toBeDefined()
    const diagram = doc.blocks.find((b) => b.diagramDisplay)?.diagramDisplay
    expect(diagram?.shapes).toHaveLength(2)
    for (const shape of diagram!.shapes) {
      for (const hex of [shape.fillHex, shape.lnHex, shape.textColorHex]) {
        if (hex !== undefined) expect(hex).toMatch(/^[0-9A-Fa-f]{6}$/)
      }
    }
    const line = doc.blocks.flatMap((b) => b.textboxes ?? []).find((b) => b.readOnly)
    expect(line?.borderColor).toBe('000000')
  })

  it('keeps hex colours, a leading # and auto where OOXML allows it', async () => {
    const body =
      '<w:p><w:pPr><w:shd w:val="clear" w:fill="#00aa00"/></w:pPr>' +
      '<w:r><w:rPr><w:color w:val="#AB12CD"/><w:shd w:val="clear" w:fill="102030"/>' +
      '<w:bdr w:val="single" w:sz="4" w:color="FF0000"/></w:rPr><w:t>x</w:t></w:r></w:p>' +
      '<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="auto"/>' +
      '<w:bottom w:val="single" w:sz="4" w:color="0000FF"/></w:tblBorders></w:tblPr>' +
      '<w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:fill="C0C0C0"/></w:tcPr>' +
      '<w:p><w:r><w:t>c</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    const doc = await parseDocx(await buildDocx({ bodyXml: body }))
    const run = doc.blocks[0]!.runs![0]!
    expect(doc.blocks[0]!.format?.shadingFill).toBe('00aa00')
    expect(run.color).toBe('AB12CD')
    expect(run.shading).toBe('102030')
    expect(run.bdr?.color).toBe('FF0000')
    const table = doc.blocks[1]!.table!
    expect(table.borders?.top?.color).toBe('auto')
    expect(table.borders?.bottom?.color).toBe('0000FF')
    expect(table.rows[0]![0]!.fill).toBe('C0C0C0')
  })
})
