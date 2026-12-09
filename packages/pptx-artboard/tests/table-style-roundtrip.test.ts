// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  cellBoxes,
  cellText,
  createDocument,
  createTable,
  parseGladOfficeFile,
  serializeDoc,
  setCellText,
  type TableElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { BUILTIN_TABLE_STYLES } from '../src/builtin-table-styles'
import { insertRow } from '@gladoffice/artboard/utils/table'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const MEDIUM = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}'
const CUSTOM = '{CC22544A-7EE6-4342-B048-85BDC9FD1C3A}'
const solid = (value: string) => `<a:solidFill><a:srgbClr val="${value}"/></a:solidFill>`
const region = (name: string, fill: string, text = '000000') =>
  `<a:${name}><a:tcTxStyle b="on">${solid(text).replace(/<\/?a:solidFill>/g, '')}</a:tcTxStyle><a:tcStyle><a:fill>${solid(fill)}</a:fill></a:tcStyle></a:${name}>`
const custom = (id = CUSTOM) =>
  `<a:tblStyle styleId="${id}" styleName="Custom">${region('wholeTbl', 'EEEEEE')}${region('band1H', 'CCCCCC')}${region('lastCol', 'AAAA00')}${region('firstCol', '00AA00')}${region('lastRow', 'AA0000')}${region('firstRow', '0000AA', 'FFFFFF')}</a:tblStyle>`

/** the plain deck every fixture edits, written once per row count (74 styles share it) */
const bases = new Map<number, Promise<Uint8Array>>()
function baseDeck(rows: number): Promise<Uint8Array> {
  let base = bases.get(rows)
  if (!base) {
    const doc = createDocument({ width: 1920, height: 1080 })
    const table = createTable({ rows, cols: 3, width: 600, height: 200 })
    for (const row of table.rows) for (const cell of row.cells) cell.text = 'Cell'
    doc.pages[0]!.elements = [table]
    base = exportPptx(doc).then((out) => out.bytes)
    bases.set(rows, base)
  }
  return base
}

async function fixture(
  opts: {
    id?: string
    flags?: string
    style?: string
    explicit?: string
    text?: string
    rows?: number
  } = {},
) {
  const zip = await JSZip.loadAsync(await baseDeck(opts.rows ?? 4))
  let xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  xml = xml.replace(
    /<a:tblPr[^>]*>[\s\S]*?<\/a:tblPr>/,
    `<a:tblPr ${opts.flags ?? 'firstRow="1" bandRow="1"'}><a:tableStyleId>${opts.id ?? MEDIUM}</a:tableStyleId></a:tblPr>`,
  )
  xml = xml.replace(/<a:tcPr\b[^>]*>[\s\S]*?<\/a:tcPr>/g, '<a:tcPr/>')
  xml = xml.replace(
    /<a:txBody>[\s\S]*?<\/a:txBody>/g,
    `<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r>${opts.text ?? ''}<a:t>Cell</a:t></a:r></a:p></a:txBody>`,
  )
  if (opts.explicit) xml = xml.replace('<a:tcPr/>', `<a:tcPr>${opts.explicit}</a:tcPr>`)
  zip.file('ppt/slides/slide1.xml', xml)
  zip.file(
    'ppt/tableStyles.xml',
    `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="${MEDIUM}">${opts.style ?? ''}</a:tblStyleLst>`,
  )
  return zip.generateAsync({ type: 'uint8array' })
}
const tableOf = (doc: Awaited<ReturnType<typeof importPptx>>['doc']) =>
  doc.pages[0]!.elements.find((e) => e.type === 'table') as TableElement
async function roundtrip(bytes: Uint8Array) {
  const imported = await importPptx(bytes)
  const out = (await exportPptx(imported.doc)).bytes
  if (xmllintAvailable()) expect(await validatePptx(out)).toEqual([])
  const zip = await JSZip.loadAsync(out)
  return {
    first: tableOf(imported.doc),
    back: tableOf((await importPptx(out)).doc),
    xml: await zip.file('ppt/slides/slide1.xml')!.async('string'),
    zip,
  }
}

