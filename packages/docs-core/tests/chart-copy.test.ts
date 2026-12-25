// SPDX-License-Identifier: Apache-2.0
/** A copied chart and its original each keep their own numbers (docs-native-clipboard.md, Own copies). */
import {
  buildChartWorkbookXlsxBase64,
  docxPartBase64,
  findChartWorkbookPath,
  parseDocx,
  saveDocx,
} from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  buildDocx,
  CHART_PARAGRAPH_XML,
  CHART_PART_XML,
  CHART_RELS,
} from '../../docx-engine/tests/helpers/build-docx'
import { chartPartPatches } from '../src/chart-part-patches'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const STYLE = 'http://schemas.microsoft.com/office/2011/relationships'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const EMBEDDED = `<Relationship Id="rId1" Type="${REL}/package" Target="../embeddings/Microsoft_Excel_Sheet.xlsx"/>`
const LINKED = `<Relationship Id="rId1" Type="${REL}/oleObject" Target="file:///C:/Data/Sales.xlsx" TargetMode="External"/>`
const text = (words: string) => `<w:p><w:r><w:t>${words}</w:t></w:r></w:p>`

/** "Start", a chart as Word writes one (workbook, style and colours beside it) and "End" */
async function open(data = EMBEDDED) {
  const part = (path: string, xml: string, kind: string) => ({
    path: `word/charts/${path}`,
    xml,
    contentType: `application/vnd.${kind}+xml`,
  })
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml: text('Start') + CHART_PARAGRAPH_XML + text('End'),
      extraRels: CHART_RELS,
      extraParts: [
        part(
          'chart1.xml',
          CHART_PART_XML.replace(
            '</c:chartSpace>',
            '<c:spPr><a:blipFill><a:blip r:embed="rId4"/></a:blipFill></c:spPr>' +
              '<c:externalData r:id="rId1"/>$&',
          ),
          'openxmlformats-officedocument.drawingml.chart',
        ),
        part('style1.xml', '<cs:chartStyle xmlns:cs="urn:s" id="201"/>', 'ms-office.chartstyle'),
        part(
          'colors1.xml',
          '<cs:colorStyle xmlns:cs="urn:s" id="10"/>',
          'ms-office.chartcolorstyle',
        ),
        part(
          '_rels/chart1.xml.rels',
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            data +
            `<Relationship Id="rId2" Type="${STYLE}/chartStyle" Target="style1.xml"/>` +
            `<Relationship Id="rId3" Type="${STYLE}/chartColorStyle" Target="colors1.xml"/>` +
            `<Relationship Id="rId4" Type="${REL}/image" Target="../media/fill.png"/>` +
            '</Relationships>',
          'openxmlformats-package.relationships',
        ),
      ],
      binaryParts: [
        {
          path: 'word/embeddings/Microsoft_Excel_Sheet.xlsx',
          base64: await buildChartWorkbookXlsxBase64(
            ['Jan', 'Feb', 'Mar'],
            [{ name: 'North', values: [120, 88.5, 96] }],
          ),
          extension: 'xlsx',
          contentType: XLSX,
        },
        { path: 'word/media/fill.png', base64: 'AAAA', extension: 'png', contentType: 'image/png' },
      ],
    }),
  )
  const [start, chart, end] = blocksToPmDoc(parsed.blocks).content!
  /** the chart with `value` as its first number, `width` px wide */
  const shown = (node: PmNode, value = 120, width?: number): PmNode => {
    const chartDisplay = structuredClone(node.attrs!.chartDisplay) as {
      widthPx: number
      series: { values: number[] }[]
    }
    chartDisplay.series[0]!.values[0] = value
    chartDisplay.widthPx = width ?? chartDisplay.widthPx
    return { ...node, attrs: { ...node.attrs, chartDisplay } }
  }
  const pasted = { ...chart!, attrs: { ...chart!.attrs, docxIndex: null, copyOf: 1 } }
  return {
    original: (value?: number) => shown(chart!, value),
    copy: (value?: number, width?: number) => shown(pasted, value, width),
    /** the charts of the file saved with `charts` between the two lines, as it opens again */
    async saved(...charts: PmNode[]) {
      const doc = { type: 'doc', content: [start!, ...charts, end!] }
      const plan = pmDocToSavePlan(doc, parsed.blocks)
      const bytes = await saveDocx(
        parsed,
        plan.saveBlocks,
        await chartPartPatches(parsed, plan.chartPatches),
      )
      const zip = await JSZip.loadAsync(bytes)
      const again = await parseDocx(bytes)
      const drawn = again.blocks.flatMap((block) => block.chartDisplay ?? [])
      const files = Object.keys(zip.files).filter((name) => /charts\/|embeddings\//.test(name))
      return { bytes, zip, drawn, files, numbers: drawn.map((c) => c.series[0]!.values[0]) }
    },
  }
}
/** the first number of the workbook Word opens for Edit Data */
async function inWorkbook(bytes: Uint8Array, partPath: string) {
  const base64 = await docxPartBase64(bytes, (await findChartWorkbookPath(bytes, partPath))!)
  const sheet = (await JSZip.loadAsync(base64!, { base64: true })).file('xl/worksheets/sheet1.xml')!
  return Number(/r="B2"[^>]*><v>([^<]*)/.exec(await sheet.async('string'))![1])
}

