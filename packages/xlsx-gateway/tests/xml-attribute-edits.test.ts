// SPDX-License-Identifier: Apache-2.0
// Attribute edits in worksheet and workbook XML go through one tag reader
// (@gladoffice/platform/xml-tag): either quote style, character references, comments
// skipped, prefixes resolved by binding (docs/spec/editors/spreadsheet.md, XML edits).
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { readXmlTags } from '@gladoffice/platform/xml-tag'
import {
  createBufferEntrySource,
  ensureFullCalcOnLoad,
  hasFullCalcOnLoad,
  patchFormulaCachedValue,
  planCellEditsToXlsx,
  type CellEdit,
} from '../src/gateway/xlsx-gateway'
import { normalizeOoxmlPartPrefix } from '../src/gateway/xlsx-namespace'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const STRICT = 'http://purl.oclc.org/ooxml/spreadsheetml/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** A one-sheet package ('Data') whose sheetData holds `rows`. */
async function book(rows: string): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

/** The saved worksheet part after `edits`, as the browser and the CLI plan it. */
async function savedSheet(
  bytes: Buffer,
  edits: readonly CellEdit[],
  part = 'xl/worksheets/sheet1.xml',
): Promise<string> {
  const plan = await planCellEditsToXlsx(await createBufferEntrySource(bytes), edits)
  const xml = plan.replaced.get(part)
  if (xml === undefined) throw new Error(`${part} was not rewritten`)
  return xml
}

const valueEdit = (sheetName: string, address: string, value: number): CellEdit => {
  const column = address.charCodeAt(0) - 65
  const row = Number(address.slice(1)) - 1
  return { sheetName, row, column, writeValue: true, cell: { value } }
}

