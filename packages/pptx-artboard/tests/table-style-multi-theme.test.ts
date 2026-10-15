// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import {
  createDocument,
  createPage,
  createTable,
  type TableElement,
} from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { tableStyleContext } from '../src/table-styles'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
const MEDIUM = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}'
async function multitheme() {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages.push(createPage())
  for (const page of doc.pages) {
    const table = createTable({ rows: 2, cols: 2 })
    for (const row of table.rows) for (const cell of row.cells) cell.text = 'Cell'
    page.elements = [table]
  }
  const zip = await JSZip.loadAsync((await exportPptx(doc)).bytes)
  for (let i = 1; i <= 2; i++) {
    const path = `ppt/slides/slide${i}.xml`
    const xml = await zip.file(path)!.async('string')
    zip.file(
      path,
      xml
        .replace(
          /<a:tblPr[^>]*>[\s\S]*?<\/a:tblPr>/,
          `<a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>${MEDIUM}</a:tableStyleId></a:tblPr>`,
        )
        .replace(/<a:tcPr\b[^>]*>[\s\S]*?<\/a:tcPr>/g, '<a:tcPr/>')
        .replace(
          /<a:txBody>[\s\S]*?<\/a:txBody>/g,
          '<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Cell</a:t></a:r></a:p></a:txBody>',
        ),
    )
  }
  const theme = await zip.file('ppt/theme/theme1.xml')!.async('string')
  zip.file(
    'ppt/theme/theme1.xml',
    theme.replace(
      /<a:accent1>[\s\S]*?<\/a:accent1>/,
      '<a:accent1><a:srgbClr val="BB2200"/></a:accent1>',
    ),
  )
  zip.file(
    'ppt/theme/theme2.xml',
    theme.replace(
      /<a:accent1>[\s\S]*?<\/a:accent1>/,
      '<a:accent1><a:srgbClr val="0055CC"/></a:accent1>',
    ),
  )
  const copies = [
    ['ppt/slideLayouts/slideLayout1.xml', 'ppt/slideLayouts/slideLayout2.xml'],
    [
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      'ppt/slideLayouts/_rels/slideLayout2.xml.rels',
    ],
    ['ppt/slideMasters/slideMaster1.xml', 'ppt/slideMasters/slideMaster2.xml'],
    [
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      'ppt/slideMasters/_rels/slideMaster2.xml.rels',
    ],
  ]
  for (const [from, to] of copies)
    zip.file(
      to!,
      (await zip.file(from!)!.async('string'))
        .replaceAll('slideLayout1.xml', 'slideLayout2.xml')
        .replaceAll('slideMaster1.xml', 'slideMaster2.xml')
        .replaceAll('theme1.xml', 'theme2.xml'),
    )
  const slideRels = 'ppt/slides/_rels/slide2.xml.rels'
  zip.file(
    slideRels,
    (await zip.file(slideRels)!.async('string')).replace('slideLayout1.xml', 'slideLayout2.xml'),
  )
  const presentation = 'ppt/presentation.xml'
  zip.file(
    presentation,
    (await zip.file(presentation)!.async('string')).replace(
      '</p:sldMasterIdLst>',
      '<p:sldMasterId id="2147483649" r:id="rId99"/></p:sldMasterIdLst>',
    ),
  )
  const rels = 'ppt/_rels/presentation.xml.rels'
  zip.file(
    rels,
    (await zip.file(rels)!.async('string')).replace(
      '</Relationships>',
      '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster2.xml"/></Relationships>',
    ),
  )
  const types = await zip.file('[Content_Types].xml')!.async('string')
  const add = ['slideLayout', 'slideMaster', 'theme']
    .map((kind) => {
      const match = new RegExp(`<Override PartName="/ppt/[^"]*${kind}1.xml"[^>]*>`).exec(types)?.[0]
      return match?.replace(`${kind}1.xml`, `${kind}2.xml`) ?? ''
    })
    .join('')
  zip.file('[Content_Types].xml', types.replace('</Types>', add + '</Types>'))
  return zip.generateAsync({ type: 'uint8array' })
}
it('conflicting resolved definitions from different slide themes preserve both table looks', async () => {
  const bytes = await multitheme()
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  const { doc } = await importPptx(bytes)
  const tables = doc.pages.map(
    (page) => page.elements.find((e) => e.type === 'table') as TableElement,
  )
  expect(tables.map((t) => t.styleId)).toEqual([MEDIUM, MEDIUM])
  expect(tables.map((t) => t.rows[0]!.cells[0]!.fill)).toEqual(['#bb2200', '#0055cc'])
  const exported = (await exportPptx(doc)).bytes
  if (xmllintAvailable()) expect(await validatePptx(exported)).toEqual([])
  const back = (await importPptx(exported)).doc.pages.map(
    (page) => page.elements.find((e) => e.type === 'table') as TableElement,
  )
  expect(back.map((t) => t.rows[0]!.cells[0]!.fill)).toEqual(['#bb2200', '#0055cc'])
  expect(back[0]!.styleId).toBe(MEDIUM)
  expect(back[1]!.styleId).not.toBe(MEDIUM)
  expect(tables.map((t) => t.styleId)).toEqual([MEDIUM, MEDIUM])
  const repeat = (await importPptx((await exportPptx(doc)).bytes)).doc.pages.map(
    (page) => page.elements.find((e) => e.type === 'table') as TableElement,
  )
  expect(repeat.map((t) => t.styleId)).toEqual(back.map((t) => t.styleId))
  const zip = await JSZip.loadAsync(exported)
  for (let i = 1; i <= 2; i++) {
    const xml = await zip.file(`ppt/slides/slide${i}.xml`)!.async('string')
    expect(
      (xml.match(/<a:tcPr\b[^>]*>[\s\S]*?<\/a:tcPr>/g) ?? []).some((tc) =>
        tc.includes('solidFill'),
      ),
    ).toBe(false)
  }
})

