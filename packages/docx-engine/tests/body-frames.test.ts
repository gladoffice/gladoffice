// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { mergePPrFormat } from '../src/generate'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const framed = (attrs: string, style = '') =>
  `<w:p><w:pPr>${style}<w:framePr ${attrs}/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`

async function formatOf(bodyXml: string, extraStylesXml?: string) {
  const doc = await parseDocx(await buildDocx({ bodyXml, extraStylesXml }))
  return doc.blocks[0].format
}

describe('w:framePr of body paragraphs (docs-word-fidelity.md, 18)', () => {
  it('a frame without a width keeps its place', async () => {
    const format = await formatOf(
      framed('w:hSpace="142" w:wrap="around" w:vAnchor="text" w:hAnchor="page" w:x="654" w:y="69"'),
    )
    expect(format?.frame?.wTwips).toBeUndefined()
    expect(format?.frame).toMatchObject({
      xTwips: 654,
      yTwips: 69,
      hAnchor: 'page',
      vAnchor: 'text',
      wrap: 'around',
      hSpaceTwips: 142,
    })
  })

  it('a missing anchor is the page for a number, the margin for an alignment', async () => {
    const numeric = await formatOf(framed('w:w="1985" w:wrap="around" w:x="3687" w:y="1022"'))
    expect(numeric?.frame).toMatchObject({ hAnchor: 'page', vAnchor: 'page' })
    const aligned = await formatOf(framed('w:w="2268" w:xAlign="center" w:yAlign="bottom"'))
    expect(aligned?.frame).toMatchObject({ hAnchor: 'margin', vAnchor: 'margin', wrap: 'around' })
  })

  it('a number wins over a vertical alignment, and nothing aligns to the text', async () => {
    const both = await formatOf(framed('w:w="1100" w:hAnchor="margin" w:yAlign="center" w:y="10"'))
    expect(both?.frame).toMatchObject({ vAnchor: 'margin', yTwips: 10 })
    expect(both?.frame?.yAlign).toBeUndefined()
    const text = await formatOf(framed('w:w="1100" w:vAnchor="text" w:yAlign="bottom"'))
    expect(text?.frame?.yAlign).toBeUndefined()
  })

  it('a place of 0 wins over an alignment too, and is at the text', async () => {
    const format = await formatOf(
      framed('w:w="2268" w:wrap="around" w:xAlign="center" w:yAlign="bottom" w:y="0" w:x="0"'),
    )
    expect(format?.frame).toMatchObject({ hAnchor: 'margin', vAnchor: 'text', xTwips: 0 })
    expect(format?.frame?.xAlign ?? format?.frame?.yAlign).toBeUndefined()
  })

  it('a frame without a width in text columns is as wide as one at most', async () => {
    const doc = await parseDocx(
      await buildDocx({
        bodyXml:
          framed('w:wrap="around" w:vAnchor="text" w:hAnchor="page" w:x="4014" w:y="1374"') +
          '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" ' +
          'w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/>' +
          '<w:cols w:num="3" w:space="708"/></w:sectPr>',
      }),
    )
    expect(doc.blocks[0].format?.frame?.maxTwips).toBe(2552)
  })

  it('a height alone makes a frame', async () => {
    const format = await formatOf(framed('w:h="1440" w:hRule="exact"'))
    expect(format?.frame).toMatchObject({ hTwips: 1440, hRule: 'exact', vAnchor: 'text' })
  })

  it("a changed paragraph keeps its own w:framePr, without its style's", async () => {
    const own = 'w:w="0" w:hSpace="0" w:wrap="around" w:x="1440" w:anchorLock="0"'
    const docx = await buildDocx({
      bodyXml: framed(own, '<w:pStyle w:val="Box"/>'),
      extraStylesXml:
        '<w:style w:type="paragraph" w:styleId="Box"><w:name w:val="Box"/><w:pPr>' +
        '<w:framePr w:w="3000" w:hSpace="180" w:anchorLock="1"/></w:pPr></w:style>',
    })
    const { blocks } = await parseDocx(docx)
    const format = { ...blocks[0].format, alignment: 'center' as const }
    expect(mergePPrFormat(`<w:pPr><w:framePr ${own}/></w:pPr>`, format)).toContain(
      `<w:framePr ${own}/>`,
    )
  })

  it('a frame that names no place is plain text', async () => {
    expect((await formatOf(framed('w:wrap="notBeside"')))?.frame).toBeUndefined()
  })

  it("a paragraph's frame fills in from its style", async () => {
    const format = await formatOf(
      framed('w:wrap="notBeside"', '<w:pStyle w:val="Address"/>'),
      '<w:style w:type="paragraph" w:styleId="Box"><w:name w:val="Box"/><w:pPr>' +
        '<w:framePr w:w="7915" w:wrap="around" w:vAnchor="page" w:hAnchor="page" w:x="2430" w:y="4685"/>' +
        '</w:pPr></w:style><w:style w:type="paragraph" w:styleId="Address"><w:name w:val="Address"/>' +
        '<w:basedOn w:val="Box"/></w:style>',
    )
    expect(format?.frame).toMatchObject({
      wTwips: 7915,
      xTwips: 2430,
      yTwips: 4685,
      wrap: 'notBeside',
    })
  })

  it('a frame past the middle of the column stands on the right', async () => {
    const at = (x: number) =>
      formatOf(framed(`w:w="1440" w:vAnchor="text" w:hAnchor="page" w:x="${x}" w:y="20"`))
    expect((await at(7494))?.frame?.right).toBe(true)
    expect((await at(1900))?.frame?.right).toBeUndefined()
  })

  it('a paragraph in a table cell has no frame', async () => {
    const doc = await parseDocx(
      await buildDocx({
        bodyXml: `<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>${framed(
          'w:w="2000" w:vAnchor="page" w:hAnchor="page" w:x="10" w:y="2266"',
        )}</w:tc></w:tr></w:tbl><w:p/>`,
      }),
    )
    expect(JSON.stringify(doc.blocks[0].table)).toContain('"x"')
    expect(JSON.stringify(doc.blocks[0].table)).not.toContain('"frame"')
  })
})
