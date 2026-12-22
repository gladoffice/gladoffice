// SPDX-License-Identifier: Apache-2.0
// Text a user typed may hold `$'` or `$&`, which String.replace expands in a string replacement.
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { parseDocx, patchTextboxParas, saveDocx, type SaveBlock } from '../src/index'
import { buildChartWorkbookXlsxBase64, patchChartWorkbookXlsxBase64 } from '../src/chart'
import { upsertStyleXml } from '../src/style-upsert'
import { applyThemeColors, applyThemeFonts } from '../src/theme'
import { buildDocx } from './helpers/build-docx'

const TEXT = "Cost $'000 $$"
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

describe('replacement patterns in user text', () => {
  it('a style name', () => {
    expect(upsertStyleXml(`<w:styles ${W}></w:styles>`, { styleId: 'S1', name: TEXT })).toContain(
      `<w:name w:val="${TEXT}"/>`,
    )
  })

  it('text typed in an empty shape', () => {
    const shape =
      '<w:p><w:r><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:cNvPr id="5" name="S"/>' +
      '<wps:spPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'
    const out = patchTextboxParas(shape, {
      inject: [{ shapeId: '5', paras: [{ runs: [{ text: TEXT }] }] }],
    })
    expect(out).toContain(`${TEXT}</w:t>`)
    expect(out.match(/<\/wps:wsp>/g)).toHaveLength(1)
  })

  it('chart names in the embedded workbook', async () => {
    const values = [1]
    const book = await buildChartWorkbookXlsxBase64(['A'], [{ name: 'S', values }])
    const patched = await patchChartWorkbookXlsxBase64(book, [TEXT], [{ name: TEXT, values }])
    const zip = await JSZip.loadAsync(patched!, { base64: true })
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(sheet.split(TEXT)).toHaveLength(3)
    expect(sheet.match(/<\/worksheet>/g)).toHaveLength(1)
  })

  it('theme fonts and the colour scheme name', () => {
    const theme =
      '<a:theme><a:clrScheme name="Old"><a:dk2><a:srgbClr val="000000"/></a:dk2></a:clrScheme>' +
      '<a:majorFont><a:latin typeface="A"/><a:ea typeface=""/></a:majorFont>' +
      '<a:minorFont><a:latin typeface="B"/><a:ea typeface=""/></a:minorFont></a:theme>'
    expect(applyThemeFonts(theme, { major: TEXT, minor: TEXT, eastAsia: TEXT })).toBe(
      theme
        .replace('"A"', () => `"${TEXT}"`)
        .replace('"B"', () => `"${TEXT}"`)
        .replaceAll('typeface=""', () => `typeface="${TEXT}"`),
    )
    expect(applyThemeColors(theme, { name: TEXT, dk2: '112233' })).toBe(
      theme.replace('"Old"', () => `"${TEXT}"`).replace('000000', '112233'),
    )
  })

  it('list level texts and link addresses', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: '<w:p><w:r><w:t>x</w:t></w:r></w:p>',
        numberingXml:
          `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/>` +
          '<w:lvlText w:val="%1."/></w:lvl></w:abstractNum></w:numbering>',
      }),
    )
    const level = { numFmt: 'decimal', lvlText: `${TEXT} %1`, indentLeft: 720 }
    const href = "https://example.com/?q=$'x"
    const blocks: SaveBlock[] = [
      {
        kind: 'generated',
        block: { type: 'paragraph', runs: [{ text: 'link', link: { href } }] },
      },
    ]
    const bytes = await saveDocx(parsed, blocks, {
      numbering: {
        newDefs: [{ numId: '7', kind: 'ordered', levels: [level] }],
        levelEdits: [{ abstractNumId: '0', ilvl: 0, level }],
      },
    })
    const zip = await JSZip.loadAsync(bytes)
    const numbering = await zip.file('word/numbering.xml')!.async('string')
    expect(numbering.split(`w:val="${TEXT} %1"`)).toHaveLength(3)
    expect(numbering.match(/<\/w:numbering>/g)).toHaveLength(1)
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    expect(rels).toContain(`Target="${href}"`)
    expect(rels.match(/<\/Relationships>/g)).toHaveLength(1)
  })
})