it('editing one themed table does not recolor an untouched table using the same built-in GUID', async () => {
  const bytes = await multitheme()
  const { doc, source } = await importPptx(bytes)
  const snapshot = structuredClone(doc)
  const table = doc.pages[0]!.elements.find((e) => e.type === 'table') as TableElement
  table.x += 1
  const saved = (await savePptxOnto(doc, { bytes, source, snapshot })).bytes
  const back = (await importPptx(saved)).doc.pages.map(
    (page) => page.elements.find((e) => e.type === 'table') as TableElement,
  )
  expect(back.map((t) => t.rows[0]!.cells[0]!.fill)).toEqual(['#bb2200', '#0055cc'])
  expect(back.map((t) => t.styleId)).toEqual([MEDIUM, MEDIUM])
  const beforeZip = await JSZip.loadAsync(bytes),
    afterZip = await JSZip.loadAsync(saved)
  expect(await afterZip.file('ppt/slides/slide2.xml')!.async('string')).toBe(
    await beforeZip.file('ppt/slides/slide2.xml')!.async('string'),
  )
})

it('table style contexts parse each theme and the table styles part once per archive', async () => {
  const { archive } = await openPptx(await multitheme())
  const first = tableStyleContext(archive, 'ppt/slides/slide1.xml')
  const again = tableStyleContext(archive, 'ppt/slideLayouts/slideLayout1.xml')
  const other = tableStyleContext(archive, 'ppt/slides/slide2.xml')
  expect(again.theme!.colors).toBe(first.theme!.colors)
  expect(again.styles).toBe(first.styles)
  expect(again.theme).not.toBe(first.theme)
  expect(first.theme!.colors.accent1).toBe('#BB2200')
  expect(other.theme!.colors.accent1).toBe('#0055CC')
  // a theme written since is read again
  const theme = archive.readText('ppt/theme/theme1.xml')!
  archive.entries.set(
    'ppt/theme/theme1.xml',
    new TextEncoder().encode(theme.replace('BB2200', '00AA44')),
  )
  expect(tableStyleContext(archive, 'ppt/slides/slide1.xml').theme!.colors.accent1).toBe('#00AA44')
})