const cellOf = (xml: string, address: string) =>
  new RegExp(`<c\\b[^>]*\\br=["']${address}["'][^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0]

describe('cell edits through the planner', () => {
  it('a recovery save of a cell with a single-quoted r writes one r', async () => {
    const xml = await savedSheet(
      await book(`<row r='20'><c r='A20'><v>5</v></c><c r='B20'><f>A20+1</f><v>2</v></c></row>`),
      [valueEdit('Data', 'A20', 6)],
    )
    expect(readXmlTags(xml)).not.toBeNull()
    const b20 = cellOf(xml, 'B20')!
    expect(b20.match(/\sr=/g)).toHaveLength(1)
    expect(b20).toContain('<f>A20+1</f>')
    expect(cellOf(xml, 'A20')).toContain('<v>6</v>')
  })

  it('overwriting an array anchor removes its former spill cells', async () => {
    const bytes = fs.readFileSync(
      path.join(__dirname, '../../../fixtures/sheets/12-dynamic-arrays-errors.xlsx'),
    )
    const xml = await savedSheet(bytes, [valueEdit('Dynamic arrays', 'M2', 42)])
    expect(cellOf(xml, 'M2')).toContain('<v>42</v>')
    expect(cellOf(xml, 'M2')).not.toContain('<f')
    for (const address of ['M3', 'M4', 'M5', 'M6']) expect(cellOf(xml, address)).toBeUndefined()
    // a single-quoted anchor, in a synthetic part
    const quoted = await savedSheet(
      await book(
        `<row r="1"><c r="A1"><f t='array' ref='A1:A3'>SEQUENCE(3)</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row><row r="3"><c r="A3"><v>3</v></c><c r="B3"><v>9</v></c></row>`,
      ),
      [valueEdit('Data', 'A1', 7)],
    )
    expect(cellOf(quoted, 'A2')).toBeUndefined()
    expect(cellOf(quoted, 'A3')).toBeUndefined()
    expect(cellOf(quoted, 'B3')).toContain('<v>9</v>')
  })

  it('overwriting a shared-formula master gives each follower its own formula', async () => {
    const xml = await savedSheet(
      await book(
        `<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f t='shared' si='1' ref='B1:B3'>A1*2</f><v>2</v></c></row>` +
          `<row r="2"><c r="A2"><v>2</v></c><c r="B2"><f t='shared' si='1'/><v>4</v></c></row>` +
          `<row r="3"><c r="A3"><v>3</v></c><c r="B3"><f t="shared" si="1"/><v>6</v></c></row>`,
      ),
      [valueEdit('Data', 'B1', 0)],
    )
    expect(cellOf(xml, 'B2')).toContain('<f>A2*2</f>')
    expect(cellOf(xml, 'B3')).toContain('<f>A3*2</f>')
    expect(xml).not.toMatch(/t=["']shared["']/)
  })
})

describe('the cached value of a formula cell', () => {
  it('replaces a single-quoted type rather than writing a second one', () => {
    const cell = `<c r="B1" t='str'><f>IF(A1,"yes","no")</f><v>yes</v></c>`
    expect(patchFormulaCachedValue(cell, 'B1', 'no')).toBe(
      `<c r="B1" t="str"><f>IF(A1,"yes","no")</f><v>no</v></c>`,
    )
    expect(patchFormulaCachedValue(cell, 'B1', 3)).toBe(
      `<c r="B1"><f>IF(A1,"yes","no")</f><v>3</v></c>`,
    )
  })

  it('removes the value and its type for no result', () => {
    expect(patchFormulaCachedValue(`<c r='B1' s="2" t="n"><f>A1</f><v>1</v></c>`, 'B1', null)).toBe(
      `<c r='B1' s="2"><f>A1</f></c>`,
    )
  })

  it('a refreshed cell keeps CT_Cell child order', () => {
    const cell = `<c r="B1"><f>A1</f><v>1</v><extLst><ext uri="x"/></extLst></c>`
    expect(patchFormulaCachedValue(cell, 'B1', 7)).toBe(
      `<c r="B1"><f>A1</f><v>7</v><extLst><ext uri="x"/></extLst></c>`,
    )
    expect(patchFormulaCachedValue(`<c r="B1"><f>A1</f><extLst/></c>`, 'B1', 7)).toBe(
      `<c r="B1"><f>A1</f><v>7</v><extLst/></c>`,
    )
  })

  it('never touches an array or data-table formula, however its type is spelled', () => {
    for (const cell of [
      `<c r="A20"><f t="arr&#97;y" ref="A20">SEQUENCE(2)</f><v/></c>`,
      `<c r="A20"><f t='array' ref='A20'>SEQUENCE(2)</f><v>1</v></c>`,
      `<c r="A20"><f t="dataTable" ref="A20:B3" dt2D="1" r1="A1" r2="B1"/><v>4</v></c>`,
    ]) {
      expect(patchFormulaCachedValue(cell, 'A20', 42)).toBe(cell)
      expect(patchFormulaCachedValue(cell, 'A20', null)).toBe(cell)
    }
  })
})

describe('fullCalcOnLoad', () => {
  const workbook = (calc: string) =>
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets>${calc}</workbook>`

  it('sets the real calcPr, never one in a comment', () => {
    const xml = workbook(`<!-- <calcPr/> example --><calcPr fullCalcOnLoad="0"/>`)
    const out = ensureFullCalcOnLoad(xml)
    expect(out).toContain('<!-- <calcPr/> example -->')
    expect(out).toContain('<calcPr fullCalcOnLoad="1"/>')
    expect(hasFullCalcOnLoad(out)).toBe(true)
    expect(hasFullCalcOnLoad(xml)).toBe(false)
  })

  it('sets a calcPr in a locally bound prefix, never adding a second one', () => {
    const xml = workbook(`<x:calcPr xmlns:x='${MAIN}' fullCalcOnLoad='0'/>`)
    const out = ensureFullCalcOnLoad(xml)
    expect(out.match(/calcPr/g)).toHaveLength(1)
    expect(hasFullCalcOnLoad(out)).toBe(true)
  })

  it('adds a calcPr in the root element prefix when the workbook has none', () => {
    const xml = `<x:workbook xmlns:x='${MAIN}'><x:sheets/></x:workbook>`
    const out = ensureFullCalcOnLoad(xml)
    expect(out).toBe(
      `<x:workbook xmlns:x='${MAIN}'><x:sheets/><x:calcPr fullCalcOnLoad="1"/></x:workbook>`,
    )
    expect(hasFullCalcOnLoad(out)).toBe(true)
  })

  it('calcPr is created in schema order, after externalReferences and definedNames', () => {
    const external = `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets><externalReferences><externalReference r:id="rId2"/></externalReferences><pivotCaches/><extLst/></workbook>`
    expect(ensureFullCalcOnLoad(external)).toContain(
      `</externalReferences><calcPr fullCalcOnLoad="1"/><pivotCaches/>`,
    )
    const named = `<workbook xmlns="${MAIN}"><sheets/><definedNames><definedName name="x">1</definedName></definedNames></workbook>`
    expect(ensureFullCalcOnLoad(named)).toContain(
      `</definedNames><calcPr fullCalcOnLoad="1"/></workbook>`,
    )
  })

  it('a strict-namespace workbook gets fullCalcOnLoad', () => {
    const xml = `<workbook xmlns="${STRICT}"><sheets/><calcPr calcId="1"/></workbook>`
    const out = ensureFullCalcOnLoad(xml)
    expect(out).toContain(`<calcPr calcId="1" fullCalcOnLoad="1"/>`)
    expect(hasFullCalcOnLoad(out)).toBe(true)
    expect(
      hasFullCalcOnLoad(ensureFullCalcOnLoad(`<workbook xmlns="${STRICT}"><sheets/></workbook>`)),
    ).toBe(true)
  })

  it('a manual calculation mode is kept with fullCalcOnLoad set', () => {
    const out = ensureFullCalcOnLoad(workbook(`<calcPr calcMode='manual'/>`))
    expect(out).toContain(`<calcPr calcMode='manual' fullCalcOnLoad="1"/>`)
    expect(hasFullCalcOnLoad(out)).toBe(true)
  })

  it('leaves markup it cannot read unchanged, and says the flag is not set', () => {
    const xml = workbook('<calcPr fullCalcOnLoad="0"')
    expect(ensureFullCalcOnLoad(xml)).toBe(xml)
    expect(hasFullCalcOnLoad(xml)).toBe(false)
  })
})