describe('a copy of a chart of the opened file', () => {
  it.each([
    ['the copy changed', undefined, 7],
    ['the original changed', 5, undefined],
    ['both changed', 5, 7],
  ])('each keeps its numbers, in its workbook too: %s', async (_, first, second) => {
    const { original, copy, saved } = await open()
    const { bytes, drawn, numbers } = await saved(original(first), copy(second))
    expect(numbers).toEqual([first ?? 120, second ?? 120])
    expect(drawn.map((c) => c.partPath)).toEqual([
      'word/charts/chart1.xml',
      'word/charts/chart2.xml',
    ])
    for (const [i, { partPath }] of drawn.entries())
      expect(await inWorkbook(bytes, partPath)).toBe(numbers[i])
  })

  it('has a style and colours of its own and shares its pictures', async () => {
    const { original, copy, saved } = await open()
    const { zip, files } = await saved(original(), copy(7))
    const rels = await zip.file('word/charts/_rels/chart2.xml.rels')!.async('string')
    expect([...rels.matchAll(/Target="([^"]*)"/g)].map((m) => m[1])).toEqual([
      'embeddings/workbook2.xlsx',
      'style2.xml',
      'colors2.xml',
      '../media/fill.png',
    ])
    expect(await zip.file('word/charts/style2.xml')!.async('string')).toContain('id="201"')
    expect(await zip.file('word/charts/colors2.xml')!.async('string')).toContain('id="10"')
    const types = await zip.file('[Content_Types].xml')!.async('string')
    for (const name of ['chart2.xml', 'style2.xml', 'colors2.xml', 'embeddings/workbook2.xlsx'])
      expect(types).toContain(`PartName="/word/charts/${name}"`)
    expect(files).toContain('word/embeddings/Microsoft_Excel_Sheet.xlsx')
  })

  it('goes on with the parts of the original while both show the same numbers', async () => {
    const { original, copy, saved } = await open()
    const { drawn, files } = await saved(original(), copy(120, 300))
    expect(new Set(drawn.map((c) => c.partPath))).toEqual(new Set(['word/charts/chart1.xml']))
    expect(files.filter((name) => /chart\d/.test(name))).toHaveLength(2)
  })

  it('two copies with changes of their own, one of them resized and above the original', async () => {
    const { original, copy, saved } = await open()
    const { drawn, numbers } = await saved(copy(7, 300), original(), copy(8))
    expect(numbers).toEqual([7, 120, 8])
    expect(drawn[0]!.widthPx).toBe(300)
    expect(new Set(drawn.map((c) => c.partPath)).size).toBe(3)
  })

  it('takes the place and the part of a deleted original', async () => {
    const { copy, saved } = await open()
    const { drawn, numbers } = await saved(copy(7))
    expect(numbers).toEqual([7])
    expect(drawn[0]!.partPath).toBe('word/charts/chart1.xml')
  })

  it('keeps the link to an outside workbook', async () => {
    const { original, copy, saved } = await open(LINKED)
    const { zip, numbers } = await saved(original(), copy(7))
    expect(numbers).toEqual([120, 7])
    const rels = await zip.file('word/charts/_rels/chart2.xml.rels')!.async('string')
    expect(rels).toContain(LINKED)
  })
})