describe('PowerPoint table style round trips', () => {
  it('a Medium Style 2 - Accent 1 table keeps its style and banding through PowerPoint', async () => {
    const { first, back, xml } = await roundtrip(await fixture())
    expect(first.styleId).toBe(MEDIUM)
    expect(back).toMatchObject({ styleId: MEDIUM, firstRow: true, bandRow: true })
    expect(back.rows.map((r) => r.cells.map((c) => c.fill))).toEqual(
      first.rows.map((r) => r.cells.map((c) => c.fill)),
    )
    expect(first.rows[0]!.cells[0]!.fill).not.toBe(first.rows[1]!.cells[0]!.fill)
    expect(first.rows[1]!.cells[0]!.fill).not.toBe(first.rows[2]!.cells[0]!.fill)
    expect(xml.match(/<a:tcPr\b[^>]*>[\s\S]*?<\/a:tcPr>/g)?.join('')).not.toMatch(
      /solidFill|noFill|a:ln/,
    )
  })
  it('first column and total row flags round-trip', async () => {
    const { back, xml } = await roundtrip(
      await fixture({
        flags: 'firstRow="false" firstCol="true" lastRow="1" lastCol="0" bandRow="0" bandCol="1"',
      }),
    )
    expect(back).toMatchObject({
      firstRow: false,
      firstCol: true,
      lastRow: true,
      lastCol: false,
      bandRow: false,
      bandCol: true,
    })
    expect(xml).toContain('firstRow="0"')
  })
  it('custom table styles override built-ins and explicit cell formatting wins', async () => {
    const { first, back, zip } = await roundtrip(
      await fixture({
        style: custom(MEDIUM),
        explicit: '<a:noFill/><a:lnB w="25400">' + solid('FF00FF') + '</a:lnB>',
      }),
    )
    expect(first.rows[0]!.cells[0]!.fill).toBeUndefined()
    expect(first.rows[0]!.cells[1]!.fill).toBe('#0000aa')
    expect(back.rows[0]!.cells[1]!.fill).toBe('#0000aa')
    expect(first.rows[0]!.cells[0]!.borders?.bottom).toEqual({ color: '#ff00ff', width: 4 })
    expect(await zip.file('ppt/tableStyles.xml')!.async('string')).toContain('Custom')
  })
  it('explicit formatting equal to a style remains explicit', async () => {
    const { xml } = await roundtrip(
      await fixture({
        id: CUSTOM,
        style: custom(),
        explicit: solid('0000AA'),
        text: `<a:rPr b="1">${solid('FFFFFF')}</a:rPr>`,
      }),
    )
    expect(xml).toContain('<a:srgbClr val="0000AA"')
    expect(xml).toContain('<a:srgbClr val="FFFFFF"')
  })
  it('changing banding flags does not retain old computed cell fills', async () => {
    const result = await importPptx(await fixture({ id: CUSTOM, style: custom() }))
    tableOf(result.doc).bandRow = false
    const back = tableOf((await importPptx((await exportPptx(result.doc)).bytes)).doc)
    expect(back.rows[1]!.cells[1]!.fill).toBe('#eeeeee')
    expect(back.rows[2]!.cells[1]!.fill).toBe('#eeeeee')
  })
  it('changed fills and borders export as overrides without baking other cells', async () => {
    const { doc } = await importPptx(
      await fixture({
        id: CUSTOM,
        style: custom(),
        explicit: '<a:lnB w="25400">' + solid('FF00FF') + '</a:lnB>',
      }),
    )
    const table = tableOf(doc)
    table.rows[1]!.cells[1]!.fill = '#123456'
    table.rows[0]!.cells[0]!.borders!.bottom!.width = 7
    const result = await roundtrip((await exportPptx(doc)).bytes)
    expect(result.back.rows[1]!.cells[1]!.fill).toBe('#123456')
    expect(result.back.rows[0]!.cells[0]!.borders?.bottom?.width).toBe(7)
    expect(
      (result.xml.match(/<a:tcPr\b[^>]*>[\s\S]*?<\/a:tcPr>/g) ?? []).filter((x) =>
        x.includes('solidFill'),
      ),
    ).toHaveLength(2)
  })
  it('text edits retain table text inheritance and explicit run formatting', async () => {
    const { doc } = await importPptx(await fixture({ id: CUSTOM, style: custom() }))
    const cell = tableOf(doc).rows[0]!.cells[0]!
    cell.text = 'Edited'
    if (cell.paragraphs) cell.paragraphs[0]!.runs[0]!.text = 'Edited'
    const result = await roundtrip((await exportPptx(doc)).bytes)
    expect(result.back.rows[0]!.cells[0]!.text).toBe('Edited')
    const body = /<a:txBody>[\s\S]*?<\/a:txBody>/.exec(result.xml)![0]
    expect(body).not.toContain('<a:solidFill>')
    expect(body).not.toMatch(/\sb="[01]"/)
  })
  it('text edits preserve equal-valued explicit runs next to inherited runs', async () => {
    const bytes = await fixture({ id: CUSTOM, style: custom() })
    const zip = await JSZip.loadAsync(bytes)
    const slide = await zip.file('ppt/slides/slide1.xml')!.async('string')
    zip.file(
      'ppt/slides/slide1.xml',
      slide.replace(
        /<a:txBody>[\s\S]*?<\/a:txBody>/,
        `<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>A</a:t></a:r><a:r><a:rPr>${solid('FFFFFF')}</a:rPr><a:t>B</a:t></a:r></a:p></a:txBody>`,
      ),
    )
    const { doc } = await importPptx(await zip.generateAsync({ type: 'uint8array' }))
    const cell = tableOf(doc).rows[0]!.cells[0]!
    cell.text = 'ABC'
    cell.paragraphs![0]!.runs[0]!.text = 'ABC'
    const output = await JSZip.loadAsync((await exportPptx(doc)).bytes)
    const xml = await output.file('ppt/slides/slide1.xml')!.async('string')
    const body = /<a:txBody>[\s\S]*?<\/a:txBody>/.exec(xml)![0]
    expect(body.match(/<a:solidFill>/g)).toHaveLength(1)
    expect(body).toContain('<a:t>A</a:t>')
    expect(body).toContain('<a:t>BC</a:t>')
  })
  it(
    'all 74 built-in definitions resolve and round-trip without cell fill overrides',
    // 74 decks imported and saved: about 10 s, and over 30 s on a loaded machine
    { timeout: 60_000 },
    async () => {
      for (const style of BUILTIN_TABLE_STYLES) {
        const { first, back, xml } = await roundtrip(
          await fixture({
            id: style.id,
            flags: 'firstRow="1" firstCol="1" lastRow="1" lastCol="1" bandRow="1" bandCol="1"',
          }),
        )
        expect(back.styleId).toBe(style.id)
        expect(
          back.rows.map((r) => r.cells.map((c) => c.fill)),
          style.id,
        ).toEqual(first.rows.map((r) => r.cells.map((c) => c.fill)))
        expect(back.pptxStyle!.definitionXml, style.id).toBe(first.pptxStyle!.definitionXml)
        expect(
          (xml.match(/<a:tcPr\b[^>]*>[\s\S]*?<\/a:tcPr>/g) ?? []).some((x) =>
            x.includes('solidFill'),
          ),
        ).toBe(false)
      }
    },
  )
  it('corner regions and region borders apply before explicit cell overrides', async () => {
    const corner = `<a:nwCell><a:tcTxStyle i="on" b="off"><a:srgbClr val="112233"/></a:tcTxStyle><a:tcStyle><a:tcBdr><a:bottom><a:ln w="19050">${solid('445566')}</a:ln></a:bottom></a:tcBdr><a:fill>${solid('ABCDEF')}</a:fill></a:tcStyle></a:nwCell>`
    const style = custom().replace('</a:tblStyle>', `${corner}</a:tblStyle>`)
    const { first, back } = await roundtrip(
      await fixture({ id: CUSTOM, style, flags: 'firstRow="1" firstCol="1"' }),
    )
    expect(first.rows[0]!.cells[0]!.fill).toBe('#abcdef')
    expect(first.rows[0]!.cells[0]!.borders?.bottom).toEqual({ color: '#445566', width: 3 })
    const header = cellText(back, cellBoxes(back)[0]!)
    expect({ ...header, ...header.paragraphs?.[0]?.runs[0] }).toMatchObject({
      italic: true,
      fontWeight: 400,
      color: '#112233',
    })
  })
  it('a grid edit invalidates positional provenance instead of applying it to another cell', async () => {
    const { doc } = await importPptx(
      await fixture({ id: CUSTOM, style: custom(), explicit: solid('123456') }),
    )
    const table = tableOf(doc)
    insertRow(table, 0, 'above')
    const back = tableOf((await importPptx((await exportPptx(doc)).bytes)).doc)
    expect(back.rows).toHaveLength(5)
    expect(back.rows[1]!.cells[0]!.fill).toBe('#123456')
  })
  it.each([null, {}, { text: {} }, { text: { text: 'x' }, borders: {}, borderXml: {}, runs: [] }])(
    'malformed cell provenance falls back to explicit formatting: %j',
    async (bad) => {
      const { doc } = await importPptx(await fixture({ id: CUSTOM, style: custom() }))
      const table = tableOf(doc)
      table.pptxStyle!.cells[0]![0] = bad as never
      table.pptxStyle!.definitionXml = 17 as never
      const { bytes } = await exportPptx(doc)
      expect(tableOf((await importPptx(bytes)).doc).rows[0]!.cells[0]!.fill).toBe('#0000aa')
    },
  )
  it('first row overrides bottom corners in a single-row table', async () => {
    const style = `<a:tblStyle styleId="${CUSTOM}" styleName="Corner">${region('wholeTbl', 'EEEEEE')}${region('lastRow', 'FF0000')}${region('seCell', '00FF00')}${region('firstRow', '0000FF')}</a:tblStyle>`
    const { first } = await roundtrip(
      await fixture({ id: CUSTOM, style, rows: 1, flags: 'firstRow="1" lastRow="1" lastCol="1"' }),
    )
    expect(first.rows[0]!.cells[2]!.fill).toBe('#0000ff')
  })
  it('transparent and alpha cell fills composite over the table background', async () => {
    const style = `<a:tblStyle styleId="${CUSTOM}" styleName="Background"><a:tblBg><a:fill>${solid('123456')}</a:fill></a:tblBg><a:wholeTbl><a:tcStyle><a:fill><a:noFill/></a:fill></a:tcStyle></a:wholeTbl><a:band1H><a:tcStyle><a:fill><a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="40000"/></a:srgbClr></a:solidFill></a:fill></a:tcStyle></a:band1H></a:tblStyle>`
    const { first, back } = await roundtrip(
      await fixture({ id: CUSTOM, style, flags: 'bandRow="1"' }),
    )
    expect(first.rows[1]!.cells[0]!.fill).toBe('#123456')
    expect(first.rows[0]!.cells[0]!.fill).toBe('#71859a')
    expect(back.rows[0]!.cells[0]!.fill).toBe('#71859a')
  })
  it('malformed table metadata and style identifiers do not crash export', async () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    const table = createTable()
    doc.pages[0]!.elements = [table]
    Object.assign(table, { styleId: { invalid: true }, pptxStyle: { cells: null } })
    await expect(exportPptx(parseGladOfficeFile(serializeDoc(doc)))).resolves.toHaveProperty(
      'bytes',
    )
  })
  it('typing into an empty styled header retains its inherited text look', async () => {
    const bytes = await fixture({ id: CUSTOM, style: custom() })
    const zip = await JSZip.loadAsync(bytes)
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
    zip.file(
      'ppt/slides/slide1.xml',
      xml.replace(
        /<a:txBody>[\s\S]*?<\/a:txBody>/,
        '<a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody>',
      ),
    )
    const { doc } = await importPptx(await zip.generateAsync({ type: 'uint8array' }))
    const table = tableOf(doc)
    const text = cellText(table, cellBoxes(table)[0]!)
    expect({ ...text, ...text.paragraphs?.[0]?.runs[0] }).toMatchObject({
      color: '#ffffff',
      fontWeight: 700,
    })
    text.text = 'New header'
    if (text.paragraphs) text.paragraphs[0]!.runs[0]!.text = text.text
    setCellText(table, 0, 0, text)
    const output = await JSZip.loadAsync((await exportPptx(doc)).bytes)
    const slide = await output.file('ppt/slides/slide1.xml')!.async('string')
    const body = /<a:txBody>[\s\S]*?<\/a:txBody>/.exec(slide)![0]
    expect(body).not.toContain('<a:solidFill>')
    expect(body).not.toMatch(/\sb="[01]"/)
  })
  it('table text retains the order of runs and soft breaks', async () => {
    const bytes = await fixture({ id: CUSTOM, style: custom() })
    const zip = await JSZip.loadAsync(bytes)
    const slide = await zip.file('ppt/slides/slide1.xml')!.async('string')
    zip.file(
      'ppt/slides/slide1.xml',
      slide.replace(
        /<a:txBody>[\s\S]*?<\/a:txBody>/,
        '<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>A</a:t></a:r><a:br/><a:r><a:t>B</a:t></a:r></a:p></a:txBody>',
      ),
    )
    const { first, back, xml } = await roundtrip(await zip.generateAsync({ type: 'uint8array' }))
    expect(back.rows[0]!.cells[0]!.text).toBe(first.rows[0]!.cells[0]!.text)
    const body = /<a:txBody>[\s\S]*?<\/a:txBody>/.exec(xml)![0]
    expect(body.indexOf('<a:br')).toBeLessThan(body.indexOf('<a:t>B'))
  })
  it('a self-closing theme colour before a nested one keeps the cell text intact', async () => {
    // a scheme colour with no children, then one with a modifier in the next run: each is
    // materialised on its own, never as one span from the first to the second's end tag
    const bytes = await fixture({ id: CUSTOM, style: custom() })
    const zip = await JSZip.loadAsync(bytes)
    const slide = await zip.file('ppt/slides/slide1.xml')!.async('string')
    const run = (fill: string, text: string) =>
      `<a:r><a:rPr><a:solidFill>${fill}</a:solidFill></a:rPr><a:t>${text}</a:t></a:r>`
    zip.file(
      'ppt/slides/slide1.xml',
      slide.replace(
        /<a:txBody>[\s\S]*?<\/a:txBody>/,
        `<a:txBody><a:bodyPr/><a:lstStyle/><a:p>${run('<a:schemeClr val="tx1"/>', 'A')}</a:p><a:p>${run('<a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr>', 'B')}</a:p></a:txBody>`,
      ),
    )
    const { first, back } = await roundtrip(await zip.generateAsync({ type: 'uint8array' }))
    expect(first.rows[0]!.cells[0]!.text).toBe('A\nB')
    expect(back.rows[0]!.cells[0]!.text).toBe('A\nB')
  })
  it('style identifiers are schema-valid canonical GUIDs on export', async () => {
    for (const styleId of ['not-a-guid', CUSTOM.toLowerCase()]) {
      const doc = createDocument({ width: 1920, height: 1080 })
      const table = createTable()
      table.styleId = styleId
      doc.pages[0]!.elements = [table]
      const { bytes } = await exportPptx(doc)
      if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
      const zip = await JSZip.loadAsync(bytes)
      const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
      expect(xml).not.toContain(styleId)
      if (styleId !== 'not-a-guid') expect(xml).toContain(CUSTOM)
    }
  })
  it('retained table text remaps hyperlinks into the destination slide relationships', async () => {
    const bytes = await fixture({ id: CUSTOM, style: custom() })
    const zip = await JSZip.loadAsync(bytes)
    const slide = await zip.file('ppt/slides/slide1.xml')!.async('string')
    zip.file(
      'ppt/slides/slide1.xml',
      slide.replace(
        '<a:r><a:t>Cell</a:t>',
        '<a:r><a:rPr><a:hlinkClick r:id="rIdOld"/></a:rPr><a:t>Cell</a:t>',
      ),
    )
    const relPath = 'ppt/slides/_rels/slide1.xml.rels'
    const rels = await zip.file(relPath)!.async('string')
    zip.file(
      relPath,
      rels.replace(
        '</Relationships>',
        '<Relationship Id="rIdOld" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/table" TargetMode="External"/></Relationships>',
      ),
    )
    const result = await roundtrip(await zip.generateAsync({ type: 'uint8array' }))
    const rid = /<a:hlinkClick[^>]*r:id="([^"]+)"/.exec(result.xml)?.[1]
    expect(rid).toBeTruthy()
    const outputRels = await result.zip.file(relPath)!.async('string')
    expect(outputRels).toContain(`Id="${rid}"`)
    expect(outputRels).toContain('https://example.com/table')
    expect(result.xml).not.toContain('rIdOld')
  })
  it('unknown style IDs and absent flags remain intact', async () => {
    const { back, xml } = await roundtrip(await fixture({ id: CUSTOM, flags: '' }))
    expect(back.styleId).toBe(CUSTOM)
    expect(back.bandRow).toBeUndefined()
    expect(xml).not.toContain('bandRow=')
  })
  it('table style provenance survives an gladoffice round trip', async () => {
    const { doc } = await importPptx(await fixture({ id: CUSTOM, style: custom() }))
    const restored = parseGladOfficeFile(serializeDoc(doc))
    expect(restored).toBeTruthy()
    expect(JSON.parse(JSON.stringify(tableOf(restored).pptxStyle))).toEqual(
      JSON.parse(JSON.stringify(tableOf(doc).pptxStyle)),
    )
    expect(tableOf(restored)).toMatchObject({ styleId: CUSTOM, firstRow: true, bandRow: true })
  })
  describe('the gladoffice table sanitizer', () => {
    let before: TableElement['rows'][number]['cells'][number]['paragraphs']
    let after: typeof before
    beforeAll(async () => {
      const { doc } = await importPptx(await fixture({ id: CUSTOM, style: custom() }))
      const restored = parseGladOfficeFile(serializeDoc(doc))
      before = tableOf(doc).rows[0]!.cells[0]!.paragraphs
      after = tableOf(restored).rows[0]!.cells[0]!.paragraphs
      expect(before?.[0]?.runs[0]?.color).toBe('#ffffff')
    })
    // cells keep uniform run formatting: there is no element to lift it to
    it('gladoffice table sanitization preserves uniform cell run formatting', () => {
      expect(after).toEqual(before)
    })
  })
  it('unchanged styled tables save byte-identically', async () => {
    const bytes = await fixture({ id: CUSTOM, style: custom() })
    const { doc, source } = await importPptx(bytes)
    const out = await savePptxOnto(doc, { bytes, source, snapshot: structuredClone(doc) })
    const before = await JSZip.loadAsync(bytes)
    const after = await JSZip.loadAsync(out.bytes)
    for (const name of Object.keys(before.files).filter((name) => !before.files[name]!.dir))
      expect(await after.file(name)!.async('string'), name).toBe(
        await before.file(name)!.async('string'),
      )
  })
})