describe('namespace prefixes', () => {
  it('normalizes a root prefix bound in single quotes', () => {
    const xml = `<x:workbook xmlns:x='${MAIN}'><x:sheets/><x:calcPr fullCalcOnLoad="0"/></x:workbook>`
    const out = normalizeOoxmlPartPrefix(xml)
    expect(out).toContain('<calcPr fullCalcOnLoad="0"/>')
    expect(out).toMatch(new RegExp(`<workbook xmlns="${MAIN}"`))
  })

  it('leaves a part alone where the prefix is bound to another namespace inside', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}"><x:sheets/><x:extra xmlns:x='urn:other'/></x:workbook>`
    expect(normalizeOoxmlPartPrefix(xml)).toBe(xml)
  })

  it('a processing instruction before the root is left alone', () => {
    const xml = `<?xml version="1.0"?><?app <x:hint/> ?><!-- <x:sheets/> --><x:workbook xmlns:x="${MAIN}"><x:sheets/><![CDATA[<x:c/>]]></x:workbook>`
    const out = normalizeOoxmlPartPrefix(xml)
    expect(out).toBe(
      `<?xml version="1.0"?><?app <x:hint/> ?><!-- <x:sheets/> --><workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets/><![CDATA[<x:c/>]]></workbook>`,
    )
  })

  it('an unprefixed element of another namespace keeps the part unnormalized', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}"><x:sheets/><x:extLst><x:ext uri="u"><payload/></x:ext></x:extLst></x:workbook>`
    expect(normalizeOoxmlPartPrefix(xml)).toBe(xml)
  })

  it('binds r: once on the root, whatever quotes the input used', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}" xmlns:r='${REL}'><x:sheets/></x:workbook>`
    const root = /<workbook\b[^>]*>/.exec(normalizeOoxmlPartPrefix(xml))?.[0] ?? ''
    expect(root.match(/xmlns:r/g)).toHaveLength(1)
  })
})
